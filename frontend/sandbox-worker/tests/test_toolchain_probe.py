import hashlib
import os
from pathlib import Path
import tempfile
import unittest

import exec_toolchain_probe


class ToolchainProbeTests(unittest.TestCase):
    def test_unpinned_tools_fail_closed(self) -> None:
        exec_toolchain_probe.verify_unpinned_tools_fail_closed()

    def test_verify_toolchain_dir_passes_with_matching_hashes(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            bin_dir = root / "bin"
            bin_dir.mkdir()
            sums = []
            for name in exec_toolchain_probe.PINNED_BINARIES:
                p = bin_dir / name
                p.write_text(f"#!/bin/sh\necho {name}\n", encoding="utf-8")
                os.chmod(p, 0o755)
                digest = hashlib.sha256(p.read_bytes()).hexdigest()
                sums.append(f"{digest}  {p}")
            (root / "SHA256SUMS").write_text("\n".join(sums) + "\n", encoding="utf-8")

            verified = exec_toolchain_probe.verify_toolchain_dir(root)
            self.assertEqual(verified, list(exec_toolchain_probe.PINNED_BINARIES))

    def test_verify_toolchain_dir_fails_on_hash_mismatch(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            bin_dir = root / "bin"
            bin_dir.mkdir()
            sums = []
            for name in exec_toolchain_probe.PINNED_BINARIES:
                p = bin_dir / name
                p.write_text(f"#!/bin/sh\necho {name}\n", encoding="utf-8")
                os.chmod(p, 0o755)
                digest = "0" * 64 if name == "tsc" else hashlib.sha256(p.read_bytes()).hexdigest()
                sums.append(f"{digest}  {p}")
            (root / "SHA256SUMS").write_text("\n".join(sums) + "\n", encoding="utf-8")

            with self.assertRaises(AssertionError):
                exec_toolchain_probe.verify_toolchain_dir(root)

    def test_main_require_toolchain_fails_when_absent(self) -> None:
        rc = exec_toolchain_probe.main(["--toolchain-root", "/nonexistent-rimora-toolchain", "--require-toolchain"])
        self.assertEqual(rc, 1)


if __name__ == "__main__":
    unittest.main()
