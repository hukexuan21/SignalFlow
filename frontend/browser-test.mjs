import { chromium } from "playwright-core";
import { execFileSync } from "node:child_process";
import {serve,py,localOnly} from "./test-server.mjs";
import { mkdirSync, readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
process.chdir(fileURLToPath(new URL("..", import.meta.url)));
const path = "reports/run-" + Date.now();
mkdirSync(path, { recursive: true });
let server, browser;
try {
  execFileSync(py,["-B","-c",
    "from backend import db,backup;from pathlib import Path;import sys;backup.copy(db.DB,Path(sys.argv[1]).resolve())",
    path+"/signalflow.sqlite3",
  ],{stdio:"inherit",windowsHide:true});
  server=await serve(path,"run");
  const {base}=server;
  browser = await chromium.launch({ channel: "msedge", headless: true });
  let page = await browser.newPage({ viewport: { width: 1440, height: 940 } });
  page.setDefaultTimeout(8000);
  let errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await localOnly(page,base,errors);
  await page.goto(base);
  await page.waitForSelector(".story");
  await page.screenshot({ path: path + "/desktop.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: path + "/phone.png" });
  await page.setViewportSize({ width: 1440, height: 940 });
  let first = page.locator(".story").first(),
    id = await first.getAttribute("data-item");
  await first.locator(".tools button:not(.translate-row-btn)").click();
  await page.waitForSelector(".tools button:not(.translate-row-btn).chosen");
  await first.locator(".storytitle").click();
  await page.waitForSelector("dialog[open]");
  await page.waitForTimeout(550);
  await page.reload();
  await page.waitForSelector(".tools button:not(.translate-row-btn).chosen");
  assert(
    await page.locator('[data-item="' + id + '"] .storytitle.read').count(),
  );
  await page.keyboard.press("Control+k");
  await page.waitForSelector(".search input:focus");
  await page.keyboard.type("agent");
  await page.waitForTimeout(650);
  const goto = async (i) => {
    const mobileBtn = page.locator(".xf-mobile-btn");
    if (await mobileBtn.isVisible()) {
      await mobileBtn.click();
      await page.locator(`.xf-drawer .navlink`).nth(i).click();
    } else {
      const top = page.locator(`.xf-topnav [data-page="${i}"]`);
      if (await top.isVisible()) {
        await top.click();
      } else {
        await page.locator(".xf-more-btn").click();
        await page.locator(`.xf-more-menu [data-page="${i}"]`).click();
      }
    }
    await page.waitForTimeout(160);
  };
  await goto(0);
  for (let i = 1; i < 12; i++) {
    await goto(i);
    assert((await page.locator("main").innerText()).length > 8, "empty " + i);
  }
  await goto(6);
  await page.locator("select").first().selectOption("links");
  await page
    .locator("textarea")
    .first()
    .fill("https://example.org/test-fixture?utm_source=browser");
  await page.getByText("预览与查重").click();
  await page.getByText("确认导入", { exact: false }).click();
  await page.getByText("已导入 1").waitFor();
  await goto(7);
  await page.getByText("example.org").first().waitFor({ timeout: 5000 }).catch(() => {});
  const download = page.waitForEvent("download");
  await page.getByText("CSV", { exact: true }).click();
  const csv = await download;
  assert(csv.suggestedFilename().endsWith(".csv"));
  assert(readFileSync(await csv.path(),"utf8").includes("https://example.org/test-fixture"));
  for(const fmt of ["MD","JSON"]) {
    const waiting=page.waitForEvent("download");
    await page.getByText(fmt,{exact:true}).click();
    const content=readFileSync(await (await waiting).path(),"utf8");
    assert(content.includes("https://example.org/test-fixture"));
    if(fmt==="JSON")assert(JSON.parse(content).length>1);
  }
  await page.locator(".storytitle").first().click();
  await page
    .locator("dialog details[open] textarea:visible")
    .first()
    .fill("Browser journal fixture");
  await page.getByText("保存笔记与反馈").click();
  await page.waitForTimeout(500);
  await page.keyboard.press("Escape");
  await page.reload();
  await page.waitForSelector(".story");
  await page.locator(".search input").fill("Browser journal fixture");
  await page.waitForTimeout(650);
  assert.equal(await page.locator(".story").count(), 1);
  await goto(0);
  await page.getByTitle("切换主题").click();
  await page.waitForTimeout(350);
  await page.screenshot({ path: path + "/light.png" });
  await page.getByTitle("切换主题").click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(500);
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.screenshot({ path: path + "/mobile.png" });
  for (let i = 1; i < 12; i++) {
    await goto(i);
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      "overflow " + i,
    );
  }
  await page.setViewportSize({width:1440,height:940});
  await goto(1);
  await page.getByTitle("批量",{exact:true}).click();
  await page.getByTitle("选择",{exact:true}).first().click();
  await page.getByTitle("选择",{exact:true}).nth(1).click();
  await page.getByText("合并专题",{exact:true}).click();
  await page.getByText("拆分",{exact:true}).first().waitFor();
  await page.getByText("拆分",{exact:true}).first().click();
  await page.waitForTimeout(350);
  await goto(11);
  await page.getByText("保存并重新评分",{exact:true}).click();
  await page.getByText("已重算",{exact:true}).waitFor();
  await goto(7);
  await page.locator(".storytitle").first().click();
  await page.locator("dialog").getByText("有帮助",{exact:false}).first().locator("select").selectOption("true");
  await page.getByText("保存笔记与反馈").click();
  await page.getByText("已保存",{exact:true}).first().waitFor();
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1024, height: 768 });
  await goto(0);
  await page.getByTitle("English", { exact: true }).click();
  await page.getByRole("heading", { name: "Overview" }).waitFor();
  await page.screenshot({ path: path + "/tablet.png" });
  await page.keyboard.press("j");
  await page.waitForSelector("dialog[open]");
  await page.keyboard.press("k");
  await page.keyboard.press("Escape");
  const other = await fetch(base + "/api/change", {
    method: "POST",
    headers: {
      Origin: "https://example.org",
      "Content-Type": "application/json",
      "X-SignalFlow": "1",
    },
    body: "{}",
  });
  assert.equal(other.status, 403);
  console.log(path, "read/save/search/mobile OK", errors);
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await server?.close();
}
