"""Paper-to-X analysis and infographic studio endpoints (local-first, zero paid APIs)."""

from __future__ import annotations

import json
import re
from typing import Literal
from urllib.parse import quote

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field

from .collectors import feed, plain
from .db import db, now, one, rows, dump
from .net import Limited, fetch
from .pipeline import ingest
from .reports import update as update_reports
from .translate import TranslateRequest, is_mostly_chinese, translate_batch

router = APIRouter(prefix="/api/papers")

ARXIV_ID_RE = re.compile(
    r"(?:arxiv\.org/(?:abs|pdf|html)/)?(\d{4}\.\d{4,5}(?:v\d+)?)", re.IGNORECASE
)

ARXIV_PRESETS = {
    "cs.AI": ("arXiv · AI 综合", "cat:cs.AI"),
    "cs.CL": ("arXiv · 大模型与 NLP", "cat:cs.CL"),
    "cs.LG": ("arXiv · 机器学习", "cat:cs.LG"),
    "cs.CV": ("arXiv · 多模态与视觉", "cat:cs.CV"),
    "cs.HC": ("arXiv · 人机交互与效率", "cat:cs.HC"),
    "agent": ("arXiv · AI Agent 专题", "all:agent AND (cat:cs.AI OR cat:cs.CL)"),
    "reasoning": ("arXiv · 推理与思考链", "all:reasoning AND (cat:cs.AI OR cat:cs.CL)"),
}

RESEARCH_SOURCES = {
    "arXiv",
    "DeepMind",
    "Microsoft Research",
    "Hugging Face",
    "OpenAI",
    "Lil'Log",
}

METRIC_RE = re.compile(
    r"(?:\b\d+(?:\.\d+)?\s*(?:%|percent|x|×|times|fold|B|M|K|ms|s|GB|TB|tokens?|params?|parameters|layers|benchmarks?|tasks?|datasets?|models?)\b|\b(?:SOTA|state-of-the-art|outperforms?|beats?|improves?\s+by|reduces?\s+by|up\s+to\s+\d+(?:\.\d+)?)\b)",
    re.IGNORECASE,
)

CONTRAST_RE = re.compile(
    r"\b(however|surprisingly|contrary|fails?|fail(?:ure|ing)|myth|illusion|hidden|forgotten|without|instead\s+of|rethink(?:ing)?|beyond|challenge|gap|overlook|unexpected|paradox|pitfall|limit(?:ation)?s?|unlearn|hallucinat|vs\.?|versus)\b",
    re.IGNORECASE,
)

HOT_TOPIC_RE = re.compile(
    r"\b(agent(?:ic|s)?|llm|reasoning|chain-of-thought|cot|prompt|coding|code|memory|rag|benchmark|eval(?:uation)?|rl|reinforcement|multimodal|world\s+model|safety|alignment|unlearn|scaling|context|token|open-source|tutor|workflow|tool-use|distill|quantiz)\b",
    re.IGNORECASE,
)

METHOD_CUES = re.compile(
    r"\b(we\s+(?:propose|introduce|present|design|develop|build|train)|our\s+(?:method|framework|approach|system|model|architecture|pipeline)|by\s+combining|consists\s+of|algorithm|framework|architecture|mechanism)\b",
    re.IGNORECASE,
)

RESULT_CUES = re.compile(
    r"\b(experiment|evaluat|result|achiev|outperform|improv|reduc|benchmark|dataset|accuracy|f1|latency|speedup|demonstrat|show\s+that|find\s+that|reveals?|confirm|\d+(?:\.\d+)?%|\d+(?:\.\d+)?x)\b",
    re.IGNORECASE,
)

PROBLEM_CUES = re.compile(
    r"\b(however|challenge|limit|struggle|difficult|bottleneck|problem|fail|costly|expensive|remain|existing|prior\s+work|current|despite|although|while|often|rarely)\b",
    re.IGNORECASE,
)


def extract_arxiv_id(url: str) -> str:
    m = ARXIV_ID_RE.search(url or "")
    return m.group(1) if m else ""


