#!/usr/bin/env python3
"""Stream task-bound Runner output with safe, machine-readable delivery diagnostics."""
import argparse
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request


AUDIENCE = "openmanus-runner-log-v1"
SAFE_CODE = re.compile(r"^[a-zA-Z0-9_.:-]{1,96}$")


SAFE_DIAGNOSTIC_FIELDS = {
    "repository", "workflow", "workflow_ref", "ref", "run_id", "run_attempt",
    "sha", "request_id", "task_id", "repo", "target_workflow", "target_ref",
    "target_request_id", "target_run_id", "relay_run_id", "head_sha",
    "expected_target_run_id", "task_target_run_id", "task_relay_run_id",
    "do_target_run_id", "do_relay_run_id", "do_run_id_alias", "record_present", "owner_matches"
}


def safe_refusal_details(value):
    if not isinstance(value, dict):
        return {}
    safe = {}
    mismatches = value.get("mismatches")
    if isinstance(mismatches, dict):
        clean = {}
        for field, pair in mismatches.items():
            if field not in SAFE_DIAGNOSTIC_FIELDS or not isinstance(pair, dict):
                continue
            clean[field] = {
                key: str(pair.get(key, ""))[:256]
                for key in ("expected", "actual")
            }
        if clean:
            safe["mismatches"] = clean
    for group in ("claims", "task_record", "do_binding"):
        group_value = value.get(group)
        if isinstance(group_value, dict):
            group_mismatches = group_value.get("mismatches")
            clean_mismatches = {}
            if isinstance(group_mismatches, dict):
                for field, pair in group_mismatches.items():
                    if field not in SAFE_DIAGNOSTIC_FIELDS or not isinstance(pair, dict):
                        continue
                    clean_mismatches[field] = {
                        key: str(pair.get(key, ""))[:256]
                        for key in ("expected", "actual")
                    }
            pointer_mismatches = group_value.get("current_mcp_request_mismatches")
            clean_pointer_mismatches = {}
            if isinstance(pointer_mismatches, dict):
                for field, pair in pointer_mismatches.items():
                    if field not in SAFE_DIAGNOSTIC_FIELDS or not isinstance(pair, dict):
                        continue
                    clean_pointer_mismatches[field] = {
                        key: str(pair.get(key, ""))[:256]
                        for key in ("expected", "actual")
                    }
            safe[group] = {
                "mismatches": clean_mismatches,
                "current_mcp_request_mismatches": clean_pointer_mismatches
            }
    values = value.get("run_ids")
    if isinstance(values, dict):
        clean = {
            key: str(item)[:256]
            for key, item in values.items()
            if key in SAFE_DIAGNOSTIC_FIELDS
        }
        if clean:
            safe["run_ids"] = clean
    if "expected_target_run_id" in value:
        safe["expected_target_run_id"] = str(value["expected_target_run_id"])[:256]
    return safe


class RunnerLogError(Exception):
    def __init__(self, category, http_status=None, refusal_code="", last_success_sequence=0, source_sequence=0,
                 refusal_details=None, refusal_code_source="", response_body_kind="",
                 response_metadata=None, response_body_excerpt=""):
        super().__init__(category)
        self.category = category
        self.http_status = int(http_status or 0)
        self.refusal_code = refusal_code if SAFE_CODE.fullmatch(str(refusal_code or "")) else ""
        self.last_success_sequence = int(last_success_sequence or 0)
        self.source_sequence = int(source_sequence or 0)
        self.refusal_details = safe_refusal_details(refusal_details)
        self.refusal_code_source = str(refusal_code_source or "")[:48]
        self.response_body_kind = str(response_body_kind or "")[:48]
        metadata = response_metadata if isinstance(response_metadata, dict) else {}
        self.response_metadata = {
            key: str(metadata.get(key, ""))[:160]
            for key in ("server", "cf_ray", "content_type", "cf_mitigated")
            if metadata.get(key)
        }
        self.response_body_excerpt = str(response_body_excerpt or "")[:512]


