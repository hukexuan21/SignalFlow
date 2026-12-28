"""Isolated unit tests for the Paper Studio backend module."""

import shutil
import unittest
import uuid
from unittest.mock import patch

from backend import db as d, papers, pipeline


class PaperStudioTest(unittest.TestCase):
    def setUp(self):
        self.folder = d.ROOT / "reports" / "papers-test" / uuid.uuid4().hex
        for ctx in [
            patch.object(d, "DATA", self.folder),
            patch.object(d, "DB", self.folder / "sandbox.sqlite3"),
        ]:
            ctx.start()
            self.addCleanup(ctx.stop)
        self.addCleanup(lambda: shutil.rmtree(self.folder, ignore_errors=True))
        d.init()

    def _seed(self):
        with d.db(True) as c:
            return pipeline.ingest(
                c,
                [
                    dict(
                        url="https://arxiv.org/abs/2612.99999v1",
                        title="Surprisingly, Small Agents Outperform Large Reasoning Models by 42% Without Fine-Tuning",
                        summary=(
                            "Existing agent pipelines struggle with costly context bloat. "
                            "We propose a lightweight memory routing mechanism that filters irrelevant tool traces. "
                            "Across 12 benchmarks, our method achieves 42% higher accuracy and 3x speedup over baselines."
                        ),
                        author="Alice Researcher, Bob Scientist",
                        source="arXiv",
                        kind="arxiv",
                        published="2026-12-27T10:00:00+08:00",
                        tags=["cs.AI", "agent"],
                    ),
                    dict(
                        url="https://www.microsoft.com/en-us/research/blog/unlearning-stress-test",
                        title="Forgotten, or just hidden? Stress testing how AI models unlearn",
                        summary=(
                            "When AI forgets, is the information really gone? "
                            "A controlled Microsoft Research study reveals hidden weights retain 78% of concepts."
                        ),
                        author="Microsoft Research",
                        source="Microsoft Research",
                        kind="rss",
                        official=True,
                        published="2026-12-26T08:00:00+08:00",
                        tags=["research", "safety"],
                    ),
                    dict(
                        url="https://dev.to/someone/my-css-tricks",
                        title="10 CSS grid tricks for landing pages",
                        summary="Quick tips for centering divs in modern browsers.",
                        author="devuser",
                        source="DEV Community",
                        kind="dev",
                        published="2026-12-26T08:00:00+08:00",
                        tags=["css", "frontend"],
                    ),
                ],
            )

    def test_list_filters_and_x_scoring(self):
        self._seed()
        res = papers.list_papers(scope="all", sort="viral", q="", offset=0, limit=20)
        self.assertEqual(res["total"], 2)
        self.assertEqual(res["counts"]["arxiv"], 1)
        self.assertEqual(res["counts"]["labs"], 1)
        top = res["items"][0]
        self.assertEqual(top["arxiv_id"], "2612.99999v1")
        self.assertEqual(top["pdf_url"], "https://arxiv.org/pdf/2612.99999v1")
        self.assertGreaterEqual(top["x_potential"], 75)
        sig_keys = {s["key"] for s in top["signals"]}
        self.assertIn("arxiv", sig_keys)
        self.assertIn("metrics", sig_keys)
        self.assertIn("contrast", sig_keys)

        arx_only = papers.list_papers(scope="arxiv", sort="viral", q="", offset=0, limit=20)
        self.assertEqual(arx_only["total"], 1)

    def test_analyze_and_save_persistence(self):
        ids = self._seed()
        paper_id = ids[0]
        with patch.object(papers, "_translate_safe", side_effect=lambda ts: {t: f"译：{t}" for t in ts}):
            analyzed = papers.analyze_paper(paper_id, refresh=False)

        self.assertEqual(analyzed["paper"]["id"], paper_id)
        self.assertEqual(len(analyzed["card"]["sections"]), 4)
        self.assertEqual(len(analyzed["card"]["stats"]), 3)
        self.assertIn("short", analyzed["drafts"])
        self.assertIn("contrast", analyzed["drafts"])
        self.assertIn("thread", analyzed["drafts"])
        self.assertEqual(len(analyzed["image_prompts"]), 3)
        self.assertEqual(analyzed["saved_at"], "")

        # Persist edited card and verify reload reads saved version
        analyzed["card"]["title"] = "自定义爆款信息图标题"
        analyzed["card"]["theme"] = "editorial"
        saved = papers.save_studio(
            paper_id,
            papers.SaveStudioRequest(
                card=analyzed["card"],
                drafts=analyzed["drafts"],
                image_prompts=analyzed["image_prompts"],
                paper=analyzed["paper"],
            ),
        )
        self.assertTrue(saved["saved"])
        reloaded = papers.analyze_paper(paper_id, refresh=False)
        self.assertEqual(reloaded["card"]["title"], "自定义爆款信息图标题")
        self.assertEqual(reloaded["card"]["theme"], "editorial")
        self.assertTrue(reloaded["saved_at"])

        listed = papers.list_papers(scope="saved", sort="viral", q="", offset=0, limit=20)
        self.assertEqual(listed["total"], 1)
        self.assertTrue(listed["items"][0]["has_studio"])

    def test_fetch_arxiv_parses_and_ingests(self):
        sample_xml = b"""<?xml version="1.0" encoding="UTF-8"?>
        <feed xmlns="http://www.w3.org/2005/Atom">
          <entry>
            <id>http://arxiv.org/abs/2612.88888v1</id>
            <published>2026-12-27T12:00:00Z</published>
            <title>Test Agent Paper on Benchmark Scaling</title>
            <summary>We propose an agent framework that cuts token cost by 55% across 8 tasks.</summary>
            <author><name>Jane Doe</name></author>
            <link href="http://arxiv.org/abs/2612.88888v1" rel="alternate" type="text/html"/>
            <category term="cs.AI"/>
          </entry>
        </feed>"""
        with patch.object(papers, "fetch", return_value=(sample_xml, None, None, 200)):
            res = papers.fetch_papers(papers.FetchPapersRequest(arxiv_input="2612.88888v1"))
        self.assertEqual(res["fetched"], 1)
        self.assertEqual(res["added"], 1)
        self.assertEqual(res["items"][0]["arxiv_id"], "2612.88888v1")


if __name__ == "__main__":
    unittest.main()
