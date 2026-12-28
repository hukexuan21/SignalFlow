import React, { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  Bookmark,
  Check,
  Copy,
  Download,
  FileText,
  Image as ImageIcon,
  Plus,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Wand2,
  BookOpen,
  ExternalLink,
  Sliders,
} from "lucide-react";
import { api, Brand, num } from "./main";
import { L } from "./i18n";
import { RowTranslateButton, useTranslatedItem } from "./translate";
import "./papers.css";

type SignalBadge = { key: string; zh: string; en: string };

type PaperItem = {
  id: number;
  title: string;
  summary: string;
  author: string;
  source: string;
  kind: string;
  category: string;
  tags: string;
  url: string;
  arxiv_id: string;
  pdf_url: string;
  published: string;
  created: string;
  score: number;
  saved: number;
  state: string;
  x_potential: number;
  signals: SignalBadge[];
  has_studio: boolean;
};

type StatChip = { value: string; label: string };
type CardSection = { tag: string; title: string; body: string };

type CardData = {
  eyebrow: string;
  title: string;
  subtitle: string;
  handle: string;
  stats: StatChip[];
  sections: CardSection[];
  takeaway: string;
  citation: string;
  theme: "dark-tech" | "editorial" | "whiteboard" | "blueprint";
  ratio: "16:9" | "4:5" | "5:2";
};

type ImagePrompt = {
  id: string;
  name: string;
  en_name: string;
  ratio: string;
  prompt: string;
};

type StudioPayload = {
  paper: PaperItem & { zh_title: string; zh_summary: string };
  card: CardData;
  drafts: { short: string; contrast: string; thread: string };
  image_prompts: ImagePrompt[];
  saved_at: string;
};

type ListResponse = {
  counts: { all: number; arxiv: number; labs: number; saved: number };
  presets: { key: string; label: string; query: string }[];
  total: number;
  offset: number;
  limit: number;
  items: PaperItem[];
};

const RATIOS: Record<CardData["ratio"], { w: number; h: number; zh: string; en: string }> = {
  "16:9": { w: 1600, h: 900, zh: "16:9 横版单图", en: "16:9 Landscape" },
  "4:5": { w: 1200, h: 1500, zh: "4:5 竖版长卡", en: "4:5 Portrait" },
  "5:2": { w: 1500, h: 600, zh: "5:2 长文封面", en: "5:2 X Article Cover" },
};

type ThemePalette = {
  id: CardData["theme"];
  zh: string;
  en: string;
  bg: string;
  bg2: string;
  grid: string;
  gridMode: "dots" | "lines";
  cardBg: string;
  cardBorder: string;
  chipBg: string;
  chipBorder: string;
  accent: string;
  accent2: string;
  accentSoft: string;
  accentText: string;
  title: string;
  text: string;
  muted: string;
  takeawayBg: string;
  takeawayBorder: string;
  takeawayText: string;
  doubleStroke?: boolean;
};

const THEMES: Record<CardData["theme"], ThemePalette> = {
  "dark-tech": {
    id: "dark-tech",
    zh: "黑金科技",
    en: "Dark Tech",
    bg: "#0B0F14",
    bg2: "#111924",
    grid: "rgba(108, 219, 183, 0.10)",
    gridMode: "dots",
    cardBg: "#131A23",
    cardBorder: "#24303F",
    chipBg: "#16222C",
    chipBorder: "#29414C",
    accent: "#6CDBB7",
    accent2: "#F0B967",
    accentSoft: "rgba(108, 219, 183, 0.14)",
    accentText: "#0B0F14",
    title: "#F5F7FA",
    text: "#D2D9E3",
    muted: "#8C98A9",
    takeawayBg: "#142724",
    takeawayBorder: "#2A5E52",
    takeawayText: "#DDF9EF",
  },
  editorial: {
    id: "editorial",
    zh: "瑞士杂志",
    en: "Swiss Editorial",
    bg: "#F6F2E9",
    bg2: "#EFE9DC",
    grid: "rgba(22, 24, 29, 0.06)",
    gridMode: "lines",
    cardBg: "#FFFFFF",
    cardBorder: "#DCD4C4",
    chipBg: "#FAF7F1",
    chipBorder: "#D7CEBC",
    accent: "#C94A29",
    accent2: "#1C1F26",
    accentSoft: "rgba(201, 74, 41, 0.11)",
    accentText: "#FFFFFF",
    title: "#14161A",
    text: "#323741",
    muted: "#6B7280",
    takeawayBg: "#16181D",
    takeawayBorder: "#16181D",
    takeawayText: "#F8F5EE",
  },
  whiteboard: {
    id: "whiteboard",
    zh: "手绘白板",
    en: "Whiteboard",
    bg: "#FCFBF7",
    bg2: "#F7F5EE",
    grid: "rgba(100, 116, 139, 0.22)",
    gridMode: "dots",
    cardBg: "#FFFFFF",
    cardBorder: "#263244",
    chipBg: "#FEF9C3",
    chipBorder: "#CA8A04",
    accent: "#0D9488",
    accent2: "#EA580C",
    accentSoft: "#CCFBF1",
    accentText: "#0F172A",
    title: "#0F172A",
    text: "#334155",
    muted: "#64748B",
    takeawayBg: "#ECFDF5",
    takeawayBorder: "#0D9488",
    takeawayText: "#0F172A",
    doubleStroke: true,
  },
  blueprint: {
    id: "blueprint",
    zh: "蓝图架构",
    en: "Blueprint",
    bg: "#09182D",
    bg2: "#0D213F",
    grid: "rgba(56, 189, 248, 0.12)",
    gridMode: "lines",
    cardBg: "rgba(16, 36, 66, 0.88)",
    cardBorder: "rgba(56, 189, 248, 0.34)",
    chipBg: "rgba(14, 46, 84, 0.9)",
    chipBorder: "rgba(56, 189, 248, 0.45)",
    accent: "#38BDF8",
    accent2: "#FBBF24",
    accentSoft: "rgba(56, 189, 248, 0.16)",
    accentText: "#09182D",
    title: "#F0F9FF",
    text: "#CBD5E1",
    muted: "#7DD3FC",
    takeawayBg: "rgba(56, 189, 248, 0.14)",
    takeawayBorder: "rgba(56, 189, 248, 0.55)",
    takeawayText: "#E0F2FE",
  },
};

