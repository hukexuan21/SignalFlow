"""Security, privacy, and localhost-leak scanner for SignalFlow Web Edition dist-web."""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

REQUIRED_FILES = [
    "index.html",
    "signal.svg",
    "og-card.png",
    "robots.txt",
    "sitemap.xml",
    "_redirects",
    "_headers",
    "data/feed.json",
    "data/meta.json",
]

FORBIDDEN_FILES = [
    "recovery.js",
    "signalflow.sqlite3",
    "translations-cache.sqlite3",
    ".env",
]

SECRET_PATTERNS = [
    ("GitHub Classic Token", re.compile(r"\bghp_[A-Za-z0-9]{20,}\b")),
    ("GitHub Fine-Grained Token", re.compile(r"\bgithub_pat_[A-Za-z0-9_]{20,}\b")),
    ("OpenAI/Stripe Secret Key", re.compile(r"\bsk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{24,}\b")),
    ("Google API Key", re.compile(r"\bAIza[0-9A-Za-z_-]{30,}\b")),
    ("Private Key Header", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")),
    ("Windows User Path Leak", re.compile(r"C:\\\\Users\\\\|C:/Users/", re.I)),
    ("Localhost 8765 Leak", re.compile(r"127\.0\.0\.1:8765|localhost:8765", re.I)),
    ("SQLite Filename Leak", re.compile(r"signalflow\.sqlite3|translations-cache\.sqlite3", re.I)),
]

TEXT_EXTS = {".html", ".js", ".css", ".json", ".xml", ".txt", ".svg", ""}


def main() -> int:
    dist = Path(sys.argv[1] if len(sys.argv) > 1 else "frontend/dist-web").resolve()
    if not dist.is_dir():
        print(f"FAIL: dist directory does not exist: {dist}")
        return 1

    errors: list[str] = []

    for rel in REQUIRED_FILES:
        if not (dist / rel).exists():
            errors.append(f"Missing required artifact: {rel}")

    for rel in FORBIDDEN_FILES:
        if (dist / rel).exists():
            errors.append(f"Forbidden local file present in dist-web: {rel}")

    # Validate feed.json and meta.json structure & ensure no private fields leaked
    feed_path = dist / "data/feed.json"
    if feed_path.exists():
        feed = json.loads(feed_path.read_text("utf-8"))
        items = feed.get("items") or []
        if len(items) < 25:
            errors.append(f"Too few items in feed.json: {len(items)}")
        forbidden_keys = {"note", "practice", "feedback", "folder", "agent_records"}
        for item in items[:50]:
            leaked = forbidden_keys & set(item.keys())
            if leaked:
                errors.append(f"Private item fields leaked in feed.json: {leaked}")
                break

    # Scan all text artifacts for secrets, local paths, and localhost endpoints
    scanned = 0
    for p in dist.rglob("*"):
        if not p.is_file():
            continue
        if p.suffix.lower() not in TEXT_EXTS:
            continue
        scanned += 1
        content = p.read_text("utf-8", errors="ignore")
        rel = p.relative_to(dist).as_posix()
        for label, rx in SECRET_PATTERNS:
            if rx.search(content):
                errors.append(f"{label} detected in {rel}")
        # Verify bundled JS does not call local /api/* backend endpoints
        if p.suffix.lower() == ".js":
            for bad_ep in ('"/api/translate"', '"/api/change"', '"/api/sync"', '"/api/cloud"', '"/api/source"'):
                if bad_ep in content:
                    errors.append(f"Local backend endpoint {bad_ep} referenced in {rel}")

    if errors:
        print("SCAN FAILED:")
        for e in errors:
            print("  -", e)
        return 1

    print(
        json.dumps(
            {
                "status": "clean",
                "dist": str(dist),
                "scanned_text_files": scanned,
                "required_files_ok": len(REQUIRED_FILES),
                "leaks_found": 0,
            }
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
