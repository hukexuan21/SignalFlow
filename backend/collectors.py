from defusedxml import ElementTree as XML
from urllib.parse import quote, urlsplit, urljoin
from datetime import datetime, timedelta
from email.utils import parsedate_to_datetime
import re, json, html
from .net import clean_url, fetch, Limited
from .db import BJ

FEEDS = {
    "GitHub Blog": "https://github.blog/feed/",
    "Hugging Face": "https://huggingface.co/blog/feed.xml",
    "Cloudflare": "https://blog.cloudflare.com/rss/",
    "Microsoft Research": "https://www.microsoft.com/en-us/research/feed/",
    "DeepMind": "https://deepmind.google/blog/rss.xml",
    "Google Developers": "https://developers.googleblog.com/feeds/posts/default",
    "LangChain": "https://www.langchain.com/blog/rss.xml",
    "Vercel": "https://vercel.com/atom",
    "OpenAI": "https://openai.com/news/rss.xml",
    "Cursor": "https://cursor.com/atom.xml",
    "Simon Willison": "https://simonwillison.net/atom/everything/",
    "One Useful Thing": "https://www.oneusefulthing.org/feed",
    "Latent Space": "https://www.latent.space/feed",
    "Lil'Log": "https://lilianweng.github.io/index.xml",
}


def publisher_link(config, url):
    """Only known HTTPS publisher hosts receive first-party credit."""
    if config not in FEEDS.values():
        return False
    allowed = {urlsplit(config).hostname}
    if config == FEEDS["GitHub Blog"]:
        allowed.add("blog.github.com")
    if config == FEEDS["LangChain"]:
        allowed.add("blog.langchain.com")
    dest = urlsplit(url)
    return dest.scheme == "https" and dest.hostname in allowed


def seed():
    for name, k, q in [
        ("GitHub", "github", "topic:ai stars:>100"),
        ("Hacker News", "hn", "top"),
        ("DEV Community", "dev", "ai"),
        ("arXiv", "arxiv", "cat:cs.AI"),
    ]:
        yield name, k, q, 1, "pending"
    for name, url in FEEDS.items():
        yield name, "rss", url, 1, "pending"
    for name, kind, config in [
        ("GitHub · New", "github", "topic:ai created:>{week}"),
        ("GitHub · Active", "github", "active:topic:ai stars:>100"),
        ("GitHub · Emerging", "github", "topic:ai stars:20..999 created:>{week}"),
        ("HN · Best", "hn", "best"),
        ("HN · New", "hn", "new"),
        ("HN · Show", "hn", "show"),
        ("DEV · Agents", "dev", "agents"),
    ]:
        yield name, kind, config, 0, "paused"
    for name in [
        "Anthropic",
        "xAI",
        "Meta AI",
        "DeepSeek",
        "X",
        "Reddit",
        "YouTube",
        "Medium",
        "Substack",
        "知乎",
        "小红书",
        "B站",
        "微信公众号",
        "掘金",
    ]:
        yield name, "manual", "", 0, "manual"


def plain(s, n=1800):
    s = re.sub(r"(?is)<(script|style)\b.*?</\1>", " ", str(s or ""))
    return " ".join(html.unescape(re.sub("<[^>]*>", " ", s)).split())[:n]


def stamp(s):
    if not s:
        return None
    try:
        if isinstance(s, (float, int)):
            return datetime.fromtimestamp(s, BJ).isoformat(timespec="seconds")
        try:
            d = datetime.fromisoformat(s)
        except ValueError:
            d = parsedate_to_datetime(s)
        return (
            (d if d.tzinfo else d.replace(tzinfo=BJ))
            .astimezone(BJ)
            .isoformat(timespec="seconds")
        )
    except (ValueError, TypeError, OverflowError, OSError):
        return None


def feed(data, url):
    root = XML.fromstring(data)
    for el in root.iter():
        el.tag = el.tag.split("}")[-1]

    def content(entry, name):
        el = entry.find(name)
        if el is not None:
            return " ".join(part.strip() for part in el.itertext() if part.strip()) or None

    for x in root.findall(".//item")[:20] + root.findall(".//entry")[:20]:
        link = next(
            (
                (a.get("href") or a.text or "").strip()
                for a in x.findall("link")
                if a.get("rel", "alternate") == "alternate"
                and (a.get("href") or a.text or "").strip()
            ),
            None,
        )
        if not link:
            continue
        yield dict(
            title=content(x, "title"),
            url=urljoin(url, link).replace("http://arxiv.org/", "https://arxiv.org/"),
            summary=content(x, "summary")
            or content(x, "description")
            or content(x, "content")
            or content(x, "encoded"),
            author=x.findtext("creator")
            or x.findtext("author/name")
            or x.findtext("author"),
            published=x.findtext("published")
            or x.findtext("pubDate")
            or x.findtext("updated"),
            tags=[
                plain(t.get("term") or t.text, 45) for t in x.findall("category")[:6]
            ],
        )


