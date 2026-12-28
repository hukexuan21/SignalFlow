"""Public, fixed endpoints only. Store response fixtures in an isolated, ignored folder."""

from pathlib import Path
import json, time, sys
from concurrent.futures import ThreadPoolExecutor

from defusedxml import ElementTree as XML

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backend.collectors import endpoint
from backend.cloud_schema import CATALOG
from backend.net import fetch, TRUSTED


def node(e):
    return [e.tag.split("}")[-1], e.attrib, e.text or "", [node(x) for x in e]]


def check(entry):
    name, url = entry
    try:
        data, tag, modified, status = fetch(url)
        if data.lstrip().startswith(b"<") or b"<?xml" in data[:80]:
            result = node(XML.fromstring(data))
            assert result[0] in ("feed", "rss", "RDF"), result[0]
        else:
            result = json.loads(data)
        print(
            name,
            status,
            len(data),
            str(result[0])[:10] if isinstance(result, list) else "",
            flush=True,
        )
        return {url: dict(data=result, tag=tag, modified=modified)}
    except Exception as exc:
        print(name, type(exc).__name__, str(exc)[:80], flush=True)
        return {}


if __name__ == "__main__":
    dest = Path("reports") / ("probe-" + str(time.time_ns()))
    dest.mkdir(parents=True)
    print(dest, flush=True)
    targets = [(s["name"], s["url"]) for s in CATALOG]
    # The fixed YouTube demo endpoint only, never custom URLs.
    TRUSTED.add("www.youtube.com")
    targets.append(
        (
            "YouTube sample",
            "https://www.youtube.com/feeds/videos.xml?channel_id=UC_x5XG1OV2P6uZZ5FSM9Ttw",
        )
    )
    responses = {}
    with ThreadPoolExecutor(max_workers=5) as pool:
        for entry in pool.map(check, targets):
            responses.update(entry)
    for sid in responses.get(endpoint("hn", "top"), {}).get("data", [])[:10]:
        if type(sid) == int:
            responses.update(
                check(
                    (
                        "HN " + str(sid),
                        f"https://hacker-news.firebaseio.com/v0/item/{sid}.json",
                    )
                )
            )
    (dest / "public.json").write_text(json.dumps(responses, ensure_ascii=False), "utf8")
