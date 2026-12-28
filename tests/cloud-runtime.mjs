// Local service doubles only. No Drive, network, trigger or account access.
import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
const catalog = JSON.parse(
  fs.readFileSync("integrations/cloud-sources.json", "utf8"),
);
const program = fs.readFileSync("cloud/SignalFlow.gs", "utf8");
const fixtures = process.argv[2]
  ? JSON.parse(fs.readFileSync(process.argv[2], "utf8"))
  : null;
const out = "reports/gs-" + Date.now();
const buildNode = ([name, attrs, text, children]) => ({
  getName: () => name,
  getValue: () => text,
  getChildren: () => children.map(buildNode),
  getAttribute: (k) => (attrs[k] ? { getValue: () => attrs[k] } : null),
});
let blocked = false,
  crash = false;
const files = [],
  p = new Map(),
  folders = new Map(),
  triggers = [];
const initial = JSON.parse(fs.readFileSync("cloud/appsscript.json", "utf8"));
const scheduled = JSON.parse(
  fs.readFileSync("cloud/appsscript-trigger.json", "utf8"),
);
const base = [
  "https://www.googleapis.com/auth/drive.file",
  "https://www.googleapis.com/auth/script.external_request",
];
assert.deepEqual(initial.oauthScopes, base);
assert.deepEqual(scheduled, {
  ...initial,
  oauthScopes: [...base, "https://www.googleapis.com/auth/script.scriptapp"],
});
assert.deepEqual(initial.dependencies.enabledAdvancedServices, [
  { userSymbol: "Drive", serviceId: "drive", version: "v3" },
]);
assert.doesNotMatch(
  program,
  /\bDriveApp\b|Drive\.Files\.(list|update|delete|remove|copy)|getOAuthToken/,
);
const folderMime = "application/vnd.google-apps.folder";
let allocations = 0,
  createFail = false,
  authChecks = 0;
const Drive = {
  Files: {
    generateIds(options) {
      assert.equal(options.count, 6);
      assert.equal(options.space, "drive");
      allocations++;
      return { ids: Array.from({ length: options.count }, () => randomUUID()) };
    },
    get(id, opts) {
      assert.match(opts.fields, /appProperties/);
      if (!folders.has(id)) throw Error("notFound");
      return structuredClone(folders.get(id));
    },
    create(meta, blob, opts) {
      if (meta.mimeType === folderMime) {
        if (folders.has(meta.id)) throw Error("409");
        if (meta.name === "SignalFlow") assert.equal(meta.parents, undefined);
        else assert.equal(folders.get(meta.parents[0]).name, "SignalFlow");
        const f = {
          ...structuredClone(meta),
          parents: meta.parents || ["my-drive"],
          trashed: false,
          shared: false,
          ownedByMe: true,
        };
        folders.set(f.id, f);
        if (createFail) {
          createFail = false;
          throw Error("service unavailable after commit");
        }
        return { id: f.id };
      }
      const name = folders.get(meta.parents[0]).name;
      assert(["incoming", "logs"].includes(name));
      const filename = meta.name,
        text = blob.text;
      assert.equal(meta.mimeType, "application/json");
      assert.equal(blob.mime, meta.mimeType);
      assert.equal(blob.name, filename);
      assert.match(filename, /^\d{17}-[\w-]+\.json$/);
      if (crash && name === "incoming") {
        crash = false;
        throw Error("disk");
      }
      files.push({ name, filename, text, b: JSON.parse(text) });
      return { id: randomUUID(), parents: meta.parents };
    },
  },
};
let fetcher,
  calls = 0;
