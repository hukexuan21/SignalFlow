"""No Google access or production writes. Independent synthetic inboxes."""

import os, time, json, uuid, unittest, sqlite3
from datetime import datetime, timedelta
from unittest.mock import patch
from backend import cloud, db as d, pipeline
from backend.cloud_schema import CATALOG, YT
from backend.collectors import endpoint


def packet(**changes):
    row = dict(
        title="Synthetic integration fixture",
        url="https://dev.to/demo/1",
        summary="local test only",
    )
    return dict(
        dict(
            schema="signalflow/1",
            id=str(uuid.uuid4()),
            run=str(uuid.uuid4()),
            kind="dev",
            config="ai",
            items=[row],
            requests=1,
            skipped=0,
            at=d.now(),
            error="",
            status="ok",
        ),
        **changes,
    )


def before(hours):
    return (datetime.now(d.BJ) - timedelta(hours=hours)).isoformat()


class DriveTest(unittest.TestCase):
    def setUp(self):
        path = d.ROOT / "reports" / "drive-tests" / uuid.uuid4().hex
        self.root = path / "Drive"
        for folder in cloud.FOLDERS:
            (self.root / folder).mkdir(parents=True)
        for p in [
            patch.object(d, "DATA", path / "private"),
            patch.object(d, "DB", path / "private/db.sqlite3"),
            patch.dict(os.environ, SF_WATCH="", SF_DRIVE_ROOT=""),
        ]:
            p.start()
            self.addCleanup(p.stop)
        d.init()
        cloud.configure(str(self.root))

    def add(self, data, folder="incoming", settled=True):
        f = self.root / folder / (uuid.uuid4().hex + ".json")
        f.write_bytes(data if isinstance(data, bytes) else d.dump(data).encode())
        if settled:
            os.utime(f, (time.time() - 40,) * 2)
        return f

    def test_upgrade_local_snapshot(self):
        dest = d.DATA / "old.sqlite3"
        with sqlite3.connect(dest) as c:
            for v in range(1, 5):
                c.executescript(
                    (d.ROOT / f"backend/migrations/{v:03}.sql").read_text("utf8")
                )
            c.execute("pragma user_version=4")
            c.execute(
                "insert into items(title,notes,saved) values('test','private fixture',1)"
            )
        c.close()
        with patch.object(d, "DB", dest):
            d.init()
            d.init()
            with d.db() as c:
                self.assertEqual(c.execute("pragma user_version").fetchone()[0], 5)
                self.assertEqual(
                    tuple(c.execute("select notes,saved from items").fetchone()),
                    ("private fixture", 1),
                )
        copies = list((d.DATA / "backups").glob("before-v5-*.sqlite3"))
        self.assertEqual(len(copies), 1)
        check = sqlite3.connect(copies[0])
        try:
            self.assertEqual(check.execute("pragma user_version").fetchone()[0], 4)
            self.assertEqual(
                check.execute("select notes,saved from items").fetchone(),
                ("private fixture", 1),
            )
        finally:
            check.close()
        self.assertEqual(list(self.root.rglob("*.sqlite3")), [])

    def test_catalog(self):
        for source in CATALOG:
            self.assertEqual(
                endpoint(source["kind"], source["config"]),
                source["config"] if source["kind"] == "rss" else source["url"],
            )

    def test_replay_integrity(self):
        a = packet()
        f = self.add(a)
        self.assertEqual(cloud.scan()["added"], 1)
        self.add(a)
        self.add(dict(a, items=[]))
        self.add(packet())
        d.init()
        result = cloud.scan()
        self.assertEqual(
            (result["duplicates"], result["replayed"], result["isolated"]), (1, 1, 1)
        )
        self.assertEqual(cloud.scan()["files"], 0)
        self.assertEqual(json.loads(f.read_bytes()), a)
        with d.db() as c:
            self.assertEqual(c.execute("pragma integrity_check").fetchone()[0], "ok")
            self.assertEqual(d.one(c, "select count(*) n from items")["n"], 1)

    def test_same_name_revision_keeps_accepted_totals(self):
        f = self.add(packet())
        self.assertEqual(cloud.scan()["added"], 1)
        # A consumer can see a new revision at an old location after desktop resync.
        f.write_text(d.dump(packet(items=[])), encoding="utf8")
        os.utime(f, (time.time()-45,)*2)
        self.assertEqual(cloud.scan()["files"], 1)
        self.assertEqual(cloud.status()["added"], 1)
        f.write_text("invalid", encoding="utf8")
        os.utime(f, (time.time()-45,)*2)
        self.assertEqual(cloud.scan()["isolated"], 1)
        status = cloud.status()
        self.assertEqual((status["added"],status["isolated"]),(1,1))
        f.write_text(d.dump(packet()), encoding="utf8")
        os.utime(f, (time.time()-45,)*2)
        self.assertEqual(cloud.scan()["duplicates"], 1)
        status = cloud.status()
        self.assertEqual((status["added"],status["duplicates"],status["isolated"]),(1,1,0))
        self.assertEqual(status["issues"],[])
        self.assertEqual(cloud.scan()["files"],0)

    def test_remounted_root_recovers_delivery_without_reingestion(self):
        older = packet(at=before(1))
        self.add(older)
        self.assertEqual(cloud.scan()["added"], 1)
        self.root = self.root.parent / "Remounted"
        for folder in cloud.FOLDERS:
            (self.root/folder).mkdir(parents=True)
        cloud.configure(str(self.root))
        self.add(older)
        with patch.object(cloud, "ingest", side_effect=AssertionError("Unexpected reingest")):
            self.assertEqual(cloud.scan()["replayed"], 1)
        status = cloud.status()
        self.assertEqual(len(status["sources"]), 1)
        self.assertTrue(status["sources"][0]["covered"])
        self.assertEqual(status["added"],1)
        self.add(packet(status="error",error="TIMEOUT",items=[]))
        cloud.scan()
        self.add(older)
        cloud.scan()
        latest = cloud.status()["sources"][0]
        self.assertEqual(latest["error"],"TIMEOUT")
        self.assertFalse(latest["covered"])

    def test_check_timestamp_and_last_nonempty_import_are_distinct(self):
        self.add(packet())
        self.assertEqual(cloud.scan()["files"],1)
        self.assertEqual(cloud.scan()["files"],0)
        status = cloud.status()
        self.assertEqual(status["check"]["files"],0)
        self.assertEqual(status["last_import"]["added"],1)
        self.assertEqual(status["last_import"]["files"],1)
        self.assertIsNone(status["log_time"])
        self.assertEqual(status["covered"],1)
        self.assertFalse(status["scanning"])
        cloud.configure("")
        self.assertFalse(cloud.status()["last_import"])

    def test_inconsistent_run_log_not_in_quota(self):
        result = dict(kind="dev",config="ai",requests=1,error="",status="ok",delta=1,skipped=0)
        for summary in ([result,result],[dict(result,skipped=20)],[dict(result,status="error",error="NETWORK")]):
            self.add(dict(schema="signalflow/1",id=str(uuid.uuid4()),at=d.now(),
                          requests=len(summary),ms=200,pending=0,results=summary),"logs")
        self.assertEqual(cloud.scan()["isolated"],3)
        self.assertEqual(cloud.status()["quota"]["runs"],0)

    def test_quarantine(self):
        for x in (
            b"{",
            b"\xff",
            b"x" * 2000001,
            b'{"id":"first","id":"next"}',
            packet(at=before(-6)),
            packet(config="unknown"),
            packet(items=[dict(title="x", url="file:///test")]),
            packet(items=[dict(title="x", url="https://dev.to/2", official=True)]),
            packet(items=[dict(title="x", url="http://localhost/")]),
            packet(items=[dict(title="x", url="https://dev.to/p", reactions=-1)]),
        ):
            self.add(x)
        self.add(packet())
        r = cloud.scan()
        self.assertEqual((r["added"], r["isolated"]), (1, 10))
        self.assertEqual(len(cloud.status()["issues"]), 10)
        self.assertEqual(cloud.scan()["isolated"], 0)

    def test_rollback_after_item_write(self):
        self.add(packet())
        with patch.object(
            cloud, "record", side_effect=sqlite3.OperationalError("temporary")
        ):
            self.assertEqual(cloud.scan()["retry"], 1)
        with d.db() as c:
            for name in ("items", "refs", "scores", "drive_files", "drive_paths"):
                self.assertEqual(
                    c.execute("select count(*) from " + name).fetchone()[0], 0
                )
        self.assertEqual(cloud.scan()["added"], 1)

    def test_agents_and_stability(self):
        batch = [
            dict(
                schema_version="1.0",
                title="Integration " + str(i),
                source="Synthetic",
                platform="sample",
                original_url=f"https://example.org/posts/{i}",
                collected_by=bot,
            )
            for i, bot in enumerate(("Grok Bot", "豆包", "WorkBuddy", "Gemini"))
        ]
        f = self.add(batch, "agents", False)
        self.assertEqual(cloud.scan()["waiting"], 1)
        os.utime(f, (time.time() - 60,) * 2)
        self.assertEqual(cloud.scan()["added"], 4)
        with d.db() as c:
            self.assertEqual(
                c.execute("select count(*) from agent_records").fetchone()[0], 4
            )
            self.assertEqual(c.execute("select count(*) from imports").fetchone()[0], 1)

    def test_unavailable_recovery_and_overlap(self):
        with patch.object(cloud, "validate", side_effect=OSError):
            self.assertTrue(cloud.scan()["error"])
        with patch.dict(os.environ, SF_WATCH=str(self.root / "incoming")):
            with self.assertRaises(ValueError):
                cloud.configure(str(self.root))
        for path in [str(d.DATA), str(d.DATA.parent), "relative"]:
            with self.assertRaises(ValueError):
                cloud.configure(path)
        self.add(packet())
        self.assertEqual(cloud.scan()["added"], 1)
        cloud.configure("")
        self.assertFalse(cloud.status()["configured"])
        self.assertFalse(cloud.scan()["configured"])

    def test_fallback(self):
        def jobs():
            tasks = pipeline.claim(0)
            try:
                return [s["name"] for s in tasks]
            finally:
                pipeline.current.difference_update(s["id"] for s in tasks)
                pipeline.lock.release()

        self.add(packet(at=before(5)))
        cloud.scan()
        self.assertIn("DEV Community", jobs())
        self.add(packet(at=before(1)))
        cloud.scan()
        self.assertNotIn("DEV Community", jobs())
        self.assertIn("Hacker News", jobs())
        with d.db() as c:
            sid = d.one(c, "select id from sources where name='DEV Community'")["id"]
        self.assertEqual(len(pipeline.claim(sid)), 1)
        pipeline.current.discard(sid)
        self.add(packet(status="error", error="TIMEOUT", items=[]))
        cloud.scan()
        self.assertIn("DEV Community", jobs())

    def test_delayed_capture(self):
        def github(at, value):
            return packet(
                kind="github",
                config="topic:ai stars:>100",
                at=at,
                items=[
                    dict(
                        title="test/demo",
                        url="https://github.com/test/demo",
                        stars=value,
                    )
                ],
            )

        self.add(github(d.now(), 50))
        cloud.scan()
        with d.db(True) as c:
            c.execute("update items set saved=1,notes='local',state='researching'")
        old = before(48)
        self.add(github(old, 10))
        cloud.scan()
        with d.db() as c:
            r = d.one(c, "select * from items")
            self.assertEqual(
                (r["saved"], r["notes"], r["state"], json.loads(r["info"])["stars"]),
                (1, "local", "researching", 50),
            )
            self.assertEqual(
                dict(c.execute("select day,value from stars")),
                {old[:10]: 10, d.now()[:10]: 50},
            )

    def test_video_and_quota(self):
        self.add(
            packet(
                kind="rss",
                config=YT + "UC" + "a" * 22,
                items=[
                    dict(title="Clip", url="https://www.youtube.com/shorts/01234567890")
                ],
            )
        )
        self.add(
            dict(
                schema="signalflow/1",
                id=str(uuid.uuid4()),
                at=d.now(),
                requests=1,
                ms=256,
                pending=2,
                results=[
                    dict(
                        kind="dev",
                        config="ai",
                        requests=1,
                        error="WRITE",
                        status="error",
                        delta=0,
                        skipped=0,
                    )
                ],
            ),
            "logs",
        )
        self.assertEqual(cloud.scan()["added"], 1)
        self.assertEqual(
            cloud.status()["quota"], dict(runs=1, requests=1, ms=256, pending=2)
        )
        self.assertIn("WRITE", [s["error"] for s in cloud.status()["sources"]])

    def test_drive_backlog(self):
        for i in range(132):
            self.add(packet(items=[]))
        one = cloud.scan()
        self.assertEqual((one["files"], one["waiting"]), (128, 4))
        self.assertEqual(cloud.scan()["files"], 4)
        self.assertEqual(cloud.scan()["files"], 0)

    def test_busy_files_do_not_starve_other_deliveries(self):
        # A Drive client can expose many placeholders before their data is online.
        for i in range(130):
            f = self.root / "incoming" / f"z{i:03}.json"
            f.write_text(d.dump(packet(items=[])), encoding="utf8")
            os.utime(f, (time.time() - 40,) * 2)
        self.add(packet())
        self.add(dict(schema="signalflow/1", id=str(uuid.uuid4()), at=d.now(),
                      requests=0, ms=200, pending=1, results=[]), "logs")
        self.add([dict(schema_version="1.0", title="Local test", source="test",
                       original_url="https://example.org/agent",
                       platform="sample", collected_by="Gemini")], "agents")
        original = cloud.process
        def sometimes_offline(path, *args):
            if path.name.startswith("z"):
                raise PermissionError("not available offline")
            return original(path, *args)
        with patch.object(cloud, "process", side_effect=sometimes_offline):
            first = cloud.scan()
            self.assertEqual(first["files"] + first["retry"], 128)
            self.assertEqual(cloud.status()["quota"]["runs"], 1)
            self.assertEqual(first["added"], 1)
            d.init()
            self.assertEqual(cloud.scan()["added"], 1)
        self.assertEqual(cloud.scan()["files"], 128)
        self.assertEqual(cloud.scan()["files"], 2)
        self.assertEqual(cloud.scan()["files"], 0)
        with d.db() as c:
            self.assertEqual(c.execute("select count(*) from items").fetchone()[0], 2)

    def test_folder_list_retry_does_not_skip_the_other_inboxes(self):
        self.add(packet())
        self.add(b"{", "agents")
        original = cloud.Path.iterdir
        def unavailable(path):
            if path.name == "incoming":
                raise PermissionError("cloud file temporarily offline")
            return original(path)
        with patch.object(cloud.Path, "iterdir", unavailable):
            res = cloud.scan()
            self.assertEqual((res["isolated"], res["retry"]), (1, 1))
        self.assertEqual(cloud.scan()["added"], 1)

    def test_changed_delivery_and_broken_run_id(self):
        f = self.add(packet(run="-" * 36))
        self.assertEqual(cloud.scan()["isolated"], 1)
        f.write_text(d.dump(packet()), encoding="utf-8")
        os.utime(f, (time.time() - 45,) * 2)
        self.assertEqual(cloud.scan()["added"], 1)
        self.assertEqual(cloud.scan()["added"], 0)

    def test_nested_watch_cannot_read_reserved_drive_folders(self):
        nested = self.root / "backups" / "nested"
        nested.mkdir()
        with patch.dict(os.environ, SF_WATCH=str(nested)):
            with self.assertRaises(ValueError):
                cloud.configure(str(self.root))
            from backend.imports import watch
            with self.assertRaises(ValueError):
                watch()