def secret_values():
    names = (
        "SECRET_CANARY", "OPENMANUS_USER_TOKEN", "GH_TOKEN", "GITHUB_TOKEN",
        "CLOUDFLARE_API_TOKEN", "CLOUDFLARE_API_KEY", "CF_API_TOKEN",
        "OPENROUTER_KEYS", "WORKBENCH_E2E_SECRET", "WORKER_TEST_TOKEN",
        "BOOTSTRAP_SECRET", "ACTIONS_ID_TOKEN_REQUEST_TOKEN"
    )
    values = []
    for name in names:
        value = os.environ.get(name, "")
        if not value:
            continue
        if len(value) >= 4:
            values.append(value)
        if name == "OPENROUTER_KEYS":
            values.extend(part.strip() for part in value.split(",") if len(part.strip()) >= 4)
        if "\n" in value or "\r" in value:
            values.extend(part for part in value.splitlines() if len(part) >= 4)
    for name, value in os.environ.items():
        if any(marker in name.upper() for marker in ("_TOKEN", "_SECRET", "_PASSWORD", "_API_KEY", "_PRIVATE_KEY")):
            if value and len(value) >= 8:
                values.append(value)
    return sorted(set(values), key=len, reverse=True)


def redact_line(line, secrets):
    for secret in secrets:
        if secret:
            line = line.replace(secret, "[REDACTED]")
    return line


def oidc_token(last_success_sequence=0, source_sequence=0):
    endpoint = os.environ.get("ACTIONS_ID_TOKEN_REQUEST_URL", "")
    request_token = os.environ.get("ACTIONS_ID_TOKEN_REQUEST_TOKEN", "")
    if not endpoint or not request_token:
        raise RunnerLogError("oidc_unavailable", last_success_sequence=last_success_sequence, source_sequence=source_sequence)
    separator = "&" if "?" in endpoint else "?"
    url = endpoint + separator + urllib.parse.urlencode({"audience": AUDIENCE})
    request = urllib.request.Request(url, headers={"Authorization": "Bearer " + request_token})
    try:
        with urllib.request.urlopen(request, timeout=15) as response:
            payload = json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as error:
        raise RunnerLogError("oidc_fetch_failed", error.code, last_success_sequence=last_success_sequence, source_sequence=source_sequence)
    except Exception:
        raise RunnerLogError("oidc_fetch_failed", last_success_sequence=last_success_sequence, source_sequence=source_sequence)
    value = payload.get("value", "") if isinstance(payload, dict) else ""
    if not value:
        raise RunnerLogError("oidc_token_missing", last_success_sequence=last_success_sequence, source_sequence=source_sequence)
    return value


def safe_response_excerpt(raw, secrets=None):
    value = raw.decode("utf-8", errors="replace") if isinstance(raw, (bytes, bytearray)) else str(raw or "")
    for secret in secrets or []:
        if secret:
            value = value.replace(secret, "[REDACTED]")
    value = re.sub(r"(?i)bearer\s+[^\s\"'<>]+", "Bearer [REDACTED]", value)
    value = re.sub(r"\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b", "[REDACTED_JWT]", value)
    value = re.sub(r"(?i)(token|secret|password|authorization)([\"']?\s*[:=]\s*[\"']?)[^\"'\s<,}]+", r"\1\2[REDACTED]", value)
    return re.sub(r"\s+", " ", value).strip()[:512]


