import React, { useEffect, useSyncExternalStore } from "react";
import { Languages, LoaderCircle } from "lucide-react";
import { IS_WEB } from "./edition";
import { L, loadPreference, savePreference } from "./i18n";

const PREF_KEY = "sf-zh-translate";

let globalEnabled = loadPreference(PREF_KEY) !== "0";
const cache = new Map<string, string>();
const inflight = new Set<string>();
const pendingQueue = new Set<string>();
const itemOverrides = new Map<number, boolean>();
let lastError = "";
let flushTimer: number | null = null;
let revision = 0;

type Snapshot = {
  enabled: boolean;
  loadingCount: number;
  error: string;
  revision: number;
};

let snapshot: Snapshot = {
  enabled: globalEnabled,
  loadingCount: 0,
  error: "",
  revision: 0,
};

const listeners = new Set<() => void>();

function emit() {
  revision += 1;
  snapshot = {
    enabled: globalEnabled,
    loadingCount: inflight.size + pendingQueue.size,
    error: lastError,
    revision,
  };
  listeners.forEach((fn) => fn());
}

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};

const getSnapshot = () => snapshot;

export function needsTranslation(text?: string | null): boolean {
  const s = (text || "").trim();
  if (!s) return false;
  if (/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(s)) return false;
  if (/^https?:\/\/\S+$/.test(s)) return false;
  let asciiLetters = 0;
  let cjk = 0;
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if ((code >= 65 && code <= 90) || (code >= 97 && code <= 122)) {
      asciiLetters += 1;
    } else if (code >= 0x4e00 && code <= 0x9fff) {
      cjk += 1;
    }
  }
  if (asciiLetters < 3) return false;
  if (cjk >= 4 && cjk / Math.max(1, cjk + asciiLetters) >= 0.35) return false;
  return true;
}

export function seedTranslations(pairs: Array<[string, string]>) {
  let changed = false;
  for (const [orig, zh] of pairs) {
    const k = (orig || "").trim();
    const v = (zh || "").trim();
    if (k && v && cache.get(k) !== v) {
      cache.set(k, v);
      changed = true;
    }
  }
  if (changed) emit();
}

