"""Local study and follow-up queries. No writes, external APIs or LLM calls."""

from datetime import date, timedelta
from functools import lru_cache
import re
from typing import Literal

from fastapi import APIRouter, Query
from .db import db, get, now, rows, one
from .ranking import words

router = APIRouter(prefix="/api/study")
PAGE = 20

# Phrases are evidence of relevance, never a claim of eligibility or endorsement.
# Deliberately avoid loose terms like "budget", "challenge" and "audit": most
# mentions in developer feeds are about compute limits or security.
TRACKS = {
    "finance": (
        "accounting", "accountant", "bookkeeping", "finance", "financial",
        "account reconciliation", "invoices", "invoice", "balance sheet",
        "cash flow", "income statement", "receivables", "ifrs", "gaap",
        "financial audit", "financial reporting", "internal controls", "valuation",
        "财务", "会计", "报销", "发票", "现金流", "财报", "对账", "审计准则", "税务",
    ),
    "data": (
        "excel", "power bi", "power query", "tableau", "spreadsheet", "spreadsheets",
        "pivot table", "sql", "bigquery", "pandas", "duckdb", "data analysis",
        "data visualization", "data cleaning", "analytics", "data analyst",
        "dashboard", "dashboards", "可视化", "数据分析", "数据清洗", "数据透视", "电子表格",
    ),
    "automation": (
        "agent", "agents", "agentic", "workflow", "workflows", "automation",
        "automate", "n8n", "apps script", "mcp", "low-code", "no-code",
        "智能体", "自动化", "工作流", "低代码",
    ),
    "business": (
        "startup", "startups", "entrepreneur", "freelance", "freelancing",
        "freelancer", "remote work", "hiring", "contractor", "consulting",
        "business model", "case study", "revenue", "pricing", "monetization",
        "产品定价", "商业模式", "创业", "接单", "客户案例", "商业分析", "自由职业", "远程工作",
    ),
    "campus": (
        "hackathon", "hackathons", "internship", "internships", "scholarship",
        "fellowship", "student competition", "case competition", "student program",
        "call for applications", "open for applications", "summer school", "workshop",
        "竞赛", "比赛报名", "大赛", "实习", "奖学金", "黑客松", "夏令营", "训练营", "工作坊",
    ),
}


def pattern(terms):
    # Apply the boundary check once, rather than once per term per character.
    ordered = sorted(terms, key=len, reverse=True)
    english = "|".join(re.escape(w) for w in ordered if w.isascii())
    chinese = "|".join(re.escape(w) for w in ordered if not w.isascii())
    return re.compile(
        rf"(?<![a-z0-9])(?:{english})(?![a-z0-9])|(?:{chinese})",
        re.IGNORECASE | re.ASCII,
    )


# Classify each matched term only once. Keep raw source text out of log messages.
TERM_TRACK = {w: track for track, terms in TRACKS.items() for w in terms}
MATCH = pattern(TERM_TRACK)


@lru_cache(maxsize=2048)
def matches(title, tags, summary):
    result = {}
    for priority, (field, text) in enumerate(
        (("title", title), ("tags", tags), ("summary", summary))
    ):
        for m in MATCH.finditer(text or ""):
            track = TERM_TRACK.get(m.group().casefold())
            if not track or track in result:
                continue
            start, end = max(0, m.start() - 48), min(len(text), m.end() + 86)
            result[track] = (
                priority, field, m.group(),
                ("…" if start else "") + text[start:m.start()],
                text[m.end():end] + ("…" if end < len(text) else ""),
            )
    return result


def public_row(row):
    # Only enough metadata for the list. The reader loads notes on demand.
    return {field: row[field] for field in (
        "id", "title", "url", "source", "kind", "published", "created",
        "state", "read_at", "saved", "score", "review", "category",
    )}


def track_list(c, track, view, offset):
    if track not in TRACKS:
        raise ValueError("未知专题 / Unknown study track")
    excluded = words(get(c).get("exclude", ""))
    counts = dict.fromkeys(TRACKS, 0)
    selected = []
    # Respect the reader's exclusions. Never infer relevance from private notes.
    candidates = c.execute("""
        select id, title, summary, tags, category, source, kind, url, score,
               saved, state, published, created, read_at, review
        from items where state!='archived'
          and not coalesce(json_extract(reasons,'$.promo'),0)
          and not coalesce(json_extract(info,'$.repeat'),0)
    """)
    for row in candidates:
        if view == "unread" and row["read_at"]:
            continue
        if view == "saved" and not row["saved"]:
            continue
        if excluded:
            text = " ".join(row[k] or "" for k in ("title","summary","tags")).lower()
            if any(w in text for w in excluded):
                continue
        evidence = matches(row["title"], row["tags"], row["summary"])
        for k in evidence:
            counts[k] += 1
        if track not in evidence:
            continue
        priority, field, term, before, after = evidence[track]
        selected.append((
            (priority, bool(row["read_at"]), -(row["score"] or 0), -row["id"]),
            dict(public_row(row), match=dict(field=field, term=term, before=before, after=after)),
        ))
    selected.sort(key=lambda item: item[0])
    return dict(counts=counts, items=[item for _,item in selected[offset:offset+PAGE]],
                total=len(selected), offset=offset, limit=PAGE)


@router.get("/tracks")
def tracks(track: str = Query("finance", max_length=32),
           view: Literal["all","unread","saved"]="all", offset: int=Query(0,ge=0)):
    with db() as c:
        c.execute("begin")
        return track_list(c, track, view, offset)


def review_list(c, today, group, offset, day=""):
    week = [(date.fromisoformat(today) + timedelta(days=i)).isoformat() for i in range(7)]
    if day and day not in week:
        raise ValueError("请选择本周内的日期 / Choose a date in the next seven days")
    eligible = """state!='archived' and (
        coalesce(review,'')!='' or saved=1 or read_at is not null
        or state in ('researching','planned','applied') or coalesce(notes,'')!=''
        or coalesce(practice,'')!=''
    )"""
    # Due dates are local calendar days, deliberately independent of browser timezone.
    buckets = f"""from items where {eligible}"""
    totals = one(c, """
        select count(case when review!='' and review<=? then 1 end) due,
               count(case when review!='' and review<? then 1 end) overdue,
               count(case when review>? then 1 end) upcoming,
               count(case when coalesce(review,'')='' then 1 end) unscheduled
        """ + buckets, today, today, today)
    distribution = dict(c.execute(
        "select review, count(*) " + buckets + " and review between ? and ? group by review",
        (today, week[-1]),
    ))
    if day:
        condition, params = "review=?", (day,)
        total = distribution.get(day, 0)
    else:
        condition, params = {
            "due": ("review!='' and review<=?", (today,)),
            "upcoming": ("review>?", (today,)),
            "unscheduled": ("coalesce(review,'')=''", ()),
        }[group]
        total = totals[group]
    items = rows(c, """select id,title,url,source,kind,published,created,state,read_at,
          saved,score,review,category""" + " " + buckets + " and " + condition +
          """ order by review asc, saved desc, read_at is null desc,
          coalesce(read_at,created) desc,id desc limit ? offset ?""", *params, PAGE, offset)
    return dict(today=today, counts=totals, week=[dict(day=v, count=distribution.get(v,0)) for v in week],
                items=items, total=total, offset=offset, limit=PAGE)


@router.get("/review")
def reviews(group: Literal["due","upcoming","unscheduled"]="due",
            offset: int=Query(0,ge=0), day: str=Query("",max_length=10)):
    with db() as c:
        c.execute("begin")
        return review_list(c, now()[:10], group, offset, day)
