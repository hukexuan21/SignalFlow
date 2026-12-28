import React, { useEffect, useState as state, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  PanelsTopLeft,
  Compass,
  Newspaper,
  Orbit,
  GitFork,
  Users,
  Inbox,
  Library,
  FlaskConical,
  ChartNoAxesColumn,
  Radio,
  Settings,
  PanelLeft,
  Search,
  Sun,
  Moon,
  RefreshCw,
  ChevronRight,
  ChevronLeft,
  ArrowUpRight,
  Bookmark,
  CheckCheck,
  X,
  SlidersHorizontal,
  AlignJustify,
  LayoutGrid,
  BookOpen,
  Columns2,
  Check,
  Star,
  Activity,
  ArrowRight,
  CalendarDays,
  Clock3,
  Sparkles,
  Plus,
  AudioLines,
  ChevronDown,
  Ellipsis,
  GitBranch,
  Filter,
  Layers,
  SquareCheck,
  Square,
  ArrowDownWideNarrow,
  ExternalLink,
  RadioTower,
  FileText,
  CloudDownload,
  GraduationCap,
  CalendarClock,
} from "lucide-react";
import "./style.css";
import {
  L,
  en,
  LanguageSwitch,
  loadPreference,
  savePreference,
  useLanguage,
  ruleText,
  localizedMessage,
} from "./i18n";
import {
  TranslateSwitch,
  RowTranslateButton,
  DetailTranslateButton,
  useTranslatedItem,
  useTranslatedText,
  useTranslateState,
} from "./translate";
import { CloudSync } from "./cloud";
import { StudyTracks, ReviewPlan } from "./study";
import { PaperStudio } from "./papers";
import { FocusHeader, FocusCheck, useFocusPlan, shortlist } from "./focus";
import { References } from "./references";
import {
  LocalUnavailable,
  DriveSummary,
  ReaderBoundary,
  installRecovery,
} from "./recovery";
import {
  Sources,
  Importer,
  SettingsView,
  Events,
  People,
  Brief,
  Radar,
  radar,
  LibraryTools,
  Growth,
  Journal,
  RepoInfo,
  Analysis,
} from "./extra";
export { L, en };
export const missing = () => L("缺失", "Missing");
export const names = () =>
  L(
    [
      "信息总览",
      "全球发现",
      "每日简报",
      "事件专题",
      "开源项目",
      "作者追踪",
      "Agent 收件箱",
      "个人知识库",
      "实践记录",
      "数据分析",
      "信息源管理",
      "系统设置",
      "云端同步",
      "学习专题",
      "复习计划",
      "论文拆解",
    ],
    [
      "Overview",
      "Discover",
      "Daily Brief",
      "Events",
      "GitHub Radar",
      "People",
      "Agent Inbox",
      "Library",
      "Practice",
      "Analytics",
      "Sources",
      "Settings",
      "Cloud sync",
      "Study tracks",
      "Review plan",
      "Paper Studio",
    ],
  );
const icons = [
  PanelsTopLeft,
  Compass,
  Newspaper,
  Orbit,
  GitFork,
  Users,
  Inbox,
  Library,
  FlaskConical,
  ChartNoAxesColumn,
  Radio,
  Settings,
  CloudDownload,
  GraduationCap,
  CalendarClock,
  Sparkles,
];
export const states = () =>
  Object.fromEntries(
    [
      "inbox",
      "unread",
      "read",
      "researching",
      "planned",
      "applied",
      "archived",
    ].map((v, i) => [
      v,
      L(
        ["待处理", "未读", "已读", "深入研究", "准备实践", "已经实践", "归档"][
          i
        ],
        [
          "Inbox",
          "Unread",
          "Read",
          "Researching",
          "Planned",
          "Applied",
          "Archived",
        ][i],
      ),
    ]),
  );
export const cats = (d, v) =>
  en
    ? [
        "AI News",
        "Agents & Automation",
        "AI Coding",
        "Open Source",
        "Engineering",
        "Research",
        "Startups",
        "Business",
        "AI Tools",
        "Events",
        "Freelance",
        "Learning",
        "Accounting & Data",
        "Other",
      ][d.categories.indexOf(v)] || v
    : v;
export const labels = () =>
  L(
    [
      "来源可靠性",
      "原创与一手程度",
      "实际可操作性",
      "信息密度",
      "个人需求匹配",
      "时效性",
      "社区反馈",
    ],
    [
      "Source reliability",
      "Originality",
      "Actionability",
      "Density",
      "Personal fit",
      "Freshness",
      "Community",
    ],
  );
export const level = (r) =>
  r.grade || "DCBAS"[Math.max(0, Math.min(4, Math.floor(r.score / 10) - 5))];
export const date = (t) => (t ? t.slice(0, 16).replace("T", " ") : missing());
export const num = (n) =>
  typeof n == "number" ? n.toLocaleString("en-US") : missing();
function age(t) {
  if (!t) return missing();
  const m = Math.floor((Date.now() - Date.parse(t)) / 60000);
  return m < 0
    ? date(t)
    : m < 1
      ? L("刚刚", "now")
      : m < 60
        ? m + L(" 分钟前", "m ago")
        : m < 1440
          ? Math.floor(m / 60) + L(" 小时前", "h ago")
          : m < 10080
            ? Math.floor(m / 1440) + L(" 天前", "d ago")
            : t.slice(0, 10);
}
export async function api(path: string, body?: any, signal?: AbortSignal) {
  const isRead = body === undefined;
  const request = new AbortController();
  const abort = () => request.abort();
  if (signal?.aborted) abort();
  else signal?.addEventListener("abort", abort, { once: true });
  const timer = window.setTimeout(
    abort,
    isRead ? (path === "extras" ? 8000 : 20000) : 180000,
  );
  try {
    let r: Response;
    try {
      r = await fetch("/api/" + path, {
        signal: request.signal,
        cache: "no-store",
        ...(isRead
          ? {}
          : {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "X-SignalFlow": "1",
              },
              body: JSON.stringify(body),
            }),
      });
    } catch (e) {
      if (signal?.aborted) throw e;
      if (!isRead)
        throw Error(
          L(
            "连接中断，操作结果未知。请刷新核对后再试。",
            "Connection lost. Check the result before repeating the action.",
          ),
        );
      throw Error(
        request.signal.aborted
          ? L("本机服务响应超时", "Local request timed out")
          : L("无法连接本机服务", "Local service unavailable"),
      );
    }
    let x: any;
    try {
      x = await r.json();
    } catch {
      throw Error(
        L(
          "无法读取本机响应，请刷新核对。",
          "Invalid local response. Refresh to check the result.",
        ),
      );
    }
    if (!r.ok) {
      const message =
        typeof x?.detail === "string"
          ? localizedMessage(x.detail)
          : L("请检查输入的格式和长度", "Check the input format and length");
      throw Object.assign(new Error(message), { status: r.status });
    }
    return x;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}
