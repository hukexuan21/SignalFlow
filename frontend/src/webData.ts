import { BRAND, IS_WEB, SITE_URL } from "./edition";
import { seedTranslations } from "./translate";

const SAVED_KEY = "sf-web-saved-v1";
const READ_KEY = "sf-web-read-v1";

export interface PublicMeta {
  edition: string;
  version: string;
  updated_at: string;
  site_url: string;
  counts: {
    total: number;
    today: number;
    added_this_run: number;
    frontier: number;
    tips: number;
    github: number;
    events: number;
  };
  health: {
    ok_sources: number;
    total_sources: number;
    status: string;
  };
  translation?: {
    cached: number;
    translated: number;
    failed: number;
    skipped: number;
  };
  sources: Array<{
    id: number;
    name: string;
    kind: string;
    status: string;
    seen: number;
    added: number;
    ms: number;
    error: string | null;
    last_ok: string | null;
  }>;
  categories: string[];
}

let cachedFeed: any | null = null;
let cachedMeta: PublicMeta | null = null;

function readSavedSet(): Set<number> {
  try {
    const raw = localStorage.getItem(SAVED_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(arr) ? arr.map(Number).filter(Boolean) : []);
  } catch {
    return new Set();
  }
}

function writeSavedSet(set: Set<number>) {
  try {
    localStorage.setItem(SAVED_KEY, JSON.stringify(Array.from(set)));
  } catch {}
}

function readHistoryMap(): Record<string, string> {
  try {
    const raw = localStorage.getItem(READ_KEY);
    const obj = raw ? JSON.parse(raw) : {};
    return obj && typeof obj === "object" ? obj : {};
  } catch {
    return {};
  }
}

