"""SignalFlow Web Edition — Isolated Public Feed Collector & Static JSON Builder.

Runs strictly against public official APIs and RSS feeds without ever touching the
local personal SQLite database (data/signalflow.sqlite3). Supports incremental merges,
persistent translation caching with graceful fallback, rolling history limits,
event clustering, SEO artifact generation, and strict quality-gate rollback safety.
"""

from __future__ import annotations

import argparse
import hashlib
import html
import json
import os
import re
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.collectors import FEEDS, collect, plain
from backend.db import BJ, cats, defaults, now
from backend.net import Limited
from backend.pipeline import normalized
from backend.ranking import evaluate, title_key
from backend.translate import _translate_one, is_mostly_chinese

# Curated public-only source catalog (official APIs & public RSS feeds only)
PUBLIC_SOURCES: list[dict[str, Any]] = [
    {"id": 1, "name": "GitHub", "kind": "github", "config": "topic:ai stars:>100"},
    {"id": 2, "name": "GitHub · Emerging", "kind": "github", "config": "topic:ai stars:30..1500 created:>{week}"},
    {"id": 3, "name": "Hacker News", "kind": "hn", "config": "top"},
    {"id": 4, "name": "DEV Community", "kind": "dev", "config": "ai"},
    {"id": 5, "name": "DEV · Agents", "kind": "dev", "config": "agents"},
    {"id": 6, "name": "arXiv", "kind": "arxiv", "config": "cat:cs.AI"},
] + [
    {"id": 10 + idx, "name": name, "kind": "rss", "config": url}
    for idx, (name, url) in enumerate(FEEDS.items())
]

EXPERT_BLOG_SOURCES = {
    "Simon Willison",
    "One Useful Thing",
    "Latent Space",
    "Lil'Log",
}
TIPS_SOURCES = EXPERT_BLOG_SOURCES | {"DEV Community", "DEV · Agents"}
TIPS_CATEGORIES = {
    "AI工具及使用技巧",
    "AI编程与Vibe Coding",
    "个人成长与学习方法",
}
TIPS_TITLE_RX = re.compile(
    r"\b(how to|tips?|tricks?|guide|tutorial|playbook|prompt(?:s|ing)?|cheatsheet|best practices?|lessons? learned|walkthrough|hands-on|cookbook|step-by-step|claude\.md|cursor rules?)\b|技巧|教程|实战|指南|提示词|避坑|方法论|踩坑|手把手|保姆级|拆解",
    re.I,
)
TIPS_BODY_RX = re.compile(
    r"\b(how to|tips?|tricks?|guide|tutorial|playbook|workflow|prompt(?:s|ing)?|cheatsheet|best practices?|lessons? learned|walkthrough|hands-on|cookbook|step-by-step)\b|技巧|教程|实战|指南|工作流|提示词|避坑|方法论|踩坑|手把手|保姆级|拆解",
    re.I,
)
STOPWORDS = {
    "the", "and", "for", "with", "that", "this", "from", "into", "your", "have",
    "more", "about", "what", "when", "how", "why", "using", "build", "building",
    "new", "open", "source", "model", "models", "agent", "agents", "code", "coding",
    "data", "tool", "tools", "guide", "intro", "introduction", "update", "release",
    "2025", "2026", "2027", "blog", "post", "paper", "study", "analysis",
}

MAX_ITEMS = 380
MAX_AGE_DAYS = 45
MAX_SUMMARY_CHARS = 300
MAX_NEW_TRANSLATIONS_PER_RUN = 180


def stable_item_id(url: str) -> int:
    digest = hashlib.sha256(url.encode("utf-8")).digest()
    return int.from_bytes(digest[:4], "big") % 899_999_999 + 100_000


def make_slug(title: str, item_id: int) -> str:
    ascii_part = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")
    if len(ascii_part) > 48:
        ascii_part = ascii_part[:48].rstrip("-")
    return f"{ascii_part}-{item_id}" if ascii_part else f"signal-{item_id}"


