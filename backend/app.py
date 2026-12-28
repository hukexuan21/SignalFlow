from fastapi import FastAPI, HTTPException, Request, Query
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from contextlib import asynccontextmanager
from pydantic import BaseModel, Field
from typing import Literal
from .pipeline import *
from .collectors import endpoint
import re, os, sqlite3
from .extra import router, update
from .imports import watch
from . import cloud
from .study import router as study_router
from .translate import router as translate_router
from .papers import router as papers_router

stop = threading.Event()


@asynccontextmanager
async def lifespan(app):
    init()
    with db(True) as c:
        previous = get(c, "synced", "")
        if previous and datetime.now(BJ) - datetime.fromisoformat(previous) > timedelta(
            minutes=interval
        ):
            put(
                c,
                "missed",
                dict(
                    due=(
                        datetime.fromisoformat(previous) + timedelta(minutes=interval)
                    ).isoformat(),
                    restart=now(),
                ),
            )
        update(c)
    stop.clear()
    if not os.getenv("SF_TEST"):
        threading.Thread(target=schedule, daemon=True).start()
    yield
    stop.set()


app = FastAPI(
    title="SignalFlow",
    version="0.3.0",
    lifespan=lifespan,
    docs_url=None,
    redoc_url=None,
)


@app.middleware("http")
async def guard(request: Request, call_next):
    host = request.headers.get("host", "")
    origin = request.headers.get("origin")
    if (
        not re.fullmatch(r"(127\.0\.0\.1|localhost)(:\d+)?", host)
        or (origin and origin != "http://" + host)
        or request.headers.get("sec-fetch-site") == "cross-site"
    ):
        return JSONResponse({"detail": "Local only"}, 403)
    if request.method != "GET" and (
        request.headers.get("x-signalflow") != "1"
        or request.headers.get("content-type", "").split(";")[0] != "application/json"
    ):
        return JSONResponse({"detail": "Expected local JSON client"}, 403)
    if request.method != "GET" and (
        not request.headers.get("content-length", "").isdigit()
        or int(request.headers["content-length"]) > 2500000
    ):
        return JSONResponse({"detail": "Max 2.5 MB"}, 413)
    response = await call_next(request)
    response.headers.update(
        {
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
            "Referrer-Policy": "no-referrer",
            "Cache-Control": "no-store",
        }
    )
    return response


@app.exception_handler(ValueError)
async def invalid(req, exc):
    return JSONResponse({"detail": str(exc)[:200]}, 422)


def decode(r):
    for f in ("info", "feedback", "reasons"):
        if f in r:
            r[f] = json.loads(r[f])
    return r


@app.get("/api/health")
def health():
    """A small readiness check with no user data and no Drive dependency."""
    try:
        from . import db as storage

        if not storage.DB.is_file():
            raise sqlite3.OperationalError("Library unavailable")
        with db() as c:
            c.execute("select id from items limit 1").fetchone()
    except sqlite3.Error:
        return JSONResponse(
            {"service": "SignalFlow", "version": app.version, "ready": False}, 503
        )
    return {"service": "SignalFlow", "version": app.version, "ready": True}


def drive_overview(c):
    # Use only local receipts. A sleeping or unmounted drive cannot stall the feed.
    root = cloud.selected(c)
    if not root:
        return {"configured": False}
    check = get(c, "drive_check", {})
    stamp = one(
        c,
        "select max(collected) stamp from drive_status where root=?",
        cloud.root_key(root),
    )["stamp"]
    return {
        "configured": True,
        "checked": check.get("at"),
        "error": bool(check.get("error")),
        "waiting": check.get("waiting", 0),
        "retry": check.get("retry", 0),
        "batch": stamp,
    }


