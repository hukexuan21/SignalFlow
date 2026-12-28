from .db import *
from .ranking import *
from .collectors import collect, plain, stamp, Limited
from .net import clean_url
import threading, time
from concurrent.futures import ThreadPoolExecutor

lock = threading.Lock()
current = set()


def normalized(raw):
    r = dict(raw)
    raw_url = r.pop("url")
    original = r.pop("original_url", raw_url)
    url = clean_url(raw_url)
    if clean_url(original) != url:
        raise ValueError("Source URL mismatch")
    t = plain(r.pop("title", ""), 320) or url
    s = plain(r.pop("summary", ""))
    tags = ", ".join(dict.fromkeys(plain(v, 56) for v in r.pop("tags", [])[:15] if v))
    k = r.pop("kind", "manual")
    return dict(
        url=url,
        original=original,
        title=t,
        summary=s,
        author=plain(r.pop("author", ""), 120),
        source=plain(r.pop("source", ""), 100) or "Agent",
        kind=k,
        published=stamp(r.pop("published", None)),
        fingerprint=fingerprint(t, s),
        category=classify((t + " " + tags).lower(), k, r.get("official")),
        tags=tags,
        info=r,
    )


def existing(c, r):
    old = one(c, "select * from items where url=?", r["url"])
    if not old:
        alias = one(
            c,
            "select items.* from refs join items on items.id=refs.item where refs.url=?",
            r["url"],
        )
        if alias:
            old = alias
    if not old and r["fingerprint"] and r["kind"] != "github":
        cand = rows(c, "select * from items where fingerprint=?", r["fingerprint"])
        old = next(
            (a for a in cand if title_key(a["title"]) == title_key(r["title"])), {}
        )
    return old


def ingest(c, raws, observed=None):
    p = get(c)
    b = learned(c)
    ids = []
    ts = now()
    captured = observed or ts

    def preserve_agent(i, packet):
        if packet:
            value = dump(packet)
            c.execute(
                "insert or ignore into agent_records values(?,?,?,?)",
                (i, hashlib.sha256(value.encode()).hexdigest(), ts, value),
            )

    for raw in raws:
        r = normalized(raw)
        old = existing(c, r)
        fresh = not old or datetime.fromisoformat(captured) >= datetime.fromisoformat(
            old.get("observed") or old["updated"]
        )
        if not old:
            if r["fingerprint"] and one(
                c, "select id from items where fingerprint=?", r["fingerprint"]
            ):
                r["info"]["repeat"] = True
            cur = c.execute(
                """insert into items(url,title,summary,author,source,kind,published,created,updated,fingerprint,category,tags,info)
                values(:url,:title,:summary,:author,:source,:kind,:published,:ts,:ts,:fingerprint,:category,:tags,:meta)""",
                {**r, "ts": ts, "meta": dump(r["info"])},
            )
            i = cur.lastrowid
            ids.append(i)
            rescore(c, {**r, "id": i}, p, b, r["info"].get("repeat", False))
        else:
            i = old["id"]
            preserve_agent(i, json.loads(old["info"]).get("agent"))
            if (
                fresh
                and r["url"] == old["url"]
                and r["kind"] != "manual"
                and (
                    (
                        old["source"] == r["source"]
                        and old["kind"] == r["kind"]
                        and not (
                            json.loads(old["info"]).get("official")
                            and not r["info"].get("official")
                        )
                    )
                    or old["kind"] == "manual"
                    or r["kind"] == "github"
                    or r["info"].get("official")
                )
            ):
                if (
                    old["info"] != dump(r["info"])
                    or old["summary"] != r["summary"]
                    or old["title"] != r["title"]
                    or old["published"] != r["published"]
                ):
                    if json.loads(old["info"]).get("repeat"):
                        r["info"]["repeat"] = True
                    r["category"] = (
                        old["category"] if old["kind"] != "manual" else r["category"]
                    )
                    r["tags"] = ", ".join(
                        dict.fromkeys(words(r["tags"] + ", " + old["tags"]))
                    )
                    c.execute(
                        """update items set title=:title,summary=:summary,author=:author,source=:source,kind=:kind,published=:published,
                     updated=:ts,fingerprint=:fingerprint,category=:category,tags=:tags,info=:meta where id=:id""",
                        {**r, "ts": ts, "meta": dump(r["info"]), "id": i},
                    )
                    rescore(c, {**r, "id": i}, p, b, r["info"].get("repeat", False))
        if fresh and r["kind"] != "manual" and (not old or r["url"] == old["url"]):
            c.execute("update items set observed=? where id=?", (captured, i))
        preserve_agent(i, r["info"].get("agent"))
        c.execute(
            """insert into refs(item,source,url,title,discovered,original_url) values(?,?,?,?,?,?)
          on conflict(item,source,url) do update set original_url=excluded.original_url
          where refs.original_url is null""",
            (i, r["source"], r["url"], r["title"], ts, r["original"]),
        )
        if r["kind"] == "github" and "stars" in r["info"]:
            c.execute(
                "insert or replace into stars values(?,?,?)"
                if fresh
                else "insert or ignore into stars values(?,?,?)",
                (i, captured[:10], r["info"]["stars"]),
            )
    return ids