export function Button({ title, onClick, children, cls = "" }: any) {
  return (
    <button
      type="button"
      className={"icon " + cls}
      title={title}
      aria-label={title}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
export function Select({ value, onChange, options, title }: any) {
  return (
    <select
      aria-label={title || String(value)}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      {Object.entries(options).map(([k, v]: any) => (
        <option value={k} key={k}>
          {v}
        </option>
      ))}
    </select>
  );
}
export function Brand({ s }) {
  let color = {
    arXiv: "#c94b4b",
    "Hacker News": "#ee7828",
    Cloudflare: "#e2832e",
    DeepMind: "#466de4",
    "Hugging Face": "#db9c32",
    "Microsoft Research": "#258fbd",
    "Google Developers": "#4886d5",
    LangChain: "#4a9689",
  }[s];
  return (
    <span
      style={{ background: color }}
      className={s == "DEV Community" ? "brand devmark" : "brand"}
    >
      {s.startsWith("GitHub") ? (
        <svg viewBox="0 0 24 24" fill="currentColor">
          <path d="M12 1a11 11 0 00-3.48 21.44c.55.1.75-.24.75-.53v-2.07c-3.06.66-3.7-1.3-3.7-1.3-.5-1.26-1.22-1.6-1.22-1.6-1-.69.08-.67.08-.67 1.1.07 1.69 1.13 1.69 1.13.98 1.68 2.57 1.19 3.2.91.1-.71.38-1.19.7-1.47-2.44-.28-5.01-1.22-5.01-5.44 0-1.2.43-2.19 1.13-2.97-.11-.28-.49-1.4.11-2.92 0 0 .93-.3 3.03 1.13a10.54 10.54 0 015.5 0c2.11-1.43 3.04-1.13 3.04-1.13.6 1.52.22 2.64.11 2.92.71.78 1.14 1.77 1.14 2.97 0 4.23-2.58 5.16-5.03 5.43.39.34.74 1.01.74 2.04v3.04c0 .29.2.64.76.53A11 11 0 0012 1" />
        </svg>
      ) : s == "Vercel" ? (
        "▲"
      ) : s == "Hacker News" ? (
        "Y"
      ) : s == "arXiv" ? (
        "χ"
      ) : s == "DEV Community" ? (
        "DEV"
      ) : (
        s.slice(0, 1)
      )}
    </span>
  );
}
function Wave() {
  let ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let c = ref.current,
      g = c.getContext("2d");
    if (!g) return;
    for (let i = 0; i < 69; i++) {
      let a = i / 68;
      for (let x = 0; x < 1100; x += 6) {
        let t = x / 1100;
        let y =
          225 +
          100 * Math.sin(t * 6.3 - 1.5 + a * 1.7) +
          85 * Math.sin(t * 9.3 + a * 2.6) +
          130 * (a - 0.5) +
          55 * Math.cos(t * 11 - a * 5);
        let v = (0.25 + 0.75 * Math.sin(a * 5 + t * 6) ** 2) * (0.1 + 0.9 * t);
        g.fillStyle =
          "rgba(" +
          Math.round(57 + 95 * a) +
          ",233," +
          Math.round(167 + 62 * a) +
          "," +
          v +
          ")";
        g.beginPath();
        g.arc(x, y, 1.7, 0, Math.PI * 2);
        g.fill();
      }
    }
  }, []);
  return (
    <canvas className="wave" ref={ref} width="1100" height="430" aria-hidden />
  );
}
function Hero({ picks, open, today }) {
  let [i, set] = state(0),
    r = picks[i % picks.length];
  const tr = useTranslatedItem(r);
  if (!r) return null;
  return (
    <section className="hero">
      <Wave />
      <div className="heroBody">
        <div className="flex accent">
          <Newspaper size={16} />
          <b>
            {r.created.startsWith(today)
              ? L("今日入库精选", "Today’s arrivals")
              : L("近七天入库精选", "From the last 7 days")}
          </b>
          <span className="mono">
            0{(i % picks.length) + 1} / 0{picks.length}
          </span>
        </div>
        <button className="headline" title={r.title} onClick={() => open(r)}>
          {tr.title}
        </button>
        <div className="flex meta">
          <Brand s={r.source} />
          {r.source}
          <i /> {catsFor(r)} <i />{" "}
          <span title={date(r.published)}>{age(r.published)}</span> <i />
          <span className="accent">
            {level(r)} · {r.score}
          </span>
        </div>
      </div>
      {picks.length > 1 && (
        <div className="arrows flex">
          {[-1, 1].map((v) => (
            <Button
              key={v}
              title={v < 0 ? L("上一条", "Previous") : L("下一条", "Next")}
              onClick={() => set((i + v + picks.length) % picks.length)}
            >
              {v < 0 ? <ChevronLeft /> : <ChevronRight />}
            </Button>
          ))}
        </div>
      )}
    </section>
  );
}
let catsFor = (r) => r.category;
export function Empty({ text = L("这里暂无内容", "Nothing here yet") }) {
  return (
    <div className="empty">
      <Inbox />
      {text}
    </div>
  );
}
const EXPERT_BLOG_SOURCES = new Set([
  "Simon Willison",
  "One Useful Thing",
  "Latent Space",
  "Lil'Log",
]);
const TIPS_SOURCES = new Set([
  ...EXPERT_BLOG_SOURCES,
  "DEV Community",
  "DEV · Agents",
]);
const TIPS_CATEGORIES = new Set([
  "AI工具及使用技巧",
  "AI编程与Vibe Coding",
  "个人成长与学习方法",
]);
const TIPS_TITLE_PATTERN =
  /\b(how to|tips?|tricks?|guide|tutorial|playbook|prompt(?:s|ing)?|cheatsheet|best practices?|lessons? learned|walkthrough|hands-on|cookbook|step-by-step|claude\.md|cursor rules?)\b|技巧|教程|实战|指南|提示词|避坑|方法论|踩坑|手把手|保姆级|拆解/i;
const TIPS_BODY_PATTERN =
  /\b(how to|tips?|tricks?|guide|tutorial|playbook|workflow|prompt(?:s|ing)?|cheatsheet|best practices?|lessons? learned|walkthrough|hands-on|cookbook|step-by-step)\b|技巧|教程|实战|指南|工作流|提示词|避坑|方法论|踩坑|手把手|保姆级|拆解/i;

export type SourceGroupKey =
  | "official"
  | "expert"
  | "github"
  | "community"
  | "papers"
  | "external";

export function sourceGroup(r: any): SourceGroupKey {
  if (!r) return "official";
  const raw = String(r.source || "");
  const clean = raw.replace(/^↳\s*/, "");
  if (r.kind === "manual" || raw.startsWith("↳")) return "external";
  if (EXPERT_BLOG_SOURCES.has(clean)) return "expert";
  if (r.kind === "github") return "github";
  if (r.kind === "arxiv") return "papers";
  if (r.kind === "dev" || r.kind === "hn") return "community";
  return "official";
}

export const sourceGroupLabels = (): Record<SourceGroupKey, string> => ({
  official: L("大厂官博", "Official Blogs"),
  expert: L("大佬博客", "Expert Blogs"),
  github: L("GitHub 开源", "GitHub Repos"),
  community: L("社区讨论", "Community"),
  papers: L("学术论文", "Papers"),
  external: L("外部导入", "Imported / X"),
});

export function itemTrack(r: any): "frontier" | "tips" {
  if (!r) return "frontier";
  const src = String(r.source || "").replace(/^↳\s*/, "");
  if (TIPS_SOURCES.has(src)) return "tips";
  if (r.kind === "arxiv") return "frontier";
  const title = String(r.title || "");
  const tags = String(r.tags || "");
  const text = `${title} ${r.summary || ""} ${tags}`;
  if (r.kind === "github") {
    return /\b(prompt(?:s|ing)?|cookbook|playbook|awesome|guide|tutorial|cheatsheet|skills?|tips?)\b|技巧|教程|提示词|指南/i.test(
      `${title} ${tags}`,
    )
      ? "tips"
      : "frontier";
  }
  if (r.info?.official) {
    return TIPS_TITLE_PATTERN.test(title) ? "tips" : "frontier";
  }
  if (TIPS_CATEGORIES.has(r.category)) return "tips";
  if (TIPS_BODY_PATTERN.test(text)) return "tips";
  if (r.kind === "dev" || r.category === "高质量技术长帖") return "tips";
  return "frontier";
}

