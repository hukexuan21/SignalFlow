"""Repeatable black-box and component probes. Writes only new synthetic audit databases."""

import os, sys, time, json, uuid, threading, contextlib, io
from pathlib import Path
from unittest.mock import patch

base = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(base))
out = base / "reports" / "audit" / uuid.uuid4().hex
os.environ.update(
    SF_DATA=str(out),
    SF_TEST="1",
    SF_WATCH="",
    SF_MODEL_NAME="",
    SF_MODEL_URL="",
    SF_MODEL_KEY="",
)
from backend.db import *
from backend.pipeline import ingest, normalized, run_source
from backend.imports import transfer
from backend.events import cluster
from backend.ranking import evaluate, VERSION
from backend.reports import update
from backend.app import overview, change, Change, detail
from backend.model import analyze
from backend import pipeline

init()
metrics = {"version": VERSION}


def record(tag, **values):
    return dict(url="https://example.org/" + str(tag), **values)


def batch(n):
    return dump(
        [
            record(
                i,
                title=f"Sensor calibration report {i}",
                summary=f"Independent test {i} with a different sample and lab.",
                author="Lab",
            )
            for i in range(n)
        ]
    )


def size(c):
    return c.execute("select count(*) from items").fetchone()[0]


def test():
    start = time.perf_counter()
    try:
        a = transfer(batch(1000), "json", True)
        metrics["1000"] = a["added"]
        metrics["import_ms"] = round((time.perf_counter() - start) * 1000)
    except ValueError as e:
        metrics["1000"] = str(e)
        for i in range(2):
            transfer(
                dump(json.loads(batch(1000))[500 * i : 500 * i + 500]), "json", True
            )
    with db(True) as c:
        update(c)
        metrics["unrelated_clustered"] = c.execute(
            "select count(*) from items where event is not null"
        ).fetchone()[0]
        c.execute("update items set saved=1,created='2025-01-01T00:00:00+08:00'")
        metrics["unread_saved"] = c.execute(
            "select count(*) from items where saved and read_at is null"
        ).fetchone()[0]
    metrics["backlog_bytes"] = len(dump(overview("", 0)).encode()) + len(
        dump(overview("", 500)).encode()
    )
    body = "The Orbital telescope experiment compared 450 brightness samples in three locations. The results show a 15% drop in sensor noise under water."
    copies = [
        record(
            "mirror" + str(i),
            title="Orbital survey findings" + ("!" * (i % 3)),
            summary=body,
        )
        for i in range(50)
    ]
    text = dump(copies)
    with db() as c:
        n = size(c)
    metrics["mirror_preview"] = transfer(text, "json")["added"]
    metrics["mirror_reported"] = transfer(text, "json", True)["added"]
    with db() as c:
        metrics["mirror_actual"] = size(c) - n
        metrics["mirror_refs"] = c.execute(
            "select count(*) from refs where url like '%/mirror%'"
        ).fetchone()[0]
    url = "https://example.org/docs/?utm_source=test&section=1#proof"
    with db(True) as c:
        i = ingest(c, [dict(title="Original", kind="dev", url=url)])[0]
        metrics["exact_url"] = url in dump(
            rows(c, "select * from refs where item=?", i)
        )
        x = ingest(
            c,
            [
                record(
                    "agent",
                    title="Agent first",
                    agent={"evidence": ["independent-note"]},
                )
            ],
        )[0]
        ingest(c, [record("agent", title="Updated", kind="rss", source="Blog")])
        metrics["agent_retained"] = "independent-note" in dump(
            c.execute("select info from items where id=?", (x,)).fetchone()[0]
        ) or (
            "agent_records"
            in {a[0] for a in c.execute("select name from sqlite_master")}
            and bool(
                c.execute("select * from agent_records where item=?", (x,)).fetchone()
            )
        )
    missing = [record("short" + str(i)) for i in range(300)]
    metrics["sparse"] = transfer(dump(missing), "json", True)["added"]
    with db() as c:
        metrics["sparse_top"] = c.execute(
            "select max(score) from items where url like '%/short%'"
        ).fetchone()[0]
    for name, t, f in [
        ("invalid", "[{", "json"),
        ("many", batch(1001), "json"),
        ("size", "a" * 2000001, "links"),
        ("private", dump([record("valid"), {"url": "http://127.0.0.1/x"}]), "json"),
        ("scheme", '[{"url":"javascript:alert(1)"}]', "json"),
        ("empty", dump([record("x", title="   ")]), "json"),
        ("csv", "title,url\nabc,https://example.org/valid,extra", "csv"),
    ]:
        with db() as c:
            before = size(c)
        try:
            transfer(t, f, True)
            metrics[name] = "accepted"
        except Exception as ex:
            metrics[name] = "rejected"
        with db() as c:
            if metrics[name] == "rejected":
                assert before == size(c)
    with db(True) as c:
        i = ingest(
            c,
            [
                record(
                    "html",
                    title="<script>bad()</script>Valid",
                    summary="<style>bad()</style><p>Safe text</p>",
                )
            ],
        )[0]
        metrics["clean"] = one(c, "select title,summary from items where id=?", i)
        samples = [
            (
                "Nova-7 release 2.1 for coding agents",
                "Nova-7 version 2.1 adds a coding workflow. Installation examples, dataset and benchmark results are public.",
            ),
            (
                "Nova-7 发布 2.1 编程智能体",
                "Nova-7 版本 2.1 新增编程工作流。安装示例、数据集和基准测试结果已公开。",
            ),
            (
                "Nova-7 release 3.5 for coding agents",
                "Nova-7 version 3.5 adds a coding workflow. Installation examples, dataset and benchmark results are public.",
            ),
        ]
        ids = ingest(
            c,
            [
                record("version" + str(j), title=t, summary=s, kind="dev")
                for j, (t, s) in enumerate(samples)
            ],
        )
        cluster(c)
        es = [one(c, "select event from items where id=?", i)["event"] for i in ids]
        metrics["version_conflict"] = bool(es[0] and es[0] == es[2])
        metrics["multilingual_suggested"] = any(
            set(a[:2]) == set(ids[:2]) for a in get(c, "suggestions", [])
        )

    def score(title, text, likes):
        r = normalized(
            record(
                "rate",
                title=title,
                summary=text,
                author="Writer",
                source="DEV Community",
                kind="dev",
                tags=["ai", "agent"],
                published=now(),
                reactions=likes,
                comments=0,
            )
        )
        return evaluate(r, defaults)[0]

    quality = "Install the CLI and run the example on a dataset of 200 reports. We measured 18% fewer errors in the experiment. See https://example.org/raw for the data. Step 2 compares the baseline with the new workflow."
    ad = (
        "Limited time offer. Get 90% off today. Sign up now and use promo code. AI agent workflow build guide tutorial API demo. "
        + ("100 200 300 400 500 " * 18)
    )
    metrics["scores"] = [
        score("AI workflow guide", quality, 0),
        score("AI workflow guide", quality, 999999),
        score("Exclusive AI agent deal", ad, 999999),
    ]
    with db() as c:
        s = one(c, "select * from sources where id=2")
    replies = [
        (b"[1,2]", None, None, 200),
        (
            b'{"title":"Story","url":"https://example.org/story","time":123}',
            None,
            None,
            200,
        ),
        TimeoutError("offline"),
    ]
    with patch("backend.collectors.fetch", side_effect=replies):
        run_source(s)
    with db() as c:
        metrics["partial"] = one(c, "select status from sources where id=2")["status"]
    with patch(
        "backend.pipeline.collect",
        side_effect=[
            TimeoutError("offline"),
            ([record("recovered", title="Recovered")], None, None),
        ],
    ):
        run_source(s)
        run_source(s)
    with db() as c:
        metrics["outage"] = [
            x[0] for x in c.execute("select status from runs order by id")
        ][-2:]
    gate = threading.Event()
    entered = threading.Event()

    def slow(src):
        if src["id"] == 1:
            entered.set()
            gate.wait(3)
        return [], None, None

    with patch("backend.pipeline.collect", side_effect=slow):
        job = threading.Thread(target=pipeline.sync, args=(1,))
        job.start()
        entered.wait(2)
        try:
            metrics["other_while_slow"] = pipeline.sync(3)
        finally:
            gate.set()
            job.join()
    with (
        patch.dict(
            os.environ,
            {
                "SF_MODEL_URL": "http://127.0.0.1:11434/v1/chat/completions",
                "SF_MODEL_NAME": "fixture",
            },
        ),
        patch("builtins.input", return_value="SEND"),
        patch(
            "http.client.HTTPConnection.request",
            side_effect=ConnectionRefusedError("offline"),
        ),
    ):
        try:
            analyze(1, "Summary")
        except Exception as e:
            metrics["model_failure"] = type(e).__name__
    with db() as c:
        metrics["after_model"] = [
            size(c),
            c.execute("select count(*) from analyses").fetchone()[0],
            c.execute("pragma integrity_check").fetchone()[0],
        ]


with contextlib.redirect_stdout(io.StringIO()):
    test()
(out / "metrics.json").write_text(
    json.dumps(metrics, indent=2, ensure_ascii=False), "utf8"
)
print(out.name, dump(metrics))
