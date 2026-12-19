import base64, json, os, re
v = os.environ
if v["REPOSITORY"] != v["CURRENT_REPOSITORY"] or v["REPOSITORY"] != "tianxin1300/openmanus-gateway":
    raise SystemExit("Repository is outside the Relay's fixed write scope")
if v["TRIGGER_ACTOR"] != "github-actions[bot]":
    raise SystemExit("Workbench writes must be dispatched by the Gateway Actions bot")
if not re.fullmatch(r"mcp-[0-9a-f]{48}", v["REQUEST_ID"]):
    raise SystemExit("Workbench writes require a Gateway-generated MCP request_id")
if not re.fullmatch(r"task-[A-Za-z0-9][A-Za-z0-9._:-]{7,100}", v.get("TASK_ID", "")):
    raise SystemExit("Workbench writes require the Gateway-bound task_id")
if not re.fullmatch(r"[A-Za-z0-9._:-]{8,160}", v["REQUEST_ID"]):
    raise SystemExit("Invalid request_id")
if v["OPERATION"] not in {"create_branch", "update_file", "patch_file", "delete_file", "delete_branch", "create_pr", "merge_pr", "merge_branch", "rollback"}:
    raise SystemExit("Unsupported Workbench operation")
if not re.fullmatch(r"[0-9a-f]{40}", v["EXPECTED_HEAD_SHA"]):
    raise SystemExit("expected_head_sha must be a full commit SHA")
if not re.fullmatch(r"[A-Za-z0-9._/-]{1,120}", v["BRANCH"]) or v["BRANCH"].startswith("/") or v["BRANCH"].endswith("/") or "//" in v["BRANCH"] or any(x in {"", ".", ".."} for x in v["BRANCH"].split("/")):
    raise SystemExit("Invalid branch")
if not v["BRANCH"].startswith("code/"):
    raise SystemExit("Workbench operations are restricted to code/* branches")
if not re.fullmatch(r"[A-Za-z0-9._/-]{1,120}", v["BASE_REF"]) or v["BASE_REF"].startswith("/") or ".." in v["BASE_REF"].split("/"):
    raise SystemExit("Invalid base_ref")
try:
    allowed = json.loads(v["ALLOWED_PATHS_JSON"])
except Exception:
    raise SystemExit("allowed_paths_json must be valid JSON")
if not isinstance(allowed, list) or len(allowed) > 500 or any(not isinstance(x, str) for x in allowed):
    raise SystemExit("allowed_paths_json must be a bounded string array")
protected = re.compile(r"(^|/)\.git(/|$)|(^|/)\.env($|[./])|(^|/)(secrets?|credentials?|private|certs?|keys?|tokens?)(/|$)|\.(pem|p12|pfx|key|keystore|jks)$", re.I)
path = v["PATH_VALUE"]
if v["OPERATION"] in {"update_file", "patch_file", "delete_file"}:
    if not path or path.startswith("/") or len(path) > 500 or any(x in {"", ".", ".."} for x in path.split("/")) or protected.search(path):
        raise SystemExit("Invalid or protected file path")
    if path not in allowed:
        raise SystemExit("File path is outside task Manifest allowed_paths")
if v["OPERATION"] == "update_file":
    if len(v["CONTENT_B64"]) > 50000:
        raise SystemExit("File payload exceeds the Relay input limit")
    try:
        base64.b64decode(v["CONTENT_B64"], validate=True).decode("utf-8")
    except Exception:
        raise SystemExit("content_b64 must encode valid UTF-8 text")
    if v["EXPECTED_BLOB_SHA"] and not re.fullmatch(r"[0-9a-f]{40}", v["EXPECTED_BLOB_SHA"]):
        raise SystemExit("Invalid expected_blob_sha")
if v["OPERATION"] == "patch_file":
    if len(v["PATCH_B64"]) > 50000 or not re.fullmatch(r"[0-9a-f]{40}", v["EXPECTED_BLOB_SHA"]):
        raise SystemExit("patch_file requires bounded patch_b64 and expected_blob_sha")
    try:
        patch_text = base64.b64decode(v["PATCH_B64"], validate=True).decode("utf-8")
    except Exception:
        raise SystemExit("patch_b64 must encode a UTF-8 unified diff")
    diff_paths = re.findall(r"^diff --git a/(.+) b/(.+)$", patch_text, re.M)
    if diff_paths != [(path, path)] or f"--- a/{path}" not in patch_text or f"+++ b/{path}" not in patch_text:
        raise SystemExit("patch_file diff must target exactly one allowed path")
if v["OPERATION"] == "delete_branch" and not re.fullmatch(r"[0-9a-f]{40}", v["EXPECTED_HEAD_SHA"]):
    raise SystemExit("delete_branch requires expected_head_sha")
if v["OPERATION"] in {"create_pr", "merge_pr"}:
    if v["BASE_REF"] != "main" or not re.fullmatch(r"[0-9a-f]{40}", v["EXPECTED_BASE_SHA"]):
        raise SystemExit("PR operations require main and a full expected_base_sha")
    if not re.fullmatch(r"[0-9a-f]{40}", v["EXPECTED_HEAD_SHA"]):
        raise SystemExit("PR operations require a full expected_head_sha")
if v["OPERATION"] == "create_pr":
    if not v["PR_TITLE"].strip() or len(v["PR_TITLE"]) > 200 or len(v["PR_BODY"]) > 8000:
        raise SystemExit("create_pr requires a bounded title and body")
if v["OPERATION"] == "merge_pr":
    if not re.fullmatch(r"[1-9][0-9]{0,8}", v["PR_NUMBER"]):
        raise SystemExit("merge_pr requires a valid pr_number")
    if v["APPROVER"] != "tianxin1300" or v["CONFIRM_MAIN_WRITE"] != "yes":
        raise SystemExit("merge_pr requires explicit repository-owner approval")
if v["OPERATION"] == "merge_branch" and not re.fullmatch(r"[0-9a-f]{40}", v["EXPECTED_BRANCH_SHA"]):
    raise SystemExit("merge_branch requires expected_branch_sha")
if v["OPERATION"] == "delete_file" and not re.fullmatch(r"[0-9a-f]{40}", v["EXPECTED_BLOB_SHA"]):
    raise SystemExit("delete_file requires expected_blob_sha")
if v["OPERATION"] in {"merge_branch", "rollback"}:
    raise SystemExit("Direct main mutation via merge_branch/rollback is forbidden; create a pull request for owner approval")
if v["OPERATION"] == "rollback" and not re.fullmatch(r"[0-9a-f]{40}", v["COMMIT_SHA"]):
    raise SystemExit("rollback requires a full commit_sha")
if len(v["MESSAGE"]) > 500 or any(ord(c) < 32 for c in v["MESSAGE"]):
    raise SystemExit("Invalid commit message")
print("Workbench request passed repository, branch, task-path, and SHA validation.")
