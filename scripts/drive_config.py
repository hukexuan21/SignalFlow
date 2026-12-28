"""Local only. No Google API, file creation or writes inside the sync directory."""

import argparse, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backend.db import init
from backend.cloud import configure, validate, status


def main():
    p = argparse.ArgumentParser(description="SignalFlow · Google Drive 本地只读同步")
    group = p.add_mutually_exclusive_group()
    group.add_argument("--check", metavar="PATH")
    group.add_argument("--set", metavar="PATH")
    group.add_argument("--off", action="store_true")
    group.add_argument("--status", action="store_true")
    args = p.parse_args()
    if args.check:
        validate(args.check)
        print("五个子目录可读，未更改设置。")
        return
    value = args.set
    if not (value or args.off or args.status):
        value = (
            input("粘贴 Drive 中 SignalFlow 的本地完整路径，回车取消\n> ")
            .strip()
            .strip('"')
        )
        if not value:
            return
        validate(value)
        if input("保存路径并在服务运行时自动导入？输入 YES 确认\n> ") != "YES":
            return
    init()
    if not args.status:
        configure(value or "")
    s = status()
    print("本机已配置" if s["configured"] else "本机已停用", s["folder"])
    print(
        "最后导入",
        s["local"] or "缺失",
        " · 新增",
        s["added"],
        " · 重复",
        s["duplicates"],
        " · 隔离",
        s["isolated"],
    )


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError) as exc:
        sys.exit(
            str(exc)
            if isinstance(exc, ValueError)
            else "目录不可用，请检查同步客户端。"
        )
