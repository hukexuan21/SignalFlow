import { defineConfig } from "vite";
import fs from "node:fs";
import path from "node:path";

const edition = process.env.VITE_EDITION === "web" ? "web" : "local";
const siteUrl = (process.env.VITE_SITE_URL || "https://jofeie-signalflow.pages.dev").replace(/\/+$/, "");
const cfToken = (process.env.VITE_CF_ANALYTICS_TOKEN || "").trim();

function webSeoAndAssetsPlugin() {
  return {
    name: "signalflow-web-edition",
    transformIndexHtml(html: string) {
      if (edition !== "web") return html;
      const pubWeb = path.resolve(__dirname, "public-web");
      const snippetPath = path.join(pubWeb, "seo-snippet.html");
      const seoSnippet = fs.existsSync(snippetPath)
        ? fs.readFileSync(snippetPath, "utf8")
        : "";
      const metaTags = `
    <meta name="description" content="SignalFlow · 信流 — 全球AI前沿资讯与实用工具精选。免费、公开、每 3 小时自动更新，追踪 OpenAI、DeepMind、GitHub、arXiv、Hacker News 与顶级技术博主的一手信号。由 Jofeie（@Jofeie）构建。" />
    <meta name="author" content="Jofeie (@Jofeie)" />
    <meta name="robots" content="index,follow" />
    <meta name="theme-color" content="#13171f" />
    <link rel="apple-touch-icon" href="/signal.svg" />
    <link rel="canonical" href="${siteUrl}/" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="SignalFlow · 信流" />
    <meta property="og:title" content="SignalFlow · 信流 — 全球AI前沿资讯与实用工具精选" />
    <meta property="og:description" content="每 3 小时自动更新的全球 AI 前沿资讯与实用工具精选，覆盖顶级实验室、GitHub 热门开源项目与实战技巧，支持可解释评分与双语速览。" />
    <meta property="og:url" content="${siteUrl}/" />
    <meta property="og:image" content="${siteUrl}/og-card.png" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="SignalFlow · 信流 — 全球AI前沿资讯与实用工具精选" />
    <meta property="og:locale" content="zh_CN" />
    <meta property="og:locale:alternate" content="en_US" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:site" content="@Jofeie" />
    <meta name="twitter:creator" content="@Jofeie" />
    <meta name="twitter:title" content="SignalFlow · 信流 — 全球AI前沿资讯与实用工具精选" />
    <meta name="twitter:description" content="免费、公开、每 3 小时自动更新的全球 AI 前沿资讯与实用工具精选，支持中英双语速览与浏览器本地收藏。" />
    <meta name="twitter:image" content="${siteUrl}/og-card.png" />
    <meta name="twitter:image:alt" content="SignalFlow · 信流 — 全球AI前沿资讯与实用工具精选" />
    <script type="application/ld+json">{"@context":"https://schema.org","@type":"WebSite","name":"SignalFlow · 信流","alternateName":"SignalFlow","url":"${siteUrl}/","inLanguage":["zh-CN","en"],"author":{"@type":"Person","name":"Jofeie","url":"https://x.com/Jofeie","sameAs":["https://x.com/Jofeie","https://github.com/hukexuan21"]},"description":"全球AI前沿资讯与实用工具精选。免费、公开、每 3 小时自动更新。"}</script>${
      cfToken
        ? `\n    <script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token":"${cfToken}"}'></script>`
        : ""
    }`;

      const webSplash = `<div id="root">
      <div style="min-height:100vh;display:grid;place-items:center;background:#13171f;color:#f1f4f9;font:15px/1.7 -apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,'PingFang SC','Microsoft YaHei',sans-serif;">
        <div style="max-width:32rem;padding:2rem">
          <strong style="color:#8fb3ff;font-size:1.35rem;letter-spacing:-0.02em">SignalFlow · 信流</strong>
          <p>正在加载最新全球 AI 前沿资讯与实用工具精选…<br />Loading the latest AI news &amp; practical tools…</p>
          <noscript>${seoSnippet || "<p>请启用 JavaScript 查看 SignalFlow · 信流完整互动界面。</p>"}</noscript>
        </div>
      </div>
    </div>`;

      return html
        .replace(
          "<title>SignalFlow · 信流</title>",
          `<title>SignalFlow · 信流 — 全球AI前沿资讯与实用工具精选</title>${metaTags}`,
        )
        .replace(/<div id="root">[\s\S]*?<\/div>\s*<script type="module"/, `${webSplash}\n    <script type="module"`);
    },
    closeBundle() {
      if (edition !== "web") return;
      const outDir = path.resolve(__dirname, "dist-web");
      const pubWeb = path.resolve(__dirname, "public-web");
      const cfDir = path.resolve(__dirname, "cloudflare");

      const copyIfExists = (src: string, dst: string) => {
        if (!fs.existsSync(src)) return;
        const stat = fs.statSync(src);
        if (stat.isDirectory()) {
          fs.mkdirSync(dst, { recursive: true });
          for (const entry of fs.readdirSync(src)) {
            copyIfExists(path.join(src, entry), path.join(dst, entry));
          }
        } else {
          fs.mkdirSync(path.dirname(dst), { recursive: true });
          fs.copyFileSync(src, dst);
        }
      };

      // Copy public static JSON data & SEO artifacts
      copyIfExists(path.join(pubWeb, "data"), path.join(outDir, "data"));
      copyIfExists(path.join(pubWeb, "robots.txt"), path.join(outDir, "robots.txt"));
      copyIfExists(path.join(pubWeb, "sitemap.xml"), path.join(outDir, "sitemap.xml"));
      // Copy Cloudflare Pages routing & security headers
      copyIfExists(path.join(cfDir, "_redirects"), path.join(outDir, "_redirects"));
      copyIfExists(path.join(cfDir, "_headers"), path.join(outDir, "_headers"));
      // Remove local-only recovery.js from Web Edition output
      const recoveryJs = path.join(outDir, "recovery.js");
      if (fs.existsSync(recoveryJs)) fs.unlinkSync(recoveryJs);
    },
  };
}

export default defineConfig({
  base: "/",
  define: {
    __SF_EDITION__: JSON.stringify(edition),
    __SF_SITE_URL__: JSON.stringify(siteUrl),
  },
  plugins: [webSeoAndAssetsPlugin()],
});