def post_line(endpoint, token, payload, last_success_sequence=0, source_sequence=0, secrets=None):
    body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    request = urllib.request.Request(
        endpoint, data=body, method="POST",
        headers={
            "Authorization": "Bearer " + token,
            "Content-Type": "application/json",
            "Accept": "application/json",
            "User-Agent": "openmanus-runner-log-stream"
        }
    )
    try:
        with urllib.request.urlopen(request, timeout=15) as response:
            raw = response.read()
            if response.status not in (200, 202):
                raise RunnerLogError("gateway_http_rejected", response.status, last_success_sequence=last_success_sequence, source_sequence=source_sequence)
            try:
                result = json.loads(raw.decode("utf-8"))
            except Exception:
                raise RunnerLogError("gateway_invalid_ack", response.status, last_success_sequence=last_success_sequence, source_sequence=source_sequence)
            if not isinstance(result, dict) or result.get("ok") is not True:
                code = result.get("msg", "") if isinstance(result, dict) else ""
                raise RunnerLogError("gateway_refused", response.status, code, last_success_sequence, source_sequence)
            sequence = result.get("sequence")
            if not isinstance(sequence, int) or sequence < 0:
                raise RunnerLogError("gateway_invalid_ack", response.status, last_success_sequence=last_success_sequence, source_sequence=source_sequence)
            return sequence
    except urllib.error.HTTPError as error:
        refusal_code = ""
        refusal_details = {}
        response_body_kind = "empty"
        response_metadata = {}
        raw_error_body = b""
        try:
            headers = error.headers
            if headers:
                response_metadata = {
                    "server": headers.get("Server", ""),
                    "cf_ray": headers.get("CF-Ray", ""),
                    "content_type": headers.get("Content-Type", ""),
                    "cf_mitigated": headers.get("cf-mitigated", "")
                }
            raw_error_body = error.read(8192)
            if raw_error_body:
                try:
                    error_payload = json.loads(raw_error_body.decode("utf-8", errors="replace"))
                    if isinstance(error_payload, dict):
                        response_body_kind = "json"
                        refusal_code = error_payload.get("code") or error_payload.get("msg") or ""
                        refusal_details = error_payload.get("diagnostic") or {}
                    else:
                        response_body_kind = "json_non_object"
                except Exception:
                    response_body_kind = "non_json"
        except Exception:
            response_body_kind = "unreadable"
        if SAFE_CODE.fullmatch(str(refusal_code or "")):
            code_source = "gateway_response"
        elif error.code == 403 and response_body_kind == "non_json" and (
            str(response_metadata.get("server", "")).lower() == "cloudflare" or response_metadata.get("cf_ray")
        ):
            code_source = "cloudflare_response_metadata"
            refusal_code = "cloudflare_http_403_non_json"
        elif error.code == 403 and response_body_kind == "non_json":
            code_source = "non_json_403_classification"
            refusal_code = "gateway_http_403_non_json"
        else:
            code_source = "safe_fallback"
            refusal_code = "gateway_http_rejected_without_safe_code"
        raise RunnerLogError(
            "gateway_http_rejected", error.code, refusal_code, last_success_sequence, source_sequence,
            refusal_details=refusal_details, refusal_code_source=code_source,
            response_body_kind=response_body_kind, response_metadata=response_metadata,
            response_body_excerpt=safe_response_excerpt(raw_error_body, [token] + list(secrets or []))
        )
    except RunnerLogError:
        raise
    except Exception:
        raise RunnerLogError("gateway_network_error", last_success_sequence=last_success_sequence, source_sequence=source_sequence)


