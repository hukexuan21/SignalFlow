"""High-risk regressions using synthetic fixtures and an isolated database."""

import unittest, json, os, uuid, threading
from unittest.mock import patch
from backend import db as storage
from backend.db import ROOT, db, one, init, dump, defaults
from backend.imports import transfer
from backend.pipeline import ingest, normalized, run_source, sync
from backend.app import overview, detail
from backend.ranking import evaluate
from backend.events import cluster
from backend.model import analyze


def item(i, **kwargs):
    return dict(
        title="Test report " + str(i),
        url="https://example.org/report/" + str(i),
        **kwargs,
    )


class Review(unittest.TestCase):
    def setUp(self):
        path = ROOT / "reports" / "review" / uuid.uuid4().hex
        for field, value in [("DATA", path), ("DB", path / "test.sqlite3")]:
            p = patch.object(storage, field, value)
            p.start()
            self.addCleanup(p.stop)
        init()

    def test_limit_and_backlog(self):
        text = dump([item(i) for i in range(1000)])
        self.assertEqual(transfer(text, "json", True)["added"], 1000)
        self.assertEqual(transfer(text, "json", True)["added"], 0)
        with db(True) as c:
            c.execute("update items set saved=1")
        d = overview("", 0, True)
        self.assertEqual(d["counts"]["backlog"], 1000)
        self.assertLessEqual(len(d["items"]), 122)
        with self.assertRaises(ValueError):
            transfer(dump([item(i) for i in range(1001)]), "json", True)

    def test_mirror_math(self):
        items = [
            dict(
                item(
                    i,
                    summary="Solar energy report contains reproducible measurement data for the experimental output in a remote region.",
                    source="Publisher " + str(i),
                ),
                title="Solar Energy Report" + "!" * (i % 5),
            )
            for i in range(50)
        ]
        for commit in (False, True):
            self.assertEqual(transfer(dump(items), "json", commit)["added"], 1)
        d = detail(1)
        self.assertEqual(len(d["refs"]), 50)
        self.assertEqual(len(d["agent_records"]), 50)
        self.assertEqual(transfer(dump(items), "json", True)["added"], 0)
        self.assertEqual(len(detail(1)["agent_records"]), 50)

    def test_raw_url_and_evidence(self):
        original = "https://example.org/report/2/?utm_campaign=x#method"
        transfer(
            dump([dict(item(2), url=original, evidence=["Section 4"])]), "json", True
        )
        with db(True) as c:
            ingest(c, [item(2, kind="dev", source="Sample")])
        d = detail(1)
        self.assertIn(original, [x["original_url"] for x in d["refs"]])
        self.assertIn("Section 4", d["agent_records"][0]["payload"])
        self.assertEqual(d["item"]["kind"], "dev")

    def test_invalid_batch_is_atomic(self):
        for text in [
            '[{"url":"https://example.org/","url":"https://example.org/2"}]',
            dump([item(1), dict(item(2), title=" ")]),
            dump([item(1), dict(item(2), url="file:///data")]),
            dump([item(1), dict(item(2), link="https://example.org/3")]),
        ]:
            with self.assertRaises(ValueError):
                transfer(text, "json", True)
        self.assertEqual(overview("", 0)["total"], 0)

    def test_no_auto_merge_conflict(self):
        with db(True) as c:
            for i, title in enumerate(
                [
                    "Orbit-7 release 2.1 programming toolkit",
                    "Orbit-7 release 3.0 programming toolkit",
                    "Orbit-7 2.1 编程工具发布",
                ]
            ):
                ingest(
                    c,
                    [
                        dict(
                            item(i),
                            title=title,
                            summary="Detailed roadmap for interplanetary missions including fuel requirements and flight path "
                            + str(i),
                        )
                    ],
                )
            cluster(c)
            self.assertEqual(
                c.execute("select count(event) from items").fetchone()[0], 0
            )
            self.assertTrue(
                any(set(s[:2]) == {1, 3} for s in storage.get(c, "suggestions", []))
            )

    def test_same_story_new_title_marked(self):
        with db(True) as c:
            ids = ingest(
                c,
                [
                    item(
                        i,
                        summary="Observed temperatures in a regional climate study of fourteen cities with a complete methods appendix.",
                    )
                    for i in range(50)
                ],
            )
            self.assertEqual(len(ids), 50)
            self.assertEqual(
                c.execute(
                    "select count(*) from items where json_extract(info,'$.repeat')=1"
                ).fetchone()[0],
                49,
            )

    def test_scores_explain_promo_and_cap_engagement(self):
        def score(body, n):
            r = normalized(
                item(1, kind="dev", summary=body, reactions=n, author="Fixture")
            )
            return evaluate(r, defaults)

        evidence = "Use this guide to install and run a workflow. Compare experiment results and dataset errors before and after deployment."
        ad = "限时优惠 立即购买，优惠码 100。" + "100 200 300 " * 40
        low = score(evidence, 0)
        high = score(evidence, 99999999)
        promo = score(ad, 99999999)
        self.assertLessEqual(high[0] - low[0], 5)
        self.assertTrue(json.loads(promo[2])["promo"])
        self.assertLess(promo[0], low[0])

    def test_partial_no_false_success(self):
        with db() as c:
            s = one(c, "select * from sources where kind='hn' and enabled=1")
        with patch(
            "backend.collectors.fetch",
            side_effect=[
                (b"[1,2]", None, None, 200),
                (b'{"title":"Test","time":1}', None, None, 200),
                TimeoutError(),
            ],
        ):
            run_source(s)
        with db() as c:
            r = one(c, "select * from sources where id=?", s["id"])
            self.assertEqual(r["status"], "partial")
            self.assertIsNone(r["last_ok"])
            self.assertEqual(r["added"], 1)

    def test_separate_source_lock(self):
        entered = threading.Event()
        gate = threading.Event()

        def fetch(s):
            if s["id"] == 1:
                entered.set()
                gate.wait(5)
            return [], None, None

        with patch("backend.pipeline.collect", side_effect=fetch):
            t = threading.Thread(target=sync, args=(1,))
            t.start()
            try:
                self.assertTrue(entered.wait(2))
                self.assertFalse(sync(1))
                self.assertTrue(sync(2))
            finally:
                gate.set()
                t.join()

    def test_model_failure_no_claim(self):
        with db(True) as c:
            ingest(c, [item(1)])
        with (
            patch.dict(
                os.environ,
                {
                    "SF_MODEL_NAME": "test",
                    "SF_MODEL_URL": "http://127.0.0.1:11434/v1/chat/completions",
                    "SF_MODEL_KEY": "",
                },
            ),
            patch("builtins.input", return_value="SEND"),
            patch(
                "http.client.HTTPConnection.request",
                side_effect=ConnectionRefusedError(),
            ),
        ):
            with self.assertRaisesRegex(ValueError, "Model unavailable"):
                analyze(1, "Summary")
        self.assertEqual(detail(1)["analyses"], [])
        self.assertIn("score", detail(1)["item"])
