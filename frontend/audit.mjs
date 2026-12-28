import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import { mkdirSync, copyFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const baseline = process.argv.includes("--before");
const root = resolve(baseline ? "reports/audit/v1" : ".");
const dest = resolve(
  "reports/audit/" + (baseline ? "before-" : "after-") + Date.now(),
);
mkdirSync(dest, { recursive: true });
copyFileSync("reports/audit/original.sqlite3", dest + "/signalflow.sqlite3");
const port = baseline ? 18771 : 18772,
  base = "http://127.0.0.1:" + port;
const api = async (p, v) => {
  let r = await fetch(
    base + "/api/" + p,
    v
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-SignalFlow": "1" },
          body: JSON.stringify(v),
        }
      : {},
  );
  return [r.status, await r.json()];
};
let server,
  browser,
  errors = [],
  report = {};
async function start() {
  server = spawn(
    resolve(".venv/Scripts/python.exe"),
    [
      "-m",
      "uvicorn",
      "backend.app:app",
      "--port",
      String(port),
      "--no-access-log",
    ],
    {
      cwd: root,
      stdio: "inherit",
      env: {
        ...process.env,
        SF_DATA: dest,
        SF_TEST: "1",
        SF_WATCH: "",
        PYTHONUTF8: "1",
      },
    },
  );
  for (let i = 0; i < 120; i++) {
    if (
      await fetch(base + "/")
        .then((r) => r.ok)
        .catch(() => false)
    )
      return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw Error("startup failed");
}
async function stop() {
  if (!server || server.exitCode !== null) return;
  let closed = new Promise((r) => server.once("exit", r));
  server.kill();
  await closed;
  server = null;
}
try {
  await start();
  browser = await chromium.launch({ channel: "msedge", headless: true });
  let page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  page.setDefaultTimeout(12000);
  page.on("pageerror", (e) => errors.push(e.message));
  const load = async () => {
    let t = performance.now();
    await page.goto(base);
    await page.locator(".headline, .storytitle").first().waitFor();
    const ms = Math.round(performance.now() - t);
    const stats = await page.evaluate(() =>
      performance
        .getEntriesByType("resource")
        .filter((x) => x.name.includes("/api/"))
        .map((x) => x.decodedBodySize),
    );
    return [ms, stats.reduce((a, b) => a + b, 0)];
  };
  report.first = await load();
  await page.screenshot({ path: dest + "/home.png" });
  const first10 = await page
    .locator(".story .meta strong")
    .evaluateAll((xs) => xs.slice(0, 10).map((x) => x.textContent));
  report.sources10 = first10;
  let first = page.locator(".headline, .storytitle").first();
  let t = performance.now();
  await first.click();
  await page.locator("dialog[open] a.btn.primary").waitFor();
  report.open_ms = Math.round(performance.now() - t);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(500);
  const arr = Array.from({ length: 1000 }, (_, i) => ({
    url: "https://example.org/backlog/" + i,
    title: "Read later " + i,
  }));
  let [code, info] = await api("import", {
    fmt: "json",
    text: JSON.stringify(arr),
    commit: true,
  });
  report.import = [code, info.added];
  if (code !== 200)
    for (let i = 0; i < 1000; i += 500)
      assert.equal(
        (
          await api("import", {
            fmt: "json",
            text: JSON.stringify(arr.slice(i, i + 500)),
            commit: true,
          })
        )[0],
        200,
      );
  let ids = [];
  for (let i = 0; i < 3; i++)
    ids.push(
      ...(await api("overview?offset=" + 500 * i))[1].items
        .filter((r) => r.url.includes("example.org/backlog/"))
        .map((x) => x.id),
    );
  assert.equal(ids.length, 1000);
  for (let i = 0; i < 1000; i += 500)
    assert.equal(
      (await api("change", { ids: ids.slice(i, i + 500), saved: true }))[0],
      200,
    );
  report.backlog = await load();
  report.warm_ms=[];
  for(let repeat=0;repeat<5;repeat++)report.warm_ms.push((await load())[0])
  report.median_ms=report.warm_ms.slice().sort((a,b)=>a-b)[2]
  await page
    .getByRole("button", { name: "已收藏", exact: true })
    .first()
    .click();
  await page.waitForTimeout(850);
  report.saved_visible = await page.locator(".story").count();
  if (!baseline) {
    assert(report.saved_visible > 0);
    await page.locator(".navlink").first().click();
    await page
      .getByRole("button", { name: /20 分钟/ })
      .first()
      .click();
    await page.locator(".focusList").waitFor();
    report.focus = await page.locator(".focusList .story").count();
    await page.screenshot({ path: dest + "/focus.png" });
    assert(report.focus > 0 && report.focus <= 3);
    await page.setViewportSize({ width: 390, height: 844 });
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await page.screenshot({ path: dest + "/phone.png" });
  }
  await stop();
  await start();
  report.restarted = (await api("overview"))[1].total;
  const original=await import("node:sqlite").catch(()=>null)
  if(original){
    const db=new original.DatabaseSync(resolve("reports/audit/original.sqlite3"),{readOnly:true})
    assert.equal(report.restarted,db.prepare("select count(*) n from items").get().n+1000)
    db.close()
  }
  assert.equal((await api("items/" + ids[0]))[1].item.saved, 1);
  assert.deepEqual(errors, []);
  writeFileSync(dest + "/browser.json", JSON.stringify(report, null, 2));
  console.log(dest, report);
} finally {
  await browser?.close();
  await stop();
}