function writeHistoryMap(map: Record<string, string>) {
  try {
    const entries = Object.entries(map)
      .sort((a, b) => String(b[1]).localeCompare(String(a[1])))
      .slice(0, 500);
    localStorage.setItem(READ_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {}
}

export function clearWebReadHistory() {
  try {
    localStorage.removeItem(READ_KEY);
  } catch {}
}

export function getWebSavedIds(): number[] {
  return Array.from(readSavedSet());
}

export function getWebReadIds(): number[] {
  return Object.keys(readHistoryMap()).map(Number).filter(Boolean);
}

async function fetchStaticFeed(): Promise<any> {
  if (cachedFeed) return cachedFeed;
  const res = await fetch("/data/feed.json", { cache: "no-cache" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  if (!data || !Array.isArray(data.items)) {
    throw new Error("Invalid public feed payload");
  }
  const pairs: Array<[string, string]> = [];
  for (const item of data.items) {
    if (item.title && item.title_zh && item.title_zh !== item.title) {
      pairs.push([item.title, item.title_zh]);
    }
    if (item.summary && item.summary_zh && item.summary_zh !== item.summary) {
      pairs.push([item.summary, item.summary_zh]);
    }
  }
  for (const ev of data.events || []) {
    if (ev.title && ev.title_zh && ev.title_zh !== ev.title) {
      pairs.push([ev.title, ev.title_zh]);
    }
    if (ev.summary && ev.summary_zh && ev.summary_zh !== ev.summary) {
      pairs.push([ev.summary, ev.summary_zh]);
    }
  }
  seedTranslations(pairs);
  cachedFeed = data;
  return data;
}

export async function fetchPublicMeta(): Promise<PublicMeta | null> {
  if (cachedMeta) return cachedMeta;
  try {
    const res = await fetch("/data/meta.json", { cache: "no-cache" });
    if (!res.ok) return null;
    cachedMeta = await res.json();
    return cachedMeta;
  } catch {
    return null;
  }
}

export async function webLoadOverview(query: string) {
  const feed = await fetchStaticFeed();
  const savedSet = readSavedSet();
  const readMap = readHistoryMap();
  const ts = feed.meta?.updated_at || new Date().toISOString();
  const today = String(ts).slice(0, 10);

  const hydrated = (feed.items || []).map((raw: any) => {
    const id = Number(raw.id);
    const saved = savedSet.has(id) ? 1 : 0;
    const read_at = readMap[String(id)] || null;
    return {
      ...raw,
      id,
      saved,
      read_at,
      state: read_at ? "read" : "unread",
      folder: "",
      note: "",
      practice: "",
      feedback: {},
      info: raw.info || {},
      reasons: raw.reasons || { factors: [], penalties: [], promo: false },
    };
  });

  const q = (query || "").trim().toLowerCase();
  const filtered = q
    ? hydrated.filter((x: any) => {
        const hay = [
          x.title,
          x.title_zh,
          x.summary,
          x.summary_zh,
          x.source,
          x.author,
          x.tags,
          x.category,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return q.split(/\s+/).every((tok) => hay.includes(tok));
      })
    : hydrated;

  const todayCount = hydrated.filter((x: any) =>
    String(x.created || "").startsWith(today),
  ).length;
  const savedCount = hydrated.filter((x: any) => x.saved).length;
  const backlogCount = hydrated.filter((x: any) => x.saved && !x.read_at).length;

  const events = (feed.events || []).map((ev: any) => ({
    ...ev,
    items: (ev.item_ids || [])
      .map((iid: number) => hydrated.find((x: any) => x.id === iid))
      .filter(Boolean),
  }));

  return {
    items: filtered,
    total: hydrated.length,
    more: false,
    compact: false,
    today_only: false,
    ts,
    synced: ts,
    busy: false,
    categories: feed.categories || [],
    sources: feed.sources || [],
    events,
    daily: [],
    weekly: { runs: [] },
    runs: [],
    authors: [],
    suggestions: [],
    learned: {},
    growth: {},
    keywords: [],
    history: [],
    drive: null,
    statsReady: true,
    prefs: {
      weights: [20, 20, 20, 15, 15, 5, 5],
      include: "",
      exclude: "",
      focus: "",
      custom: [],
      limit: 3,
      learn: false,
    },
    counts: {
      today: todayCount,
      saved: savedCount,
      backlog: backlogCount,
      inbox: 0,
      due: 0,
      read: Object.keys(readMap).length,
    },
  };
}

export function webApplyChange(
  ids: number[],
  fields: { saved?: boolean; state?: string },
) {
  const savedSet = readSavedSet();
  const readMap = readHistoryMap();
  const stamp = new Date().toISOString();
  for (const id of ids) {
    if (typeof fields.saved === "boolean") {
      if (fields.saved) savedSet.add(id);
      else savedSet.delete(id);
    }
    if (fields.state === "read") {
      readMap[String(id)] = stamp;
    } else if (fields.state === "unread") {
      delete readMap[String(id)];
    }
  }
  writeSavedSet(savedSet);
  writeHistoryMap(readMap);
}

export function itemShareUrl(item: { id: number; slug?: string }): string {
  const origin =
    typeof window !== "undefined" && window.location.origin
      ? window.location.origin
      : SITE_URL;
  if (IS_WEB) return `${origin}/item/${item.id}`;
  return `${origin}/?item=${item.id}`;
}

export function shareToXUrl(
  item: { id: number; title?: string; source?: string; url?: string },
  displayTitle: string,
): string {
  const shareUrl = IS_WEB ? itemShareUrl(item) : item.url || itemShareUrl(item);
  const text = `${displayTitle} (${item.source || BRAND.nameEn}) via ${BRAND.nameEn} ${BRAND.xHandle}`;
  return (
    "https://x.com/intent/tweet?text=" +
    encodeURIComponent(text) +
    "&url=" +
    encodeURIComponent(shareUrl)
  );
}

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {}
  try {
    const el = document.createElement("textarea");
    el.value = text;
    el.style.position = "fixed";
    el.style.opacity = "0";
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

const WEB_PATH_BY_PAGE: Record<number, string> = {
  0: "/",
  1: "/discover",
  3: "/events",
  4: "/github",
  7: "/saved",
  16: "/about",
};

export function parseInitialRoute(): { page: number; itemId: number | null } {
  if (typeof window === "undefined") return { page: 0, itemId: null };
  const params = new URLSearchParams(window.location.search);
  const qItem = Number(params.get("item"));
  const p = window.location.pathname.replace(/\/+$/, "") || "/";
  if (!IS_WEB) {
    return { page: 0, itemId: Number.isFinite(qItem) && qItem > 0 ? qItem : null };
  }
  const itemMatch = p.match(/^\/item\/(\d+)$/);
  if (itemMatch) {
    return { page: 0, itemId: Number(itemMatch[1]) };
  }
  if (p === "/discover") return { page: 1, itemId: qItem || null };
  if (p === "/events") return { page: 3, itemId: qItem || null };
  if (p === "/github") return { page: 4, itemId: qItem || null };
  if (p === "/saved") return { page: 7, itemId: qItem || null };
  if (p === "/about") return { page: 16, itemId: null };
  return { page: 0, itemId: Number.isFinite(qItem) && qItem > 0 ? qItem : null };
}

export function syncWebHistory(page: number, itemId: number | null) {
  if (!IS_WEB || typeof window === "undefined") return;
  const target = itemId ? `/item/${itemId}` : WEB_PATH_BY_PAGE[page] || "/";
  if (window.location.pathname !== target) {
    try {
      window.history.replaceState(null, "", target);
    } catch {}
  }
}
