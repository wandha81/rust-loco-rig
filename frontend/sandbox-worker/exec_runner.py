"""Per-run ephemeral worktree execution for sandbox.v2.

Security model (see docs/adr/...-adr-0007-sandbox-exec-per-run-isolation.md):

* Every run gets a fresh private workspace under the caller-provided root
  (``tempfile.TemporaryDirectory``), removed on success, failure, timeout and
  cancellation; ``sweep_orphaned_runs`` clears crash orphans at server startup.
* Baseline and candidate files are materialized with ``O_EXCL | O_NOFOLLOW`` and
  read back with ``O_NOFOLLOW``; symlinked directories, special files and hardlinks
  are refused. No path can escape the run workspace because the contract layer
  already rejected ``..``, absolute paths and ``.git``/env/key material.
* Tools run strictly argv-only (``shell`` is never used), from the compiled manifest
  in ``toolchain.py``, with ``start_new_session=True`` so cancellation and deadlines
  kill the whole process group (including orphaned grandchildren).
* The child environment is a fixed minimal dict — ``os.environ`` is never passed
  through, so no control-plane secret can reach a tool process. The worker
  container itself carries no database, provider, GitHub, MCP or approval
  credentials (asserted by ``exec_topology_probe.py``).
* stdout/stderr are captured with bounded per-stream caps under a wall-clock
  deadline with cooperative cancellation; overflow is dropped and flagged.
* The patch artifact is a bounded unified diff restricted to candidate-touched
  paths; baseline mutation, symlinks, oversize and unredactably secret-shaped
  content all fail closed. The worker never pushes, merges, flips flags or
  releases anything — the artifact is review-only input for humans.
"""

import difflib
import hashlib
import os
import re
import selectors
import shutil
import signal
import stat
import subprocess
import tempfile
import time
from pathlib import Path
from threading import Event

from exec_contract import ExecuteRunRequest
from toolchain import TOOLCHAIN, ToolSpec

# Hard post-run bounds (defence in depth under the Compose tmpfs quota).
MAX_WORKTREE_FILES = 4096
MAX_WORKTREE_BYTES = 33_554_432
MAX_SCAN_FILE_BYTES = 8_388_608
MAX_TOOL_GENERATED_FILES = 2048
MAX_TOOL_GENERATED_BYTES = 33_554_432

KILL_GRACE_SECONDS = 0.5
# Pipe EOF races process reaping: a child can be fully done writing while the OS has
# not yet reaped it. After the streams drain, give the process a bounded grace to exit
# before treating it as a runaway and killing the whole group.
EXIT_GRACE_SECONDS = 2.0
READ_CHUNK_BYTES = 16_384
SELECT_TIMEOUT_SECONDS = 0.05

# Fixed minimal child environment: nothing from os.environ is ever inherited.
CHILD_ENV = {"PATH": "/usr/local/bin:/usr/bin:/bin", "LANG": "C.UTF-8"}

# Secret redaction mirrors `redactMemory` in src/lib/sdlc-harness/versioned.ts:
# recognizable credential formats plus secret-shaped assignments. Masked spans use
# the same `[masked]` token as the control plane. The residual patterns re-scan the
# redacted text; anything still secret-shaped fails the run closed.
REDACTION_MASK = "[masked]"
_NOT_MASK = r"(?!\[masked\])"
_PEM_BLOCK = r"-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?-----END [^-]*PRIVATE KEY-----"
_SECRET_REDACTIONS: list[tuple[re.Pattern[str], bool]] = [
    (re.compile(_PEM_BLOCK), False),
    (re.compile(r"-----BEGIN [^-]*PRIVATE KEY-----"), False),
    (re.compile(r"\bBearer\s+\S+"), False),
    (re.compile(r"\b(?:gh[pousr]_|github_pat_|sk-|xox[baprs]-|AKIA)[\w-]{8,}\b", re.IGNORECASE), False),
    (re.compile(r"\beyJ[\w-]+\.[\w-]+\.[\w-]+\b"), False),
    # Secret-shaped assignment: keep the key, mask the value span.
    (re.compile(r"([\w.-]*(?:password|passphrase|secret|token|key|auth|credential|cookie)"
                r"[\w.-]*[\"']?\s*[:=]\s*)(\S+)", re.IGNORECASE), True),
]
_SECRET_RESIDUAL: list[re.Pattern[str]] = [
    re.compile(_PEM_BLOCK),
    re.compile(r"-----BEGIN [^-]*PRIVATE KEY-----"),
    re.compile(r"\bBearer\s+" + _NOT_MASK + r"\S+"),
    re.compile(r"\b(?:gh[pousr]_|github_pat_|sk-|xox[baprs]-|AKIA)[\w-]{8,}\b", re.IGNORECASE),
    re.compile(r"\beyJ[\w-]+\.[\w-]+\.[\w-]+\b"),
    re.compile(r"[\w.-]*(?:password|passphrase|secret|token|key|auth|credential|cookie)"
               r"[\w.-]*[\"']?\s*[:=]\s*" + _NOT_MASK + r"\S+", re.IGNORECASE),
]
_SIGNAL_NAME = re.compile(r"[A-Z]{2,15}\Z")


