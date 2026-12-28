"""Read-only Drive consumer. Receipts, dedup and quarantine live in the local DB."""

import hashlib, json, os, threading, time, stat
from pathlib import Path
from itertools import zip_longest
from datetime import datetime, timedelta
from . import db as storage
from .db import db, one, rows, now, put, get, BJ
from .cloud_schema import Batch, Log, identify
from .imports import parse, unique_keys
from .pipeline import ingest
from .reports import update

FOLDERS = ("incoming", "agents", "logs", "processed", "backups")
LIMIT = 2_000_000
SCAN_LIMIT = 128
mutex = threading.Lock()


def root_key(path):
    return hashlib.sha256(os.path.normcase(str(path)).encode()).hexdigest()


def selected(c):
    return get(c, "drive_root", os.getenv("SF_DRIVE_ROOT", ""))


def linked(p):
    return p.is_symlink() or getattr(p, "is_junction", lambda: False)()


def overlaps(a, b):
    """Both paths must be resolved. A parent inbox can also consume a child."""
    return a == b or a in b.parents or b in a.parents


def validate(path):
    root = Path(path)
    if (
        not root.is_absolute()
        or str(root).startswith(("\\\\", "//"))
        or ".." in root.parts
        or any(linked(x) for x in [root, *root.parents])
    ):
        raise ValueError("请使用本机绝对路径，禁止链接和网络共享 / Local path required")
    root = root.resolve(strict=True)
    data = storage.DATA.resolve()
    if overlaps(root, data):
        raise ValueError("数据库和同步目录必须分离 / Keep data separate")
    for name in FOLDERS:
        folder = root / name
        if linked(folder) or not folder.is_dir() or folder.resolve() != folder:
            raise ValueError("请检查五个子目录和同步状态 / Check five folders")
    watch = os.getenv("SF_WATCH")
    if watch and overlaps(Path(watch).resolve(), root):
        raise ValueError("SF_WATCH 需要独立目录 / Separate watch folder required")
    return root


def configure(path):
    if not mutex.acquire(False):
        raise ValueError("正在检查同步目录，请稍后重试 / Scan in progress, try again shortly")
    try:
        try:
            value = str(validate(path)) if path else ""
        except OSError:
            raise ValueError("目录不可用 / Folder unavailable") from None
        with db(True) as c:
            put(c, "drive_root", value)
            put(c, "drive_check", {})
            put(c, "drive_cursor", "")
    finally:
        mutex.release()


def covered(c):
    root = selected(c)
    if not root:
        return set()
    cutoff = (datetime.now(BJ) - timedelta(hours=4)).isoformat(timespec="milliseconds")
    return {
        (r["kind"], r["config"])
        for r in rows(
            c,
            "select kind,config from drive_status where root=? and status='ok' and collected>=?",
            root_key(root),
            cutoff,
        )
    }


def status():
    with db() as c:
        c.execute("begin")
        path = selected(c)
        key = root_key(path)
        active = covered(c)
        last = get(c, "drive_last_import", {})
        if not path or last.pop("root",None) != key:
            last = {}
        sources = rows(
            c,
            "select s.*,l.enabled from drive_status s left join sources l on s.kind=l.kind and s.config=l.config where s.root=? order by name",
            key,
        )
        for s in sources:
            s["covered"] = (s["kind"], s["config"]) in active
            s.pop("root")
        query = """ from drive_files f where exists(select 1 from drive_paths p where p.digest=f.digest and p.root=?) """
        totals = one(
            c,
            """select max(case when folder='incoming' and error is null then collected end) cloud,
        max(case when folder='logs' and error is null then collected end) log_time,
        max(case when folder!='logs' and error is null then received end) local,
        coalesce(sum(added),0) added, coalesce(sum(duplicates),0) duplicates,
        coalesce(sum(skipped),0) skipped, count(error) isolated"""
            + query,
            key,
        )
        issues = rows(
            c,
            "select p.location, f.received,f.error from drive_paths p join drive_files f on p.digest=f.digest where p.root=? and f.error is not null order by received desc limit 10",
            key,
        )
        since = (datetime.now(BJ) - timedelta(hours=24)).isoformat(
            timespec="milliseconds"
        )
        quota = one(
            c,
            "select count(*) runs,sum(requests) requests,sum(runtime) ms,sum(pending) pending"
            + query
            + " and folder='logs' and error is null and collected>=?",
            key,
            since,
        )
        return dict(
            configured=bool(path),
            folder=Path(path).name if path else "",
            scanning=mutex.locked(),
            last_import=last,
            covered=len(active),
            check=get(c, "drive_check", {}),
            quota=quota,
            sources=sources,
            issues=issues,
            **totals,
        )