def endpoint(kind, q):
    if not q.strip() or len(q) > 1200:
        raise ValueError("配置无效")
    if kind == "rss":
        clean_url(q)
        if not q.startswith("https://"):
            raise ValueError("订阅需要 HTTPS")
        return q
    if kind == "hn" and q in ("top", "best", "new", "show"):
        return f"https://hacker-news.firebaseio.com/v0/{q}stories.json"
    if kind == "arxiv":
        return (
            "https://export.arxiv.org/api/query?search_query="
            + quote(q, safe=":")
            + "&sortBy=submittedDate&sortOrder=descending&max_results=12"
        )
    if kind == "github":
        if q.startswith(("release:", "repo:")) and re.fullmatch(
            r"[\w.-]+/[\w.-]+", q.split(":", 1)[1]
        ):
            return (
                "https://api.github.com/repos/"
                + q.split(":", 1)[1]
                + ("/releases?per_page=8" if q.startswith("release:") else "")
            )
        sort = "updated" if q.startswith("active:") else "stars"
        q = q.removeprefix("active:").replace(
            "{week}", str(datetime.now(BJ).date() - timedelta(days=7))
        )
        return (
            "https://api.github.com/search/repositories?q="
            + quote(q)
            + "&sort="
            + sort
            + "&per_page=20"
        )
    if kind == "dev":
        return "https://dev.to/api/articles?tag=" + quote(q) + "&per_page=18"
    raise ValueError("配置无效")


def collect(s):
    k, q = s["kind"], s["config"]
    url = endpoint(k, q)
    h = {}
    if k == "rss":
        if s["etag"]:
            h["If-None-Match"] = s["etag"]
        if s["modified"]:
            h["If-Modified-Since"] = s["modified"]
    official = q in FEEDS.values() and k == "rss"
    data, etag, lm, status = fetch(url, h, k != "rss" or official)
    if status == 304:
        return [], s["etag"], s["modified"]
    result = []
    partial = None
    if k in ("rss", "arxiv"):
        result = list(feed(data, url))
    elif k == "github":
        obj = json.loads(data)
        if q.startswith("release:"):
            result = [
                dict(
                    title=q[8:] + " · " + x["tag_name"],
                    author=x["author"]["login"],
                    url=x["html_url"],
                    published=x["published_at"],
                    summary=x["body"],
                    tags=["release"],
                )
                for x in obj
            ]
        else:
            for x in obj.get("items", [obj]):
                result.append(
                    dict(
                        title=x["full_name"],
                        url=x["html_url"],
                        author=x["owner"]["login"],
                        home=x["owner"]["html_url"],
                        published=x["created_at"],
                        summary=x["description"],
                        tags=x["topics"][:10],
                        stars=x["stargazers_count"],
                        forks=x["forks_count"],
                        lang=x["language"],
                        license=(x["license"] or {}).get("spdx_id"),
                        pushed=stamp(x["pushed_at"]),
                        updated=stamp(x["updated_at"]),
                        archived=x["archived"],
                    )
                )
    elif k == "dev":
        for x in json.loads(data):
            result.append(
                dict(
                    title=x["title"],
                    url=x["url"],
                    summary=x["description"],
                    author=x["user"]["username"],
                    published=x["published_at"],
                    reactions=x["positive_reactions_count"],
                    comments=x["comments_count"],
                    tags=x["tag_list"],
                    minutes=x.get("reading_time_minutes"),
                )
            )
    elif k == "hn":
        for sid in json.loads(data)[:10]:
            if not isinstance(sid, int):
                continue
            try:
                x = json.loads(
                    fetch(f"https://hacker-news.firebaseio.com/v0/item/{sid}.json")[0]
                )
            except (OSError, ValueError, Limited) as ex:
                if result:
                    partial = type(ex).__name__
                    break
                raise
            if not x or x.get("deleted") or x.get("dead"):
                continue
            thread = "https://news.ycombinator.com/item?id=" + str(sid)
            result.append(
                dict(
                    title=x["title"],
                    url=x.get("url") or thread,
                    author=x.get("by"),
                    discussion=thread,
                    summary=x.get("text"),
                    published=x["time"],
                    reactions=x.get("score"),
                    comments=x.get("descendants"),
                )
            )
    out = []
    for r in result:
        try:
            r["original_url"] = r["url"]
            r["url"] = clean_url(r["url"])
        except ValueError:
            partial = "Invalid URL"
            continue
        if not plain(r["title"]):
            partial = "Missing title"
            continue
        r.update(official=official and publisher_link(q, r["url"]), source=s["name"], kind=k)
        out.append(r)
    if not out:
        raise ValueError("没有可解析的条目 / No valid entries")
    if partial:
        out[0]["_partial"] = partial
    return out, etag, lm
