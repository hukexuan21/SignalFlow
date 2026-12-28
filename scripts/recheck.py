"""Re-observe canonical DEV and HN records using public endpoints. Dry run by default."""

import argparse, json, re, sys
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backend.db import db, rows, now, dump, DATA
from backend.net import fetch, clean_url
from backend.collectors import plain


def lookup(row):
    if row["kind"] == "hn":
        thread = json.loads(row["info"]).get("discussion", "")
        m = re.fullmatch(r"https://news\.ycombinator\.com/item\?id=(\d+)", thread)
        if not m:
            return
        endpoint = f"https://hacker-news.firebaseio.com/v0/item/{m[1]}.json"
        x = json.loads(fetch(endpoint)[0])
        if not x or x.get("id") != int(m[1]) or x.get("deleted") or x.get("dead"):
            return
        link = x.get("url") or thread
        author = x.get("by")
    else:
        m = re.fullmatch(r"https://dev\.to/([\w-]+)/([\w-]+)", row["url"])
        if not m:
            return
        endpoint = "https://dev.to/api/articles/" + m[1] + "/" + m[2]
        x = json.loads(fetch(endpoint)[0])
        link = x.get("url")
        author = x.get("user", {}).get("username")
    if not link or clean_url(link) != row["url"] or plain(author, 120) != row["author"]:
        return
    return link


def attempt(row):
    try:
        link = lookup(row)
        if not link:
            return [row["id"], "unmatched"]
        if apply:
            with db(True) as c:
                n = c.execute(
                    "update refs set original_url=? where item=? and source=? and url=? and original_url is null",
                    (link, row["id"], row["source"], row["url"]),
                ).rowcount
                return [row["id"], "observed" if n else "unchanged"]
        return [row["id"], "matched"]
    except Exception as exc:
        return [row["id"], type(exc).__name__]


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--apply", action="store_true")
    apply = p.parse_args().apply
    with db() as c:
        jobs = rows(
            c,
            """select i.id,i.kind,i.info,i.url,i.source,i.author from items i join refs r
          on r.item=i.id and r.source=i.source and r.url=i.url where i.kind in ('dev','hn') and r.original_url is null
          order by i.kind desc,i.id limit 50""",
        )
    with ThreadPoolExecutor(2) as pool:
        result = list(pool.map(attempt, jobs))
    print(dump({"observed_at": now(), "write": apply, "results": result}))