def record(c, key, s, at, added, duplicates):
    c.execute(
        """insert into drive_status values(?,?,?,?,?,?,?,?,?,?,?)
    on conflict(root,kind,config) do update set collected=excluded.collected,status=excluded.status,
    error=excluded.error,requests=excluded.requests,added=excluded.added,duplicates=excluded.duplicates,skipped=excluded.skipped
    where drive_status.collected<=excluded.collected""",
        (
            key,
            s.kind,
            s.config,
            identify(s.kind, s.config),
            at,
            s.status,
            s.error,
            s.requests,
            added,
            duplicates,
            s.skipped,
        ),
    )


def receive(c, key, folder, digest, body):
    text = body.decode("utf-8-sig")
    packet = at = req = ms = pending = None
    skipped = 0
    raw = []
    if folder == "agents":
        raw = parse(text, "json")
    else:
        data = json.loads(text, object_pairs_hook=unique_keys)
        obj = (Batch if folder == "incoming" else Log).model_validate(data)
        at = obj.time()
        packet = obj.id
        if one(c, "select 1 from drive_files where packet=?", packet):
            raise ValueError("Packet collision")
        req = obj.requests
        if folder == "incoming":
            raw = obj.records()
            skipped = obj.skipped
        else:
            ms, pending = obj.ms, obj.pending
            for s in obj.results:
                if s.error == "WRITE":
                    record(c, key, s, at, 0, 0)
    added = len(ingest(c, raw, observed=at)) if raw else 0
    duplicates = len(raw) - added
    if folder == "incoming":
        record(c, key, obj, at, added, duplicates)
    if folder == "agents":
        c.execute(
            "insert or ignore into imports values(?,?,?)",
            (hashlib.sha256(("json" + text).encode()).hexdigest(), now(), added),
        )
    c.execute(
        "insert into drive_files values(?,?,?,?,?,?,?,?,?,?,?,?)",
        (
            digest,
            packet,
            folder,
            now(),
            at,
            added,
            duplicates,
            None,
            req,
            ms,
            pending,
            skipped,
        ),
    )
    return added, duplicates, len(raw)


def remember(c, key, location, signature, digest):
    # Preserve the history of accepted revisions when a path is reused.
    # A corrected quarantine entry is no longer an outstanding issue.
    c.execute(
        """insert or ignore into drive_paths(root,location,stamp,digest)
           select p.root, '@accepted/'||p.digest, '', p.digest
           from drive_paths p join drive_files f on f.digest=p.digest
           where p.root=? and p.location=? and p.digest<>? and f.error is null""",
        (key,location,digest),
    )
    c.execute(
        "insert or replace into drive_paths values(?,?,?,?)",
        (key, location, signature, digest),
    )


def signature(st):
    return f"{st.st_size}:{st.st_mtime_ns}:{st.st_ctime_ns}:{st.st_ino}"


def restore_status(c, key, body, receipt):
    """Reattach source health after a remount. Never ingest the payload again."""
    if receipt["error"] or receipt["folder"] == "agents" or body is None:
        return
    if one(c,"select 1 from drive_paths where root=? and digest=?",key,receipt["digest"]):
        return
    schema = Batch if receipt["folder"] == "incoming" else Log
    try:
        obj = schema.model_validate(json.loads(body.decode("utf-8-sig"),object_pairs_hook=unique_keys))
        at = obj.time()
    except (ValueError, RecursionError, OverflowError):
        # A legacy packet can be a known duplicate but not meet today's contract.
        return
    if isinstance(obj, Batch):
        record(c,key,obj,at,receipt["added"],receipt["duplicates"])
    else:
        for result in obj.results:
            if result.error == "WRITE":
                record(c,key,result,at,0,0)


