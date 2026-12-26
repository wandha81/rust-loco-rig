"""Compiled sandbox.v2 toolchain manifest. This module is data only; it never executes anything.

Security model: the request can only *select* tools by id and pass arguments that survive
`exec_contract.parse_exec` validation against these compiled specs. The executable path and
the fixed argument prefix are never request-controllable, no shell is involved, and the
manifest is intersected with the operator allowlist (`SANDBOX_EXEC_ALLOWED_TOOLS`) at server
startup. A tool id missing from either set is refused at the contract layer (fail closed).

The verification tools (`typecheck`, `lint`, `test`, `build`) point at operator-pinned
binaries under `/opt/rimora-toolchain/bin/` — the deployment must layer that toolchain into
the image (see docs/guides/sandbox-exec-operations.md and docs/adr/...-adr-0007-...).
`selftest` runs the fixed script bundled in the image so CI can prove the full
execute -> cleanup -> patch path without any external toolchain.
"""

from dataclasses import dataclass

# Per-tool wall-clock caps. The request-level overall deadline always applies on top.
TOOLCHAIN_TIMEOUT_TYPECHECK_MS = 300_000
TOOLCHAIN_TIMEOUT_LINT_MS = 300_000
TOOLCHAIN_TIMEOUT_TEST_MS = 480_000
TOOLCHAIN_TIMEOUT_BUILD_MS = 600_000
TOOLCHAIN_TIMEOUT_SELFTEST_MS = 30_000

TOOLCHAIN_OUTPUT_SMALL = 131_072
TOOLCHAIN_OUTPUT_LARGE = 262_144
TOOLCHAIN_OUTPUT_SELFTEST = 4_096


@dataclass(frozen=True, slots=True)
class ToolSpec:
    """One allowlisted tool. `argv` is absolute and fixed; requests may never extend it."""

    tool_id: str
    argv: tuple[str, ...]
    # Exact additional flag strings accepted after the fixed argv (never free-form flags).
    arg_allowlist: frozenset[str]
    # Maximum number of workspace-relative file operands (0 = the tool takes no operands).
    path_args_max: int
    timeout_ms: int
    max_output_bytes: int


TOOLCHAIN: dict[str, ToolSpec] = {
    "typecheck": ToolSpec(
        "typecheck",
        ("/opt/rimora-toolchain/bin/tsc", "--noEmit", "--pretty", "false"),
        frozenset(),
        0,
        TOOLCHAIN_TIMEOUT_TYPECHECK_MS,
        TOOLCHAIN_OUTPUT_SMALL,
    ),
    "lint": ToolSpec(
        "lint",
        ("/opt/rimora-toolchain/bin/eslint", "--max-warnings", "0"),
        frozenset(),
        4,
        TOOLCHAIN_TIMEOUT_LINT_MS,
        TOOLCHAIN_OUTPUT_SMALL,
    ),
    "test": ToolSpec(
        "test",
        ("/usr/local/bin/node", "--test", "--test-concurrency=1"),
        frozenset({"--test-reporter=tap"}),
        8,
        TOOLCHAIN_TIMEOUT_TEST_MS,
        TOOLCHAIN_OUTPUT_LARGE,
    ),
    "build": ToolSpec(
        "build",
        ("/opt/rimora-toolchain/bin/next", "build"),
        frozenset(),
        0,
        TOOLCHAIN_TIMEOUT_BUILD_MS,
        TOOLCHAIN_OUTPUT_LARGE,
    ),
    # Bundled fixed-script smoke tool; works on the stock python:3.12-alpine base image.
    "selftest": ToolSpec(
        "selftest",
        ("/usr/local/bin/python3", "/app/selftest.py"),
        frozenset(),
        0,
        TOOLCHAIN_TIMEOUT_SELFTEST_MS,
        TOOLCHAIN_OUTPUT_SELFTEST,
    ),
}

COMPILED_TOOL_IDS = frozenset(TOOLCHAIN)