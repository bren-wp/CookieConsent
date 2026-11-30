import importlib.util
import secrets
import sqlite3
import shutil
import tempfile
import unittest
from unittest.mock import patch
from pathlib import Path

spec = importlib.util.spec_from_file_location("ledger", Path(__file__).resolve().parent.parent / "tools/consent_ledger.py")
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class LedgerTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.path = Path(self.temp.name) / "ledger.sqlite3"
        self.options = dict(key=secrets.token_bytes(32), key_id="test", scope="example.org",
                            revision="policy-1", retention_days=30,
                            service_categories={"stats": "analytics"})
        self.ledger = module.ConsentLedger(self.path, **self.options)
        self.token = secrets.token_bytes(32)
        self.choice = dict(necessary=True, preferences=False, analytics=True, marketing=False)

    def record(self, **changes):
        data = dict(request_id=secrets.token_hex(16), kind="decision", categories=self.choice,
                    services={"stats": True}, gpc=False)
        data.update(changes)
        return self.ledger.record(self.token, **data)

    def test_persistence_replay_withdrawal_and_erasure(self):
        request = secrets.token_hex(16)
        event = self.record(request_id=request)
        self.assertEqual(self.record(request_id=request), event)
        with self.assertRaises(ValueError):
            self.record(request_id=request, services={"stats": False})
        reopened = module.ConsentLedger(self.path, **self.options)
        self.assertEqual(reopened.history(self.token)[0]["event_id"], event)
        self.record(kind="withdrawal", categories={**self.choice, "analytics": False}, services={})
        self.assertEqual(len(reopened.history(self.token)), 2)
        self.assertEqual(reopened.history(secrets.token_bytes(32)), [])
        self.assertEqual(reopened.erase_subject(self.token), 2)
        self.assertEqual(reopened.history(self.token), [])

    def test_tamper_and_wrong_key(self):
        self.record()
        with self.assertRaises(ValueError):
            module.ConsentLedger(self.path, **{**self.options, "key": secrets.token_bytes(32)})
        with sqlite3.connect(self.path) as db:
            db.execute("UPDATE events SET payload=replace(payload, 'policy-1', 'policy-2')")
        with self.assertRaises(ValueError):
            self.ledger.history(self.token)

    def test_gpc_and_service_validation(self):
        with self.assertRaises(ValueError):
            self.record(gpc=True, categories={**self.choice, "marketing": True})
        with self.assertRaises(ValueError):
            self.record(services={"unknown": True})
        with self.assertRaises(ValueError):
            self.record(categories={**self.choice, "analytics": False})
        self.record(kind="gpc_optout", gpc=True)
        self.assertTrue(self.ledger.history(self.token)[0]["decision"]["gpc"])
        self.assertEqual(self.ledger.purge_expired(), 0)

    def test_independent_checkpoint_detects_rollback_and_deletion(self):
        anchor_key = secrets.token_bytes(32)
        self.record()
        backup = self.path.with_suffix(".backup")
        shutil.copyfile(self.path, backup)
        self.record()
        expected = self.ledger.checkpoint(anchor_key=anchor_key)
        self.assertTrue(self.ledger.verify_checkpoint(expected, anchor_key=anchor_key))
        self.assertFalse(self.ledger.verify_checkpoint(expected, anchor_key=secrets.token_bytes(32)))
        restored = module.ConsentLedger(backup, **self.options)
        self.assertFalse(restored.verify_checkpoint(expected, anchor_key=anchor_key))
        with sqlite3.connect(self.path) as db:
            db.execute("DELETE FROM events WHERE rowid=(SELECT max(rowid) FROM events)")
        self.assertFalse(self.ledger.verify_checkpoint(expected, anchor_key=anchor_key))
        with self.assertRaises(ValueError):
            self.ledger.checkpoint(anchor_key=self.options["key"])

    def test_batched_retention_rolls_back_on_late_integrity_failure(self):
        # Build valid, expired records without waiting for the real clock.
        for _ in range(260):
            self.record()
        with sqlite3.connect(self.path) as db:
            for event_id, payload in db.execute("SELECT event_id, payload FROM events").fetchall():
                record = module.json.loads(payload)
                record["expires_at"] = "2000-01-01T00:00:00+00:00"
                encoded = module.canonical(record)
                db.execute("UPDATE events SET expires_at=?, payload=?, tag=? WHERE event_id=?",
                           (record["expires_at"], encoded.decode("ascii"),
                            self.ledger._mac(b"event", encoded), event_id))
            # The fixture deliberately edits authenticated expiry timestamps.
            self.ledger._seal_state(db)
            last = db.execute("SELECT event_id, tag FROM events ORDER BY rowid DESC LIMIT 1").fetchone()
            db.execute("UPDATE events SET tag='invalid' WHERE event_id=?", (last[0],))
        with self.assertRaises(ValueError):
            self.ledger.purge_expired()
        with sqlite3.connect(self.path) as db:
            self.assertEqual(db.execute("SELECT count(*) FROM events").fetchone()[0], 260)
            db.execute("UPDATE events SET tag=? WHERE event_id=?", (last[1], last[0]))
        self.record()
        self.assertEqual(self.ledger.purge_expired(), 260)
        self.assertEqual(len(self.ledger.history(self.token)), 1)
        self.assertEqual(self.ledger.purge_expired(), 0)

    def test_chain_rejects_missing_event_for_all_operations(self):
        self.record()
        self.record()
        with sqlite3.connect(self.path) as db:
            db.execute("DELETE FROM events WHERE rowid=(SELECT min(rowid) FROM events)")
        for operation in (self.record, lambda: self.ledger.history(self.token),
                          self.ledger.purge_expired, lambda: self.ledger.erase_subject(self.token),
                          lambda: module.ConsentLedger(self.path, **self.options)):
            with self.subTest(operation=operation):
                with self.assertRaises(ValueError):
                    operation()

    def test_legacy_migration_and_missing_state_fail_closed(self):
        event = self.record()
        with sqlite3.connect(self.path) as db:
            db.execute("DROP TABLE integrity_state")
            db.execute("UPDATE metadata SET binding=?", (self.ledger._binding(legacy=True),))
        migrated = module.ConsentLedger(self.path, **self.options)
        self.assertEqual(migrated.history(self.token)[0]["event_id"], event)
        with sqlite3.connect(self.path) as db:
            db.execute("DELETE FROM integrity_state")
        with self.assertRaises(ValueError):
            module.ConsentLedger(self.path, **self.options)
        with self.assertRaises(ValueError):
            migrated.history(self.token)

    def anchored(self):
        self.anchor = module.PersistentAnchor(self.path.with_suffix(".witness"),
                                              key=secrets.token_bytes(32),
                                              scope=self.options["scope"], key_id=self.options["key_id"])
        self.ledger = module.ConsentLedger(self.path, **self.options, anchor=self.anchor,
                                           enroll_anchor=True)

    def test_enrollment_lost_ack_recovers_exact_marker(self):
        event = self.record()
        anchor = module.PersistentAnchor(self.path.with_suffix(".witness"),
                                         key=secrets.token_bytes(32),
                                         scope=self.options["scope"], key_id=self.options["key_id"])
        provision = anchor.provision
        def lost_ack(marker):
            provision(marker)
            raise OSError("Lost enrollment acknowledgement")
        with patch.object(anchor, "provision", side_effect=lost_ack):
            with self.assertRaises(OSError):
                module.ConsentLedger(self.path, **self.options, anchor=anchor, enroll_anchor=True)
        with self.assertRaises(ValueError):
            module.ConsentLedger(self.path, **self.options, anchor=anchor)
        ledger = module.ConsentLedger(self.path, **self.options, anchor=anchor, enroll_anchor=True)
        self.assertEqual(ledger.history(self.token)[0]["event_id"], event)
        with self.assertRaises(ValueError):
            module.ConsentLedger(self.path, **self.options, anchor=anchor, enroll_anchor=True)
        anchor.path.unlink()
        with self.assertRaises(sqlite3.Error):
            module.ConsentLedger(self.path, **self.options, anchor=anchor)
        self.assertFalse(anchor.path.exists())

    def test_enrollment_before_provision_and_conflicting_witness(self):
        anchor = module.PersistentAnchor(self.path.with_suffix(".witness"),
                                         key=secrets.token_bytes(32),
                                         scope=self.options["scope"], key_id=self.options["key_id"])
        with patch.object(anchor, "provision", side_effect=OSError("Offline")):
            with self.assertRaises(OSError):
                module.ConsentLedger(self.path, **self.options, anchor=anchor, enroll_anchor=True)
        anchor.provision("a" * 64)
        with self.assertRaises(ValueError):
            module.ConsentLedger(self.path, **self.options, anchor=anchor, enroll_anchor=True)
        self.assertEqual(anchor.verify("a" * 64), 0)

    def test_witness_blocks_snapshot_rollback_and_config_downgrade(self):
        self.record()
        self.anchored()
        backup = self.path.with_suffix(".old")
        shutil.copyfile(self.path, backup)
        request = secrets.token_hex(16)
        event = self.record(request_id=request)
        self.assertEqual(self.record(request_id=request), event)
        with sqlite3.connect(self.anchor.path) as db:
            self.assertEqual(db.execute("SELECT generation FROM witness").fetchone()[0], 1)
        with self.assertRaises(ValueError):
            module.ConsentLedger(self.path, **self.options)
        self.assertEqual(self.ledger.erase_subject(self.token), 2)
        with sqlite3.connect(self.anchor.path) as db:
            self.assertEqual(db.execute("SELECT generation FROM witness").fetchone()[0], 2)
        shutil.copyfile(backup, self.path)
        with self.assertRaises(ValueError):
            self.ledger.history(self.token)
        with self.assertRaises(ValueError):
            module.ConsentLedger(self.path, **self.options, anchor=self.anchor)

    def test_witness_interrupted_commit_reconciles_on_restart(self):
        self.anchored()
        request = secrets.token_hex(16)
        with patch.object(self.anchor, "reconcile", side_effect=RuntimeError("Witness offline")):
            with self.assertRaises(RuntimeError):
                self.record(request_id=request)
        with sqlite3.connect(self.path) as db:
            self.assertEqual(db.execute("SELECT count(*) FROM events").fetchone()[0], 1)
            event = db.execute("SELECT event_id FROM events").fetchone()[0]
        with sqlite3.connect(self.anchor.path) as db:
            self.assertEqual(db.execute("SELECT generation FROM witness").fetchone()[0], 0)
        self.ledger = module.ConsentLedger(self.path, **self.options, anchor=self.anchor)
        self.assertEqual(self.record(request_id=request), event)
        self.assertEqual(len(self.ledger.history(self.token)), 1)
        with sqlite3.connect(self.anchor.path) as db:
            self.assertEqual(db.execute("SELECT generation FROM witness").fetchone()[0], 1)
        self.anchor.path.unlink()
        with self.assertRaises(sqlite3.Error):
            self.record()
        self.assertFalse(self.anchor.path.exists())

    def test_witness_lost_ack_is_idempotent(self):
        self.anchored()
        request = secrets.token_hex(16)
        reconcile = self.anchor.reconcile
        def lost_ack(expected, marker):
            reconcile(expected, marker)
            raise RuntimeError("Lost acknowledgement")
        with patch.object(self.anchor, "reconcile", side_effect=lost_ack):
            with self.assertRaises(RuntimeError):
                self.record(request_id=request)
        self.ledger = module.ConsentLedger(self.path, **self.options, anchor=self.anchor)
        event = self.record(request_id=request)
        self.assertEqual(self.ledger.history(self.token)[0]["event_id"], event)
        with sqlite3.connect(self.anchor.path) as db:
            self.assertEqual(db.execute("SELECT generation FROM witness").fetchone()[0], 1)

    def test_witness_journal_tamper_and_missing_pending_intent(self):
        self.anchored()
        with patch.object(self.anchor, "reconcile", side_effect=RuntimeError("Offline")):
            with self.assertRaises(RuntimeError):
                self.record()
        with sqlite3.connect(self.path) as db:
            db.execute("UPDATE anchor_intent SET tag='invalid'")
        with self.assertRaises(ValueError):
            self.ledger.history(self.token)
        with sqlite3.connect(self.path) as db:
            db.execute("DELETE FROM anchor_intent")
        with self.assertRaises(ValueError):
            self.ledger.history(self.token)

    def test_witness_pending_erasure_is_reconciled_without_resurrection(self):
        self.anchored()
        self.record()
        def offline_on_new(expected, marker):
            try:
                return self.anchor.verify(marker)
            except ValueError:
                raise RuntimeError("Offline before advancement")
        with patch.object(self.anchor, "reconcile", side_effect=offline_on_new):
            with self.assertRaises(RuntimeError):
                self.ledger.erase_subject(self.token)
        self.ledger = module.ConsentLedger(self.path, **self.options, anchor=self.anchor)
        self.assertEqual(self.ledger.history(self.token), [])
        with sqlite3.connect(self.anchor.path) as db:
            self.assertEqual(db.execute("SELECT generation FROM witness").fetchone()[0], 2)

    def test_witness_authentication_and_stale_cas(self):
        self.anchored()
        with sqlite3.connect(self.path) as db:
            marker = db.execute("SELECT marker FROM anchor_marker").fetchone()[0]
        self.assertEqual(self.anchor.verify(marker), 0)
        self.record()
        with self.assertRaises(ValueError):
            self.anchor.advance(marker, "a" * 64)
        with sqlite3.connect(self.anchor.path) as db:
            db.execute("UPDATE witness SET generation=0")
        with self.assertRaises(ValueError):
            self.ledger.history(self.token)

    def test_persistent_merkle_index_and_legacy_migration(self):
        empty = self.ledger.merkle_checkpoint()
        for _ in range(7):
            self.record()
        expected = self.ledger.merkle_checkpoint()
        self.assertEqual(expected["count"], 7)
        self.assertNotEqual(expected["root"], empty["root"])
        reopened = module.ConsentLedger(self.path, **self.options)
        self.assertEqual(reopened.merkle_checkpoint(), expected)
        with sqlite3.connect(self.path) as db:
            self.assertEqual(db.execute("SELECT count(*) FROM merkle_nodes").fetchone()[0], 12)
            db.execute("DROP TABLE merkle_nodes")
        migrated = module.ConsentLedger(self.path, **self.options)
        self.assertEqual(migrated.merkle_checkpoint(), expected)
        self.assertEqual(migrated.erase_subject(self.token), 7)
        self.assertEqual(migrated.merkle_checkpoint(), empty)
        with sqlite3.connect(self.path) as db:
            self.assertEqual(db.execute("SELECT count(*) FROM merkle_nodes").fetchone()[0], 1)

    def test_merkle_node_tampering_blocks_reads_and_writes(self):
        for _ in range(3):
            self.record()
        with sqlite3.connect(self.path) as db:
            db.execute("UPDATE merkle_nodes SET digest=? WHERE ordinal=1", ("0" * 64,))
        for operation in (self.record, lambda: self.ledger.history(self.token),
                          self.ledger.merkle_checkpoint, self.ledger.purge_expired):
            with self.assertRaises(ValueError):
                operation()
        with self.assertRaises(ValueError):
            module.ConsentLedger(self.path, **self.options)

    def test_merkle_missing_or_extra_nodes_rejected(self):
        self.record()
        with sqlite3.connect(self.path) as db:
            db.execute("INSERT INTO merkle_nodes VALUES (999, 1, 0, ?)", ("0" * 64,))
        with self.assertRaises(ValueError):
            self.ledger.merkle_checkpoint()
        with sqlite3.connect(self.path) as db:
            db.execute("DELETE FROM merkle_nodes")
        with self.assertRaises(ValueError):
            module.ConsentLedger(self.path, **self.options)

    def test_merkle_migration_cannot_bypass_witness(self):
        self.anchored()
        self.record()
        expected = self.ledger.merkle_checkpoint()
        backup = self.path.with_suffix(".old")
        shutil.copyfile(self.path, backup)
        self.record()
        with sqlite3.connect(backup) as db:
            db.execute("DROP TABLE merkle_nodes")
        with self.assertRaises(ValueError):
            module.ConsentLedger(backup, **self.options, anchor=self.anchor)
        self.assertNotEqual(self.ledger.merkle_checkpoint(), expected)

    def test_erasure_rejects_tampered_subject_row(self):
        self.record()
        with sqlite3.connect(self.path) as db:
            db.execute("UPDATE events SET tag='invalid'")
        with self.assertRaises(ValueError):
            self.ledger.erase_subject(self.token)


if __name__ == "__main__":
    unittest.main()