def item_track(item: dict[str, Any]) -> str:
    src = str(item.get("source") or "")
    kind = str(item.get("kind") or "")
    title = str(item.get("title") or "")
    tags = str(item.get("tags") or "")
    summary = str(item.get("summary") or "")
    if src in TIPS_SOURCES:
        return "tips"
    if kind == "arxiv":
        return "frontier"
    if kind == "github":
        return (
            "tips"
            if re.search(
                r"\b(prompt(?:s|ing)?|cookbook|playbook|awesome|guide|tutorial|cheatsheet|skills?|tips?)\b|技巧|教程|提示词|指南",
                f"{title} {tags}",
                re.I,
            )
            else "frontier"
        )
    if (item.get("info") or {}).get("official"):
        return "tips" if TIPS_TITLE_RX.search(title) else "frontier"
    if item.get("category") in TIPS_CATEGORIES:
        return "tips"
    if TIPS_BODY_RX.search(f"{title} {summary} {tags}"):
        return "tips"
    if kind == "dev" or item.get("category") == "高质量技术长帖":
        return "tips"
    return "frontier"


def grade_for(score: int) -> str:
    if score >= 88:
        return "S"
    if score >= 76:
        return "A"
    if score >= 62:
        return "B"
    return "C"


def safe_excerpt(text: str, limit: int = MAX_SUMMARY_CHARS) -> str:
    cleaned = plain(text, limit + 40)
    if len(cleaned) <= limit:
        return cleaned
    cut = cleaned[:limit].rsplit(" ", 1)[0]
    if len(cut) < limit * 0.65:
        cut = cleaned[:limit]
    return cut.rstrip(" ,;:-") + "…"


def sanitize_public_info(raw_info: dict[str, Any]) -> dict[str, Any]:
    allowed = (
        "stars", "forks", "lang", "license", "pushed", "updated",
        "official", "discussion", "reactions", "comments", "minutes",
        "home", "repeat", "archived",
    )
    out = {}
    for k in allowed:
        v = raw_info.get(k)
        if v is not None and v != "":
            out[k] = v
    return out


def collect_one_source(src: dict[str, Any], prev_etag: dict[str, Any]) -> dict[str, Any]:
    start = time.monotonic()
    s_obj = {
        "id": src["id"],
        "name": src["name"],
        "kind": src["kind"],
        "config": src["config"],
        "etag": prev_etag.get("etag"),
        "modified": prev_etag.get("modified"),
    }
    try:
        batch, etag, lm = collect(s_obj)
        partial = batch[0].pop("_partial", None) if batch else None
        status = "partial" if partial else "ok"
        err = f"Partial · {partial}" if partial else None
        return {
            "source": src,
            "status": status,
            "items": batch,
            "etag": etag,
            "modified": lm,
            "error": err,
            "ms": round((time.monotonic() - start) * 1000),
        }
    except Exception as exc:
        status = "limited" if isinstance(exc, Limited) else "error"
        return {
            "source": src,
            "status": status,
            "items": [],
            "etag": s_obj["etag"],
            "modified": s_obj["modified"],
            "error": f"{type(exc).__name__}: {str(exc)[:140]}",
            "ms": round((time.monotonic() - start) * 1000),
        }


def load_json(path: Path, default: Any) -> Any:
    if not path.exists():
        return default
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return default


def fetch_remote_json(url: str) -> Any | None:
    if not url:
        return None
    try:
        req = urllib.request.Request(
            url,
            headers={"User-Agent": "SignalFlow-WebBuilder/0.4"},
        )
        with urllib.request.urlopen(req, timeout=12) as resp:
            if resp.status == 200:
                return json.loads(resp.read(8 * 1024 * 1024).decode("utf-8"))
    except Exception:
        return None
    return None


def translate_cache_key(text: str) -> str:
    return hashlib.sha256(text.strip().encode("utf-8")).hexdigest()


def translate_items_incrementally(
    items: list[dict[str, Any]],
    trans_cache: dict[str, str],
    skip_translate: bool = False,
    max_new: int = MAX_NEW_TRANSLATIONS_PER_RUN,
) -> dict[str, int]:
    stats = {"cached": 0, "translated": 0, "failed": 0, "skipped": 0}
    pending: list[tuple[str, str]] = []
    seen_hashes: set[str] = set()

    # Prioritize highest-scored and newest items for translation budget
    prioritized = sorted(
        items,
        key=lambda x: (x.get("score", 0), str(x.get("created") or "")),
        reverse=True,
    )

    for item in prioritized:
        for field in ("title", "summary"):
            text = (item.get(field) or "").strip()
            if not text or is_mostly_chinese(text):
                continue
            h = translate_cache_key(text)
            if h in trans_cache:
                stats["cached"] += 1
            elif h not in seen_hashes:
                seen_hashes.add(h)
                pending.append((h, text))

    if skip_translate:
        stats["skipped"] = len(pending)
    elif pending:
        batch = pending[:max_new]
        stats["skipped"] = max(0, len(pending) - len(batch))
        workers = min(6, len(batch))
        with ThreadPoolExecutor(max_workers=workers) as pool:
            futs = {pool.submit(_translate_one, text): (h, text) for h, text in batch}
            for fut in as_completed(futs):
                h, _ = futs[fut]
                try:
                    zh, _provider = fut.result(timeout=18)
                    if zh and zh.strip():
                        trans_cache[h] = zh.strip()
                        stats["translated"] += 1
                    else:
                        stats["failed"] += 1
                except Exception:
                    stats["failed"] += 1

    # Attach translated strings (or clean fallback: omit zh so UI cleanly shows original)
    for item in items:
        for field in ("title", "summary"):
            text = (item.get(field) or "").strip()
            zh_field = f"{field}_zh"
            if not text:
                item[zh_field] = ""
            elif is_mostly_chinese(text):
                item[zh_field] = text
            else:
                h = translate_cache_key(text)
                item[zh_field] = trans_cache.get(h, "")

    return stats


