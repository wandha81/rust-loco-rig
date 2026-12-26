"""CI-only topology assertions for the sandbox.v2 execution worker profile.

Run against `docker compose --profile sandbox-exec config --format json` output.
Mirrors scripts/sandbox-compose-check.py (which keeps asserting the untouched v1
sandbox profile) and adds the exec-profile bounds.
"""
import json, sys

cfg = json.load(open(sys.argv[1]))
app = cfg["services"]["app"]
worker = cfg["services"]["sandbox-exec-worker"]
assert "sandbox-exec-internal" in app.get("networks", {})
assert not worker.get("ports"), "exec worker must not publish ports"
assert not worker.get("volumes"), "exec worker must not mount host or app data"
assert worker.get("read_only") is True
assert worker.get("cap_drop") == ["ALL"]
assert worker.get("security_opt") == ["no-new-privileges:true"]
assert int(worker.get("pids_limit", 0)) <= 128
assert int(str(worker.get("mem_limit", "0")).removesuffix("b")) <= 536870912
assert float(worker.get("cpus", 0)) <= 1.0
assert set(worker["networks"]) == {"sandbox-exec-internal"}
assert set(worker.get("environment", {})) == {
    "SANDBOX_EXEC_PORT", "SANDBOX_EXEC_AUTH_KEYRING", "SANDBOX_EXEC_AUTH_ACTIVE_KEY_ID",
    "SANDBOX_EXEC_ALLOWED_PROJECTS", "SANDBOX_EXEC_ALLOWED_TOOLS", "SANDBOX_EXEC_MAX_CONCURRENCY",
}
assert cfg["networks"]["sandbox-exec-internal"].get("internal") is True
dockerfile = open("sandbox-worker/Dockerfile").read()
assert "USER 65532:65532" in dockerfile
assert "FROM python:3.12-alpine AS exec" in dockerfile
print("sandbox exec compose isolation assertions passed")