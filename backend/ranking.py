import math, re, json, hashlib, unicodedata
from datetime import datetime
from .db import BJ, cats, now, dump, rows

VERSION = "rules-1.1"


def norm(x):
    return re.sub(r"[\W_]+", "", unicodedata.normalize("NFKC", x).casefold())


def title_key(s):
    normalized = unicodedata.normalize("NFKC", s).casefold()
    return re.sub(r"[^\w+#.]+", "", normalized).strip(".")


def fingerprint(t, s):
    if len(norm(s)) < 80:
        return ""
    return hashlib.sha256(norm(s).encode()).hexdigest()


def words(s):
    return [v.strip().lower() for v in re.split("[,，\n]", s) if v.strip()]


def hit(w, t):
    return (
        (w in t)
        if not w.isascii()
        else bool(re.search(r"(?<![a-z0-9])" + re.escape(w) + r"(?![a-z0-9])", t))
    )


def classify(t, k, official):
    if k == "github":
        return cats[3]
    if k == "arxiv":
        return cats[5]
    for i, rx in [
        (1, r"agent|自动化|workflow|automation|智能体"),
        (2, r"copilot|coding|cursor|code review|编程"),
        (12, r"accounting|finance|财务|会计"),
        (9, r"hackathon|conference|竞赛"),
        (10, r"freelanc|upwork"),
        (6, r"startup|founder"),
        (7, r"revenue|business|商业"),
        (5, r"research|paper|论文"),
        (11, r"learn|学习"),
        (8, r"tools?|工具"),
    ]:
        if re.search(rx, t):
            return cats[i]
    if official:
        return cats[0] if re.search(r"\b(ai|llm|model|gpt)\b|智能", t) else cats[4]
    return cats[4] if k == "dev" else cats[-1]


def learned(c):
    result = {}
    for x in rows(c, "select category,feedback from items where feedback!='{}'"):
        f = json.loads(x["feedback"])
        v = (1 if f.get("helpful") else -1 if f.get("helpful") is False else 0) + int(
            bool(f.get("used"))
        )
        result[x["category"]] = result.get(x["category"], 0) + v
    return {k: max(-5, min(5, v)) for k, v in result.items()}


