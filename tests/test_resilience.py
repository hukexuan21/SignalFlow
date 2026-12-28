"""Isolated regressions for scheduler liveness, provenance and private edits."""
import ipaddress
import os
import sqlite3
import threading
import unittest
import uuid
from unittest.mock import Mock, patch

from fastapi import HTTPException
from backend import app, cloud, collectors, db as d, net, pipeline
from backend.cloud_schema import Entry


class Resilience(unittest.TestCase):
    def setUp(self):
        folder = d.ROOT / "reports" / "resilience" / uuid.uuid4().hex
        for context in (
            patch.object(d, "DATA", folder),
            patch.object(d, "DB", folder / "sandbox.sqlite3"),
            patch.dict(os.environ, SF_TEST="1", SF_WATCH="", SF_DRIVE_ROOT=""),
        ):
            context.start()
            self.addCleanup(context.stop)
        d.init()

    def new_item(self):
        with d.db(True) as c:
            return pipeline.ingest(c, [dict(title="Fixture", url="https://example.org/ref")])[0]

    def test_pins_only_restore_visible_compact_rows(self):
        i = self.new_item()
        with d.db(True) as c:
            c.execute("update items set score=51,state='read',read_at=? where id=?", (d.now(),i))
        def overview(pins="", q=""):
            return app.overview(q=q, offset=0, home=True, pins=pins)["items"]
        self.assertEqual(overview(), [])
        self.assertEqual([x['id'] for x in overview(str(i))], [i])
        self.assertEqual(overview(str(i), "never-in-this-item"), [])
        self.assertEqual([x['id'] for x in overview(str(i),"Fixture")], [i])
        app.change(app.Change(ids=[i], state="archived"))
        self.assertEqual(overview(str(i)), [])
        for pins in ["0","3,3", "1,2,3,4", "4,-7", "1 or true", "9007199254740992"]:
            with self.subTest(pins=pins), self.assertRaises(ValueError):
                overview(pins)

    def test_ceiling_freezes_search_during_new_ingest(self):
        with d.db(True) as c:
            pipeline.ingest(c,[
                dict(title="Anchor "+word, url="https://example.org/anchor/"+word)
                for word in ("first","second","third")
            ])
        for query in ("","Anchor"):
            first = app.overview(q=query, offset=0)
            with d.db(True) as c:
                pipeline.ingest(c,[
                    dict(title="Anchor extra "+str(first["ceiling"]),
                         url="https://example.org/new/"+str(first["ceiling"]))
                ])
            page = app.overview(q=query, offset=1, ceiling=first["ceiling"])
            self.assertEqual([r["id"] for r in page["items"]], [r["id"] for r in first["items"][1:]])
            self.assertEqual(len(app.overview(q=query,offset=0)["items"]),len(first["items"])+1)
        with self.assertRaises(ValueError):
            app.overview(q="",offset=2**66)
        for i in [2**66, 0, -1]:
            with self.assertRaises(HTTPException):
                app.detail(i)
            with self.assertRaises(HTTPException):
                app.change(app.Change(ids=[i], state="read"))

    def test_stale_journal_cannot_overwrite_concurrent_changes(self):
        i = self.new_item()
        app.change(app.Change(ids=[i], notes="private", expected={"notes": ""}))
        app.change(app.Change(ids=[i], saved=True))
        app.change(app.Change(ids=[i], review="2027-01-01", expected={"review": ""}))
        with self.assertRaises(HTTPException) as denied:
            app.change(app.Change(ids=[i], notes="old", project="stale", expected={"notes":"", "project":""}))
        self.assertEqual(denied.exception.status_code, 409)
        entry = app.detail(i)
        self.assertEqual(len(entry["activity"]), 3)
        self.assertEqual((entry["item"]["notes"], entry["item"]["project"]), ("private",""))
        self.assertEqual((entry["item"]["review"], entry["item"]["saved"]), ("2027-01-01",1))
        with self.assertRaises(ValueError):
            app.change(app.Change(ids=[i], notes="old", expected={"grade":"D"}))
        with self.assertRaises(ValueError):
            app.change(app.Change(ids=[i, i], notes="old", expected={"notes":"private"}))

    def test_feedback_compare_is_semantic(self):
        i = self.new_item()
        app.change(app.Change(ids=[i], feedback={"helpful":True, "used":False}, expected={"feedback":{}}))
        app.change(app.Change(ids=[i], feedback={"used":True}, expected={"feedback":{"used":False, "helpful":True}}))
        self.assertEqual(app.detail(i)["item"]["feedback"], {"used":True})

    def test_publisher_cross_link_and_nested_atom_text(self):
        url = collectors.FEEDS["GitHub Blog"]
        body = b"""<feed xmlns="http://www.w3.org/2005/Atom"><entry>
        <title type="xhtml"><div>Intro to <b>testing</b></div></title>
        <link href="https://example.org/self" rel="self" />
        <link href="https://blog.github.com/post" rel="alternate" />
        <content><p>Read the <strong>documentation</strong></p></content>
        </entry><entry><title>External</title><link href="https://example.org/external" /></entry></feed>"""
        s = dict(name="GitHub Blog", kind="rss", config=url, etag=None, modified=None)
        with patch.object(collectors, "fetch", return_value=(body, None, None, 200)):
            data, *_ = collectors.collect(s)
        self.assertEqual([r["official"] for r in data], [True, False])
        self.assertEqual(data[0]["title"], "Intro to testing")
        self.assertEqual(data[0]["summary"], "Read the documentation")
        for r in data:
            cloud_item = Entry(title=r["title"],url=r["url"]).raw("rss", url, s["name"])
            self.assertEqual(r["official"], cloud_item["official"])
        self.assertFalse(collectors.publisher_link(url, "http://github.blog/example"))
        self.assertFalse(collectors.publisher_link("https://example.org/feed", "https://example.org/"))

    def test_retry_rotates_validated_addresses_and_respects_throttling(self):
        tried = []
        class Connection:
            def request(self, *args, **kwargs):
                self._create_connection()
            def getresponse(self):
                return Mock(status=503, getheader=lambda name: "100" if name == "Retry-After" else None)
            def close(self):
                pass
        def connect(target, **kwargs):
            tried.append(target)
            if len(tried) == 1:
                raise TimeoutError()
        with (
            patch.object(net, "addresses", return_value=[ipaddress.ip_address("192.0.2.1"), ipaddress.ip_address("192.0.2.2")]),
            patch.object(net.http.client, "HTTPSConnection", return_value=Connection()),
            patch.object(net.ssl,"create_default_context"),
            patch.object(net.socket,"create_connection", side_effect=connect),
            patch.object(net.time, "sleep"),
        ):
            with self.assertRaises(net.Limited):
                net.fetch("https://example.org/")
        self.assertEqual(tried, [("192.0.2.1", 443), ("192.0.2.2", 443)])

    def test_scheduler_recovers_from_locked_db_and_stalled_mount(self):
        # Simulated waits keep the test deterministic. No real collectors run.
        stop = Mock()
        stop.is_set.side_effect = [False] * 32 + [True]
        ready = Mock()
        ready.wait.return_value = False
        with (
            patch.object(app, "stop", stop),
            patch.object(app.threading, "Thread"),
            patch.object(app.threading, "Event", return_value=ready),
            patch.object(app, "watch") as watcher,
            patch.object(app, "sync") as collector,
            patch.object(app, "get", side_effect=[sqlite3.OperationalError("locked"),""]),
        ):
            app.schedule()
        self.assertEqual(ready.wait.call_count,30)
        self.assertEqual(watcher.call_count, 2)
        collector.assert_called_once()

    def test_startup_grace_and_scan_recovery(self):
        stop = Mock()
        stop.wait.side_effect = [False,False,False,True]
        ready = threading.Event()
        with (
            patch.object(app, "stop", stop),
            patch.object(cloud, "scan", side_effect=[dict(waiting=1),OSError(),{}]) as scan,
        ):
            app.drive_loop(ready)
        self.assertTrue(ready.is_set())
        self.assertEqual(scan.call_count,3)
        self.assertEqual([c.args[0] for c in stop.wait.call_args_list], [3,23,58,58])
        with cloud.mutex:
            self.assertEqual(cloud.scan(), {"busy": True})
            with self.assertRaises(ValueError):
                cloud.configure("")
