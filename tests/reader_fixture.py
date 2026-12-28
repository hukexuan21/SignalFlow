"""Loopback server for frontend/study-test.mjs, always on a new synthetic DB."""
from pathlib import Path
import os
import sys
from datetime import timedelta

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root))
if os.environ.get("SF_TEST") != "1":
    raise RuntimeError("Isolated test mode required")
sandbox = (root / os.environ["SF_DATA"]).resolve()
if not sandbox.is_relative_to(root / "reports") or sandbox.exists():
    raise RuntimeError("A new test workspace under reports/ is required")
os.environ.update(SF_WATCH="", SF_DRIVE_ROOT="", SF_MODEL_URL="", SF_MODEL_NAME="")
from backend import db as d, pipeline
from isolated_web import serve

assert d.DATA == sandbox and d.DB == sandbox / "signalflow.sqlite3"
d.init()
today = d.datetime.now(d.BJ)
cases = [
    ("Accounting with invoices", "Example: prepare a financial report by company and currency."),
    ("Practical guide to a cash flow statement", "Use this cash flow example to compare the experiment results and reproduce the method on a dataset of 30 entries."),
    ("复习财务报表", "会计练习与公开数据的示例。"),
    ("SQL and pivot tables", "Compare analytics results using a spreadsheet."),
    ("How to build an agent", "Review each step of this example automation workflow."),
    ("Case study in pricing", "Use the example to compare a startup pricing experiment with results from an independent dataset. Repeat the evaluation with a different benchmark."),
    ("Summer internship guide", "Historical workshop recap, not an open application."),
    ("Machine learning research", "Synthetic experiment evaluating the underlying method with 800 samples."),
    ("Saved for later", "Short practice material to review."),
]
with d.db(True) as c:
    ids = pipeline.ingest(c,[
        dict(
            title=title, summary=summary, kind="rss", official=True,
            source="Fixture " + str(i+1), published=d.now(),
            url=f"https://example.org/reader/{i+1}",
            tags=["data", "test"], author="Test author",
        ) for i,(title,summary) in enumerate(cases)
    ])
    c.execute("update items set review=? where id=?", ((today.date()-timedelta(days=1)).isoformat(),ids[1]))
    c.execute("update items set review=? where id=?", (today.date().isoformat(),ids[4]))
    c.execute("update items set review=?,saved=1 where id=?", ((today.date()+timedelta(days=2)).isoformat(),ids[3]))
    c.execute("update items set saved=1 where id=?", (ids[-1],))
    c.execute("update items set state='read',read_at=?,notes='Existing note' where id=?", (d.now(),ids[2]))
    c.execute("update items set state='archived' where id=?", (ids[-2],))
    c.execute("update refs set original_url=url||'?utm_source=isolated' where item=?", (ids[0],))
    c.execute("update refs set original_url=null where item=?", (ids[2],))
    d.put(c,"synced",d.now())
    d.put(c,"scored",d.now()[:10])

serve()
