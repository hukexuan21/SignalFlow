from .db import *
from collections import Counter
from .ranking import rerank, learned, VERSION, words
from .events import cluster


def make(c, day, kind):
    start = (
        day
        if kind == "daily"
        else str(datetime.fromisoformat(day).date() - timedelta(days=6))
    )
    xs = rows(
        c,
        "select id,title,summary,tags,source,category,score,author,kind,state,saved,read_at,reasons from items where substr(created,1,10) between ? and ? order by score desc",
        start,
        day,
    )
    quality = [x for x in xs if x["score"] >= 80]
    if kind == "daily":
        blocked = words(get(c)["exclude"])
        quality = [
            x
            for x in quality
            if x["state"] != "archived"
            and not json.loads(x["reasons"]).get("promo")
            and not any(
                w in (x["title"] + " " + x["summary"] + " " + x["tags"]).lower()
                for w in blocked
            )
        ]
    if kind == "daily":
        k = get(c)["limit"]
        groups = [[0], [4], [3], [1], [2, 8, 11], [6, 7, 10], []]
        return [
            [
                x["id"]
                for x in quality
                if (
                    x["category"] in [cats[i] for i in g]
                    if g
                    else (json.loads(x["reasons"])["factors"][2][0] or 0) >= 15
                )
            ][: k if g else 1]
            for g in groups
        ]
    runs = one(
        c,
        "select sum(seen) seen,sum(duplicates) repeats,sum(added) added,count(*) attempts,sum(status='ok') ok from runs where substr(ts,1,10) between ? and ?",
        start,
        day,
    )

    def best(field):
        return Counter(x[field] for x in quality if x[field]).most_common(5)

    return dict(
        start=start,
        end=day,
        runs=runs,
        total=len(xs),
        quality=len(quality),
        saved=sum(x["saved"] for x in xs),
        read=sum(bool(x["read_at"]) for x in xs),
        applied=sum(x["state"] == "applied" for x in xs),
        authors=best("author"),
        sources=best("source"),
        next=best("category"),
        pending=[x["id"] for x in quality if x["state"] in ("inbox", "unread")][:10],
    )


def update(c):
    day = now()[:10]
    if get(c, "scored", "") != day or get(c, "rule_version", "") != VERSION:
        rerank(c, get(c))
        put(c, "scored", day)
        put(c, "rule_version", VERSION)
    cluster(c)
    snapshot(c)


def snapshot(c):
    day = now()[:10]
    for kind in ("daily", "weekly"):
        c.execute(
            "insert or replace into reports values(?,?,?)",
            (day, kind, dump(make(c, day, kind))),
        )


def dashboard(c):
    day = now()[:10]
    today = datetime.fromisoformat(day).date()
    growth = {}
    for x in rows(c, "select * from stars where day=?", day):
        vals = []
        for days in (7, 30):
            old = one(
                c,
                "select value from stars where item=? and day=?",
                x["item"],
                str(today - timedelta(days=days)),
            )
            vals.append(x["value"] - old["value"] if old else None)
        growth[x["item"]] = vals
    return dict(
        learned=learned(c),
        growth=growth,
        events=rows(
            c,
            "select * from events where id in (select event from items) order by id desc",
        ),
        suggestions=get(c, "suggestions", []),
        authors=rows(c, "select * from authors"),
        daily=make(c, day, "daily"),
        weekly=make(c, day, "weekly"),
        history=rows(c, "select distinct day from reports order by day desc limit 90"),
        runs=rows(c, "select * from runs order by id desc limit 50"),
    )


def keyword_stats(c):
    from .events import tokens

    counts = Counter()
    for r in rows(c, "select title from items order by created desc limit 1000"):
        counts.update(set(tokens(r["title"])))
    return counts.most_common(20)
