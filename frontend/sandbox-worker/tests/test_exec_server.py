import base64
import hashlib
import hmac
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Event, Thread
import sys
import time
import unittest
from urllib.request import Request, urlopen
from unittest.mock import patch

from exec_server import create_server
from toolchain import TOOLCHAIN, ToolSpec

B64 = lambda text: base64.b64encode(text).decode("ascii")  # noqa: E731


class WorkerExecHTTPTests(unittest.TestCase):
    def setUp(self):
        self.secret = bytes(range(32))
        self.fixture_dir = TemporaryDirectory(prefix="exec-server-fixtures-")
        fixtures = Path(self.fixture_dir.name)
        (fixtures / "ok.py").write_text("import sys\nsys.stdout.write('sandbox-exec selftest ok\\n')\n", encoding="ascii")
        self.test_toolchain = {
            "selftest": ToolSpec("selftest", (sys.executable, str(fixtures / "ok.py")), frozenset(), 0, 20_000, 4_096),
        }
        os.environ.update({"SANDBOX_EXEC_AUTH_KEYRING": "test:" + base64.urlsafe_b64encode(self.secret).decode().rstrip("="),
                           "SANDBOX_EXEC_AUTH_ACTIVE_KEY_ID": "test", "SANDBOX_EXEC_ALLOWED_PROJECTS": "7",
                           "SANDBOX_EXEC_ALLOWED_TOOLS": "selftest,lint", "SANDBOX_EXEC_PORT": "0"})
        self.server = create_server(toolchain=self.test_toolchain)
        self.thread = Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.url = f"http://127.0.0.1:{self.server.server_port}"

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(2)
        self.fixture_dir.cleanup()

    def call(self, method, path, request_id, body=b"", nonce=None, version="sandbox.v2"):
        trace = "exec_trace_id_test_001"
        nonce = nonce or "exec_nonce_id_test_01"
        stamp = str(int(time.time()))
        canonical = "\n".join((version, "request", method, path, "test", request_id, trace, nonce, stamp,
                               hashlib.sha256(body).hexdigest())).encode()
        mac = base64.urlsafe_b64encode(hmac.digest(self.secret, canonical, "sha256")).decode().rstrip("=")
        headers = {"X-Sandbox-Key-Id": "test", "X-Sandbox-Request-Id": request_id,
                   "X-Sandbox-Trace-Id": trace, "X-Sandbox-Nonce": nonce, "X-Sandbox-Timestamp": stamp,
                   "Authorization": "Sandbox-HMAC-SHA256 " + mac}
        if body:
            headers["Content-Type"] = "application/json"
        req = Request(self.url + path, data=body if method == "POST" else None, headers=headers, method=method)
        return urlopen(req, timeout=5)

    def execute_body(self, request_id="test-exec-request-001", **overrides):
        body = {"contractVersion": "sandbox.v2", "requestId": request_id,
                "principal": {"agentId": 2, "projectId": 7},
                "baseline": {"files": [{"path": "input.txt", "contentBase64": B64(b"hello world\n")}]},
                "changes": {"files": [], "deletedPaths": []},
                "tools": [{"id": "selftest", "args": [], "cwd": "."}],
                "limits": {"maxOutputBytes": 4096, "maxPatchBytes": 65536, "maxPatchFiles": 16},
                "timeoutMs": 10_000}
        body.update(overrides)
        return json.dumps(body, separators=(",", ":")).encode()

    def test_signed_health_and_staged_execute(self):
        with self.call("GET", "/v2/health", "test-health-request-01") as response:
            self.assertEqual(response.status, 200)
            payload = json.loads(response.read())
            self.assertEqual(payload, {"contractVersion": "sandbox.v2", "status": "ok"})
            self.assertTrue(response.headers.get("x-sandbox-signature"))
        body = self.execute_body(changes={"files": [{"path": "input.txt", "contentBase64": B64(b"hello v2\n")}],
                                          "deletedPaths": []})
        with self.call("POST", "/v2/execute", "test-exec-request-001", body, nonce="exec_nonce_execute_01") as response:
            result = json.loads(response.read())
            self.assertEqual(result["status"], "succeeded")
            self.assertEqual(result["checks"][0]["stdout"], "sandbox-exec selftest ok\n")
            self.assertEqual(result["patch"]["files"],
                             [{"path": "input.txt", "change": "modified", "addedLines": 1, "removedLines": 1}])
            self.assertEqual(result["patch"]["sha256"], hashlib.sha256(result["patch"]["diff"].encode()).hexdigest())
            self.assertTrue(result["workspace"]["cleanedUp"])
            self.assertTrue(response.headers.get("x-sandbox-signature"))

    def test_v1_paths_and_v1_signed_requests_are_refused(self):
        # The v2 server binds the sandbox.v2 protocol literal: v1 paths and v1 signatures fail.
        with self.assertRaises(Exception):
            self.call("GET", "/v1/health", "test-v1-path-request")
        with self.assertRaises(Exception):
            self.call("GET", "/v2/health", "test-v1-signature-01", version="sandbox.v1")

    def test_unallowlisted_tool_is_refused(self):
        body = self.execute_body(request_id="test-exec-request-002",
                                 tools=[{"id": "lint", "args": [], "cwd": "."}])
        with self.assertRaises(Exception):
            self.call("POST", "/v2/execute", "test-exec-request-002", body, nonce="exec_nonce_lint_0001")

    def test_authenticated_cancel_reaches_active_job(self):
        request_id = "test-exec-cancel-0001"
        started = Event()
        outcome = {}

        def blocked_job(request, root, cancelled, toolchain=None):
            started.set()
            cancelled.wait(3)
            return {"contractVersion": "sandbox.v2", "requestId": request.request_id, "status": "cancelled",
                    "durationMs": 1, "checks": [{"id": "selftest", "exitCode": None, "signal": None, "stdout": "",
                                                 "stderr": "", "truncated": {"stdout": False, "stderr": False},
                                                 "durationMs": 0}],
                    "patch": None, "workspace": {"id": "exec-test", "cleanedUp": True}}

        with patch("exec_server.run_exec_job", side_effect=blocked_job):
            def execute():
                try:
                    with self.call("POST", "/v2/execute", request_id, self.execute_body(request_id),
                                   nonce="exec_nonce_cancel_e1") as response:
                        outcome.update(json.loads(response.read()))
                except Exception as exc:  # pragma: no cover - surfaced via assertions
                    outcome["error"] = exc
            thread = Thread(target=execute)
            thread.start()
            self.assertTrue(started.wait(2))
            cancel_body = json.dumps({"requestId": request_id}, separators=(",", ":")).encode()
            with self.call("POST", "/v2/cancel", request_id, cancel_body, nonce="exec_nonce_cancel_p1") as response:
                self.assertEqual(response.status, 202)
                self.assertEqual(json.loads(response.read())["status"], "cancelling")
            thread.join(5)
        self.assertFalse(thread.is_alive())
        self.assertIsNone(outcome.get("error"))
        self.assertEqual(outcome.get("status"), "cancelled")

    def test_duplicate_request_id_is_refused_and_signed_replay_is_rejected(self):
        # First run completes; the same requestId within the dedupe window is a 409 duplicate.
        with self.call("POST", "/v2/execute", "test-exec-dup-0001", self.execute_body("test-exec-dup-0001"),
                       nonce="exec_nonce_dup_0001") as response:
            self.assertEqual(json.loads(response.read())["status"], "succeeded")
        try:
            self.call("POST", "/v2/execute", "test-exec-dup-0001", self.execute_body("test-exec-dup-0001"),
                      nonce="exec_nonce_dup_0002")
            self.fail("duplicate requestId must be refused")
        except Exception as exc:
            self.assertEqual(getattr(exc, "code", None), 409)
        # Nonce replay of an already-seen signed request fails authentication.
        body = self.execute_body("test-exec-replay-01", nonce=None)
        nonce = "exec_nonce_replay_01"
        self.call("GET", "/v2/health", "test-exec-replay-01", nonce=nonce).close()
        with self.assertRaises(Exception):
            self.call("GET", "/v2/health", "test-exec-replay-01", nonce=nonce)

    def test_tampered_body_fails_authentication(self):
        body = self.execute_body("test-exec-tamper-01")
        original = base64.b64encode(b"hello world\n").decode("ascii").encode()
        self.assertIn(original, body)
        tampered = body.replace(original, base64.b64encode(b"hello secre\n").decode("ascii").encode())
        self.assertNotEqual(tampered, body)
        stamp = str(int(time.time()))
        canonical = "\n".join(("sandbox.v2", "request", "POST", "/v2/execute", "test", "test-exec-tamper-01",
                               "exec_trace_id_test_001", "exec_nonce_tamper_1", stamp,
                               hashlib.sha256(body).hexdigest())).encode()
        mac = base64.urlsafe_b64encode(hmac.digest(self.secret, canonical, "sha256")).decode().rstrip("=")
        headers = {"X-Sandbox-Key-Id": "test", "X-Sandbox-Request-Id": "test-exec-tamper-01",
                   "X-Sandbox-Trace-Id": "exec_trace_id_test_001", "X-Sandbox-Nonce": "exec_nonce_tamper_1",
                   "X-Sandbox-Timestamp": stamp, "Authorization": "Sandbox-HMAC-SHA256 " + mac,
                   "Content-Type": "application/json"}
        req = Request(self.url + "/v2/execute", data=tampered, headers=headers, method="POST")
        with self.assertRaises(Exception):
            urlopen(req, timeout=5)

    def test_compiled_selftest_manifest_is_available_by_default(self):
        # The stock compiled manifest keeps the bundled selftest; server env intersects it.
        self.assertIn("selftest", TOOLCHAIN)
        self.assertNotIn("lint", self.test_toolchain)


if __name__ == "__main__":
    unittest.main()