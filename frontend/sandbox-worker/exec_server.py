"""Authenticated HTTP adapter for sandbox.v2 bounded execution runs.

Mirrors `server.py` (sandbox.v1) endpoint-for-endpoint under `/v2/*` with the v2
protocol binding, but executes manifest-selected argv-only tools inside a fresh
per-run worktree. The v1 server, contract and runner are untouched and remain
in-process-only; this server is a separate Compose service under the opt-in
`sandbox-exec` profile and is never a fallback for v1, the sidecar, or the host.
"""

import json
import os
from pathlib import Path
from threading import Event, Lock, BoundedSemaphore
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import time

from auth import AuthenticationError, SandboxAuthenticator, load_keyring
from exec_contract import InvalidRequest, parse_exec
from exec_runner import run_exec_job, sweep_orphaned_runs
from toolchain import TOOLCHAIN

MAX_V2_BODY_BYTES = 16_777_216


class BoundedExecHTTPServer(ThreadingHTTPServer):
    daemon_threads = True
    request_slots = BoundedSemaphore(32)

    def process_request(self, request, client_address):
        if not self.request_slots.acquire(blocking=False):
            self.shutdown_request(request)
            return
        try:
            super().process_request(request, client_address)
        except BaseException:
            self.request_slots.release()
            raise

    def process_request_thread(self, request, client_address):
        try:
            super().process_request_thread(request, client_address)
        finally:
            self.request_slots.release()


def create_server(toolchain: dict | None = None):
    keys = load_keyring(os.environ["SANDBOX_EXEC_AUTH_KEYRING"])
    authenticator = SandboxAuthenticator(keys, os.environ["SANDBOX_EXEC_AUTH_ACTIVE_KEY_ID"], version="sandbox.v2")
    projects = frozenset(int(x) for x in os.environ.get("SANDBOX_EXEC_ALLOWED_PROJECTS", "").split(",") if x)
    manifest = TOOLCHAIN if toolchain is None else toolchain
    commands = frozenset(os.environ.get("SANDBOX_EXEC_ALLOWED_TOOLS", "").split(",")).intersection(manifest)
    root = Path("/tmp/sandbox-exec-jobs")
    root.mkdir(mode=0o700, exist_ok=True)
    # Startup reconcile sweep: crash-orphaned run workspaces never survive a restart.
    sweep_orphaned_runs(root)
    jobs: dict[str, Event] = {}
    completed: dict[str, float] = {}
    lock = Lock()
    slots = BoundedSemaphore(int(os.environ.get("SANDBOX_EXEC_MAX_CONCURRENCY", "1")))

    class Handler(BaseHTTPRequestHandler):
        server_version = "sandbox.v2"
        sys_version = ""

        def setup(self):
            super().setup()
            self.connection.settimeout(30)

        def log_message(self, *_):
            return

        def reply(self, auth, status, value):
            raw = json.dumps(value, separators=(",", ":"), ensure_ascii=True).encode()
            headers = authenticator.sign_response(auth, status, raw)
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(raw)))
            for key, val in headers.items():
                self.send_header(key, val)
            self.end_headers()
            self.wfile.write(raw)

        def handle_request(self):
            path = self.path
            body = b""
            if self.command == "POST":
                try:
                    length = int(self.headers.get("Content-Length", "-1"))
                    if length < 0 or length > MAX_V2_BODY_BYTES:
                        return self.send_error(413)
                    body = self.rfile.read(length)
                    if len(body) != length:
                        return self.send_error(400)
                except ValueError:
                    return self.send_error(400)
            try:
                auth = authenticator.authenticate(self.command, path, [(k.encode("ascii"), v.encode("latin-1")) for k, v in self.headers.raw_items()], body)
                if auth.request_id != self.headers.get("X-Sandbox-Request-Id"):
                    raise AuthenticationError()
                if path == "/v2/health":
                    return self.reply(auth, 200, {"contractVersion": "sandbox.v2", "status": "ok"})
                if path == "/v2/ready":
                    return self.reply(auth, 200, {"contractVersion": "sandbox.v2", "status": "ready"})
                if path == "/v2/cancel":
                    data = json.loads(body)
                    if set(data) != {"requestId"} or data["requestId"] != auth.request_id:
                        raise InvalidRequest()
                    with lock:
                        event = jobs.get(auth.request_id)
                    if event:
                        event.set()
                    return self.reply(auth, 202, {"contractVersion": "sandbox.v2", "requestId": auth.request_id,
                                                  "status": "cancelling" if event else "not_found"})
                if path == "/v2/execute":
                    data = json.loads(body)
                    request = parse_exec(data, commands=commands, projects=projects, toolchain=manifest)
                    if request.request_id != auth.request_id:
                        raise InvalidRequest()
                    if not slots.acquire(blocking=False):
                        return self.reply(auth, 429, {"contractVersion": "sandbox.v2", "status": "busy"})
                    event = Event()
                    with lock:
                        now = time.monotonic()
                        for old, expiry in tuple(completed.items()):
                            if expiry <= now:
                                completed.pop(old, None)
                        if auth.request_id in jobs or auth.request_id in completed or len(completed) >= 4096:
                            slots.release()
                            return self.reply(auth, 409, {"contractVersion": "sandbox.v2", "status": "duplicate"})
                        jobs[auth.request_id] = event
                        completed[auth.request_id] = now + 900
                    try:
                        result = run_exec_job(request, root, event, manifest)
                        return self.reply(auth, 200, result)
                    finally:
                        with lock:
                            jobs.pop(auth.request_id, None)
                        slots.release()
                raise InvalidRequest()
            except (AuthenticationError, InvalidRequest, ValueError, json.JSONDecodeError):
                self.send_error(401)
            except Exception:
                self.send_error(500)

        do_GET = handle_request
        do_POST = handle_request

    return BoundedExecHTTPServer(("0.0.0.0", int(os.environ.get("SANDBOX_EXEC_PORT", "8080"))), Handler)


if __name__ == "__main__":
    create_server().serve_forever()