@app.get("/api/overview")
def overview(
    q: str = Query("", max_length=120),
    offset: int = Query(0, ge=0),
    home: bool = False,
    ceiling: int | None = None,
    pins: str = "",
    today_only: bool = False,
):
    pinned = []
    if pins:
        if not re.fullmatch(r"[1-9][0-9]{0,15}(?:,[1-9][0-9]{0,15}){0,2}", pins):
            raise ValueError("阅读清单无效 / Invalid reading list")
        pinned = list(map(int, pins.split(",")))
        if len(set(pinned)) != len(pinned) or max(pinned) > 2**53 - 1:
            raise ValueError("阅读清单无效 / Invalid reading list")
    with db() as c:
        c.execute("begin")
        timestamp = now()
        day = timestamp[:10]
        if offset > 2**63 - 1 or (ceiling is not None and not 0 <= ceiling < 2**63):
            raise ValueError("页码无效 / Invalid page")
        if ceiling is None:
            ceiling = c.execute("select coalesce(max(id), 0) from items").fetchone()[0]
        sql = "select * from items"
        params = []
        if q.strip():
            tokens = re.findall(r"\w+", q)
            if tokens:
                sql += (
                    " where id in (select rowid from search where search match ?) or "
                )
                params.append(" AND ".join('"' + w + '"*' for w in tokens))
            else:
                sql += " where "
            sql += "instr(lower(title||summary||tags||notes||author||project||source||url),lower(?))>0"
            params.append(q.strip())
        if home and not q and not today_only:
            # A bounded front page. The full search/saved views remain available.
            sql = """WITH windowed AS (
            SELECT id, ROW_NUMBER() OVER(PARTITION BY source ORDER BY score DESC, created DESC,id DESC) rank
            FROM items WHERE state!='archived' AND score>=60 AND NOT coalesce(json_extract(reasons,'$.promo'),0)
            ), selection AS (
            SELECT id FROM (SELECT id FROM windowed WHERE rank<=12 ORDER BY rank,id DESC LIMIT 88)
            UNION SELECT id FROM (SELECT id FROM items WHERE state!='archived' AND saved=1 AND read_at IS NULL ORDER BY created ASC,id LIMIT 6)
            UNION SELECT id FROM (SELECT id FROM items WHERE state='inbox' ORDER BY score DESC,id DESC LIMIT 4)
            UNION SELECT id FROM (SELECT id FROM items WHERE state!='archived' AND created>=? AND score>=70 AND kind!='github' ORDER BY score DESC LIMIT 20)
            UNION SELECT id FROM (SELECT id FROM items WHERE kind='dev' AND state!='archived' AND score>=65 AND json_extract(info,'$.reactions')<=10 ORDER BY score DESC LIMIT 4)
            UNION SELECT id FROM items WHERE id IN (?,?,?) AND state!='archived'
            ) SELECT * FROM items WHERE id IN (select id from selection) ORDER BY created desc,id desc"""
            items = rows(c, sql, day, *(pinned + [None] * (3 - len(pinned))))
        else:
            # Incoming records must not shift offset pages during a long read.
            sql = "select * from (" + sql + ") where id<=?"
            params.append(ceiling)
            if today_only:
                sql += " and state!='archived' and substr(created,1,10)=?"
                params.append(day)
            items = rows(
                c,
                sql + " order by created desc,id desc limit 501 offset ?",
                *params,
                offset,
            )
        return dict(
            ceiling=ceiling,
            compact=home and not q and not today_only,
            today_only=today_only,
            drive=drive_overview(c),
            counts=one(
                c,
                """select count(*) as total, coalesce(sum(saved),0) saved,
                    coalesce(sum(state='inbox'),0) inbox,
                    coalesce(sum(saved and read_at is null and state!='archived'),0) backlog,
                    count(case when state!='archived' and substr(created,1,10)=? then 1 end) today,
                    count(case when state!='archived' and review!='' and review<=? then 1 end) due
                    from items""",
                day,
                day,
            ),
            interval=interval,
            missed=get(c, "missed", {}),
            items=[decode(r) for r in items[:500]],
            more=len(items) > 500,
            sources=rows(c, "select * from sources order by id"),
            busy=lock.locked() or bool(current),
            current=list(current),
            prefs=get(c),
            categories=cats + get(c)["custom"],
            total=one(c, "select count(*) n from items")["n"],
            ts=timestamp,
            synced=get(c, "synced", ""),
            started=get(c, "started", ""),
        )


