"""Local launcher. The Windows shortcut delegates to a separate hidden console."""

import argparse
import json
import os
import socket
import subprocess
import sys
import threading
import time
import webbrowser
from datetime import datetime
from html.parser import HTMLParser
from pathlib import Path
from urllib.request import HTTPRedirectHandler, ProxyHandler, build_opener

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
HOST = "127.0.0.1"
PORT = 8765
VERSION = "0.3.0"


def address(port):
    return f"http://{HOST}:{port}/"


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def ready(port=PORT):
    """Probe only the loopback origin. Never open a browser for an unrelated app."""
    opener = build_opener(ProxyHandler({}), NoRedirect())
    try:
        with opener.open(address(port) + "api/health", timeout=1.5) as response:
            data = json.loads(response.read(4096))
            return (
                data.get("service") == "SignalFlow"
                and data.get("version") == VERSION
                and data.get("ready") is True
            )
    except (OSError, ValueError, AttributeError):
        return False


class Assets(HTMLParser):
    def __init__(self):
        super().__init__()
        self.js = []
        self.css = []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "script" and a.get("src"):
            self.js.append(a["src"])
        if tag == "link" and a.get("rel") == "stylesheet":
            self.css.append(a.get("href", ""))


def check_assets(directory):
    parser = Assets()
    parser.feed((directory / "index.html").read_text("utf-8"))
    if not parser.js or not parser.css:
        raise ValueError("Missing client entry point")
    for url in parser.js + parser.css:
        if not url.startswith("/assets/") or ".." in url or "\\" in url:
            raise ValueError("Unexpected asset path")
        path = directory / url.lstrip("/")
        if not path.is_file() or path.stat().st_size == 0:
            raise ValueError("Incomplete client build")


def show(port):
    if not os.getenv("SF_NO_BROWSER"):
        webbrowser.open(address(port))


def serve(port=PORT, foreground=False):
    # Bind before database initialization. A second launch can never start a
    # second scheduler or run migrations while the first launch is warming up.
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        if os.name == "nt":
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        else:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            sock.bind((HOST, port))
        except OSError as exc:
            print(f"Cannot bind local port {port}: {exc}", file=sys.stderr)
            return 2
        import uvicorn

        server = uvicorn.Server(
            uvicorn.Config(
                "backend.app:app",
                host=HOST,
                port=port,
                access_log=False,
            )
        )
        if foreground and not os.getenv("SF_NO_BROWSER"):

            def on_start():
                if wait_ready(port, None):
                    show(port)

            threading.Thread(target=on_start, daemon=True).start()
        server.run(sockets=[sock])
        return 0 if server.started else 1


def wait_ready(port, child, seconds=45):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        if ready(port):
            return True
        if child is not None and child.poll() not in (None, 2):
            return False
        time.sleep(0.35)
    return False


def background(port=PORT):
    if ready(port):
        show(port)
        return 0
    # Do not change startup settings, install a service or restart other apps.
    folder = (ROOT / os.getenv("SF_DATA", "data")).resolve()
    folder.mkdir(exist_ok=True, parents=True)
    log = folder / (
        "server-local-" + datetime.now().strftime("%Y%m%d-%H%M%S-%f") + ".log"
    )
    options = {}
    if os.name == "nt":
        startup = subprocess.STARTUPINFO()
        startup.dwFlags |= subprocess.STARTF_USESHOWWINDOW
        startup.wShowWindow = subprocess.SW_HIDE
        options.update(creationflags=subprocess.CREATE_NEW_CONSOLE, startupinfo=startup)
    else:
        options["start_new_session"] = True
    args = [
        sys.executable,
        "-B",
        "-u",
        "-X",
        "utf8",
        str(Path(__file__).resolve()),
        "--serve",
    ]
    if port != PORT:
        args.extend(["--test-port", str(port)])
    with log.open("xb") as out:
        child = subprocess.Popen(
            args,
            cwd=ROOT,
            stdin=subprocess.DEVNULL,
            stdout=out,
            stderr=subprocess.STDOUT,
            close_fds=True,
            **options,
        )
    if not wait_ready(port, child):
        print(f"SignalFlow did not become ready on {port}. See {log}", file=sys.stderr)
        return 1
    show(port)
    return 0


def main():
    parser = argparse.ArgumentParser()
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--background", action="store_true")
    mode.add_argument("--serve", action="store_true", help=argparse.SUPPRESS)
    mode.add_argument("--check", action="store_true")
    mode.add_argument("--check-assets", action="store_true")
    parser.add_argument("--test-port", type=int, help=argparse.SUPPRESS)
    opts = parser.parse_args()
    port = PORT
    if opts.test_port is not None:
        test_data = (ROOT / os.getenv("SF_DATA", "data")).resolve()
        if (
            os.getenv("SF_TEST") != "1"
            or not (1024 <= opts.test_port < 65536)
            or opts.test_port == PORT
            or not test_data.is_relative_to(ROOT / "reports")
        ):
            parser.error("An isolated test database and port are required")
        port = opts.test_port
    if opts.check:
        ok = ready(port)
        print("SignalFlow ready" if ok else "SignalFlow unavailable", address(port))
        return 0 if ok else 1
    try:
        check_assets(ROOT / "frontend/dist-v03")
    except (OSError, ValueError) as exc:
        print(f"Web build unavailable: {exc}", file=sys.stderr)
        return 3
    if opts.check_assets:
        return 0
    if opts.background:
        return background(port)
    if not opts.serve and ready(port):
        show(port)
        return 0
    return serve(port, foreground=not opts.serve)


if __name__ == "__main__":
    raise SystemExit(main())