def arxiv_pdf_url(arxiv_id: str) -> str:
    if not arxiv_id:
        return ""
    return f"https://arxiv.org/pdf/{arxiv_id}"


def is_paper_row(row: dict) -> bool:
    url = (row.get("url") or "").lower()
    kind = (row.get("kind") or "").lower()
    category = row.get("category") or ""
    source = row.get("source") or ""
    text = f"{row.get('title', '')} {row.get('summary', '')} {row.get('tags', '')}".lower()
    if kind == "arxiv" or "arxiv.org/" in url:
        return True
    if "论文" in category or "research" in category.lower():
        return True
    if source in RESEARCH_SOURCES:
        if any(
            k in text
            for k in (
                "paper",
                "arxiv",
                "study",
                "research",
                "benchmark",
                "model",
                "evaluating",
                "dataset",
                "experiment",
                "neurips",
                "icml",
                "iclr",
                "acl",
                "cvpr",
                "论文",
                "研究",
            )
        ):
            return True
    return False


def score_x_potential(row: dict) -> tuple[int, list[dict]]:
    """Deterministic, explainable X-virality score (0-100) for a paper candidate."""
    title = row.get("title") or ""
    summary = row.get("summary") or ""
    tags = row.get("tags") or ""
    combined = f"{title}. {summary} {tags}"
    arxiv_id = extract_arxiv_id(row.get("url") or "")
    source = row.get("source") or ""

    score = 28
    signals: list[dict] = []

    if arxiv_id or row.get("kind") == "arxiv":
        score += 20
        signals.append({"key": "arxiv", "zh": "arXiv 一手论文", "en": "Primary arXiv"})
    elif source in ("DeepMind", "Microsoft Research", "OpenAI", "Hugging Face", "Lil'Log"):
        score += 18
        signals.append({"key": "lab", "zh": f"{source} 研究院", "en": f"{source} Lab"})

    metrics = METRIC_RE.findall(combined)
    if metrics:
        score += min(18, 10 + 4 * min(2, len(metrics)))
        signals.append({"key": "metrics", "zh": "含量化数据", "en": "Quant metrics"})

    contrasts = CONTRAST_RE.findall(combined)
    if contrasts:
        score += min(16, 10 + 3 * min(2, len(contrasts)))
        signals.append({"key": "contrast", "zh": "反常识切入", "en": "Counter-intuitive"})

    topics = list(dict.fromkeys(m.lower() for m in HOT_TOPIC_RE.findall(combined)))
    if topics:
        score += min(14, 7 + 3 * min(2, len(topics)))
        signals.append({"key": "hot", "zh": "热门 AI 赛道", "en": "Hot AI topic"})

    base_score = int(row.get("score") or 0)
    if base_score >= 65:
        score += 8
    elif base_score >= 55:
        score += 4

    if len(summary.strip()) >= 220:
        score += 5
        signals.append({"key": "rich", "zh": "摘要完整", "en": "Rich abstract"})
    elif len(summary.strip()) < 60:
        score -= 10

    final = max(15, min(98, score))
    return final, signals


def _paper_summary_row(row: dict, saved_ids: set[int]) -> dict:
    arxiv_id = extract_arxiv_id(row.get("url") or "")
    x_score, signals = score_x_potential(row)
    return {
        "id": row["id"],
        "title": row["title"],
        "summary": row["summary"] or "",
        "author": row["author"] or "",
        "source": row["source"],
        "kind": row["kind"],
        "category": row["category"],
        "tags": row["tags"] or "",
        "url": row["url"],
        "arxiv_id": arxiv_id,
        "pdf_url": arxiv_pdf_url(arxiv_id),
        "published": row["published"] or "",
        "created": row["created"] or "",
        "score": row["score"] or 0,
        "saved": int(row["saved"] or 0),
        "state": row["state"] or "inbox",
        "x_potential": x_score,
        "signals": signals,
        "has_studio": row["id"] in saved_ids,
    }