@app.get("/api/items/{i}")
def detail(i: int):
    if not 0 < i < 2**63:
        raise HTTPException(404)
    with db() as c:
        c.execute("begin")
        r = one(c, "select * from items where id=?", i)
        if not r:
            raise HTTPException(404)
        return dict(
            item=decode(r),
            agent_records=rows(
                c,
                "select captured,payload from agent_records where item=? order by captured desc",
                i,
            ),
            repo=json.loads(
                one(c, "select details from repo_evidence where item=?", i).get(
                    "details", "{}"
                )
            ),
            refs=rows(
                c, "select * from refs where item=? order by discovered,source,url", i
            ),
            scores=rows(
                c, "select * from scores where item=? order by rowid desc limit 50", i
            ),
            activity=rows(
                c, "select * from activity where item=? order by rowid desc limit 30", i
            ),
            analyses=rows(
                c, "select * from analyses where item=? order by rowid desc", i
            ),
            stars=rows(c, "select * from stars where item=? order by day", i),
        )


class Change(BaseModel):
    ids: list[int] = Field(min_length=1, max_length=1000)
    state: (
        Literal[
            "inbox", "unread", "read", "researching", "planned", "applied", "archived"
        ]
        | None
    ) = None
    saved: bool | None = None
    grade: Literal["S", "A", "B", "C", "D", ""] | None = None
    folder: str | None = Field(None, max_length=120)
    project: str | None = Field(None, max_length=250)
    notes: str | None = Field(None, max_length=30000)
    practice: str | None = Field(None, max_length=10000)
    review: str | None = Field(None, pattern=r"^(\d{4}-\d\d-\d\d)?$")
    feedback: dict | None = None
    tags: str | None = Field(None, max_length=600)
    category: str | None = Field(None, max_length=120)
    # New clients protect edited fields while allowing independent changes
    # (such as a bookmark in another tab) to proceed without a conflict.
    expected: dict | None = None


@app.post("/api/change")
def change(body: Change):
    data = body.model_dump(exclude_none=True)
    ids = data.pop("ids")
    if any(not 0 < i < 2**63 for i in ids):
        raise HTTPException(404)
    expected = data.pop("expected", None)
    if not data:
        raise ValueError("缺失变更字段")
    if expected is not None and (len(ids) != 1 or set(expected) != set(data)):
        raise ValueError(
            "校验字段不匹配 / Expected fields must match the edited fields"
        )
    if data.get("review"):
        datetime.strptime(data["review"], "%Y-%m-%d")
    if "feedback" in data:
        if any(
            type(v) != bool
            for k, v in data["feedback"].items()
            if k in ("helpful", "used", "learned", "opportunity", "follow")
        ):
            raise ValueError("Invalid feedback")
        data["feedback"] = dump(data["feedback"])
    if data.get("state") == "read":
        data["read_at"] = now()
    if data.get("state") in ("inbox", "unread"):
        data["read_at"] = None
    with db(True) as c:
        if expected is not None:
            current_item = one(c, "select * from items where id=?", ids[0])
            if not current_item:
                raise HTTPException(404)
            current_item["feedback"] = json.loads(current_item["feedback"])
            if any(current_item[k] != v for k, v in expected.items()):
                raise HTTPException(
                    409,
                    "其他窗口已更新这条记录，未覆盖。请核对草稿 / Another edit was saved. Your draft has not overwritten it.",
                )
        for i in set(ids):
            if not c.execute(
                "update items set " + ",".join(f"{k}=?" for k in data) + " where id=?",
                [*data.values(), i],
            ).rowcount:
                raise HTTPException(404)
            c.execute(
                "insert into activity values(?,?,?)",
                (
                    i,
                    now(),
                    dump(
                        {
                            k: v if k in ["state", "saved", "grade"] else True
                            for k, v in data.items()
                        }
                    ),
                ),
            )
        if set(data) & {"feedback", "category", "tags"}:
            rerank(c, get(c))
        if set(data) & {"feedback", "category", "tags", "state", "saved"}:
            from .reports import snapshot

            snapshot(c)
    return {"count": len(ids)}


