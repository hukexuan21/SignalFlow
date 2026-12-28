import { chromium } from "playwright-core";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const DIST = path.join(ROOT, "frontend", "dist-web");
const OUT = path.join(ROOT, "reports", "web-e2e-" + Date.now());
fs.mkdirSync(OUT, { recursive: true });

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
};

// Static Cloudflare-Pages-like SPA server (zero backend, zero /api routes)
const server = http.createServer((req, res) => {
  const urlPath = (req.url || "/").split("?")[0];
  let target = path.join(DIST, urlPath === "/" ? "index.html" : urlPath);
  if (!target.startsWith(DIST) || !fs.existsSync(target) || fs.statSync(target).isDirectory()) {
    target = path.join(DIST, "index.html");
  }
  const ext = path.extname(target).toLowerCase();
  res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
  fs.createReadStream(target).pipe(res);
});

await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address();
const base = `http://127.0.0.1:${port}`;

let browser;
try {
  browser = await chromium.launch({ channel: "msedge", headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 } });
  page.setDefaultTimeout(10000);

  const pageErrors = [];
  const apiLeaks = [];
  const failedReqs = [];
  page.on("pageerror", (e) => pageErrors.push(String(e)));
  page.on("request", (req) => {
    const u = req.url();
    if (u.includes(":8765") || u.includes("/api/")) apiLeaks.push(u);
  });
  page.on("response", (res) => {
    if (res.url().startsWith(base) && res.status() >= 400) {
      failedReqs.push(`${res.status()} ${res.url()}`);
    }
  });

  // 1. Desktop Dark Mode home load
  await page.goto(base + "/", { waitUntil: "networkidle" });
  await page.waitForSelector(".story");
  await page.waitForSelector(".xf-pulse-card");
  assert.equal(await page.locator(".xf-more-btn").count(), 0, "Admin More menu must not exist in Web Edition");
  assert.equal(await page.locator('button[aria-label="本地采集"]').count(), 0, "Server sync button must not exist in Web Edition");
  await page.screenshot({ path: path.join(OUT, "web-desktop-dark.png") });

  // 2. Desktop Warm Paper Light Mode toggle
  await page.getByTitle("切换主题").click();
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "light");
  await page.screenshot({ path: path.join(OUT, "web-desktop-light.png") });
  await page.getByTitle("切换主题").click();
  await page.waitForTimeout(150);

  // 3. Search, dual-track filter, localStorage bookmark & detail share links
  await page.locator('[data-lane="tips"]').click();
  await page.waitForTimeout(150);
  await page.locator('[data-lane="all"]').click();
  const firstStory = page.locator(".story").first();
  const firstId = await firstStory.getAttribute("data-item");
  await firstStory.locator(".tools button:not(.translate-row-btn)").click();
  await page.waitForSelector(".tools button:not(.translate-row-btn).chosen");

  // Open detail drawer, verify Copy link + Share on X + clean URL /item/:id
  await firstStory.locator(".storytitle").click();
  await page.waitForSelector("dialog[open]");
  assert(page.url().includes(`/item/${firstId}`), "URL should update to /item/:id");
  assert(await page.getByText("复制链接").isVisible(), "Copy link button visible");
  assert(await page.getByText("分享到 X").isVisible(), "Share on X button visible");
  await page.keyboard.press("Escape");

  // 4. Direct visit & refresh on /item/:id, /discover, /github, /events, /saved, /about
  await page.goto(`${base}/item/${firstId}`, { waitUntil: "networkidle" });
  await page.waitForSelector("dialog[open]");
  await page.keyboard.press("Escape");

  for (const route of ["/discover", "/github", "/events", "/saved", "/about"]) {
    await page.goto(base + route, { waitUntil: "networkidle" });
    await page.waitForTimeout(150);
    assert((await page.locator("main").innerText()).length > 20, `Empty content on ${route}`);
  }
  // Confirm saved bookmark persisted in localStorage on /saved
  await page.goto(base + "/saved", { waitUntil: "networkidle" });
  await page.waitForSelector(".story");
  assert((await page.locator(".story").count()) >= 1, "Saved item must persist in localStorage");

  // 5. Search test
  await page.keyboard.press("Control+k");
  await page.waitForSelector(".search input:focus");
  await page.keyboard.type("AI");
  await page.waitForTimeout(300);
  assert((await page.locator(".story").count()) >= 1, "Search should return results");

  // 6. Tablet 1024px check
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto(base + "/", { waitUntil: "networkidle" });
  await page.waitForSelector(".story");
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "Tablet overflow");
  await page.screenshot({ path: path.join(OUT, "web-tablet.png") });

  // 7. Mobile 390px check across public routes
  await page.setViewportSize({ width: 390, height: 844 });
  for (const route of ["/", "/discover", "/github", "/events", "/saved", "/about"]) {
    await page.goto(base + route, { waitUntil: "networkidle" });
    await page.waitForTimeout(150);
    assert(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      `Mobile horizontal overflow on ${route}`,
    );
  }
  await page.goto(base + "/", { waitUntil: "networkidle" });
  await page.screenshot({ path: path.join(OUT, "web-mobile.png") });

  assert.deepEqual(apiLeaks, [], `Web Edition leaked backend API calls: ${apiLeaks.join(", ")}`);
  assert.deepEqual(failedReqs, [], `Failed static requests: ${failedReqs.join(", ")}`);
  assert.deepEqual(pageErrors, [], `Page errors: ${pageErrors.join("; ")}`);

  console.log(JSON.stringify({ status: "ok", outDir: OUT, apiLeaks: 0, pageErrors: 0, failedReqs: 0 }));
} finally {
  await browser?.close();
  server.close();
}
