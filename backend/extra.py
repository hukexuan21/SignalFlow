from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from typing import Literal
from .db import *
from .imports import transfer, schema
from .ranking import rerank
from .events import group, cluster
from .reports import make, update, dashboard, keyword_stats
from .net import clean_url

router = APIRouter(prefix="/api")


@router.post("/repos/{i}")
def inspect_repo(i: int):
    from .repos import inspect

    return inspect(i)


class Analysis(BaseModel):
    item: int
    mode: str = Field(max_length=100)
    output: str = Field(min_length=1, max_length=30000)


@router.post("/analysis")
def save_analysis(data: Analysis):
    with db(True) as c:
        if not one(c, "select id from items where id=?", data.item):
            raise HTTPException(404)
        c.execute(
            "insert into analyses values(?,?,?,?,?)",
            (data.item, now(), data.mode, "external · unverified", data.output),
        )
    return True


class Prefs(BaseModel):
    weights: list[int] = Field(min_length=7, max_length=7)
    include: str = Field(max_length=1000)
    exclude: str = Field(max_length=1000)
    focus: str = Field(max_length=1000)
    custom: list[str] = Field(max_length=100)
    limit: int = Field(ge=1, le=20)
    learn: bool


@router.post("/settings")
def settings(p: Prefs):
    if sum(p.weights) != 100 or min(p.weights) < 0:
        raise ValueError("权重之和须为 100 / Must total 100")
    if any(len(x) > 120 for x in p.custom):
        raise ValueError("Category too long")
    with db(True) as c:
        put(c, "prefs", p.model_dump())
        rerank(c, get(c))
        update(c)
    return True


@router.get("/extras")
def extras():
    with db() as c:
        return dict(
            defaults=defaults,
            keywords=keyword_stats(c),
            **dashboard(c),
            watch=bool(os.getenv("SF_WATCH")),
            model=os.getenv("SF_MODEL_NAME", "") if os.getenv("SF_MODEL_URL") else "",
        )


@router.get("/reports/{day}")
def reports(day: str):
    datetime.fromisoformat(day)
    with db() as c:
        return {
            x["kind"]: json.loads(x["content"])
            for x in rows(c, "select * from reports where day=?", day)
        }


class Import(BaseModel):
    text: str = Field(max_length=2000000)
    fmt: Literal["json", "txt", "links", "html", "htm", "opml", "md", "csv"]
    commit: bool = False


@router.post("/import")
def importer(data: Import):
    try:
        r = transfer(data.text, data.fmt, data.commit)
    except Exception as ex:
        raise ValueError(str(ex)[:160]) from ex
    if data.commit and r["added"]:
        with db(True) as c:
            update(c)
    return r


@router.get("/schema")
def protocol():
    return schema


class Event(BaseModel):
    ids: list[int]
    title: str = Field("", max_length=400)
    split: bool = False
    notes: dict[str, str] | None = None


@router.post("/events")
def edit_event(data: Event):
    with db(True) as c:
        v = group(c, **data.model_dump())
        cluster(c)
        return v


class Author(BaseModel):
    name: str = Field(min_length=1, max_length=150)
    platform: str = Field(min_length=1, max_length=120)
    home: str = ""
    specialty: str = ""
    level: int = Field(0, ge=0, le=5)
    notes: str = ""


@router.post("/author")
def author(data: Author):
    if data.home:
        clean_url(data.home)
    with db(True) as c:
        c.execute(
            "insert or replace into authors values(?,?,?)",
            (data.name, data.platform, dump(data.model_dump())),
        )
    return True