const FONT_STACK =
  '"PingFang SC", "Microsoft YaHei UI", "Hiragino Sans GB", "Inter", "Segoe UI", sans-serif';

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function drawRoundedBox(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill: string,
  stroke?: string,
  lineWidth = 1.5,
  doubleStroke = false,
) {
  roundRectPath(ctx, x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
    if (doubleStroke) {
      roundRectPath(ctx, x + 3, y + 3, w - 6, h - 6, Math.max(4, r - 3));
      ctx.strokeStyle = "rgba(15, 23, 42, 0.10)";
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }
}

function tokenizeMixed(text: string): string[] {
  const tokens: string[] = [];
  let buf = "";
  for (const ch of text) {
    if (/[A-Za-z0-9._%+\-:/]/.test(ch)) {
      buf += ch;
    } else {
      if (buf) {
        tokens.push(buf);
        buf = "";
      }
      tokens.push(ch);
    }
  }
  if (buf) tokens.push(buf);
  return tokens;
}

function wrapMixedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const clean = (text || "").replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const tokens = tokenizeMixed(clean);
  const lines: string[] = [];
  let current = "";

  const pushEllipsis = (line: string) => {
    let s = line.trimEnd();
    while (s.length > 1 && ctx.measureText(s + "…").width > maxWidth) {
      s = s.slice(0, -1);
    }
    return s + "…";
  };

  const NO_LINE_START = new Set([
    "。", "，", "、", "；", "：", "！", "？", "）", "》", "”", "’", "】",
    ".", ",", ";", ":", "!", "?", ")", "]", "…", "%",
  ]);

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (!current && tok === " ") continue;
    const candidate = current + tok;
    // Allow closing punctuation to slightly hang on current line instead of starting an orphan line
    const allowHang = current.length > 0 && NO_LINE_START.has(tok) && ctx.measureText(candidate).width <= maxWidth + 18;
    if (ctx.measureText(candidate).width <= maxWidth || allowHang) {
      current = candidate;
    } else if (!current) {
      // Single long token exceeds maxWidth: slice char by char
      let piece = "";
      for (const ch of tok) {
        if (ctx.measureText(piece + ch).width <= maxWidth) piece += ch;
        else break;
      }
      current = piece || tok[0];
      lines.push(current);
      current = "";
      if (lines.length >= maxLines) {
        lines[maxLines - 1] = pushEllipsis(lines[maxLines - 1]);
        return lines;
      }
    } else {
      lines.push(current.trimEnd());
      if (lines.length >= maxLines) {
        lines[maxLines - 1] = pushEllipsis(lines[maxLines - 1]);
        return lines;
      }
      current = tok === " " ? "" : tok;
    }
  }
  if (current.trim()) {
    lines.push(current.trimEnd());
  }
  return lines.slice(0, maxLines);
}

function drawLines(
  ctx: CanvasRenderingContext2D,
  lines: string[],
  x: number,
  y: number,
  lineHeight: number,
) {
  lines.forEach((line, idx) => {
    ctx.fillText(line, x, y + idx * lineHeight);
  });
  return y + lines.length * lineHeight;
}