@router.get("/list")
def list_papers(
    scope: Literal["all", "arxiv", "labs", "saved"] = "all",
    sort: Literal["viral", "score", "latest"] = "viral",
    q: str = Query("", max_length=120),
    offset: int = Query(0, ge=0),
    limit: int = Query(40, ge=1, le=100),
):
    with db() as c:
        c.execute("begin")
        all_rows = rows(
            c,
            """
            select id, url, title, summary, author, source, kind, published,
                   created, category, tags, score, saved, state
            from items
            where state != 'archived'
            order by id desc
            """,
        )
        saved_ids = {
            r["item"]
            for r in rows(
                c, "select distinct item from analyses where mode='paper_studio'"
            )
        }

    candidates = [r for r in all_rows if is_paper_row(r)]
    counts = {
        "all": len(candidates),
        "arxiv": sum(1 for r in candidates if r["kind"] == "arxiv" or "arxiv.org/" in (r["url"] or "").lower()),
        "labs": sum(
            1
            for r in candidates
            if r["kind"] != "arxiv" and "arxiv.org/" not in (r["url"] or "").lower()
        ),
        "saved": sum(1 for r in candidates if r["saved"] or r["id"] in saved_ids),
    }

    needle = q.strip().lower()
    filtered = []
    for r in candidates:
        is_arx = r["kind"] == "arxiv" or "arxiv.org/" in (r["url"] or "").lower()
        if scope == "arxiv" and not is_arx:
            continue
        if scope == "labs" and is_arx:
            continue
        if scope == "saved" and not (r["saved"] or r["id"] in saved_ids):
            continue
        if needle:
            hay = f"{r['title']} {r['summary']} {r['author']} {r['source']} {r['tags']} {r['url']}".lower()
            if needle not in hay:
                continue
        filtered.append(_paper_summary_row(r, saved_ids))

    if sort == "score":
        filtered.sort(key=lambda x: (x["score"], x["x_potential"], x["id"]), reverse=True)
    elif sort == "latest":
        filtered.sort(key=lambda x: (x["published"] or x["created"], x["id"]), reverse=True)
    else:
        filtered.sort(
            key=lambda x: (x["x_potential"], x["score"], x["published"] or x["created"]),
            reverse=True,
        )

    return {
        "counts": counts,
        "presets": [
            {"key": k, "label": v[0], "query": v[1]} for k, v in ARXIV_PRESETS.items()
        ],
        "total": len(filtered),
        "offset": offset,
        "limit": limit,
        "items": filtered[offset : offset + limit],
    }


class FetchPapersRequest(BaseModel):
    preset: str = Field("", max_length=40)
    arxiv_input: str = Field("", max_length=300)
    max_results: int = Field(10, ge=1, le=15)


@router.post("/fetch")
def fetch_papers(body: FetchPapersRequest):
    """Fetch fresh arXiv papers by preset track or exact arXiv URL/ID and ingest into SignalFlow DB."""
    raw_input = body.arxiv_input.strip()
    source_label = "arXiv"
    if raw_input:
        aid = extract_arxiv_id(raw_input)
        if aid:
            api_url = f"https://export.arxiv.org/api/query?id_list={quote(aid)}"
        else:
            query_str = raw_input if ":" in raw_input else f"all:{raw_input}"
            api_url = (
                "https://export.arxiv.org/api/query?search_query="
                + quote(query_str, safe=":()")
                + f"&sortBy=submittedDate&sortOrder=descending&max_results={body.max_results}"
            )
    else:
        preset_key = body.preset if body.preset in ARXIV_PRESETS else "cs.AI"
        _, query_str = ARXIV_PRESETS[preset_key]
        api_url = (
            "https://export.arxiv.org/api/query?search_query="
            + quote(query_str, safe=":()")
            + f"&sortBy=submittedDate&sortOrder=descending&max_results={body.max_results}"
        )

    try:
        data, _, _, _ = fetch(api_url, None, True)
    except Limited as ex:
        raise HTTPException(429, f"arXiv 限流，请稍后再试 / arXiv rate limited ({ex})")
    except Exception as ex:
        raise HTTPException(502, f"抓取 arXiv 失败 / Failed to reach arXiv: {str(ex)[:120]}")

    entries = list(feed(data, api_url))
    if not entries:
        raise ValueError("未找到匹配的 arXiv 论文 / No matching arXiv papers found")

    batch = []
    for entry in entries:
        if not entry.get("url") or not plain(entry.get("title")):
            continue
        item = dict(entry)
        item["source"] = source_label
        item["kind"] = "arxiv"
        item["official"] = False
        batch.append(item)

    if not batch:
        raise ValueError("解析到的论文缺少有效链接 / No valid arXiv entries parsed")

    with db(True) as c:
        added_ids = ingest(c, batch)
        if added_ids:
            update_reports(c)
        matched = []
        for item in batch:
            row = one(c, "select * from items where url=?", item["url"])
            if row:
                matched.append(row)
        saved_ids = {
            r["item"]
            for r in rows(
                c, "select distinct item from analyses where mode='paper_studio'"
            )
        }

    return {
        "fetched": len(batch),
        "added": len(added_ids),
        "added_ids": added_ids,
        "items": [_paper_summary_row(r, saved_ids) for r in matched],
    }


