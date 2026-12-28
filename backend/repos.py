"""Optional repository metadata and README evidence. Text-only, no subprocesses."""

import base64, json, re
from .db import db, one, dump, now
from .net import fetch
from .collectors import stamp, plain


def inspect(i):
    with db() as c:
        row = one(c, "select title,url from items where id=? and kind='github'", i)
    name = row.get("title", "")
    if (
        not re.fullmatch(r"[\w.-]+/[\w.-]+", name)
        or row["url"] != "https://github.com/" + name
    ):
        raise ValueError("Invalid repository")
    base = "https://api.github.com/repos/" + name
    result = {}
    try:
        data = json.loads(fetch(base + "/commits?per_page=1")[0])
        result["commit"] = stamp(data[0]["commit"]["committer"]["date"])
        result["sha"] = data[0]["sha"]
    except Exception as e:
        result["commit_error"] = type(e).__name__
    try:
        data = json.loads(fetch(base + "/readme")[0])
        text = base64.b64decode(data["content"]).decode("utf-8", errors="replace")
        result["readme_sha"] = data["sha"]
        for key, pattern in {
            "setup": r"\b(pipx? install|uv (add|sync|tool)|pnpm (install|add)|npm (i|install)|docker (run|compose)|brew install|go install|cargo install|npx )\b",
            "server": r"self-host|server required|local deployment|run locally|本地部署|自托管",
            "cost": r"api key|paid plan|pricing|billing|API 密钥",
            "alternatives": r"alternative to|compared to|替代品",
            "use": r"use cases?|applications include|适用场景",
            "commercial": r"commercial use|business license|商业使用",
        }.items():
            result[key] = [
                plain(line, 220)
                for line in text.splitlines()
                if len(line) < 400 and re.search(pattern, line, re.I)
            ][:2]
    except Exception as e:
        result["readme_error"] = type(e).__name__
    if "commit" not in result and "readme_sha" not in result:
        raise ValueError("GitHub · " + dump(result))
    with db(True) as c:
        c.execute(
            "insert or replace into repo_evidence values(?,?,?)",
            (i, now(), dump(result)),
        )
    return result
