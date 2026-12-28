import csv, io, re, json, hashlib, os
from html.parser import HTMLParser
from jsonschema import Draft202012Validator
from defusedxml import ElementTree
from .db import *
from .pipeline import ingest, existing, normalized
from .collectors import endpoint, stamp, plain
from .net import clean_url
from .ranking import title_key


def unique_keys(pairs):
    result = {}
    for k, v in pairs:
        if k in result:
            raise ValueError("Duplicate JSON field")
        result[k] = v
    return result


schema = json.loads((ROOT / "integrations/agent.schema.json").read_text("utf8"))
validator = Draft202012Validator(schema)
aliases = {
    "链接": "original_url",
    "网址": "original_url",
    "url": "original_url",
    "link": "original_url",
    "标题": "title",
    "name": "title",
    "来源": "source",
    "作者": "author",
    "摘要": "summary",
    "description": "summary",
    "标签": "tags",
    "date": "published_at",
    "发布时间": "published_at",
    "平台": "platform",
    "agent": "collected_by",
}


class Bookmarks(HTMLParser):
    def __init__(self):
        super().__init__()
        self.entries = []
        self.url = None

    def handle_starttag(self, tag, attrs):
        if tag == "a":
            self.url = dict(attrs).get("href")

    def handle_data(self, text):
        if self.url:
            self.entries.append(dict(title=text, url=self.url))
            self.url = None


def parse(text, fmt):
    text = text.lstrip("\ufeff").strip()
    if len(text.encode()) > 2_000_000:
        raise ValueError("Max 2 MB")
    if fmt == "json":
        data = json.loads(
            text,
            object_pairs_hook=unique_keys,
            parse_constant=lambda _: (_ for _ in ()).throw(
                ValueError("Invalid numeric constant")
            ),
        )
        if isinstance(data, dict):
            data = data.get("items", [data])
    elif fmt == "csv":
        reader = csv.DictReader(io.StringIO(text), strict=True)
        cols = reader.fieldnames or []
        if len(cols) != len(set(cols)):
            raise ValueError("CSV 表头重复 / Duplicate header")
        data = list(reader)
        if any(None in row or None in row.values() for row in data):
            raise ValueError("CSV 列数不匹配 / Uneven row")
    elif fmt == "opml":
        data = [
            dict(
                name=plain(n.get("title") or n.get("text") or n.get("xmlUrl"), 80),
                url=n.get("xmlUrl"),
            )
            for n in ElementTree.fromstring(text).iter("outline")
            if n.get("xmlUrl")
        ]
    elif fmt in ("html", "htm"):
        p = Bookmarks()
        p.feed(text)
        data = p.entries
    elif fmt in ("md", "txt", "links"):
        data = []
        for line in text.splitlines():
            for m in re.finditer(r"(?:\[([^\]]+)\]\()?(https?://[^\s<>)]+)", line):
                data.append(dict(title=m[1] or m[2], url=m[2]))
    else:
        raise ValueError("Unsupported file type")
    if not isinstance(data, list) or not 0 < len(data) <= 1000:
        raise ValueError("需要 1–1000 条 / Expected 1–1000 records")
    result = []
    for i, x in enumerate(data, 1):
        try:
            if not isinstance(x, dict):
                raise ValueError("Expected object")
            if fmt == "opml":
                if not x["name"]:
                    raise ValueError("Missing feed name")
                endpoint("rss", x["url"])
                result.append(x)
                continue
            mapped = {
                aliases.get(str(k).strip().lower(), str(k).strip().lower()): v
                for k, v in x.items()
            }
            if len(mapped) != len(x):
                raise ValueError("字段别名冲突 / Conflicting fields")
            if fmt == "csv":
                for k in ("tags", "key_points", "evidence"):
                    if k in mapped:
                        v = mapped[k] or ""
                        mapped[k] = (
                            json.loads(v)
                            if v.startswith("[")
                            else [
                                z.strip() for z in re.split("[,|;，]", v) if z.strip()
                            ]
                        )
                if "engagement" in mapped:
                    mapped["engagement"] = json.loads(mapped["engagement"] or "{}")
            if "schema_version" not in mapped:
                mapped = {k: v for k, v in mapped.items() if k in schema["properties"]}
                mapped = {
                    "schema_version": "1.0",
                    "source": "Import",
                    "platform": "Manual",
                    "collected_by": "User",
                    "title": mapped.get("original_url", ""),
                    **mapped,
                }
            fail = next(validator.iter_errors(mapped), None)
            if fail:
                raise ValueError(fail.message[:120])
            if not plain(mapped["title"]) or any(
                not mapped[k].strip() for k in ("source", "platform", "collected_by")
            ):
                raise ValueError("空白必填字段 / Blank field")
            for k in ("published_at", "collected_at"):
                if mapped.get(k) and not stamp(mapped[k]):
                    raise ValueError("Invalid date " + k)
            result.append(
                dict(
                    title=mapped["title"],
                    url=clean_url(mapped["original_url"]),
                    original_url=mapped["original_url"],
                    summary=mapped.get("summary"),
                    tags=mapped.get("tags", []),
                    author=mapped.get("author"),
                    published=mapped.get("published_at"),
                    source="↳ " + mapped["source"],
                    kind="manual",
                    agent=mapped,
                )
            )
        except Exception as e:
            raise ValueError(f"#{i} · {str(e)[:150]}") from e
    return result


