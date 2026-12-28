"""Isolated synthetic checks. No access to the user's database or network."""

import unittest, json, sqlite3, os, uuid
from unittest.mock import patch
from pathlib import Path
from datetime import datetime, timedelta
from backend import db as store
from backend.db import init, db, one, rows, defaults, now, BJ, ROOT
from backend.net import clean_url, addresses
from backend.imports import transfer, parse, watch
from backend.events import group, cluster
from backend.ranking import evaluate
from backend.pipeline import normalized, ingest, run_source
from backend.reports import dashboard, make
from backend.app import change, Change, overview
from backend.extra import settings, Prefs
from backend.backup import copy
from backend.collectors import collect, feed

BASE = ROOT / "reports" / ("tests-" + uuid.uuid4().hex)
example = (ROOT / "examples/agent.json").read_text("utf8")
payload = json.loads(example)[0]
story = dict(
    title="Testing search engine updates with reproducible data",
    url="https://example.org/post",
    summary="Use the search engine benchmark dataset and install our framework to run every pipeline step with 350 samples.",
    source="Fixture",
    kind="dev",
    published=now(),
    author="Test author",
    tags=["test"],
)


class Checks(unittest.TestCase):
    def setUp(self):
        self.folder = BASE / self._testMethodName
        self.a = patch.object(store, "DATA", self.folder)
        self.b = patch.object(store, "DB", self.folder / "test.sqlite3")
        self.a.start()
        self.b.start()
        self.addCleanup(self.a.stop)
        self.addCleanup(self.b.stop)
        init()

    def test_normalize_and_dedup(self):
        with db(True) as c:
            self.assertEqual(
                clean_url("https://EXAMPLE.org/post/?utm_campaign=xx&a=3#intro"),
                "https://example.org/post?a=3",
            )
            ids = ingest(
                c,
                [
                    story,
                    {**story, "url": story["url"] + "?utm_source=xx"},
                    {**story, "url": "https://example.org/mirror", "source": "Mirror"},
                ],
            )
            self.assertEqual(len(ids), 1)
            self.assertEqual(len(rows(c, "select * from refs")), 2)
            self.assertEqual(
                len(
                    ingest(
                        c,
                        [
                            {
                                **story,
                                "title": "Conflicting view",
                                "url": story["url"] + "-2",
                            }
                        ],
                    )
                ),
                1,
            )

    def test_clusters_split(self):
        with db(True) as c:
            ids = ingest(
                c,
                [
                    story,
                    {
                        **story,
                        "title": story["title"] + " report",
                        "url": "https://example.org/peer",
                        "summary": story["summary"] + " Independent update.",
                    },
                    {
                        **story,
                        "url": "https://example.org/other",
                        "summary": "Unrelated gardening article about fruit trees plants gardens and sunshine.",
                    },
                ],
            )
            cluster(c)
            x, y, z = rows(c, "select event from items order by id")
            self.assertEqual(x, y)
            self.assertTrue(x["event"])
            self.assertIsNone(z["event"])
            group(c, ids[:2], split=True)
            cluster(c)
            self.assertFalse(one(c, "select id from items where event is not null"))
            group(c, ids)
            self.assertEqual(
                3, len(rows(c, "select * from items where event is not null"))
            )

    def test_ranking(self):
        r = normalized(story)
        a = evaluate(r, defaults)
        self.assertEqual(a, evaluate(r, defaults))
        factors = json.loads(a[2])["factors"]
        self.assertEqual([v[1] for v in factors], defaults["weights"])
        self.assertEqual(a[0], round(sum(x[0] or 0 for x in factors)))
        empty = evaluate(normalized({"url": story["url"]}), defaults)
        self.assertIsNone(json.loads(empty[2])["factors"][0][0])
        self.assertLess(empty[1], a[1])
        self.assertLess(evaluate({**r, "title": "BUY NOW !!!"}, defaults)[0], a[0])

    def test_settings_and_feedback(self):
        with db(True) as c:
            i = ingest(c, [story])[0]
        change(Change(ids=[i], feedback={"helpful": True, "used": True}, grade="A"))
        settings(Prefs(**{**defaults, "weights": [0, 0, 0, 0, 100, 0, 0]}))
        with db() as c:
            self.assertGreater(len(rows(c, "select * from scores")), 1)
            self.assertEqual(one(c, "select grade from items")["grade"], "A")
            self.assertTrue(dashboard(c)["learned"])
        with self.assertRaises(ValueError):
            settings(Prefs(**{**defaults, "weights": [0] * 7}))

    def test_persist_search(self):
        with db(True) as c:
            i = ingest(c, [story])[0]
        change(
            Change(ids=[i], saved=True, state="read", notes="发票实训 FiscalAccounting")
        )
        init()
        for q in ("实训", "Fiscal", "engine"):
            found = overview(q, 0)["items"][0]
            self.assertTrue(found["read_at"])
            self.assertTrue(found["saved"])

    def test_import_schema(self):
        self.assertEqual(transfer(example, "json")["added"], 1)
        with db() as c:
            self.assertEqual(one(c, "select count(*) n from items")["n"], 0)
        self.assertEqual(transfer(example, "json", True)["added"], 1)
        self.assertEqual(transfer(example, "json", True)["duplicates"], 1)
        for v in [
            {"schema_version": "2.0"},
            {"engagement": {"count": -1}},
            {"original_url": "javascript:void(0)"},
            {"published_at": "2025-33-01T00:00:00Z"},
        ]:
            with self.assertRaises(ValueError):
                transfer(json.dumps({**payload, **v}), "json")
        with self.assertRaises(ValueError):
            parse("x" * 2000001, "txt")

    def test_batch_formats(self):
        for fmt, text in [
            ("csv", "标题,链接\n测试,https://example.org/c"),
            ("md", "[T](https://example.org/md)"),
            ("links", "https://example.org/b"),
            ("html", '<A HREF="https://example.org/html">Bookmark</A>'),
            (
                "opml",
                '<opml><body><outline text="One" xmlUrl="https://example.org/feed.xml"/></body></opml>',
            ),
        ]:
            self.assertEqual(transfer(text, fmt, True)["added"], 1)
        with db() as c:
            self.assertFalse(
                one(c, "select enabled from sources where name='One'")["enabled"]
            )

    def test_watch(self):
        f = self.folder / "new.json"
        f.write_text(example, "utf8")
        os.utime(f, (1, 1))
        with patch.dict(os.environ, {"SF_WATCH": str(self.folder)}):
            watch()
            watch()
        with db() as c:
            self.assertEqual(len(rows(c, "select * from imports")), 1)

    def test_network_outage_recovery(self):
        with db() as c:
            s = one(c, "select * from sources where id=1")
        with patch(
            "backend.pipeline.collect",
            side_effect=[
                TimeoutError("offline"),
                ([story], None, None),
                ([story], None, None),
            ],
        ):
            for i in range(3):
                run_source(s)
        with db() as c:
            self.assertEqual(
                [x["status"] for x in rows(c, "select * from runs")],
                ["error", "ok", "ok"],
            )
            self.assertTrue(one(c, "select * from sources where id=1")["last_ok"])
            self.assertEqual(one(c, "select count(*) n from items")["n"], 1)

    def test_guards(self):
        for u in [
            "http://127.0.0.1",
            "http://169.254.169.254",
            "http://localhost",
            "http://user@a.com",
            "file:///etc",
            "https://10.0.1.1",
            "https://example.org:3333",
            "data:text/plain,xx",
        ]:
            with self.assertRaises(ValueError):
                clean_url(u)
        with patch(
            "socket.getaddrinfo",
            return_value=[(None, None, None, None, ("192.168.1.1", 443))],
        ):
            with self.assertRaises(ValueError):
                addresses("example.org", False)
        with self.assertRaises(Exception):
            list(
                feed(
                    b'<!DOCTYPE foo [<!ENTITY e "unsafe">]><rss>&e;</rss>',
                    "https://example.org",
                )
            )

    def test_daily_snapshots(self):
        with db(True) as c:
            i = ingest(c, [{**story, "kind": "github", "stars": 20}])[0]
            self.assertEqual(dashboard(c)["growth"][i], [None, None])
            c.execute(
                "insert into stars values(?,?,?)",
                (i, str(datetime.now(BJ).date() - timedelta(days=7)), 11),
            )
            self.assertEqual(dashboard(c)["growth"][i], [9, None])
            self.assertEqual(make(c, now()[:10], "weekly")["total"], 1)
            self.assertEqual(len(make(c, now()[:10], "daily")), 7)

    def test_backup_restore(self):
        with db(True) as c:
            ingest(c, [story])
        dst = copy(store.DB, self.folder / "copy.sqlite3")
        other = copy(dst, self.folder / "restored.sqlite3")
        from contextlib import closing
        with closing(sqlite3.connect(other)) as c:
            self.assertEqual(c.execute("select count(*) from items").fetchone()[0], 1)
        with self.assertRaises(ValueError):
            copy(dst, store.DB)