export function Row({ r, ctx }) {
  let { open, change, selected, setSelected, bulk, active, mode } = ctx;
  const tr = useTranslatedItem(r);
  const trackKind = itemTrack(r);
  return (
    <article
      className={"story " + (active == r.id ? "active" : "")}
      data-item={r.id}
    >
      {bulk && (
        <Button
          title={L("选择", "Select")}
          onClick={() =>
            setSelected(
              selected.includes(r.id)
                ? selected.filter((x) => x != r.id)
                : [...selected, r.id],
            )
          }
        >
          {selected.includes(r.id) ? <SquareCheck /> : <Square />}
        </Button>
      )}
      <div className="grow">
        <div className="flex meta">
          <Brand s={r.source} />
          <strong>{r.source}</strong>
          <i />
          <span className="metaCat">{catsFor(r)}</span>
          <i />
          <span title={date(r.info.pushed || r.published)}>
            {age(r.info.pushed || r.published)}
          </span>
          {ctx.page === 0 && ctx.tab === "today" && (
            <span className="arrival-time" title={date(r.created)}>
              {L("入库 ", "Added ")}
              {r.created.slice(11, 16)}
            </span>
          )}
          <span
            className={"track-badge " + trackKind}
            title={
              trackKind === "tips"
                ? L("大佬实用技巧", "Practitioner tips")
                : L("AI 前沿资讯", "AI frontier news")
            }
          >
            {trackKind === "tips"
              ? L("技巧", "Tips")
              : L("前沿", "Frontier")}
          </span>
          <span
            className={"score g" + level(r)}
            title={L("等级 · 规则分", "Grade · Rule score")}
          >
            {level(r)}
            {r.grade ? "*" : ""} {r.score}
          </span>
        </div>
        <button
          className={"storytitle " + (r.read_at ? "read" : "")}
          title={tr.titleTranslated ? r.title : undefined}
          onClick={() => open(r)}
        >
          {tr.title}
        </button>
        {r.summary && <div className="summary">{tr.summary}</div>}
        {ctx.page == 0 && ctx.tab == "focus" && (
          <FocusCheck r={r} focus={ctx.focus} quiet={ctx.isQuiet(r)} />
        )}
        {ctx.page == 4 && r.info.stars != null && <Growth ctx={ctx} r={r} />}
        {mode == "read" && (
          <div className="flex wrap">
            {r.tags
              .split(",")
              .filter(Boolean)
              .map((x) => (
                <small key={x}>{x}</small>
              ))}
          </div>
        )}
      </div>
      <div className="tools flex">
        <RowTranslateButton item={r} />
        <Button
          title={r.saved ? L("取消收藏", "Unsave") : L("收藏", "Save")}
          cls={r.saved ? "chosen" : ""}
          onClick={() => change([r.id], { saved: !r.saved })}
        >
          <Bookmark fill={r.saved ? "currentColor" : "none"} />
        </Button>
        <a
          title={L("打开原文", "Original")}
          href={r.url}
          target="_blank"
          rel="noreferrer"
        >
          <ArrowUpRight />
        </a>
      </div>
    </article>
  );
}
function SidebarTitle({ text }: { text: string }) {
  const tr = useTranslatedText(text);
  return <>{tr.text}</>;
}
function Right({ ctx }) {
  let { d, goto, open, T, F } = ctx;
  let ss = d.sources.filter((x) => x.enabled),
    n = ss.filter((x) => x.status == "ok").length;
  let repos = d.items
    .filter((r) => r.info.stars != null)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);
  let pending = d.items
    .filter((x) => x.state == "inbox")
    .sort((a, b) => b.score - a.score);
  function head(icon, title, to) {
    return (
      <button
        className="righthead flex"
        onClick={() => {
          goto(to);
          if (to == 7) {
            T("inbox");
            F(true);
          }
        }}
      >
        {icon}
        {title}
        <ArrowRight className="push" />
      </button>
    );
  }
  return (
    <aside className="right">
      <section>
        {head(<Activity />, L("本地采集", "Local sources"), 10)}
        <div className="flex health">
          <span className={"dot " + (n < ss.length ? "attention" : "")} />
          {d.busy ? L("采集中", "Syncing") : L("上次成功", "Last OK")}{" "}
          <strong>
            {n} / {ss.length}
          </strong>
          <span className="push">
            {num(d.total)} {L("条信息", "items")}
          </span>
        </div>
        <div className="segments">
          {ss.map((x) => (
            <b
              key={x.id}
              title={x.name + " · " + x.status}
              className={x.status}
            />
          ))}
        </div>
        <div className="flex muted">
          {L("本地采集", "Local run")} {age(d.synced)}{" "}
          {ss.length > n && (
            <button className="push amber" onClick={() => goto(10)}>
              {ss.length - n} {L("待检查", "to check")}
            </button>
          )}
        </div>
        <DriveSummary
          drive={d.drive}
          at={d.ts}
          goto={goto}
          online={!ctx.offline}
        />
      </section>
      <section className="study-shortcuts">
        {head(<GraduationCap />, L("学习专题", "Study tracks"), 13)}
        <p className="muted">
          {L(
            "财会、数据分析、自动化、商业和校园机会。",
            "Finance, analytics, automation, business and campus leads.",
          )}
        </p>
        <button className="flex review-link" onClick={() => goto(14)}>
          <CalendarClock />
          {L("复习计划", "Review plan")}
          <span className="push">
            {d.counts?.due ?? "–"} {L("待复习", "due")}
          </span>
        </button>
        <button className="flex review-link" onClick={() => goto(15)}>
          <Sparkles />
          {L("论文拆解生图", "Paper Studio")}
          <span className="push">{L("X 选题", "X Studio")}</span>
        </button>
      </section>
      <section>
        {head(<GitFork />, L("开源雷达", "GitHub Radar"), 4)}
        {repos.map((r) => (
          <button key={r.id} className="repo" onClick={() => open(r)}>
            <b><SidebarTitle text={r.title} /></b>
            <span className="flex muted">
              <span
                className="dot"
                style={{
                  background:
                    {
                      Python: "#5b9cde",
                      TypeScript: "#4488e4",
                      JavaScript: "#ecd453",
                      Rust: "#d38d6e",
                      Go: "#58c4c7",
                    }[r.info.lang] || "var(--dim)",
                }}
              />
              {r.info.lang || missing()}
              <Star size={13} />
              {num(r.info.stars)}
            </span>
          </button>
        ))}
        {!repos.length && <Empty />}
      </section>
      {d.events.length > 0 && (
        <section>
          {head(<Orbit />, L("发展中的事件", "Developing events"), 3)}
          {d.events.slice(0, 3).map((g) => (
            <button className="pending" key={g.id} onClick={() => goto(3)}>
              <SidebarTitle text={g.title} />
            </button>
          ))}
        </section>
      )}
      <section>
        {head(
          <Inbox />,
          L("待处理", "Inbox") + " · " + (d.counts?.inbox ?? pending.length),
          7,
        )}
        {pending.slice(0, 3).map((r) => (
          <button className="pending" key={r.id} onClick={() => open(r)}>
            <SidebarTitle text={r.title} />
          </button>
        ))}
      </section>
    </aside>
  );
}
export function Panel({ title, close, children }: any) {
  let dlg = useRef<HTMLDialogElement>(null),
    [warning, W] = state("");
  useEffect(() => {
    let fn = (e) => W(String(e.reason));
    window.addEventListener("unhandledrejection", fn);
    return () => window.removeEventListener("unhandledrejection", fn);
  }, []);
  useEffect(() => {
    if (document.querySelector(".splitting") && innerWidth >= 1100)
      dlg.current.show();
    else dlg.current.showModal();
  }, []);
  return (
    <dialog
      ref={dlg}
      onCancel={close}
      onClick={(e) => {
        if (
          e.target == dlg.current &&
          e.clientX < dlg.current.getBoundingClientRect().left
        )
          close();
      }}
    >
      <div className="paneltop flex">
        {title}
        <div className="flex push">
          <LanguageSwitch />
          <Button title={L("关闭", "Close")} onClick={close}>
            <X />
          </Button>
        </div>
      </div>
      <div className="pad">
        {warning && (
          <p role="alert" className="amber">
            {warning}
          </p>
        )}
        {children}
      </div>
    </dialog>
  );
}
function Detail({ ctx, initial, itemId }) {
  let { setActive, change, d } = ctx;
  let [detail, set] = state<any>(null),
    [failure, fail] = state(""),
    [retry, tryAgain] = state(0);
  useEffect(() => {
    const request = new AbortController();
    api("items/" + itemId, undefined, request.signal)
      .then((data) => {
        if (!request.signal.aborted) {
          set(data);
          fail("");
        }
      })
      .catch((error) => {
        if (!request.signal.aborted) fail(error.message);
      });
    return () => request.abort();
  }, [itemId, d, retry]);
  const r = detail?.item || initial;
  const tr = useTranslatedItem(r);
  const trState = useTranslateState();
  return (
    <Panel title={L("阅读详情", "Reader")} close={() => setActive(null)}>
      {failure && (
        <p className="warning-row" role="alert">
          {failure}
          <button className="btn" onClick={() => tryAgain((n) => n + 1)}>
            {L("重试", "Retry")}
          </button>
        </p>
      )}
      {tr.active && trState.error && (
        <p className="warning-row" role="alert">
          {trState.error}
        </p>
      )}
      {!r && !failure && (
        <p role="status">{L("正在打开文章…", "Opening article…")}</p>
      )}
      {r && (
        <>
          <div className="flex meta">
            <Brand s={r.source} />
            {r.source} · {date(r.published)}{" "}
            <span className={"track-badge " + itemTrack(r)}>
              {itemTrack(r) === "tips"
                ? L("大佬实用技巧", "Practitioner tips")
                : L("AI 前沿资讯", "AI frontier news")}
            </span>
          </div>
          <h2>{tr.title}</h2>
          {tr.titleTranslated && (
            <p className="translate-orig">{r.title}</p>
          )}
          <p className="muted">
            {r.author || missing()} · {catsFor(r)}
          </p>
          <div className="flex wrap">
            <a
              href={r.url}
              target="_blank"
              rel="noreferrer"
              className="btn primary"
            >
              {L("打开原文", "Original")}
              <ArrowUpRight />
            </a>
            <DetailTranslateButton item={r} />
            <button
              className="btn"
              onClick={() => change([r.id], { saved: !r.saved })}
            >
              <Bookmark />
              {r.saved ? L("已收藏", "Saved") : L("收藏", "Save")}
            </button>
            <Select
              value={r.state}
              options={states()}
              onChange={(state) => change([r.id], { state })}
            />
          </div>
          <p className="prose">
            {r.summary
              ? tr.summary
              : L("摘要缺失，请查看原文。", "No summary. Open original.")}
          </p>
          {r.info.discussion && (
            <a
              className="accent"
              href={r.info.discussion}
              target="_blank"
              rel="noreferrer"
            >
              Hacker News ↗
            </a>
          )}
          <p className="muted">{r.tags}</p>
          {r.info.repeat && (
            <p className="amber">
              {L(
                "相同摘要已出现，可能是转载。",
                "Duplicate excerpt · possible repost",
              )}
            </p>
          )}
          {detail && <References row={r} refs={detail.refs} />}
          <RepoInfo ctx={ctx} r={r} detail={detail} />
          <Analysis r={r} ctx={ctx} detail={detail} />
          {detail?.agent_records
            ?.filter(
              (x) =>
                !r.info.agent ||
                JSON.stringify(JSON.parse(x.payload)) !==
                  JSON.stringify(r.info.agent),
            )
            .map((x, i) => (
              <details key={i}>
                <summary>
                  {L("其他外部记录 · 未核实", "Other unverified input")} ·{" "}
                  {date(x.captured)}
                </summary>
                <pre>{JSON.stringify(JSON.parse(x.payload), null, 2)}</pre>
              </details>
            ))}
          {r.info.agent && (
            <details>
              <summary>
                {L("外部原始记录 · 未核实", "External record · Unverified")}
              </summary>
              <pre>{JSON.stringify(r.info.agent, null, 2)}</pre>
            </details>
          )}
          <details open>
            <summary>
              {L("规则评分", "Rules")} · {r.score} / 100　
              {L("置信度", "Confidence")} {r.confidence}%
            </summary>
            {r.reasons.factors.map(([v, w, msg], i) => (
              <div className="factor" key={i}>
                <div className="flex">
                  {labels()[i]}
                  <b className="push">
                    {v ?? missing()} / {w}
                  </b>
                </div>
                <span>{ruleText(msg)}</span>
              </div>
            ))}
            {r.reasons.evidence?.length > 0 && (
              <p className="muted">
                {L("证据线索", "Evidence cues")} ·{" "}
                {r.reasons.evidence.join(" · ")}
              </p>
            )}
            {r.reasons.actions?.length > 0 && (
              <p className="muted">
                {L("操作线索", "Action cues")} · {r.reasons.actions.join(" · ")}
              </p>
            )}
            {r.reasons.penalties.map(([a, b]) => (
              <p key={a}>
                {ruleText(a)} −{b}
              </p>
            ))}
            <div className="flex">
              {r.reasons.version}{" "}
              {r.grade &&
                L(
                  "* 人工评级，规则分保留",
                  "* Manual grade, rule score retained",
                )}
              <Select
                value={r.grade || ""}
                options={{
                  "": L("自动评级", "Auto grade"),
                  S: "S",
                  A: "A",
                  B: "B",
                  C: "C",
                  D: "D",
                }}
                onChange={(grade) => change([r.id], { grade })}
              />
            </div>
          </details>
          <Journal r={r} ctx={ctx} />
          {detail && (
            <details>
              <summary>
                {L("操作与评分历史", "Activity & score history")}
              </summary>
              {detail.activity.map((x, i) => (
                <p className="muted" key={"a" + i}>
                  {date(x.ts)} · {x.action}
                </p>
              ))}
              {detail.scores.map((x, i) => (
                <p key={i}>
                  {date(x.ts)} · {x.version} · {x.score} / 100 · {x.confidence}%
                </p>
              ))}
            </details>
          )}
        </>
      )}
    </Panel>
  );
}