def _split_sentences(text: str) -> list[str]:
    clean = " ".join((text or "").split())
    if not clean:
        return []
    parts = re.split(r"(?<=[.!?。！？])\s+(?=[A-Z0-9\u4e00-\u9fff\"'(])", clean)
    return [p.strip() for p in parts if len(p.strip()) >= 18]


STOP_WORDS = {
    "of", "the", "a", "an", "in", "on", "to", "for", "with", "and", "or",
    "by", "at", "from", "as", "is", "are", "was", "were", "be", "that",
    "this", "these", "those", "than", "over", "into", "their", "its", "our",
}

AI_TERM_FIXES = [
    (re.compile(r"法学硕士\s*[（(]?\s*LLM\s*[)）]?", re.I), "大模型（LLM）"),
    (re.compile(r"法学硕士"), "大模型"),
    (re.compile(r"书面\s*(?:Transformer|变压器)"), "代码生成的 Transformer"),
    (re.compile(r"变压器"), "Transformer"),
    (re.compile(r"大型语言模型\s*[（(]LLM[)）]"), "大模型（LLM）"),
    (re.compile(r"思维链\s*[（(]CoT[)）]"), "思维链（CoT）"),
    (re.compile(r"代币"), "Token"),
    (re.compile(r"即时工程"), "Prompt 工程"),
    (re.compile(r"微调法学硕士"), "微调大模型"),
    (re.compile(r"代理框架"), "Agent 框架"),
    (re.compile(r"智能代理"), "AI Agent"),
    (re.compile(r"取消学习"), "遗忘学习（Unlearning）"),
]


def _polish_ai_zh(text: str) -> str:
    s = (text or "").strip()
    if not s:
        return s
    for pat, repl in AI_TERM_FIXES:
        s = pat.sub(repl, s)
    return re.sub(r"\s{2,}", " ", s).strip()


def _clip_smart(text: str, n: int) -> str:
    """Clip cleanly at Chinese/English clause boundaries when possible."""
    s = " ".join((text or "").split())
    if len(s) <= n:
        return s
    cut = s[:n]
    for sep in ("。", "！", "？", "；", "，", ". ", "; ", ", "):
        pos = cut.rfind(sep)
        if pos >= int(n * 0.58):
            return cut[: pos + (1 if sep in ("。", "！", "？") else 0)].rstrip("，；, ") + ("" if sep in ("。", "！", "？") else "…")
    return cut[: n - 1].rstrip("，。；,; ") + "…"


