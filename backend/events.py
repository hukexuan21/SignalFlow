from collections import Counter, defaultdict
from math import log, sqrt
import re
from functools import lru_cache
from .db import *
from .ranking import norm


def tokens(t):
    s = t.casefold()
    ws = re.findall(r"[a-z0-9][a-z0-9.+-]{2,}", s)
    for seq in re.findall(r"[\u3400-\u9fff]+", s):
        ws.extend(seq[i : i + 2] for i in range(len(seq) - 1))
    return Counter(
        w
        for w in ws
        if w
        not in "the and are from for our how new with this can you your that into which about using".split()
    )


@lru_cache(maxsize=1500)
def ids_in_title(title):
    # Product suffixes, dotted versions, and stand-alone report identifiers.
    return set(re.findall(r"(?<!\d)\d+(?:\.\d+)*(?!\d)", title))


@lru_cache(maxsize=1500)
def platforms(title):
    return set(
        re.findall(
            r"\b(?:java|kotlin|python|typescript|javascript|rust|golang|swift)\b",
            title.lower(),
        )
    )


def conflicts(x, y):
    a, b = (ids_in_title(r["title"]) for r in (x, y))
    if a and b and a != b:
        return True
    # Platform-specific announcements are related but need human review.
    languages = [platforms(r["title"]) for r in (x, y)]
    return all(languages) and languages[0].isdisjoint(languages[1])


def cross_language(items):
    # Shared distinctive identifier and release version, only suggest; no auto merge.
    idx = defaultdict(list)
    for j, x in enumerate(items):
        zh = bool(re.search(r"[\u3400-\u9fff]", x["title"]))
        names = set(re.findall(r"[a-z]{3,}(?:[-_]?\d+)?", x["title"].lower()))
        versions = set(re.findall(r"\d+\.\d+(?:\.\d+)*", x["title"]))
        for w in sorted(
            names
            - {
                "release",
                "version",
                "beta",
                "the",
                "for",
                "api",
                "new",
                "update",
                "agent",
                "model",
            }
        ):
            for version in sorted(versions):
                key = (w, version)
                for i, old in idx[key][-8:]:
                    if zh != old and not conflicts(items[i], x):
                        yield i, j, 0, 0
                idx[key].append((j, zh))


def candidates(items):
    df = Counter()
    docs = []
    for x in items:
        a = tokens(x["title"])
        b = tokens(x["summary"])
        df.update(set(a) | set(b))
        docs.append((a, b))

    def vec(counts):
        z = {
            w: (1 + log(n)) * (1 + log((1 + len(items)) / (1 + df[w])))
            for w, n in counts.items()
        }
        length = sqrt(sum(v * v for v in z.values())) or 1
        return {w: v / length for w, v in z.items()}

    def cos(x, y):
        return sum(v * y.get(w, 0) for w, v in x.items())

    index = defaultdict(list)
    vectors = []
    for j, (title, body) in enumerate(docs):
        t, b = vec(title), vec(body)
        vectors.append((t, b))
        matches = Counter(i for w in title for i in index[w][-100:])
        for i, n in matches.most_common(30):
            if n < 2:
                break
            if conflicts(items[i], items[j]) and not (
                platforms(items[i]["title"]) and platforms(items[j]["title"])
            ):
                continue
            a, h = vectors[i]
            tc = cos(a, t)
            bc = cos(h, b)
            if tc >= 0.28 and bc >= 0.18 and min(len(body), len(h)) >= 5:
                yield i, j, round(tc, 3), round(bc, 3)
        for w in title:
            index[w].append(j)


def cluster(c):
    items = rows(
        c,
        "select id,title,summary,event,source,fingerprint,published,created from items where locked=0 order by created desc limit 1200",
    )
    suggestions = []
    pairs = set()

    def suggest(i, j, t, b):
        x, y = items[i], items[j]
        if (i, j) in pairs or x["event"] and x["event"] == y["event"]:
            return
        if (
            abs(
                (
                    datetime.fromisoformat(x["published"] or x["created"])
                    - datetime.fromisoformat(y["published"] or y["created"])
                ).total_seconds()
            )
            > 21 * 86400
        ):
            return
        suggestions.append([x["id"], y["id"], t, b])
        pairs.add((i, j))

    for i, j, t, b in cross_language(items):
        suggest(i, j, t, b)
    members = defaultdict(list)
    for x in items:
        if x["event"]:
            members[x["event"]].append(x)
    for i, j, t, b in candidates(items):
        x, y = items[i], items[j]
        if x["event"] and y["event"]:
            continue
        gap = abs(
            (
                datetime.fromisoformat(x["published"] or x["created"])
                - datetime.fromisoformat(y["published"] or y["created"])
            ).total_seconds()
            / 86400
        )
        if gap > 21:
            continue
        if (
            conflicts(x, y)
            or t < 0.48
            or b < 0.38
            or any(
                conflicts(a, other)
                for a, other in [(x, z) for z in members.get(y["event"], [])]
                + [(y, z) for z in members.get(x["event"], [])]
            )
        ):
            suggest(i, j, t, b)
            continue
        event = (
            x["event"]
            or y["event"]
            or c.execute("insert into events(title) values(?)", (x["title"],)).lastrowid
        )
        c.execute(
            "update items set event=? where id in (?,?)", (event, x["id"], y["id"])
        )
        for m in (x, y):
            if not m["event"]:
                members[event].append(m)
        x["event"] = y["event"] = event
    put(c, "suggestions", suggestions[:40])


def group(c, ids, title="", split=False, notes=None):
    if not ids or len(ids) > 1000:
        raise ValueError("选择 1–1000 条")
    items = rows(
        c, "select * from items where id in (" + ",".join("?" for i in ids) + ")", *ids
    )
    if len(items) != len(set(ids)):
        raise ValueError("无效条目")
    e = None
    if not split:
        e = next((x["event"] for x in items if x["event"]), None)
        if not e:
            if len(items) < 2:
                raise ValueError("至少选择两条 / Select two")
            e = c.execute(
                "insert into events(title) values(?)", (title or items[0]["title"],)
            ).lastrowid
        if title:
            c.execute("update events set title=? where id=?", (title, e))
        if notes is not None:
            c.execute("update events set notes=? where id=?", (dump(notes), e))
        for x in items:
            if x["event"] and e != x["event"]:
                c.execute(
                    "update items set event=?,locked=1 where event=?", (e, x["event"])
                )
    c.executemany("update items set event=?,locked=1 where id=?", [(e, i) for i in ids])
    return e