function renderCardToCanvas(canvas: HTMLCanvasElement, card: CardData) {
  const dim = RATIOS[card.ratio] || RATIOS["16:9"];
  const pal = THEMES[card.theme] || THEMES["dark-tech"];
  canvas.width = dim.w;
  canvas.height = dim.h;

  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const W = dim.w;
  const H = dim.h;

  // 1. Background gradient
  const grad = ctx.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, pal.bg);
  grad.addColorStop(1, pal.bg2);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Subtle glow orb for dark themes
  if (card.theme === "dark-tech" || card.theme === "blueprint") {
    const glow = ctx.createRadialGradient(W * 0.85, H * 0.12, 20, W * 0.85, H * 0.12, W * 0.45);
    glow.addColorStop(0, card.theme === "blueprint" ? "rgba(56,189,248,0.16)" : "rgba(108,219,183,0.14)");
    glow.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);
  }

  // 2. Grid / dot paper texture
  ctx.save();
  if (pal.gridMode === "dots") {
    ctx.fillStyle = pal.grid;
    const step = 30;
    for (let x = 24; x < W; x += step) {
      for (let y = 24; y < H; y += step) {
        ctx.beginPath();
        ctx.arc(x, y, 1.3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else {
    ctx.strokeStyle = pal.grid;
    ctx.lineWidth = 1;
    const step = 48;
    for (let x = 0; x <= W; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
    for (let y = 0; y <= H; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }
  }
  ctx.restore();

  // Top accent bar
  ctx.fillStyle = pal.accent;
  ctx.fillRect(0, 0, W, card.theme === "editorial" ? 10 : 6);

  ctx.textBaseline = "top";

  const drawEyebrowAndHandle = (padX: number, topY: number) => {
    ctx.font = `700 16px ${FONT_STACK}`;
    const eyebrow = (card.eyebrow || "AI PAPER BREAKDOWN").toUpperCase();
    const ew = Math.min(W * 0.65, ctx.measureText(eyebrow).width + 32);
    drawRoundedBox(ctx, padX, topY, ew, 34, 17, pal.accentSoft, pal.accent, 1.2);
    ctx.fillStyle = card.theme === "whiteboard" ? pal.title : pal.accent;
    ctx.fillText(eyebrow, padX + 16, topY + 9);

    if (card.handle.trim()) {
      ctx.font = `700 18px ${FONT_STACK}`;
      const handle = card.handle.trim();
      const hw = ctx.measureText(handle).width + 28;
      drawRoundedBox(ctx, W - padX - hw, topY, hw, 34, 17, pal.cardBg, pal.cardBorder, 1.2);
      ctx.fillStyle = pal.title;
      ctx.fillText(handle, W - padX - hw + 14, topY + 8);
    }
  };

  if (card.ratio === "5:2") {
    // 5:2 X Articles Hero Cover (1500 x 600)
    const padX = 72;
    const padY = 48;
    drawEyebrowAndHandle(padX, padY);

    const leftW = 860;
    const rightX = padX + leftW + 44;
    const rightW = W - rightX - padX;

    // Title
    ctx.font = `800 46px ${FONT_STACK}`;
    ctx.fillStyle = pal.title;
    const titleLines = wrapMixedText(ctx, card.title, leftW, 2);
    let y = drawLines(ctx, titleLines, padX, padY + 58, 58);

    // Subtitle
    ctx.font = `500 21px ${FONT_STACK}`;
    ctx.fillStyle = pal.text;
    const subLines = wrapMixedText(ctx, card.subtitle, leftW, 3);
    y = drawLines(ctx, subLines, padX, y + 18, 32);

    // Bottom takeaway pill on left
    const takeY = H - 146;
    drawRoundedBox(
      ctx,
      padX,
      takeY,
      leftW,
      72,
      14,
      pal.takeawayBg,
      pal.takeawayBorder,
      1.5,
      pal.doubleStroke,
    );
    ctx.font = `600 18px ${FONT_STACK}`;
    ctx.fillStyle = pal.takeawayText;
    const tLines = wrapMixedText(ctx, card.takeaway, leftW - 36, 2);
    drawLines(ctx, tLines, padX + 18, takeY + (tLines.length > 1 ? 12 : 24), 25);

    // Citation footer
    ctx.font = `500 15px ${FONT_STACK}`;
    ctx.fillStyle = pal.muted;
    ctx.fillText(card.citation, padX, H - 52);

    // Right column: 3 stacked metric cards
    const stats = (card.stats || []).slice(0, 3);
    const cardH = 122;
    const gap = 18;
    let sy = padY + 56;
    stats.forEach((st, idx) => {
      drawRoundedBox(
        ctx,
        rightX,
        sy,
        rightW,
        cardH,
        16,
        pal.chipBg,
        idx === 0 ? pal.accent : pal.chipBorder,
        idx === 0 ? 2 : 1.4,
        pal.doubleStroke,
      );
      ctx.fillStyle = idx === 0 ? pal.accent : idx === 1 ? pal.accent2 : pal.title;
      ctx.font = `800 32px ${FONT_STACK}`;
      const valLines = wrapMixedText(ctx, st.value, rightW - 36, 1);
      ctx.fillText(valLines[0] || "", rightX + 20, sy + 22);

      ctx.fillStyle = pal.muted;
      ctx.font = `600 16px ${FONT_STACK}`;
      const lblLines = wrapMixedText(ctx, st.label, rightW - 36, 2);
      drawLines(ctx, lblLines, rightX + 20, sy + 68, 22);
      sy += cardH + gap;
    });
    return;
  }

  if (card.ratio === "4:5") {
    // 4:5 Portrait Mobile-First Infographic (1200 x 1500)
    const padX = 64;
    const padY = 52;
    const contentW = W - padX * 2;
    drawEyebrowAndHandle(padX, padY);

    ctx.font = `800 46px ${FONT_STACK}`;
    ctx.fillStyle = pal.title;
    const titleLines = wrapMixedText(ctx, card.title, contentW, 2);
    let y = drawLines(ctx, titleLines, padX, padY + 58, 58);

    ctx.font = `500 22px ${FONT_STACK}`;
    ctx.fillStyle = pal.text;
    const subLines = wrapMixedText(ctx, card.subtitle, contentW, 2);
    y = drawLines(ctx, subLines, padX, y + 14, 33);

    // 3 Stat Chips row
    y += 24;
    const stats = (card.stats || []).slice(0, 3);
    const statGap = 18;
    const statW = (contentW - statGap * 2) / 3;
    const statH = 108;
    stats.forEach((st, idx) => {
      const sx = padX + idx * (statW + statGap);
      drawRoundedBox(
        ctx,
        sx,
        y,
        statW,
        statH,
        16,
        pal.chipBg,
        idx === 0 ? pal.accent : pal.chipBorder,
        1.6,
        pal.doubleStroke,
      );
      ctx.font = `800 30px ${FONT_STACK}`;
      ctx.fillStyle = idx === 0 ? pal.accent : idx === 1 ? pal.accent2 : pal.title;
      const vLine = wrapMixedText(ctx, st.value, statW - 28, 1)[0] || "";
      ctx.fillText(vLine, sx + 16, y + 18);

      ctx.font = `600 15px ${FONT_STACK}`;
      ctx.fillStyle = pal.muted;
      const lLines = wrapMixedText(ctx, st.label, statW - 28, 2);
      drawLines(ctx, lLines, sx + 16, y + 60, 20);
    });

    // 4 Stacked Breakdown Cards
    y += statH + 28;
    const footerReserve = 185;
    const availH = H - y - footerReserve;
    const secGap = 18;
    const secH = Math.floor((availH - secGap * 3) / 4);
    const secs = (card.sections || []).slice(0, 4);

    secs.forEach((sec, idx) => {
      const cy = y + idx * (secH + secGap);
      drawRoundedBox(
        ctx,
        padX,
        cy,
        contentW,
        secH,
        18,
        pal.cardBg,
        pal.cardBorder,
        1.6,
        pal.doubleStroke,
      );
      // Number badge on left
      const badgeW = 64;
      drawRoundedBox(
        ctx,
        padX + 20,
        cy + 22,
        badgeW,
        badgeW,
        14,
        idx % 2 === 0 ? pal.accentSoft : pal.chipBg,
        idx % 2 === 0 ? pal.accent : pal.chipBorder,
        1.3,
      );
      ctx.font = `800 24px ${FONT_STACK}`;
      ctx.fillStyle = idx % 2 === 0 ? (card.theme === "whiteboard" ? pal.title : pal.accent) : pal.accent2;
      ctx.fillText(`0${idx + 1}`, padX + 36, cy + 40);

      const tx = padX + 104;
      const tw = contentW - 128;
      ctx.font = `700 14px ${FONT_STACK}`;
      ctx.fillStyle = pal.muted;
      ctx.fillText(sec.tag, tx, cy + 20);

      ctx.font = `800 23px ${FONT_STACK}`;
      ctx.fillStyle = pal.title;
      const hLine = wrapMixedText(ctx, sec.title, tw, 1)[0] || "";
      ctx.fillText(hLine, tx, cy + 42);

      ctx.font = `500 19px ${FONT_STACK}`;
      ctx.fillStyle = pal.text;
      const bLines = wrapMixedText(ctx, sec.body, tw, 3);
      drawLines(ctx, bLines, tx, cy + 78, 28);
    });

    // Bottom takeaway + citation
    const takeY = H - 156;
    drawRoundedBox(
      ctx,
      padX,
      takeY,
      contentW,
      82,
      16,
      pal.takeawayBg,
      pal.takeawayBorder,
      1.6,
      pal.doubleStroke,
    );
    ctx.font = `700 19px ${FONT_STACK}`;
    ctx.fillStyle = pal.takeawayText;
    const tLines = wrapMixedText(ctx, card.takeaway, contentW - 40, 2);
    drawLines(ctx, tLines, padX + 20, takeY + (tLines.length > 1 ? 15 : 29), 26);

    ctx.font = `500 16px ${FONT_STACK}`;
    ctx.fillStyle = pal.muted;
    ctx.fillText(card.citation, padX, H - 52);
    const mark = "Generated by SignalFlow Paper Studio";
    const mw = ctx.measureText(mark).width;
    ctx.fillText(mark, W - padX - mw, H - 52);
    return;
  }

  // Default 16:9 Landscape X Infographic (1600 x 900)
  const padX = 64;
  const padY = 40;
  const contentW = W - padX * 2;
  drawEyebrowAndHandle(padX, padY);

  // Header split: Title + Subtitle on left (65%), 3 compact stat chips on right (33%)
  const headerTop = padY + 52;
  const leftW = 940;
  ctx.font = `800 42px ${FONT_STACK}`;
  ctx.fillStyle = pal.title;
  const titleLines = wrapMixedText(ctx, card.title, leftW, 2);
  const afterTitleY = drawLines(ctx, titleLines, padX, headerTop, 52);

  ctx.font = `500 19px ${FONT_STACK}`;
  ctx.fillStyle = pal.text;
  const subLines = wrapMixedText(ctx, card.subtitle, leftW, 2);
  drawLines(ctx, subLines, padX, afterTitleY + 10, 28);

  // Right side stats stack (3 sleek mini pills)
  const stats = (card.stats || []).slice(0, 3);
  const statX = padX + leftW + 32;
  const statW = contentW - leftW - 32;
  const statH = 54;
  const statGap = 10;
  stats.forEach((st, idx) => {
    const sy = headerTop + idx * (statH + statGap);
    drawRoundedBox(
      ctx,
      statX,
      sy,
      statW,
      statH,
      12,
      pal.chipBg,
      idx === 0 ? pal.accent : pal.chipBorder,
      1.4,
      pal.doubleStroke,
    );
    ctx.font = `800 22px ${FONT_STACK}`;
    ctx.fillStyle = idx === 0 ? pal.accent : idx === 1 ? pal.accent2 : pal.title;
    const valStr = wrapMixedText(ctx, st.value, statW * 0.44, 1)[0] || "";
    ctx.fillText(valStr, statX + 16, sy + 15);
    const valW = ctx.measureText(valStr).width;

    ctx.font = `600 14px ${FONT_STACK}`;
    ctx.fillStyle = pal.muted;
    const lblStr = wrapMixedText(ctx, st.label, statW - valW - 44, 1)[0] || "";
    ctx.fillText(lblStr, statX + Math.max(150, valW + 28), sy + 19);
  });

  // 2x2 Breakdown Grid
  const gridTop = 290;
  const gridBottomReserve = 132;
  const gridH = H - gridTop - gridBottomReserve;
  const colGap = 24;
  const rowGap = 20;
  const cellW = (contentW - colGap) / 2;
  const cellH = (gridH - rowGap) / 2;
  const secs = (card.sections || []).slice(0, 4);

  secs.forEach((sec, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const cx = padX + col * (cellW + colGap);
    const cy = gridTop + row * (cellH + rowGap);

    drawRoundedBox(
      ctx,
      cx,
      cy,
      cellW,
      cellH,
      18,
      pal.cardBg,
      pal.cardBorder,
      1.5,
      pal.doubleStroke,
    );

    // Top tag pill inside card
    ctx.font = `700 13px ${FONT_STACK}`;
    const tagTxt = sec.tag || `0${idx + 1}`;
    const tagW = ctx.measureText(tagTxt).width + 22;
    drawRoundedBox(
      ctx,
      cx + 22,
      cy + 18,
      tagW,
      26,
      13,
      idx % 2 === 0 ? pal.accentSoft : pal.chipBg,
      idx % 2 === 0 ? pal.accent : pal.chipBorder,
      1.1,
    );
    ctx.fillStyle = idx % 2 === 0 ? (card.theme === "whiteboard" ? pal.title : pal.accent) : pal.accent2;
    ctx.fillText(tagTxt, cx + 33, cy + 24);

    // Card title
    ctx.font = `800 22px ${FONT_STACK}`;
    ctx.fillStyle = pal.title;
    const ctLine = wrapMixedText(ctx, sec.title, cellW - 44, 1)[0] || "";
    ctx.fillText(ctLine, cx + 22, cy + 54);

    // Card body
    ctx.font = `500 19px ${FONT_STACK}`;
    ctx.fillStyle = pal.text;
    const bodyLines = wrapMixedText(ctx, sec.body, cellW - 44, 4);
    drawLines(ctx, bodyLines, cx + 22, cy + 90, 29);
  });

  // Bottom Takeaway Strip + Citation Footer
  const takeY = H - 114;
  drawRoundedBox(
    ctx,
    padX,
    takeY,
    contentW,
    56,
    14,
    pal.takeawayBg,
    pal.takeawayBorder,
    1.5,
    pal.doubleStroke,
  );
  ctx.font = `700 18px ${FONT_STACK}`;
  ctx.fillStyle = pal.takeawayText;
  const takeLine = wrapMixedText(ctx, card.takeaway, contentW - 40, 1)[0] || "";
  ctx.fillText(takeLine, padX + 20, takeY + 18);

  ctx.font = `500 14px ${FONT_STACK}`;
  ctx.fillStyle = pal.muted;
  ctx.fillText(card.citation, padX, H - 40);
  const rightMark = "SignalFlow · Paper Studio";
  ctx.fillText(rightMark, W - padX - ctx.measureText(rightMark).width, H - 40);
}

function PaperListCard({
  paper,
  active,
  onSelect,
  ctx,
}: {
  paper: PaperItem;
  active: boolean;
  onSelect: () => void;
  ctx: any;
}) {
  const tr = useTranslatedItem(paper);
  const tier = paper.x_potential >= 78 ? "hot" : paper.x_potential >= 62 ? "good" : "std";
  return (
    <article
      className={"ps-card" + (active ? " active" : "")}
      data-paper-id={paper.id}
      onClick={onSelect}
    >
      <div className="ps-card-top flex wrap">
        <span className={"ps-score " + tier}>
          {L("X潜力", "X Score")} {paper.x_potential}
        </span>
        <Brand s={paper.source} />
        <span className="ps-src">{paper.source}</span>
        {paper.has_studio && (
          <span className="ps-saved-dot">{L("已拆解", "Drafted")}</span>
        )}
        <time className="push muted">
          {(paper.published || paper.created || "").slice(0, 10)}
        </time>
      </div>
      <h3 className="ps-card-title" title={tr.titleTranslated ? paper.title : undefined}>
        {tr.title}
      </h3>
      {tr.titleTranslated && <p className="ps-card-en">{paper.title}</p>}
      <div className="ps-card-foot flex wrap">
        <div className="ps-signals flex wrap">
          {paper.signals.slice(0, 3).map((s) => (
            <span key={s.key} className="ps-sig">
              {L(s.zh, s.en)}
            </span>
          ))}
        </div>
        <div className="ps-mini-actions flex push" onClick={(e) => e.stopPropagation()}>
          <RowTranslateButton item={paper} />
          <button
            type="button"
            className={"icon" + (paper.saved ? " chosen" : "")}
            title={paper.saved ? L("取消收藏", "Unsave") : L("收藏", "Save")}
            onClick={() => ctx.change([paper.id], { saved: !paper.saved })}
          >
            <Bookmark fill={paper.saved ? "currentColor" : "none"} />
          </button>
          <a
            href={paper.pdf_url || paper.url}
            target="_blank"
            rel="noreferrer"
            className="icon"
            title={paper.pdf_url ? L("打开 PDF", "Open PDF") : L("打开原文", "Open link")}
          >
            <ArrowUpRight />
          </a>
        </div>
      </div>
    </article>
  );
}

export function PaperStudio({ ctx }: { ctx: any }) {
  const [scope, setScope] = useState<"all" | "arxiv" | "labs" | "saved">("all");
  const [sort, setSort] = useState<"viral" | "score" | "latest">("viral");
  const [query, setQuery] = useState("");
  const [listData, setListData] = useState<ListResponse | null>(null);
  const [listLoading, setListLoading] = useState(true);
  const [listErr, setListErr] = useState("");

  // Quick arXiv Grabber state
  const [grabOpen, setGrabOpen] = useState(false);
  const [preset, setPreset] = useState("cs.AI");
  const [arxivInput, setArxivInput] = useState("");
  const [grabbing, setGrabbing] = useState(false);

  // Selected paper + studio payload
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [studio, setStudio] = useState<StudioPayload | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeErr, setAnalyzeErr] = useState("");
  const [studioTab, setStudioTab] = useState<"visual" | "drafts" | "prompts" | "source">("visual");
  const [draftKind, setDraftKind] = useState<"short" | "contrast" | "thread">("short");
  const [showEditor, setShowEditor] = useState(false);
  const [saving, setSaving] = useState(false);
  const [copiedKey, setCopiedKey] = useState("");

  const canvasRef = useRef<HTMLCanvasElement>(null);

  async function loadList(selectFirstIfNone = true) {
    setListLoading(true);
    setListErr("");
    try {
      const qs =
        `papers/list?scope=${scope}&sort=${sort}` +
        (query.trim() ? `&q=${encodeURIComponent(query.trim())}` : "");
      const res: ListResponse = await api(qs);
      setListData(res);
      if (selectFirstIfNone && !selectedId && res.items.length > 0) {
        selectPaper(res.items[0].id);
      }
    } catch (e: any) {
      setListErr(e.message || L("读取论文列表失败", "Failed to load papers"));
    } finally {
      setListLoading(false);
    }
  }

  useEffect(() => {
    loadList(true);
  }, [scope, sort, ctx.d]);

  async function selectPaper(id: number, refresh = false) {
    setSelectedId(id);
    setAnalyzing(true);
    setAnalyzeErr("");
    try {
      const res: StudioPayload = await api(
        `papers/${id}/analyze${refresh ? "?refresh=true" : ""}`,
        {},
      );
      setStudio(res);
    } catch (e: any) {
      setAnalyzeErr(e.message || L("论文拆解失败", "Failed to analyze paper"));
    } finally {
      setAnalyzing(false);
    }
  }

  // Re-render HD canvas whenever studio.card changes
  useEffect(() => {
    if (studioTab === "visual" && studio?.card && canvasRef.current) {
      renderCardToCanvas(canvasRef.current, studio.card);
    }
  }, [studio?.card, studioTab]);

  function updateCard(patch: Partial<CardData>) {
    setStudio((prev) => (prev ? { ...prev, card: { ...prev.card, ...patch } } : prev));
  }

  function updateSection(idx: number, patch: Partial<CardSection>) {
    setStudio((prev) => {
      if (!prev) return prev;
      const next = prev.card.sections.map((s, i) => (i === idx ? { ...s, ...patch } : s));
      return { ...prev, card: { ...prev.card, sections: next } };
    });
  }

  function updateStat(idx: number, patch: Partial<StatChip>) {
    setStudio((prev) => {
      if (!prev) return prev;
      const next = prev.card.stats.map((s, i) => (i === idx ? { ...s, ...patch } : s));
      return { ...prev, card: { ...prev.card, stats: next } };
    });
  }

  async function handleGrab() {
    if (grabbing) return;
    setGrabbing(true);
    try {
      const res = await api("papers/fetch", {
        preset,
        arxiv_input: arxivInput.trim(),
        max_results: 10,
      });
      ctx.toast(
        L(
          `抓取完成：获取 ${res.fetched} 篇，新增入库 ${res.added} 篇`,
          `Fetched ${res.fetched} papers, added ${res.added} new`,
        ),
      );
      setArxivInput("");
      await loadList(false);
      if (res.items?.length) {
        selectPaper(res.items[0].id);
      }
      ctx.refresh();
    } catch (e: any) {
      ctx.toast(e.message || L("抓取失败", "Fetch failed"));
    } finally {
      setGrabbing(false);
    }
  }

  async function handleSave() {
    if (!studio || !selectedId || saving) return;
    setSaving(true);
    try {
      const res = await api(`papers/${selectedId}/save`, {
        card: studio.card,
        drafts: studio.drafts,
        image_prompts: studio.image_prompts,
        paper: studio.paper,
      });
      setStudio((prev) => (prev ? { ...prev, saved_at: res.saved_at } : prev));
      setListData((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.map((it) =>
                it.id === selectedId ? { ...it, has_studio: true } : it,
              ),
            }
          : prev,
      );
      ctx.toast(L("已保存论文拆解与信息图草稿", "Saved paper breakdown and card draft"));
    } catch (e: any) {
      ctx.toast(e.message || L("保存失败", "Save failed"));
    } finally {
      setSaving(false);
    }
  }

  function flashCopy(key: string) {
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey((cur) => (cur === key ? "" : cur)), 1800);
  }

  async function copyText(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      flashCopy(key);
      ctx.toast(L("已复制到剪贴板", "Copied to clipboard"));
    } catch {
      ctx.toast(L("复制失败，请手动全选复制", "Copy failed, please select manually"));
    }
  }

  function downloadPng() {
    const canvas = canvasRef.current;
    if (!canvas || !studio) return;
    const slug = (studio.paper.arxiv_id || `paper-${studio.paper.id}`).replace(/[^a-zA-Z0-9._-]/g, "-");
    const filename = `signalflow-${slug}-${studio.card.theme}-${studio.card.ratio.replace(":", "x")}.png`;
    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      ctx.toast(L("已下载高清 PNG 信息图", "Downloaded HD PNG infographic"));
    }, "image/png");
  }

  async function copyPngToClipboard() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), "image/png"),
      );
      if (!blob || typeof ClipboardItem === "undefined") {
        throw new Error("Clipboard image unsupported");
      }
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      flashCopy("png");
      ctx.toast(L("高清图片已复制，可直接 Ctrl+V 粘贴到 X 发帖框", "Image copied — paste directly into X"));
    } catch {
      downloadPng();
      ctx.toast(L("当前浏览器不支持直接复制图片，已为你自动下载 PNG", "Clipboard image blocked; downloaded PNG instead"));
    }
  }

  async function saveDraftToNotes() {
    if (!studio || !selectedId) return;
    try {
      await ctx.change([selectedId], {
        notes: studio.drafts[draftKind],
        saved: true,
        state: "planned",
      });
      ctx.toast(L("已写入该论文笔记并收藏为「准备实践」", "Saved draft to item notes & bookmarked"));
    } catch (e: any) {
      ctx.toast(e.message || L("写入笔记失败", "Failed to save note"));
    }
  }

  return (
    <div className="paper-studio">
      {/* Top Hero & Filter Bar */}
      <div className="ps-topbar">
        <div className="ps-bar-row flex wrap">
          <div className="segmented" role="group" aria-label={L("论文范围", "Paper scope")}>
            {(
              [
                ["all", L("全部研究", "All"), listData?.counts.all],
                ["arxiv", L("arXiv 论文", "arXiv"), listData?.counts.arxiv],
                ["labs", L("大厂研究院", "Labs"), listData?.counts.labs],
                ["saved", L("已收藏/草稿", "Saved"), listData?.counts.saved],
              ] as const
            ).map(([k, label, n]) => (
              <button
                key={k}
                type="button"
                aria-pressed={scope === k}
                onClick={() => setScope(k)}
              >
                {label} <span>{n ?? "–"}</span>
              </button>
            ))}
          </div>

          <div className="ps-search flex">
            <Search />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && loadList(false)}
              placeholder={L("搜论文标题、机构或关键词…", "Filter papers by topic, lab, or arXiv ID…")}
            />
          </div>

          <select
            className="ps-select"
            aria-label={L("排序方式", "Sort papers")}
            value={sort}
            onChange={(e) => setSort(e.target.value as any)}
          >
            <option value="viral">{L("按 X 爆款潜力", "Sort: X Virality")}</option>
            <option value="score">{L("按 SignalFlow 评分", "Sort: Score")}</option>
            <option value="latest">{L("按最新发布", "Sort: Latest")}</option>
          </select>

          <button
            type="button"
            className={"btn" + (grabOpen ? " chosen" : " primary")}
            onClick={() => setGrabOpen(!grabOpen)}
          >
            <Plus />
            {L("一键扒新论文", "Grab arXiv Papers")}
          </button>
        </div>

        {grabOpen && (
          <div className="ps-grabber flex wrap">
            <div className="ps-grab-presets flex wrap">
              {(listData?.presets || [
                { key: "cs.AI", label: "arXiv · AI 综合" },
                { key: "cs.CL", label: "arXiv · 大模型与 NLP" },
                { key: "cs.LG", label: "arXiv · 机器学习" },
                { key: "agent", label: "arXiv · AI Agent 专题" },
                { key: "reasoning", label: "arXiv · 推理与思考链" },
              ]).map((p) => (
                <button
                  key={p.key}
                  type="button"
                  className={"ps-pill" + (preset === p.key && !arxivInput.trim() ? " on" : "")}
                  onClick={() => {
                    setPreset(p.key);
                    setArxivInput("");
                  }}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <div className="ps-grab-input flex grow">
              <input
                value={arxivInput}
                onChange={(e) => setArxivInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleGrab()}
                placeholder={L(
                  "可选：直接粘贴 arXiv 链接/编号（如 2612.41392）或英文关键词，留空则按左侧分类抓最新 10 篇",
                  "Optional: paste arXiv URL/ID (e.g. 2612.41392) or keyword, or leave empty to fetch preset",
                )}
              />
              <button
                type="button"
                className="btn primary"
                disabled={grabbing}
                onClick={handleGrab}
              >
                <RefreshCw className={grabbing ? "spin" : ""} />
                {grabbing ? L("抓取中…", "Fetching…") : L("抓取并入库", "Fetch & Ingest")}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Main 2-column Studio Workspace */}
      <div className="ps-layout">
        {/* Left: Candidate Paper Pool */}
        <aside className="ps-pool">
          <div className="ps-pool-head flex">
            <b>
              {L("论文选题池", "Paper Candidates")} ({num(listData?.total ?? 0)})
            </b>
            <button
              type="button"
              className="icon push"
              title={L("刷新列表", "Refresh list")}
              onClick={() => loadList(false)}
            >
              <RefreshCw className={listLoading ? "spin" : ""} />
            </button>
          </div>

          {listErr && <p className="amber">{listErr}</p>}
          {listLoading && !listData && (
            <div className="ps-empty">{L("正在从本地库筛出论文…", "Scanning local papers…")}</div>
          )}
          {listData && !listData.items.length && (
            <div className="ps-empty">
              <p>{L("当前筛选下还没有论文，点击上方「一键扒新论文」立刻从 arXiv 抓一批。", "No papers match this filter yet. Click Grab arXiv Papers above.")}</p>
            </div>
          )}
          <div className="ps-list">
            {listData?.items.map((paper) => (
              <PaperListCard
                key={paper.id}
                paper={paper}
                active={selectedId === paper.id}
                onSelect={() => selectPaper(paper.id)}
                ctx={ctx}
              />
            ))}
          </div>
        </aside>

        {/* Right: Analysis + Visual Infographic Studio */}
        <section className="ps-workspace">
          {!selectedId && !analyzing && (
            <div className="ps-placeholder">
              <Sparkles />
              <h3>{L("选一篇论文，自动拆解并生成 X 爆款配图", "Pick a paper to break down & generate X visuals")}</h3>
              <p className="muted">
                {L(
                  "支持一键中文翻译、提炼反常识结论、生成 4 套高颜值信息图（支持 16:9 / 4:5 / 5:2 封面）、3 种 X 文案草稿与 AI 生图 Prompt。",
                  "Auto-translates, extracts insights, renders HD infographic cards (16:9, 4:5, 5:2), and builds X drafts & image prompts locally.",
                )}
              </p>
            </div>
          )}

          {analyzing && (
            <div className="ps-placeholder" role="status">
              <RefreshCw className="spin" />
              <h3>{L("正在深度拆解并翻译论文…", "Analyzing and translating paper…")}</h3>
              <p className="muted">
                {L("提取核心痛点、方法机制、实验数据并排布信息图结构", "Extracting pain points, methods, metrics, and visual layout")}
              </p>
            </div>
          )}

          {analyzeErr && !analyzing && (
            <div className="warning-row" role="alert">
              <span>{analyzeErr}</span>
              {selectedId && (
                <button type="button" className="btn" onClick={() => selectPaper(selectedId, true)}>
                  {L("重试", "Retry")}
                </button>
              )}
            </div>
          )}

          {studio && !analyzing && (
            <>
              {/* Paper Header Bar */}
              <div className="ps-ws-head">
                <div className="flex wrap ps-ws-meta">
                  <span className="ps-score hot">
                    {L("X爆款潜力", "X Score")} {studio.paper.x_potential}
                  </span>
                  <strong>{studio.paper.source}</strong>
                  {studio.paper.arxiv_id && <span className="ps-sig">arXiv:{studio.paper.arxiv_id}</span>}
                  {studio.paper.published && <span className="muted">{studio.paper.published}</span>}
                  {studio.saved_at && (
                    <span className="ps-saved-dot">
                      {L("已保存草稿", "Saved")} · {studio.saved_at.slice(5, 16).replace("T", " ")}
                    </span>
                  )}
                  <div className="push flex wrap">
                    <a
                      href={studio.paper.url}
                      target="_blank"
                      rel="noreferrer"
                      className="btn"
                    >
                      <ExternalLink />
                      {L("原文", "Source")}
                    </a>
                    {studio.paper.pdf_url && (
                      <a
                        href={studio.paper.pdf_url}
                        target="_blank"
                        rel="noreferrer"
                        className="btn"
                      >
                        <FileText />
                        PDF
                      </a>
                    )}
                    <button
                      type="button"
                      className="btn"
                      onClick={() => selectPaper(studio.paper.id, true)}
                      title={L("放弃未保存改动并重新解析", "Re-analyze from source")}
                    >
                      <RefreshCw />
                      {L("重析", "Re-run")}
                    </button>
                    <button
                      type="button"
                      className="btn primary"
                      disabled={saving}
                      onClick={handleSave}
                    >
                      <Save />
                      {saving ? L("保存中…", "Saving…") : L("保存草稿", "Save Draft")}
                    </button>
                  </div>
                </div>
                <h2 className="ps-ws-title">{studio.paper.zh_title}</h2>
                {studio.paper.zh_title !== studio.paper.title && (
                  <p className="ps-ws-en">{studio.paper.title}</p>
                )}
              </div>

              {/* Studio Sub-tabs */}
              <div className="ps-subtabs flex wrap" role="tablist">
                {(
                  [
                    ["visual", ImageIcon, L("信息图生图画布", "Infographic Studio")],
                    ["drafts", FileText, L("X 爆款文案", "X Post Drafts")],
                    ["prompts", Wand2, L("AI 生图 Prompt", "AI Image Prompts")],
                    ["source", BookOpen, L("原文与双语摘要", "Bilingual Abstract")],
                  ] as const
                ).map(([k, Icon, label]) => (
                  <button
                    key={k}
                    type="button"
                    role="tab"
                    aria-selected={studioTab === k}
                    className={"ps-tab" + (studioTab === k ? " on" : "")}
                    onClick={() => setStudioTab(k)}
                  >
                    <Icon />
                    {label}
                  </button>
                ))}
              </div>

              {/* TAB 1: Built-in HD Visual Infographic Generator */}
              {studioTab === "visual" && (
                <div className="ps-visual-pane">
                  <div className="ps-canvas-controls flex wrap">
                    <div className="ps-ctrl-group flex wrap">
                      <span className="muted">{L("风格", "Theme")}</span>
                      {Object.values(THEMES).map((th) => (
                        <button
                          key={th.id}
                          type="button"
                          className={"ps-pill" + (studio.card.theme === th.id ? " on" : "")}
                          onClick={() => updateCard({ theme: th.id })}
                        >
                          <span
                            className="ps-swatch"
                            style={{ background: th.bg, borderColor: th.accent }}
                          />
                          {L(th.zh, th.en)}
                        </button>
                      ))}
                    </div>

                    <div className="ps-ctrl-group flex wrap">
                      <span className="muted">{L("画幅", "Ratio")}</span>
                      {(Object.keys(RATIOS) as CardData["ratio"][]).map((rk) => (
                        <button
                          key={rk}
                          type="button"
                          className={"ps-pill" + (studio.card.ratio === rk ? " on" : "")}
                          onClick={() => updateCard({ ratio: rk })}
                        >
                          {L(RATIOS[rk].zh, RATIOS[rk].en)}
                        </button>
                      ))}
                    </div>

                    <div className="ps-ctrl-actions flex wrap push">
                      <button
                        type="button"
                        className={"btn" + (showEditor ? " chosen" : "")}
                        onClick={() => setShowEditor(!showEditor)}
                      >
                        <Sliders />
                        {showEditor ? L("收起文字微调", "Hide Editor") : L("微调图文内容", "Edit Card Text")}
                      </button>
                      <button type="button" className="btn" onClick={copyPngToClipboard}>
                        {copiedKey === "png" ? <Check /> : <Copy />}
                        {copiedKey === "png" ? L("已复制图片", "Copied PNG") : L("复制图片", "Copy PNG")}
                      </button>
                      <button type="button" className="btn primary" onClick={downloadPng}>
                        <Download />
                        {L("下载高清 PNG", "Download PNG")}
                      </button>
                    </div>
                  </div>

                  {/* Live Canvas Preview */}
                  <div className={"ps-canvas-stage ratio-" + studio.card.ratio.replace(":", "-")}>
                    <canvas ref={canvasRef} className="ps-canvas" />
                  </div>

                  {/* Live Card Content Editor */}
                  {showEditor && (
                    <div className="ps-card-editor">
                      <div className="ps-ed-grid">
                        <label>
                          <span>{L("主标题（图上大字）", "Headline")}</span>
                          <input
                            value={studio.card.title}
                            onChange={(e) => updateCard({ title: e.target.value })}
                          />
                        </label>
                        <label>
                          <span>{L("账号署名 / 水印", "Creator Handle")}</span>
                          <input
                            value={studio.card.handle}
                            onChange={(e) => updateCard({ handle: e.target.value })}
                          />
                        </label>
                        <label className="span-2">
                          <span>{L("副标题 / 反常识钩子", "Hook Subtitle")}</span>
                          <input
                            value={studio.card.subtitle}
                            onChange={(e) => updateCard({ subtitle: e.target.value })}
                          />
                        </label>
                      </div>

                      <div className="ps-ed-subhead">{L("顶部 3 个关键指标卡", "3 Key Metric Chips")}</div>
                      <div className="ps-ed-stats">
                        {studio.card.stats.map((st, idx) => (
                          <div key={idx} className="ps-ed-stat-box">
                            <input
                              value={st.value}
                              onChange={(e) => updateStat(idx, { value: e.target.value })}
                              placeholder={L("数值/关键词", "Value")}
                            />
                            <input
                              value={st.label}
                              onChange={(e) => updateStat(idx, { label: e.target.value })}
                              placeholder={L("指标说明", "Label")}
                            />
                          </div>
                        ))}
                      </div>

                      <div className="ps-ed-subhead">{L("4 宫格结构化拆解卡片", "4 Breakdown Blocks")}</div>
                      <div className="ps-ed-sections">
                        {studio.card.sections.map((sec, idx) => (
                          <div key={idx} className="ps-ed-sec-box">
                            <div className="flex">
                              <input
                                value={sec.tag}
                                onChange={(e) => updateSection(idx, { tag: e.target.value })}
                                className="ps-ed-tag"
                              />
                              <input
                                value={sec.title}
                                onChange={(e) => updateSection(idx, { title: e.target.value })}
                                className="grow"
                              />
                            </div>
                            <textarea
                              rows={3}
                              value={sec.body}
                              onChange={(e) => updateSection(idx, { body: e.target.value })}
                            />
                          </div>
                        ))}
                      </div>

                      <div className="ps-ed-grid">
                        <label className="span-2">
                          <span>{L("底部金句 / 实操结论条", "Bottom Takeaway Banner")}</span>
                          <input
                            value={studio.card.takeaway}
                            onChange={(e) => updateCard({ takeaway: e.target.value })}
                          />
                        </label>
                        <label className="span-2">
                          <span>{L("底部出处引用", "Citation Footer")}</span>
                          <input
                            value={studio.card.citation}
                            onChange={(e) => updateCard({ citation: e.target.value })}
                          />
                        </label>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 2: X Post Drafts */}
              {studioTab === "drafts" && (
                <div className="ps-drafts-pane">
                  <div className="flex wrap ps-draft-bar">
                    <div className="segmented">
                      {(
                        [
                          ["short", L("爆款单帖", "Viral Single Post")],
                          ["contrast", L("反常识对比帖", "Contrast Hook")],
                          ["thread", L("长文 / Thread 大纲", "Article / Thread")],
                        ] as const
                      ).map(([k, label]) => (
                        <button
                          key={k}
                          type="button"
                          aria-pressed={draftKind === k}
                          onClick={() => setDraftKind(k)}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <span className="muted">
                      {studio.drafts[draftKind].length} {L("字", "chars")}
                    </span>
                    <div className="push flex wrap">
                      <button type="button" className="btn" onClick={saveDraftToNotes}>
                        <Bookmark />
                        {L("写入条目笔记并收藏", "Save to Notes")}
                      </button>
                      <button
                        type="button"
                        className="btn primary"
                        onClick={() => copyText("draft-" + draftKind, studio.drafts[draftKind])}
                      >
                        {copiedKey === "draft-" + draftKind ? <Check /> : <Copy />}
                        {copiedKey === "draft-" + draftKind
                          ? L("已复制文案", "Copied")
                          : L("复制 X 文案", "Copy X Draft")}
                      </button>
                    </div>
                  </div>
                  <textarea
                    className="ps-draft-box"
                    rows={15}
                    value={studio.drafts[draftKind]}
                    onChange={(e) =>
                      setStudio((prev) =>
                        prev
                          ? {
                              ...prev,
                              drafts: { ...prev.drafts, [draftKind]: e.target.value },
                            }
                          : prev,
                      )
                    }
                  />
                  <p className="muted ps-note">
                    {L(
                      "安全提示：SignalFlow 仅生成本地草稿，绝不自动发帖。配图建议搭配「信息图生图画布」一键下载或复制 PNG。",
                      "Safety note: drafts remain strictly local and are never auto-posted.",
                    )}
                  </p>
                </div>
              )}

              {/* TAB 3: AI Image Generation Prompts */}
              {studioTab === "prompts" && (
                <div className="ps-prompts-pane">
                  <p className="muted">
                    {L(
                      "如果你想用 Nano Banana / Gemini / Midjourney 生成更具插画感的信息图，可直接一键复制下面针对这篇论文定制的提示词：",
                      "Copy any tailored prompt below into Nano Banana, Gemini Image, or Midjourney for illustrated infographics:",
                    )}
                  </p>
                  <div className="ps-prompt-list">
                    {studio.image_prompts.map((item) => (
                      <div key={item.id} className="ps-prompt-card">
                        <div className="flex wrap ps-prompt-head">
                          <strong>{L(item.name, item.en_name)}</strong>
                          <span className="ps-sig">{item.ratio}</span>
                          <button
                            type="button"
                            className="btn push"
                            onClick={() => copyText("prompt-" + item.id, item.prompt)}
                          >
                            {copiedKey === "prompt-" + item.id ? <Check /> : <Copy />}
                            {copiedKey === "prompt-" + item.id
                              ? L("已复制", "Copied")
                              : L("复制 Prompt", "Copy Prompt")}
                          </button>
                        </div>
                        <textarea
                          rows={5}
                          value={item.prompt}
                          onChange={(e) => {
                            const val = e.target.value;
                            setStudio((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    image_prompts: prev.image_prompts.map((p) =>
                                      p.id === item.id ? { ...p, prompt: val } : p,
                                    ),
                                  }
                                : prev,
                            );
                          }}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* TAB 4: Bilingual Source Abstract */}
              {studioTab === "source" && (
                <div className="ps-source-pane">
                  <div className="ps-abs-grid">
                    <div className="ps-abs-box">
                      <h4>{L("中文精译摘要", "Chinese Abstract")}</h4>
                      <p>{studio.paper.zh_summary}</p>
                    </div>
                    <div className="ps-abs-box">
                      <h4>{L("英文原始摘要", "Original Abstract")}</h4>
                      <p>{studio.paper.summary || L("源站未返回摘要", "No abstract provided")}</p>
                    </div>
                  </div>
                  <div className="ps-source-foot flex wrap">
                    {studio.paper.author && (
                      <span className="muted">
                        {L("作者：", "Authors: ")}
                        {studio.paper.author}
                      </span>
                    )}
                    <button
                      type="button"
                      className="btn push"
                      onClick={() => ctx.open(studio.paper)}
                    >
                      {L("在 SignalFlow 详情抽屉中打开", "Open Full Item Drawer")}
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
