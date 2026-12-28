"""Loopback fixture server with graceful shutdown when the parent pipe closes."""

import os
import re
import socket
import sys
import threading
from pathlib import Path

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root))


def serve():
    folder = (root / os.environ["SF_DATA"]).resolve(strict=True)
    if (
        folder.parent != root / "reports"
        or not re.fullmatch(r"(?:reader|run|web-cloud)-[0-9]{10,19}",folder.name)
        or not (folder / "signalflow.sqlite3").is_file()
        or (folder / "signalflow.sqlite3").resolve().parent != folder
    ):
        raise RuntimeError("Expected a dedicated browser test database")
    os.environ.update(SF_WATCH="", SF_DRIVE_ROOT="", SF_MODEL_URL="", SF_MODEL_NAME="")
    import uvicorn
    from fastapi.staticfiles import StaticFiles
    from backend import cloud,db as d,pipeline
    from backend.app import app

    if d.DATA!=folder or d.DB!=folder/"signalflow.sqlite3":
        raise RuntimeError("Test database mismatch")
    build = (root / os.environ.get("SF_WEB_BUILD", "frontend/dist-v03")).resolve(strict=True)
    if not (build/"index.html").is_file() or not (
        build == root/"frontend/dist-v03" or build.is_relative_to(root.parent.parent/"work")
    ):
        raise RuntimeError("Use a built local test client")
    app.routes[-1].app = StaticFiles(directory=build, html=True)
    if os.environ.get("SF_TEST") != "1":
        if not folder.name.startswith("web-cloud-"):
            raise RuntimeError("Only the cloud fixture exercises startup scanning")
        with d.db() as c:
            path=Path(cloud.selected(c)).resolve(strict=True)
        if not re.fullmatch("gs-[0-9]+",path.name) or path.parent!=root/"reports":
            raise RuntimeError("Cloud tests require a local replay folder")
    # Even if a test stalls past the normal collection interval, do not make
    # external requests. Cloud scanning reads the fixture folder only.
    unexpected=threading.Event()
    def reject_network(*args,**kwargs):
        unexpected.set()
        raise RuntimeError("Unexpected source collection in browser test")

    pipeline.collect=reject_network
    with socket.socket() as sock:
        sock.bind(("127.0.0.1",0))
        server=uvicorn.Server(uvicorn.Config(app,log_level="warning",access_log=False))

        def shutdown():
            sys.stdin.buffer.read()
            server.should_exit=True

        threading.Thread(target=shutdown, daemon=True).start()
        print("PORT",sock.getsockname()[1],flush=True)
        server.run(sockets=[sock])
    if unexpected.is_set():
        raise RuntimeError("Unexpected source collection in browser test")


if __name__ == "__main__":
    serve()
