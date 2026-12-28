"""Local topic and calendar tests using isolated synthetic data only."""
import unittest
import uuid
from unittest.mock import patch
from backend import db as d, study, pipeline
from backend.app import change, Change, overview


class StudyTest(unittest.TestCase):
    def setUp(self):
        folder = d.ROOT / "reports" / "study" / uuid.uuid4().hex
        for ctx in [
            patch.object(d, "DATA", folder),
            patch.object(d, "DB", folder / "sandbox.sqlite3"),
        ]:
            ctx.start()
            self.addCleanup(ctx.stop)
        d.init()

    def add(self, *items):
        with d.db(True) as c:
            return pipeline.ingest(c, [
                dict(url=f"https://example.org/story/{i}", source="Test", **row)
                for i, row in enumerate(items)
            ])

    def test_phrase_boundaries_and_chinese(self):
        self.assertFalse(study.matches("excellent webmaster", "postgresql", "budget audit"))
        self.assertEqual(study.matches("Quick Power BI guide", "", "")["data"][2], "Power BI")
        combined = study.matches("财务报表自动化", "Excel", "实习报名")
        self.assertEqual(set(combined), {"finance", "automation", "data", "campus"})
        self.assertEqual(combined["finance"][1:3], ("title", "财务"))
        self.assertEqual(combined["campus"][1], "summary")
        self.assertEqual(combined["data"][1], "tags")

    def test_topic_filters_and_evidence(self):
        ids = self.add(
            dict(title="Analyst handbook", summary="Studying financial statements"),
            dict(title="Financial controls", tags=["power query"]),
            dict(title="Financial tools - buy now"),
            dict(title="Untitled"),
            dict(title="Bookkeeping 101"),
            dict(title="Invoice cases for freelancers"),
        )
        change(Change(ids=[ids[1]], state="read", saved=True))
        change(Change(ids=[ids[3]], notes="Do not match my private accounting note"))
        change(Change(ids=[ids[4]], state="archived"))
        with d.db(True) as c:
            d.put(c, "prefs", dict(d.defaults, exclude="freelancers"))
        with d.db() as c:
            result = study.track_list(c,"finance","all",0)
            self.assertEqual(result["total"], 2)
            self.assertEqual([r["id"] for r in result["items"]], [ids[1], ids[0]])
            self.assertEqual(result["counts"]["data"], 1)
            self.assertEqual(result["items"][1]["match"]["term"], "financial")
            for row in result["items"]:
                self.assertNotIn("notes", row)
                self.assertNotIn("feedback", row)
                self.assertNotIn("practice", row)
            self.assertEqual(study.track_list(c, "finance", "saved", 0)["total"], 1)
            self.assertEqual(study.track_list(c, "finance", "unread", 0)["total"], 1)
            with self.assertRaises(ValueError):
                study.track_list(c, "unknown", "all", 0)

    def test_topic_paging_is_stable(self):
        self.add(*(dict(title=f"Automate an Excel report {n}") for n in range(41)))
        with d.db() as c:
            pages = [study.track_list(c, "data", "all", i) for i in (0,20,40,60)]
        self.assertEqual([len(p["items"]) for p in pages], [20,20,1,0])
        self.assertEqual(len({r["id"] for p in pages for r in p["items"]}), 41)

    def test_calendar_year_boundary_and_review_status(self):
        ids = self.add(*(dict(title=f"Report {n}") for n in range(9)))
        for i, day in enumerate(["2026-11-30","2026-12-31","2027-01-01","2027-01-10"]):
            change(Change(ids=[ids[i]], review=day, expected={"review":""}))
        change(Change(ids=[ids[4]], state="read"))
        change(Change(ids=[ids[5]], saved=True))
        change(Change(ids=[ids[6]], state="archived", review="2026-12-31"))
        change(Change(ids=[ids[7]], state="planned"))
        with d.db() as c:
            def view(group, day=""):
                return study.review_list(c, "2026-12-31", group, 0, day)
            due = view("due")
            self.assertEqual(due["counts"], dict(due=2,overdue=1,upcoming=2,unscheduled=3))
            self.assertEqual([r["id"] for r in due["items"]], ids[:2])
            self.assertEqual(due["week"][1], {"day":"2027-01-01", "count":1})
            self.assertEqual(view("upcoming","2027-01-01")["items"][0]["id"], ids[2])
            self.assertEqual(view("unscheduled")["total"], 3)
            self.assertEqual(view("upcoming")["total"], 2)
            self.assertEqual(c.total_changes, 0)
            with self.assertRaises(ValueError):
                view("due", "2027-02-30")
        with patch("backend.app.now", return_value="2026-12-31T12:00:00+08:00"):
            self.assertEqual(overview("",0,True)["counts"]["due"], 2)
