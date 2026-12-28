// No stored articles, cache, analytics, background sync, or API interception.
// Only an unreachable loopback homepage gets a self-contained fallback.
const page = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>SignalFlow · 连接帮助</title>
<style>
  :root{color-scheme:light dark;--bg:#0c0e10;--text:#eef2f4;--muted:#b6bfc5;--accent:#6cdbb7}
  @media(prefers-color-scheme:light){:root{--bg:#f8faf9;--text:#17231e;--muted:#475953;--accent:#097754}}
  body{background:var(--bg);color:var(--text);margin:0;min-height:100vh;display:grid;place-items:center;font:15px/1.7 system-ui,sans-serif}
  main{box-sizing:border-box;max-width:31rem;padding:26px;overflow-wrap:anywhere}
  b{font-size:20px;color:var(--accent)}h1{font-size:24px;margin:1em 0 .3em}p{color:var(--muted)}
  code{color:var(--text);font-size:14px}a{display:inline-block;background:var(--accent);color:var(--bg);padding:9px 18px;border-radius:7px;text-decoration:none;font-weight:600}
</style></head>
<body><main><b>SignalFlow</b><h1>暂时连不上本机服务</h1>
<p>请双击原项目文件夹里的 <code>Start-SignalFlow.cmd</code>。等待网页自动打开，或回到这里重试。无需重新安装或重建数据库。</p>
<p lang="en">The local reader is unreachable. Run <code>Start-SignalFlow.cmd</code> from the original project folder, then retry.</p>
<a href="/">重新连接 · Retry</a></main></body></html>`;

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.mode !== "navigate" || request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname !== "/") return;
  event.respondWith(
    fetch(request).catch(
      () =>
        new Response(page, {
          status: 503,
          headers: {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store",
            "Content-Security-Policy":
              "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
            "Referrer-Policy": "no-referrer",
          },
        }),
    ),
  );
});
