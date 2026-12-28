import React, { useState, useEffect } from "react";
import {
  CloudDownload,
  FolderOpen,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { api, L, date, num } from "./main";
import { localizedMessage } from "./i18n";
import "./cloud.css";

function reason(code:string) {
  if(!code) return "";
  const descriptions:Record<string,string>={
    TIMEOUT:L("请求超时","Request timed out"),
    NETWORK:L("网络连接失败","Connection failed"),
    BUDGET:L("本轮时间或请求预算已用完","Run budget reached"),
    SIZE:L("响应体积超限","Response too large"),
    FORMAT:L("来源格式无法解析","Unexpected response format"),
    EMPTY:L("来源未返回有效条目","No usable entries"),
    INVALID_ITEMS:L("部分条目缺失必要字段","Entries missing required fields"),
    WRITE:L("未能确认云端写入","Cloud write unconfirmed"),
    HTTP_429:L("来源限制访问频率","Source rate limit"),
    HTTP_403:L("来源拒绝访问","Access denied by source"),
    HTTP_404:L("来源地址不存在","Source not found"),
    "Invalid JSON / fields / URL":L("JSON、字段或链接无效","Invalid JSON, fields or URL"),
    "ID conflict":L("同一批次编号对应不同内容","Batch ID reused for different content"),
    "> 2 MB":L("文件超过 2 MB","File exceeds 2 MB"),
  };
  if(descriptions[code])return descriptions[code];
  if(/^HTTP_5/.test(code))return L("来源服务器错误","Source server error");
  return localizedMessage(code);
}

function DeliverySummary({data:d}) {
  const c=d.check;
  const recent=d.last_import;
  const seen=d.sources.length;
  const fallback=d.sources.filter(s=>s.enabled && !s.covered).length;
  const guidance=c.error ? L("检查 Drive 桌面版和专用目录，再重试。","Check Drive for desktop and the dedicated folder, then retry."):
    !seen && !d.log_time ? L("尚未收到云端批次或日志。请核对脚本执行记录与桌面版同步。","Awaiting batches or logs. Check the script executions and desktop sync."):
    !seen ? L("已收到日志，尚无来源批次。请检查 incoming 是否已下载。","Logs arrived without source batches. Check the incoming folder."):
    !d.log_time ? L("已收到批次，日志缺失。暂时无法核对本轮用量。","Batches arrived without a log. Usage is unavailable for now."):
    fallback ? L("未被云端覆盖的已启用来源仍会由本机按计划采集。","Enabled local sources without current coverage will run on schedule."):
    L("根据本机收到的文件判断。云端定时器需在脚本中核对。","Based on local files. Verify the trigger in Apps Script.");
  return <section className="delivery-summary">
    <div className="delivery-line">
      <strong>{L("自动接替","Automatic fallback")}</strong>
      <span className={seen && d.covered ? "accent":"muted"}>
        {L("近 4 小时云端成功 ","Cloud success in 4h ")}{d.covered ?? 0} / {seen}
      </span>
      <span>{L("需要本机接替 ","Local fallback ")}{fallback}</span>
    </div>
    <p className="muted">{guidance}</p>
    {recent?.at && <div className="delivery-line">
      <strong>{L("最近有条目的导入","Last import with items")}</strong>
      <span>{date(recent.at)}</span>
      <span>{L("新增 ","Added ")}{recent.added} · {L("重复 ","Duplicates ")}{recent.duplicates}</span>
    </div>}
    {c.at && <div className="delivery-line muted">
      <span>{L("上次检查接收 ","Files accepted ")}{num(c.files || 0)}{L(" 份","")}</span>
      <span>{L("整份文件去重 ","File replays ")}{num(c.replayed || 0)}</span>
      <span>{L("最近云端日志 ","Last run log ")}{date(d.log_time)}</span>
    </div>}
  </section>;
}

export function CloudSync({ ctx }) {
  const [d, set] = useState<any>(null),
    [path, edit] = useState(""),
    [busy, working] = useState(false),
    [error, fail] = useState(""),
    [loadingError, readFailure]=useState(""),
    [version,reload]=useState(0);
  useEffect(() => {
    if(busy) return;
    const request=new AbortController();
    api("cloud",undefined,request.signal)
      .then((v) => {
        if (!request.signal.aborted) {
          set(v);
          readFailure("");
        }
      })
      .catch((e) => { if(!request.signal.aborted) readFailure(e.message); });
    return () => request.abort();
  }, [ctx.d.ts,busy,version]);
  useEffect(()=>{
    if(!d?.scanning || busy) return;
    const t=setTimeout(()=>reload(v=>v+1),4000);
    return ()=>clearTimeout(t);
  },[d,busy]);
  async function action(config?: string) {
    if(busy) return;
    working(true);
    fail("");
    try {
      if (config !== undefined) {
        set(await api("cloud/config", { path: config }));
        edit("");
      }
      if (config !== "") {
        const v = await api("cloud/scan", {});
        ctx.toast(
          v.busy
            ? L("正在检查", "Scan in progress")
            : localizedMessage(v.error) ||
                L("本次新增 ", "Added ") +
                  (v.added || 0) +
                  L(" · 重复 ", " · Duplicates ") +
                  (v.duplicates || 0),
        );
      }
      await ctx.refresh();
    } catch (e) {
      fail(e.message);
    } finally {
      working(false);
    }
  }
  const retry=loadingError && <div className="warning-row" role="alert">
    {loadingError}
    <button className="btn" onClick={()=>reload(v=>v+1)}>{L("重试","Retry")}</button>
  </div>;
  if (!d) return retry || <p>{L("正在读取本机回执…", "Reading local receipts…")}</p>;
  const c = d.check,
    q = d.quota,
    live = d.configured;
  return (
    <div className="drive">
      {retry}
      <div className="driveintro">
        <div className="flex wrap">
          <FolderOpen />
          <strong>
            {live ? d.folder : L("连接本机同步目录", "Connect a local folder")}
          </strong>
          <span className={c.error ? "warn" : "muted"}>
            {!live
              ? L("未配置", "Off")
              : busy || d.scanning ? L("正在检查…","Scanning…") :
               localizedMessage(c.error) || (c.at ? L("最近检查 ", "Checked ") + date(c.at) : L("等待首次检查","Waiting for initial scan"))}
          </span>
          {live && (
            <button
              disabled={busy || d.scanning}
              className="btn primary push"
              onClick={() => action()}
            >
              <RefreshCw />
              {L("立即检查", "Scan now")}
            </button>
          )}
        </div>
        <p className="muted">
          {L(
            "只读 Google Drive 桌面版中的 SignalFlow 文件夹。收藏、笔记、数据库和回执留在本机。此处无法验证 Google 账号或云端触发器。",
            "Reads only the local SignalFlow folder in Drive for desktop. Your library and receipts stay local. Account and trigger status are unverified.",
          )}
        </p>
        <details open={!live || !!c.error}>
          <summary>{L("配置同步目录", "Folder settings")}</summary>
          <form
            className="flex wrap"
            onSubmit={(e) => {
              e.preventDefault();
              if (path.trim()) action(path.trim());
            }}
          >
            <input
              aria-label={L("本地目录", "Local folder")}
              placeholder={L(
                "粘贴包含 incoming 等五个子目录的绝对路径",
                "Absolute folder path containing incoming and four other folders",
              )}
              value={path}
              onChange={(e) => edit(e.target.value)}
            />
            <button className="btn primary" disabled={busy || !path.trim()}>
              {L("保存并导入", "Save & import")}
            </button>
            {live && (
              <button
                type="button"
                className="btn"
                disabled={busy}
                onClick={() => action("")}
              >
                {L("停用本机同步", "Disable locally")}
              </button>
            )}
          </form>
          <p className="muted">
            {L(
              "启用后会自动处理 incoming、agents 和 logs 中已稳定 20 秒的 JSON。请只选自己管理的专用目录。",
              "Use a private, dedicated folder. JSON files in incoming, agents and logs are processed automatically after 20 seconds.",
            )}
          </p>
        </details>
        {error && (
          <p role="alert" className="warn">
            {error}
          </p>
        )}
        {!!(c.retry || c.waiting) && (
          <p className="warn">
            {L("待处理 ", "Waiting ")}
            {c.waiting} · {L("下轮重试 ", "Retry ")}
            {c.retry}
          </p>
        )}
      </div>
      {live && <DeliverySummary data={d} />}
      <div className="drivefacts">
        {[
          [L("云端最近采集尝试", "Last cloud attempt"), date(d.cloud)],
          [L("最近接收数据包", "Last batch received"), date(d.local)],
          [
            L("累计新增 / 重复", "Added / duplicates"),
            num(d.added) + " / " + num(d.duplicates),
          ],
          [
            L("云端跳过 / 本机隔离", "Cloud skips / isolated"),
            num(d.skipped) + " / " + num(d.isolated),
          ],
        ].map(([label, value]) => (
          <div key={label}>
            <span className="muted">{label}</span>
            <b>{value}</b>
          </div>
        ))}
      </div>
      <h3 className="flex">
        <CloudDownload />
        {L("来源交付记录", "Source deliveries")}
      </h3>
      <p className="muted">
        {L(
          "最近 4 小时成功交付时，自动采集跳过相同配置。失败或过期后，已启用的本地来源按计划接替。时间为北京时间。",
          "Successful deliveries suppress matching automatic requests for four hours. Enabled local sources resume on schedule after failure or expiry. Times in UTC+8.",
        )}
      </p>
      {!d.sources.length && (
        <p className="driveempty">
          {L(
            "尚无批次。云端运行后，请等待桌面版完成下载。",
            "No deliveries yet. Wait for Drive for desktop after a cloud run.",
          )}
        </p>
      )}
      {d.sources.map((s) => (
        <div className="driveitem" key={s.kind + s.config}>
          <div>
            <strong>{s.name}</strong>
            <div className="muted">
              {date(s.collected)} · {s.requests} GET
            </div>
          </div>
          <div>
            <span className={s.covered ? "accent" : "warn"}>
              {s.status == "ok"
                ? s.covered
                  ? L("交付成功", "Delivered")
                  : L("已过期", "Stale")
                : s.status == "partial"
                  ? L("部分成功", "Partial")
                  : L("失败", "Failed")}{" "}
              {s.error && <span title={s.error}> · {reason(s.error)}{s.error.startsWith("HTTP_") && " ("+s.error.slice(5)+")"}</span>}
            </span>
            <div className="muted">
              {s.enabled == null
                ? L("仅云端", "Cloud only")
                : !s.enabled
                  ? L("本地已暂停", "Local paused")
                  : s.covered
                    ? L("本地待命", "Standby")
                    : L("本地按计划运行", "Local active")}
            </div>
          </div>
          <div className="muted">
            {L("新增 ", "Added ")}
            {s.added} · {L("重复 ", "Duplicates ")}
            {s.duplicates} · {L("跳过 ", "Skipped ")}
            {s.skipped}
          </div>
        </div>
      ))}
      <h3 className="flex">
        <ShieldCheck />
        {L("过去 24 小时 · 配额估算", "Last 24 hours · Quota estimate")}
      </h3>
      <p>
        {q.runs
          ? L("收到 ", "Received ") +
            q.runs +
            L(" 份日志 · 请求 ", " logs · Fetch ") +
            q.requests +
            " / 20,000 · " +
            L("运行约 ", "Runtime ~") +
            (q.ms / 60000).toFixed(2) +
            " / 90 min · " +
            L("未执行来源 ", "Deferred ") +
            q.pending
          : L("缺失运行日志，无法估算。", "No run logs available.")}
      </p>
      <p className="muted">
        {L(
          "按个人账号参考限额和已同步日志累计。缺失日志、其他脚本和服务端结算可能造成偏差。",
          "Consumer limits and delivered logs only. Missing logs, other scripts and provider accounting can change actual use.",
        )}
      </p>
      {!!d.issues.length && (
        <>
          <h3>{L("异常隔离 · 最近 10 份", "Quarantine · Latest 10")}</h3>
          <p className="muted">
            {L(
              "原件保留。修复后另存为新的 JSON 再检查。",
              "Originals preserved. Save corrected data as fresh JSON.",
            )}
          </p>
          {d.issues.map((x) => (
            <p className="warn" key={x.location}>
              {x.location} · {reason(x.error)}
            </p>
          ))}
        </>
      )}
    </div>
  );
}