class WorktreeError(ValueError):
    """The workspace violated an isolation bound (symlink, special file, cap, scan error)."""


def sweep_orphaned_runs(workspace_root: Path) -> int:
    """Remove leftover per-run workspaces from crashed runs. Returns the removal count."""
    removed = 0
    try:
        entries = list(workspace_root.iterdir())
    except OSError:
        return 0
    for entry in entries:
        if entry.name.startswith("exec-") and entry.is_dir() and not entry.is_symlink():
            shutil.rmtree(entry, ignore_errors=True)
            removed += 1
    return removed


def _write_private(root: Path, rel: str, content: bytes, mode: int) -> None:
    parts = rel.split("/")
    if any(part in {"", ".", ".."} for part in parts):
        raise WorktreeError("invalid workspace path")
    target = root
    for part in parts[:-1]:
        target = target / part
        target.mkdir(mode=0o700, exist_ok=True)
    fd = os.open(target / parts[-1], os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, mode)
    with os.fdopen(fd, "wb") as handle:
        handle.write(content)


def _materialize_baseline(baseline_dir: Path, files: tuple[tuple[str, bytes], ...]) -> None:
    for path, content in files:
        _write_private(baseline_dir, path, content, 0o400)


def _copy_tree(src: Path, dst: Path) -> None:
    for dir_path, dir_names, file_names in os.walk(src, followlinks=False, onerror=_walk_error):
        for name in dir_names:
            if (Path(dir_path) / name).is_symlink():
                raise WorktreeError("symlinked directory in baseline")
        rel = Path(dir_path).relative_to(src)
        target_dir = dst / rel if str(rel) != "." else dst
        target_dir.mkdir(mode=0o700, exist_ok=True)
        for name in file_names:
            source = Path(dir_path) / name
            info = os.lstat(source)
            if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
                raise WorktreeError("non-regular baseline file")
            fd = os.open(source, os.O_RDONLY | os.O_NOFOLLOW)
            with os.fdopen(fd, "rb") as handle:
                content = handle.read(MAX_SCAN_FILE_BYTES + 1)
            if len(content) > MAX_SCAN_FILE_BYTES:
                raise WorktreeError("baseline file exceeds scan bound")
            _write_private(dst, (rel / name).as_posix() if str(rel) != "." else name, content, 0o600)


def _apply_changes(work_dir: Path, changes: tuple[tuple[str, bytes], ...], deleted: tuple[str, ...]) -> None:
    for path in deleted:
        (work_dir / path).unlink()
    for path, content in changes:
        target = work_dir / path
        if target.is_symlink() or target.exists():
            target.unlink()
        _write_private(work_dir, path, content, 0o600)


def _walk_error(error: BaseException) -> None:
    raise WorktreeError("worktree scan failed") from error


