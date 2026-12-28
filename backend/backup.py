"""Online backup, restore only to a new folder."""

import argparse
from .db import *


def copy(source, dest):
    if dest.exists():
        raise ValueError("Destination exists")
    dest.parent.mkdir(parents=True, exist_ok=True)
    src = sqlite3.connect(source.resolve().as_uri() + "?mode=ro", uri=True)
    try:
        if src.execute("pragma integrity_check").fetchone()[0] != "ok":
            raise ValueError("Integrity error")
        src.execute("select id from items limit 1")
        dest.touch(exist_ok=False)
        out = sqlite3.connect(dest)
        try:
            src.backup(out)
        finally:
            out.close()
    finally:
        src.close()
    return dest


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--restore", type=Path)
    args = p.parse_args()
    stamp = datetime.now(BJ).strftime("%Y%m%d-%H%M%S")
    if args.restore:
        print(copy(args.restore, DATA / ("restored-" + stamp) / DB.name))
    else:
        print(copy(DB, DATA / "backups" / (stamp + ".sqlite3")))
