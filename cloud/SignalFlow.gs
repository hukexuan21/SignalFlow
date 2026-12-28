// SignalFlow 0.3 • DRAFT. Review scopes and configuration before running.
// Public channel IDs only. Never paste account details, credentials or private URLs.
const PAUSED = false; // true stops collection without removing the trigger
const CHANNELS = [];
const DISABLE = [];
const ENABLE = []; // optional built-in sources
const EXTRA_GITHUB = []; // e.g. "release:owner/project" or "repo:owner/project"
const CATALOG = [
  {
    name: "GitHub",
    kind: "github",
    config: "topic:ai stars:>100",
    url: "https://api.github.com/search/repositories?q=topic%3Aai%20stars%3A%3E100&sort=stars&per_page=20",
    enabled: true,
  },
  {
    name: "Hacker News",
    kind: "hn",
    config: "top",
    url: "https://hacker-news.firebaseio.com/v0/topstories.json",
    enabled: true,
  },
  {
    name: "DEV Community",
    kind: "dev",
    config: "ai",
    url: "https://dev.to/api/articles?tag=ai&per_page=18",
    enabled: true,
  },
  {
    name: "arXiv",
    kind: "arxiv",
    config: "cat:cs.AI",
    url: "https://export.arxiv.org/api/query?search_query=cat:cs.AI&sortBy=submittedDate&sortOrder=descending&max_results=12",
    enabled: true,
  },
  {
    name: "GitHub Blog",
    kind: "rss",
    config: "https://github.blog/feed/",
    url: "https://blog.github.com/feed/",
    enabled: true,
  },
  {
    name: "Hugging Face",
    kind: "rss",
    config: "https://huggingface.co/blog/feed.xml",
    url: "https://huggingface.co/blog/feed.xml",
    enabled: true,
  },
  {
    name: "Cloudflare",
    kind: "rss",
    config: "https://blog.cloudflare.com/rss/",
    url: "https://blog.cloudflare.com/rss/",
    enabled: true,
  },
  {
    name: "Microsoft Research",
    kind: "rss",
    config: "https://www.microsoft.com/en-us/research/feed/",
    url: "https://www.microsoft.com/en-us/research/feed/",
    enabled: true,
  },
  {
    name: "DeepMind",
    kind: "rss",
    config: "https://deepmind.google/blog/rss.xml",
    url: "https://deepmind.google/blog/rss.xml",
    enabled: true,
  },
  {
    name: "Google Developers",
    kind: "rss",
    config: "https://developers.googleblog.com/feeds/posts/default",
    url: "https://developers.googleblog.com/feeds/posts/default/",
    enabled: true,
  },
  {
    name: "LangChain",
    kind: "rss",
    config: "https://www.langchain.com/blog/rss.xml",
    url: "https://www.langchain.com/blog/rss.xml",
    enabled: false,
  },
  {
    name: "Vercel",
    kind: "rss",
    config: "https://vercel.com/atom",
    url: "https://vercel.com/atom",
    enabled: true,
  },
  {
    name: "OpenAI",
    kind: "rss",
    config: "https://openai.com/news/rss.xml",
    url: "https://openai.com/news/rss.xml",
    enabled: false,
  },
  {
    name: "Cursor",
    kind: "rss",
    config: "https://cursor.com/atom.xml",
    url: "https://cursor.com/atom.xml",
    enabled: true,
  },
  {
    name: "Anthropic · Python SDK",
    kind: "github",
    config: "release:anthropics/anthropic-sdk-python",
    url: "https://api.github.com/repos/anthropics/anthropic-sdk-python/releases?per_page=8",
    enabled: true,
  },
  {
    name: "xAI · Python SDK",
    kind: "github",
    config: "release:xai-org/xai-sdk-python",
    url: "https://api.github.com/repos/xai-org/xai-sdk-python/releases?per_page=8",
    enabled: true,
  },
  {
    name: "DeepSeek · V3",
    kind: "github",
    config: "repo:deepseek-ai/DeepSeek-V3",
    url: "https://api.github.com/repos/deepseek-ai/DeepSeek-V3",
    enabled: false,
  },
  {
    name: "DeepSeek · GitHub",
    kind: "github",
    config: "active:org:deepseek-ai",
    url: "https://api.github.com/search/repositories?q=org%3Adeepseek-ai&sort=updated&per_page=20",
    enabled: true,
  },
  {
    name: "Anthropic · GitHub",
    kind: "github",
    config: "active:org:anthropics",
    url: "https://api.github.com/search/repositories?q=org%3Aanthropics&sort=updated&per_page=20",
    enabled: true,
  },
  {
    name: "xAI · GitHub",
    kind: "github",
    config: "active:org:xai-org",
    url: "https://api.github.com/search/repositories?q=org%3Axai-org&sort=updated&per_page=20",
    enabled: true,
  },
];
const DIRS = ["incoming", "processed", "logs", "backups", "agents"];
const SF = "signalflow/1";
function sources_() {
  const sources = CATALOG.filter(
    (s) => (s.enabled || ENABLE.includes(s.name)) && !DISABLE.includes(s.name),
  );
  for (const id of new Set(CHANNELS)) {
    if (!/^UC[A-Za-z0-9_-]{22}$/.test(id))
      throw Error("Invalid public channel ID");
    const url = "https://www.youtube.com/feeds/videos.xml?channel_id=" + id;
    sources.push({ name: "YouTube · " + id, kind: "rss", config: url, url });
  }
  for (const config of new Set(EXTRA_GITHUB)) {
    if (
      !/^(release|repo):[a-zA-Z0-9_-]+\/[\w.-]+$/.test(config) ||
      /\/\.+$/.test(config)
    )
      throw Error("Invalid repository");
    if (sources.some((s) => s.config === config)) continue;
    const repo = config.split(":")[1];
    sources.push({
      name: config,
      kind: "github",
      config,
      url:
        "https://api.github.com/repos/" +
        repo +
        (config.startsWith("release:") ? "/releases?per_page=8" : ""),
    });
  }
  if (!sources.length || sources.length > 26)
    throw Error("Choose 1–26 public sources");
  return sources;
}
function locked_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) throw Error("Run in progress");
  try {
    return fn(PropertiesService.getScriptProperties());
  } finally {
    lock.releaseLock();
  }
}
// Run each step only after explicit approval. Authorization alone does not create files.
function authorizeSignalFlow() {
  ScriptApp.requireScopes(ScriptApp.AuthMode.FULL, [
    "https://www.googleapis.com/auth/drive.file",
    "https://www.googleapis.com/auth/script.external_request",
  ]);
}
const TREE_KEY = "sf.drive.v3.tree";
const FOLDER_TYPE = "application/vnd.google-apps.folder";
const ROLES = ["root"].concat(DIRS);
function tree_(p, initialize) {
  const stored = p.getProperty(TREE_KEY);
  if (stored) {
    const t = JSON.parse(stored);
    if (
      !t.tag ||
      !Array.isArray(t.ids) ||
      t.ids.length !== ROLES.length ||
      new Set(t.ids).size !== ROLES.length ||
      t.ids.some((id) => typeof id !== "string" || !id) ||
      !Number.isInteger(t.done) ||
      t.done < 0 ||
      t.done > ROLES.length
    )
      throw Error("Invalid folder state. Stop and review.");
    return t;
  }
  if (!initialize || p.getProperty("root") || p.getProperty("lastComplete"))
    throw Error(
      "Missing folder state or legacy setup. Do not adopt existing folders.",
    );
  // Allocate IDs once, before creating anything. A retry uses exactly the same IDs.
  const ids = Drive.Files.generateIds({
    count: ROLES.length,
    space: "drive",
  }).ids;
  if (!ids || ids.length !== ROLES.length || new Set(ids).size !== ROLES.length)
    throw Error("Drive ID allocation failed");
  const tree = { tag: Utilities.getUuid(), ids, done: 0 };
  p.setProperty(TREE_KEY, JSON.stringify(tree));
  return tree;
}
function checkedFolder_(t, i) {
  const f = Drive.Files.get(t.ids[i], {
    fields: "id,name,mimeType,trashed,shared,ownedByMe,parents,appProperties",
  });
  const props = f.appProperties || {};
  if (
    f.id !== t.ids[i] ||
    f.mimeType !== FOLDER_TYPE ||
    f.name !== (i ? ROLES[i] : "SignalFlow") ||
    f.trashed !== false ||
    f.shared !== false ||
    f.ownedByMe !== true ||
    props.sfTree !== t.tag ||
    props.sfRole !== ROLES[i] ||
    (i &&
      (!f.parents || f.parents.length !== 1 || f.parents[0] !== t.ids[0])) ||
    (!i && t.parent && (!f.parents || f.parents[0] !== t.parent))
  )
    throw Error("Unexpected, shared or unavailable folder. Stop and review.");
  return f;
}
function setupSignalFlow() {
  return locked_((p) => {
    sources_();
    const t = tree_(p, true);
    for (let i = 0; i < ROLES.length; i++) {
      if (i < t.done) {
        checkedFolder_(t, i);
        continue;
      }
      const meta = {
        id: t.ids[i],
        name: i ? ROLES[i] : "SignalFlow",
        mimeType: FOLDER_TYPE,
        appProperties: { sfTree: t.tag, sfRole: ROLES[i] },
      };
      if (i) meta.parents = [t.ids[0]];
      try {
        Drive.Files.create(meta);
      } catch (err) {
        // Creation may already have committed. Only accept the exact reserved ID below.
        console.log("Checking reserved folder after an uncertain create.");
      }
      const f = checkedFolder_(t, i);
      if (!i && f.parents && f.parents.length) t.parent = f.parents[0];
      t.done = i + 1;
      p.setProperty(TREE_KEY, JSON.stringify(t));
    }
    console.log("Private folders verified. Trigger unchanged.");
  });
}
function destinations_(p) {
  const t = tree_(p, false);
  if (t.done !== ROLES.length) throw Error("Finish folder setup first");
  const checked = {};
  for (let i = 0; i < ROLES.length; i++)
    checked[ROLES[i]] = checkedFolder_(t, i).id;
  return checked;
}
function hash_(v) {
  return Utilities.base64EncodeWebSafe(
    Utilities.computeDigest(
      Utilities.DigestAlgorithm.SHA_256,
      JSON.stringify(v),
      Utilities.Charset.UTF_8,
    ),
  ).slice(0, 24);
}
function save_(folder, record) {
  const text = JSON.stringify(record);
  if (Utilities.newBlob(text).getBytes().length > 1900000) throw Error("SIZE");
  const file = record.at.replace(/\D/g, "") + "-" + record.id + ".json";
  const blob = Utilities.newBlob(text, "application/json", file);
  const result = Drive.Files.create(
    { name: file, parents: [folder], mimeType: "application/json" },
    blob,
    { fields: "id,parents" },
  );
  if (!result.id || !result.parents || result.parents[0] !== folder)
    throw Error("WRITE");
}
function code_(e) {
  const msg = String(e.message);
  return /^(HTTP_[0-9]{3}|TIMEOUT|NETWORK|BUDGET|SIZE|FORMAT|EMPTY|INVALID_ITEMS|WRITE)$/.test(
    msg,
  )
    ? msg
    : "FORMAT";
}
function request_(ctx, url, headers) {
  const host = url.split("/")[2];
  ctx.limited = ctx.limited || {};
  if (ctx.limited[host]) throw Error(ctx.limited[host]);
  const gap =
    host === "export.arxiv.org" ? 3300 : host === "api.github.com" ? 2200 : 400;
  for (let attempt = 0; attempt < 2; attempt++) {
    const wait = Math.max(
      attempt * 1500,
      (ctx.last[host] || 0) + gap - Date.now(),
    );
    if (ctx.requests >= 60 || Date.now() + wait + 17000 >= ctx.deadline)
      throw Error("BUDGET");
    if (wait > 0) Utilities.sleep(wait);
    ctx.requests++;
    let resp;
    try {
      resp = UrlFetchApp.fetch(url, {
        headers: headers || {},
        timeoutSeconds: 14,
        escaping: false,
        followRedirects: false,
        validateHttpsCertificates: true,
        muteHttpExceptions: true,
      });
    } catch (e) {
      if (!attempt) continue;
      throw Error(
        /timed?\s*out|timeout/i.test(String(e)) ? "TIMEOUT" : "NETWORK",
      );
    } finally {
      ctx.last[host] = Date.now();
    }
    const status = resp.getResponseCode();
    const info = {};
    const all = resp.getHeaders();
    for (const k of Object.keys(all)) info[k.toLowerCase()] = all[k];
    if (status === 304 && headers && Object.keys(headers).length)
      return { unchanged: true };
    if (status >= 500 && status < 600 && !attempt && !info["retry-after"])
      continue;
    if (
      status === 403 ||
      status === 429 ||
      (status >= 500 && info["retry-after"])
    )
      ctx.limited[host] = "HTTP_" + status;
    if (status !== 200) throw Error("HTTP_" + status);
    if (resp.getContent().length > 4194304) throw Error("SIZE");
    const body = resp.getContentText("UTF-8").replace(/^\uFEFF/, "");
    const next = {};
    for (const [key, h] of [
      ["etag", "If-None-Match"],
      ["last-modified", "If-Modified-Since"],
    ]) {
      if (info[key] && /^[ -~]{1,240}$/.test(info[key])) next[h] = info[key];
    }
    return { body, next };
  }
}
function xml_(body, url) {
  if (/<!DOCTYPE|<!ENTITY/i.test(body)) throw Error("FORMAT");
  const root = XmlService.parse(body).getRootElement();
  const children = (el, key) =>
    el.getChildren().filter((n) => n.getName() === key);
  const val = (el, key) => {
    const n = children(el, key)[0];
    return n ? n.getValue().trim() : "";
  };
  const attr = (el, key) =>
    el.getAttribute(key) ? el.getAttribute(key).getValue() : "";
  const parent = children(root, "channel")[0] || root;
  return children(parent, "item")
    .concat(children(parent, "entry"))
    .slice(0, 20)
    .map((el) => {
      const a = children(el, "link").find(
        (n) => !attr(n, "rel") || attr(n, "rel") === "alternate",
      );
      let link = a ? attr(a, "href") || a.getValue().trim() : "";
      if (/^\/[^/]/.test(link))
        link = url.split("/").slice(0, 3).join("/") + link;
      const author = children(el, "author")[0];
      return {
        title: val(el, "title"),
        url: link.replace(/^http:\/\/arxiv.org\//, "https://arxiv.org/"),
        summary:
          val(el, "summary") ||
          val(el, "description") ||
          val(el, "content") ||
          val(el, "encoded"),
        published:
          val(el, "published") ||
          val(el, "pubDate") ||
          val(el, "updated") ||
          null,
        author:
          val(el, "creator") ||
          (author && val(author, "name")) ||
          val(el, "author"),
        tags: children(el, "category")
          .slice(0, 6)
          .map((n) => attr(n, "term") || n.getValue()),
      };
    });
}
function read_(s, ctx, prev) {
  const rss = s.kind === "rss";
  const response = request_(ctx, s.url, rss ? prev.headers : null);
  if (response.unchanged)
    return { items: [], headers: prev.headers, unchanged: true };
  let items = [],
    issue = "";
  if (rss || s.kind === "arxiv") items = xml_(response.body, s.url);
  else {
    const json = JSON.parse(response.body);
    if (s.kind === "hn") {
      for (const sid of json.slice(0, 10)) {
        try {
          if (!Number.isSafeInteger(sid)) throw Error("FORMAT");
          const x = JSON.parse(
            request_(
              ctx,
              "https://hacker-news.firebaseio.com/v0/item/" + sid + ".json",
            ).body,
          );
          if (!x || x.deleted || x.dead) continue;
          const discussion = "https://news.ycombinator.com/item?id=" + sid;
          items.push({
            title: x.title,
            url: x.url || discussion,
            discussion,
            author: x.by,
            summary: x.text,
            published: x.time,
            reactions: x.score,
            comments: x.descendants,
          });
        } catch (e) {
          issue = code_(e);
          break;
        }
      }
    } else if (s.kind === "dev") {
      items = json.slice(0, 18).map((x) => ({
        title: x.title,
        url: x.url,
        summary: x.description,
        author: x.user.username,
        published: x.published_at,
        reactions: x.positive_reactions_count,
        comments: x.comments_count,
        tags: x.tag_list,
        minutes: x.reading_time_minutes,
      }));
    } else if (s.config.startsWith("release:")) {
      items = json.slice(0, 8).map((x) => ({
        title: s.config.slice(8) + " · " + x.tag_name,
        author: x.author.login,
        url: x.html_url,
        published: x.published_at,
        summary: x.body,
        tags: ["release"],
      }));
    } else {
      if (json.incomplete_results) issue = "INVALID_ITEMS";
      items = (json.items || [json]).slice(0, 20).map((x) => ({
        title: x.full_name,
        url: x.html_url,
        author: x.owner.login,
        home: x.owner.html_url,
        published: x.created_at,
        summary: x.description,
        tags: x.topics,
        stars: x.stargazers_count,
        forks: x.forks_count,
        lang: x.language,
        license: x.license && x.license.spdx_id,
        pushed: x.pushed_at,
        updated: x.updated_at,
        archived: x.archived,
      }));
    }
  }
  const cut = (v, n) =>
    Array.from(String(v || ""))
      .slice(0, n)
      .join("");
  const good = [];
  for (const x of items) {
    x.title = cut(x.title, 320).trim();
    if (
      !x.title ||
      !/^https?:\/\/[^/\s]+\.[^/\s]+/i.test(x.url) ||
      x.url.length > 3000 ||
      /[\s\\]/.test(x.url)
    ) {
      issue = "INVALID_ITEMS";
      continue;
    }
    x.author = cut(x.author, 120);
    x.summary = cut(x.summary, 4000);
    x.tags = (x.tags || []).slice(0, 12).map((t) => cut(t, 56));
    good.push(x);
  }
  if (!good.length) throw Error(issue || "EMPTY");
  return { items: good, headers: rss ? response.next : {}, issue };
}
function collectSignalFlow() {
  if (PAUSED) return;
  return locked_((p) => {
    const start = Date.now(),
      ctx = { deadline: start + 250000, requests: 0, last: {} };
    const ss = sources_();
    const { incoming, logs } = destinations_(p);
    const run = Utilities.getUuid();
    const offset = Number(p.getProperty("cursor") || 0) % ss.length;
    const results = [];
    let success = 0;
    for (let i = 0; i < ss.length; i++) {
      const pos = (offset + i) % ss.length;
      if (Date.now() + 18000 >= ctx.deadline || ctx.requests >= 60) break;
      p.setProperty("cursor", String((pos + 1) % ss.length));
      const s = ss[pos],
        key = "cache-" + hash_([s.kind, s.config]);
      const before = ctx.requests;
      let next,
        items = [],
        status = "ok",
        error = "",
        skipped = 0;
      try {
        const prev = JSON.parse(p.getProperty(key) || "{}");
        const data = read_(s, ctx, prev);
        const seen = new Set(prev.hashes || []),
          fresh = [];
        for (const x of data.items) {
          const day =
            x.stars != null
              ? Utilities.formatDate(new Date(), "Asia/Shanghai", "yyyy-MM-dd")
              : "";
          const h = hash_([x, day]);
          if (seen.has(h)) {
            skipped++;
            continue;
          }
          seen.add(h);
          fresh.push(h);
          items.push(x);
        }
        if (data.issue) {
          status = "partial";
          error = data.issue;
        } else
          next = {
            headers: data.headers,
            hashes: fresh.concat(prev.hashes || []).slice(0, 160),
          };
      } catch (e) {
        status = "error";
        error = code_(e);
        items = [];
      }
      const batch = {
        schema: SF,
        id: Utilities.getUuid(),
        run,
        at: new Date().toISOString(),
        kind: s.kind,
        config: s.config,
        status,
        error,
        requests: ctx.requests - before,
        skipped,
        items,
      };
      try {
        save_(incoming, batch);
        if (next) {
          p.setProperty(key, JSON.stringify(next));
          success++;
        }
      } catch (e) {
        status = "error";
        error = "WRITE";
      }
      results.push({
        kind: s.kind,
        config: s.config,
        status,
        error,
        requests: batch.requests,
        delta: items.length,
        skipped,
      });
    }
    const log = {
      schema: SF,
      id: run,
      at: new Date().toISOString(),
      requests: ctx.requests,
      ms: Date.now() - start,
      pending: ss.length - results.length,
      results,
    };
    save_(logs, log);
    if (success) p.setProperty("lastComplete", log.at);
    console.log(JSON.stringify(log));
    if (!success) throw Error("No completed source; inspect log");
  });
}