def process(path, key, location, sig, st, result):
    folder = path.parent.name
    if st.st_size > LIMIT:
        body = None
        token = (location + sig).encode()
    else:
        with path.open("rb") as stream:
            body = stream.read(LIMIT + 1)
            # On Windows stat and fstat can disagree on ctime. Compare identity, size and mtime on the handle.
            handle = os.fstat(stream.fileno())
            if (
                len(body) != st.st_size
                or not os.path.samestat(st, handle)
                or handle.st_size != st.st_size
                or handle.st_mtime_ns != st.st_mtime_ns
                or signature(path.stat()) != sig
            ):
                result["waiting"] += 1
                return
        token = body
    digest = hashlib.sha256(folder.encode() + b"\0" + token).hexdigest()
    try:
        with db(True) as c:
            receipt = one(c, "select * from drive_files where digest=?", digest)
            if receipt:
                restore_status(c,key,body,receipt)
                remember(c, key, location, sig, digest)
                result["replayed"] += 1
                return
            if body is None:
                raise ValueError("Too large")
            added, duplicates, n = receive(c, key, folder, digest, body)
            remember(c, key, location, sig, digest)
            if n:
                put(c, "drive_dirty", True)
        result["files"] += 1
        result["added"] += added
        result["duplicates"] += duplicates
    except (ValueError, TypeError, KeyError, RecursionError, OverflowError) as e:
        reason = (
            "> 2 MB"
            if body is None
            else (
                "ID conflict"
                if str(e) == "Packet collision"
                else "Invalid JSON / fields / URL"
            )
        )
        with db(True) as c:
            c.execute(
                "insert or ignore into drive_files(digest,folder,received,added,duplicates,error) values(?,?,?,0,0,?)",
                (digest, folder, now(), reason),
            )
            remember(c, key, location, sig, digest)
        result["isolated"] += 1


def candidates(root, known, cursor, result):
    """Round-robin inboxes, then resume at the first unattempted file.

    A cursor is only a hint. Receipts and a fresh stat always decide eligibility.
    Unreadable placeholders therefore cannot monopolize every scan after reboot.
    """
    queues = []
    cutoff = time.time() - 20
    for name in FOLDERS[:3]:
        queue = []
        queues.append(queue)
        try:
            for path in (root / name).iterdir():
                if path.suffix.lower() != ".json" or path.name.startswith((".", "~")):
                    continue
                try:
                    st = path.stat(follow_symlinks=False)
                except OSError:
                    result["retry"] += 1
                    continue
                if not stat.S_ISREG(st.st_mode) or st.st_nlink > 1:
                    continue
                location = name + "/" + path.name
                sig = signature(st)
                if known.get(location) == sig:
                    continue
                if st.st_mtime > cutoff:
                    result["waiting"] += 1
                    continue
                queue.append((location, path, sig, st))
        except OSError:
            result["retry"] += 1
            result["error"] = "部分目录不可用 / Some folders unavailable"
        queue.sort(key=lambda entry: entry[0], reverse=True)
    pending = [row for group in zip_longest(*queues) for row in group if row]
    index = next((i for i, row in enumerate(pending) if row[0] == cursor), 0)
    if index:
        pending = pending[index:] + pending[:index]
    result["waiting"] += max(0, len(pending) - SCAN_LIMIT)
    resume = pending[SCAN_LIMIT][0] if len(pending) > SCAN_LIMIT else ""
    return pending[:SCAN_LIMIT], resume


def scan():
    if not mutex.acquire(False):
        return {"busy": True}
    try:
        with db() as c:
            path = selected(c)
        if not path:
            return {"configured": False}
        result = dict(
            files=0,
            added=0,
            duplicates=0,
            replayed=0,
            isolated=0,
            waiting=0,
            retry=0,
            error="",
        )
        try:
            root = validate(path)
            key = root_key(path)
            with db() as c:
                cursor = get(c, "drive_cursor", "")
                known = dict(
                    c.execute(
                        "select location,stamp from drive_paths where root=? and stamp!=''", (key,)
                    )
                )
            pending, resume = candidates(root, known, cursor, result)
            for location, f, sig, st in pending:
                try:
                    if linked(f) or linked(f.parent) or f.parent.resolve() != f.parent:
                        continue
                    if signature(f.stat(follow_symlinks=False)) != sig:
                        result["waiting"] += 1
                        continue
                    process(f, key, location, sig, st, result)
                except (OSError, storage.sqlite3.Error):
                    result["retry"] += 1
            with db(True) as c:
                if cursor != resume:
                    put(c, "drive_cursor", resume)
                if get(c, "drive_dirty", False):
                    update(c)
                    put(c, "drive_dirty", False)
        except (ValueError, OSError):
            result["error"] = (
                "目录不可用或与其他路径冲突 / Check folders and local sync"
            )
        result["at"] = now()
        with db(True) as c:
            put(c, "drive_check", result)
            if result["added"] or result["duplicates"]:
                put(c, "drive_last_import", {
                    "root":root_key(path),
                    **{k:result[k] for k in ("at","files","added","duplicates")},
                })
        return result
    finally:
        mutex.release()