def transfer(text, fmt, commit=False):
    data = parse(text, fmt)
    digest = hashlib.sha256((fmt + text).encode()).hexdigest()
    seen = set()
    items = []
    accepted = []
    with db(commit) as c:
        for row in data:
            if fmt == "opml":
                dupe = (
                    bool(
                        one(
                            c,
                            "select id from sources where config=? or name=?",
                            row["url"],
                            row["name"],
                        )
                    )
                    or row["name"] in seen
                )
                seen.add(row["name"])
                title = row["name"]
            else:
                normal = normalized(row)
                fp = (title_key(normal["title"]), normal["fingerprint"])
                dupe = bool(existing(c, normal)) or bool(fp[1] and fp in seen)
                if not dupe and row["url"] not in seen:
                    seen.add(fp)
                title = row["title"]
            dupe = dupe or row["url"] in seen
            seen.add(row["url"])
            items.append(dict(title=title, url=row["url"], duplicate=dupe))
            if not dupe:
                accepted.append(row)
        if commit:
            if fmt == "opml":
                c.executemany(
                    "insert into sources(name,kind,config,enabled,status) values(?,'rss',?,0,'paused')",
                    [(r["name"], r["url"]) for r in accepted],
                )
            else:
                added = ingest(c, data)
                if len(added) != len(accepted):
                    raise ValueError("预览与写入不一致，已回滚 / Preview mismatch")
            c.execute(
                "insert or ignore into imports values(?,?,?)",
                (digest, now(), len(accepted)),
            )
        return dict(
            items=items, added=len(accepted), duplicates=len(data) - len(accepted)
        )


def watch():
    path = os.getenv("SF_WATCH")
    if not path:
        return
    folder = Path(path)
    if not folder.is_absolute() or not folder.is_dir():
        raise ValueError("Watch folder unavailable")
    from .cloud import selected, overlaps

    with db() as c:
        root = selected(c)
    if root and overlaps(folder.resolve(), Path(root).resolve()):
        raise ValueError("SF_WATCH overlaps Drive")
    for f in folder.iterdir():
        fmt = f.suffix.lower()[1:]
        if (
            fmt not in ("csv", "md", "json", "txt", "opml", "html")
            or f.is_symlink()
            or not f.is_file()
            or f.stat().st_size > 2000000
        ):
            continue
        if datetime.now().timestamp() - f.stat().st_mtime < 20:
            continue
        try:
            text = f.read_text("utf-8-sig")
            digest = hashlib.sha256((fmt + text).encode()).hexdigest()
            with db() as c:
                if one(c, "select * from imports where digest=?", digest):
                    continue
            transfer(text, fmt, True)
        except Exception as e:
            print(dump(dict(ts=now(), watch=type(e).__name__)), flush=True)
