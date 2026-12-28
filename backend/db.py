import os, sqlite3, json
from pathlib import Path
from datetime import datetime, timedelta, timezone
from contextlib import contextmanager
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[1]
load_dotenv(ROOT / ".env", interpolate=False)
DATA = (ROOT / os.getenv("SF_DATA", "data")).resolve()
DB = DATA / "signalflow.sqlite3"
BJ = timezone(timedelta(hours=8))


def now():
    return datetime.now(BJ).isoformat(timespec="seconds")


def dump(obj):
    return json.dumps(obj, ensure_ascii=False, allow_nan=False)


@contextmanager
def db(write=False):
    c = sqlite3.connect(DB, timeout=20)
    c.row_factory = sqlite3.Row
    try:
        with c:
            if write:
                c.execute("BEGIN IMMEDIATE")
            yield c
    finally:
        c.close()


def rows(c, sql, *args):
    return [dict(r) for r in c.execute(sql, args)]


def one(c, sql, *args):
    r = c.execute(sql, args).fetchone()
    return dict(r) if r else {}


cats = [
    "AI一手资讯",
    "AI Agent与自动化",
    "AI编程与Vibe Coding",
    "GitHub开源项目",
    "高质量技术长帖",
    "AI研究及论文",
    "独立开发者与创业",
    "商业分析与赚钱案例",
    "AI工具及使用技巧",
    "全球AI活动与机会",
    "海外工作与自由职业",
    "个人成长与学习方法",
    "财务会计与数据分析",
    "其他自定义分类",
]
defaults = dict(
    weights=[20, 20, 20, 15, 15, 5, 5],
    include="AI,agent,automation,LLM,开源,accounting,自动化,developer",
    exclude="",
    focus="",
    custom=[],
    limit=3,
    learn=True,
)


def get(c, key="prefs", fallback=defaults):
    r = one(c, "select value from settings where key=?", key)
    return json.loads(r["value"]) if r else json.loads(dump(fallback))


def put(c, key, value):
    c.execute("insert or replace into settings values(?,?)", (key, dump(value)))


def init():
    DATA.mkdir(parents=True, exist_ok=True)
    with db() as c:
        if c.execute("pragma user_version").fetchone()[0] == 4:
            # Snapshot the old schema locally before any additive 0.3 migration.
            from .backup import copy

            stamp = datetime.now(BJ).strftime("%Y%m%d-%H%M%S-%f")
            copy(DB, DATA / "backups" / ("before-v5-" + stamp + ".sqlite3"))
        c.execute("pragma journal_mode=WAL")
        for f in sorted((ROOT / "backend/migrations").glob("*.sql")):
            v = int(f.stem)
            if v > c.execute("pragma user_version").fetchone()[0]:
                c.executescript(
                    f"BEGIN;\n{f.read_text('utf8')}\nPRAGMA user_version={v};\nCOMMIT;"
                )
        from .collectors import seed

        c.executemany(
            "insert or ignore into sources(name,kind,config,enabled,status) values(?,?,?,?,?)",
            seed(),
        )
        if not get(c, "started", {}):
            put(c, "started", now())