const response = (data, status = 200, headers = {}) => ({
  getResponseCode: () => status,
  getHeaders: () => headers,
  getContent: () => Buffer.from(JSON.stringify(data)),
  getContentText: () => JSON.stringify(data),
});
const env = vm.createContext({
  console: { log() {} },
  Drive,
  LockService: {
    getScriptLock: () => ({ tryLock: () => !blocked, releaseLock() {} }),
  },
  PropertiesService: {
    getScriptProperties: () => ({
      getProperty: (k) => p.get(k) || null,
      setProperty: (k, v) => {
        assert(Buffer.byteLength(v) < 9000);
        p.set(k, v);
      },
    }),
  },
  Utilities: {
    getUuid: randomUUID,
    newBlob: (v, mime, name) => ({
      text: v,
      mime,
      name,
      getBytes: () => Buffer.from(v),
    }),
    DigestAlgorithm: { SHA_256: "sha256" },
    Charset: { UTF_8: "utf8" },
    computeDigest: (a, v) => createHash(a).update(v).digest(),
    base64EncodeWebSafe: (x) => x.toString("base64url"),
    formatDate: () => new Date().toISOString().slice(0, 10),
    sleep() {},
  },
  XmlService: {
    parse: (body) => ({ getRootElement: () => buildNode(JSON.parse(body)) }),
  },
  UrlFetchApp: {
    fetch: (url, options) => {
      calls++;
      assert.equal(options.timeoutSeconds, 14);
      assert.equal(options.followRedirects, false);
      return fetcher(url, options);
    },
  },
  ScriptApp: {
    AuthMode: { FULL: "FULL" },
    requireScopes: (mode, scopes) => {
      assert.equal(mode, "FULL");
      assert.deepEqual(
        Array.from(scopes),
        authChecks === 0 ? base : scheduled.oauthScopes.slice(2),
      );
      authChecks++;
    },
    getProjectTriggers: () => triggers,
    newTrigger: (h) => ({
      timeBased: () => ({
        everyHours: (n) => ({
          create: () => triggers.push({ getHandlerFunction: () => h, n }),
        }),
      }),
    }),
  },
});
const run = (expr) => vm.runInContext(expr, env);
run(program);
assert.deepEqual(JSON.parse(run("JSON.stringify(CATALOG)")), catalog);
assert.equal(run("sources_().length"), 17);
run("authorizeSignalFlow()");
assert.equal(authChecks, 1);
assert.equal(folders.size, 0);
assert.equal(calls, 0);
assert.equal(triggers.length, 0);
assert.equal(p.size, 0);
assert.throws(() => run("collectSignalFlow()"));
p.set("root", "legacy");
assert.throws(() => run("setupSignalFlow()"));
p.delete("root");
createFail = true;
run("setupSignalFlow();setupSignalFlow()");
assert.equal(folders.size, 6);
assert.equal(allocations, 1);
const incoming = [...folders.values()].find((f) => f.name === "incoming");
const snapshot = structuredClone(incoming);
for (const change of [
  { shared: true },
  { ownedByMe: false },
  { trashed: true },
  { parents: ["other"] },
  { name: "unexpected" },
  { appProperties: {} },
  { shared: undefined },
]) {
  Object.assign(incoming, change);
  assert.throws(() => run("collectSignalFlow()"));
  Object.assign(incoming, snapshot);
}
folders.delete(incoming.id);
assert.throws(() => run("setupSignalFlow()"));
assert.throws(() => run("collectSignalFlow()"));
folders.set(incoming.id, incoming);
assert.equal(calls, 0);
assert.equal(files.length, 0);
console.log(
  "PASS drive.file manifests, isolated authorization, private tree, recovery, fail-closed guards",
);
assert.equal(run("typeof installThreeHourTrigger"), "undefined");
assert.doesNotMatch(program, /script\.scriptapp|getProjectTriggers|newTrigger/);
blocked = true;
assert.throws(() => run("collectSignalFlow()"));
blocked = false;
if (fixtures) {
  if (Object.keys(fixtures).some((k) => k.includes("youtube.com/feeds/")))
    run('CHANNELS.push("UC_x5XG1OV2P6uZZ5FSM9Ttw")');
  fetcher = (url) => {
    const d = fixtures[url];
    if (!d) return response({}, 404);
    return response(d.data, 200, { ETag: d.tag, "Last-Modified": d.modified });
  };
  for (let i = 0; i < 2; i++) {
    const from = files.length;
    run("collectSignalFlow()");
    for (const f of files.slice(from)) {
      if (f.name === "logs") {
        console.log("requests", f.b.requests, "pending", f.b.pending);
        continue;
      }
      console.log(
        f.b.config,
        f.b.status,
        f.b.error,
        f.b.items.length,
        f.b.skipped,
      );
      if (i === 1 && f.b.status === "ok") assert.equal(f.b.items.length, 0);
    }
  }
  for (const name of ["incoming", "processed", "backups", "agents", "logs"])
    fs.mkdirSync(out + "/" + name, { recursive: true });
  for (const f of files) {
    const file = out + "/" + f.name + "/" + f.filename;
    fs.writeFileSync(file, f.text, { flag: "wx" });
    const stamp = new Date(Date.now() - 30000);
    fs.utimesSync(file, stamp, stamp);
  }
  console.log("OUTPUT", out);
} else {
  run(
    "DISABLE.push(...CATALOG.filter(s=>!['DEV Community','GitHub Blog'].includes(s.name)).map(s=>s.name))",
  );
  const dev = [
    {
      title: "Synthetic demo",
      url: "https://dev.to/test/1",
      user: { username: "fixture" },
    },
  ];
  const xml = [
    "rss",
    {},
    "",
    [
      [
        "channel",
        {},
        "",
        [
          [
            "item",
            {},
            "",
            [
              ["link", {}, "https://github.blog/synthetic", []],
              ["title", {}, "Test", []],
            ],
          ],
        ],
      ],
    ],
  ];
  fetcher = (url, opts) => {
    if (url.includes("dev.to")) {
      if (calls === 1) throw Error("timeout");
      return response(dev);
    }
    return opts.headers["If-None-Match"]
      ? response({}, 304)
      : response(xml, 200, { ETag: "test" });
  };
  run("collectSignalFlow()");
  assert.equal(calls, 3);
  assert.deepEqual(
    files.slice(0, 2).map((f) => f.b.items.length),
    [1, 1],
  );
  run("collectSignalFlow()");
  assert.equal(files[3].b.skipped, 1);
  assert.equal(files[4].b.items.length, 0);
  const triggerCode = fs.readFileSync("cloud/Trigger.gs", "utf8");
  run(triggerCode);
  const beforeTriggers = files.length;
  run("authorizeTriggerAccess()");
  assert.equal(authChecks, 2);
  assert.equal(files.length, beforeTriggers);
  assert.equal(triggers.length, 0);
  const successTime = p.get("lastComplete");
  p.delete("lastComplete");
  assert.throws(() => run("installThreeHourTrigger()"));
  p.set("lastComplete", successTime);
  run("installThreeHourTrigger();installThreeHourTrigger()");
  assert.equal(triggers.length, 1);
  assert.equal(triggers[0].n, 3);
  fetcher = (url) => {
    if (url.includes("dev.to")) throw Error("timeout");
    return response(xml);
  };
  run("collectSignalFlow()");
  assert.equal(files.at(-3).b.error, "TIMEOUT");
  assert.equal(files.at(-2).b.status, "ok");
  fetcher = (url) =>
    url.includes("dev.to") ? response({}, 429) : response(xml);
  run("collectSignalFlow()");
  assert.equal(files.at(-3).b.requests, 1);
  assert.equal(files.at(-3).b.error, "HTTP_429");
  crash = true;
  dev[0].title = "Revised";
  fetcher = (url) => (url.includes("dev.to") ? response(dev) : response(xml));
  run("collectSignalFlow()");
  assert.equal(files.at(-1).b.results[0].error, "WRITE");
  run("collectSignalFlow()");
  assert.equal(files.at(-3).b.items[0].title, "Revised");
  assert.throws(
    () =>
      run("request_({deadline:0,last:{},requests:0},'https://example.org')"),
    /BUDGET/,
  );
  assert.throws(
    () =>
      run(
        "request_({deadline:Date.now()+50000,last:{},requests:60},'https://example.org')",
      ),
    /BUDGET/,
  );
  assert.throws(() => run("xml_('<!DOCTYPE a>','')"), /FORMAT/);
  console.log(
    "PASS local GAS doubles: lock, setup, trigger, retry, 304, 429, timeout, isolation, checkpoint after write, budget, XML",
  );
}
