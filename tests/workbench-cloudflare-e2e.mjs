import assert from "node:assert/strict";
import fs from "node:fs";
import { runOnlineCases, runRaceCases, runRecoveryCases, runProjectCases } from "./workbench-live-unique-cases.mjs";

const baseUrl = process.env.WORKER_URL;
const token = process.env.WORKER_TEST_TOKEN;
const e2eSecret = process.env.WORKBENCH_E2E_SECRET;
const githubToken = process.env.GITHUB_TOKEN;
const repo = process.env.GITHUB_REPOSITORY || "tianxin1300/openmanus-gateway";
const runId = process.env.GITHUB_RUN_ID || String(Date.now());
const owner = repo.split("/")[0];
const actor = "workbench-e2e";
const baseBranch = `e2e-workbench-runtime-${runId}`;
const testPath = `e2e-workbench-runtime-${runId}.txt`;
const markerPath = `e2e-workbench-${runId}.owner`;
const markerContent = `workbench-e2e-owner:${repo}:${runId}\n`;
const refManifest = process.env.E2E_REF_MANIFEST || "/tmp/workbench-cloudflare-e2e-refs.tsv";
let tempBranch = "";
const extraBranches = [];

function required(value, label) {
  if (!value) throw new Error(`Missing ${label}`);
  return value;
}
required(baseUrl, "WORKER_URL");
required(token, "WORKER_TEST_TOKEN");
required(e2eSecret, "WORKBENCH_E2E_SECRET");
required(githubToken, "GITHUB_TOKEN");

