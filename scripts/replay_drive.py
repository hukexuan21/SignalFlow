"""Replay the local Apps Script harness output into an isolated copy of this library."""

from pathlib import Path
import sys, time, sqlite3, re

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backend import db as storage
from backend import backup


def state():
    with storage.db() as c:
        assert c.execute("pragma integrity_check").fetchone()[0] == "ok"
        return c.execute("pragma user_version").fetchone()[0], dict(
            (r[0], tuple(r[1:]))
            for r in c.execute(
                "select id,notes,saved,state,read_at,grade,folder,project,practice,review,feedback from items"
            )
        )


def run(source):
    if not re.fullmatch("reports/gs-[0-9]+", source):
        raise ValueError("Expected reports/gs-... from tests/cloud-runtime.mjs")
    root = storage.ROOT / source
    if not root.is_dir():
        raise ValueError("Missing harness output")
    original = storage.DB
    storage.DATA = storage.ROOT / "reports" / ("migration-" + str(time.time_ns()))
    storage.DB = storage.DATA / original.name
    backup.copy(original, storage.DB)
    from backend import cloud

    v, old = state()
    storage.init()
    if v == 4:
        (target,) = (storage.DATA / "backups").glob("before-v5-*.sqlite3")
        b = sqlite3.connect(target.as_uri() + "?mode=ro", uri=True)
        try:
            assert b.execute("pragma user_version").fetchone()[0] == 4
            assert b.execute("select count(*) from items").fetchone()[0] == len(old)
        finally:
            b.close()
    cloud.configure(str(root))
    start = time.perf_counter()
    result = cloud.scan()
    print("scan", result, round(time.perf_counter() - start, 3), "s")
    s = cloud.status()
    print("sources", len(s["sources"]), "quota", s["quota"], "skipped", s["skipped"])
    assert (
        not s["isolated"]
        and not result["waiting"]
        and not result["retry"]
        and result["files"]
    )
    storage.init()
    second = cloud.scan()
    assert second["files"] == 0 and not second["retry"] and not second["waiting"]
    new_v, new = state()
    assert all(new[k] == value for k, value in old.items())
    with storage.db() as c:
        missing = {
            r[0]
            for r in c.execute(
                "select id from items i where not exists(select 1 from refs r where r.item=i.id and r.original_url is not null)"
            )
        }
        assert not missing.difference(old)
        healthy = cloud.covered(c)
        print(
            "local fallback",
            [
                s["name"]
                for s in storage.rows(c, "select * from sources where enabled=1")
                if (s["kind"], s["config"]) not in healthy
            ],
        )
    print(
        "PASS schema",
        v,
        "->",
        new_v,
        "library",
        len(old),
        "->",
        len(new),
        "legacy missing originals",
        len(missing),
        "replay",
        second["files"],
    )


if __name__ == "__main__":
    run(sys.argv[1])
