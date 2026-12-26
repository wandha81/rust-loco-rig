"""Bounded sandbox.v2 request validation. This module never executes jobs.

Additive extension of sandbox.v1: the v1 contract (`contract.py`) is unchanged and v1
endpoints never accept v2 requests. A v2 run stages a bounded, text-only project
baseline plus bounded candidate changes, selects compiled toolchain tools by id with
strictly validated arguments, and asks for one bounded patch artifact. Everything is
fail-closed: unknown keys, out-of-policy projects/tools, shell-shaped arguments,
forbidden paths (`.git/`, `.env*`, key material), binary or oversized content, and
over-cap limits are all rejected as `InvalidRequest`.
"""

from dataclasses import dataclass
import base64
import binascii
import re

from toolchain import COMPILED_TOOL_IDS, ToolSpec

CONTRACT_VERSION = "sandbox.v2"
REQUEST_ID = re.compile(r"[A-Za-z0-9_-]{1,64}\Z")
# Path segments: no leading "-", no empty/`.`/`..` segments, bounded length. A leading dot
# is allowed for legitimate dotfiles (`.gitignore`, `.eslintrc`) but the forbidden sets
# below reject VCS metadata, env/credential files and key material outright.
SAFE_SEGMENT = re.compile(r"[A-Za-z0-9_.-]{1,64}\Z")
FORBIDDEN_SEGMENTS = frozenset({".git", ".hg", ".svn"})
FORBIDDEN_BASENAMES = frozenset({
    ".env", ".npmrc", ".netrc", ".pypirc", ".git-credentials", ".gitconfig",
    "id_rsa", "id_ed25519", "id_ecdsa", "id_dsa",
})
FORBIDDEN_SUFFIXES = (".pem", ".key", ".p12", ".pfx", ".p8")

MAX_PATH_LENGTH = 255
MAX_PATH_DEPTH = 10
MAX_BASELINE_FILES = 256
MAX_BASELINE_FILE_BYTES = 524_288
MAX_BASELINE_TOTAL_BYTES = 8_388_608
MAX_CHANGE_FILES = 64
MAX_CHANGE_FILE_BYTES = 524_288
MAX_CHANGE_TOTAL_BYTES = 4_194_304
MAX_DELETED_PATHS = 64
MAX_TOOLS = 8
MAX_TOOL_ARGS = 16
MAX_TOOL_ARG_LENGTH = 255
MAX_TIMEOUT_MS = 600_000
MIN_TIMEOUT_MS = 1_000
MAX_OUTPUT_BYTES_CEILING = 262_144
MAX_PATCH_BYTES_CEILING = 1_048_576
MAX_PATCH_FILES_CEILING = 256

# Staged content is text-only by construction: the patch artifact is a unified text diff,
# so NUL bytes, other C0 controls and invalid UTF-8 are refused at the contract layer.
_CONTROL_CHARS = re.compile(r"[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]")


class InvalidRequest(ValueError):
    def __init__(self) -> None:
        super().__init__("Invalid sandbox request.")


def _object(value: object, keys: set[str]) -> dict:
    if not isinstance(value, dict) or value.keys() != keys:
        raise InvalidRequest()
    return value


def _integer(value: object, minimum: int, maximum: int) -> int:
    if type(value) is not int or not minimum <= value <= maximum:
        raise InvalidRequest()
    return value


def _relative_path(value: object, *, allow_root: bool = False) -> str:
    """Validate a workspace-relative path: no traversal, no VCS/env/key material, bounded."""
    if allow_root and value == ".":
        return "."
    if not isinstance(value, str) or not value or len(value) > MAX_PATH_LENGTH or "\\" in value:
        raise InvalidRequest()
    parts = value.split("/")
    if len(parts) > MAX_PATH_DEPTH:
        raise InvalidRequest()
    for part in parts:
        if part in {"", ".", ".."} or part.startswith("-") or not SAFE_SEGMENT.fullmatch(part):
            raise InvalidRequest()
        if part in FORBIDDEN_SEGMENTS:
            raise InvalidRequest()
    basename = parts[-1]
    if basename in FORBIDDEN_BASENAMES or basename.startswith(".env."):
        raise InvalidRequest()
    if basename.lower().endswith(FORBIDDEN_SUFFIXES):
        raise InvalidRequest()
    return value


