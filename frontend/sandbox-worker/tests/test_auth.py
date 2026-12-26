import hmac
import time
import unittest

from auth import AuthenticationError, SandboxAuthenticator, _b64, _sign, load_keyring


class SandboxAuthTests(unittest.TestCase):
    def test_request_and_response_binding(self):
        secret = bytes(range(32))
        keyring = load_keyring("test:" + _b64(secret))
        auth = SandboxAuthenticator(keyring, "test")
        path, body = "/v1/execute", b'{"request":"example"}'
        request, trace, nonce = "request_00000001", "trace_0000000001", "nonce_0000000001"
        stamp = str(int(time.time()))
        fields = ("sandbox.v1", "request", "POST", path, "test", request, trace, nonce, stamp)
        mac = _sign(secret, fields, body)
        headers = [(b"x-sandbox-" + key, value.encode()) for key, value in zip(
            (b"key-id", b"request-id", b"trace-id", b"nonce", b"timestamp"), ("test", request, trace, nonce, stamp))]
        headers.append((b"authorization", ("Sandbox-HMAC-SHA256 " + mac).encode()))
        for invalid_headers, invalid_body in ((headers + [(b"cookie", b"x=y")], body),
                                               (headers + [(b"X-Forwarded-Proto", b"https")], body),
                                               (headers + [(b"Origin", b"https://example.test")], body),
                                               (headers + headers[:1], body), (headers, body + b" ")):
            with self.assertRaises(AuthenticationError):
                auth.authenticate("POST", path, invalid_headers, invalid_body)
        context = auth.authenticate("POST", path, headers, body)
        with self.assertRaises(AuthenticationError):
            auth.authenticate("POST", path, headers, body)
        response = auth.sign_response(context, 200, b"{}")
        self.assertEqual(response["x-sandbox-request-id"], request)
        self.assertNotEqual(response["x-sandbox-signature"], auth.sign_response(context, 200, b"{ } ")["x-sandbox-signature"])
        self.assertNotEqual(response["x-sandbox-signature"], auth.sign_response(context, 201, b"{}")["x-sandbox-signature"])

    def test_keyring_fails_closed(self):
        key = _b64(bytes(range(32)))
        for value in ("", "bad", "x:bad", f"x:{key},x:{key}", f"x:{key},y:{key}"):
            with self.assertRaises(AuthenticationError):
                load_keyring(value)
        with self.assertRaises(AuthenticationError):
            SandboxAuthenticator(load_keyring(f"x:{key}"), "y")


class SandboxAuthV2Tests(unittest.TestCase):
    """sandbox.v2 binds the v2 protocol literal; v1 and v2 credentials never cross."""

    def setUp(self):
        self.secret = bytes(range(32))
        self.keyring = load_keyring("test:" + _b64(self.secret))
        self.v1 = SandboxAuthenticator(self.keyring, "test")
        self.v2 = SandboxAuthenticator(self.keyring, "test", version="sandbox.v2")

    def signed_headers(self, version, method, path, body, *, key_id="test"):
        request, trace, nonce = "request_0000000002", "trace_0000000002", "nonce_0000000002"
        stamp = str(int(time.time()))
        mac = _sign(self.secret, (version, "request", method, path, key_id, request, trace, nonce, stamp), body)
        headers = [(b"x-sandbox-" + key, value.encode()) for key, value in zip(
            (b"key-id", b"request-id", b"trace-id", b"nonce", b"timestamp"), (key_id, request, trace, nonce, stamp))]
        headers.append((b"authorization", ("Sandbox-HMAC-SHA256 " + mac).encode()))
        return headers

    def test_version_separation_of_paths_and_signatures(self):
        path, body = "/v2/execute", b'{"request":"example"}'
        headers = self.signed_headers("sandbox.v2", "POST", path, body)
        context = self.v2.authenticate("POST", path, headers, body)
        self.assertEqual(context.path, path)
        # The v1 signing literal never authenticates a v2 request, and neither server
        # accepts the other version's paths.
        with self.assertRaises(AuthenticationError):
            self.v2.authenticate("POST", path, self.signed_headers("sandbox.v1", "POST", path, body), body)
        with self.assertRaises(AuthenticationError):
            self.v1.authenticate("POST", path, headers, body)
        with self.assertRaises(AuthenticationError):
            self.v1.authenticate("GET", "/v2/health", headers, b"")
        with self.assertRaises(AuthenticationError):
            self.v2.authenticate("GET", "/v1/health", headers, b"")
        with self.assertRaises(AuthenticationError):
            SandboxAuthenticator(self.keyring, "test", version="sandbox.v3")

    def test_v2_response_signature_binds_the_v2_literal(self):
        headers = self.signed_headers("sandbox.v2", "GET", "/v2/health", b"")
        context = self.v2.authenticate("GET", "/v2/health", headers, b"")
        response = self.v2.sign_response(context, 200, b"{}")
        fields = ("sandbox.v2", "response", "GET", "/v2/health", "test", "test", context.request_id,
                  context.trace_id, context.nonce, "200")
        self.assertTrue(hmac.compare_digest(response["x-sandbox-signature"], _sign(self.secret, fields, b"{}")))
        # A v1-shaped response signature must not verify against the v2 fields.
        v1_fields = ("sandbox.v1",) + fields[1:]
        self.assertNotEqual(_sign(self.secret, v1_fields, b"{}"), response["x-sandbox-signature"])
