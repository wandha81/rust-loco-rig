"""Verification probe for the operator-pinned /opt/rimora-toolchain layer (FU1).

Asserts:
1. Unpinned/absent tools (curl, bash, sh, git, npm) fail closed at the contract layer.
2. When /opt/rimora-toolchain is present (or --require-toolchain is passed), all
   pinned binaries (node, tsc, eslint, next) exist, are executable, and match
   /opt/rimora-toolchain/SHA256SUMS.
"""

from __future__ import annotations

import argparse
import hashlib
import os
from pathlib import Path
import sys

import exec_contract
import toolchain

PINNED_BINARIES = ("node", "tsc", "eslint", "next")
FORBIDDEN_TOOLS = ("curl", "bash", "sh", "git", "npm", "wget", "python")


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def verify_unpinned_tools_fail_closed() -> None:
    for tool_id in FORBIDDEN_TOOLS:
        if tool_id in toolchain.COMPILED_TOOL_IDS:
            raise AssertionError(f"forbidden tool {tool_id!r} present in COMPILED_TOOL_IDS")
        try:
            exec_contract.parse_exec(
                {"toolId": tool_id, "args": []},
                commands=toolchain.COMPILED_TOOL_IDS,
                projects=frozenset({1}),
                toolchain=toolchain.TOOLCHAIN,
            )
        except ValueError:
            continue
        raise AssertionError(f"forbidden tool {tool_id!r} did not fail closed in parse_exec")


def verify_toolchain_dir(root: Path) -> list[str]:
    bin_dir = root / "bin"
    sums_path = root / "SHA256SUMS"
    if not sums_path.is_file():
        raise AssertionError(f"missing checksum manifest: {sums_path}")

    expected: dict[str, str] = {}
    for line in sums_path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line:
            continue
        digest, raw_path = line.split(None, 1)
        expected[Path(raw_path.strip()).name] = digest.lower()

    verified: list[str] = []
    for name in PINNED_BINARIES:
        target = bin_dir / name
        if not target.exists():
            raise AssertionError(f"missing pinned binary: {target}")
        if not os.access(target, os.X_OK):
            raise AssertionError(f"pinned binary not executable: {target}")
        if name not in expected:
            raise AssertionError(f"binary {name!r} missing from {sums_path}")
        actual = sha256_file(target.resolve())
        if actual != expected[name]:
            raise AssertionError(
                f"checksum mismatch for {target}: expected {expected[name]}, got {actual}"
            )
        verified.append(name)
    return verified


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Verify /opt/rimora-toolchain and fail-closed contract")
    parser.add_argument("--toolchain-root", default="/opt/rimora-toolchain")
    parser.add_argument(
        "--require-toolchain",
        action="store_true",
        help="Fail if /opt/rimora-toolchain is absent (default: skip binary check when absent).",
    )
    args = parser.parse_args(argv)

    verify_unpinned_tools_fail_closed()

    root = Path(args.toolchain_root)
    if root.exists():
        verified = verify_toolchain_dir(root)
        print(f"toolchain_probe: verified {','.join(verified)} under {root}")
    elif args.require_toolchain:
        print(f"toolchain_probe: ERROR missing {root}", file=sys.stderr)
        return 1
    else:
        print(f"toolchain_probe: {root} absent (selftest-only fail-closed mode); contract ok")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
