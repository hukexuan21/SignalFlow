"""Local Chinese translation helper with isolated SQLite cache."""

from __future__ import annotations

import hashlib
import json
import re
import sqlite3
import threading
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager

from fastapi import APIRouter
from pydantic import BaseModel, Field

from . import db as storage

router = APIRouter()
_init_lock = threading.Lock()
_initialized_paths: set[str] = set()


def _cache_path():
    return storage.DATA / "translations-cache.sqlite3"


@contextmanager
def _cache_db(write: bool = False):
    path = _cache_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    key = str(path.resolve())
    if key not in _initialized_paths:
        with _init_lock:
            if key not in _initialized_paths:
                c0 = sqlite3.connect(path, timeout=15)
                try:
                    c0.execute("pragma journal_mode=WAL")
                    c0.execute(
                        """
                        CREATE TABLE IF NOT EXISTS translations (
                            hash TEXT PRIMARY KEY,
                            source_text TEXT NOT NULL,
                            zh_text TEXT NOT NULL,
                            provider TEXT NOT NULL,
                            created TEXT NOT NULL
                        )
                        """
                    )
                    c0.commit()
                finally:
                    c0.close()
                _initialized_paths.add(key)
    conn = sqlite3.connect(path, timeout=15)
    try:
        with conn:
            if write:
                conn.execute("BEGIN IMMEDIATE")
            yield conn
    finally:
        conn.close()


def _hash_text(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def is_mostly_chinese(text: str) -> bool:
    s = (text or "").strip()
    if not s:
        return True
    if re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", s):
        return True
    if re.fullmatch(r"https?://\S+", s):
        return True
    ascii_letters = sum(1 for ch in s if ("a" <= ch <= "z") or ("A" <= ch <= "Z"))
    if ascii_letters < 3:
        return True
    cjk = sum(1 for ch in s if "\u4e00" <= ch <= "\u9fff")
    return cjk >= 4 and (cjk / max(1, cjk + ascii_letters)) >= 0.35


def _chunk_text(text: str, limit: int) -> list[str]:
    if len(text) <= limit:
        return [text]
    chunks: list[str] = []
    for para in text.split("\n"):
        if len(para) <= limit:
            if chunks and len(chunks[-1]) + 1 + len(para) <= limit:
                chunks[-1] = chunks[-1] + "\n" + para
            else:
                chunks.append(para)
            continue
        sentences = re.split(r"(?<=[.!?。！？])\s+", para)
        cur = ""
        for sent in sentences:
            if len(sent) > limit:
                if cur:
                    chunks.append(cur)
                    cur = ""
                for i in range(0, len(sent), limit):
                    chunks.append(sent[i : i + limit])
            elif not cur:
                cur = sent
            elif len(cur) + 1 + len(sent) <= limit:
                cur = cur + " " + sent
            else:
                chunks.append(cur)
                cur = sent
        if cur:
            chunks.append(cur)
    return [c for c in chunks if c]


def _translate_google(text: str) -> str:
    parts: list[str] = []
    for chunk in _chunk_text(text, 1200):
        qs = urllib.parse.urlencode(
            {
                "client": "gtx",
                "sl": "auto",
                "tl": "zh-CN",
                "dt": "t",
                "q": chunk,
            }
        )
        req = urllib.request.Request(
            f"https://translate.googleapis.com/translate_a/single?{qs}",
            headers={"User-Agent": "Mozilla/5.0"},
        )
        with urllib.request.urlopen(req, timeout=10) as resp:
            raw = resp.read(262144).decode("utf-8")
        parsed = json.loads(raw)
        translated = "".join(
            seg[0] for seg in (parsed[0] or []) if seg and isinstance(seg[0], str)
        )
        if not translated.strip():
            raise ValueError("Empty Google translation")
        parts.append(translated)
    return "\n".join(parts)


def _translate_mymemory(text: str) -> str:
    parts: list[str] = []
    for chunk in _chunk_text(text, 420):
        qs = urllib.parse.urlencode({"q": chunk, "langpair": "en|zh-CN"})
        req = urllib.request.Request(
            f"https://api.mymemory.translated.net/get?{qs}",
            headers={"User-Agent": "Mozilla/5.0"},
        )
        with urllib.request.urlopen(req, timeout=10) as resp:
            raw = resp.read(131072).decode("utf-8")
        parsed = json.loads(raw)
        if parsed.get("responseStatus") not in (200, "200"):
            raise ValueError(f"MyMemory status {parsed.get('responseStatus')}")
        translated = (parsed.get("responseData") or {}).get("translatedText", "")
        if not translated.strip():
            raise ValueError("Empty MyMemory translation")
        parts.append(translated)
    return "\n".join(parts)


def _translate_one(text: str) -> tuple[str, str]:
    try:
        return _translate_google(text), "google"
    except Exception:
        return _translate_mymemory(text), "mymemory"


class TranslateRequest(BaseModel):
    texts: list[str] = Field(min_length=1, max_length=40)


@router.post("/api/translate")
def translate_batch(body: TranslateRequest):
    cleaned: list[str] = []
    seen: set[str] = set()
    for raw in body.texts:
        s = (raw or "").strip()
        if not s or len(s) > 6000 or s in seen:
            continue
        seen.add(s)
        cleaned.append(s)

    if not cleaned:
        return {"translations": {}, "cached": 0, "translated": 0, "errors": 0}

    results: dict[str, str] = {}
    to_lookup: list[tuple[str, str]] = []
    for text in cleaned:
        if is_mostly_chinese(text):
            results[text] = text
        else:
            to_lookup.append((text, _hash_text(text)))

    cached_count = 0
    missing: list[tuple[str, str]] = []
    if to_lookup:
        hashes = [h for _, h in to_lookup]
        placeholders = ",".join("?" for _ in hashes)
        with _cache_db() as conn:
            found = dict(
                conn.execute(
                    f"SELECT hash, zh_text FROM translations WHERE hash IN ({placeholders})",
                    hashes,
                ).fetchall()
            )
        for text, h in to_lookup:
            if h in found:
                results[text] = found[h]
                cached_count += 1
            else:
                missing.append((text, h))

    translated_rows: list[tuple[str, str, str, str, str]] = []
    errors = 0
    if missing:
        workers = min(8, len(missing))
        with ThreadPoolExecutor(max_workers=workers) as pool:
            futures = [(text, h, pool.submit(_translate_one, text)) for text, h in missing]
            stamp = storage.now()
            for text, h, fut in futures:
                try:
                    zh_text, provider = fut.result(timeout=20)
                    results[text] = zh_text
                    translated_rows.append((h, text, zh_text, provider, stamp))
                except Exception:
                    errors += 1

    if translated_rows:
        with _cache_db(write=True) as conn:
            conn.executemany(
                "INSERT OR REPLACE INTO translations(hash, source_text, zh_text, provider, created) VALUES(?,?,?,?,?)",
                translated_rows,
            )

    return {
        "translations": results,
        "cached": cached_count,
        "translated": len(translated_rows),
        "errors": errors,
    }
