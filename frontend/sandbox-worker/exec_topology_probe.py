"""CI-only checks run inside the isolated sandbox.v2 execution worker container.

Proves the deployment topology (non-root, read-only root, writable private tmpfs,
zero control-plane credentials, denied DNS/egress, no leaked run workspaces) and then
exercises the full signed v2 path end to end: a staged baseline, a candidate change,
the bundled `selftest` tool, and a verified bounded patch artifact.
"""
import os
import hashlib
import hmac
import json
import socket
import tempfile
import time
import urllib.request
from auth import SandboxAuthenticator, load_keyring, _sign

assert os.geteuid() == 65532, "exec worker must run non-root"
try:
    with open("/app/.topology-write-probe", "w", encoding="ascii") as probe:
        probe.write("must fail")
    raise AssertionError("exec worker root filesystem unexpectedly writable")
except OSError:
    pass
with tempfile.TemporaryDirectory(prefix="topology-", dir="/tmp"):
    pass
for key in ("DATABASE_URL", "DATABASE_AUTH_TOKEN", "MCP_AUTH_SECRET", "TELEGRAM_BOT_TOKEN", "OPENAI_API_KEY",
            "SANDBOX_AUTH_KEYRING", "GITHUB_TOKEN", "GH_TOKEN", "ANTHROPIC_API_KEY"):
    assert not os.environ.get(key), f"unexpected credential variable: {key}"
try:
    socket.getaddrinfo("example.com", 80)
    raise AssertionError("external DNS unexpectedly worked")
except OSError:
    pass
for host, port in (("1.1.1.1", 53), ("169.254.169.254", 80), ("10.0.0.1", 5432)):
    sock = socket.socket()
    sock.settimeout(1)
    try:
        sock.connect((host, port))
        raise AssertionError(f"egress unexpectedly allowed: {host}:{port}")
    except OSError:
        pass
    finally:
        sock.close()

workspace_root = "/tmp/sandbox-exec-jobs"
if os.path.isdir(workspace_root):
    assert not os.listdir(workspace_root), "exec run workspace leaked after test suite"

keys = load_keyring(os.environ["SANDBOX_EXEC_AUTH_KEYRING"])
key_id = os.environ["SANDBOX_EXEC_AUTH_ACTIVE_KEY_ID"]


def signed_call(method, path, request_id, body):
    trace, nonce, stamp = f"exec_probe_trace_{request_id}", f"exec_probe_nonce_{request_id}", str(int(time.time()))
    fields = ("sandbox.v2", "request", method, path, key_id, request_id, trace, nonce, stamp)
    mac = _sign(keys[key_id], fields, body)
    headers = {
        "Content-Type": "application/json",
        "X-Sandbox-Key-Id": key_id, "X-Sandbox-Request-Id": request_id, "X-Sandbox-Trace-Id": trace,
        "X-Sandbox-Nonce": nonce, "X-Sandbox-Timestamp": stamp,
        "Authorization": "Sandbox-HMAC-SHA256 " + mac,
    }
    req = urllib.request.Request(f"http://127.0.0.1:8080{path}", data=body if method == "POST" else None,
                                 headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=10) as response:
        raw = response.read()
        response_key = response.headers.get("x-sandbox-key-id", "")
        fields = ("sandbox.v2", "response", method, path, key_id, response_key, request_id, trace, nonce,
                  str(response.status))
        expected = _sign(keys[response_key], fields, raw) if response_key in keys else ""
        assert response.status == 200 and response_key in keys
        assert response.headers.get("x-sandbox-request-id") == request_id
        assert response.headers.get("x-sandbox-trace-id") == trace
        assert response.headers.get("x-sandbox-body-sha256") == hashlib.sha256(raw).hexdigest()
        assert hmac.compare_digest(response.headers.get("x-sandbox-signature", ""), expected)
        return json.loads(raw)


health = signed_call("GET", "/v2/health", "exec_probe_health_01", b"")
assert health == {"contractVersion": "sandbox.v2", "status": "ok"}

import base64
baseline = base64.b64encode(b"probe baseline\n").decode("ascii")
changed = base64.b64encode(b"probe candidate v2\n").decode("ascii")
request_body = {
    "contractVersion": "sandbox.v2", "requestId": "exec_probe_run_0001",
    "principal": {"agentId": 1, "projectId": 1},
    "baseline": {"files": [{"path": "probe.txt", "contentBase64": baseline}]},
    "changes": {"files": [{"path": "probe.txt", "contentBase64": changed}], "deletedPaths": []},
    "tools": [{"id": "selftest", "args": [], "cwd": "."}],
    "limits": {"maxOutputBytes": 4096, "maxPatchBytes": 65536, "maxPatchFiles": 16},
    "timeoutMs": 30000,
}
raw_body = json.dumps(request_body, separators=(",", ":")).encode()
result = signed_call("POST", "/v2/execute", "exec_probe_run_0001", raw_body)
assert result["status"] == "succeeded", result
assert result["checks"][0]["exitCode"] == 0
assert result["workspace"]["cleanedUp"] is True
patch = result["patch"]
assert patch is not None and patch["redacted"] is False
assert patch["sha256"] == hashlib.sha256(patch["diff"].encode("utf-8")).hexdigest()
assert patch["files"] == [{"path": "probe.txt", "change": "modified", "addedLines": 1, "removedLines": 1}]
assert not os.listdir(workspace_root), "exec run workspace leaked after probe"
print("sandbox exec topology probe passed")