"""Optional operator-owned SQLite consent evidence store. No HTTP endpoint."""
import hashlib
import hmac
import json
import os
import re
import secrets
import sqlite3
from contextlib import closing
from datetime import datetime, timedelta, timezone
from pathlib import Path

CATEGORIES = ("necessary", "preferences", "analytics", "marketing")
IDENTIFIER = re.compile(r"[A-Za-z0-9._:-]{1,120}")
SERVICE = re.compile(r"[A-Za-z0-9._-]{1,64}")
REQUEST = re.compile(r"[0-9a-f]{32}")


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=True,
                      allow_nan=False).encode("ascii")


class PersistentAnchor:
    """Explicitly provisioned, separately administered monotonic SQLite witness.

    Keep the witness outside ledger backups and protect its key and storage.
    Restoring both stores together defeats this local witness. No auto-enrollment.
    """

    def __init__(self, path, *, key, scope, key_id):
        if not isinstance(key, bytes) or len(key) < 32:
            raise ValueError("A separate anchor key is required")
        if not all(isinstance(x, str) and IDENTIFIER.fullmatch(x) for x in (scope, key_id)):
            raise ValueError("Invalid anchor identity")
        self.path = Path(path).resolve()
        self.key, self.scope, self.key_id = key, scope, key_id

    def _connect(self):
        # mode=rw is essential: a missing witness must never be recreated.
        db = sqlite3.connect(self.path.as_uri() + "?mode=rw", uri=True, timeout=5)
        db.execute("PRAGMA synchronous=FULL")
        return db

    def _tag(self, generation, marker):
        return hmac.new(self.key, b"bcc-witness-v1\x00" +
                        canonical([self.scope, self.key_id, generation, marker]),
                        hashlib.sha256).hexdigest()

    @staticmethod
    def _valid_marker(marker):
        return isinstance(marker, str) and re.fullmatch(r"[0-9a-f]{64}", marker) is not None

    def provision(self, marker):
        if not self._valid_marker(marker):
            raise ValueError("Invalid witness marker")
        # No overwrite, even after interrupted provisioning.
        fd = os.open(self.path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
        os.close(fd)
        with closing(self._connect()) as db, db:
            db.execute("BEGIN IMMEDIATE")
            db.execute("""CREATE TABLE witness (id INTEGER PRIMARY KEY CHECK(id=1),
                       generation INTEGER NOT NULL, marker TEXT NOT NULL, tag TEXT NOT NULL)""")
            db.execute("INSERT INTO witness VALUES (1, 0, ?, ?)", (marker, self._tag(0, marker)))

    def _read(self, db):
        row = db.execute("SELECT generation, marker, tag FROM witness WHERE id=1").fetchone()
        if row is None:
            raise ValueError("Witness state missing")
        generation, marker, tag = row
        if (type(generation) is not int or generation < 0 or not self._valid_marker(marker)
                or not isinstance(tag, str) or not hmac.compare_digest(self._tag(generation, marker), tag)):
            raise ValueError("Witness authentication failed")
        return generation, marker

    def verify(self, marker):
        with closing(self._connect()) as db:
            generation, current = self._read(db)
            if not self._valid_marker(marker) or not hmac.compare_digest(current, marker):
                raise ValueError("Ledger rollback or interrupted commit detected")
            return generation

    def advance(self, expected, marker):
        if not self._valid_marker(expected) or not self._valid_marker(marker) or expected == marker:
            raise ValueError("Invalid witness advancement")
        with closing(self._connect()) as db, db:
            db.execute("BEGIN IMMEDIATE")
            generation, current = self._read(db)
            if not hmac.compare_digest(current, expected):
                raise ValueError("Stale witness advancement")
            generation += 1
            db.execute("UPDATE witness SET generation=?, marker=?, tag=? WHERE id=1",
                       (generation, marker, self._tag(generation, marker)))
            return generation


class ConsentLedger:
    """Trusted backend must handle authentication, origin/CSRF and authorization.

    Use an operator-private directory, a stable secret and explicit retention.
    One scope and key per database; rotation requires a separate migration.
    HMAC authenticates records, not the visitor identity or legal consent.
    """

    def __init__(self, path, *, key, key_id, scope, revision, retention_days,
                 service_categories, anchor=None, enroll_anchor=False):
        if not isinstance(key, bytes) or len(key) < 32:
            raise ValueError("A server-owned key of at least 32 bytes is required")
        if not all(isinstance(x, str) and IDENTIFIER.fullmatch(x)
                   for x in (key_id, scope)):
            raise ValueError("Invalid key ID or scope")
        if not isinstance(revision, str) or not 1 <= len(revision) <= 160:
            raise ValueError("Invalid policy revision")
        if type(retention_days) is not int or not 1 <= retention_days <= 3650:
            raise ValueError("Explicit retention days required")
        if not isinstance(service_categories, dict) or len(service_categories) > 24:
            raise ValueError("Invalid service catalog")
        if any(not isinstance(k, str) or not SERVICE.fullmatch(k) or
               v not in CATEGORIES[1:] for k, v in service_categories.items()):
            raise ValueError("Invalid service catalog")
        if type(enroll_anchor) is not bool or (enroll_anchor and anchor is None):
            raise ValueError("Explicit anchor enrollment requires a witness")
        if anchor is not None:
            if (not isinstance(anchor, PersistentAnchor) or anchor.scope != scope
                    or anchor.key_id != key_id or hmac.compare_digest(anchor.key, key)):
                raise ValueError("Witness identity or key mismatch")
            if Path(path).resolve() == anchor.path or (
                    Path(path).exists() and anchor.path.exists()
                    and os.path.samefile(path, anchor.path)):
                raise ValueError("Witness must use separate storage")
        self.anchor = anchor
        self.path, self.key = path, key
        self.key_id, self.scope, self.revision = key_id, scope, revision
        self.retention_days = retention_days
        self.service_categories = dict(service_categories)
        with closing(self._connect()) as db, db:
            db.execute("BEGIN IMMEDIATE")
            db.execute("CREATE TABLE IF NOT EXISTS metadata (id INTEGER PRIMARY KEY CHECK(id=1), binding TEXT NOT NULL)")
            db.execute("""CREATE TABLE IF NOT EXISTS events (
                event_id TEXT PRIMARY KEY, subject TEXT NOT NULL, request_id TEXT NOT NULL,
                expires_at TEXT NOT NULL, payload TEXT NOT NULL, tag TEXT NOT NULL,
                UNIQUE(subject, request_id))""")
            db.execute("CREATE INDEX IF NOT EXISTS expiry_index ON events(expires_at)")
            db.execute("""CREATE TABLE IF NOT EXISTS integrity_state (
                id INTEGER PRIMARY KEY CHECK(id=1), count INTEGER NOT NULL,
                tip TEXT NOT NULL, tag TEXT NOT NULL)""")
            db.execute("""CREATE TABLE IF NOT EXISTS anchor_marker (
                id INTEGER PRIMARY KEY CHECK(id=1), nonce TEXT NOT NULL, marker TEXT NOT NULL)""")
            binding = db.execute("SELECT binding FROM metadata WHERE id=1").fetchone()
            state = db.execute("SELECT count, tip, tag FROM integrity_state WHERE id=1").fetchone()
            legacy = self._binding(legacy=True)
            current = self._binding()
            if enroll_anchor and self.anchor.path.exists():
                raise ValueError("Witness already exists; enrollment cannot overwrite")
            if binding is None:
                if self.anchor is not None and not enroll_anchor:
                    raise ValueError("Explicit witness enrollment required")
                if state is not None or db.execute("SELECT 1 FROM events LIMIT 1").fetchone():
                    raise ValueError("Ledger binding missing")
                db.execute("INSERT INTO metadata VALUES (1, ?)", (current,))
                self._seal_state(db)
                if self.anchor is not None:
                    self.anchor.provision(self._new_marker(db))
            elif enroll_anchor and hmac.compare_digest(binding[0], self._binding(anchored=False)):
                self._verify_state(db, enrolling=True)
                db.execute("UPDATE metadata SET binding=? WHERE id=1", (current,))
                self.anchor.provision(self._new_marker(db))
            elif hmac.compare_digest(binding[0], legacy) and state is None and self.anchor is None:
                # The legacy format authenticates individual events only.
                # Migration verifies every surviving record before sealing it.
                self._seal_state(db)
                db.execute("UPDATE metadata SET binding=? WHERE id=1", (current,))
            elif hmac.compare_digest(binding[0], current) and not enroll_anchor:
                self._verify_state(db)
            else:
                raise ValueError("Ledger scope, key or integrity format does not match")

    def _connect(self):
        db = sqlite3.connect(self.path, timeout=5)
        db.execute("PRAGMA secure_delete=ON")
        db.execute("PRAGMA synchronous=FULL")
        return db

    def _mac(self, domain, value):
        return hmac.new(self.key, domain + b"\x00" + value, hashlib.sha256).hexdigest()

    def _binding(self, *, legacy=False, anchored=None):
        if anchored is None:
            anchored = self.anchor is not None
        domain = b"binding" if legacy else (b"binding-v3-anchored" if anchored else b"binding-v2")
        return self._mac(domain, canonical([self.scope, self.key_id]))

    def _chain(self, db):
        tip = self._mac(b"chain-genesis-v1", canonical([self.scope, self.key_id]))
        count = 0
        for row in db.execute("SELECT rowid, * FROM events ORDER BY rowid"):
            self._verified(row[1:])
            tip = self._mac(b"chain-link-v1", canonical([tip, list(row)]))
            count += 1
        return count, tip

    def _state_tag(self, count, tip):
        return self._mac(b"chain-state-v1",
                         canonical([self.scope, self.key_id, count, tip]))

    def _verify_state(self, db, *, enrolling=False):
        binding = db.execute("SELECT binding FROM metadata WHERE id=1").fetchone()
        expected_binding = self._binding(anchored=False) if enrolling else self._binding()
        if not binding or not hmac.compare_digest(binding[0], expected_binding):
            raise ValueError("Ledger binding integrity failure")
        state = db.execute("SELECT count, tip, tag FROM integrity_state WHERE id=1").fetchone()
        if state is None:
            raise ValueError("Ledger integrity state missing")
        count, tip, tag = state
        if type(count) is not int or count < 0 or not isinstance(tip, str) or not isinstance(tag, str):
            raise ValueError("Invalid ledger integrity state")
        if not hmac.compare_digest(self._state_tag(count, tip), tag):
            raise ValueError("Ledger integrity state authentication failed")
        actual_count, actual_tip = self._chain(db)
        if count != actual_count or not hmac.compare_digest(tip, actual_tip):
            raise ValueError("Ledger event chain integrity failure")
        if self.anchor is not None and not enrolling:
            row = db.execute("SELECT nonce, marker FROM anchor_marker WHERE id=1").fetchone()
            if (row is None or not isinstance(row[0], str) or not REQUEST.fullmatch(row[0])
                    or not PersistentAnchor._valid_marker(row[1])
                    or not hmac.compare_digest(self._marker(db, row[0]), row[1])):
                raise ValueError("Ledger witness marker integrity failure")
            self.anchor.verify(row[1])
            return row[1]
        if db.execute("SELECT 1 FROM anchor_marker LIMIT 1").fetchone():
            raise ValueError("Unexpected witness marker")
        return None

    def _marker(self, db, nonce):
        state = db.execute("SELECT count, tip, tag FROM integrity_state WHERE id=1").fetchone()
        return self._mac(b"witness-marker-v1", canonical([self.scope, self.key_id, nonce, list(state)]))

    def _new_marker(self, db):
        nonce = secrets.token_hex(16)
        marker = self._marker(db, nonce)
        db.execute("""INSERT INTO anchor_marker VALUES (1, ?, ?)
                      ON CONFLICT(id) DO UPDATE SET nonce=excluded.nonce, marker=excluded.marker""",
                   (nonce, marker))
        return marker

    def _advance_anchor(self, db, previous):
        if self.anchor is not None:
            # Commit witness FIRST, while holding the ledger write transaction.
            # Crash before ledger commit deliberately blocks use of stale data.
            self.anchor.advance(previous, self._new_marker(db))

    def _seal_state(self, db):
        count, tip = self._chain(db)
        db.execute("""INSERT INTO integrity_state VALUES (1, ?, ?, ?)
                      ON CONFLICT(id) DO UPDATE SET count=excluded.count,
                      tip=excluded.tip, tag=excluded.tag""",
                   (count, tip, self._state_tag(count, tip)))

    def _subject(self, token):
        if not isinstance(token, bytes) or len(token) != 32:
            raise ValueError("An operator-issued 32-byte random subject token is required")
        return self._mac(b"subject", canonical(self.scope) + b"\x00" + token)

    def _decision(self, kind, categories, services, gpc):
        if kind not in ("decision", "withdrawal", "gpc_optout") or type(gpc) is not bool:
            raise ValueError("Invalid event type or signal")
        if not isinstance(categories, dict) or set(categories) != set(CATEGORIES):
            raise ValueError("Invalid categories")
        if any(type(v) is not bool for v in categories.values()) or not categories["necessary"]:
            raise ValueError("Invalid category choice")
        if (gpc or kind == "gpc_optout") and categories["marketing"]:
            raise ValueError("Marketing must be denied")
        if kind == "gpc_optout" and not gpc:
            raise ValueError("Missing GPC signal")
        if kind == "withdrawal" and any(categories[k] for k in CATEGORIES[1:]):
            raise ValueError("Withdrawal must deny all optional categories")
        if not isinstance(services, dict) or set(services) - set(self.service_categories):
            raise ValueError("Unknown services")
        for sid, value in services.items():
            if type(value) is not bool or (value and not categories[self.service_categories[sid]]):
                raise ValueError("Invalid service choice")
        return {"kind": kind, "categories": dict(categories), "gpc": gpc,
                "services": {sid: services.get(sid, False) for sid in self.service_categories},
                "revision": self.revision}

    def _verified(self, row):
        event_id, subject, request_id, expiry, payload, tag = row
        if not hmac.compare_digest(self._mac(b"event", payload.encode("ascii")), tag):
            raise ValueError("Ledger record integrity failure")
        record = json.loads(payload)
        if (record["event_id"], record["subject"], record["request_id"], record["expires_at"],
                record["scope"], record["key_id"]) != (
                event_id, subject, request_id, expiry, self.scope, self.key_id):
            raise ValueError("Ledger index integrity failure")
        return record

    def record(self, token, *, request_id, kind, categories, services, gpc):
        """Persist a validated event; replay of identical request is idempotent."""
        if not isinstance(request_id, str) or not REQUEST.fullmatch(request_id):
            raise ValueError("Use a random 32-character hexadecimal request ID")
        subject = self._subject(token)
        decision = self._decision(kind, categories, services, gpc)
        now = datetime.now(timezone.utc)
        with closing(self._connect()) as db, db:
            db.execute("BEGIN IMMEDIATE")
            previous = self._verify_state(db)
            row = db.execute("SELECT * FROM events WHERE subject=? AND request_id=?",
                             (subject, request_id)).fetchone()
            if row:
                old = self._verified(row)
                if old["expires_at"] <= now.isoformat():
                    raise ValueError("Expired request replay")
                if old["decision"] != decision:
                    raise ValueError("Conflicting request replay")
                return old["event_id"]
            event_id = secrets.token_hex(16)
            record = {"schema": 1, "event_id": event_id, "subject": subject,
                      "request_id": request_id, "scope": self.scope, "key_id": self.key_id,
                      "recorded_at": now.isoformat(),
                      "expires_at": (now + timedelta(days=self.retention_days)).isoformat(),
                      "decision": decision}
            payload = canonical(record)
            db.execute("INSERT INTO events VALUES (?,?,?,?,?,?)",
                       (event_id, subject, request_id, record["expires_at"],
                        payload.decode("ascii"), self._mac(b"event", payload)))
            self._seal_state(db)
            self._advance_anchor(db, previous)
            return event_id

    def history(self, token):
        """Verify and return non-expired evidence for one authorized subject."""
        subject = self._subject(token)
        now = datetime.now(timezone.utc).isoformat()
        with closing(self._connect()) as db:
            db.execute("BEGIN")
            self._verify_state(db)
            rows = db.execute("SELECT * FROM events WHERE subject=? ORDER BY rowid",
                              (subject,)).fetchall()
        return [r for r in map(self._verified, rows) if r["expires_at"] > now]

    def purge_expired(self):
        """Operator-scheduled retention job; backups need separate retention."""
        now = datetime.now(timezone.utc).isoformat()
        with closing(self._connect()) as db, db:
            db.execute("BEGIN IMMEDIATE")
            previous = self._verify_state(db)
            # Keyset batches bound Python memory. A single write transaction
            # ensures that a later integrity failure rolls back earlier deletes.
            last_rowid = None
            deleted = 0
            while True:
                if last_rowid is None:
                    rows = db.execute("SELECT rowid, * FROM events ORDER BY rowid LIMIT 256").fetchall()
                else:
                    rows = db.execute("SELECT rowid, * FROM events WHERE rowid > ? ORDER BY rowid LIMIT 256",
                                      (last_rowid,)).fetchall()
                if not rows:
                    if deleted:
                        self._seal_state(db)
                        self._advance_anchor(db, previous)
                    return deleted
                last_rowid = rows[-1][0]
                ids = [(r["event_id"],) for r in (self._verified(row[1:]) for row in rows)
                       if r["expires_at"] <= now]
                db.executemany("DELETE FROM events WHERE event_id=?", ids)
                deleted += len(ids)

    def erase_subject(self, token):
        """Authorized rights workflow only; operator determines legal retention."""
        subject = self._subject(token)
        with closing(self._connect()) as db, db:
            db.execute("BEGIN IMMEDIATE")
            previous = self._verify_state(db)
            deleted = db.execute("DELETE FROM events WHERE subject=?", (subject,)).rowcount
            if deleted:
                self._seal_state(db)
                self._advance_anchor(db, previous)
            return deleted

    def checkpoint(self, *, anchor_key):
        """Export an authenticated snapshot digest for independent custody.

        The caller must retain the newest checkpoint outside this database.
        This does not establish freshness or automatically guard subsequent writes.
        """
        if not isinstance(anchor_key, bytes) or len(anchor_key) < 32 or hmac.compare_digest(anchor_key, self.key):
            raise ValueError("A separate independent anchor key is required")
        with closing(self._connect()) as db:
            db.execute("BEGIN")
            self._verify_state(db)
            digest = hashlib.sha256()
            count = 0
            for row in db.execute("SELECT rowid, * FROM events ORDER BY rowid"):
                self._verified(row[1:])
                digest.update(canonical(list(row)) + b"\n")
                count += 1
            payload = {"schema": 1, "scope": self.scope, "key_id": self.key_id,
                       "count": count, "digest": digest.hexdigest()}
            tag = hmac.new(anchor_key, b"bcc-anchor-v1\x00" + canonical(payload), hashlib.sha256).hexdigest()
            return {"payload": payload, "tag": tag}

    def verify_checkpoint(self, expected, *, anchor_key):
        """Reject deletion, reordering, addition or rollback against trusted snapshot."""
        try:
            actual = self.checkpoint(anchor_key=anchor_key)
            return hmac.compare_digest(canonical(actual), canonical(expected))
        except (ValueError, TypeError, sqlite3.Error, KeyError, UnicodeError):
            return False
