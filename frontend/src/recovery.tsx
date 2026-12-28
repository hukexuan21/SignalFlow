import React from "react";
import {
  ArrowUpRight,
  Cloud,
  CloudOff,
  RefreshCw,
  ServerOff,
} from "lucide-react";
import { L, LanguageSwitch } from "./i18n";
import "./recovery.css";

export function installRecovery() {
  // Serve a help message only on a failed navigation. Running the launcher is
  // always an explicit local action. There is no cached feed or write queue.
  if (
    !["127.0.0.1", "localhost"].includes(location.hostname) ||
    !window.isSecureContext ||
    !("serviceWorker" in navigator) ||
    !document.querySelector('script[type=module][src^="/assets/"]')
  )
    return;
  navigator.serviceWorker
    .register("/recovery.js", { scope: "/", updateViaCache: "none" })
    .catch(() => {}); // A restricted browser can still use the normal site.
}

export function LocalUnavailable({ reason, retry, initial = false }) {
  const content = (
    <div className="local-offline" role="alert">
      <div className="offline-copy">
        <strong>
          <ServerOff />
          {L("本机读取中断", "Local reader unavailable")}
        </strong>
        <p>
          {reason}{" "}
          {initial
            ? ""
            : L(
                "当前保留上次加载的内容。",
                "The last view is still on screen.",
              )}
        </p>
        <p>
          {L("若服务已退出，双击原文件夹中的 ", "If the service stopped, run ")}
          <code>Start-SignalFlow.cmd</code>
          {L(
            "。页面会自动重连，未保存的草稿请留在本页。",
            " in the original folder. Keep this tab open for drafts and automatic reconnection.",
          )}
        </p>
      </div>
      <button className="btn" onClick={retry}>
        <RefreshCw />
        {L("立即重试", "Retry now")}
      </button>
    </div>
  );
  return initial ? (
    <div className="local-start">
      <section>
        <div className="flex">
          <img src="/signal.svg" width="25" alt="" />
          <b>SignalFlow</b>
          <div className="push">
            <LanguageSwitch />
          </div>
        </div>
        {content}
      </section>
    </div>
  ) : (
    content
  );
}

export class ReaderBoundary extends React.Component<
  { children: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="local-start">
        <section role="alert">
          <b>SignalFlow</b>
          <h2>
            {L("阅读页遇到渲染错误", "The reader could not display this page")}
          </h2>
          <p>
            {L(
              "刷新会丢失本页未保存的编辑。已保存的内容仍在本机。",
              "Reloading discards unsaved edits in this tab. Saved data stays local.",
            )}
          </p>
          <button className="btn" onClick={() => location.reload()}>
            {L("刷新页面", "Reload reader")}
          </button>
        </section>
      </div>
    );
  }
}

export function DriveSummary({ drive, at, goto, online }) {
  if (!drive?.configured) return null;
  const minutesSince = (v: string) =>
    Math.max(0, Math.floor((Date.parse(at) - Date.parse(v)) / 60000));
  const staleCheck = drive.checked && minutesSince(drive.checked) > 3;
  const staleData = drive.batch && minutesSince(drive.batch) >= 240;
  const warn = !online || drive.error || staleCheck || drive.retry || staleData;
  const label = !online
    ? L("连接中断", "Disconnected")
    : drive.error
      ? L("检查同步目录", "Check folder")
      : staleCheck
        ? L("检查延迟", "Scan delayed")
        : !drive.checked
          ? L("等待检查", "Awaiting scan")
          : drive.retry
            ? L("等待重试", "Retry pending")
            : drive.waiting
              ? L("正在接收", "Receiving")
              : !drive.batch
                ? L("等待首批", "No batches")
                : staleData
                  ? L("超过 4 小时未更新", "No update in 4h")
                  : L("已收到数据", "Batch received");
  const caption = drive.error
    ? L("请确认 Google Drive 桌面版已运行", "Check Drive for desktop")
    : drive.batch
      ? L("最近批次 ", "Last batch ") +
        drive.batch.slice(5, 16).replace("T", " ") +
        L(" · 北京时间", " · UTC+8")
      : L("本地阅读可继续使用", "Local reading is available");
  return (
    <button
      className={"drive-line" + (warn ? " attention" : "")}
      onClick={() => goto(12)}
    >
      <span>
        {drive.error ? <CloudOff /> : <Cloud />} Google Drive <ArrowUpRight />
      </span>
      <strong>{label}</strong>
      <small>{caption}</small>
    </button>
  );
}