async function flushBatch() {
  flushTimer = null;
  if (IS_WEB) {
    pendingQueue.clear();
    return;
  }
  if (!pendingQueue.size) return;
  const batch: string[] = [];
  for (const text of Array.from(pendingQueue)) {
    pendingQueue.delete(text);
    if (!cache.has(text) && !inflight.has(text)) {
      inflight.add(text);
      batch.push(text);
      if (batch.length >= 20) break;
    }
  }
  if (pendingQueue.size && flushTimer === null) {
    flushTimer = window.setTimeout(flushBatch, 60);
  }
  if (!batch.length) {
    emit();
    return;
  }
  emit();
  try {
    const res = await fetch("/api/translate", {
      method: "POST",
      cache: "no-store",
      headers: {
        "Content-Type": "application/json",
        "X-SignalFlow": "1",
      },
      body: JSON.stringify({ texts: batch }),
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = await res.json();
    const map = data?.translations || {};
    for (const [orig, zh] of Object.entries(map)) {
      if (typeof zh === "string" && zh.trim()) {
        cache.set(orig, zh);
      }
    }
    if (data?.errors > 0 && Object.keys(map).length === 0) {
      lastError = L(
        "中文翻译暂时不可用，请检查网络或代理后重试。",
        "Chinese translation is temporarily unavailable. Check your network and retry.",
      );
    } else {
      lastError = "";
    }
  } catch {
    lastError = L(
      "中文翻译请求失败，请确认本机服务与网络正常。",
      "Translation request failed. Check local service and network.",
    );
  } finally {
    for (const text of batch) {
      inflight.delete(text);
    }
    emit();
  }
}

export function enqueueTranslation(texts: Array<string | undefined | null>) {
  if (IS_WEB) return;
  const incoming: string[] = [];
  for (const raw of texts) {
    const s = (raw || "").trim();
    if (!s || !needsTranslation(s) || cache.has(s) || inflight.has(s)) {
      continue;
    }
    if (pendingQueue.has(s)) {
      pendingQueue.delete(s);
    }
    incoming.push(s);
  }
  if (incoming.length) {
    const rest = Array.from(pendingQueue);
    pendingQueue.clear();
    for (const s of incoming) pendingQueue.add(s);
    for (const s of rest) pendingQueue.add(s);
    lastError = "";
    if (flushTimer === null) {
      flushTimer = window.setTimeout(flushBatch, 35);
    }
    emit();
  }
}

export function toggleGlobalTranslate() {
  globalEnabled = !globalEnabled;
  itemOverrides.clear();
  lastError = "";
  savePreference(PREF_KEY, globalEnabled ? "1" : "0");
  emit();
}

export function isItemTranslated(id: number): boolean {
  return itemOverrides.has(id) ? itemOverrides.get(id)! : globalEnabled;
}

export function toggleItemTranslate(id: number, texts?: Array<string | undefined | null>) {
  const next = !isItemTranslated(id);
  itemOverrides.set(id, next);
  lastError = "";
  if (next && texts) {
    enqueueTranslation(texts);
  }
  emit();
}

export function useTranslateState() {
  return useSyncExternalStore(subscribe, getSnapshot);
}

export function useTranslatedText(text: string | undefined | null, active?: boolean) {
  const snap = useTranslateState();
  const want = active ?? snap.enabled;
  const trimmed = (text || "").trim();
  const translatable = needsTranslation(trimmed);
  const translated = want && translatable ? cache.get(trimmed) : undefined;
  const loading = want && translatable && !translated && (inflight.has(trimmed) || pendingQueue.has(trimmed));

  useEffect(() => {
    if (want && translatable && !cache.has(trimmed)) {
      enqueueTranslation([trimmed]);
    }
  }, [want, translatable, trimmed]);

  return {
    text: translated || text || "",
    translated: Boolean(translated && translated !== trimmed),
    loading,
  };
}

export function useTranslatedItem(
  item: { id: number; title?: string; summary?: string } | null | undefined,
) {
  useTranslateState();
  const id = item?.id ?? 0;
  const active = id ? isItemTranslated(id) : false;
  const titleState = useTranslatedText(item?.title, active);
  const summaryState = useTranslatedText(item?.summary, active);
  const needsAny = needsTranslation(item?.title) || needsTranslation(item?.summary);

  return {
    active,
    needsAny,
    title: titleState.text,
    summary: summaryState.text,
    titleTranslated: titleState.translated,
    summaryTranslated: summaryState.translated,
    loading: titleState.loading || summaryState.loading,
    toggle: () => {
      if (item) toggleItemTranslate(item.id, [item.title, item.summary]);
    },
  };
}

export function TranslateSwitch() {
  const snap = useTranslateState();
  const busy = snap.enabled && snap.loadingCount > 0;
  const label = busy
    ? L("翻译中…", "Translating…")
    : snap.enabled
      ? L("中文译文", "ZH On")
      : L("中文翻译", "Translate ZH");
  const title = snap.enabled
    ? L("已开启文章中文翻译，点击切换回原文", "Chinese translation is on. Click to show originals")
    : L("一键将英文标题与摘要翻译为中文", "Translate English titles and summaries into Chinese");

  return (
    <button
      className={"translate-switch" + (snap.enabled ? " active" : "")}
      type="button"
      aria-pressed={snap.enabled}
      title={title}
      aria-label={title}
      onClick={toggleGlobalTranslate}
    >
      {busy ? <LoaderCircle className="spin" aria-hidden="true" /> : <Languages aria-hidden="true" />}
      <span>{label}</span>
    </button>
  );
}

export function RowTranslateButton({
  item,
}: {
  item: { id: number; title?: string; summary?: string };
}) {
  const tr = useTranslatedItem(item);
  if (!tr.needsAny) return null;
  const title = tr.active
    ? L("显示原文", "Show original")
    : L("翻译成中文", "Translate to Chinese");
  return (
    <button
      type="button"
      className={"icon translate-row-btn" + (tr.active ? " chosen" : "")}
      aria-pressed={tr.active}
      title={title}
      aria-label={title}
      onClick={(e) => {
        e.stopPropagation();
        tr.toggle();
      }}
    >
      {tr.loading ? <LoaderCircle className="spin" aria-hidden="true" /> : <span className="translate-char">译</span>}
    </button>
  );
}

export function DetailTranslateButton({
  item,
}: {
  item: { id: number; title?: string; summary?: string };
}) {
  const tr = useTranslatedItem(item);
  if (!tr.needsAny) return null;
  return (
    <button
      type="button"
      className={"btn translate-detail-btn" + (tr.active ? " chosen" : "")}
      aria-pressed={tr.active}
      onClick={tr.toggle}
    >
      {tr.loading ? <LoaderCircle className="spin" aria-hidden="true" /> : <Languages aria-hidden="true" />}
      <span>
        {tr.loading
          ? L("翻译中…", "Translating…")
          : tr.active
            ? L("显示原文", "Original text")
            : L("中文翻译", "Translate ZH")}
      </span>
    </button>
  );
}