def run_source(s):
    start = time.monotonic()
    n = a = 0
    err = None
    try:
        batch, e, m = collect(s)
        partial = batch[0].pop("_partial", None) if batch else None
        with db(True) as c:
            latest = one(c, "select * from sources where id=?", s["id"])
            if latest["config"] != s["config"] or not latest["enabled"]:
                return
            ids = ingest(c, batch)
            n = len(batch)
            a = len(ids)
            if partial:
                status = "partial"
                err = "Partial batch · " + partial
            else:
                c.execute(
                    "update sources set last_ok=?,etag=?,modified=? where id=?",
                    (now(), e, m, s["id"]),
                )
                status = "ok"
    except Exception as ex:
        err = type(ex).__name__ + " · " + str(ex)[:160]
        status = "limited" if isinstance(ex, Limited) else "error"
    with db(True) as c:
        c.execute(
            "update sources set status=?,error=?,seen=?,added=?,attempt=? where id=? and enabled=1 and config=?",
            (status, err, n, a, now(), s["id"], s["config"]),
        )
        ms = round(1000 * (time.monotonic() - start))
        c.execute(
            "insert into runs(ts,source,status,seen,added,duplicates,ms,error) values(?,?,?,?,?,?,?,?)",
            (now(), s["name"], status, n, a, n - a, ms, err),
        )
    print(
        dump(
            dict(ts=now(), id=s["id"], status=status, seen=n, added=a, ms=ms, error=err)
        ),
        flush=True,
    )


# Reserve under a short mutex, never hold a scheduler lock across network I/O.
guard = threading.Lock()
workers = ThreadPoolExecutor(max_workers=6)


def claim(sid):
    with db() as c:
        jobs = rows(
            c, "select * from sources where enabled=1 and (?=0 or id=?)", sid, sid
        )
        if not sid:
            from .cloud import covered

            healthy = covered(c)
            jobs = [s for s in jobs if (s["kind"], s["config"]) not in healthy]
    with guard:
        if not sid and not lock.acquire(False):
            return None
        jobs = [s for s in jobs if s["id"] not in current]
        if not jobs and sid:
            return None
        current.update(s["id"] for s in jobs)
        return jobs


def release_job(s):
    try:
        run_source(s)
    finally:
        with guard:
            current.discard(s["id"])


def sync(sid=0, jobs=None):
    if jobs is None:
        jobs = claim(sid)
    if jobs is None:
        return False
    try:
        tasks = [workers.submit(release_job, s) for s in jobs]
        for f in tasks:
            try:
                f.result()
            except Exception as exc:
                print(dump(dict(ts=now(), worker=type(exc).__name__)), flush=True)
        with db(True) as c:
            from .reports import update

            update(c)
            if not sid:
                put(c, "synced", now())
    finally:
        if not sid:
            lock.release()
    return True


if __name__ == "__main__":
    init()
    sync()
