import io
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

    def test_insecure_endpoints_rejected(self):
        for url in ("http://example.org/v1/witness", "https://user@example.org/v1/witness",
                    "https://example.org/v1/witness?x=1", "https://example.org/other"):
            with self.subTest(url=url), self.assertRaises(ValueError):
                RemoteAnchor(url, key=self.api_key, **self.identity)


if __name__ == "__main__":
    unittest.main()