HOT_ENTITIES = {
    "openai", "anthropic", "claude", "gemini", "deepmind", "deepseek", "llama",
    "qwen", "grok", "mistral", "cursor", "copilot", "langchain", "mcp",
    "cloudflare", "vercel", "huggingface", "pytorch", "vllm", "reasoning",
    "multimodal", "benchmark", "security", "browser", "voice", "video",
}


def build_public_events(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Cluster recent multi-source items sharing distinctive topics/entities into public events."""
    def sig_tokens(item: dict[str, Any]) -> set[str]:
        text = f"{item.get('title') or ''} {item.get('tags') or ''}".lower()
        raw = re.findall(r"[a-z][a-z0-9.-]{2,}", text)
        return {w for w in raw if w not in STOPWORDS and (len(w) >= 4 or w in HOT_ENTITIES)}

    recent = [
        x for x in items
        if x.get("score", 0) >= 62
    ][:180]
    tok_map = {x["id"]: sig_tokens(x) for x in recent}
    used: set[int] = set()
    events: list[dict[str, Any]] = []

    for i, base in enumerate(recent):
        if base["id"] in used:
            continue
        t_base = tok_map[base["id"]]
        if not t_base:
            continue
        group = [base]
        sources_seen = {base["source"]}
        for cand in recent[i + 1 :]:
            if cand["id"] in used or cand["source"] in sources_seen:
                continue
            overlap = t_base & tok_map[cand["id"]]
            entity_hit = overlap & HOT_ENTITIES
            if len(overlap) >= 2 or (len(entity_hit) >= 1 and base.get("category") == cand.get("category")):
                group.append(cand)
                sources_seen.add(cand["source"])
                if len(group) >= 5:
                    break
        if len(group) >= 2:
            for g in group:
                used.add(g["id"])
            lead = max(group, key=lambda x: x.get("score", 0))
            events.append(
                {
                    "id": len(events) + 1,
                    "title": lead["title"],
                    "title_zh": lead.get("title_zh") or "",
                    "summary": lead.get("summary") or "",
                    "summary_zh": lead.get("summary_zh") or "",
                    "sources": sorted(sources_seen),
                    "count": len(group),
                    "item_ids": [g["id"] for g in group],
                    "updated": max(str(g.get("published") or g.get("created") or "") for g in group),
                }
            )
            if len(events) >= 8:
                break
    return events


def generate_seo_artifacts(
    out_dir: Path,
    site_url: str,
    items: list[dict[str, Any]],
    meta: dict[str, Any],
) -> None:
    base = site_url.rstrip("/")

    # robots.txt
    (out_dir / "robots.txt").write_text(
        f"User-agent: *\nAllow: /\n\nSitemap: {base}/sitemap.xml\n",
        encoding="utf-8",
    )

    # sitemap.xml
    updated_date = str(meta.get("updated_at") or now())[:10]
    urls = [
        (f"{base}/", "hourly", "1.0"),
        (f"{base}/discover", "hourly", "0.9"),
        (f"{base}/github", "hourly", "0.9"),
        (f"{base}/events", "hourly", "0.8"),
        (f"{base}/about", "weekly", "0.6"),
    ]
    for item in items[:60]:
        urls.append((f"{base}/item/{item['id']}", "daily", "0.7"))

    xml_entries = "\n".join(
        f"  <url><loc>{html.escape(loc)}</loc><lastmod>{updated_date}</lastmod>"
        f"<changefreq>{freq}</changefreq><priority>{prio}</priority></url>"
        for loc, freq, prio in urls
    )
    (out_dir / "sitemap.xml").write_text(
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        f"{xml_entries}\n"
        "</urlset>\n",
        encoding="utf-8",
    )

    # Pre-rendered crawler-readable HTML snippet injected into index.html <noscript> / static shell
    top_items = sorted(items, key=lambda x: x.get("score", 0), reverse=True)[:18]
    li_html = []
    for x in top_items:
        title = html.escape(x.get("title_zh") or x.get("title") or "")
        orig = html.escape(x.get("title") or "")
        src = html.escape(x.get("source") or "")
        summary = html.escape(x.get("summary_zh") or x.get("summary") or "")
        url = html.escape(x.get("url") or "")
        li_html.append(
            f'<li><a href="{url}" rel="noopener noreferrer">{title}</a> '
            f'<small>({src} · {orig})</small><p>{summary}</p></li>'
        )
    snippet = (
        '<section aria-label="SignalFlow · 信流 最新公开 AI 情报摘要">\n'
        f'  <h1>SignalFlow · 信流 — 全球AI前沿资讯与实用工具精选</h1>\n'
        f'  <p>最近更新：{html.escape(str(meta.get("updated_at") or ""))}（北京时间）· 收录 {len(items)} 条公开信号</p>\n'
        f'  <ul>\n    ' + "\n    ".join(li_html) + "\n  </ul>\n"
        "</section>"
    )
    (out_dir / "seo-snippet.html").write_text(snippet, encoding="utf-8")


def main() -> int:
    parser = argparse.ArgumentParser(description="Build SignalFlow Web Edition static public feed.")
    parser.add_argument("--out-dir", default=str(ROOT / "frontend" / "public-web"))
    parser.add_argument("--cache-dir", default=str(ROOT / "public-cache"))
    parser.add_argument("--site-url", default=os.environ.get("VITE_SITE_URL", "https://jofeie-signalflow.pages.dev"))
    parser.add_argument("--previous-feed-url", default=os.environ.get("SF_PREVIOUS_FEED_URL", ""))
    parser.add_argument("--min-items", type=int, default=25)
    parser.add_argument("--min-ok-sources", type=int, default=4)
    parser.add_argument("--skip-translate", action="store_true")
    parser.add_argument("--simulate-failure", action="store_true", help="Test quality gate & rollback protection")
    args = parser.parse_args()

    out_dir = Path(args.out_dir)
    data_dir = out_dir / "data"
    cache_dir = Path(args.cache_dir)
    data_dir.mkdir(parents=True, exist_ok=True)
    cache_dir.mkdir(parents=True, exist_ok=True)

    run_ts = now()
    feed_path = data_dir / "feed.json"
    meta_path = data_dir / "meta.json"
    cache_feed_path = cache_dir / "last-good-feed.json"
    etag_path = cache_dir / "etags.json"
    trans_cache_path = cache_dir / "translations.json"

    # Load previous valid dataset (local output -> cache -> remote live site)
    prev_feed = load_json(feed_path, None) or load_json(cache_feed_path, None)
    if not prev_feed and args.previous_feed_url:
        prev_feed = fetch_remote_json(args.previous_feed_url)
    prev_items: list[dict[str, Any]] = list((prev_feed or {}).get("items") or [])
    prev_etags: dict[str, Any] = load_json(etag_path, {})
    trans_cache: dict[str, str] = load_json(trans_cache_path, {})

    # Collect public sources concurrently with isolation per source
    source_reports: list[dict[str, Any]] = []
    collected_raws: list[dict[str, Any]] = []

    if args.simulate_failure:
        for src in PUBLIC_SOURCES:
            source_reports.append(
                {
                    "id": src["id"],
                    "name": src["name"],
                    "kind": src["kind"],
                    "status": "error",
                    "seen": 0,
                    "added": 0,
                    "ms": 1,
                    "error": "Simulated collection outage",
                    "last_ok": prev_etags.get(src["name"], {}).get("last_ok"),
                }
            )
    else:
        with ThreadPoolExecutor(max_workers=5) as pool:
            futs = [
                pool.submit(collect_one_source, src, prev_etags.get(src["name"], {}))
                for src in PUBLIC_SOURCES
            ]
            for fut in as_completed(futs):
                res = fut.result()
                src = res["source"]
                st = res["status"]
                if st in ("ok", "partial"):
                    prev_etags[src["name"]] = {
                        "etag": res["etag"],
                        "modified": res["modified"],
                        "last_ok": run_ts if st == "ok" else prev_etags.get(src["name"], {}).get("last_ok"),
                    }
                source_reports.append(
                    {
                        "id": src["id"],
                        "name": src["name"],
                        "kind": src["kind"],
                        "status": st,
                        "seen": len(res["items"]),
                        "added": 0,
                        "ms": res["ms"],
                        "error": res["error"],
                        "last_ok": prev_etags.get(src["name"], {}).get("last_ok"),
                    }
                )
                collected_raws.extend(res["items"])

    source_reports.sort(key=lambda x: x["id"])
    ok_sources = sum(1 for r in source_reports if r["status"] in ("ok", "partial"))

    # Merge previous items + freshly collected items (dedup by canonical URL + title_key)
    by_url: dict[str, dict[str, Any]] = {}
    seen_title_keys: dict[str, str] = {}
    for old in prev_items:
        u = str(old.get("url") or "")
        if not u:
            continue
        by_url[u] = dict(old)
        tk = title_key(str(old.get("title") or ""))
        if tk and old.get("kind") != "github":
            seen_title_keys[tk] = u

    added_by_source: dict[str, int] = {}
    fresh_added = 0
    for raw in collected_raws:
        try:
            r = normalized(raw)
        except Exception:
            continue
        url = r["url"]
        tk = title_key(r["title"])
        if url not in by_url and tk and r["kind"] != "github" and tk in seen_title_keys:
            # Skip cross-source exact-title duplicate unless official first-party source
            existing_item = by_url[seen_title_keys[tk]]
            if not r["info"].get("official") or (existing_item.get("info") or {}).get("official"):
                continue
            url = existing_item["url"]

        old = by_url.get(url)
        repeat = bool((old or {}).get("info", {}).get("repeat"))
        score, conf, reasons_str = evaluate(r, defaults, {}, repeat)
        reasons_obj = json.loads(reasons_str)
        item_id = (old or {}).get("id") or stable_item_id(url)
        created = (old or {}).get("created") or run_ts
        summary_clean = safe_excerpt(r["summary"])
        info_clean = sanitize_public_info(r["info"])

        merged = {
            "id": item_id,
            "slug": make_slug(r["title"], item_id),
            "url": url,
            "title": r["title"],
            "title_zh": (old or {}).get("title_zh", ""),
            "summary": summary_clean,
            "summary_zh": (old or {}).get("summary_zh", ""),
            "author": r["author"],
            "source": r["source"],
            "kind": r["kind"],
            "published": r["published"],
            "created": created,
            "updated": run_ts,
            "category": r["category"],
            "tags": r["tags"],
            "score": score,
            "confidence": conf,
            "grade": grade_for(score),
            "track": "",
            "info": info_clean,
            "reasons": {
                "factors": reasons_obj.get("factors", []),
                "penalties": reasons_obj.get("penalties", []),
                "promo": bool(reasons_obj.get("promo")),
                "version": reasons_obj.get("version", "rules-1.1"),
            },
        }
        merged["track"] = item_track(merged)
        if not old:
            fresh_added += 1
            added_by_source[r["source"]] = added_by_source.get(r["source"], 0) + 1
        by_url[url] = merged
        if tk and r["kind"] != "github":
            seen_title_keys[tk] = url

    for rep in source_reports:
        rep["added"] = added_by_source.get(rep["name"], 0)

    # Prune old low-value items and cap history size to prevent bloat
    cutoff = (datetime.now(BJ) - timedelta(days=MAX_AGE_DAYS)).isoformat(timespec="seconds")
    all_items = []
    for item in by_url.values():
        ts_ref = str(item.get("published") or item.get("created") or "")
        is_top_repo = item.get("kind") == "github" and (item.get("info") or {}).get("stars", 0) >= 2000
        if ts_ref and ts_ref < cutoff and not is_top_repo:
            continue
        all_items.append(item)

    all_items.sort(
        key=lambda x: (
            str(x.get("created") or "")[:10],
            x.get("score", 0),
            str(x.get("published") or ""),
        ),
        reverse=True,
    )
    all_items = all_items[:MAX_ITEMS]

    # Quality Gate & Rollback Protection
    prev_count = len(prev_items)
    quality_errors: list[str] = []
    if ok_sources < args.min_ok_sources:
        quality_errors.append(f"Healthy sources {ok_sources} < minimum {args.min_ok_sources}")
    if len(all_items) < args.min_items:
        quality_errors.append(f"Published items {len(all_items)} < minimum {args.min_items}")
    if prev_count >= 40 and len(all_items) < int(prev_count * 0.4):
        quality_errors.append(f"Item count dropped abnormally ({len(all_items)} vs previous {prev_count})")

    if quality_errors:
        report = {
            "status": "rolled_back",
            "ts": run_ts,
            "quality_errors": quality_errors,
            "ok_sources": ok_sources,
            "total_sources": len(PUBLIC_SOURCES),
            "candidate_items": len(all_items),
            "retained_previous_items": prev_count,
            "sources": source_reports,
        }
        (out_dir / "run-report.json").write_text(
            json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        # Ensure previous valid data stays intact on disk
        if prev_feed and not feed_path.exists():
            feed_path.write_text(json.dumps(prev_feed, ensure_ascii=False), encoding="utf-8")
        print(json.dumps(report, ensure_ascii=False))
        return 2

    # Incremental Chinese translation with cache & graceful fallback
    trans_stats = translate_items_incrementally(
        all_items, trans_cache, skip_translate=args.skip_translate
    )

    # Prune translation cache to active texts + recent headroom (cap 3000 entries)
    active_hashes = set()
    for x in all_items:
        for f in ("title", "summary"):
            val = (x.get(f) or "").strip()
            if val:
                active_hashes.add(translate_cache_key(val))
    if len(trans_cache) > 3000:
        trans_cache = {k: v for k, v in trans_cache.items() if k in active_hashes}

    events = build_public_events(all_items)
    today_bj = run_ts[:10]
    today_count = sum(1 for x in all_items if str(x.get("created") or "").startswith(today_bj))
    frontier_count = sum(1 for x in all_items if x.get("track") == "frontier")
    tips_count = sum(1 for x in all_items if x.get("track") == "tips")
    github_count = sum(1 for x in all_items if x.get("kind") == "github")

    meta = {
        "edition": "web",
        "version": "0.4.0",
        "updated_at": run_ts,
        "site_url": args.site_url.rstrip("/"),
        "counts": {
            "total": len(all_items),
            "today": today_count,
            "added_this_run": fresh_added,
            "frontier": frontier_count,
            "tips": tips_count,
            "github": github_count,
            "events": len(events),
        },
        "health": {
            "ok_sources": ok_sources,
            "total_sources": len(PUBLIC_SOURCES),
            "status": "ok" if ok_sources >= len(PUBLIC_SOURCES) - 3 else "degraded",
        },
        "translation": trans_stats,
        "sources": source_reports,
        "categories": cats,
    }

    feed_payload = {
        "meta": {
            "updated_at": run_ts,
            "edition": "web",
            "version": "0.4.0",
            "total": len(all_items),
            "today": today_count,
        },
        "categories": cats,
        "sources": [
            {
                "id": s["id"],
                "name": s["name"],
                "kind": s["kind"],
                "enabled": 1,
                "status": s["status"],
                "seen": s["seen"],
                "added": s["added"],
                "last_ok": s["last_ok"],
            }
            for s in source_reports
        ],
        "events": events,
        "items": all_items,
    }

    feed_json = json.dumps(feed_payload, ensure_ascii=False, separators=(",", ":"))
    meta_json = json.dumps(meta, ensure_ascii=False, indent=2)

    feed_path.write_text(feed_json, encoding="utf-8")
    meta_path.write_text(meta_json, encoding="utf-8")
    cache_feed_path.write_text(feed_json, encoding="utf-8")
    etag_path.write_text(json.dumps(prev_etags, ensure_ascii=False, indent=2), encoding="utf-8")
    trans_cache_path.write_text(json.dumps(trans_cache, ensure_ascii=False), encoding="utf-8")

    generate_seo_artifacts(out_dir, args.site_url, all_items, meta)

    run_report = {
        "status": "ok",
        "ts": run_ts,
        "total_items": len(all_items),
        "today_items": today_count,
        "added_this_run": fresh_added,
        "events": len(events),
        "ok_sources": ok_sources,
        "total_sources": len(PUBLIC_SOURCES),
        "translation": trans_stats,
        "feed_bytes": len(feed_json.encode("utf-8")),
        "sources": source_reports,
    }
    (out_dir / "run-report.json").write_text(
        json.dumps(run_report, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(json.dumps({k: v for k, v in run_report.items() if k != "sources"}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