def _scan_tree(root: Path) -> dict[str, bytes]:
    """Read every regular file under `root`, refusing symlinks, special files, hardlinks and caps."""
    files: dict[str, bytes] = {}
    total = 0
    for dir_path, dir_names, file_names in os.walk(root, followlinks=False, onerror=_walk_error):
        for name in [*dir_names, *file_names]:
            full = Path(dir_path) / name
            if full.is_symlink():
                raise WorktreeError("symlink in worktree")
        for name in file_names:
            full = Path(dir_path) / name
            info = os.lstat(full)
            if not stat.S_ISREG(info.st_mode):
                raise WorktreeError("special file in worktree")
            if info.st_nlink != 1:
                raise WorktreeError("hardlinked file in worktree")
            fd = os.open(full, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
            with os.fdopen(fd, "rb") as handle:
                content = handle.read(MAX_SCAN_FILE_BYTES + 1)
            if len(content) > MAX_SCAN_FILE_BYTES:
                raise WorktreeError("worktree file exceeds scan bound")
            rel = full.relative_to(root).as_posix()
            files[rel] = content
            total += len(content)
            if len(files) > MAX_WORKTREE_FILES or total > MAX_WORKTREE_BYTES:
                raise WorktreeError("worktree bound exceeded")
    return files


def _terminate(proc: "subprocess.Popen[bytes]") -> None:
    """Kill the whole process group: SIGTERM, then SIGKILL after a short grace."""
    try:
        os.killpg(proc.pid, signal.SIGTERM)
    except (ProcessLookupError, PermissionError, OSError):
        pass
    try:
        proc.wait(timeout=KILL_GRACE_SECONDS)
    except subprocess.TimeoutExpired:
        try:
            os.killpg(proc.pid, signal.SIGKILL)
        except (ProcessLookupError, PermissionError, OSError):
            pass
        try:
            proc.wait(timeout=KILL_GRACE_SECONDS)
        except subprocess.TimeoutExpired:
            pass


def _signal_name(returncode: int) -> str:
    try:
        name = signal.Signals(-returncode).name
    except ValueError:
        return "TERMINATED"
    return name if _SIGNAL_NAME.fullmatch(name) else "TERMINATED"


def _failed_check(tool_id: str, stderr: str, exit_code: int = 1) -> dict:
    return {"id": tool_id, "exitCode": exit_code, "signal": None, "stdout": "", "stderr": stderr,
            "truncated": {"stdout": False, "stderr": False}, "durationMs": 0}


def _pending_check(tool_id: str) -> dict:
    return {"id": tool_id, "exitCode": None, "signal": None, "stdout": "", "stderr": "",
            "truncated": {"stdout": False, "stderr": False}, "durationMs": 0}


def _run_tool(spec: ToolSpec, args: tuple[str, ...], cwd_rel: str, work_dir: Path, tmp_dir: Path,
              cancelled: Event, deadline: float, max_output: int) -> tuple[dict, str | None]:
    """Run one manifest tool argv-only. Returns (check, kill_reason) with kill_reason in
    {None, "cancelled", "timed_out"}."""
    argv = [*spec.argv, *args]
    cwd = work_dir if cwd_rel == "." else work_dir / cwd_rel
    if cwd.is_symlink() or not cwd.is_dir():
        return _failed_check(spec.tool_id, "Working directory unavailable.\n"), None
    for arg in args:
        if arg.startswith("-"):
            continue
        target = cwd / arg
        if target.is_symlink() or not target.is_file():
            return _failed_check(spec.tool_id, "Tool operand unavailable.\n"), None
    env = dict(CHILD_ENV)
    env["HOME"] = str(work_dir)
    env["TMPDIR"] = str(tmp_dir)
    tool_started = time.monotonic()
    try:
        proc = subprocess.Popen(argv, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                                stderr=subprocess.PIPE, cwd=str(cwd), env=env,
                                start_new_session=True, close_fds=True)
    except OSError:
        return _failed_check(spec.tool_id, "Toolchain binary unavailable.\n", 127), None

    captured = {"stdout": bytearray(), "stderr": bytearray()}
    truncated = {"stdout": False, "stderr": False}

    def capture(name: str, chunk: bytes) -> None:
        room = max_output - len(captured[name])
        if room <= 0:
            truncated[name] = True
            return
        if len(chunk) > room:
            captured[name].extend(chunk[:room])
            truncated[name] = True
        else:
            captured[name].extend(chunk)

    selector = selectors.DefaultSelector()
    kill_reason: str | None = None
    try:
        for name, stream in (("stdout", proc.stdout), ("stderr", proc.stderr)):
            if stream is not None:
                selector.register(stream, selectors.EVENT_READ, name)
        while selector.get_map():
            if cancelled.is_set():
                _terminate(proc)
                kill_reason = "cancelled"
                break
            if time.monotonic() >= deadline:
                _terminate(proc)
                kill_reason = "timed_out"
                break
            for key, _ in selector.select(timeout=SELECT_TIMEOUT_SECONDS):
                try:
                    chunk = os.read(key.fileobj.fileno(), READ_CHUNK_BYTES)
                except OSError:
                    chunk = b""
                if chunk:
                    capture(key.data, chunk)
                else:
                    selector.unregister(key.fileobj)
                    key.fileobj.close()
        if proc.poll() is None:
            # Pipes drained while the process is (or appears) alive: it may be mid-exit
            # (EOF races reaping) or may have closed its stdio and kept running. Bound
            # the wait, then kill the whole process group.
            try:
                proc.wait(timeout=EXIT_GRACE_SECONDS)
            except subprocess.TimeoutExpired:
                _terminate(proc)
                kill_reason = kill_reason or "timed_out"
        returncode = proc.poll()
        if returncode is None:
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                pass
            returncode = proc.poll()
    finally:
        selector.close()
        for stream in (proc.stdout, proc.stderr):
            if stream is not None and not stream.closed:
                stream.close()

    if returncode is None:
        return _pending_check(spec.tool_id), kill_reason or "timed_out"
    if returncode < 0:
        check = {"id": spec.tool_id, "exitCode": None, "signal": _signal_name(returncode),
                 "stdout": bytes(captured["stdout"]).decode("utf-8", errors="replace"),
                 "stderr": bytes(captured["stderr"]).decode("utf-8", errors="replace"),
                 "truncated": dict(truncated), "durationMs": int((time.monotonic() - tool_started) * 1000)}
    else:
        check = {"id": spec.tool_id, "exitCode": returncode, "signal": None,
                 "stdout": bytes(captured["stdout"]).decode("utf-8", errors="replace"),
                 "stderr": bytes(captured["stderr"]).decode("utf-8", errors="replace"),
                 "truncated": dict(truncated), "durationMs": int((time.monotonic() - tool_started) * 1000)}
    return check, kill_reason


def _redact_secrets(text: str) -> tuple[str, bool, bool]:
    """Mask secret-shaped spans. Returns (text, changed, clean); clean=False fails closed."""
    result = text
    changed = False
    for pattern, spans in _SECRET_REDACTIONS:
        if spans:
            replacement = pattern.sub(lambda match: match.group(1) + REDACTION_MASK, result)
        else:
            replacement = pattern.sub(REDACTION_MASK, result)
        if replacement != result:
            changed = True
        result = replacement
    clean = not any(pattern.search(result) for pattern in _SECRET_RESIDUAL)
    return result, changed, clean


def _split_lines(text: str) -> list[str]:
    lines = text.split("\n")
    if lines and lines[-1] == "":
        lines.pop()
    return lines


def _file_diff(path: str, kind: str, old: bytes, new: bytes) -> tuple[str, int, int]:
    """Render one file's bounded unified diff. Returns (diff_text, added_lines, removed_lines)."""
    if kind == "added":
        lines = _split_lines(new.decode("utf-8"))
        body = "".join(f"+{line}\n" for line in lines)
        return f"--- /dev/null\n+++ b/{path}\n@@ -0,0 +1,{len(lines)} @@\n{body}", len(lines), 0
    if kind == "deleted":
        lines = _split_lines(old.decode("utf-8"))
        body = "".join(f"-{line}\n" for line in lines)
        return f"--- a/{path}\n+++ /dev/null\n@@ -1,{len(lines)} +0,0 @@\n{body}", 0, len(lines)
    old_lines = _split_lines(old.decode("utf-8"))
    new_lines = _split_lines(new.decode("utf-8"))
    hunks = list(difflib.unified_diff(old_lines, new_lines, fromfile=f"a/{path}", tofile=f"b/{path}",
                                      lineterm="", n=3))
    if not hunks:
        return "", 0, 0
    added = sum(1 for line in hunks if line.startswith("+") and not line.startswith("+++"))
    removed = sum(1 for line in hunks if line.startswith("-") and not line.startswith("---"))
    return "\n".join(hunks) + "\n", added, removed


def build_patch(request: ExecuteRunRequest, baseline_dir: Path, work_dir: Path, *,
                max_patch_bytes: int, max_patch_files: int) -> tuple[dict | None, str | None]:
    """Extract the bounded patch artifact. Returns (patch, error); error means fail closed."""
    try:
        baseline_files = _scan_tree(baseline_dir)
        work_files = _scan_tree(work_dir)
    except WorktreeError:
        return None, "worktree_unsafe"

    touched: dict[str, str] = {}
    for path, _ in request.changes:
        touched[path] = "added" if path not in baseline_files else "modified"
    for path in request.deleted_paths:
        touched[path] = "deleted"

    # 1. Every baseline path the candidate did not touch must be byte-identical.
    for path, content in baseline_files.items():
        if path not in touched and work_files.get(path) != content:
            return None, "baseline_mutation"

    # 2. Every touched path must have its expected final state.
    for path, kind in touched.items():
        if kind == "deleted":
            if path in work_files:
                return None, "candidate_state_unexpected"
        elif path not in work_files:
            return None, "candidate_state_unexpected"

    # 3. Tool-generated files (neither baseline nor candidate) are excluded from the
    #    artifact but stay bounded so a runaway build cannot exhaust the workspace.
    generated = [path for path in work_files if path not in baseline_files and path not in touched]
    generated_bytes = sum(len(work_files[path]) for path in generated)
    if len(generated) > MAX_TOOL_GENERATED_FILES or generated_bytes > MAX_TOOL_GENERATED_BYTES:
        return None, "bounds_exceeded"

    parts: list[str] = []
    manifest: list[dict] = []
    for path in sorted(touched):
        kind = touched[path]
        old = baseline_files.get(path, b"")
        new = work_files.get(path, b"")
        if kind == "modified" and old == new:
            continue
        diff_text, added, removed = _file_diff(path, kind, old, new)
        manifest.append({"path": path, "change": kind, "addedLines": added, "removedLines": removed})
        parts.append(diff_text)
        if len(manifest) > max_patch_files:
            return None, "bounds_exceeded"

    diff, redacted, clean = _redact_secrets("".join(parts))
    if not clean:
        return None, "secret_pattern"
    encoded = diff.encode("utf-8")
    if len(encoded) > max_patch_bytes:
        return None, "bounds_exceeded"
    return {"sha256": hashlib.sha256(encoded).hexdigest(), "bytes": len(encoded), "diff": diff,
            "files": manifest, "redacted": redacted}, None


def run_exec_job(request: ExecuteRunRequest, workspace_root: Path, cancelled: Event,
                 toolchain: dict[str, ToolSpec] | None = None) -> dict:
    """Execute one sandbox.v2 run and always return a closed-schema result dict."""
    manifest = TOOLCHAIN if toolchain is None else toolchain
    started = time.monotonic()
    overall_deadline = started + request.timeout_ms / 1000
    with tempfile.TemporaryDirectory(prefix="exec-", dir=workspace_root) as directory:
        run_dir = Path(directory)
        workspace_id = run_dir.name
        baseline_dir = run_dir / "baseline"
        work_dir = run_dir / "work"
        tmp_dir = run_dir / "tmp"
        checks: list[dict] = []
        status = "succeeded"
        patch: dict | None = None
        try:
            baseline_dir.mkdir(mode=0o700)
            work_dir.mkdir(mode=0o700)
            tmp_dir.mkdir(mode=0o700)
            _materialize_baseline(baseline_dir, request.baseline)
            _copy_tree(baseline_dir, work_dir)
            _apply_changes(work_dir, request.changes, request.deleted_paths)
            _scan_tree(work_dir)  # Pre-run isolation validation (defence in depth).
            for tool_id, args, cwd_rel in request.tools:
                spec = manifest.get(tool_id)
                if spec is None:
                    checks.append(_failed_check(tool_id, "Tool not in compiled manifest.\n"))
                    status = "failed"
                    continue
                if cancelled.is_set():
                    checks.append(_pending_check(spec.tool_id))
                    status = "cancelled"
                    continue
                tool_deadline = min(overall_deadline, time.monotonic() + spec.timeout_ms / 1000)
                check, kill_reason = _run_tool(spec, args, cwd_rel, work_dir, tmp_dir, cancelled,
                                               tool_deadline, min(request.max_output_bytes, spec.max_output_bytes))
                checks.append(check)
                if kill_reason == "cancelled":
                    status = "cancelled"
                    break
                if kill_reason == "timed_out":
                    status = "timed_out"
                    break
                if status == "succeeded" and check["exitCode"] != 0:
                    status = "failed"
            if status in ("succeeded", "failed"):
                result, error = build_patch(request, baseline_dir, work_dir,
                                            max_patch_bytes=request.max_patch_bytes,
                                            max_patch_files=request.max_patch_files)
                if error is not None:
                    status = "failed"
                    patch = None
                else:
                    patch = result
        except (OSError, ValueError):
            status = "failed"
            patch = None
    return {"contractVersion": "sandbox.v2", "requestId": request.request_id, "status": status,
            "durationMs": int((time.monotonic() - started) * 1000), "checks": checks, "patch": patch,
            "workspace": {"id": workspace_id, "cleanedUp": True}}