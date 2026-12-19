"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");
const worker = read("worker.js");
const studio = read("frontend/studio.js");
const chat = read("frontend/index.html");
const uploader = read("scripts/runner-log-stream.py");
const shell = read("scripts/run-test-project-validation.sh");
const workflow = read(".github/workflows/test-project.yml");

test("RUNNER-DELIVERY-001: OIDC acquisition failure has a safe category and never serializes credentials", () => {
  const harness = String.raw`
import importlib.util, json, os, pathlib, sys, urllib.error
spec = importlib.util.spec_from_file_location("uploader", sys.argv[1])
m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
os.environ["ACTIONS_ID_TOKEN_REQUEST_URL"] = "https://token.invalid"
os.environ["ACTIONS_ID_TOKEN_REQUEST_TOKEN"] = "private-request-token-never-print"
def fail(*args, **kwargs):
    raise urllib.error.HTTPError("https://token.invalid", 401, "unauthorized", {}, None)
m.urllib.request.urlopen = fail
try:
    m.oidc_token(7, 8)
    raise AssertionError("expected OIDC failure")
except m.RunnerLogError as e:
    result = m.safe_diagnostic_payload(e)
    assert result["category"] == "oidc_fetch_failed"
    assert result["http_status"] == 401
    assert result["last_success_sequence"] == 7
    assert result["source_sequence"] == 8
    encoded = json.dumps(result)
    assert "private-request-token-never-print" not in encoded
print("ok")
`;
  const result = spawnSync("python3", ["-c", harness, path.join(root, "scripts/runner-log-stream.py")], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr || result.stdout);
});

test("RUNNER-DELIVERY-002: Gateway 401/403/503 errors expose only HTTP status and allowlisted refusal code", () => {
  const harness = String.raw`
import importlib.util, io, json, pathlib, sys, urllib.error
spec = importlib.util.spec_from_file_location("uploader", sys.argv[1])
m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
for status, code in [(401, "runner_oidc_invalid"), (403, "runner_oidc_scope_mismatch"), (503, "runner_request_index_unavailable")]:
    body = json.dumps({"code": code, "msg": code, "diagnostic": {
      "claims": {"mismatches": {"run_id": {"expected": "50313239836", "actual": "50313204499"}}},
      "task_record": {
        "mismatches": {"target_run_id": {"expected": "50313239836", "actual": "50313204499"}},
        "current_mcp_request_mismatches": {
          "target_workflow": {"expected": "test-project.yml", "actual": "workbench-github-write.yml"},
          "target_ref": {"expected": "ci/terminal-acceptance-20261218", "actual": "main"}
        }
      },
      "do_binding": {"mismatches": {"target_run_id": {"expected": "50313239836", "actual": "50313204499"}}},
      "run_ids": {"expected_target_run_id": "50313239836", "do_relay_run_id": "50313204499"}
    }}).encode()
    def fail(*args, **kwargs):
        raise urllib.error.HTTPError("https://gateway.invalid", status, "rejected", {}, io.BytesIO(body))
    m.urllib.request.urlopen = fail
    try:
        m.post_line("https://gateway.invalid/logs", "secret-token", {"line":"safe"}, 4, 5)
        raise AssertionError("expected Gateway refusal")
    except m.RunnerLogError as e:
        result = m.safe_diagnostic_payload(e)
        assert result["category"] == "gateway_http_rejected"
        assert result["http_status"] == status
        assert result["refusal_code"] == code
        assert result["refusal_code_source"] == "gateway_response"
        assert result["response_body_kind"] == "json"
        assert result["refusal_details"]["claims"]["mismatches"]["run_id"]["actual"] == "50313204499"
        assert result["refusal_details"]["task_record"]["mismatches"]["target_run_id"]["actual"] == "50313204499"
        assert result["refusal_details"]["task_record"]["current_mcp_request_mismatches"]["target_workflow"]["actual"] == "workbench-github-write.yml"
        assert result["refusal_details"]["do_binding"]["mismatches"]["target_run_id"]["actual"] == "50313204499"
        assert result["refusal_details"]["run_ids"]["expected_target_run_id"] == "50313239836"
        assert result["last_success_sequence"] == 4
        assert "secret-token" not in json.dumps(result)
print("ok")
`;
  const result = spawnSync("python3", ["-c", harness, path.join(root, "scripts/runner-log-stream.py")], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr || result.stdout);
});