def _extract_stat_chips(title: str, summary: str, zh_summary: str, source: str, arxiv_id: str) -> list[dict]:
    """Extract up to 3 high-signal numeric/metric chips from the paper."""
    chips: list[dict] = []
    seen_vals: set[str] = set()
    text = f"{title}. {summary}"

    def clean_ctx(raw: str) -> str:
        words = [w for w in re.findall(r"[A-Za-z][A-Za-z0-9-]{1,16}", raw or "") if w.lower() not in STOP_WORDS]
        return " ".join(words[:2])

    patterns = [
        (re.compile(r"(\d+(?:\.\d+)?%)\s+([a-zA-Z0-9 -]{0,28})", re.I), "实测指标"),
        (re.compile(r"(\d+(?:\.\d+)?[x×])\s+([a-zA-Z0-9 -]{0,28})", re.I), "效率倍率"),
        (re.compile(r"(\d+(?:\.\d+)?\s*(?:B|M|K)\+?)\s+([a-zA-Z0-9 -]{0,24})", re.I), "参数/规模"),
        (re.compile(r"(\d{2,5})\s+(benchmarks?|datasets?|tasks?|models?|cities|languages?|papers?|prompts?|agents?|users?|samples?)", re.I), "实验规模"),
    ]
    for pat, default_label in patterns:
        for m in pat.finditer(text):
            val = m.group(1).strip()
            ctx = clean_ctx(m.group(2))
            if val in seen_vals:
                continue
            seen_vals.add(val)
            chips.append({"value": val[:14], "label": f"{default_label} · {ctx[:16]}" if ctx else default_label})
            if len(chips) >= 3:
                break
        if len(chips) >= 3:
            break

    # Fallbacks based on real metadata (never fabricate numbers!)
    if len(chips) < 3:
        if arxiv_id:
            chips.append({"value": f"arXiv:{arxiv_id.split('v')[0]}", "label": "一手论文编号"})
        else:
            chips.append({"value": source[:14], "label": "一手研究来源"})
    if len(chips) < 3:
        word_count = len(re.findall(r"\w+", summary))
        chips.append({"value": f"{word_count} 词" if word_count else "速读版", "label": "原文摘要信息量"})
    if len(chips) < 3:
        has_contrast = bool(CONTRAST_RE.search(text))
        chips.append({"value": "反常识" if has_contrast else "前沿机制", "label": "X 传播切入角"})
    return chips[:3]


def _translate_safe(texts: list[str]) -> dict[str, str]:
    valid = [t.strip() for t in texts if t and t.strip()]
    if not valid:
        return {}
    try:
        res = translate_batch(TranslateRequest(texts=valid[:40]))
        return res.get("translations", {})
    except Exception:
        return {t: t for t in valid}


def _enrich_arxiv_if_needed(c, row: dict) -> dict:
    """If an arXiv item has a short/empty summary, enrich it from export.arxiv.org."""
    aid = extract_arxiv_id(row.get("url") or "")
    if not aid or len((row.get("summary") or "").strip()) >= 260:
        return row
    try:
        api_url = f"https://export.arxiv.org/api/query?id_list={quote(aid)}"
        data, _, _, _ = fetch(api_url, None, True)
        entries = list(feed(data, api_url))
        if entries:
            e = entries[0]
            new_sum = plain(e.get("summary") or "", 2800)
            new_author = plain(e.get("author") or "", 120) or row["author"]
            if len(new_sum) > len(row.get("summary") or ""):
                c.execute(
                    "update items set summary=?, author=?, updated=? where id=?",
                    (new_sum, new_author, now(), row["id"]),
                )
                row = dict(row)
                row["summary"] = new_sum
                row["author"] = new_author
    except Exception:
        pass
    return row


