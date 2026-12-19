const REPO = "tianxin1300/openmanus-gateway";
const RELAY = "controlled-workflow-dispatch-relay.yml";
const API = "https://api.github.com";
const GATEWAY_TASK_STATUS_URL = "https://openmanus-gateway.tianxinyuan881.workers.dev/api/internal/mcp/task-status";
const enc = new TextEncoder();
const out = (id, result) => new Response(JSON.stringify({ jsonrpc: "2.0", id, result }), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
const err = (id, code, message) => new Response(JSON.stringify({ jsonrpc: "2.0", id, error: { code, message } }), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
const eq = (a, b) => {
  if (typeof a !== "string" || typeof b !== "string" || !a || !b) return false;
  let diff = a.length ^ b.length;
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) diff |= (a.charCodeAt(i % a.length) || 0) ^ (b.charCodeAt(i % b.length) || 0);
  return diff === 0;
};
const decode64url = value => {
  const s = String(value || "").replace(/-/g, "+").replace(/_/g, "/");
  const padded = s + "=".repeat((4 - s.length % 4) % 4);
  return Uint8Array.from(atob(padded), c => c.charCodeAt(0));
};
const encodeB64 = bytes => {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
};
const encodeB64url = bytes => encodeB64(bytes).split("+").join("-").split("/").join("_").replace(/=+$/g, "");
const validRef = s => typeof s === "string" && s.length > 0 && s.length <= 255 && !s.startsWith("-") && !s.includes("..") && !s.includes("//") && /^[A-Za-z0-9._/-]+$/.test(s);
const validPath = p => typeof p === "string" && p.length > 0 && p.length <= 500 && !p.startsWith("/") && !p.split("/").some(x => !x || x === "." || x === "..") &&
  !/(^|\/)\.git(\/|$)|(^|\/)\.env($|[./])|(^|\/)(?:secrets?|credentials?|private|certs?|keys?|tokens?)(\/|$)|\.(?:pem|p12|pfx|key|keystore|jks)$/i.test(p);
async function gh(path, token, options = {}) {
  const response = await fetch(API + path, {
    ...options,
    headers: {
      Authorization: "Bearer " + token,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "my-github-mcp",
      ...(options.headers || {})
    }
  });
  const raw = await response.text();
  let data = null;
  try { data = raw ? JSON.parse(raw) : null; } catch {}
  return { response, data, raw };
}

function decodeWorkflowContent(encoded) {
  const binary = atob(String(encoded || "").replace(/\s/g, ""));
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}
async function repositoryFileSource(token, repo, path) {
  const result = await gh("/repos/" + repo + "/contents/" + path.split("/").map(encodeURIComponent).join("/") + "?ref=main", token);
  if (!result.response.ok || !result.data || result.data.encoding !== "base64" || typeof result.data.content !== "string") {
    throw new Error("repository_source_unavailable:" + path);
  }
  const bytes = decodeWorkflowContent(result.data.content);
  const prefix = enc.encode("blob " + bytes.length + "\0");
  const payload = new Uint8Array(prefix.length + bytes.length);
  payload.set(prefix); payload.set(bytes, prefix.length);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-1", payload));
  const blobSha = Array.from(digest, value => value.toString(16).padStart(2, "0")).join("");
  if (!/^[0-9a-f]{40}$/.test(String(result.data.sha || "")) || blobSha !== result.data.sha) {
    throw new Error("repository_blob_sha_mismatch:" + path);
  }
  return new TextDecoder().decode(bytes).replace(/\r\n/g, "\n").replace(/\\n/g, "\n");
}
async function workflowSource(token, repo, filename) {
  return await repositoryFileSource(token, repo, ".github/workflows/" + filename);
}
function relaySourceContractValid(source) {
  const checks = [
    /on:\s*\n\s+workflow_dispatch:/,
    /target_workflow:/, /target_ref:/, /target_inputs:/, /issue_comment:/,
    /github\.event\.issue\.number\s*==\s*77/,
    /startsWith\(github\.event\.comment\.body,\s*['"]\/dispatch\s+['"]\)/,
    /permissions:\s*\n\s+actions:\s*write/,
    /TRIGGER_ACTOR:\s*\$\{\{\s*github\.actor\s*\}\}/,
    /if lower == ["']workbench-github-write\.yml["']:\s*if os\.environ\["EVENT_NAME"\] != ["']workflow_dispatch["']/,
    /os\.environ\.get\(["']TRIGGER_ACTOR["']\) != ["']openmanus-gateway-app\[bot\]["']/,
    /mcp-\[0-9a-f\]\{48\}/,
    /inputs\.get\(["']operation["']\) not in \{"create_branch",\s*"update_file",\s*"patch_file",\s*"delete_file",\s*"delete_branch",\s*"merge_branch",\s*"rollback"\}/,
    /SKIP_DUPLICATE_REQUEST_ID/, /RELAY_ACTIONS_TOKEN:/, /expected_branch_sha/, /patch_file/, /diff_paths != \[\(path, path\)\]/
  ];
  return checks.every(pattern => pattern.test(source)) && !/^\s+contents:\s*write\s*$/m.test(source);
}
function workbenchSourceContractValid(source, validator, runnerScript) {
  const workflowChecks = [
    /permissions:\s*\{\}/,
    /^name:\s*workbench-github-write\s*$/m,
    /contents:\s*write/,
    /actions:\s*read/,
    /id-token:\s*write/,
    /TRIGGER_ACTOR:\s*\$\{\{\s*github\.actor\s*\}\}/,
    /python3 scripts\/workbench-github-write-validate\.py/,
    /python3 scripts\/runner-log-stream\.py/,
    /GATEWAY_RUNNER_LOG_URL:\s*https:\/\//,
    /git apply --check/,
    /git push origin --delete/, /actions\/upload-artifact@v4/
  ];
  const validatorChecks = [
    /v\["TRIGGER_ACTOR"\] != ["']github-actions\[bot\]["']/,
    /mcp-\[0-9a-f\]\{48\}/,
    /"patch_file"/, /"delete_branch"/, /expected_branch_sha/,
    /diff_paths != \[\(path, path\)\]/,
    /Direct main mutation via merge_branch\/rollback is forbidden/
  ];
  const runnerChecks = [
    /ACTIONS_ID_TOKEN_REQUEST_URL/,
    /ACTIONS_ID_TOKEN_REQUEST_TOKEN/,
    /openmanus-runner-log-v1/,
    /source_sequence/,
    /source_attempt/,
    /GITHUB_RUN_ID/,
    /GITHUB_RUN_ATTEMPT/,
    /GITHUB_SHA/
  ];
  const checkoutIndex = String(source || "").indexOf("Checkout trusted validator source");
  const validationIndex = String(source || "").indexOf("Validate request and task scope");
  const writeIndex = String(source || "").indexOf("\n  write:");
  return workflowChecks.every(pattern => pattern.test(source)) &&
    validatorChecks.every(pattern => pattern.test(String(validator || ""))) &&
    runnerChecks.every(pattern => pattern.test(String(runnerScript || ""))) &&
    checkoutIndex >= 0 && validationIndex > checkoutIndex && writeIndex > validationIndex &&
    /needs:\s*validate/.test(source) &&
    /Validate negative operation in the reusable Target workflow Job/.test(source) &&
    (source.match(/^\s+contents:\s*write\s*$/gm) || []).length === 1;
}
function workflowRunCorrelationValid(source) {
  const start = String(source || "").indexOf("workflow_dispatch:");
  if (start < 0) return false;
  const tail = String(source || "").slice(start);
  const permissions = tail.search(/^permissions:/m);
  const jobs = tail.search(/^jobs:/m);
  const end = [permissions, jobs].filter(value => value >= 0).sort((a, b) => a - b)[0];
  const dispatch = end >= 0 ? tail.slice(0, end) : tail;
  const hasInput = /^\s{4,}request_id:\s*$/m.test(dispatch);
  const hasRunName = /^run-name:[^\n]*request_id/m.test(String(source || ""));
  return hasInput && hasRunName;
}
async function assertDispatchContracts(token, repo, targetWorkflow) {
  const relay = await workflowSource(token, repo, RELAY);
  if (!relaySourceContractValid(relay)) throw new Error("relay_workflow_contract_invalid");
  const target = await workflowSource(token, repo, targetWorkflow);
  if (targetWorkflow === "workbench-github-write.yml") {
    const validator = await repositoryFileSource(token, repo, "scripts/workbench-github-write-validate.py");
    const runnerScript = await repositoryFileSource(token, repo, "scripts/runner-log-stream.py");
    if (!workbenchSourceContractValid(target, validator, runnerScript)) throw new Error("workbench_write_workflow_contract_invalid");
  } else if (!workflowRunCorrelationValid(target)) {
    throw new Error("target_workflow_missing_request_id_correlation_contract");
  }
  return target;
}
async function verifyContext(request, env) {
  const payload = request.headers.get("X-Openmanus-Context") || "";
  const signature = request.headers.get("X-Openmanus-Signature") || "";
  if (!payload || !signature || !env.MCP_DISPATCH_TOKEN) throw new Error("signed_gateway_context_required");
  let key;
  try {
    key = await crypto.subtle.importKey("raw", enc.encode(env.MCP_DISPATCH_TOKEN), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
    const valid = await crypto.subtle.verify("HMAC", key, decode64url(signature), enc.encode(payload));
    if (!valid) throw new Error("signature_invalid");
    const context = JSON.parse(new TextDecoder().decode(decode64url(payload)));
    const now = Math.floor(Date.now() / 1000);
    if (context.aud !== "my-github-mcp" || !Number.isInteger(context.exp) || context.exp < now || context.exp > now + 120 ||
        !Number.isInteger(context.iat) || context.iat > now + 10 || now - context.iat > 120 ||
        !/^[-A-Za-z0-9_.]+\/[-A-Za-z0-9_.]+$/.test(String(context.repo || "")) || (["get_file", "update_file"].includes(String(context.operation || "")) && context.repo !== REPO) || typeof context.user !== "string" || !context.user ||
        typeof context.installation_id !== "string" || !context.installation_id ||
        typeof context.installation_token !== "string" || !context.installation_token ||
        typeof context.task_id !== "string" || !context.task_id ||
        typeof context.request_id !== "string" || !/^[A-Za-z0-9._:-]{8,160}$/.test(context.request_id) ||
        !Array.isArray(context.allowed_paths) || context.allowed_paths.length > 500 ||
        context.allowed_paths.some(path => !validPath(path)) ||
        (context.expected_branch_sha !== undefined && !/^[0-9a-f]{40}$/.test(String(context.expected_branch_sha))) ||
        (context.internal_workbench === true && context.repo !== REPO)) {
      throw new Error("gateway_context_invalid");
    }
    return context;
  } catch {
    throw new Error("signed_gateway_context_invalid");
  }
}
async function unzipTextEntries(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  const view = new DataView(arrayBuffer);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("artifact_zip_directory_missing");
  const count = view.getUint16(eocd + 10, true);
  let cursor = view.getUint32(eocd + 16, true);
  const files = Object.create(null);
  for (let i = 0; i < count; i++) {
    if (view.getUint32(cursor, true) !== 0x02014b50) throw new Error("artifact_zip_entry_invalid");
    const method = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength));
    const localNameLength = view.getUint16(localOffset + 26, true);
    const localExtraLength = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const compressed = bytes.subarray(dataStart, dataStart + compressedSize);
    let raw;
    if (method === 0) raw = compressed;
    else if (method === 8) {
      const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      raw = new Uint8Array(await new Response(stream).arrayBuffer());
    } else throw new Error("artifact_zip_compression_unsupported");
    files[name] = new TextDecoder().decode(raw);
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  return files;
}
async function downloadWorkbenchArtifact(token, repo, runId, requestId) {
  const listing = await gh("/repos/" + repo + "/actions/runs/" + encodeURIComponent(runId) + "/artifacts?per_page=100", token);
  if (!listing.response.ok) return null;
  const artifact = (listing.data?.artifacts || []).find(item => item.name === "workbench-result-" + requestId && !item.expired);
  if (!artifact) return null;
  const response = await fetch(API + "/repos/" + repo + "/actions/artifacts/" + encodeURIComponent(artifact.id) + "/zip", {
    headers: { Authorization: "Bearer " + token, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "my-github-mcp" }
  });
  if (!response.ok) return null;
  const files = await unzipTextEntries(await response.arrayBuffer());
  let result = null;
  try { result = JSON.parse(files["workbench-result.json"] || "null"); } catch {}
  return { result, log: String(files["workbench-run.log"] || "").slice(-12000) };
}
async function fetchRunJobs(token, repo, runId) {
  if (!runId) return { available: false, jobs: [], error: "run_id_missing" };
  try {
    const result = await gh("/repos/" + repo + "/actions/runs/" + encodeURIComponent(runId) + "/jobs?per_page=100", token);
    if (!result.response.ok) return { available: false, jobs: [], error: "jobs_lookup_failed_http_" + result.response.status };
    return {
      available: true,
      jobs: (result.data?.jobs || []).slice(0, 100).map(job => ({
        id: job.id, name: String(job.name || ""), status: String(job.status || ""),
        conclusion: job.conclusion || null,
        steps: (Array.isArray(job.steps) ? job.steps : []).map(step => ({
          name: String(step.name || ""), status: String(step.status || ""), conclusion: step.conclusion || null
        }))
      }))
    };
  } catch {
    return { available: false, jobs: [], error: "jobs_lookup_failed" };
  }
}
async function findRun(token, repo, workflow, requestId, branch = "main") {
  const branchFilter = branch ? "&branch=" + encodeURIComponent(branch) : "";
  const path = "/repos/" + repo + "/actions/workflows/" + encodeURIComponent(workflow) +
    "/runs?event=workflow_dispatch" + branchFilter + "&per_page=100";
  const result = await gh(path, token);
  if (!result.response.ok) throw new Error("workflow_run_lookup_failed_http_" + result.response.status);
  return (result.data?.workflow_runs || []).find(run => String(run.display_title || "").includes(requestId)) || null;
}
async function dispatchThroughRelay(context, targetWorkflow, targetRef, targetInputs) {
  if (!/^[A-Za-z0-9._-]+\.ya?ml$/i.test(targetWorkflow) || !validRef(targetRef) ||
      !targetInputs || typeof targetInputs !== "object" || Array.isArray(targetInputs)) {
    throw new Error("invalid_dispatch_arguments");
  }
  const repo = context.repo;
  await assertDispatchContracts(context.installation_token, repo, targetWorkflow);
  if (targetWorkflow === "workbench-github-write.yml" && repo !== REPO) throw new Error("workbench_write_is_fixed_to_gateway_repository");
  const inputs = { ...targetInputs };
  if (targetWorkflow !== "workbench-github-write.yml") {
    if (inputs.request_id && inputs.request_id !== context.request_id) throw new Error("request_id_mismatch");
    inputs.request_id = context.request_id;
  }
  if (targetWorkflow === "workbench-github-write.yml") {
    if (context.operation !== "update_file" && context.internal_workbench !== true) throw new Error("workbench_target_requires_server_generated_operation");
    if (inputs.request_id && inputs.request_id !== context.request_id) throw new Error("request_id_mismatch");
    if (inputs.repo !== REPO || inputs.branch !== context.branch ||
        inputs.expected_head_sha !== context.expected_head_sha ||
        String(inputs.base_ref || "main") !== String(context.base_ref || "main")) {
      throw new Error("workbench_target_scope_or_expected_sha_mismatch");
    }
    let allowed = [];
    try { allowed = JSON.parse(String(inputs.allowed_paths_json || "[]")); } catch {}
    if (!Array.isArray(allowed) || JSON.stringify([...allowed].sort()) !== JSON.stringify([...context.allowed_paths].sort())) {
      throw new Error("workbench_allowed_paths_mismatch");
    }
    if (!["create_branch", "update_file", "patch_file", "delete_file", "delete_branch", "merge_branch", "rollback"].includes(String(inputs.operation || ""))) {
      throw new Error("unsupported_workbench_operation");
    }
    if (!/^[0-9a-f]{40}$/.test(String(inputs.expected_head_sha || "")) ||
        String(inputs.expected_head_sha) !== String(context.expected_head_sha || "")) {
      throw new Error("workbench_expected_head_sha_mismatch");
    }
    if (["update_file", "patch_file", "delete_file"].includes(String(inputs.operation || ""))) {
      if (!context.allowed_paths.includes(String(inputs.path || ""))) throw new Error("workbench_path_outside_manifest");
      if (String(inputs.expected_blob_sha || "") !== String(context.expected_blob_sha || "")) throw new Error("workbench_blob_sha_mismatch");
    }
    if (inputs.operation === "merge_branch") {
      if (!/^[0-9a-f]{40}$/.test(String(inputs.expected_branch_sha || "")) ||
          String(inputs.expected_branch_sha) !== String(context.expected_branch_sha || "")) {
        throw new Error("workbench_expected_branch_sha_mismatch");
      }
    }
    if (["merge_branch", "rollback"].includes(String(inputs.operation || "")) && context.confirmed !== true) {
      throw new Error("explicit_main_write_confirmation_required");
    }
    inputs.request_id = context.request_id;
  }
  const serialized = JSON.stringify(inputs);
  if (serialized.length > 64000) throw new Error("target_inputs_exceed_workflow_dispatch_limit");
  let relayRun = await findRun(context.installation_token, repo, RELAY, context.request_id, "main");
  let targetRun = null;
  if (!relayRun) {
    const dispatched = await gh("/repos/" + repo + "/actions/workflows/" + RELAY + "/dispatches", context.installation_token, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ref: "main",
        inputs: {
          target_workflow: targetWorkflow,
          target_ref: targetRef,
          target_inputs: serialized,
          request_id: context.request_id
        }
      })
    });
    if (dispatched.response.status !== 204 && dispatched.response.status !== 200) {
      throw new Error("relay_dispatch_rejected_http_" + dispatched.response.status);
    }
    for (let i = 0; i < 8; i++) {
      relayRun = await findRun(context.installation_token, repo, RELAY, context.request_id, "main");
      if (relayRun) break;
      await new Promise(resolve => setTimeout(resolve, 750));
    }
  }
  const targetBranchFilter = /^[0-9a-f]{40}$/i.test(targetRef) ? "" : targetRef;
  for (let i = 0; i < 8; i++) {
    targetRun = await findRun(context.installation_token, repo, targetWorkflow, context.request_id, targetBranchFilter);
    if (targetRun) break;
    await new Promise(resolve => setTimeout(resolve, 750));
  }
  if (targetWorkflow === "workbench-github-write.yml") {
    for (let i = 0; i < 8 && targetRun && targetRun.status !== "completed"; i++) {
      await new Promise(resolve => setTimeout(resolve, 750));
      targetRun = await findRun(context.installation_token, repo, targetWorkflow, context.request_id, targetBranchFilter);
    }
  }
  let artifact = null;
  if (targetRun && targetRun.status === "completed" && targetWorkflow === "workbench-github-write.yml") {
    try { artifact = await downloadWorkbenchArtifact(context.installation_token, repo, targetRun.id, context.request_id); } catch {}
  }
  const relayJobs = await fetchRunJobs(context.installation_token, repo, relayRun?.id);
  const targetJobs = await fetchRunJobs(context.installation_token, repo, targetRun?.id);
  const result = artifact?.result || null;
  const artifactLog = String(artifact?.log || "");
  const expectedOperation = String(inputs.operation || "");
  const expectedPath = String(inputs.path || "");
  const artifactPaths = Array.isArray(result?.changed_paths) ? result.changed_paths : [];
  const artifactValid = !!result &&
    result.request_id === context.request_id &&
    result.operation === expectedOperation &&
    result.branch === context.branch &&
    /^[0-9a-f]{40}$/.test(String(result.commit_sha || "")) &&
    (!["update_file", "patch_file", "delete_file"].includes(expectedOperation) || artifactPaths.includes(expectedPath)) &&
    artifactLog.includes("RESULT_COMMIT_SHA=" + String(result.commit_sha || "")) &&
    artifactLog.includes("RESULT_REQUEST_ID=" + context.request_id);
  const targetJobsValid = targetJobs.available && targetJobs.jobs.length > 0 &&
    targetJobs.jobs.every(job => job.status === "completed" && job.conclusion === "success");
  const evidenceValid = targetWorkflow === "workbench-github-write.yml"
    ? (!(targetRun && targetRun.status === "completed" && targetRun.conclusion === "success") || (artifactValid && targetJobsValid))
    : !!targetRun;
  const evidenceError = evidenceValid ? "" : targetWorkflow === "workbench-github-write.yml"
    ? [
        !artifactValid ? "artifact_result_or_log_mismatch" : "",
        !targetJobsValid ? (targetJobs.error || "target_jobs_missing_or_not_successful") : ""
      ].filter(Boolean).join(";")
    : "target_run_not_correlated";
  let status = targetRun?.status || "running";
  let conclusion = targetRun?.conclusion || null;
  if (!targetRun && relayRun?.status === "completed" && relayRun.conclusion && relayRun.conclusion !== "success") {
    status = "completed";
    conclusion = relayRun.conclusion;
  }
  if (targetWorkflow !== "workbench-github-write.yml") {
    if (targetRun) {
      status = targetRun.status || "queued";
      conclusion = targetRun.conclusion || null;
    } else if (relayRun?.status === "completed" && relayRun.conclusion && relayRun.conclusion !== "success") {
      status = "completed";
      conclusion = relayRun.conclusion;
    } else {
      // A successful Relay proves only that GitHub accepted the dispatch.
      // Until the target Run is correlated, never inherit Relay success.
      status = "queued";
      conclusion = null;
    }
  }
  return {
    accepted: true,
    repository: repo,
    workflow: RELAY,
    dispatch_ref: "main",
    target_workflow: targetWorkflow,
    target_ref: targetRef,
    request_id: context.request_id,
    run_id: relayRun?.id || null,
    run_url: relayRun?.html_url || null,
    relay_run_id: relayRun?.id || null,
    relay_run_url: relayRun?.html_url || null,
    target_run_id: targetRun?.id || null,
    target_run_url: targetRun?.html_url || null,
    target_run_pending: !targetRun,
    status,
    conclusion,
    head_sha: targetRun?.head_sha || null,
    commit_sha: artifactValid ? result.commit_sha : null,
    artifact_result: artifactValid ? result : null,
    artifact_log: artifactValid ? artifactLog.slice(-12000) : artifactLog.slice(-12000),
    jobs: targetJobs.jobs,
    jobs_available: targetJobs.available,
    jobs_error: targetJobs.error || "",
    relay_jobs: relayJobs.jobs,
    relay_jobs_available: relayJobs.available,
    evidence_valid: evidenceValid,
    evidence_error: evidenceError
  };
}
async function callTool(name, args, context, env) {
  const token = context && context.installation_token;
  if (name === "dispatch_workflow") {
    const result = await dispatchThroughRelay(context, args.target_workflow, args.target_ref, args.target_inputs);
    return { content: [
      { type: "text", text: JSON.stringify({ accepted: result.accepted, repository: result.repository, workflow: result.workflow, dispatch_ref: result.dispatch_ref, target_ref: result.target_ref, run_id: result.run_id, run_url: result.run_url, relay_run_id: result.relay_run_id, target_run_id: result.target_run_id, target_run_url: result.target_run_url, target_run_pending: result.target_run_pending, status: result.status, conclusion: result.conclusion, commit_sha: result.commit_sha, head_sha: result.head_sha, jobs: result.jobs || [], jobs_available: result.jobs_available, evidence_valid: result.evidence_valid, evidence_error: result.evidence_error }) },
      ...(result.artifact_log ? [{ type: "text", text: "Run logs (tail):\n" + result.artifact_log }] : [])
    ] };
  }
  if (name === "get_task_status") {
    const taskId = String(args.task_id || "").trim();
    if (!/^task-[A-Za-z0-9][A-Za-z0-9._:-]{7,100}$/.test(taskId)) throw new Error("invalid_task_id");
    if (!env || !env.MCP_DISPATCH_TOKEN) throw new Error("task_status_service_auth_unavailable");
    const now = Math.floor(Date.now() / 1000);
    const serviceContext = {
      iss: "my-github-mcp", aud: "openmanus-gateway-task-status", scope: "task.status.read",
      method: "POST", path: "/api/internal/mcp/task-status",
      iat: now, exp: now + 60, repo: REPO, task_id: taskId,
      nonce: crypto.randomUUID()
    };
    const payload = encodeB64url(enc.encode(JSON.stringify(serviceContext)));
    const key = await crypto.subtle.importKey("raw", enc.encode(env.MCP_DISPATCH_TOKEN),
      { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const signature = encodeB64url(new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(payload))));
    const response = await fetch(GATEWAY_TASK_STATUS_URL, {
      method: "POST", redirect: "error", cache: "no-store",
      headers: {
        Authorization: "Bearer " + env.MCP_DISPATCH_TOKEN,
        "X-Openmanus-Context": payload,
        "X-Openmanus-Signature": signature,
        "Content-Type": "application/json",
        Accept: "application/json"
      },
      body: JSON.stringify({ task_id: taskId })
    });
    const raw = await response.text();
    let data = null;
    try { data = raw ? JSON.parse(raw) : null; } catch {}
    if (!response.ok || !data || data.ok !== true) {
      throw new Error(String(data && data.code || "task_status_read_failed_http_" + response.status).slice(0, 120));
    }
    return { content: [{ type: "text", text: JSON.stringify(data) }] };
  }
  if (name === "get_file") {
    if (args.repo !== REPO || !validPath(args.path)) throw new Error("repository_or_path_not_allowed");
    const branch = args.branch || context.branch || "main";
    if (!validRef(branch)) throw new Error("invalid_branch");
    if (context.branch && branch !== context.branch && branch !== (context.base_ref || "main")) throw new Error("branch_outside_task_scope");
    if (!context.allowed_paths.length || !context.allowed_paths.includes(args.path)) throw new Error("path_outside_task_manifest");
    const path = "/repos/" + REPO + "/contents/" + args.path.split("/").map(encodeURIComponent).join("/") + "?ref=" + encodeURIComponent(branch);
    const result = await gh(path, token);
    if (!result.response.ok || result.data?.encoding !== "base64") throw new Error("github_read_failed_http_" + result.response.status);
    const bytes = Uint8Array.from(atob(result.data.content.replace(/\s/g, "")), c => c.charCodeAt(0));
    return { content: [{ type: "text", text: new TextDecoder().decode(bytes) }] };
  }
  if (name === "update_file") {
    if (args.repo !== REPO || !validPath(args.path) || typeof args.content !== "string" || args.content.length > 1000000) {
      throw new Error("repository_path_or_content_invalid");
    }
    if (!context.task_id || !context.branch || !context.expected_head_sha || !/^[0-9a-f]{40}$/.test(context.expected_head_sha) ||
        !context.allowed_paths.includes(args.path) || (args.branch && args.branch !== context.branch)) {
      throw new Error("task_manifest_or_expected_sha_missing");
    }
    if (context.expected_blob_sha && !/^[0-9a-f]{40}$/.test(context.expected_blob_sha)) throw new Error("expected_blob_sha_invalid");
    const contentBytes = enc.encode(args.content);
    const targetInputs = {
      operation: "update_file",
      task_id: context.task_id,
      repo: REPO,
      branch: context.branch,
      base_ref: context.base_ref || "main",
      path: args.path,
      content_b64: encodeB64(contentBytes),
      message: typeof args.message === "string" && args.message.trim() ? args.message.slice(0, 500) : "Workbench MCP update",
      expected_head_sha: context.expected_head_sha,
      expected_blob_sha: context.expected_blob_sha || "",
      allowed_paths_json: JSON.stringify(context.allowed_paths)
    };
    const result = await dispatchThroughRelay(context, "workbench-github-write.yml", "main", targetInputs);
    if (result.status === "completed" && result.conclusion === "success" && result.commit_sha && result.evidence_valid === true) {
      return { content: [
        { type: "text", text: "Update committed: " + result.commit_sha },
        { type: "text", text: "Run logs (tail):\\n" + result.artifact_log },
        { type: "text", text: "Run evidence: " + JSON.stringify({ relay_run_id: result.relay_run_id, target_run_id: result.target_run_id, head_sha: result.head_sha, commit_sha: result.commit_sha, jobs_available: result.jobs_available, jobs: result.jobs || [], relay_jobs_available: result.relay_jobs_available, relay_jobs: result.relay_jobs || [] }) }
      ] };
    }
    if (result.status === "completed" && result.conclusion && result.conclusion !== "success") {
      return { content: [{ type: "text", text: "Update failed: " + String(result.conclusion) + " (Relay Run " + String(result.run_id || "pending") + "; target Run " + String(result.target_run_id || "not-created") + ")" }, { type: "text", text: "Run evidence: " + JSON.stringify({ relay_run_id: result.relay_run_id, target_run_id: result.target_run_id, relay_jobs: result.relay_jobs || [], relay_jobs_available: result.relay_jobs_available }) }] };
    }
    return { content: [{ type: "text", text: "Update pending: " + result.request_id + (result.evidence_error ? " (evidence incomplete: " + result.evidence_error + ")" : "") + " (Relay Run " + String(result.run_id || "pending") + "; target Run " + String(result.target_run_id || "pending") + ")" }, { type: "text", text: "Run evidence: " + JSON.stringify({ relay_run_id: result.relay_run_id, target_run_id: result.target_run_id, head_sha: result.head_sha, commit_sha: result.commit_sha, jobs_available: result.jobs_available, jobs: result.jobs || [], jobs_error: result.jobs_error || "", evidence_error: result.evidence_error || "" }) }, ...(result.artifact_log ? [{ type: "text", text: "Run logs (tail):\\n" + result.artifact_log }] : [])] };
  }
  throw new Error("tool_not_allowlisted");
}
const TOOLS = [
  { name: "dispatch_workflow", description: "Dispatch only controlled-workflow-dispatch-relay.yml in tianxin1300/openmanus-gateway.", inputSchema: { type: "object", properties: { target_workflow: { type: "string" }, target_ref: { type: "string" }, target_inputs: { type: "object" } }, required: ["target_workflow", "target_ref", "target_inputs"], additionalProperties: false } },
  { name: "get_task_status", description: "Read persisted Runner status and log-delivery evidence for the Gateway's configured AGENT_USER in the allowlisted repository; read-only and service-authenticated.", inputSchema: { type: "object", properties: { task_id: { type: "string", pattern: "^task-[A-Za-z0-9][A-Za-z0-9._:-]{7,100}$" } }, required: ["task_id"], additionalProperties: false } },
  { name: "get_file", description: "Read a file from the allowlisted repository.", inputSchema: { type: "object", properties: { repo: { type: "string", enum: [REPO] }, path: { type: "string" }, branch: { type: "string" } }, required: ["repo", "path"], additionalProperties: false } },
  { name: "update_file", description: "Update a file in the allowlisted repository.", inputSchema: { type: "object", properties: { repo: { type: "string", enum: [REPO] }, path: { type: "string" }, branch: { type: "string" }, content: { type: "string" }, message: { type: "string" } }, required: ["repo", "path", "content"], additionalProperties: false } }
];
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== "/mcp") return new Response("Not found", { status: 404 });
    if (request.method !== "POST") return new Response("Method not allowed", { status: 405, headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
    if (!env.MCP_DISPATCH_TOKEN) return new Response("Service unavailable", { status: 503 });
    const authorization = request.headers.get("Authorization");
    const headerToken = authorization === null ? null : (authorization.startsWith("Bearer ") ? authorization.slice(7) : "");
    const queryToken = url.searchParams.get("access_token") || url.searchParams.get("token") || "";
    const supplied = headerToken !== null ? headerToken : queryToken;
    if (!eq(supplied, env.MCP_DISPATCH_TOKEN)) return new Response("Unauthorized", { status: 401, headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
    let body;
    try { body = await request.json(); } catch { return new Response("Invalid JSON", { status: 400 }); }
    if (!body || body.jsonrpc !== "2.0" || typeof body.method !== "string") return err(body?.id ?? null, -32600, "Invalid Request");
    const id = body.id ?? null;
    if (body.method === "initialize") return out(id, { protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "my-github-mcp", version: "2.2.0" } });
    if (body.method === "notifications/initialized") return new Response(null, { status: 202, headers: { "Cache-Control": "no-store" } });
    if (body.method === "tools/list") return out(id, { tools: TOOLS });
    if (body.method !== "tools/call") return err(id, -32601, "Method not allowed");
    const params = body.params || {}, name = params.name, args = params.arguments || {};
    if (!args || typeof args !== "object" || Array.isArray(args)) return err(id, -32602, "Invalid arguments");
    let context;
    if (name === "get_task_status") {
      context = {};
    } else {
      try { context = await verifyContext(request, env); }
      catch (error) { return err(id, -32001, "Gateway authorization context required"); }
    }
    try {
      const result = await callTool(name, args, context, env);
      return out(id, result);
    } catch (error) {
      return err(id, -32000, String(error?.message || "Tool execution failed").slice(0, 300));
    }
  }
};