def safe_diagnostic_payload(error):
    return {
        "event": "runner_log_delivery_error",
        "category": error.category,
        "http_status": error.http_status or None,
        "refusal_code": error.refusal_code or ("gateway_http_rejected_without_safe_code" if error.category == "gateway_http_rejected" else None),
        "refusal_code_source": error.refusal_code_source or None,
        "response_body_kind": error.response_body_kind or None,
        "response_metadata": error.response_metadata or None,
        "response_body_excerpt": error.response_body_excerpt or None,
        "refusal_details": error.refusal_details or None,
        "last_success_sequence": error.last_success_sequence,
        "source_sequence": error.source_sequence
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--file", required=True)
    parser.add_argument("--done-file", required=True)
    args = parser.parse_args()

    endpoint = os.environ.get("GATEWAY_RUNNER_LOG_URL", "")
    request_id = os.environ.get("REQUEST_ID", "")
    task_id = os.environ.get("TASK_ID", "")
    repo = os.environ.get("GITHUB_REPOSITORY", "")
    run_id = os.environ.get("GITHUB_RUN_ID", "")
    sha = os.environ.get("GITHUB_SHA", "")
    job_id = os.environ.get("RUNNER_LOG_SOURCE_JOB") or os.environ.get("GITHUB_JOB", "")
    run_attempt = os.environ.get("GITHUB_RUN_ATTEMPT", "1")
    workflow = os.environ.get("RUNNER_LOG_WORKFLOW", "")
    step = os.environ.get("RUNNER_LOG_STEP", "Workbench Runner")
    if not endpoint.startswith("https://") or not request_id or not task_id or not repo or not run_id or not sha or not job_id or not workflow:
        raise RunnerLogError("runner_context_invalid")
    if not run_attempt.isdigit() or not 1 <= int(run_attempt) <= 1000:
        raise RunnerLogError("runner_attempt_invalid")

    offset = 0
    source_sequence = 0
    # last_success_sequence is the uploader-confirmed source count;
    # gateway_received_sequence is the independent sequence returned by Gateway.
    last_success_sequence = 0
    gateway_received_sequence = 0
    pending = ""
    token = ""
    token_refresh_at = 0.0
    secrets = secret_values()

    while True:
        try:
            with open(args.file, "rb") as stream:
                stream.seek(offset)
                chunk = stream.read()
                offset = stream.tell()
            if chunk:
                pending += chunk.decode("utf-8", errors="replace")
        except FileNotFoundError:
            pass

        lines = pending.split("\n")
        pending = lines.pop()
        if os.path.exists(args.done_file) and pending:
            lines.append(pending)
            pending = ""
        for raw_line in lines:
            raw_line = raw_line.rstrip("\r")
            if not raw_line:
                continue
            source_sequence += 1
            if not token or time.monotonic() >= token_refresh_at:
                token = oidc_token(last_success_sequence, source_sequence)
                if token not in secrets:
                    secrets.append(token)
                token_refresh_at = time.monotonic() + 180
            line = redact_line(raw_line, secrets + ([token] if token else []))
            payload = {
                "request_id": request_id, "task_id": task_id, "repo": repo,
                "workflow": workflow, "run_id": run_id, "sha": sha, "job_id": job_id,
                "source_attempt": int(run_attempt), "step": step,
                "source_sequence": source_sequence, "uploader_confirmed_count": source_sequence,
                "line": line[:8000]
            }
            delivered = False
            last_error = None
            for attempt in range(5):
                try:
                    gateway_received_sequence = post_line(
                        endpoint, token, payload, last_success_sequence, source_sequence, secrets=secrets
                    )
                    last_success_sequence = source_sequence
                    delivered = True
                    break
                except RunnerLogError as error:
                    last_error = error
                    if error.category == "gateway_http_rejected" and error.http_status == 401 and attempt < 4:
                        token = oidc_token(last_success_sequence, source_sequence)
                        if token not in secrets:
                            secrets.append(token)
                        token_refresh_at = time.monotonic() + 180
                    elif error.http_status in (408, 429, 500, 502, 503, 504) and attempt < 4:
                        time.sleep(min(2 ** attempt, 8))
                    elif error.category == "gateway_network_error" and attempt < 4:
                        time.sleep(min(2 ** attempt, 8))
                    else:
                        break
            if not delivered:
                if last_error:
                    raise last_error
                raise RunnerLogError("gateway_delivery_failed", last_success_sequence=last_success_sequence, source_sequence=source_sequence)

        if os.path.exists(args.done_file):
            break
        time.sleep(0.5)

    # A final marker lets Gateway distinguish a complete stream from a partial delivery.
    source_sequence += 1
    if not token or time.monotonic() >= token_refresh_at:
        token = oidc_token(last_success_sequence, source_sequence)
    marker = {
        "request_id": request_id, "task_id": task_id, "repo": repo, "workflow": workflow,
        "run_id": run_id, "sha": sha, "job_id": job_id, "source_attempt": int(run_attempt),
        "step": step, "source_sequence": source_sequence, "event_type": "stream_complete",
        "line": "Runner log stream completed"
    }
    marker["uploader_confirmed_count"] = source_sequence
    gateway_received_sequence = post_line(
        endpoint, token, marker, last_success_sequence, source_sequence, secrets=secrets
    )
    last_success_sequence = source_sequence
    print(json.dumps({
        "event": "runner_log_stream_complete",
        "uploader_confirmed_count": last_success_sequence,
        "gateway_received_count": gateway_received_sequence
    }, separators=(",", ":")))


if __name__ == "__main__":
    try:
        main()
    except RunnerLogError as error:
        print(json.dumps(safe_diagnostic_payload(error), separators=(",", ":")), file=sys.stderr)
        sys.exit(1)
    except Exception:
        print(json.dumps({
            "event": "runner_log_delivery_error", "category": "runner_internal_error",
            "http_status": None, "refusal_code": None,
            "last_success_sequence": 0, "source_sequence": 0
        }, separators=(",", ":")), file=sys.stderr)
        sys.exit(1)