def _build_studio_payload(row: dict) -> dict:
    title = (row.get("title") or "").strip()
    summary = (row.get("summary") or "").strip()
    source = row.get("source") or "arXiv"
    author = (row.get("author") or "").strip()
    published = (row.get("published") or row.get("created") or "")[:10]
    url = row.get("url") or ""
    arxiv_id = extract_arxiv_id(url)
    x_score, signals = score_x_potential(row)

    sentences = _split_sentences(summary)
    # Classify sentences into Problem, Method, Evidence, Takeaway buckets
    prob_sents = [s for s in sentences if PROBLEM_CUES.search(s)]
    meth_sents = [s for s in sentences if METHOD_CUES.search(s)]
    res_sents = [s for s in sentences if RESULT_CUES.search(s)]

    used: set[str] = set()

    def pick(bucket: list[str], fallback_idx: int, fallback_text: str) -> str:
        for s in bucket:
            if s not in used:
                used.add(s)
                return s
        if 0 <= fallback_idx < len(sentences) and sentences[fallback_idx] not in used:
            used.add(sentences[fallback_idx])
            return sentences[fallback_idx]
        for s in sentences:
            if s not in used:
                used.add(s)
                return s
        return fallback_text

    en_problem = pick(
        prob_sents,
        0,
        f"Current AI workflows face hidden bottlenecks highlighted in {title}.",
    )
    en_method = pick(
        meth_sents,
        1,
        f"The authors introduce a structured framework detailed in this {source} study.",
    )
    en_evidence = pick(
        res_sents,
        len(sentences) - 1 if sentences else 0,
        "Check the original paper figures and tables for full benchmark comparisons.",
    )
    en_extra = pick(
        res_sents[1:] + meth_sents[1:],
        2,
        "Focus on how this mechanism translates into real-world prompting, evals, or agent architecture.",
    )

    # Batch translate title, full summary, and the 4 extracted highlights in 1 fast cached call
    to_translate = [title, summary, en_problem, en_method, en_evidence, en_extra]
    tr = _translate_safe(to_translate)

    zh_title = _polish_ai_zh(tr.get(title, title))
    zh_summary = _polish_ai_zh(tr.get(summary, summary)) if summary else "暂无原文摘要，建议点击右上角打开原论文核对核心图表与实验数据。"
    zh_problem = _polish_ai_zh(tr.get(en_problem, en_problem))
    zh_method = _polish_ai_zh(tr.get(en_method, en_method))
    zh_evidence = _polish_ai_zh(tr.get(en_evidence, en_evidence))
    zh_extra = _polish_ai_zh(tr.get(en_extra, en_extra))

    clip = _clip_smart

    stat_chips = _extract_stat_chips(title, summary, zh_summary, source, arxiv_id)

    # Distinct concise hook for infographic subtitle (avoid duplicating Card 01 verbatim)
    hook_source = zh_method if zh_method and zh_method != zh_problem else zh_evidence
    hook_zh = f"核心看点：{clip(hook_source, 66)}"
    if not hook_source or is_mostly_chinese(hook_zh) is False:
        hook_zh = clip(zh_summary, 76)

    takeaway_zh = (
        f"实操启发：{clip(zh_extra, 58)}"
        if zh_extra and zh_extra != zh_evidence
        else "延伸观察：结合原论文图表核对实验边界，提炼 1 条可直接复用到自身 AI 工作流的动作。"
    )

    sections = [
        {
            "tag": "01 · 痛点与背景",
            "title": "为什么旧做法会失效",
            "body": clip(zh_problem, 125),
        },
        {
            "tag": "02 · 核心机制",
            "title": "这篇论文怎么破局",
            "body": clip(zh_method, 125),
        },
        {
            "tag": "03 · 实验证据",
            "title": "关键数据与验证结果",
            "body": clip(zh_evidence, 125),
        },
        {
            "tag": "04 · 实操启发",
            "title": "对 AI 工作流的启示",
            "body": clip(zh_extra, 125),
        },
    ]

    citation = f"来源：{source}" + (f" · arXiv:{arxiv_id}" if arxiv_id else "") + (f" · {published}" if published else "")

    card = {
        "eyebrow": f"{source.upper()} · PAPER BREAKDOWN",
        "title": clip(zh_title, 44),
        "subtitle": hook_zh,
        "handle": "@Jofeie",
        "stats": stat_chips,
        "sections": sections,
        "takeaway": clip(takeaway_zh, 92),
        "citation": citation,
        "theme": "dark-tech",
        "ratio": "16:9",
    }

    # 3 Ready-to-edit X Post Drafts (high density, zero AI translationese, never auto-published)
    short_post = "\n".join(
        [
            f"刚扒完 {source} 这篇新研究，结论很值得存下来：",
            "",
            f"《{clip(zh_title, 40)}》",
            "",
            f"一句话看懂：{clip(zh_method, 76)}",
            "",
            f"核心发现：",
            f"1）{clip(zh_problem, 68)}",
            f"2）{clip(zh_evidence, 72)}",
            f"3）{clip(zh_extra, 68)}",
            "",
            "我把整篇论文浓缩成了下面这张一图看懂卡片，方便直接收藏复盘。",
            "",
            "你在实际用 AI 时遇到过类似问题吗？评论区聊聊 👇",
            f"原论文：{url}",
        ]
    )

    contrast_post = "\n".join(
        [
            f"很多人以为的老办法，刚被 {source} 的新论文打脸了。",
            "",
            f"过去直觉：{clip(zh_problem, 72)}",
            f"论文实测：{clip(zh_evidence, 76)}",
            "",
            f"真正拉开差距的关键机制：",
            f"→ {clip(zh_method, 82)}",
            "",
            "核心拆解都在配图里，建议先书签收藏，做 Agent / Prompt 调优时翻出来对照。",
            "",
            f"原论文链接：{url}",
        ]
    )

    thread_post = "\n".join(
        [
            f"【长文 / Thread 拆解大纲】{clip(zh_title, 42)}",
            "",
            "1/ 钩子首帖（配 16:9 总览信息图）",
            f"- 抛出核心反常识：{clip(zh_problem, 70)}",
            f"- 亮出研究背书：{citation}",
            "",
            "2/ 核心原理（配架构拆解图）",
            f"- 拆解方法论：{clip(zh_method, 110)}",
            "",
            "3/ 数据实锤（配指标对比卡）",
            f"- 关键证据：{clip(zh_evidence, 110)}",
            "",
            "4/ 落地动作与互动收尾",
            f"- 实操启发：{clip(zh_extra, 100)}",
            f"- 文末附原论文：{url}",
        ]
    )

    # 3 AI Image Generation Prompts (for Nano Banana / Gemini Image / Midjourney)
    prompt_whiteboard = (
        f"Create a clean, ultra-crisp Chinese hand-drawn whiteboard explainer infographic (16:9 landscape) summarizing the AI research paper '{card['title']}'. "
        f"Style: warm off-white dotted grid notebook background, crisp dark charcoal marker typography, emerald green and amber highlighter accents, clean hand-sketched arrows and diagrams, zero clutter. "
        f"Layout: Top header with bold Chinese title '{card['title']}' and subtitle '{card['subtitle']}'. "
        f"Middle 4 structured sketch boxes connected by directional arrows: "
        f"(1) 痛点背景: {sections[0]['body'][:48]}; "
        f"(2) 核心机制: {sections[1]['body'][:48]}; "
        f"(3) 实验证据: {sections[2]['body'][:48]}; "
        f"(4) 实操启发: {sections[3]['body'][:48]}. "
        f"Bottom highlight bar with citation '{citation}' and small corner tag '@Jofeie'. High legibility, editorial tech creator aesthetic."
    )

    prompt_editorial = (
        f"Design a Swiss editorial minimalist data poster (4:5 vertical portrait) in Chinese explaining the AI paper '{card['title']}'. "
        f"Style: warm cream archival paper (#F7F4EE), bold ink black typography (#141619), burnt terracotta accent (#D95D39), thin hairline 1px grid rules, generous whitespace, Economist / Monocle magazine infographic feel. "
        f"Include 3 bold metric callout badges at the top ({', '.join(c['value'] + ' ' + c['label'] for c in stat_chips)}), "
        f"a crisp 2x2 visual breakdown grid showing Problem, Mechanism, Evidence, and Takeaway in concise Chinese text, "
        f"and a sleek footer reading '{citation} · @Jofeie'. Crisp vector-like clarity, no blurry tiny text."
    )

    prompt_darktech = (
        f"Generate a sleek dark-mode technical architecture infographic (16:9 widescreen) in Chinese for the AI paper '{card['title']}'. "
        f"Style: deep obsidian slate background (#0B0F14), subtle geometric grid lines, glowing mint-teal (#5CE1B8) and warm gold (#F0B866) accents, glassmorphic cards with crisp 1px borders. "
        f"Top section: bold Chinese headline '{card['title']}' with source badge '{source}'. "
        f"Center visual: clean left-to-right 4-stage pipeline diagram illustrating: "
        f"[01 痛点] -> [02 核心机制] -> [03 关键数据] -> [04 实操落地], with concise Chinese labels and visual icons. "
        f"Bottom takeaway banner summarizing '{card['takeaway'][:55]}' and subtle credit '@Jofeie'."
    )

    return {
        "paper": {
            "id": row["id"],
            "title": title,
            "zh_title": zh_title,
            "summary": summary,
            "zh_summary": zh_summary,
            "author": author,
            "source": source,
            "kind": row.get("kind") or "",
            "category": row.get("category") or "",
            "tags": row.get("tags") or "",
            "url": url,
            "arxiv_id": arxiv_id,
            "pdf_url": arxiv_pdf_url(arxiv_id),
            "published": published,
            "score": row.get("score") or 0,
            "x_potential": x_score,
            "signals": signals,
        },
        "card": card,
        "drafts": {
            "short": short_post,
            "contrast": contrast_post,
            "thread": thread_post,
        },
        "image_prompts": [
            {
                "id": "whiteboard",
                "name": "手绘白板信息图",
                "en_name": "Whiteboard Explainer",
                "ratio": "16:9",
                "prompt": prompt_whiteboard,
            },
            {
                "id": "editorial",
                "name": "瑞士杂志风海报",
                "en_name": "Editorial Poster",
                "ratio": "4:5",
                "prompt": prompt_editorial,
            },
            {
                "id": "darktech",
                "name": "暗黑科技架构图",
                "en_name": "Dark Tech Architecture",
                "ratio": "16:9",
                "prompt": prompt_darktech,
            },
        ],
        "saved_at": "",
    }


