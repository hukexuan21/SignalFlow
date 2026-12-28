"""Startup, data boundaries and date filters, always using isolated fixtures."""

import os
import socket
import sqlite3
import unittest
import uuid
from unittest.mock import patch

from backend import app, db as d, pipeline
from scripts import launch


class WebStartup(unittest.TestCase):
    def setUp(self):
        self.folder = d.ROOT / "reports" / ("boot-test-" + uuid.uuid4().hex)
        for context in (
            patch.object(d, "DATA", self.folder),
            patch.object(d, "DB", self.folder / "signalflow.sqlite3"),
            patch.dict(os.environ, SF_TEST="1", SF_WATCH="", SF_DRIVE_ROOT=""),
        ):
            context.start()
            self.addCleanup(context.stop)
        d.init()

    def test_ready_without_drive_and_no_private_output(self):
        with patch(
            "backend.cloud.validate",
            side_effect=AssertionError("Unexpected mount access"),
        ):
            self.assertEqual(
                app.health(), dict(service="SignalFlow", version="0.3.0", ready=True)
            )
            with d.db(True) as c:
                d.put(c, "drive_root", "private-missing-folder")
                d.put(
                    c,
                    "drive_check",
                    dict(at=d.now(), error="private-missing-path", retry=2),
                )
            client = app.overview(q="", offset=0, home=True)
            self.assertTrue(client["drive"]["error"])
            self.assertNotIn("private", str(client["drive"]))
            self.assertEqual(client["drive"]["retry"], 2)
        with patch.object(app, "db", side_effect=sqlite3.OperationalError("fail")):
            self.assertEqual(app.health().status_code, 503)

    def test_today_includes_low_scores_excludes_other_dates_and_archive(self):
        with d.db(True) as c:
            ids = pipeline.ingest(
                c,
                [
                    dict(
                        title="sample " + str(i), url=f"https://example.org/arrival/{i}"
                    )
                    for i in range(4)
                ],
            )
            c.execute("update items set score=23")
            c.execute(
                "update items set created='2023-04-01T01:00:00+08:00' where id=?",
                (ids[0],),
            )
            c.execute("update items set state='archived' where id=?", (ids[1],))
        home = app.overview(q="", offset=0, home=True)
        self.assertEqual(home["counts"]["today"], 2)
        expected = ids[2:][::-1]
        for q in ("", "sample"):
            page = app.overview(q=q, offset=0, home=True, today_only=True)
            self.assertFalse(page["compact"])
            self.assertTrue(page["today_only"])
            self.assertEqual([r["id"] for r in page["items"]], expected)
        self.assertEqual(
            app.overview(q="", offset=0, today_only=True, ceiling=ids[2])["items"][0][
                "id"
            ],
            ids[2],
        )

    def test_ready_reuses_existing_server(self):
        with (
            patch.object(launch, "ready", return_value=True),
            patch.object(launch.subprocess, "Popen") as start,
            patch.object(launch, "show") as show,
        ):
            self.assertEqual(launch.background(), 0)
            start.assert_not_called()
            show.assert_called_once_with(8765)

    def test_no_startup_writes_on_occupied_port(self):
        with socket.socket() as occupied:
            occupied.bind(("127.0.0.1", 0))
            occupied.listen()
            with patch("uvicorn.Server.run") as run:
                self.assertEqual(launch.serve(occupied.getsockname()[1]), 2)
                run.assert_not_called()

    def test_asset_validation(self):
        directory = self.folder
        with self.assertRaises(OSError):
            launch.check_assets(directory)
        (directory / "assets").mkdir()
        (directory / "index.html").write_text(
            '<link rel="stylesheet" href="/assets/app.css"><script src="/assets/app.js"></script>'
        )
        (directory / "assets/app.css").write_text("body{}")
        with self.assertRaises(ValueError):
            launch.check_assets(directory)
        (directory / "assets/app.js").write_text("void 0")
        launch.check_assets(directory)
        (directory / "index.html").write_text(
            '<link rel="stylesheet" href="/assets/app.css"><script src="https://example.org/app.js"></script>'
        )
        with self.assertRaises(ValueError):
            launch.check_assets(directory)
