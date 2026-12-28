import React, { useEffect, useSyncExternalStore } from "react";
import { Languages } from "lucide-react";

// Storage is optional (private windows, quota or a restrictive browser profile).
// Keep using the selected preference for this tab if persistence is unavailable.
const temporary = new Map<string, string>();
export function loadPreference(key: string, fallback = ""): string {
  if (temporary.has(key)) return temporary.get(key)!;
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}
export function savePreference(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    temporary.delete(key);
    return true;
  } catch {
    temporary.set(key, value);
    return false;
  }
}

export let en = loadPreference("lang") === "en";
export const L = <T, U = T>(chinese: T, english: U): T | U =>
  en ? english : chinese;
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
};
const getLanguage = () => en;
function applyLanguage(useEnglish: boolean) {
  if (useEnglish === en) return;
  en = useEnglish;
  listeners.forEach((fn) => fn());
}

export function useLanguage() {
  const english = useSyncExternalStore(subscribe, getLanguage);
  useEffect(() => {
    document.documentElement.lang = english ? "en" : "zh-CN";
    document.title = english ? "SignalFlow · Local reader" : "SignalFlow · 信流";
    const sync = (e: StorageEvent) => {
      if (e.key === "lang" && (e.newValue === "en" || e.newValue === "zh"))
        applyLanguage(e.newValue === "en");
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [english]);
  return english;
}

export function LanguageSwitch({ full = false }: { full?: boolean }) {
  const [retained, remember] = React.useState(true);
  function choose(english: boolean) {
    remember(savePreference("lang", english ? "en" : "zh"));
    applyLanguage(english);
  }
  if (full) return (
    <div className="language-choice">
      <div className="segmented" role="group" aria-label={L("界面语言", "Interface language")}>
        <button lang="zh-CN" type="button" aria-pressed={!en} onClick={() => choose(false)}>简体中文</button>
        <button lang="en" type="button" aria-pressed={en} onClick={() => choose(true)}>English</button>
      </div>
      <p className="muted">
        {retained
          ? L("只切换界面语言。文章、来源和个人笔记保留原文。", "Only interface text changes. Articles, sources and personal notes stay in their original language.")
          : L("浏览器限制了本机存储。此选择仅本次有效。", "Storage is blocked. Your choice applies to this session only.")}
      </p>
    </div>
  );
  const target = en ? "中文" : "English";
  return (
    <button className="language-switch" type="button" title={target}
      aria-label={target} onClick={() => choose(!en)}>
      <Languages aria-hidden="true" />
      <span lang={en ? "zh-CN" : "en"}>{en ? "中文" : "EN"}</span>
    </button>
  );
}

// Translate only the fixed labels in historical score records. Never modify
// titles, user notes or the spelling of matched terms in the database.
const ruleLabels = [
  "官方订阅 / Publisher feed", "渠道 / Channel", "原始发布渠道 / Direct channel",
  "署名 / Byline", "仅元数据 / Metadata only", "近期推送 / Active",
  "方法或数据线索 / Evidence cues", "公告细节 / Detail cues", "操作线索 / Action cues",
  "字符 / chars", "数据线索 / data cues", "匹配 / Match", "反馈 / Feedback",
  "推送 / Push", "发布 / Published", "缺失 / Missing", "限时 / urgency",
  "促销 / discount", "引流 / sales", "广告 / promotion", "标题党 / Clickbait",
  "营销承诺 / Unqualified claim", "夸大 / Hype", "情绪 / Emotion", "渠道待核 / Unverified channel",
  "同文异址 / Repost candidate", "缺乏依据 / No evidence cues", "步骤不足 / Few steps",
  "标题与摘要词汇不重合 / Low overlap",
].sort((a,b) => b.length - a.length);
export function ruleText(text: string) {
  let result = (text || "").replace(
    "反应 / 讨论 · Reactions / Comments",
    L("互动 / 评论", "Reactions / Comments"),
  );
  for (const phrase of ruleLabels) {
    if (result.includes(phrase)) result = result.replaceAll(phrase, phrase.split(" / ")[en ? 1 : 0]);
  }
  if (!en) result = result.replace(" · Repository metadata", " · 项目元数据")
    .replace("Stars / Forks", "星标 / 分叉")
    .replace("近期推送 True", "近期推送 是").replace("近期推送 False", "近期推送 否");
  return result;
}

export function localizedMessage(s: string) {
  const parts = String(s || "").split(" / ");
  return parts.length === 2 && /[\u3400-\u9fff]/.test(parts[0]) && /^[A-Za-z]/.test(parts[1])
    ? parts[en ? 1 : 0] : String(s || "");
}