function App() {
  useLanguage();
  let [folder, setFolder] = state(""),
    [repoQ, setRepoQ] = state("");
  let [d, setD] = state<any>(null),
    [page, setPage] = state(0),
    [q, Q] = state(""),
    [mode, setMode] = state("list"),
    [active, setActive] = state<number>(null),
    [collapsed, collapse] = state(false),
    [mobile, setMobile] = state(false),
    [msg, toast] = state(""),
    [light, theme] = state(loadPreference("theme") == "light"),
    [filter, F] = state(false),
    [src, S] = state(""),
    [cat, C] = state(""),
    [status, T] = state(""),
    [sort, O] = state("hot"),
    [min, M] = state("0"),
    [bulk, B] = state(false),
    [selected, setSelected] = state([]),
    [count, N] = state(30),
    [tab, H] = state("all"),
    [lane, setLane] = state<"all" | "frontier" | "tips">("all"),
    [srcGroup, setSrcGroup] = state<"" | SourceGroupKey>("");
  const search = useRef<HTMLInputElement>(null),
    epoch = useRef(0),
    drafts = useRef(new Map<number, any>()),
    refreshing = useRef<AbortController>(null),
    latest = useRef<() => Promise<void>>(null);
  const [offline, setOffline] = state("");
  const [statsFailed, setStatsFailed] = state(false);
  const lastStats = useRef<any>(null);
  const today = d?.ts.slice(0, 10);
  const todayOnly = page === 0 && tab === "today";
  const focus = useFocusPlan(today);
  const focusPins =
    page === 0 && tab === "focus" ? focus.plan?.ids.join(",") || "" : "";
  function goto(p) {
    setFolder("");
    setRepoQ("");
    setPage(p);
    Q("");
    S("");
    C("");
    M("0");
    T("");
    O(p == 1 ? "new" : "hot");
    F(false);
    setMobile(false);
    B(false);
    setActive(null);
    setSelected([]);
    H("all");
    setLane("all");
    setSrcGroup("");
    N(30);
    window.scrollTo(0, 0);
  }
  const home =
    page == 0 &&
    !filter &&
    !src &&
    !srcGroup &&
    !cat &&
    !status &&
    lane === "all" &&
    min == "0" &&
    sort == "hot" &&
    ["focus", "all"].includes(tab) &&
    count <= 30;
  const compact = home || [6, 10, 11, 12, 13, 14, 15].includes(page);
  async function refresh() {
    if (latest.current !== refresh) return latest.current();
    let n = ++epoch.current;
    refreshing.current?.abort();
    const request = new AbortController();
    refreshing.current = request;
    try {
      let path =
        "overview?q=" + encodeURIComponent(q) + (compact ? "&home=true" : "");
      if (focusPins) path += "&pins=" + encodeURIComponent(focusPins);
      if (todayOnly) path += "&today_only=true";
      const load = (route: string) => api(route, undefined, request.signal);
      // The library is usable even while analytics are slow or unavailable.
      const extraRequest = load("extras").catch(() => null);
      const next = await load(path);
      while (next.more) {
        if (n !== epoch.current) return;
        let batch = await load(
          path +
            "&offset=" +
            next.items.length +
            (next.ceiling != null ? "&ceiling=" + next.ceiling : ""),
        );
        if (!batch.items?.length && batch.more)
          throw Error(L("分页中断", "Could not continue pagination"));
        next.items.push(...batch.items);
        next.more = batch.more;
      }
      if (n === epoch.current && !request.signal.aborted) {
        const cached = lastStats.current ?? {
          events: [],
          runs: [],
          authors: [],
          suggestions: [],
          learned: {},
          growth: {},
          keywords: [],
          history: [],
        };
        setD({ ...next, ...cached, statsReady: !!lastStats.current });
        setOffline("");
      }
      const extra = await extraRequest;
      if (n === epoch.current && !request.signal.aborted) {
        const valid =
          extra &&
          Array.isArray(extra.daily) &&
          extra.weekly?.runs &&
          Array.isArray(extra.events);
        setStatsFailed(!valid);
        if (valid) {
          lastStats.current = extra;
          setD({ ...next, ...extra, statsReady: true });
        }
      }
    } catch (e) {
      if (n === epoch.current && !request.signal.aborted) setOffline(e.message);
    } finally {
      if (refreshing.current === request) refreshing.current = null;
    }
  }
  latest.current = refresh;
  useEffect(() => {
    ++epoch.current;
    let t = setTimeout(refresh, q ? 130 : 0);
    return () => {
      clearTimeout(t);
      refreshing.current?.abort();
    };
  }, [q, compact, focusPins, todayOnly]);
  useEffect(() => {
    const poll = () => {
      if (!document.hidden && !refreshing.current) latest.current();
    };
    let h = setInterval(
      poll,
      offline ? 5000 : d?.busy ? 2200 : statsFailed ? 15000 : 60000,
    );
    document.addEventListener("visibilitychange", poll);
    window.addEventListener("online", poll);
    window.addEventListener("pageshow", poll);
    return () => {
      clearInterval(h);
      document.removeEventListener("visibilitychange", poll);
      window.removeEventListener("online", poll);
      window.removeEventListener("pageshow", poll);
    };
  }, [d?.busy, !!offline, statsFailed]);
  useEffect(() => {
    function guard(event: BeforeUnloadEvent) {
      if (drafts.current.size) {
        event.preventDefault();
        event.returnValue = true;
      }
    }
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, []);
  useEffect(() => {
    let fn = (e) => {
      e.preventDefault();
      toast(String(e.reason));
    };
    window.addEventListener("unhandledrejection", fn);
    return () => window.removeEventListener("unhandledrejection", fn);
  }, []);
  useEffect(() => {
    let h = setTimeout(() => toast(""), 4600);
    return () => clearTimeout(h);
  }, [msg]);
  useEffect(() => {
    const choice = light ? "light" : "dark";
    document.documentElement.dataset.theme = choice;
    savePreference("theme", choice);
  }, [light]);
  async function change(ids, fields, expected?: Record<string, unknown>) {
    for (let i = 0; i < ids.length; i += 1000)
      await api("change", { ids: ids.slice(i, i + 1000), ...fields, expected });
    await refresh();
    toast(L("已更新", "Updated"));
  }
  async function sync(id = 0) {
    await api("sync?sid=" + id, {});
    toast(L("已启动采集", "Sync started"));
    setTimeout(refresh, 400);
  }
  function open(r) {
    setActive(r.id);
    if (!offline && ["unread", "inbox"].includes(r.state))
      change([r.id], { state: "read" }, { state: r.state }).catch((e) => {
        if (e.status === 409) refresh();
        else toast(e.message);
      });
  }
  let list = d?.items || [];
  if (d) catsFor = (r) => cats(d, r.category);
  let time = (r) => r.info.pushed || r.published || "";
  let blocked =
    d?.prefs.exclude
      .toLowerCase()
      .split(/[,，\n]/)
      .map((x) => x.trim())
      .filter(Boolean) || [];
  if ((page == 1 && q) || tab == "saved" || tab == "unread" || todayOnly)
    blocked = [];
  let show = list.filter(
    (r) =>
      (!cat || cat == r.category) &&
      +min <= r.score &&
      (!status || (status == "saved" ? r.saved : r.state == status)) &&
      (page > 1 ||
        !blocked.some((x) =>
          (r.title + " " + r.tags + " " + r.summary).toLowerCase().includes(x),
        )) &&
      (page != 4 || r.kind == "github") &&
      (page != 7 || !folder || folder == r.folder) &&
      (page != 8 || ["planned", "applied"].includes(r.state) || r.practice),
  );
  let order = (a, b) =>
    sort == "new"
      ? time(b).localeCompare(time(a))
      : sort == "added"
        ? b.created.localeCompare(a.created) || b.id - a.id
        : b.score - a.score || time(b).localeCompare(time(a));
  show.sort(order);
  const unique = (xs) => {
    const seen = new Set();
    return xs.filter((x) => {
      if (seen.has(x.source)) return false;
      seen.add(x.source);
      return true;
    });
  };
  const suitable = (r) =>
    r.state != "archived" && !r.reasons.promo && !r.info.repeat;
  const pool = show.filter(suitable);
  let picks = unique(
    pool
      .filter(
        (r) =>
          r.created.startsWith(today) &&
          r.score >= 70 &&
          r.kind != "github" &&
          !r.read_at,
      )
      .sort((a, b) => b.score - a.score),
  ).slice(0, 3);
  if (!picks.length && page === 0 && tab === "all" && home && d) {
    const since = Date.parse(d.ts) - 7 * 86400000;
    picks = unique(
      pool
        .filter(
          (r) =>
            !r.read_at &&
            r.kind !== "github" &&
            r.score >= 80 &&
            Date.parse(r.created) >= since &&
            Date.parse(r.created) <= Date.parse(d.ts),
        )
        .sort(
          (a, b) => b.score - a.score || b.created.localeCompare(a.created),
        ),
    ).slice(0, 3);
  }
  const isQuiet = (r) =>
    r.kind == "dev" &&
    r.info.reactions != null &&
    r.info.reactions <= 10 &&
    r.score >= 65 &&
    r.summary;
  const quiet = pool
    .filter((r) => !r.read_at && isQuiet(r))
    .sort((a, b) => b.score - a.score)[0];
  const backlog = pool
    .filter((r) => r.saved && !r.read_at)
    .sort((a, b) => a.created.localeCompare(b.created) || a.id - b.id);
  const candidates = [
    backlog[0],
    picks[0],
    quiet,
    ...picks,
    ...pool.filter((r) => !r.read_at && r.score >= 70),
    ...backlog.slice(1),
  ];
  const nextFocus = shortlist(candidates, focus.plan?.ids);
  const focusItems = (focus.plan?.ids || nextFocus)
    .map((id) => pool.find((row) => row.id === id))
    .filter(Boolean);
  useEffect(() => {
    if (
      page === 0 &&
      tab === "focus" &&
      !focus.plan &&
      nextFocus.length &&
      d?.compact &&
      !q
    )
      focus.begin(nextFocus);
  }, [page, tab, today, focusPins, d]);
  if (page == 0) {
    if (tab == "saved") show = show.filter((r) => r.saved);
    else if (todayOnly)
      show = show.filter(
        (r) => r.created.startsWith(today) && r.state !== "archived",
      );
    else if (tab == "unread")
      show = show.filter((r) => !r.read_at && r.state != "archived");
    else if (tab == "focus") show = focusItems;
    else {
      show = pool.filter((r) => !picks.includes(r) && r.score >= 60);
      if (sort == "hot") {
        const value = (r) => {
          const t = Date.parse(time(r));
          const age = (Date.parse(d.ts) - t) / 86400000;
          return (
            r.score +
            (age >= 0 ? Math.max(0, 10 - age) : 0) -
            (r.read_at ? 8 : 0)
          );
        };
        let ranked = show.sort((a, b) => value(b) - value(a));
        const first = unique(ranked.filter((r) => r.score >= 70)).slice(0, 5);
        if (quiet && ranked.includes(quiet) && !first.includes(quiet))
          first.splice(2, 0, quiet);
        for (const row of ranked) {
          if (first.length >= 10) break;
          if (
            !first.includes(row) &&
            first.filter((x) => x.source == row.source).length < 2 &&
            !first.some((x) => x.event && x.event == row.event)
          )
            first.push(row);
        }
        show = first.concat(ranked.filter((r) => !first.includes(r)));
      }
    }
  }
  const laneBase = show;
  const laneCounts =
    page === 0 || page === 1
      ? {
          all: laneBase.length,
          frontier: laneBase.filter((x) => itemTrack(x) === "frontier").length,
          tips: laneBase.filter((x) => itemTrack(x) === "tips").length,
        }
      : null;
  let lanePool =
    (page === 0 || page === 1) && lane !== "all"
      ? laneBase.filter((x) => itemTrack(x) === lane)
      : laneBase;
  const groupCounts: Array<[SourceGroupKey, number]> =
    page === 0 || page === 1
      ? (
          [
            "official",
            "expert",
            "github",
            "community",
            "papers",
            "external",
          ] as SourceGroupKey[]
        )
          .map(
            (g): [SourceGroupKey, number] => [
              g,
              lanePool.filter((x) => sourceGroup(x) === g).length,
            ],
          )
          .filter(([, n]) => n > 0)
      : [];
  const groupFilteredPool =
    (page === 0 || page === 1) && srcGroup
      ? lanePool.filter((x) => sourceGroup(x) === srcGroup)
      : lanePool;
  const sourceCountsMap: Record<string, number> = {};
  if (page === 0 || page === 1) {
    for (const x of groupFilteredPool) {
      const k = String(x.source || "");
      sourceCountsMap[k] = (sourceCountsMap[k] || 0) + 1;
    }
  }
  const sourceCounts: Array<[string, number]> = Object.entries(
    sourceCountsMap,
  ).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  show =
    page === 0 || page === 1
      ? groupFilteredPool.filter((x) => !src || x.source === src)
      : show.filter((x) => !src || x.source === src);
  let r = list.find((x) => x.id == active);
  useEffect(() => {
    function key(e) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() == "k") {
        e.preventDefault();
        setActive(null);
        setTimeout(() => search.current?.focus(), 10);
        return;
      }
      if (
        ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName) ||
        e.ctrlKey ||
        e.altKey ||
        e.metaKey
      )
        return;
      if (e.key == "Escape") {
        setMobile(false);
        setActive(null);
      }
      if (
        ["j", "k"].includes(e.key) &&
        show.length &&
        [0, 1, 4, 7, 8].includes(page)
      ) {
        let i = show.findIndex((x) => x.id == active);
        let n = Math.max(
          0,
          Math.min(show.length - 1, i + (e.key == "j" ? 1 : -1)),
        );
        open(show[n]);
        N(Math.max(n + 1, count));
        document
          .querySelector('[data-item="' + show[n].id + '"]')
          ?.scrollIntoView({ block: "nearest" });
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  let ctx = {
    offline,
    focus,
    isQuiet,
    drafts: drafts.current,
    T,
    F,
    setRepoQ,
    d,
    page,
    goto,
    refresh,
    toast,
    sync,
    change,
    open,
    selected,
    setSelected,
    bulk,
    active,
    setActive,
    mode,
    show,
    list,
    tab,
    H,
    order,
  };
  if (page == 4)
    ctx.show = show = radar(
      ctx,
      show.filter((r) =>
        (r.title + " " + r.summary + " " + r.tags)
          .toLowerCase()
          .includes(repoQ.toLowerCase()),
      ),
    );
  let all = L("全部", "All"),
    option = (xs) => Object.fromEntries(xs.map((x) => [x, x]));
  let error = msg && (
    <button className="toast" onClick={() => toast("")}>
      {msg}
    </button>
  );
  if (!d && offline)
    return <LocalUnavailable reason={offline} retry={refresh} initial />;
  if (!d)
    return (
      <div className="skeleton">
        {error}
        <p>SignalFlow</p>
        <section />
        <section />
        <section />
        {msg && (
          <button className="btn" onClick={refresh}>
            {L("重试", "Retry")}
          </button>
        )}
      </div>
    );
  return (
    <div
      className={
        "app " +
        (collapsed ? "collapsed " : "") +
        (mobile ? "mobile " : "") +
        (mode == "split" && r ? " splitting" : "")
      }
    >
      {mobile && (
        <button
          aria-label={L("关闭导航", "Close navigation")}
          className="shade"
          onClick={() => setMobile(false)}
        />
      )}
      <nav>
        <div className="logo">
          <img src="/signal.svg" />
          <b>SignalFlow</b>
        </div>
        <div className="navbody">
          {icons.map((I, i) => (
            <React.Fragment key={i}>
              {[0, 6, 10, 13].includes(i) && (
                <div className="navlabel">
                  {
                    L(
                      { 0: "工作台", 6: "个人空间", 10: "管理", 13: "学习" },
                      {
                        0: "WORKSPACE",
                        6: "PERSONAL",
                        10: "SYSTEM",
                        13: "STUDY",
                      },
                    )[i]
                  }
                </div>
              )}
              <button
                title={names()[i]}
                aria-label={names()[i]}
                aria-current={page === i ? "page" : undefined}
                className={"navlink " + (page == i ? "on" : "")}
                onClick={() => goto(i)}
              >
                <I />
                <span>{names()[i]}</span>
                {i == 7 && Boolean(d.counts?.saved) && (
                  <small className="push">{d.counts?.saved}</small>
                )}
                {i === 14 && Boolean(d.counts?.due) && (
                  <small className="push">{d.counts.due}</small>
                )}
              </button>
            </React.Fragment>
          ))}
        </div>
        <div className="local">
          <div className="avatar">SF</div>
          <div>
            <b>SignalFlow</b>
            <div className="flex muted">
              <span className={"dot" + (offline ? " disconnected" : "")} />
              {offline
                ? L("等待重新连接", "Reconnecting")
                : L("本地工作区", "Local workspace")}
            </div>
          </div>
        </div>
      </nav>
      <header>
        <Button
          title={L("切换导航", "Toggle menu")}
          onClick={() =>
            innerWidth <= 900 ? setMobile(!mobile) : collapse(!collapsed)
          }
        >
          <PanelLeft />
        </Button>
        <div role="search" className="search flex">
          <Search />
          <input
            ref={search}
            maxLength={120}
            aria-label={L("全局搜索", "Global search")}
            placeholder={L(
              "搜索信息、项目和作者…",
              "Search articles, projects, people…",
            )}
            value={q}
            onChange={(e) => {
              if (page != 1) goto(1);
              Q(e.target.value);
            }}
          />
          {q ? (
            <Button title={L("清空搜索", "Clear")} onClick={() => Q("")}>
              <X />
            </Button>
          ) : (
            <kbd>Ctrl K</kbd>
          )}
        </div>
        <div className="push flex">
          <TranslateSwitch />
          <LanguageSwitch />
          <Button title={L("切换主题", "Theme")} onClick={() => theme(!light)}>
            {light ? <Moon /> : <Sun />}
          </Button>
          <button
            className="btn sync"
            disabled={d.busy || !!offline}
            onClick={() => sync()}
            aria-label={L("本地采集", "Sync local sources")}
          >
            <RefreshCw className={d.busy ? "spin" : ""} />
            <span>{d.busy ? L("采集中", "Syncing") : L("同步", "Sync")}</span>
          </button>
        </div>
      </header>
      <main>
        {offline && <LocalUnavailable reason={offline} retry={refresh} />}
        {!offline && statsFailed && (
          <div className="warning-row stats-warning" role="status">
            <span>
              {L(
                "资讯仍可阅读。统计与简报暂时无法更新。",
                "Reading is available. Analytics and briefs couldn't refresh.",
              )}
            </span>
            <button className="btn" onClick={refresh}>
              {L("重试", "Retry")}
            </button>
          </div>
        )}
        {drafts.current.size > 0 && !active && (
          <div className="warning-row draft-row" role="status">
            <span>
              {L(
                "本页有未保存的笔记草稿，刷新后会丢失。",
                "Unsaved notes in this tab will be lost on reload.",
              )}
            </span>
            <button
              className="btn"
              onClick={() => setActive(drafts.current.keys().next().value)}
            >
              {L("继续编辑", "Resume")} · {drafts.current.size}
            </button>
          </div>
        )}
        <div className="heading flex">
          <h1>{names()[page]}</h1>
          {page == 0 && (
            <button
              className={"btn focusToggle " + (tab == "focus" ? "chosen" : "")}
              aria-pressed={tab == "focus"}
              onClick={() => {
                B(false);
                setSelected([]);
                H(tab == "focus" ? "all" : "focus");
                N(30);
                S("");
                C("");
                M("0");
                T("");
                O("hot");
                F(false);
              }}
            >
              <Clock3 />
              {L("20 分钟", "20 min")}
              {focus.plan && tab !== "focus" && (
                <small>
                  {focus.plan.done.length}/{focus.plan.ids.length}
                </small>
              )}
            </button>
          )}
          {page == 0 && (
            <span className="muted flex calendar">
              <CalendarDays />
              {new Date(d.ts).toLocaleDateString(en ? "en-US" : "zh-CN", {
                month: "long",
                day: "numeric",
                weekday: "long",
                timeZone: "Asia/Shanghai",
              })}
            </span>
          )}
        </div>
        <div className={page == 0 ? "cols" : ""}>
          <div className="content">
            {page == 10 && <Sources ctx={ctx} />}
            {!d.statsReady &&
              !statsFailed &&
              [2, 3, 5, 9, 11].includes(page) && (
                <p className="muted" role="status">
                  {L("正在加载辅助数据…", "Loading supporting data…")}
                </p>
              )}
            {page == 11 && d.statsReady && <SettingsView ctx={ctx} />}
            {page == 12 && <CloudSync ctx={ctx} />}
            {page == 13 && <StudyTracks ctx={ctx} />}
            {page == 14 && <ReviewPlan ctx={ctx} />}
            {page == 15 && <PaperStudio ctx={ctx} />}
            {page == 6 && <Importer ctx={ctx} />}
            {page == 3 && d.statsReady && <Events ctx={ctx} />}
            {page == 5 && d.statsReady && <People ctx={ctx} />}
            {d.statsReady && (page == 2 || page == 9) && (
              <Brief key={page} ctx={ctx} />
            )}
            {page == 4 && <Radar ctx={ctx} />}
            {(page == 7 || page == 8) && (
              <LibraryTools ctx={ctx} folder={folder} setFolder={setFolder} />
            )}
            {page == 0 && tab == "all" && (
              <Hero picks={picks} open={open} today={today} />
            )}
            {page == 0 && tab == "focus" && (
              <FocusHeader
                focus={focus}
                another={nextFocus}
                visible={focusItems.length}
              />
            )}
            {[0, 1, 4, 7, 8].includes(page) && (
              <>
                <div className="toolbar flex wrap">
                  {page == 0 ? (
                    <div
                      className="tabs flex feed-tabs"
                      role="group"
                      aria-label={L("信息流范围", "Feed selection")}
                    >
                      {Object.entries({
                        all: L("推荐流", "For you"),
                        today: L("今日入库", "Today"),
                        unread: L("未读", "Unread"),
                        saved: L("已收藏", "Saved"),
                      }).map(([k, v]) => (
                        <button
                          className={tab == k ? "sel" : ""}
                          aria-pressed={tab === k}
                          data-tab={k}
                          key={k}
                          onClick={() => {
                            if (k === "today") O("added");
                            else if (todayOnly) O("hot");
                            setSelected([]);
                            B(false);
                            H(k);
                            N(30);
                            S("");
                            C("");
                            T("");
                            M("0");
                            F(false);
                          }}
                        >
                          {v}
                          {k === "today" && d.counts?.today != null && (
                            <span className="today-number">
                              {num(d.counts.today)}
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <b>
                      {num(show.length)} {L("条内容", "items")}
                    </b>
                  )}
                  <div className="flex push controls">
                    {tab !== "focus" && (
                      <>
                        <Button
                          title={L("筛选", "Filter")}
                          cls={filter ? "chosen" : ""}
                          onClick={() => F(!filter)}
                        >
                          <SlidersHorizontal />
                        </Button>
                        <Button
                          title={L("批量", "Batch")}
                          cls={bulk ? "chosen" : ""}
                          onClick={() => B(!bulk)}
                        >
                          <SquareCheck />
                        </Button>
                      </>
                    )}
                    <div className="group flex">
                      {[AlignJustify, LayoutGrid, BookOpen, Columns2].map(
                        (I, i) => (
                          <Button
                            key={i}
                            title={
                              L(
                                ["紧凑列表", "瀑布流", "阅读模式", "分栏阅读"],
                                ["Compact", "Grid", "Reading", "Split"],
                              )[i]
                            }
                            cls={
                              mode == ["list", "grid", "read", "split"][i]
                                ? "chosen"
                                : ""
                            }
                            onClick={() =>
                              setMode(["list", "grid", "read", "split"][i])
                            }
                          >
                            <I />
                          </Button>
                        ),
                      )}
                    </div>
                  </div>
                </div>
                {(page === 0 || page === 1) && laneCounts && tab !== "focus" && (
                  <div
                    className="lane-bar flex wrap"
                    role="group"
                    aria-label={L("双轨内容分类", "Dual-track content filter")}
                  >
                    {(
                      [
                        ["all", L("全部内容", "All"), laneCounts.all],
                        ["frontier", L("AI 前沿资讯", "AI Frontier"), laneCounts.frontier],
                        ["tips", L("大佬实用技巧", "Expert Tips"), laneCounts.tips],
                      ] as const
                    ).map(([k, label, n]) => (
                      <button
                        key={k}
                        type="button"
                        data-lane={k}
                        className={"lane-pill " + k + (lane === k ? " on" : "")}
                        aria-pressed={lane === k}
                        onClick={() => {
                          setLane(k);
                          setSrcGroup("");
                          S("");
                          N(30);
                        }}
                      >
                        <span>{label}</span>
                        <small>{num(n)}</small>
                      </button>
                    ))}
                  </div>
                )}
                {(page === 0 || page === 1) &&
                  laneCounts &&
                  tab !== "focus" &&
                  (groupCounts.length > 1 || sourceCounts.length > 1) && (
                    <div
                      className="source-filter-panel"
                      aria-label={L("按来源分类", "Filter by source")}
                    >
                      {groupCounts.length > 1 && (
                        <div className="source-subbar flex wrap">
                          <span className="source-sublabel">
                            {L("来源分类", "Source type")}
                          </span>
                          <button
                            type="button"
                            data-source-group=""
                            className={"src-chip" + (!srcGroup ? " on" : "")}
                            aria-pressed={!srcGroup}
                            onClick={() => {
                              setSrcGroup("");
                              S("");
                              N(30);
                            }}
                          >
                            {L("全部类型", "All types")}
                            <small>{num(lanePool.length)}</small>
                          </button>
                          {groupCounts.map(([g, n]) => (
                            <button
                              key={g}
                              type="button"
                              data-source-group={g}
                              className={
                                "src-chip group-" +
                                g +
                                (srcGroup === g ? " on" : "")
                              }
                              aria-pressed={srcGroup === g}
                              onClick={() => {
                                setSrcGroup(srcGroup === g ? "" : g);
                                S("");
                                N(30);
                              }}
                            >
                              {sourceGroupLabels()[g]}
                              <small>{num(n)}</small>
                            </button>
                          ))}
                        </div>
                      )}
                      {sourceCounts.length > 1 && (
                        <div className="source-subbar flex wrap">
                          <span className="source-sublabel">
                            {L("具体来源", "Source")}
                          </span>
                          <button
                            type="button"
                            data-source=""
                            className={"src-chip" + (!src ? " on" : "")}
                            aria-pressed={!src}
                            onClick={() => {
                              S("");
                              N(30);
                            }}
                          >
                            {L("全部来源", "All sources")}
                            <small>{num(groupFilteredPool.length)}</small>
                          </button>
                          {sourceCounts.map(([name, n]) => (
                            <button
                              key={name}
                              type="button"
                              data-source={name}
                              className={
                                "src-chip" + (src === name ? " on" : "")
                              }
                              aria-pressed={src === name}
                              onClick={() => {
                                S(src === name ? "" : name);
                                N(30);
                              }}
                            >
                              {name}
                              <small>{num(n)}</small>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                {filter && (
                  <div className="filters flex wrap">
                    <Select
                      value={src}
                      onChange={S}
                      options={{
                        "": L("全部来源", "All sources"),
                        ...option(list.map((x) => x.source)),
                      }}
                    />
                    <Select
                      value={cat}
                      onChange={C}
                      options={{
                        "": L("全部分类", "Categories"),
                        ...Object.fromEntries(
                          d.categories.map((x) => [x, cats(d, x)]),
                        ),
                      }}
                    />
                    <Select
                      value={status}
                      onChange={T}
                      options={{
                        "": L("全部状态", "All states"),
                        ...states(),
                        saved: L("已收藏", "Saved"),
                      }}
                    />
                    <Select
                      value={min}
                      onChange={M}
                      options={{
                        0: L("全部评分", "All scores"),
                        60: "60+",
                        70: "70+",
                        80: "80+",
                        90: "90+",
                      }}
                    />
                    <Select
                      value={sort}
                      onChange={O}
                      options={{
                        hot: L("推荐", "Rank"),
                        new: L("最新发布", "Latest"),
                        added: L("最近采集", "Collected"),
                      }}
                    />
                  </div>
                )}
                {bulk && (
                  <div className="flex filters wrap">
                    <button
                      className="btn"
                      onClick={() =>
                        setSelected(show.slice(0, count).map((x) => x.id))
                      }
                    >
                      {L("选择已显示", "Select visible")}
                    </button>
                    <span>{selected.length}</span>
                    <button
                      className="btn"
                      disabled={selected.length < 2}
                      onClick={async () => {
                        await api("events", { ids: selected });
                        await refresh();
                        goto(3);
                      }}
                    >
                      {L("合并专题", "Group")}
                    </button>
                    {["saved", "read", "archived"].map((k) => (
                      <button
                        className="btn"
                        key={k}
                        disabled={!selected.length}
                        onClick={() => {
                          change(
                            selected,
                            k == "saved" ? { saved: true } : { state: k },
                          );
                          setSelected([]);
                        }}
                      >
                        {states()[k] || L("收藏", "Save")}
                      </button>
                    ))}
                  </div>
                )}
                {todayOnly && (
                  <p className="arrival-info">
                    {L(
                      "按北京时间入库日期筛选，包含所有评分，已排除归档。",
                      "Collected today in Beijing time, across all scores. Archived items are excluded.",
                    )}
                  </p>
                )}
                {page == 0 && tab == "saved" && (
                  <p className="muted">
                    {L("未读且未归档", "Unread outside archive")} ·{" "}
                    {d.counts?.backlog}
                  </p>
                )}
                <div
                  className={
                    "feed " + mode + (tab == "focus" ? " focusList" : "")
                  }
                >
                  {show.slice(0, count).map((x) => (
                    <Row key={x.id} r={x} ctx={ctx} />
                  ))}
                </div>
                {!show.length &&
                  tab !== "focus" &&
                  (todayOnly && !d.today_only && !offline ? (
                    <p role="status">
                      {L("正在读取今日资讯…", "Loading today’s arrivals…")}
                    </p>
                  ) : (
                    <Empty
                      text={
                        todayOnly && !d.counts?.today
                          ? L(
                              "今天还没有新入库的资讯。",
                              "Nothing has arrived today.",
                            )
                          : undefined
                      }
                    />
                  ))}
                {page == 0 &&
                  home &&
                  tab == "all" &&
                  show.length <= count &&
                  d.total > list.length && (
                    <button className="btn more" onClick={() => goto(1)}>
                      {L("查看全部来源", "Browse all sources")}
                    </button>
                  )}
                {show.length > count && (
                  <button className="btn more" onClick={() => N(count + 30)}>
                    {L("显示更多", "Load more")}
                  </button>
                )}
              </>
            )}
          </div>
          {page == 0 && <Right ctx={ctx} />}
        </div>
      </main>
      {active && <Detail key={active} initial={r} itemId={active} ctx={ctx} />}
      {error}
    </div>
  );
}
createRoot(document.getElementById("root")).render(
  <ReaderBoundary>
    <App />
  </ReaderBoundary>,
);
installRecovery();
