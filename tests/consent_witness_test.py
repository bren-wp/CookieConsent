import io
import ssl
import subprocess
import threading
import time
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
import secrets
import tempfile
import unittest
import sys
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "tools"))
from consent_ledger import ConsentLedger, PersistentAnchor, RemoteAnchor, make_witness_app


class WitnessTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.identity = dict(scope="example.org", key_id="test")
        self.api_key = secrets.token_bytes(32)
        self.anchor = PersistentAnchor(self.root / "witness.db", key=secrets.token_bytes(32), **self.identity)
        self.app = make_witness_app(self.anchor, api_key=self.api_key, allow_enrollment=True)

    def invoke(self, body, **overrides):
        raw = body if isinstance(body, bytes) else json.dumps(body).encode()
        env = dict(PATH_INFO="/v1/witness", REQUEST_METHOD="POST",
                   HTTP_AUTHORIZATION="Bearer " + self.api_key.hex(),
                   CONTENT_TYPE="application/json", CONTENT_LENGTH=str(len(raw)))
        env.update({"wsgi.url_scheme": "https", "wsgi.input": io.BytesIO(raw)})
        env.update(overrides)
        status = []
        result = b"".join(self.app(env, lambda s, h: status.append(s)))
        return int(status[0].split()[0]), result

    def payload(self, **changes):
        data = dict(operation="provision", marker="a" * 64, previous=None,
                    challenge=secrets.token_hex(16), **self.identity)
        data.update(changes)
        return data

    def test_api_security_and_monotonicity(self):
        self.assertEqual(self.invoke(self.payload(), HTTP_AUTHORIZATION="bad")[0], 401)
        self.assertEqual(self.invoke(self.payload(), **{"wsgi.url_scheme": "http"})[0], 403)
        self.assertEqual(self.invoke(self.payload(), HTTP_ORIGIN="https://example.org")[0], 403)
        self.assertEqual(self.invoke(self.payload(scope="wrong"))[0], 400)
        self.assertEqual(self.invoke(b'{"operation":"verify","operation":"provision"}')[0], 400)
        self.assertEqual(self.invoke(self.payload())[0], 200)
        self.assertEqual(self.invoke(self.payload())[0], 409)
        self.app = make_witness_app(self.anchor, api_key=self.api_key)
        self.assertEqual(self.invoke(self.payload())[0], 403)
        transition = self.payload(operation="reconcile", previous="a" * 64, marker="b" * 64)
        for _ in range(2):
            status, body = self.invoke(transition)
            self.assertEqual(status, 200)
            self.assertEqual(json.loads(body)["generation"], 1)
        self.assertEqual(self.invoke(self.payload(operation="advance", previous="a" * 64,
                                                  marker="c" * 64))[0], 409)

    def transport(self):
        outer = self
        class Connection:
            def __init__(self, host, port, **kwargs):
                self.context = kwargs["context"]
                assert self.context.check_hostname
            def request(self, method, path, body, headers):
                self.status, self.body = outer.invoke(body, HTTP_AUTHORIZATION=headers["Authorization"],
                                                      PATH_INFO=path, REQUEST_METHOD=method)
            def getresponse(self):
                conn = self
                class Response:
                    status = conn.status
                    def getheader(self, name):
                        return "application/json"
                    def read(self, length):
                        return conn.body[:length]
                return Response()
            def close(self):
                pass
        return Connection

    def test_remote_ledger_roundtrip(self):
        remote = RemoteAnchor("https://witness.example.org/v1/witness", key=self.api_key, **self.identity)
        options = dict(key=secrets.token_bytes(32), revision="v1", retention_days=30,
                       service_categories={}, anchor=remote, **self.identity)
        token = secrets.token_bytes(32)
        with patch("consent_ledger.http.client.HTTPSConnection", self.transport()):
            ledger = ConsentLedger(self.root / "ledger.db", **options, enroll_anchor=True)
            self.app = make_witness_app(self.anchor, api_key=self.api_key)
            event = ledger.record(token, request_id=secrets.token_hex(16), kind="decision",
                                  categories=dict(necessary=True, preferences=False, analytics=False,
                                                  marketing=False), services={}, gpc=False)
            reopened = ConsentLedger(self.root / "ledger.db", **options)
            self.assertEqual(reopened.history(token)[0]["event_id"], event)
            self.assertEqual(reopened.erase_subject(token), 1)
            self.assertEqual(reopened.history(token), [])

    def test_expiring_credential_overlap(self):
        old = secrets.token_bytes(32)
        now = time.time()
        self.app = make_witness_app(self.anchor, api_key=self.api_key,
                                    allow_enrollment=True, previous_api_key=old,
                                    previous_key_expires_at=now + 60)
        header = "Bearer " + old.hex()
        self.assertEqual(self.invoke(self.payload(), HTTP_AUTHORIZATION=header)[0], 200)
        with patch("consent_ledger.time.time", return_value=now + 61):
            self.assertEqual(self.invoke(self.payload(operation="verify"),
                                         HTTP_AUTHORIZATION=header)[0], 401)
            self.assertEqual(self.invoke(self.payload(operation="verify"))[0], 200)

    def test_real_tls_transport_and_certificate_rejection(self):
        cert, key = self.root / "cert.pem", self.root / "key.pem"
        subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes",
                        "-days", "1", "-subj", "/CN=localhost",
                        "-addext", "subjectAltName=DNS:localhost",
                        "-keyout", str(key), "-out", str(cert)],
                       check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        outer = self
        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass
            def do_POST(self):
                raw = self.rfile.read(int(self.headers["Content-Length"]))
                status, body = outer.invoke(raw, HTTP_AUTHORIZATION=self.headers["Authorization"],
                                            PATH_INFO=self.path, CONTENT_TYPE=self.headers["Content-Type"])
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
        server = HTTPServer(("127.0.0.1", 0), Handler)
        tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        tls.minimum_version = ssl.TLSVersion.TLSv1_2
        tls.load_cert_chain(cert, key)
        server.socket = tls.wrap_socket(server.socket, server_side=True)
        worker = threading.Thread(target=server.serve_forever, daemon=True)
        worker.start()
        self.addCleanup(server.server_close)
        self.addCleanup(worker.join, 5)
        self.addCleanup(server.shutdown)
        port = server.server_port
        def client(host, cafile=None):
            return RemoteAnchor(f"https://{host}:{port}/v1/witness",
                                key=self.api_key, cafile=cafile, **self.identity)
        remote = client("localhost", str(cert))
        remote.provision("a" * 64)
        self.assertEqual(remote.reconcile("a" * 64, "b" * 64), 1)
        self.assertEqual(remote.verify("b" * 64), 1)
        with self.assertRaises(ssl.SSLCertVerificationError):
            client("localhost").verify("b" * 64)
        with self.assertRaises(ssl.SSLCertVerificationError):
            client("127.0.0.1", str(cert)).verify("b" * 64)

    def test_witness_storage_key_migration_preserves_generation(self):
        first, second, third = "a" * 64, "b" * 64, "c" * 64
        self.anchor.provision(first)
        self.anchor.advance(first, second)
        new_key = secrets.token_bytes(32)
        with self.assertRaises(ValueError):
            self.anchor.rotate_storage_key(new_key, expected_generation=0, expected_marker=first)
        self.assertEqual(self.anchor.verify(second), 1)
        replacement = self.anchor.rotate_storage_key(new_key, expected_generation=1,
                                                     expected_marker=second)
        self.assertEqual(replacement.verify(second), 1)
        with self.assertRaises(ValueError):
            self.anchor.verify(second)
        self.assertEqual(replacement.advance(second, third), 2)
        restarted = PersistentAnchor(self.anchor.path, key=new_key, **self.identity)
        self.assertEqual(restarted.verify(third), 2)

    def test_witness_key_migration_rollback_on_failure(self):
        marker = "a" * 64
        self.anchor.provision(marker)
        new_key = secrets.token_bytes(32)
        original = PersistentAnchor._tag
        def fail_new(instance, generation, current):
            if instance.key == new_key:
                raise RuntimeError("Simulated migration interruption")
            return original(instance, generation, current)
        with patch.object(PersistentAnchor, "_tag", fail_new):
            with self.assertRaises(RuntimeError):
                self.anchor.rotate_storage_key(new_key, expected_generation=0,
                                               expected_marker=marker)
        self.assertEqual(self.anchor.verify(marker), 0)

    def test_insecure_endpoints_rejected(self):
        for url in ("http://example.org/v1/witness", "https://user@example.org/v1/witness",
                    "https://example.org/v1/witness?x=1", "https://example.org/other"):
            with self.subTest(url=url), self.assertRaises(ValueError):
                RemoteAnchor(url, key=self.api_key, **self.identity)


if __name__ == "__main__":
    unittest.main()