class Source(BaseModel):
    id: int = 0
    kind: Literal["rss", "dev", "github", "hn", "arxiv"] = "rss"
    name: str = Field("", max_length=80)
    config: str | None = None
    enabled: bool = True


@app.post("/api/source")
def source(body: Source):
    with db(True) as c:
        if body.id:
            r = one(c, "select * from sources where id=? and kind!='manual'", body.id)
            if not r:
                raise HTTPException(404)
            v = body.config or r["config"]
            endpoint(r["kind"], v)
            if v != r["config"]:
                c.execute(
                    "update sources set etag=null,modified=null,last_ok=null,seen=0,added=0,error=null where id=?",
                    (body.id,),
                )
            c.execute(
                "update sources set enabled=?,config=?,status=? where id=?",
                (body.enabled, v, "pending" if body.enabled else "paused", body.id),
            )
            return body.id
        if not body.name.strip() or not body.config:
            raise ValueError("缺失名称或配置")
        endpoint(body.kind, body.config)
        if one(
            c,
            "select id from sources where name=? or config=? and kind=?",
            body.name,
            body.config,
            body.kind,
        ):
            raise ValueError("来源已存在 / Exists")
        return c.execute(
            "insert into sources(name,kind,config,enabled,status) values(?,?,?,?,?)",
            (
                body.name,
                body.kind,
                body.config,
                body.enabled,
                "pending" if body.enabled else "paused",
            ),
        ).lastrowid


@app.post("/api/sync")
def refresh(sid: int = 0):
    jobs = claim(sid)
    if jobs is None:
        raise HTTPException(409, "正在更新或来源已暂停 / Busy or unavailable")
    threading.Thread(target=sync, args=(sid, jobs), daemon=True).start()
    return {"scheduled": True}


class DriveConfig(BaseModel):
    path: str = Field(max_length=1024)


@app.get("/api/cloud")
def cloud_state():
    return cloud.status()


@app.post("/api/cloud/config")
def cloud_config(body: DriveConfig):
    cloud.configure(body.path.strip().strip('"'))
    return cloud.status()


@app.post("/api/cloud/scan")
def cloud_scan():
    return cloud.scan()


interval = max(30, int(os.getenv("SF_INTERVAL_MINUTES", "180")))


def drive_loop(ready):
    """Give Drive a head start without holding up local jobs on a stalled mount."""
    grace = True
    delay = 3
    while not stop.wait(delay):
        try:
            result = cloud.scan()
            if grace and (
                result.get("waiting")
                or result.get("busy")
                or result.get("error")
                or result.get("retry")
            ):
                grace = False
                delay = 23
                continue
        except Exception as ex:
            print(dump(dict(ts=now(), cloud=type(ex).__name__)), flush=True)
        grace = False
        ready.set()
        delay = 58


def schedule():
    ready = threading.Event()
    threading.Thread(
        target=drive_loop, args=(ready,), daemon=True, name="drive-inbox"
    ).start()
    # Even a stalled Drive read must not block local fallback indefinitely.
    for _ in range(30):
        if stop.is_set():
            return
        if ready.wait(1):
            break
    while not stop.is_set():
        try:
            watch()
        except Exception as ex:
            print(dump(dict(ts=now(), watch=type(ex).__name__)), flush=True)
        try:
            with db() as c:
                previous = get(c, "synced", "")
            if not previous or datetime.now(BJ) - datetime.fromisoformat(
                previous
            ) > timedelta(minutes=interval):
                sync()
            else:
                with db(True) as c:
                    if get(c, "scored", "") != now()[:10] or os.getenv("SF_WATCH"):
                        update(c)
        except Exception as ex:
            print(dump(dict(ts=now(), scheduler=type(ex).__name__)), flush=True)
        stop.wait(58)


app.include_router(router)
app.include_router(study_router)
app.include_router(translate_router)
app.include_router(papers_router)
app.mount(
    "/",
    StaticFiles(directory=ROOT / "frontend/dist-v03", html=True, check_dir=False),
    name="web",
)
