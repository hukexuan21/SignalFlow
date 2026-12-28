// Isolated end-to-end regression for our own UI and a fresh synthetic DB.
// Only allow requests to the per-run loopback server. No Google or live site calls.
import { chromium } from "playwright-core";
import { serve } from "./test-server.mjs";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

process.chdir(fileURLToPath(new URL("..", import.meta.url)));
const folder = "reports/reader-" + Date.now();
let server;
console.log("Workspace", folder);
let browser, page;
const errors = [],
  external = [];
try {
  server = await serve(folder, "reader");
  const { base } = server;
  const get = async (route) => (await fetch(base + "/api/" + route)).json();
  const fixture = await get("overview");
  assert.equal(fixture?.total, 9);
  assert(
    fixture.items.every((it) =>
      it.url.startsWith("https://example.org/reader/"),
    ),
  );
  browser = await chromium.launch({
    channel: process.env.SF_TEST_CHANNEL || "msedge",
    headless: true,
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 940 },
  });
  // Never modify the OS clipboard in these tests.
  await context.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (text) => {
          if (window.blockClipboard)
            throw new Error("Clipboard blocked in fixture");
          window.testCopy = text;
        },
      },
    });
  });
  await context.route("**/*", (r) => {
    if (new URL(r.request().url()).origin !== base) {
      external.push(r.request().resourceType());
      return r.abort();
    }
    return r.continue();
  });
  page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  let expectingHelp = false;
  page.on("response", (r) => {
    if (
      expectingHelp &&
      r.url() === base + "/" &&
      r.status() === 503 &&
      r.fromServiceWorker()
    )
      return;
    if (r.status() >= 500) errors.push(r.url() + " " + r.status());
  });
  page.setDefaultTimeout(7500);
  const take = (name) =>
    page.screenshot({ path: resolve(folder, name + ".png") });
  const sel = (selector) => page.locator(selector);
  const text = (s) => page.getByText(s, { exact: true });
  const nav = async (i) => {
    if (page.viewportSize().width <= 900) await sel("header > .icon").click();
    await sel(".navlink").nth(i).click();
    await sel(".navlink[aria-current=page]").waitFor({ state: "attached" });
  };
  const english = async (flag) => {
    await sel("header .language-switch").click();
    assert.equal(await sel("html").getAttribute("lang"), flag ? "en" : "zh-CN");
  };
  await page.goto(base);
  await sel(".story").first().waitFor();
  assert.equal(await sel(".navlink").count(), 15);
  await take("overview");
  assert.deepEqual(await get("health"), {
    service: "SignalFlow",
    version: "0.3.0",
    ready: true,
  });
  assert.equal(fixture.counts.today, 8);
  const dayTab = sel("[data-tab=today]");
  await dayTab.click();
  await page.waitForFunction(
    () => document.querySelectorAll(".story .arrival-time").length === 8,
  );
  assert.equal(await sel('.story[data-item="8"]').count(), 0);
  await take("today");
  await sel("[data-tab=all]").click();
  await sel(".hero").waitFor();
  await nav(13);
  await sel(".match-text mark").first().waitFor();
  assert.equal(await sel(".study-item").count(), 3);
  assert.equal(await sel(".track-rail button").count(), 5);
  await take("topics");
  await text("数据分析").last().click();
  await sel(".match-text").first().waitFor();
  await english(true);
  assert.equal(await sel("h1").innerText(), "Study tracks");
  assert.match(
    await sel(".track-rail [aria-pressed=true]").innerText(),
    /Data analysis/,
  );
  await take("data-en");
  await sel(".track-rail button").first().click();
  const row = sel(".study-item[data-item='1']");
  await row.locator(".schedule-due").click();
  await row.getByText("In 3 days", { exact: true }).click();
  const after = await row.locator("[type=date]").inputValue();
  await row.getByText("Set date", { exact: true }).click();
  await row.getByText("Reschedule", { exact: true }).waitFor();
  assert.equal((await get("items/1")).item.review, after);
  assert.equal((await get("items/1")).item.read_at, null);
  await nav(14);
  await sel(".review-week button").first().waitFor();
  assert.equal(await sel(".review-week button").count(), 7);
  assert.equal(await sel(".study-item").count(), 2);
  await take("week-en");
  await sel(".review-week button").nth(3).click();
  await row.locator(".storytitle").waitFor();
  await row.locator(".storytitle").click();
  const refs = sel("dialog .ref-trail");
  await refs.locator("summary").click();
  assert.equal(await refs.locator("li").count(), 1);
  assert.equal(
    await refs.locator(".ref-url").getAttribute("href"),
    "https://example.org/reader/1",
  );
  assert.equal(
    await refs.locator(".ref-original").getAttribute("href"),
    "https://example.org/reader/1?utm_source=isolated",
  );
  await refs.locator(".ref-actions button").click();
  const copy = await page.evaluate(() => window.testCopy);
  assert(
    copy.includes("Accounting with invoices") &&
      copy.includes("https://example.org/reader/1"),
  );
  assert(!copy.includes("utm_source") && !copy.includes("Existing note"));
  await page.evaluate(() => (window.blockClipboard = true));
  await refs.locator(".ref-actions button").click();
  await refs.locator("[role=status]").waitFor();
  await take("sources-en");
  const journal = sel("dialog .journal");
  const note = journal.locator("textarea").first();
  await note.fill("Local draft: bank statement");
  await sel("dialog .language-switch").click();
  assert.equal(await note.inputValue(), "Local draft: bank statement");
  await page.keyboard.press("Escape");
  await sel(".draft-row").waitFor();
  await sel(".draft-row button").click();
  await note.waitFor();
  assert.equal(await note.inputValue(), "Local draft: bank statement");
  const concurrent = await fetch(base + "/api/change", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-SignalFlow": "1" },
    body: JSON.stringify({
      ids: [1],
      notes: "Other tab",
      expected: { notes: "" },
    }),
  });
  assert(concurrent.ok);
  await text("保存笔记与反馈").click();
  await sel(".note-conflict").waitFor();
  assert.equal((await get("items/1")).item.notes, "Other tab");
  assert.equal(await note.inputValue(), "Local draft: bank statement");
  await note.fill("Other tab + local draft");
  await sel(".note-conflict button").click();
  await text("保存笔记与反馈").click();
  await journal.getByText("已保存", { exact: true }).waitFor();
  assert.equal((await get("items/1")).item.notes, "Other tab + local draft");
  await page.keyboard.press("Escape");
  assert.equal(await sel(".draft-row").count(), 0);
  await nav(1);
  await sel(".search input").fill("bank");
  await sel(".story").first().waitFor();
  await english(true);
  assert.equal(await sel(".search input").inputValue(), "bank");
  await nav(11);
  await sel(".language-choice").waitFor();
  await sel('.language-choice button[lang="zh-CN"]').click();
  assert.equal(await sel("html").getAttribute("lang"), "zh-CN");
  await page.reload();
  await sel(".story").first().waitFor();
  assert.equal(await sel("html").getAttribute("lang"), "zh-CN");
  console.log(
    "PASS tracks, dates, language persistence, draft recovery, conflicting edits",
  );
  await sel(".focusToggle").click();
  const cards = sel(".focusList .story");
  const ids = () =>
    cards.evaluateAll((rows) => rows.map((x) => x.dataset.item));
  await cards.first().waitFor();
  const chosen = await ids();
  assert.equal(chosen.length, 3);
  assert.equal(new Set(chosen).size, 3);
  const firstId = chosen[0];
  assert((await get("items/" + firstId)).item.saved);
  const toggle = cards.first().locator(".focus-check button");
  await toggle.click();
  assert.equal(await toggle.getAttribute("aria-pressed"), "true");
  assert.equal((await get("items/" + firstId)).item.read_at, null);
  await cards.first().locator(".storytitle").click();
  await sel("dialog .ref-trail").waitFor();
  await page.keyboard.press("Escape");
  await page.waitForFunction(() =>
    document
      .querySelector(".focusList .story .storytitle")
      .classList.contains("read"),
  );
  assert.deepEqual(await ids(), chosen);
  await sel(".focus-play").click();
  await page.waitForFunction(() =>
    document.querySelector("[role=timer]").textContent.startsWith("19:"),
  );
  await sel(".focus-play").click();
  const clock = await sel("[role=timer]").innerText();
  await take("focus");
  await page.reload();
  await sel(".focusToggle").click();
  await cards.first().waitFor();
  assert.deepEqual(await ids(), chosen);
  assert.equal(await toggle.getAttribute("aria-pressed"), "true");
  assert.equal(await sel("[role=timer]").innerText(), clock);
  const persisted = await page.evaluate(() =>
    localStorage.getItem("signalflow.focus.v1"),
  );
  assert.deepEqual(Object.keys(JSON.parse(persisted)).sort(), [
    "day",
    "done",
    "ids",
    "left",
    "since",
  ]);
  await english(true);
  await sel(".focus-next").click();
  assert(!(await ids()).some((x) => chosen.includes(x)));
  const reset = await sel("[role=timer]").innerText();
  assert.equal(reset, "20:00");
  await nav(13);
  await sel(".study-item[data-item='3'] .storytitle").click();
  await refs.locator("summary").click();
  await refs.locator(".amber").waitFor();
  assert.equal(await refs.locator(".ref-original").count(), 0);
  assert(
    !(await refs.locator(".ref-preview").innerText()).includes("Existing note"),
  );
  await page.keyboard.press("Escape");
  console.log(
    "PASS focus, timer, reload, links, private notes and clipboard fallback",
  );
  for (const width of [390, 320, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: width < 600 ? 844 : 900 });
    for (const en of [false, true]) {
      if (((await sel("html").getAttribute("lang")) === "en") !== en)
        await english(en);
      for (const i of [0, 13, 14, 11, 12]) {
        await nav(i);
        if (i === 13 || i === 14) await sel(".study-item").first().waitFor();
        if (i === 12) await sel(".driveintro").waitFor();
        if (width === 390 && [0, 13, 14].includes(i))
          await take("phone-" + i + "-" + en);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        );
        assert(
          overflow <= 1,
          "horizontal overflow " + [width, en, i, overflow].join(" / "),
        );
        if (i === 0) {
          await dayTab.click();
          await page.waitForFunction(
            () =>
              document.querySelectorAll(".story .arrival-time").length === 8,
          );
          if (width === 320 || width === 390)
            await take("today-" + width + "-" + en);
          assert(
            await page.evaluate(
              () =>
                document.documentElement.scrollWidth <= window.innerWidth + 1,
            ),
            "today overflow " + width,
          );
        }
      }
    }
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  console.log(
    "PASS 60 layout combinations, no external requests or console errors",
  );
  await page.route("**/api/extras", (r) => r.abort("failed"));
  await page.reload();
  await sel(".stats-warning").waitFor();
  await sel(".story").first().waitFor();
  await dayTab.click();
  await page.waitForFunction(
    () => document.querySelectorAll(".story .arrival-time").length === 8,
  );
  await page.unroute("**/api/extras");
  await sel(".stats-warning button").click();
  await sel(".stats-warning").waitFor({ state: "detached" });
  await page.route("**/api/overview?*", (r) => r.abort("failed"));
  await sel("[data-tab=all]").click();
  await sel(".local-offline").waitFor();
  assert((await sel(".story").count()) > 0);
  assert(await sel("header .sync").isDisabled());
  await page.unroute("**/api/overview?*");
  await sel(".local-offline button").click();
  await sel(".local-offline").waitFor({ state: "detached" });
  await page.route("**/api/overview?*", (r) => r.abort("failed"));
  await page.reload();
  await sel(".local-start .local-offline").waitFor();
  await take("cold-start");
  await page.unroute("**/api/overview?*");
  await sel(".story").first().waitFor({ timeout: 11000 });
  assert.equal(await sel(".local-start").count(), 0);
  console.log(
    "PASS optional analytics failure, warm disconnect, cold retry and automatic reconnection",
  );
  await page.waitForFunction(() => !!navigator.serviceWorker?.controller);
  assert.deepEqual(await page.evaluate(() => caches.keys()), []);
  const original = server;
  server = null;
  await original.close();
  expectingHelp = true;
  const help = await page.reload({ waitUntil: "domcontentloaded" });
  assert.equal(help.status(), 503);
  assert(help.fromServiceWorker());
  await text("暂时连不上本机服务").waitFor();
  assert(!(await sel("body").innerText()).includes("Other tab"));
  await page.setViewportSize({ width: 375, height: 740 });
  await take("stopped-service");
  assert.deepEqual(external, []);
  assert.deepEqual(errors, []);
  console.log(
    "PASS real loopback shutdown, dedicated help page and no content caches",
  );
} catch (e) {
  if (page && !page.isClosed() && existsSync(folder))
    await page
      .screenshot({ path: resolve(folder, "failed.png") })
      .catch(() => {});
  console.error("Errors", errors);
  throw e;
} finally {
  await browser?.close();
  await server?.close();
}
