// Edge smoke test. Pass a folder generated under reports/ by tests/cloud-runtime.mjs.
import { chromium } from "playwright-core";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {serve,py,localOnly} from "./test-server.mjs";
import assert from "node:assert/strict";
process.chdir(fileURLToPath(new URL("..", import.meta.url)));
const data = "reports/web-cloud-" + Date.now();
const input = process.argv[2];
assert.match(input, /^reports\/gs-\d+$/);
const dir = resolve(input);
const env = {
  ...process.env,
  SF_DATA: data,
  SF_WATCH: "",
  SF_DRIVE_ROOT: "",
  SF_MODEL_URL: "",
  SF_TEST: "",
};
mkdirSync(data);
const cli = (...args) =>
  execFileSync(py, ["-X", "utf8", ...args], { env, encoding: "utf8" });
console.log(cli("scripts/drive_config.py", "--check", dir));
console.log(cli("scripts/drive_config.py", "--set", dir));
// Suppress normal network collection. Exercise the real scheduler in an empty, isolated library.
cli(
  "-c",
  "from backend.db import *\nwith db(True) as c:\n put(c,'synced',now())",
);
let server,browser,base;
async function boot(){
  server=await serve(data,"web-cloud");
  base=server.base;
}
const wait = async (fn) => {
  for (let i = 0; i < 80; i++) {
    if (await fn().catch(() => false)) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw Error("timeout");
};
const state = async () => await (await fetch(base + "/api/cloud")).json();
async function stop() {
  await server?.close();
  server=null;
}
try {
  await boot();
  await wait(async () => {
    const s = await state();
    return s.check.files > 0;
  });
  const first = await state();
  assert(first.sources.length > 0 && first.added > 0 && !first.isolated);
  console.log(
    data,
    first.added,
    first.duplicates,
    first.skipped,
    first.sources.length,
  );
  await stop();
  await boot();
  await wait(async () => {
    const s = await state();
    return s.check.at !== first.check.at;
  });
  const after = await state();
  assert.equal(after.added, first.added);
  assert.equal(after.check.files, 0);
  assert.equal(after.last_import.added, first.added);
  assert.equal(after.log_time, first.log_time);
  assert(first.log_time && first.quota.runs>=0);
  browser = await chromium.launch({ channel: "msedge", headless: true });
  const page = await browser.newPage({
    viewport: { width: 1366, height: 900 },
  });
  page.setDefaultTimeout(7000);
  const errors = [];
  await localOnly(page,base,errors);
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(base);
  const goto = () => page.getByTitle("云端同步", { exact: true }).click();
  await goto();
  await page.locator(".driveitem").first().waitFor();
  assert.equal(await page.locator(".driveitem").count(), first.sources.length);
  await page.locator(".delivery-summary").waitFor();
  assert((await page.locator(".delivery-summary").innerText()).includes("最近有条目的导入"));
  await page.getByText("立即检查").click();
  await page.getByText("本次新增 0", { exact: false }).waitFor();
  await page
    .getByText("本次新增 0", { exact: false })
    .waitFor({ state: "hidden" });
  await page.screenshot({ path: data + "/desktop.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.screenshot({ path: data + "/mobile.png" });
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.locator(".drive summary").click();
  await page.getByText("停用本机同步").click();
  await page.getByText("未配置", { exact: true }).waitFor();
  await page.getByLabel("本地目录").fill("relative");
  await page.getByText("保存并导入").click();
  await page.locator(".drive [role=alert]").waitFor();
  await page.getByLabel("本地目录").fill(dir);
  await page.getByText("保存并导入").click();
  await page.locator(".driveitem").first().waitFor();
  await page.getByTitle("English", { exact: true }).click();
  await page.getByTitle("Cloud sync", { exact: true }).click();
  await page.getByText("Scan now", { exact: true }).waitFor();
  assert((await page.locator(".delivery-summary").innerText()).includes("Automatic fallback"));
  assert.equal((await state()).added,first.added);
  assert.deepEqual(errors, []);
  console.log(
    "PASS startup scan, restart, CLI, page, mobile, off, invalid, reconnect, EN",
  );
} finally {
  await browser?.close();
  if (server) await stop();
}
