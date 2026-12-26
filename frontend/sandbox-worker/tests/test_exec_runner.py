import hashlib
import os
import sys
import tempfile
import time
import unittest
from dataclasses import replace
from pathlib import Path
from threading import Event, Thread
from unittest import mock

from exec_contract import ExecuteRunRequest
from exec_runner import build_patch, run_exec_job, sweep_orphaned_runs, _redact_secrets
from toolchain import ToolSpec


def make_request(tools=(("ok", (), "."),), baseline=(("src/app.txt", b"hello\n"),), changes=(),
                 deleted=(), timeout_ms=30_000, max_output=65_536, max_patch_bytes=262_144, max_patch_files=64):
    return ExecuteRunRequest("exec-runner-test", 1, 7, baseline, changes, deleted, tools,
                             timeout_ms, max_output, max_patch_bytes, max_patch_files)


class ExecRunnerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.fixture_dir = tempfile.TemporaryDirectory(prefix="exec-fixtures-")
        fixtures = Path(cls.fixture_dir.name)
        (fixtures / "ok.py").write_text("import sys\nsys.stdout.write('done\\n')\n", encoding="ascii")
        (fixtures / "fail.py").write_text("import sys\nsys.stderr.write('boom\\n')\nsys.exit(3)\n", encoding="ascii")
        (fixtures / "sleeper.py").write_text("import time\ntime.sleep(30)\n", encoding="ascii")
        (fixtures / "mutator.py").write_text(
            "open('untouched.txt', 'w').write('MUTATED\\n')\n", encoding="ascii")
        (fixtures / "symlinker.py").write_text(
            "import os\nos.symlink('untouched.txt', 'link.txt')\n", encoding="ascii")
        (fixtures / "generator.py").write_text(
            "import os\nos.makedirs('dist', exist_ok=True)\nopen('dist/out.txt', 'w').write('built\\n')\n", encoding="ascii")
        (fixtures / "envprobe.py").write_text(
            "import os, sys\n"
            "ok = ('DATABASE_URL' not in os.environ and 'SANDBOX_EXEC_AUTH_KEYRING' not in os.environ\n"
            "      and os.environ.get('HOME', '').endswith('/work') and os.environ.get('PATH')\n"
            "      and os.environ.get('LANG') == 'C.UTF-8')\n"
            "sys.exit(0 if ok else 1)\n", encoding="ascii")
        cls.out_file = fixtures / "grandchild-output.txt"
        (fixtures / "grandchild_loop.py").write_text(
            f"import time\nout = {str(cls.out_file)!r}\n"
            "for _ in range(600):\n"
            "    with open(out, 'a') as handle:\n"
            "        handle.write('x' * 40 + '\\n')\n"
            "    time.sleep(0.05)\n", encoding="ascii")
        (fixtures / "spawner.py").write_text(
            f"import subprocess, sys, time\ngc = {str(fixtures / 'grandchild_loop.py')!r}\n"
            f"child = subprocess.Popen([sys.executable, gc])\n"
            "time.sleep(30)\n", encoding="ascii")

        def spec(name, timeout_ms=20_000, max_output=65_536, path_args_max=0, allowlist=frozenset()):
            return ToolSpec(name, (sys.executable, str(fixtures / f"{name}.py")), allowlist, path_args_max,
                            timeout_ms, max_output)

        cls.manifest = {name: spec(name) for name in ("ok", "fail", "sleeper", "mutator", "symlinker", "generator", "envprobe", "spawner")}
        cls.manifest["sleeper"] = replace(cls.manifest["sleeper"], timeout_ms=300)
        cls.manifest["operand_tool"] = ToolSpec("operand_tool", (sys.executable, str(fixtures / "ok.py")),
                                                frozenset(), 4, 20_000, 65_536)

    @classmethod
    def tearDownClass(cls):
        cls.fixture_dir.cleanup()

    def setUp(self):
        self.root_dir = tempfile.TemporaryDirectory(prefix="exec-root-")
        self.root = Path(self.root_dir.name)

    def tearDown(self):
        self.root_dir.cleanup()

    def run_job(self, request, cancelled=None, manifest=None):
        return run_exec_job(request, self.root, cancelled or Event(), manifest or self.manifest)

    def assert_root_empty(self):
        self.assertEqual(list(self.root.iterdir()), [], "run workspace must be cleaned up")

    def test_successful_run_produces_verified_patch_and_cleans_up(self):
        request = make_request(changes=(("src/app.txt", b"hello v2\n"),))
        result = self.run_job(request)
        self.assertEqual(result["status"], "succeeded")
        self.assertEqual(result["contractVersion"], "sandbox.v2")
        self.assertEqual(result["requestId"], "exec-runner-test")
        self.assertEqual(result["checks"][0]["exitCode"], 0)
        self.assertEqual(result["checks"][0]["stdout"], "done\n")
        self.assertEqual(sorted(result), ["checks", "contractVersion", "durationMs", "patch", "requestId", "status", "workspace"])
        patch = result["patch"]
        self.assertEqual(patch["files"], [{"path": "src/app.txt", "change": "modified", "addedLines": 1, "removedLines": 1}])
        self.assertEqual(patch["sha256"], hashlib.sha256(patch["diff"].encode("utf-8")).hexdigest())
        self.assertEqual(patch["bytes"], len(patch["diff"].encode("utf-8")))
        self.assertIn("-hello\n", patch["diff"])
        self.assertIn("+hello v2\n", patch["diff"])
        self.assertFalse(patch["redacted"])
        self.assertTrue(result["workspace"]["cleanedUp"])
        self.assert_root_empty()

    def test_nonzero_tool_exit_marks_failed_and_still_emits_patch(self):
        result = self.run_job(make_request(tools=(("fail", (), "."),), changes=(("src/app.txt", b"x\n"),)))
        self.assertEqual(result["status"], "failed")
        self.assertEqual(result["checks"][0]["exitCode"], 3)
        self.assertIn("boom", result["checks"][0]["stderr"])
        self.assertIsNotNone(result["patch"])
        self.assert_root_empty()

    def test_timeout_kills_process_and_cleans_up(self):
        started = time.monotonic()
        result = self.run_job(make_request(tools=(("sleeper", (), "."),)))
        self.assertEqual(result["status"], "timed_out")
        self.assertIsNone(result["checks"][0]["exitCode"])
        self.assertIn(result["checks"][0]["signal"], ("SIGTERM", "SIGKILL"))
        self.assertGreaterEqual(result["checks"][0]["durationMs"], 250)
        self.assertLess(time.monotonic() - started, 15)
        self.assertIsNone(result["patch"])
        self.assert_root_empty()

    def test_cancellation_kills_child_process_group_and_cleans_up(self):
        cancelled = Event()
        outcome = []

        def run():
            outcome.append(self.run_job(make_request(tools=(("spawner", (), "."),)), cancelled=cancelled))

        thread = Thread(target=run, daemon=True)
        thread.start()
        deadline = time.monotonic() + 8
        grown = False
        while time.monotonic() < deadline:
            try:
                if self.out_file.exists() and self.out_file.stat().st_size > 200:
                    grown = True
                    break
            except OSError:
                pass
            time.sleep(0.05)
        self.assertTrue(grown, "grandchild never started writing")
        cancelled.set()
        thread.join(15)
        self.assertFalse(thread.is_alive())
        self.assertEqual(outcome[0]["status"], "cancelled")
        self.assertIsNone(outcome[0]["checks"][0]["exitCode"])
        self.assert_root_empty()
        # The grandchild shared the killed process group: its output must stop growing.
        try:
            first = self.out_file.stat().st_size
            time.sleep(0.6)
            second = self.out_file.stat().st_size
            self.assertEqual(first, second, "grandchild process survived cancellation")
        finally:
            self.out_file.unlink(missing_ok=True)

    def test_baseline_mutation_by_tool_fails_closed(self):
        request = make_request(tools=(("mutator", (), "."),),
                               baseline=(("src/app.txt", b"hello\n"), ("untouched.txt", b"keep\n")),
                               changes=(("src/app.txt", b"hello v2\n"),))
        result = self.run_job(request)
        self.assertEqual(result["status"], "failed")
        self.assertIsNone(result["patch"])
        self.assert_root_empty()

    def test_symlink_created_by_tool_fails_closed(self):
        request = make_request(tools=(("symlinker", (), "."),), changes=(("src/app.txt", b"x\n"),))
        result = self.run_job(request)
        self.assertEqual(result["status"], "failed")
        self.assertIsNone(result["patch"])
        self.assert_root_empty()

    def test_oversized_patch_fails_closed(self):
        big = b"".join(b"line %d filler text\n" % i for i in range(3000))
        request = make_request(changes=(("src/app.txt", big),), max_patch_bytes=1024)
        result = self.run_job(request)
        self.assertEqual(result["status"], "failed")
        self.assertIsNone(result["patch"])
        self.assert_root_empty()

    def test_secret_bearing_diff_is_redacted_and_digest_bound(self):
        request = make_request(changes=(("src/app.txt", b"token: ghp_zzzzzzzzzzzzzzzzzzz\napi: ok\n"),))
        result = self.run_job(request)
        self.assertEqual(result["status"], "succeeded")
        patch = result["patch"]
        self.assertTrue(patch["redacted"])
        self.assertNotIn("ghp_", patch["diff"])
        self.assertIn("[masked]", patch["diff"])
        self.assertIn("api: ok", patch["diff"])
        self.assertEqual(patch["sha256"], hashlib.sha256(patch["diff"].encode("utf-8")).hexdigest())
        self.assert_root_empty()

    def test_redaction_residual_scan_fails_closed(self):
        # Redaction masks secret-shaped spans and the result re-scans clean...
        text, changed, clean = _redact_secrets("token: ghp_zzzzzzzzzzzzzzzzzzz\napi: ok\n")
        self.assertTrue(changed)
        self.assertTrue(clean)
        self.assertNotIn("ghp_", text)
        self.assertIn("[masked]", text)
        # ...and if a residual secret-shaped span ever survived redaction, the artifact
        # fails closed instead of shipping (defense in depth, exercised by injection).
        baseline = self.root / "b"
        work = self.root / "w"
        baseline.mkdir()
        work.mkdir()
        (baseline / "f.txt").write_bytes(b"x\n")
        (work / "f.txt").write_bytes(b"y\n")
        request = replace(make_request(), baseline=(("f.txt", b"x\n"),), changes=(("f.txt", b"y\n"),))
        with mock.patch("exec_runner._redact_secrets", lambda value: (value, False, False)):
            patch, error = build_patch(request, baseline, work, max_patch_bytes=65_536, max_patch_files=16)
        self.assertIsNone(patch)
        self.assertEqual(error, "secret_pattern")

    def test_missing_operand_and_missing_cwd_fail_closed(self):
        result = self.run_job(make_request(tools=(("operand_tool", ("missing.txt",), "."),)))
        self.assertEqual(result["status"], "failed")
        self.assertEqual(result["checks"][0]["exitCode"], 1)
        self.assertEqual(result["checks"][0]["stderr"], "Tool operand unavailable.\n")
        result = self.run_job(make_request(tools=(("ok", (), "nowhere"),)))
        self.assertEqual(result["checks"][0]["stderr"], "Working directory unavailable.\n")
        self.assert_root_empty()

    def test_unknown_tool_id_never_executes(self):
        result = self.run_job(make_request(tools=(("ghost", (), "."),)))
        self.assertEqual(result["status"], "failed")
        self.assertEqual(result["checks"][0]["stderr"], "Tool not in compiled manifest.\n")

    def test_tool_generated_files_excluded_from_patch(self):
        request = make_request(tools=(("generator", (), "."),))
        result = self.run_job(request)
        self.assertEqual(result["status"], "succeeded")
        self.assertEqual(result["patch"]["files"], [])
        self.assertEqual(result["patch"]["diff"], "")
        self.assert_root_empty()

    def test_deleted_candidate_path_appears_in_patch(self):
        request = make_request(baseline=(("src/app.txt", b"hello\n"), ("keep.txt", b"keep\n")),
                               deleted=("src/app.txt",))
        result = self.run_job(request)
        self.assertEqual(result["status"], "succeeded")
        self.assertEqual(result["patch"]["files"],
                         [{"path": "src/app.txt", "change": "deleted", "addedLines": 0, "removedLines": 1}])
        self.assertIn("--- a/src/app.txt", result["patch"]["diff"])
        self.assertIn("+++ /dev/null", result["patch"]["diff"])

    def test_child_environment_carries_no_control_plane_secrets(self):
        previous = os.environ.get("DATABASE_URL")
        os.environ["DATABASE_URL"] = "file:/control-plane-secret.db"
        os.environ["SANDBOX_EXEC_AUTH_KEYRING"] = "test:secret"
        try:
            result = self.run_job(make_request(tools=(("envprobe", (), "."),)))
        finally:
            if previous is None:
                os.environ.pop("DATABASE_URL", None)
            else:
                os.environ["DATABASE_URL"] = previous
            os.environ.pop("SANDBOX_EXEC_AUTH_KEYRING", None)
        self.assertEqual(result["checks"][0]["exitCode"], 0, "child env leaked control-plane values")

    def test_consecutive_runs_do_not_share_state(self):
        first = self.run_job(make_request(changes=(("src/app.txt", b"run-one\n"),)))
        self.assert_root_empty()
        second = self.run_job(make_request(changes=(("src/app.txt", b"run-two\n"),)))
        self.assertIn("run-one", first["patch"]["diff"])
        self.assertNotIn("run-two", first["patch"]["diff"])
        self.assertIn("run-two", second["patch"]["diff"])
        self.assertNotIn("run-one", second["patch"]["diff"])
        self.assert_root_empty()

    def test_cancelled_before_start_skips_every_tool(self):
        cancelled = Event()
        cancelled.set()
        request = make_request(tools=(("ok", (), "."), ("fail", (), ".")))
        result = self.run_job(request, cancelled=cancelled)
        self.assertEqual(result["status"], "cancelled")
        self.assertEqual([check["exitCode"] for check in result["checks"]], [None, None])
        self.assertIsNone(result["patch"])
        self.assert_root_empty()

    def test_sweep_removes_only_orphaned_exec_workspaces(self):
        (self.root / "exec-orphan-1").mkdir()
        (self.root / "exec-orphan-1" / "leftover.txt").write_text("stale")
        (self.root / "exec-orphan-2").mkdir()
        (self.root / "keep-me").mkdir()
        self.assertEqual(sweep_orphaned_runs(self.root), 2)
        self.assertEqual(sorted(entry.name for entry in self.root.iterdir()), ["keep-me"])
        (self.root / "keep-me").rmdir()

    def test_build_patch_directly_refuses_unsafe_worktree(self):
        # Unit-level: build_patch on a worktree containing a symlink fails closed.
        baseline = self.root / "b"
        work = self.root / "w"
        baseline.mkdir()
        work.mkdir()
        (baseline / "f.txt").write_bytes(b"x\n")
        (work / "f.txt").write_bytes(b"y\n")
        os.symlink(baseline / "f.txt", work / "link.txt")
        request = replace(make_request(), baseline=(("f.txt", b"x\n"),), changes=(("f.txt", b"y\n"),))
        patch, error = build_patch(request, baseline, work, max_patch_bytes=65_536, max_patch_files=16)
        self.assertIsNone(patch)
        self.assertEqual(error, "worktree_unsafe")


if __name__ == "__main__":
    unittest.main()