@router.post("/{item_id}/analyze")
def analyze_paper(item_id: int, refresh: bool = False):
    if not 0 < item_id < 2**63:
        raise HTTPException(404)
    with db(True) as c:
        row = one(c, "select * from items where id=?", item_id)
        if not row:
            raise HTTPException(404, "论文条目不存在 / Paper not found")
        if not refresh:
            saved = one(
                c,
                "select ts, output from analyses where item=? and mode='paper_studio' order by rowid desc limit 1",
                item_id,
            )
            if saved:
                try:
                    payload = json.loads(saved["output"])
                    payload["saved_at"] = saved["ts"]
                    return payload
                except Exception:
                    pass
        row = _enrich_arxiv_if_needed(c, row)
    return _build_studio_payload(row)


class SaveStudioRequest(BaseModel):
    card: dict
    drafts: dict
    image_prompts: list[dict] = Field(default_factory=list)
    paper: dict = Field(default_factory=dict)


@router.post("/{item_id}/save")
def save_studio(item_id: int, body: SaveStudioRequest):
    if not 0 < item_id < 2**63:
        raise HTTPException(404)
    ts = now()
    payload = body.model_dump()
    payload["saved_at"] = ts
    serialized = dump(payload)
    if len(serialized) > 80000:
        raise ValueError("保存内容过大 / Studio payload too large")
    with db(True) as c:
        if not one(c, "select id from items where id=?", item_id):
            raise HTTPException(404)
        c.execute(
            "delete from analyses where item=? and mode='paper_studio'",
            (item_id,),
        )
        c.execute(
            "insert into analyses values(?,?,?,?,?)",
            (item_id, ts, "paper_studio", "local · paper studio", serialized),
        )
    return {"saved": True, "saved_at": ts}
