"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

test("Runner log uploader delivers sanitized lines before the producer marks the run complete", () => {
  const script = path.resolve(__dirname, "../scripts/runner-log-stream.py");
  const harness = String.raw`
import importlib.util
import os
import pathlib
import sys
import tempfile
import threading
import time

script = pathlib.Path(sys.argv[1])
spec = importlib.util.spec_from_file_location("runner_log_stream", script)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

with tempfile.TemporaryDirectory() as temp:
    log_file = pathlib.Path(temp) / "runner.log"
    done_file = pathlib.Path(temp) / "runner.done"
    log_file.write_text("", encoding="utf-8")
    os.environ.update({
        "GATEWAY_RUNNER_LOG_URL": "https://gateway.invalid/api/code/runner/logs",
        "REQUEST_ID": "mcp-" + "a" * 48,
        "TASK_ID": "task-12345678-1234-4234-9234-123456789abc",
        "GITHUB_REPOSITORY": "tianxin1300/openmanus-gateway",
        "GITHUB_RUN_ID": "50273377967",
        "GITHUB_RUN_ATTEMPT": "1",
        "GITHUB_SHA": "c" * 40,
        "GITHUB_JOB": "runner-log-stream",
        "RUNNER_LOG_WORKFLOW": "test-project.yml",
        "SECRET_CANARY": "canary-secret-value-123456"
    })
    module.oidc_token = lambda *args: "ephemeral-oidc-token"
    delivered = []
    delivery_lock = threading.Lock()

    def capture(endpoint, token, payload, last_success_sequence=0, source_sequence=0, secrets=None):
        with delivery_lock:
            delivered.append(dict(payload))
        return int(last_success_sequence or 0) + 1

    module.post_line = capture
    sys.argv = [str(script), "--file", str(log_file), "--done-file", str(done_file)]
    failures = []

    def run_uploader():
        try:
            module.main()
        except BaseException as error:
            failures.append(repr(error))

    thread = threading.Thread(target=run_uploader, daemon=True)
    thread.start()

    with log_file.open("a", encoding="utf-8") as output:
        output.write("L1 test started\n")
        output.write("credential=canary-secret-value-123456\n")
        output.flush()

    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        with delivery_lock:
            if len(delivered) >= 2:
                break
        time.sleep(0.05)

    with delivery_lock:
        captured = list(delivered)
    assert len(captured) >= 2, "uploader did not forward appended log lines while the producer was active"
    assert not done_file.exists(), "log delivery happened only after the producer completed"
    assert captured[0]["line"] == "L1 test started"
    assert captured[1]["line"] == "credential=[REDACTED]"
    assert captured[0]["task_id"] == os.environ["TASK_ID"]
    assert captured[0]["request_id"] == os.environ["REQUEST_ID"]
    assert captured[0]["run_id"] == os.environ["GITHUB_RUN_ID"]
    assert captured[0]["source_attempt"] == 1
    assert all(item["line"] != "credential=canary-secret-value-123456" for item in captured)

    done_file.touch()
    thread.join(timeout=5)
    assert not thread.is_alive(), "uploader did not stop after the done marker"
    assert not failures, "uploader failed: " + "; ".join(failures)
`;
  const result = spawnSync("python3", ["-c", harness, script], {
    encoding: "utf8",
    timeout: 10000,
    env: { ...process.env }
  });
  assert.equal(result.status, 0, result.stderr || result.stdout || "Python streaming harness failed");
});
