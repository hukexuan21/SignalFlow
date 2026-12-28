import http.client, ssl, socket, ipaddress, time, threading, re, os
from urllib.parse import urlsplit, urljoin, urlencode, parse_qsl, urlunsplit
from collections import defaultdict

TRUSTED = set(
    "api.github.com hacker-news.firebaseio.com dev.to export.arxiv.org github.blog blog.github.com www.langchain.com changelog.langchain.com huggingface.co blog.cloudflare.com www.microsoft.com deepmind.google developers.googleblog.com blog.langchain.com vercel.com openai.com cursor.com simonwillison.net www.oneusefulthing.org oneusefulthing.org www.latent.space latent.space lilianweng.github.io".split()
)
locks = defaultdict(threading.Lock)
last = defaultdict(float)


class Limited(Exception):
    pass


def clean_url(value):
    value = str(value).strip()
    u = urlsplit(value)
    host = u.hostname or ""
    if (
        u.scheme not in ("http", "https")
        or not host
        or u.username is not None
        or re.search(r"[\s\\\x00-\x1f]", value)
        or len(value) > 3000
        or u.port not in (None, 443, 80)
        or "." not in host
        or not re.fullmatch(r"[\w.-]+", host)
        or host.endswith((".local", ".internal", ".localhost", ".lan", ".home"))
    ):
        raise ValueError("需要公开 HTTP(S) 链接")
    try:
        host = host.encode("idna").decode("ascii").lower()
    except UnicodeError:
        raise ValueError("Invalid hostname")
    if (
        host.endswith(".")
        or ".." in host
        or host.endswith((".localhost", ".lan", ".home", ".local", ".internal"))
    ):
        raise ValueError("Invalid hostname")
    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        if all(
            re.fullmatch(r"(?:0x[0-9a-f]+|[0-9]+)", label) for label in host.split(".")
        ):
            raise ValueError("地址无效")
    else:
        if not ip.is_global or ip.is_multicast:
            raise ValueError("禁止内网地址")
    pairs = [
        (k, v)
        for k, v in parse_qsl(u.query, keep_blank_values=True)
        if not re.match(r"(?i)^(utm_|fbclid$|gclid$|mc_eid$|mc_cid$|spm$|msclkid$)", k)
    ]
    return urlunsplit(
        (
            u.scheme,
            host.encode("idna").decode(),
            u.path.rstrip("/") or "/",
            urlencode(sorted(pairs)),
            "",
        )
    )


def addresses(host, trusted):
    ips = [
        ipaddress.ip_address(x[4][0])
        for x in socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)
    ]
    if trusted and host in TRUSTED and any(i.version == 4 for i in ips):
        ips = [i for i in ips if i.version == 4]
    for ip in ips:
        if trusted and host in TRUSTED and ip in ipaddress.ip_network("198.18.0.0/15"):
            continue
        if (
            not ip.is_global
            or ip.is_multicast
            or ip.is_reserved
            or getattr(ip, "ipv4_mapped", None)
        ):
            raise ValueError("拒绝非公网 DNS 地址")
    return sorted(ips, key=lambda i: i.version)


def fetch(url, headers=None, trusted=True, redirects=3):
    clean_url(url)
    u = urlsplit(url)
    host = u.hostname
    if u.scheme != "https" or u.port not in [None, 443]:
        raise ValueError("仅支持 HTTPS 443")
    target = urlunsplit(("", "", u.path or "/", u.query, ""))
    with locks[host]:
        for attempt in range(3):
            delay = (
                3.2
                if host == "export.arxiv.org"
                else (2.2 if host == "api.github.com" else 0.4)
            )
            time.sleep(max(0, delay - time.monotonic() + last[host]))
            con = http.client.HTTPSConnection(
                host, timeout=9, context=ssl.create_default_context()
            )
            try:
                choices = addresses(host, trusted)
                if not choices:
                    raise OSError("No usable address")
                # Rotate only among validated destinations within the same retry budget.
                addr = choices[attempt % len(choices)]
                con._create_connection = lambda *a, **k: socket.create_connection(
                    (str(addr), 443), timeout=9
                )
                req_headers = {
                    "User-Agent": "SignalFlow-Reader/0.4 (+https://github.com/hukexuan21/SignalFlow)",
                    "Accept-Encoding": "identity",
                    **(headers or {}),
                }
                if host == "api.github.com":
                    gh_token = os.environ.get("GITHUB_TOKEN", "").strip()
                    if gh_token and "Authorization" not in req_headers:
                        req_headers["Authorization"] = f"Bearer {gh_token}"
                        req_headers.setdefault("Accept", "application/vnd.github+json")
                        req_headers.setdefault("X-GitHub-Api-Version", "2022-11-28")
                con.request(
                    "GET",
                    target,
                    headers=req_headers,
                )
                r = con.getresponse()
                if r.status in (301, 302, 307, 308, 303) and redirects:
                    dest = urljoin(url, r.getheader("Location"))
                    break
                if r.status in (403, 429) or (r.status >= 500 and r.getheader("Retry-After")):
                    raise Limited(f"HTTP {r.status}")
                if r.status >= 500:
                    raise OSError(f"HTTP {r.status}")
                if r.status == 304 and not headers:
                    raise ValueError("Unexpected 304")
                if r.status not in (200, 304):
                    raise ValueError(f"HTTP {r.status}")
                b = r.read(4194305)
                if r.getheader("Content-Encoding") == "gzip":
                    import gzip, io

                    b = gzip.GzipFile(fileobj=io.BytesIO(b)).read(4194305)
                if len(b) > 4194304:
                    raise ValueError("响应超过 4 MiB")
                return b, r.getheader("ETag"), r.getheader("Last-Modified"), r.status
            except (OSError, http.client.HTTPException):
                if attempt == 2:
                    raise
                time.sleep(2**attempt)
            finally:
                last[host] = time.monotonic()
                con.close()
    return fetch(
        dest, None, trusted and urlsplit(dest).hostname in TRUSTED, redirects - 1
    )
