import base64
import copy
import unittest

from exec_contract import InvalidRequest, parse_exec
from toolchain import TOOLCHAIN, COMPILED_TOOL_IDS, ToolSpec

B64 = lambda text: base64.b64encode(text).decode("ascii")  # noqa: E731


def payload(**overrides):
    body = {
        "contractVersion": "sandbox.v2", "requestId": "exec-contract-0001",
        "principal": {"agentId": 2, "projectId": 7},
        "baseline": {"files": [{"path": "src/app.txt", "contentBase64": B64(b"hello\n")}]},
        "changes": {"files": [{"path": "src/app.txt", "contentBase64": B64(b"hello v2\n")}], "deletedPaths": []},
        "tools": [{"id": "selftest", "args": [], "cwd": "."}],
        "limits": {"maxOutputBytes": 4096, "maxPatchBytes": 65536, "maxPatchFiles": 16},
        "timeoutMs": 5000,
    }
    body.update(overrides)
    return body


POLICY = {"commands": frozenset({"selftest", "test", "typecheck"}), "projects": frozenset({7}), "toolchain": TOOLCHAIN}


class ExecContractTests(unittest.TestCase):
    def test_parses_bounded_request(self):
        request = parse_exec(payload(), **POLICY)
        self.assertEqual(request.request_id, "exec-contract-0001")
        self.assertEqual(request.baseline, (("src/app.txt", b"hello\n"),))
        self.assertEqual(request.changes, (("src/app.txt", b"hello v2\n"),))
        self.assertEqual(request.tools, (("selftest", (), "."),))
        self.assertEqual(request.max_patch_bytes, 65536)

    def test_rejects_version_and_policy_violations(self):
        for mutate in (
            lambda p: p.update(contractVersion="sandbox.v1"),
            lambda p: p.update(requestId="bad id!"),
            lambda p: p.update(principal={"agentId": 2, "projectId": 8}),
            lambda p: p.update(principal={"agentId": 0, "projectId": 7}),
            lambda p: p.update(tools=[{"id": "selftest", "args": [], "cwd": "."}] * 9),
            lambda p: p.update(tools=[{"id": "rm", "args": [], "cwd": "."}]),
            lambda p: p.update(limits={"maxOutputBytes": 0, "maxPatchBytes": 65536, "maxPatchFiles": 16}),
            lambda p: p.update(timeoutMs=999),
            lambda p: p.update(timeoutMs=True),
            lambda p: p.update(extra="no"),
        ):
            with self.subTest(mutate=mutate):
                body = payload()
                mutate(body)
                with self.assertRaises(InvalidRequest):
                    parse_exec(body, **POLICY)
        for missing in ("commands", "projects", "toolchain"):
            with self.assertRaises(InvalidRequest):
                parse_exec(payload(), **{**POLICY, missing: frozenset() if missing != "toolchain" else {}})

    def test_rejects_shell_and_flag_injection(self):
        # "test" allows up to 8 path operands plus the exact --test-reporter=tap flag.
        for args in (["--help"], ["--experimental-shell"], ["-e", "import os"], ["--test-reporter=tap", "--allow-extra"],
                     ["a;rm -rf /"], ["$(whoami)"], ["a\nb"], ["--"], ["x" * 256]):
            with self.subTest(args=args):
                body = payload(tools=[{"id": "test", "args": args, "cwd": "."}])
                with self.assertRaises(InvalidRequest):
                    parse_exec(body, **POLICY)
        # typecheck takes no operands at all.
        body = payload(tools=[{"id": "typecheck", "args": ["src/app.txt"], "cwd": "."}])
        with self.assertRaises(InvalidRequest):
            parse_exec(body, **POLICY)

    def test_accepts_allowlisted_flag_and_path_operands(self):
        body = payload(tools=[{"id": "test", "args": ["--test-reporter=tap", "tests/a.test.mjs", "tests/b.test.mjs"], "cwd": "."}])
        request = parse_exec(body, **POLICY)
        self.assertEqual(request.tools[0][1], ("--test-reporter=tap", "tests/a.test.mjs", "tests/b.test.mjs"))

    def test_rejects_forbidden_paths(self):
        forbidden = ["../escape.txt", "/etc/passwd", ".git/config", "src/.git/config", ".env", ".env.local",
                     "secrets/id.pem", "home/.npmrc", "id_rsa", "id_ed25519", "certs/server.key", "a\\b",
                     "dir/./x", "x/", "-leading", "." + "y" * 65, "ok/" + "z" * 65]
        for path in forbidden:
            with self.subTest(path=path):
                body = payload(baseline={"files": [{"path": path, "contentBase64": B64(b"x\n")}]})
                with self.assertRaises(InvalidRequest):
                    parse_exec(body, **POLICY)

    def test_rejects_binary_and_control_content(self):
        for content in (b"null\x00byte", b"\xff\xfe invalid utf8", b"bell\x07", b"del\x7f"):
            with self.subTest(content=content):
                body = payload(changes={"files": [{"path": "src/app.txt", "contentBase64": B64(content)}], "deletedPaths": []})
                with self.assertRaises(InvalidRequest):
                    parse_exec(body, **POLICY)

    def test_rejects_oversized_and_duplicate_staging(self):
        big = "x" * (524_288 + 1)
        body = payload(baseline={"files": [{"path": "big.txt", "contentBase64": B64(big.encode())}]})
        with self.assertRaises(InvalidRequest):
            parse_exec(body, **POLICY)
        many = [{"path": f"f{i:03}.txt", "contentBase64": B64(b"x\n")} for i in range(257)]
        body = payload(baseline={"files": many})
        with self.assertRaises(InvalidRequest):
            parse_exec(body, **POLICY)
        dup = [{"path": "same.txt", "contentBase64": B64(b"a\n")}, {"path": "same.txt", "contentBase64": B64(b"b\n")}]
        body = payload(baseline={"files": dup})
        with self.assertRaises(InvalidRequest):
            parse_exec(body, **POLICY)

    def test_deleted_paths_must_exist_and_not_overlap_changes(self):
        body = payload(changes={"files": [], "deletedPaths": ["src/app.txt"]})
        self.assertEqual(parse_exec(body, **POLICY).deleted_paths, ("src/app.txt",))
        body = payload(changes={"files": [], "deletedPaths": ["missing.txt"]})
        with self.assertRaises(InvalidRequest):
            parse_exec(body, **POLICY)
        body = payload(changes={"files": [{"path": "src/app.txt", "contentBase64": B64(b"v\n")}],
                                "deletedPaths": ["src/app.txt"]})
        with self.assertRaises(InvalidRequest):
            parse_exec(body, **POLICY)

    def test_empty_changes_and_deletions_are_allowed(self):
        body = payload(changes={"files": [], "deletedPaths": []},
                       tools=[{"id": "selftest", "args": [], "cwd": "src"}])
        request = parse_exec(body, **POLICY)
        self.assertEqual(request.changes, ())
        self.assertEqual(request.deleted_paths, ())
        self.assertEqual(request.tools[0][2], "src")

    def test_compiled_manifest_ids_are_closed(self):
        self.assertEqual(COMPILED_TOOL_IDS, frozenset({"typecheck", "lint", "test", "build", "selftest"}))
        # A tool compiled but absent from the operator allowlist never executes.
        body = payload(tools=[{"id": "lint", "args": [], "cwd": "."}])
        with self.assertRaises(InvalidRequest):
            parse_exec(body, **POLICY)
        body = payload(tools=[{"id": "selftest", "args": [], "cwd": "."}])
        policy = {**POLICY, "commands": frozenset({"lint"})}
        with self.assertRaises(InvalidRequest):
            parse_exec(body, **policy)
        # ToolSpec argv is absolute and fixed; manifest data never accepts request input.
        spec = TOOLCHAIN["typecheck"]
        self.assertTrue(spec.argv[0].startswith("/"))
        self.assertIsInstance(spec, ToolSpec)


if __name__ == "__main__":
    unittest.main()