def evaluate(r, p, boost=None, repeat=False):
    m = r["info"]
    k = r["kind"]
    body = r["summary"]
    title = r["title"].lower()
    t = " ".join((title, body.lower(), r["tags"].lower()))
    repo = m.get("stars") is not None and k == "github"
    official = m.get("official", False) and k == "rss"
    author = bool(r["author"])
    primary = official or k in ("arxiv", "github")
    hits = [w for w in dict.fromkeys(words(p["include"])) if hit(w, t)]
    focus = [
        w for w in words(p["focus"]) if w in (r["source"] + " " + r["author"]).lower()
    ]
    evidence = re.findall(
        r"https?://|\b\d+(?:\.\d+)?%?|\b(?:dataset|experiment|benchmark|evaluation|results?|measured|github|method)\b|数据|实验|证据",
        body.lower(),
    )
    steps = re.findall(
        r"\b(?:build|install|step|tutorial|how to|guide|using|setup|deploy|run|example|implementation|code|demo|api|framework|library|workflow|cli)\b|步骤|教程|实战|使用",
        t,
    )
    # Numbers without context and repeated tags are weak evidence.
    evidence = list(dict.fromkeys(v for v in evidence if not v[0].isdigit()))
    if re.search(
        r"\d+(?:\.\d+)?\s*(?:%|ms\b|seconds?\b|samples?\b|reports?\b|条|个样本|秒)",
        body,
        re.I,
    ):
        evidence.append("quantity")
    steps = list(dict.fromkeys(steps))
    sales = []
    for pattern, name in [
        (r"limited.time offer|today only|限时优惠|最后机会", "限时 / urgency"),
        (
            r"promo code|discount code|coupon code|\d+\s*%\s*off|优惠码|折扣码|立减",
            "促销 / discount",
        ),
        (
            r"sign up now|buy now|order now|claim your|立即购买|马上注册|扫码领取",
            "引流 / sales",
        ),
        (r"affiliate link|sponsored by|推广链接|付费推广", "广告 / promotion"),
    ]:
        if re.search(pattern, t):
            sales.append(name)
    factors = []

    def add(v, msg):
        w = p["weights"][len(factors)]
        factors.append(
            [
                None if v is None else round(max(0, min(v, 1)) * w, 1),
                w,
                msg if v is not None else "缺失 / Missing",
            ]
        )

    add(
        1
        if official
        else 0.80
        if repo
        else 0.88
        if primary
        else 0.68
        if k == "dev"
        else 0.55
        if k == "hn"
        else 0.45
        if k == "rss"
        else None,
        ("官方订阅 / Publisher feed" if official else "渠道 / Channel") + " · " + k,
    )
    add(
        0.9
        if repo
        else 1
        if primary
        else 0.75
        if author and k == "dev"
        else 0.45
        if author and k != "hn"
        else None,
        ("原始发布渠道 / Direct channel" if primary else "署名 / Byline")
        + " "
        + r["author"]
        + (" · Repository metadata" if repo else ""),
    )
    date = m.get("pushed") if repo else r["published"]
    age = (
        max(
            0, (datetime.now(BJ) - datetime.fromisoformat(date)).total_seconds() / 86400
        )
        if date and date <= now()
        else None
    )
    if repo:
        live = age is not None and age < 45 and not m.get("archived")
        lic = m.get("license") not in (None, "NOASSERTION", "OTHER")
        add(
            # Metadata can support maintenance but cannot prove a working setup.
            0.10
            + 0.25 * live
            + 0.15 * lic
            + 0.15 * bool(m.get("lang"))
            + 0.10 * bool(steps),
            f"仅元数据 / Metadata only · 近期推送 / Active {live} · {m.get('lang') or '—'} · SPDX {m.get('license') or '—'}",
        )
    elif k == "arxiv" or r["category"] == cats[7]:
        add(
            min(1, 0.2 + 0.12 * len(evidence) + 0.12 * len(steps)) if body else None,
            f"方法或数据线索 / Evidence cues ×{len(evidence)}",
        )
    elif official:
        add(
            0.45 + 0.15 * len(steps) + 0.1 * len(evidence) if body else None,
            f"公告细节 / Detail cues ×{len(steps) + len(evidence)}",
        )
    else:
        add(
            0.18 + 0.22 * len(steps) + 0.07 * len(evidence) if body else None,
            "操作线索 / Action cues · " + (", ".join(steps[:5]) or "0"),
        )
    add(
        0.18
        + min(0.52, len(body) / 800)
        + min(0.3, 0.06 * len(evidence) + 0.04 * len(set(words(r["tags"]))))
        if body
        else None,
        f"{len(body)} 字符 / chars · {len(evidence)} 数据线索 / data cues",
    )
    delta = (boost or {}).get(r["category"], 0) if p["learn"] else 0
    add(
        0.22 + 0.3 * len(hits) + 0.4 * bool(focus) + delta * 0.07
        if p["include"] or p["focus"] or delta
        else None,
        "匹配 / Match "
        + (", ".join(hits + focus) or "0")
        + f" · 反馈 / Feedback {delta:+}",
    )
    add(
        2 ** (-age / (30 if repo else 3 if official else 10))
        if age is not None
        else None,
        ("推送 / Push " if repo else "发布 / Published ") + str(date),
    )
    likes = m.get("stars") if repo else m.get("reactions")
    comments = m.get("forks") if repo else m.get("comments")
    add(
        min(1, math.log1p(max(0, likes) + 2 * (comments or 0)) / (10 if repo else 6))
        if likes is not None
        else None,
        ("Stars / Forks " if repo else "反应 / 讨论 · Reactions / Comments ")
        + f"{likes} / {comments}",
    )
    penalties = []
    if sales:
        penalties.append([" · ".join(sales), min(24, len(sales) * 8)])
    for pattern, loss, name in [
        (r"震惊|必看|you won.t believe", 6, "标题党 / Clickbait"),
        (r"夸张承诺|无风险收益|risk.free profit", 8, "营销承诺 / Unqualified claim"),
        (r"颠覆一切|guaranteed|100x faster", 6, "夸大 / Hype"),
        (r"[!！?？]{3,}", 4, "情绪 / Emotion"),
    ]:
        if re.search(pattern, t):
            penalties.append([name, loss])
    if k == "manual":
        penalties.append(["渠道待核 / Unverified channel", 4])
    if repeat:
        penalties.append(["同文异址 / Repost candidate", 4])
    if not evidence and body and (k == "arxiv" or r["category"] == cats[7]):
        penalties.append(["缺乏依据 / No evidence cues", 4])
    if "tutorial" in title and body and len(steps) < 2:
        penalties.append(["步骤不足 / Few steps", 3])
    if (
        len(body) > 280
        and len(re.findall("[a-z]{5,}", title)) > 3
        and not set(re.findall("[a-z]{5,}", title)).intersection(
            re.findall("[a-z]{5,}", body.lower())
        )
    ):
        penalties.append(["标题与摘要词汇不重合 / Low overlap", 3])
    score = round(
        max(0, sum(x[0] or 0 for x in factors) - sum(x[1] for x in penalties))
    )
    conf = round(
        sum(x[1] for x in factors if x[0] is not None)
        * (0.65 + 0.35 * min(1, len(body) / 450))
        * (0.75 if k == "manual" else 1)
    )
    return (
        score,
        conf,
        dump(
            dict(
                factors=factors,
                penalties=penalties,
                version=VERSION,
                promo=bool(sales),
                evidence=evidence[:12],
                actions=steps[:12],
            )
        ),
    )


def rescore(c, r, p, b, repeat=False):
    score, conf, reason = evaluate(r, p, b, repeat)
    if (
        reason != r.get("reasons")
        or score != r.get("score")
        or conf != r.get("confidence")
    ):
        c.execute(
            "update items set score=?,confidence=?,reasons=? where id=?",
            (score, conf, reason, r["id"]),
        )
        c.execute(
            "insert into scores values(?,?,?,?,?,?,?)",
            (r["id"], now(), VERSION, score, conf, reason, dump(p["weights"])),
        )


def rerank(c, p):
    b = learned(c)
    for record in c.execute(
        "select id,title,summary,source,author,kind,category,published,tags,info,score,confidence,reasons from items order by id"
    ):
        r = dict(record)
        r["info"] = json.loads(r["info"])
        rescore(c, r, p, b, r["info"].get("repeat", False))