test("RUNNER-DELIVERY-003: retry after a partial write preserves last successful Gateway sequence", () => {
  const harness = String.raw`
import importlib.util, os, pathlib, sys, tempfile
spec = importlib.util.spec_from_file_location("uploader", sys.argv[1])
m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
with tempfile.TemporaryDirectory() as d:
    log = pathlib.Path(d) / "runner.log"; done = pathlib.Path(d) / "done"
    log.write_text("first\nsecond\n", encoding="utf-8"); done.touch()
    os.environ.update({
      "GATEWAY_RUNNER_LOG_URL":"https://gateway.invalid/logs", "REQUEST_ID":"mcp-"+"a"*48,
      "TASK_ID":"task-12345678-1234-4234-9234-123456789abc",
      "GITHUB_REPOSITORY":"tianxin1300/openmanus-gateway", "GITHUB_RUN_ID":"50304914498",
      "GITHUB_RUN_ATTEMPT":"1", "GITHUB_SHA":"c"*40, "GITHUB_JOB":"runner-log-stream",
      "RUNNER_LOG_WORKFLOW":"test-project.yml"
    })
    m.oidc_token = lambda *a: "ephemeral-token"
    calls = []; second_failed = [False]
    def post(endpoint, token, payload, last=0, source=0, secrets=None):
        calls.append(dict(payload))
        if payload.get("line") == "second" and not second_failed[0]:
            second_failed[0] = True
            raise m.RunnerLogError("gateway_http_rejected", 503, "temporary_unavailable", last, source)
        return last + 1
    m.post_line = post
    old_argv = sys.argv; sys.argv = ["uploader", "--file", str(log), "--done-file", str(done)]
    try: m.main()
    finally: sys.argv = old_argv
    assert second_failed[0]
    assert [x.get("source_sequence") for x in calls if x.get("event_type") != "stream_complete"] == [1,2,2]
    assert calls[-1]["event_type"] == "stream_complete"
    assert all(x.get("line") != "ephemeral-token" for x in calls)
print("ok")
`;
  const result = spawnSync("python3", ["-c", harness, path.join(root, "scripts/runner-log-stream.py")], { encoding: "utf8", timeout: 10000 });
  assert.equal(result.status, 0, result.stderr || result.stdout);
});

