"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

test("Runner HTTP 403 diagnostics retain an explicit edge refusal code and safe response metadata", () => {
  const script = path.resolve(__dirname, "../scripts/runner-log-stream.py");
  const harness = [
    "import email.message",
    "import importlib.util",
    "import io",
    "import pathlib",
    "import sys",
    "import urllib.error",
    "script = pathlib.Path(sys.argv[1])",
    "spec = importlib.util.spec_from_file_location('runner_log_stream', script)",
    "module = importlib.util.module_from_spec(spec)",
    "spec.loader.exec_module(module)",
    "headers = email.message.Message()",
    "headers['Server'] = 'cloudflare'",
    "headers['CF-Ray'] = 'a6c2477b386f6f4e-CDG'",
    "headers['Content-Type'] = 'text/html; charset=UTF-8'",
    "body = b'<html>Cloudflare denied secret=artifact-secret-xyz</html>'",
    "error = urllib.error.HTTPError('https://gateway.invalid/api/code/runner/logs', 403, 'Forbidden', headers, io.BytesIO(body))",
    "captured = {}",
    "def reject(request, timeout=0):",
    "    captured['request'] = request",
    "    captured['timeout'] = timeout",
    "    raise error",
    "module.urllib.request.urlopen = reject",
    "try:",
    "    module.post_line('https://gateway.invalid/api/code/runner/logs', 'ephemeral-oidc-token', {'line': 'safe test'}, last_success_sequence=7, source_sequence=8, secrets=['artifact-secret-xyz'])",
    "    raise AssertionError('403 response was accepted')",
    "except module.RunnerLogError as failure:",
    "    assert failure.refusal_code == 'cloudflare_http_403_non_json'",
    "    assert failure.refusal_code_source == 'cloudflare_response_metadata'",
    "    assert failure.response_body_kind == 'non_json'",
    "    assert failure.last_success_sequence == 7",
    "    assert failure.source_sequence == 8",
    "    payload = module.safe_diagnostic_payload(failure)",
    "    assert payload['refusal_code'] == 'cloudflare_http_403_non_json'",
    "    assert payload['response_metadata']['cf_ray'] == 'a6c2477b386f6f4e-CDG'",
    "    assert payload['response_metadata']['server'] == 'cloudflare'",
    "    assert 'artifact-secret-xyz' not in payload['response_body_excerpt']",
    "    assert 'Cloudflare denied' in payload['response_body_excerpt']",
    "request = captured['request']",
    "assert request.get_header('Accept') == 'application/json'",
    "assert request.get_header('User-agent') == 'openmanus-runner-log-stream'",
    "assert request.get_header('Authorization') == 'Bearer ephemeral-oidc-token'"
  ].join("\n");
  const result = spawnSync("python3", ["-c", harness, script], {
    encoding: "utf8",
    timeout: 10000,
    env: { ...process.env }
  });
  assert.equal(result.status, 0, result.stderr || result.stdout || "Python HTTP diagnostics harness failed");
});