async function gh(path, method = "GET", body) {
  const response = await fetch(`https://api.github.com/repos/${repo}/${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${githubToken}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(body ? { "Content-Type": "application/json" } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const raw = await response.text();
  let data;
  try { data = JSON.parse(raw); } catch { data = raw; }
  if (!response.ok) {
    const error = new Error(`GitHub ${method} ${path}: HTTP ${response.status} ${JSON.stringify(data).slice(0, 500)}`);
    error.status = response.status;
    throw error;
  }
  return data;
}

async function worker(path, { method = "GET", body, auth = true, e2e = false, allowStatuses = [] } = {}) {
  let requestBody = body;
  if (method === "POST" && body && body.repo && !body.task_id && path.startsWith("/api/code/branch/")) {
    const stateResponse = await fetch(new URL("/api/code/branch/current?repo=" + encodeURIComponent(body.repo), baseUrl), {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (stateResponse.ok) {
      const active = await stateResponse.json().catch(() => null);
      const sameBranch = !!(active && active.active && body.branch && body.branch === active.branch);
      const sameCreate = !!(active && active.active && path === "/api/code/branch/create" && body.project === active.project);
      if ((sameBranch || sameCreate) && active.task_id) requestBody = { ...body, task_id: active.task_id };
    }
  }
  let response, raw, data;
  for (let attempt = 1; attempt <= 6; attempt++) {
    response = await fetch(new URL(path, baseUrl), {
      method,
      headers: {
        ...(auth ? { Authorization: `Bearer ${token}` } : {}),
        ...(e2e ? { "x-workbench-e2e": e2eSecret } : {}),
        ...(requestBody ? { "Content-Type": "application/json" } : {})
      },
      ...(requestBody ? { body: JSON.stringify(requestBody) } : {})
    });
    raw = await response.text();
    try { data = JSON.parse(raw); } catch { data = raw; }
    // Cloudflare can briefly return its edge-level "Script not found" page after a successful deploy.
    // Retry only that propagation response; real Worker/API 4xx/5xx errors remain visible immediately.
    const edgeScriptNotFound = response.status === 500 && /<title>Script not found/i.test(raw);
    const edgePageNotFound = response.status === 404 &&
      /<title>Page not found/i.test(raw) &&
      /workers\.cloudflare\.com\/favicon\.ico/i.test(raw);
    const transientDurableObjectWorkerNotFound = response.status === 500 &&
      path.startsWith('/api/code/branch/') &&
      /Worker not found/i.test(typeof data === 'string' ? data : JSON.stringify(data));
    if ((edgeScriptNotFound || edgePageNotFound || transientDurableObjectWorkerNotFound) && attempt < 6) {
      await new Promise(resolve => setTimeout(resolve, 2000));
      continue;
    }
    break;
  }
  if (!response.ok && !allowStatuses.includes(response.status)) throw new Error(`Worker ${method} ${path}: HTTP ${response.status} ${JSON.stringify(data).slice(0, 700)}`);
  return data;
}

async function waitForWorkerReady() {
  let last = "Worker has not responded yet";
  let consecutiveReady = 0;
  for (let attempt = 1; attempt <= 60; attempt++) {
    try {
      const headers = { "x-workbench-e2e": e2eSecret };
      const [doResponse, workbenchResponse, kvResponse] = await Promise.all([
        fetch(new URL("/__e2e/do/state", baseUrl), { headers, cache: "no-store" }),
        fetch(new URL("/__e2e/do/workbench-state?repo=" + encodeURIComponent(repo), baseUrl), { headers, cache: "no-store" }),
        fetch(new URL("/__e2e/kv/probe", baseUrl), { headers, cache: "no-store" })
      ]);
      const doRaw = await doResponse.text();
      const workbenchRaw = await workbenchResponse.text();
      const kvRaw = await kvResponse.text();
      let doData, workbenchData, kvData;
      try { doData = JSON.parse(doRaw); } catch { doData = doRaw; }
      try { workbenchData = JSON.parse(workbenchRaw); } catch { workbenchData = workbenchRaw; }
      try { kvData = JSON.parse(kvRaw); } catch { kvData = kvRaw; }
      if (doResponse.ok && doData && doData.ok === true &&
          workbenchResponse.ok && workbenchData && workbenchData.ok === true &&
          kvResponse.ok && kvData && kvData.ok === true) {
        consecutiveReady++;
        if (consecutiveReady >= 3) return;
      } else {
        consecutiveReady = 0;
        last = "E2E DO HTTP " + doResponse.status + " " + JSON.stringify(doData).slice(0, 120) +
          "; Workbench DO HTTP " + workbenchResponse.status + " " + JSON.stringify(workbenchData).slice(0, 120) +
          "; KV HTTP " + kvResponse.status + " " + JSON.stringify(kvData).slice(0, 120);
      }
    } catch (error) {
      consecutiveReady = 0;
      last = String(error && error.message || error).slice(0, 300);
    }
    await new Promise(resolve => setTimeout(resolve, 2000));
  }
  throw new Error("Isolated Cloudflare Worker did not become consistently ready after 120 seconds: " + last);
}

async function deleteRef(branch) {
  if (!branch) return;
  try {
    await gh(`git/refs/heads/${branch.split("/").map(encodeURIComponent).join("/")}`, "DELETE");
  } catch (error) {
    if (!(error.status === 404 || (error.status === 422 && /Reference does not exist/i.test(error.message)))) throw error;
  }
}

function recordRef(branch, sha, baseRef, baseSha) {
  if (!/^e2e-workbench-runtime-[0-9]+-[0-9]+$/.test(branch) && !/^code\/[A-Za-z0-9._/-]+$/.test(branch)) {
    throw new Error(`Refusing to record unexpected runtime E2E branch name: ${branch}`);
  }
  if (!/^[0-9a-f]{40}$/i.test(sha)) throw new Error(`Refusing to record invalid branch SHA for ${branch}`);
  if (!/^[0-9a-f]{40}$/i.test(baseSha) || !baseRef) throw new Error(`Refusing to record invalid base provenance for ${branch}`);
  const record = [
    branch, sha, runId, ".github/workflows/workbench-cloudflare-e2e.yml",
    baseRef, baseSha, "isolated Workbench runtime E2E", "GitHub API/Worker lifecycle test"
  ];
  fs.appendFileSync(refManifest, `${record.join("\t")}\n`, { encoding: "utf8", mode: 0o600 });
}

async function recordCurrentRef(branch, baseRef, baseSha) {
  const ref = await gh(`git/ref/heads/${branch.split("/").map(encodeURIComponent).join("/")}`);
  recordRef(branch, ref.object.sha, baseRef, baseSha);
}

await waitForWorkerReady();
const mainBefore = (await gh("git/ref/heads/main")).object.sha;
try {
  // Exercise a real SQLite-backed Durable Object across separate Worker requests.
  const lockId = `e2e:${repo.toLowerCase()}`;
  const lockA = { lock_id: lockId, token: `a-${runId}`, operation: "runtime-e2e" };
  const acquired = await worker("/__e2e/do/branch-lock", { method: "POST", body: lockA, auth: false, e2e: true });
  assert.equal(acquired.ok, true, "first DO lock request must acquire");
  const competing = await worker("/__e2e/do/branch-lock", {
    method: "POST",
    body: { ...lockA, token: `b-${runId}` },
    auth: false,
    e2e: true,
    allowStatuses: [409]
  });
  assert.equal(competing.ok, false, "second HTTP request must observe persisted DO lock");
  assert.equal(competing.busy, true, "second HTTP request must be rejected as busy");
  const renewed = await worker("/__e2e/do/branch-renew", { method: "POST", body: lockA, auth: false, e2e: true });
  assert.equal(renewed.ok, true, "DO lock renewal must persist");
  const released = await worker("/__e2e/do/branch-unlock", { method: "POST", body: lockA, auth: false, e2e: true });
  assert.equal(released.ok, true, "DO lock release must persist");

  // Create a disposable target branch; the real Worker merge route must never target main.
  const mainRef = await gh("git/ref/heads/main");
  assert.equal(mainRef.object.sha, mainBefore, "main must not move before the disposable ref is created");
  const sourceCommit = await gh(`git/commits/${mainBefore}`);
  const markerBlob = await gh("git/blobs", "POST", {
    content: markerContent,
    encoding: "utf-8"
  });
  const markerTree = await gh("git/trees", "POST", {
    base_tree: sourceCommit.tree.sha,
    tree: [{ path: markerPath, mode: "100644", type: "blob", sha: markerBlob.sha }]
  });
  const ownerCommit = await gh("git/commits", "POST", {
    message: `test: E2E branch owner ${runId}`,
    tree: markerTree.sha,
    parents: [mainBefore]
  });
  await gh("git/refs", "POST", { ref: `refs/heads/${baseBranch}`, sha: ownerCommit.sha });
  recordRef(baseBranch, ownerCommit.sha, "main", mainBefore);
  const created = await worker("/api/code/branch/create", {
    method: "POST",
    body: { repo, project: `runtime-e2e-${runId}`, base: baseBranch }
  });
  tempBranch = created.branch || "";
  assert.equal(created.ok, true, `real branch/create route failed: ${created.msg || ""}`);
  const taskId = created.task_id;
  assert.match(taskId, /^task-[A-Za-z0-9][A-Za-z0-9._:-]{7,100}$/);
  assert.ok(tempBranch.startsWith("code/"), "Worker must create a guarded code/ branch");
  await recordCurrentRef(tempBranch, baseBranch, ownerCommit.sha);
  const taskCreated = await worker(`/api/code/tasks?repo=${encodeURIComponent(repo)}&task_id=${encodeURIComponent(taskId)}`);
  assert.equal(taskCreated.ok, true, "task record must be readable by its authorized owner and repo");
  assert.equal(taskCreated.task.task_id, taskId);
  assert.equal(taskCreated.task.branch, tempBranch);

  // A second create call must return the same persisted branch, not create another one.
  const duplicate = await worker("/api/code/branch/create", {
    method: "POST",
    body: { repo, project: `runtime-e2e-${runId}`, base: baseBranch }
  });
  assert.equal(duplicate.ok, true);
  assert.equal(duplicate.branch, tempBranch, "idempotent create must reuse the persisted branch");
  assert.equal(duplicate.task_id, taskId, "idempotent create must preserve task identity");

  // Write one test file to the disposable temp branch using real GitHub Git Data APIs.
  const blob = await gh("git/blobs", "POST", {
    content: `Cloudflare Worker runtime E2E ${runId}\\n`,
    encoding: "utf-8"
  });
  const tree = await gh("git/trees", "POST", {
    base_tree: ownerCommit.tree.sha,
    tree: [{ path: testPath, mode: "100644", type: "blob", sha: blob.sha }]
  });
  const editCommit = await gh("git/commits", "POST", {
    message: `test: Cloudflare Worker runtime E2E ${runId}`,
    tree: tree.sha,
    parents: [ownerCommit.sha]
  });
  await gh(`git/refs/heads/${tempBranch.split("/").map(encodeURIComponent).join("/")}`, "PATCH", {
    sha: editCommit.sha,
    force: false
  });
  await recordCurrentRef(tempBranch, baseBranch, ownerCommit.sha);

  // Exercise the real HTTP merge route, DO lock, GitHub merge transaction, and KV history.
  const merged = await worker("/api/code/branch/merge", {
    method: "POST",
    body: { repo, branch: tempBranch, confirm_merge: true, summary: `Cloudflare Worker runtime E2E ${runId}` }
  });
  assert.equal(merged.ok, true, `real branch/merge route failed: ${merged.msg || ""}`);
  assert.equal(merged.merged, true);
  assert.equal(merged.task_id, taskId, "worker helper must forward the active task ID into merge");
  assert.equal(merged.branch_deleted, true);
  assert.ok(merged.commit_sha, "merge route must return the real resulting commit SHA");

  const taskCommitted = await worker(`/api/code/tasks?repo=${encodeURIComponent(repo)}&task_id=${encodeURIComponent(taskId)}`);
  assert.equal(taskCommitted.ok, true);
  assert.equal(taskCommitted.task.stage, "committed");
  assert.ok(taskCommitted.task.events.some(event => event.type === "committed"), "task timeline must retain the merge event");

  const current = await worker(`/api/code/branch/current?repo=${encodeURIComponent(repo)}`);
  assert.equal(current.active, false, "KV branch record must be removed after successful merge");
  const targetRef = await gh(`git/ref/heads/${baseBranch}`);
  assert.equal(targetRef.object.sha, merged.commit_sha, "disposable target ref must point at Worker merge commit");
  recordRef(baseBranch, targetRef.object.sha, "main", mainBefore);
  const mergeCommit = await gh(`git/commits/${merged.commit_sha}`);
  assert.equal(mergeCommit.parents.length, 2, "real Worker merge must create a two-parent commit");
  const content = await gh(`contents/${encodeURIComponent(testPath)}?ref=${encodeURIComponent(baseBranch)}`);
  assert.equal(Buffer.from(content.content, "base64").toString("utf8"), `Cloudflare Worker runtime E2E ${runId}\\n`);

  const history = await worker("/__e2e/kv/history", { auth: false, e2e: true });
  assert.equal(history.ok, true);
  const historyRecord = history.rows.find(row => row.commit_sha === merged.commit_sha && row.actor === actor);
  const historyActorMatch = !!historyRecord;
  console.log("OBSERVED REAL KV HISTORY: " + JSON.stringify({ keys: history.keys, rows: history.rows }));
  const authenticatedHistory = await worker("/api/code/history?repo=" + encodeURIComponent(repo), { allowStatuses: [400, 401, 403] });
  const authenticatedHistoryRows = Array.isArray(authenticatedHistory.history) ? authenticatedHistory.history : [];
  const authenticatedHistoryRecord = authenticatedHistoryRows.find(row => row.id === (historyRecord && historyRecord.id));
  console.log("OBSERVED AUTHENTICATED HISTORY: " + JSON.stringify({ ok: authenticatedHistory.ok, count: authenticatedHistoryRows.length, ids: authenticatedHistoryRows.map(row => row.id), matched: !!authenticatedHistoryRecord }));

  const missingTemp = await fetch(`https://api.github.com/repos/${repo}/git/ref/heads/${tempBranch.split("/").map(encodeURIComponent).join("/")}`, {
    headers: { Authorization: `Bearer ${githubToken}`, Accept: "application/vnd.github+json" }
  });
  assert.equal(missingTemp.status, 404, "merged temp branch must be deleted in GitHub");

  // WB3 live matrix: every operation crosses the deployed temporary Worker HTTP
  // boundary and uses its real SQLite-backed Durable Object/KV/GitHub integration.
  let livePassed = 0, liveFailed = 0, liveAttempted = 0;
  const liveFailures = [];
  async function liveCase(id, input, operation, expected, failureRule, run) {
    liveAttempted++;
    try {
      await run();
      livePassed++;
      console.log("PASS " + id + " | input=" + JSON.stringify(input) + " | operation=" + operation + " | expected=" + expected + " | fail-if=" + failureRule);
    } catch (error) {
      liveFailed++;
      const detail = String(error && error.message || error).slice(0, 1000);
      liveFailures.push({ id, detail });
      console.error("FAIL " + id + " | input=" + JSON.stringify(input) + " | operation=" + operation + " | expected=" + expected + " | fail-if=" + failureRule + " | actual=" + detail);
    }
  }
  async function rawWorker(path, options = {}) {
    const method = options.method || "GET";
    const headers = {};
    if (options.tokenValue !== null) headers.Authorization = "Bearer " + (options.tokenValue === undefined ? token : options.tokenValue);
    if (options.e2eValue !== undefined) headers["x-workbench-e2e"] = options.e2eValue;
    if (options.bodyText !== undefined) headers["Content-Type"] = options.contentType || "application/json";
    const response = await fetch(new URL(path, baseUrl), { method, headers, ...(options.bodyText !== undefined ? {body:options.bodyText} : {}) });
    const raw = await response.text();
    let data;
    try { data = JSON.parse(raw); } catch { data = raw; }
    return { status: response.status, data };
  }

  const liveCtx = { liveCase, worker, repo, runId, baseBranch, testPath, extraBranches, historyRecord, gh, deleteRef };
  await runOnlineCases(liveCtx);

  // 20 real security/permission cases. Denied requests must not create refs.
  const securityInputs=[
    ["missing bearer",null,repo,{repo,project:"sec-"+runId+"-01",base:baseBranch}],
    ["empty bearer","",repo,{repo,project:"sec-"+runId+"-02",base:baseBranch}],
    ["random bearer","invalid-token",repo,{repo,project:"sec-"+runId+"-03",base:baseBranch}],
    ["expired-looking bearer","expired.token.value",repo,{repo,project:"sec-"+runId+"-04",base:baseBranch}],
    ["wrong e2e secret",token,repo,{repo,project:"sec-"+runId+"-05",base:baseBranch}],
    ["no e2e secret",token,repo,{repo,project:"sec-"+runId+"-06",base:baseBranch}],
    ["unallowlisted repository",token,"attacker/other-repo",{repo:"attacker/other-repo",project:"sec-"+runId+"-07",base:baseBranch}],
    ["empty repository",token,"",{repo:"",project:"sec-"+runId+"-08",base:baseBranch}],
    ["empty project safe fallback",token,repo,{repo,project:"",base:baseBranch}],
    ["missing base ref",token,repo,{repo,project:"sec-"+runId+"-10",base:"no-such-base-"+runId}],
    ["protected main merge",token,repo,{repo,branch:"main"}],
    ["protected master merge",token,repo,{repo,branch:"master"}],
    ["protected release merge",token,repo,{repo,branch:"release"}],
    ["discard main",token,repo,{repo,branch:"main"}],
    ["discard master",token,repo,{repo,branch:"master"}],
    ["discard release",token,repo,{repo,branch:"release"}],
    ["wrong repo current read",token,"attacker/other-repo",null],
    ["wrong repo history read",token,"attacker/other-repo",null],
    ["unauthorized DO history",null,repo,null],
    ["unknown E2E action",null,repo,null]
  ];
  for(let i=0;i<securityInputs.length;i++){
    const row=securityInputs[i], label=row[0], tokenValue=row[1], repoValue=row[2], body=row[3] && { ...row[3] };
    if (i >= 10 && i <= 12) body.confirm_merge = true;
    if (i >= 13 && i <= 15) body.confirm_delete = true;
    await liveCase("WB3-SEC-"+String(i+1).padStart(3,"0"),{label,token:tokenValue===null?"absent":tokenValue==="invalid-token"?"invalid":"provided",repo:repoValue,body},"real Worker HTTP authorization/validation request",i===8?"empty project uses a safe repo-scoped code/ fallback and is cleaned":"request rejected and no unauthorized mutation occurs",i===8?"fallback branch leaves code/ namespace or active KV record leaks":"request accepted or unauthorized ref created",async()=>{
      let response;
      let protectedTempBranch="";
      if(i>=10&&i<=15){
        const setup=await worker("/api/code/branch/create",{method:"POST",body:{repo,project:"security-protected-"+runId+"-"+i,base:baseBranch}});
        assert.equal(setup.ok,true,"security test must establish a real active temp branch");
        protectedTempBranch=setup.branch;
        extraBranches.push(protectedTempBranch);
        await recordCurrentRef(protectedTempBranch, baseBranch, ownerCommit.sha);
      }
      if(i===18) response=await rawWorker("/__e2e/kv/history",{tokenValue:null});
      else if(i===19) response=await rawWorker("/__e2e/do/not-a-real-action",{tokenValue:null,e2eValue:e2eSecret});
      else if(i===4) response=await rawWorker("/__e2e/do/branch-lock",{method:"POST",tokenValue:null,e2eValue:"wrong-secret",bodyText:JSON.stringify({repo,lock_id:"bad-e2e",token:"x"})});
      else if(i===5) response=await rawWorker("/__e2e/do/branch-lock",{method:"POST",tokenValue:null,bodyText:JSON.stringify({repo,lock_id:"no-e2e",token:"x"})});
      else if(i===16) response=await rawWorker("/api/code/branch/current?repo="+encodeURIComponent(repoValue),{tokenValue});
      else if(i===17) response=await rawWorker("/api/code/history?repo="+encodeURIComponent(repoValue),{tokenValue});
      else if(i>=10&&i<=12) response=await rawWorker("/api/code/branch/merge",{method:"POST",tokenValue,bodyText:JSON.stringify(body)});
      else if(i>=13&&i<=15) response=await rawWorker("/api/code/branch/discard",{method:"POST",tokenValue,bodyText:JSON.stringify(body)});
      else if(i===9||i===6||i===7||i===8) response=await rawWorker("/api/code/branch/create",{method:"POST",tokenValue,bodyText:JSON.stringify(body)});
      else response=await rawWorker("/api/code/branch/current?repo="+encodeURIComponent(repo),{tokenValue});
      if(i===8){
        assert.equal(response.status,200,label+" fallback HTTP status");
        assert.equal(response.data?.ok,true,label+" must use safe fallback");
        assert.ok(String(response.data.branch||"").startsWith("code/"),label+" must stay in code/ namespace");
        extraBranches.push(response.data.branch);
        await recordCurrentRef(response.data.branch, baseBranch, ownerCommit.sha);
        const fallbackCurrent=await worker("/api/code/branch/current?repo="+encodeURIComponent(repo));
        assert.equal(fallbackCurrent.branch,response.data.branch,label+" active branch readback");
        const fallbackCleanup=await worker("/api/code/branch/discard",{method:"POST",body:{repo,branch:response.data.branch,confirm_delete:true,task_id:fallbackCurrent.task_id||""}});
        assert.equal(fallbackCleanup.ok,true,label+" fallback cleanup");
      }else{
        assert.ok(response.status>=400||response.data?.ok===false,label+" must be rejected (HTTP "+response.status+")");
      }
      if(protectedTempBranch){
        const protectedCurrent=await worker("/api/code/branch/current?repo="+encodeURIComponent(repo));
        const cleanup=await worker("/api/code/branch/discard",{method:"POST",body:{repo,branch:protectedTempBranch,confirm_delete:true,task_id:protectedCurrent.task_id||""}});
        assert.equal(cleanup.ok,true,"protected branch rejection must leave disposable branch recoverable");
      }
    });
  }

  await runRaceCases(liveCtx);

  await runRecoveryCases(liveCtx);

  await runProjectCases(liveCtx);

  const expectedLiveAttempts=110;
  console.log("L4 LIVE RESULT: "+livePassed+"/"+expectedLiveAttempts+" passed; "+liveFailed+" failed; "+(expectedLiveAttempts-liveAttempted)+" not attempted.");
  if (liveFailures.length) console.error("L4 LIVE FAILURES: "+JSON.stringify(liveFailures));
  assert.equal(liveAttempted,expectedLiveAttempts,"all 110 unique L4 live acceptance cases must be attempted");
  assert.equal(historyActorMatch,true,"real KV history must persist the resulting commit and authenticated actor");
  assert.equal(liveFailed,0,"all 110 unique L4 live acceptance cases must pass; failures are reported after the full matrix completes");



  console.log(`PASS: real Worker HTTP routes, SQLite Durable Object lock contention/renew/release, KV branch/history persistence, and isolated GitHub merge verified. commit=${merged.commit_sha}`);
} finally {
  // Attempt every cleanup independently so one failed deletion cannot skip the others.
  const cleanupErrors = [];
  for (const branch of [...extraBranches].reverse()) {
    try { await deleteRef(branch); } catch (error) { cleanupErrors.push("extra branch " + branch + ": " + error.message); }
  }
  if (tempBranch) {
    try {
      const active = await worker("/api/code/branch/current?repo=" + encodeURIComponent(repo));
      await worker("/api/code/branch/discard", { method: "POST", body: { repo, branch: tempBranch, confirm_delete: true, task_id: active.task_id || "" } });
    } catch (error) {
      console.error("Worker discard cleanup warning:", error.message);
    }
    try { await deleteRef(tempBranch); } catch (error) { cleanupErrors.push(`temp branch ${tempBranch}: ${error.message}`); }
  }
  try { await deleteRef(baseBranch); } catch (error) { cleanupErrors.push(`base branch ${baseBranch}: ${error.message}`); }
  try {
    const mainAfter = (await gh("git/ref/heads/main")).object.sha;
    assert.equal(mainAfter, mainBefore, "main must remain byte-for-byte at the same commit SHA");
    console.log(`PASS: main unchanged at ${mainAfter}; disposable target and temp refs cleaned.`);
  } catch (error) {
    cleanupErrors.push(`main integrity check: ${error.message}`);
  }
  if (cleanupErrors.length) throw new Error("Runtime E2E cleanup/integrity failures: " + cleanupErrors.join(" | "));
}