test("RUNNER-DELIVERY-004: Gateway receipt distinguishes no logs, partial receipt and persisted-but-not-pushed", () => {
  const start = worker.indexOf('if (path === "/api/code/mcp/status" && request.method === "GET")');
  const end = worker.indexOf("// ---- v105", start);
  const route = worker.slice(start, end);
  assert.match(route, /log_delivery_state:[\s\S]*?"not_received"/);
  assert.match(route, /"partial"/);
  assert.match(route, /"persisted_not_pushed"/);
  assert.match(route, /last_received_record/);
  assert.match(route, /log_sequence/);
  const runner = worker.slice(worker.indexOf("export class CodeRunnerDO"), worker.indexOf("export default WORKER_DEFAULT"));
  assert.match(runner, /txn\.put\("last_received_record"/);
  assert.match(runner, /action === "mark-pushed"/);
  assert.match(runner, /last_pushed_sequence/);
  assert.match(runner, /eventType === "stream_complete"/);
});

test("RUNNER-DELIVERY-005: normal SSE EOF is silent; real HTTP/network failures are classified and sequence resumes", () => {
  const start = studio.indexOf("function connectRunnerTerminal(requestId, taskId, repo)");
  const end = studio.indexOf("function renderMcpTaskStatus(data)", start);
  const connect = studio.slice(start, end);
  assert.match(connect, /if \(part\.done\) \{[\s\S]*?reconnect silently/);
  assert.doesNotMatch(connect, /part\.done\)[\s\S]{0,180}连接中断/);
  assert.match(connect, /HTTP\\s\+\(\\d\{3\}\)/);
  assert.match(connect, /network_error/);
  assert.match(connect, /runnerLastSeq/);
  assert.match(connect, /Last-Event-ID/);
  assert.match(worker, /"Access-Control-Allow-Headers": "Content-Type,Authorization,Last-Event-ID"/);
  assert.match(worker, /request\.headers\.get\("Last-Event-ID"\)/);
  assert.match(worker, /mark-pushed/);
});

test("RUNNER-DELIVERY-006: direct dispatch returns human text and keeps raw JSON only in expandable details beside task receipt", () => {
  const start = worker.indexOf("async function runWorkChat(o) {");
  const end = worker.indexOf("\nfunction fsAgentSystem(cx)", start);
  const direct = worker.slice(start, end);
  assert.match(direct, /dispatchReply = "已受理，正在等待 Runner 执行。"/);
  assert.match(direct, /text: result\.text/);
  assert.match(chat, /am\.dispatchReceipt\.rawDetails = dispatchReceiptRawDetails\(reply, dispatchStep\)/);
  assert.match(chat, /function dispatchReceiptRawDetails\(reply, dispatchStep\)/);
  assert.match(chat, /reply = dispatchReceiptHumanReply\(reply, dispatchStep\)/);
  const replyStart = chat.indexOf("function dispatchReceiptHumanReply(");
  const replyEnd = chat.indexOf("\nasync function requestReply(", replyStart);
  assert.ok(replyStart >= 0 && replyEnd > replyStart);
  const sandbox = {};
  require("node:vm").runInNewContext(chat.slice(replyStart, replyEnd) + "\nglobalThis.subject = dispatchReceiptHumanReply;", sandbox);
  const raw = JSON.stringify({ target_workflow: "test-project.yml", target_run_id: "50313239836" });
  const human = "已受理，正在等待 Runner 执行。";
  assert.equal(sandbox.subject(raw, { ok: true }), human, "reply equal to raw JSON must be replaced");
  assert.equal(sandbox.subject("accepted " + raw + " trailing", { ok: true }), human, "reply containing JSON must be replaced");
  assert.equal(sandbox.subject(raw, { ok: false }), "调度未受理，具体原因请展开下方原始详情。");
  assert.match(chat, /dispatch-receipt-details/);
  assert.match(chat, /调度原始详情/);
  assert.match(chat, /raw\.textContent = String\(receipt\.rawDetails\)/);
  assert.match(chat, /dispatch-receipt-id/);
  assert.match(chat, /打开开发台任务与 Runner 终端/);
});

test("RUNNER-DELIVERY-007: test result and log-delivery failure are reported as separate outcomes", () => {
  assert.match(shell, /CODE_TEST_RESULT:/);
  assert.match(shell, /RUNNER_LOG_DELIVERY_RESULT: failed/);
  assert.match(shell, /This is a delivery failure, not a test assertion failure/);
  assert.match(shell, /runner-log-stream\.stderr/);
  assert.match(uploader, /last_success_sequence/);
  assert.match(uploader, /refusal_code/);
  assert.match(uploader, /gateway_http_rejected_without_safe_code/);
  assert.match(uploader, /refusal_details/);
  assert.match(uploader, /oidc_fetch_failed/);
  assert.doesNotMatch(uploader, /print\([^\n]*(token|credential)/i);
  assert.match(workflow, /test_result: \$\{\{ steps\.validation\.outputs\.test_result \}\}/);
  assert.match(workflow, /delivery_result: \$\{\{ steps\.validation\.outputs\.delivery_result \}\}/);
  assert.match(workflow, /name: Runner log delivery outcome gate/);
  assert.match(workflow, /needs\.runner-log-stream\.outputs\.delivery_result == 'failed'/);
  assert.doesNotMatch(workflow, /needs\.runner-log-stream\.outputs\.test_result == 'passed'/);
  const gate = worker.slice(worker.indexOf("const deliveryGate ="), worker.indexOf("} else if (runnerStream", worker.indexOf("const deliveryGate =")));
  assert.match(worker, /record\.conclusion = live\.conclusion \|\| null/);
  assert.match(gate, /record\.test_conclusion = testConclusion/);
  assert.match(gate, /record\.delivery_conclusion = deliveryConclusion/);
  assert.match(gate, /test_failure: testConclusion === "failure"/);
  assert.match(gate, /delivery_failure: deliveryConclusion === "failure"/);
  assert.match(gate, /runner_dispatch_identity_immutable/);
  assert.match(worker, /code:mcp-operation:/);
  assert.match(worker, /log_sequence: Number\(logSnapshot && logSnapshot\.sequence/);
  assert.match(worker, /gateway_received_count: Number\(logSnapshot && logSnapshot\.sequence/);
  assert.match(worker, /last_success_sequence: Number\(logSnapshot && logSnapshot\.uploader_confirmed_count/);
  assert.match(worker, /uploader_confirmed_count: Number\(logSnapshot && logSnapshot\.uploader_confirmed_count/);
  assert.match(worker, /stream_complete_received: !!\(logSnapshot && logSnapshot\.last_received_record/);
  assert.match(studio, /item\("测试结论", data\.test_conclusion/);
  assert.match(studio, /item\("投递结论", data\.delivery_conclusion/);
  assert.match(studio, /item\("最后成功 sequence", data\.last_success_sequence/);
  assert.match(studio, /item\("stream_complete", data\.stream_complete_received/);
});


test("RUNNER-DELIVERY-002B: Gateway HTTP rejection without a JSON code still records a non-null safe refusal code", () => {
  const harness = String.raw`
import importlib.util, io, json, pathlib, sys, urllib.error
spec = importlib.util.spec_from_file_location("uploader", sys.argv[1])
m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
def fail(*args, **kwargs):
    raise urllib.error.HTTPError("https://gateway.invalid/logs", 403, "forbidden", {}, io.BytesIO(b"<html>edge denied</html>"))
m.urllib.request.urlopen = fail
try:
    m.post_line("https://gateway.invalid/logs", "secret-token", {"line":"safe"}, 0, 1)
    raise AssertionError("expected Gateway rejection")
except m.RunnerLogError as error:
    result = m.safe_diagnostic_payload(error)
    assert result["http_status"] == 403
    assert result["refusal_code"] == "gateway_http_403_non_json"
    assert result["refusal_code_source"] == "non_json_403_classification"
    assert result["response_body_kind"] == "non_json"
    assert result["last_success_sequence"] == 0
    assert result["source_sequence"] == 1
    assert "secret-token" not in json.dumps(result)
print("ok") 
`;
  const result = spawnSync("python3", ["-c", harness, path.join(root, "scripts/runner-log-stream.py")], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr || result.stdout);
});


test("RUNNER-DELIVERY-008: uploader-confirmed source sequence and Gateway receive sequence are stored and returned independently", () => {
  const start = worker.indexOf('if (path === "/api/code/mcp/status" && request.method === "GET")');
  const end = worker.indexOf("// ---- v105", start);
  const route = worker.slice(start, end);
  assert.match(route, /gateway_received_count: Number\(logSnapshot && logSnapshot\.sequence/);
  assert.match(route, /uploader_confirmed_count: Number\(logSnapshot && logSnapshot\.uploader_confirmed_count/);
  assert.match(route, /last_success_sequence: Number\(logSnapshot && logSnapshot\.uploader_confirmed_count/);
  const runner = worker.slice(worker.indexOf("export class CodeRunnerDO"), worker.indexOf("export default WORKER_DEFAULT"));
  assert.match(runner, /txn\.put\("uploader_confirmed_count", uploaderConfirmedCount\)/);
  assert.match(runner, /sequence, source_sequence: sourceSequence, uploader_confirmed_count: uploaderConfirmedCount/);
  assert.match(runner, /uploader_confirmed_count: uploaderConfirmedCount/);
  assert.match(worker, /gateway_received_count: Number\(snapshot\.sequence \|\| cursor\)/);
});


test("RUNNER-DELIVERY-009: uploader source acknowledgements and Gateway receive sequence advance independently", () => {
  assert.match(uploader, /"uploader_confirmed_count": source_sequence/);
  assert.match(uploader, /gateway_received_sequence = post_line/);
  assert.match(uploader, /"gateway_received_count": gateway_received_sequence/);
  const runner = worker.slice(worker.indexOf("export class CodeRunnerDO"), worker.indexOf("export default WORKER_DEFAULT"));
  assert.match(runner, /uploaderConfirmedInput > sourceSequence/);
  assert.match(runner, /txn\.put\("uploader_confirmed_count", uploaderConfirmedCount\)/);
});
