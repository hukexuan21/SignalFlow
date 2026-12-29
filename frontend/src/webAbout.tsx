import React, { useEffect, useState } from "react";
import {
  ArrowUpRight,
  Bookmark,
  CheckCircle2,
  Clock3,
  Download,
  ExternalLink,
  GitFork,
  Globe,
  History,
  MessageSquareWarning,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import { BRAND } from "./edition";
import { L } from "./i18n";
import {
  PublicMeta,
  clearWebReadHistory,
  fetchPublicMeta,
} from "./webData";

export function WebBrandPromoCard({
  goto,
  total,
  okSources,
  totalSources,
}: {
  goto: (page: number) => void;
  total: number;
  okSources: number;
  totalSources: number;
}) {
  return (
    <section className="xf-promo-card">
      <div className="xf-promo-inner">
        <div className="xf-promo-kicker">
          <Sparkles size={12} />
          {L("开源 · 免费 · 每 3 小时更新", "Open Source · Free · 3h Auto-Sync")}
        </div>
        <h3>{L("SignalFlow · 信流", "SignalFlow")}</h3>
        <p>
          {L(
            `由 ${BRAND.author}（${BRAND.xHandle}）构建的公开 AI 情报站。当前追踪 ${okSources}/${totalSources} 个公开信源、收录 ${total} 条信号，完整本地版已开源。`,
            `Built by ${BRAND.author} (${BRAND.xHandle}). Tracking ${okSources}/${totalSources} public sources (${total} signals). Full local edition is open-source.`,
          )}
        </p>
        <div className="xf-promo-actions">
          <a
            className="xf-promo-btn"
            href={BRAND.xUrl}
            target="_blank"
            rel="noreferrer"
          >
            <ExternalLink />
            <span>{L(`关注作者 X · ${BRAND.xHandle}`, `Follow ${BRAND.xHandle} on X`)}</span>
            <span className="push">X ↗</span>
          </a>
          <a
            className="xf-promo-btn"
            href={BRAND.githubUrl}
            target="_blank"
            rel="noreferrer"
          >
            <GitFork />
            <span>{L("GitHub 开源 · 下载本地完整版", "GitHub · Local Full Edition")}</span>
            <span className="push">Star ↗</span>
          </a>
          <button
            type="button"
            className="xf-promo-btn"
            onClick={() => goto(16)}
          >
            <Globe />
            <span>{L("关于本站 · 信源透明度与反馈", "About · Transparency & Feedback")}</span>
            <span className="push">→</span>
          </button>
        </div>
      </div>
    </section>
  );
}

export function WebLibraryTools({
  subtab,
  setSubtab,
  savedItems,
  readItems,
  onClearHistory,
}: {
  subtab: "saved" | "history";
  setSubtab: (v: "saved" | "history") => void;
  savedItems: any[];
  readItems: any[];
  onClearHistory: () => void;
}) {
  const exportSaved = (fmt: "json" | "md") => {
    const list = subtab === "saved" ? savedItems : readItems;
    const text =
      fmt === "json"
        ? JSON.stringify(
            list.map((x) => ({
              title: x.title_zh || x.title,
              original_title: x.title,
              source: x.source,
              category: x.category,
              score: x.score,
              url: x.url,
              published: x.published,
            })),
            null,
            2,
          )
        : list
            .map(
              (x) =>
                `- [${x.title_zh || x.title}](${x.url}) — ${x.source} (${x.score})`,
            )
            .join("\n");
    const blob = new Blob([text], {
      type: fmt === "json" ? "application/json;charset=utf-8" : "text/markdown;charset=utf-8",
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `signalflow-${subtab}.${fmt}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  return (
    <div className="xf-web-lib-bar flex wrap">
      <div className="segmented" role="group" aria-label={L("本地记录分类", "Local records")}>
        <button
          type="button"
          aria-pressed={subtab === "saved"}
          onClick={() => setSubtab("saved")}
        >
          <Bookmark size={14} style={{ verticalAlign: "-2px", marginRight: 5 }} />
          {L("浏览器收藏", "Saved")}
          <span>{savedItems.length}</span>
        </button>
        <button
          type="button"
          aria-pressed={subtab === "history"}
          onClick={() => setSubtab("history")}
        >
          <History size={14} style={{ verticalAlign: "-2px", marginRight: 5 }} />
          {L("阅读历史", "History")}
          <span>{readItems.length}</span>
        </button>
      </div>
      <span className="muted">
        {L(
          "仅保存在当前浏览器本地（localStorage），不上传服务器",
          "Stored locally in your browser (localStorage) — never uploaded",
        )}
      </span>
      <div className="flex push">
        <button
          type="button"
          className="btn"
          disabled={!(subtab === "saved" ? savedItems.length : readItems.length)}
          onClick={() => exportSaved("md")}
        >
          <Download />
          MD
        </button>
        <button
          type="button"
          className="btn"
          disabled={!(subtab === "saved" ? savedItems.length : readItems.length)}
          onClick={() => exportSaved("json")}
        >
          <Download />
          JSON
        </button>
        {subtab === "history" && readItems.length > 0 && (
          <button
            type="button"
            className="btn"
            onClick={() => {
              clearWebReadHistory();
              onClearHistory();
            }}
          >
            <Trash2 />
            {L("清空历史", "Clear")}
          </button>
        )}
      </div>
    </div>
  );
}

export function WebAboutPage({ d }: { d: any }) {
  const [meta, setMeta] = useState<PublicMeta | null>(null);
  useEffect(() => {
    fetchPublicMeta().then(setMeta);
  }, []);

  const sources = meta?.sources || d?.sources || [];
  const updated = meta?.updated_at || d?.ts || "";
  const okCount = sources.filter((s: any) => s.status === "ok" || s.status === "partial").length;

  return (
    <div className="xf-about">
      <section className="xf-about-hero">
        <div className="xf-about-kicker">
          <Sparkles size={13} />
          {L("关于 SignalFlow · 信流", "About SignalFlow")}
        </div>
        <h2>
          {L(
            "帮你在喧嚣的 AI 信息流里，只看值得阅读、学习与落地的一手信号",
            "Cut through AI noise — surface first-hand signals worth reading, learning, and shipping",
          )}
        </h2>
        <p>
          {L(
            "SignalFlow · 信流是面向中文与全球读者的「全球 AI 前沿资讯与实用工具精选」公开站，开源、免费、每 3 小时自动更新。所有条目均来自官方博客 RSS、GitHub、arXiv、Hacker News 与精选技术作者，按可解释规则打分并附带原文直达链接。",
            "SignalFlow is an open-source, free curated reader for global AI news and practical tools, updated automatically every 3 hours from official blogs, GitHub, arXiv, Hacker News, and curated practitioners with explainable ranking and verified source links.",
          )}
        </p>
        <div className="xf-about-actions flex wrap">
          <a
            className="btn primary"
            href={BRAND.xUrl}
            target="_blank"
            rel="noreferrer"
          >
            {L(`作者 X：${BRAND.xHandle}`, `Author on X: ${BRAND.xHandle}`)}
            <ArrowUpRight />
          </a>
          <a
            className="btn"
            href={BRAND.githubUrl}
            target="_blank"
            rel="noreferrer"
          >
            <GitFork />
            {L("GitHub 开源仓库（含本地完整版）", "GitHub Repository (Local Edition)")}
            <ArrowUpRight />
          </a>
          <a
            className="btn"
            href={BRAND.issuesUrl}
            target="_blank"
            rel="noreferrer"
          >
            <MessageSquareWarning />
            {L("问题反馈 / 推荐信源", "Report Issue / Suggest Source")}
            <ArrowUpRight />
          </a>
        </div>
      </section>

      <div className="xf-about-grid">
        <section className="xf-side-card">
          <h3>
            <ShieldCheck size={16} style={{ verticalAlign: "-3px", marginRight: 7, color: "var(--accent)" }} />
            {L("隐私与数据原则", "Privacy & Editorial Principles")}
          </h3>
          <ul className="xf-about-list">
            <li>
              {L(
                "仅展示公开摘要与元数据，不抓取或转载未经授权的全文，每条内容强制保留原始来源链接。",
                "Displays brief editorial excerpts and metadata only — never full-text scraping; every entry links directly to its original publisher.",
              )}
            </li>
            <li>
              {L(
                "访客收藏与阅读历史仅存在你自己的浏览器 localStorage 中，无需注册、不收集私人数据。",
                "Bookmarks and reading history stay strictly inside your browser's localStorage — no sign-up required.",
              )}
            </li>
            <li>
              {L(
                "公网版与本地个人完整版彻底隔离，不包含任何私人笔记、本地数据库或后台写入接口。",
                "Strictly isolated from the Local Edition — zero personal notes, local database files, or backend write endpoints.",
              )}
            </li>
          </ul>
        </section>

        <section className="xf-side-card">
          <h3>
            <Clock3 size={16} style={{ verticalAlign: "-3px", marginRight: 7, color: "var(--accent)" }} />
            {L("双版本说明", "Dual-Edition Architecture")}
          </h3>
          <ul className="xf-about-list">
            <li>
              <strong>{L("Web Edition（当前公网轻量版）", "Web Edition (Current)")}</strong>：
              {L(
                "零成本静态托管、每 3 小时 GitHub Actions 自动增量采集、双语预翻译与质量门禁回滚保护。",
                "Zero-cost static hosting, 3-hour GitHub Actions incremental sync, pre-translated bilingual feed, and automatic rollback protection.",
              )}
            </li>
            <li>
              <strong>{L("Local Edition（本地个人完整版）", "Local Edition (Self-Hosted)")}</strong>：
              {L(
                "包含本地 SQLite FTS5 全文库、私人知识库与笔记、论文拆解与 X 生图工坊、学习专题与间隔复习计划。可从 GitHub 一键本地部署。",
                "Includes SQLite FTS5 search, personal notes & knowledge base, Paper Studio, Study Tracks, and spaced review. Self-host anytime from GitHub.",
              )}
            </li>
          </ul>
        </section>
      </div>

      <section className="xf-side-card">
        <div className="flex wrap" style={{ marginBottom: 12 }}>
          <h3 style={{ margin: 0 }}>
            <CheckCircle2 size={16} style={{ verticalAlign: "-3px", marginRight: 7, color: "var(--accent)" }} />
            {L("公开信源运行状态", "Public Source Health")}
          </h3>
          <span className="muted push" style={{ fontVariantNumeric: "tabular-nums" }}>
            {L("最近成功更新：", "Last updated: ")}
            {updated ? `${updated.replace("T", " ").slice(0, 19)} ${L("北京时间", "UTC+8")}` : "–"} ·{" "}
            {okCount} / {sources.length} {L("正常", "healthy")}
          </span>
        </div>
        <div className="xf-source-health-grid">
          {sources.map((s: any) => (
            <div key={s.id || s.name} className="xf-sh-item">
              <span
                className={
                  "dot " +
                  (s.status === "ok"
                    ? ""
                    : s.status === "partial"
                      ? "attention"
                      : "disconnected")
                }
              />
              <strong>{s.name}</strong>
              <span className="muted">{s.kind}</span>
              <span className="push muted" style={{ fontVariantNumeric: "tabular-nums" }}>
                {s.status}
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