def _file_list(value: object, *, maximum_files: int, maximum_file_bytes: int, maximum_total: int) -> list[tuple[str, bytes]]:
    if not isinstance(value, list) or not 1 <= len(value) <= maximum_files:
        raise InvalidRequest()
    files: list[tuple[str, bytes]] = []
    names: set[str] = set()
    total = 0
    for item in value:
        entry = _object(item, {"path", "contentBase64"})
        path = _relative_path(entry["path"])
        encoded = entry["contentBase64"]
        if not isinstance(encoded, str) or len(encoded) > ((maximum_file_bytes * 4) // 3 + 8):
            raise InvalidRequest()
        if path in names:
            raise InvalidRequest()
        try:
            content = base64.b64decode(encoded, validate=True)
        except (ValueError, binascii.Error):
            raise InvalidRequest() from None
        if len(content) > maximum_file_bytes:
            raise InvalidRequest()
        try:
            text = content.decode("utf-8", errors="strict")
        except UnicodeDecodeError:
            raise InvalidRequest() from None
        if _CONTROL_CHARS.search(text):
            raise InvalidRequest()
        total += len(content)
        if total > maximum_total:
            raise InvalidRequest()
        names.add(path)
        files.append((path, content))
    return files


def _tool_entry(value: object, *, toolchain: dict[str, ToolSpec]) -> tuple[str, tuple[str, ...], str]:
    entry = _object(value, {"id", "args", "cwd"})
    tool_id = entry["id"]
    if not isinstance(tool_id, str) or tool_id not in toolchain or tool_id not in COMPILED_TOOL_IDS:
        raise InvalidRequest()
    spec = toolchain[tool_id]
    args = entry["args"]
    if not isinstance(args, list) or len(args) > MAX_TOOL_ARGS:
        raise InvalidRequest()
    validated: list[str] = []
    path_args = 0
    for arg in args:
        if not isinstance(arg, str) or len(arg) > MAX_TOOL_ARG_LENGTH or _CONTROL_CHARS.search(arg):
            raise InvalidRequest()
        if arg.startswith("-"):
            # Flag-shaped operands must be exact entries of the compiled allowlist; any
            # other flag (including shell-ish or experimental ones) fails closed.
            if arg not in spec.arg_allowlist:
                raise InvalidRequest()
            validated.append(arg)
            continue
        if path_args >= spec.path_args_max:
            raise InvalidRequest()
        # Operand-shaped arguments are workspace-relative file paths, never free-form text.
        _relative_path(arg)
        validated.append(arg)
        path_args += 1
    cwd = _relative_path(entry["cwd"], allow_root=True)
    return tool_id, tuple(validated), cwd


@dataclass(frozen=True, slots=True)
class ExecuteRunRequest:
    request_id: str
    agent_id: int
    project_id: int
    baseline: tuple[tuple[str, bytes], ...]
    changes: tuple[tuple[str, bytes], ...]
    deleted_paths: tuple[str, ...]
    tools: tuple[tuple[str, tuple[str, ...], str], ...]
    timeout_ms: int
    max_output_bytes: int
    max_patch_bytes: int
    max_patch_files: int


def parse_exec(value: object, *, commands: frozenset[str], projects: frozenset[int],
               toolchain: dict[str, ToolSpec]) -> ExecuteRunRequest:
    root = _object(value, {"contractVersion", "requestId", "principal", "baseline", "changes", "tools", "limits", "timeoutMs"})
    if root["contractVersion"] != CONTRACT_VERSION:
        raise InvalidRequest()
    request_id = root["requestId"]
    if not isinstance(request_id, str) or not REQUEST_ID.fullmatch(request_id):
        raise InvalidRequest()
    principal = _object(root["principal"], {"agentId", "projectId"})
    agent_id = _integer(principal["agentId"], 1, 2**53 - 1)
    project_id = _integer(principal["projectId"], 1, 2**53 - 1)
    if project_id not in projects:
        raise InvalidRequest()

    baseline_root = _object(root["baseline"], {"files"})
    baseline = tuple(_file_list(baseline_root["files"], maximum_files=MAX_BASELINE_FILES,
                                maximum_file_bytes=MAX_BASELINE_FILE_BYTES, maximum_total=MAX_BASELINE_TOTAL_BYTES))

    changes_root = _object(root["changes"], {"files", "deletedPaths"})
    raw_changes = changes_root["files"]
    if not isinstance(raw_changes, list) or len(raw_changes) > MAX_CHANGE_FILES:
        raise InvalidRequest()
    changes: tuple[tuple[str, bytes], ...] = ()
    if raw_changes:
        changes = tuple(_file_list(raw_changes, maximum_files=MAX_CHANGE_FILES,
                                   maximum_file_bytes=MAX_CHANGE_FILE_BYTES, maximum_total=MAX_CHANGE_TOTAL_BYTES))
    raw_deleted = changes_root["deletedPaths"]
    if not isinstance(raw_deleted, list) or len(raw_deleted) > MAX_DELETED_PATHS:
        raise InvalidRequest()
    deleted: tuple[str, ...] = ()
    if raw_deleted:
        deleted_names: set[str] = set()
        baseline_names = {path for path, _ in baseline}
        change_names = {path for path, _ in changes}
        for item in raw_deleted:
            path = _relative_path(item)
            if path in deleted_names or path not in baseline_names or path in change_names:
                raise InvalidRequest()
            deleted_names.add(path)
        deleted = tuple(raw_deleted)

    tools_root = root["tools"]
    if not isinstance(tools_root, list) or not 1 <= len(tools_root) <= MAX_TOOLS:
        raise InvalidRequest()
    tools = []
    for item in tools_root:
        tool_id, args, cwd = _tool_entry(item, toolchain=toolchain)
        # The compiled manifest is intersected with the operator allowlist up front; a tool
        # id that is compiled but not allowed (or allowed but not compiled) never executes.
        if tool_id not in commands:
            raise InvalidRequest()
        tools.append((tool_id, args, cwd))

    limits = _object(root["limits"], {"maxOutputBytes", "maxPatchBytes", "maxPatchFiles"})
    max_output = _integer(limits["maxOutputBytes"], 1_024, MAX_OUTPUT_BYTES_CEILING)
    max_patch_bytes = _integer(limits["maxPatchBytes"], 1_024, MAX_PATCH_BYTES_CEILING)
    max_patch_files = _integer(limits["maxPatchFiles"], 1, MAX_PATCH_FILES_CEILING)

    return ExecuteRunRequest(request_id, agent_id, project_id, baseline, changes, deleted, tuple(tools),
                             _integer(root["timeoutMs"], MIN_TIMEOUT_MS, MAX_TIMEOUT_MS),
                             max_output, max_patch_bytes, max_patch_files)