"""Read-only real-data checks, with optional manual relevance labels."""

from pathlib import Path
import sys, time, statistics, json

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backend.db import *
from backend.events import candidates
from backend.ranking import evaluate

with db() as c:
    items = rows(c, "select * from items order by score desc")
    runs = rows(c, "select * from runs order by id desc")
    enabled = one(c, "select count(*) n from sources where enabled=1")["n"]
    for group in (runs[:enabled], runs):
        print(
            "Runs",
            len(group),
            "successful",
            sum(x["status"] == "ok" for x in group),
            "read",
            sum(x["seen"] for x in group),
            "added",
            sum(x["added"] for x in group),
            "repeat/update",
            sum(x["duplicates"] for x in group),
        )
    print(
        "Items / distinct links / >=80",
        len(items),
        len(set(x["url"] for x in items)),
        sum(x["score"] >= 80 for x in items),
    )
    print("Events", len(set(x["event"] for x in items if x["event"])))
    print("Integrity", c.execute("pragma integrity_check").fetchone()[0])
    p = get(c)
    for x in items:
        x["info"] = json.loads(x["info"])
    for fn in (
        lambda: [evaluate(x, p) for x in items],
        lambda: list(candidates(items[:1200])),
    ):
        times = []
        for _ in range(6):
            t = time.perf_counter()
            fn()
            times.append((time.perf_counter() - t) * 1000)
        print("median warm ms", round(statistics.median(times[1:]), 2))
    print("Top 10 by score, ties by row order", [x["id"] for x in items[:10]])
    labels = DATA / "relevance.json"
    if labels.exists():
        raw = json.loads(labels.read_text("utf8"))
        votes = [raw.get(str(x["id"])) for x in items[:10]]
        if len(votes) == 10 and all(type(x) == bool for x in votes):
            print("Precision@10", sum(votes) / 10)
        else:
            print("Precision@10: insufficient labels")
    else:
        print("Precision@10: missing labels")
