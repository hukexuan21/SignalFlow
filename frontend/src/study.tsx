import React, { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight, Bookmark, BookOpenCheck, CalendarClock, CalendarPlus, Check,
  ChevronLeft, ChevronRight, CircleAlert, Clock3, FileSpreadsheet, GraduationCap,
  Landmark, ListChecks, NotebookPen, RefreshCw, Workflow, BriefcaseBusiness,
} from "lucide-react";
import { api, Brand, cats, num, states } from "./main";
import { en, L } from "./i18n";
import { RowTranslateButton, useTranslatedItem } from "./translate";
import "./study.css";

type Hit = { field: "title" | "tags" | "summary"; term: string; before: string; after: string };
type Article = {
  id: number; title: string; source: string; category: string; url: string; published?: string;
  created: string; read_at?: string; saved: number; score: number; review?: string;
  state: string; match?: Hit;
};
type Page = {
  counts: Record<string, number>; total: number; offset: number; limit: number;
  items: Article[]; today?: string; week?: { day: string; count: number }[];
};

function usePage(route: string, revision: object) {
  const [response, set] = useState<{route:string; value: Page}>();
  const [error, fail] = useState("");
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const request = new AbortController();
    fail("");
    api(route, undefined, request.signal)
      .then(value => { if (!request.signal.aborted) set({ route, value }); })
      .catch(err => { if (!request.signal.aborted) fail(err.message); });
    return () => request.abort();
  }, [route, revision, attempt]);
  return {
    data: response?.route === route ? response.value : null,
    error,
    retry: () => retry(x => x+1)
  };
}

function Notice({ error, retry, data }) {
  if (error) return <div role="alert" className="warning-row">
    <CircleAlert /><span>{error}</span>
    <button type="button" className="btn" onClick={retry}><RefreshCw />{L("重试","Retry")}</button>
  </div>;
  if (!data) return <div role="status" className="study-wait">{L("正在读取本地资料…","Reading your local library…")}</div>;
  return null;
}

function Pager({ data, turn }: {data: Page; turn:(n:number)=>void}) {
  if (data.total <= data.limit && !data.offset) return null;
  return <div className="study-pager flex">
    <button className="btn" disabled={data.offset === 0} onClick={() => turn(Math.max(0, data.offset-data.limit))}>
      <ChevronLeft /> {L("上一页","Previous")}
    </button>
    <span className="muted">{data.total ? Math.min(data.total, data.offset + 1) : 0}–{Math.min(data.offset + data.limit,data.total)} / {num(data.total)}</span>
    <button className="btn" disabled={data.offset+data.limit >= data.total} onClick={() => turn(data.offset+data.limit)}>
      {L("下一页","Next")} <ChevronRight />
    </button>
  </div>;
}

const tracks = () => [
  { key:"finance", icon:Landmark, name:L("财会与金融","Accounting & finance"),
    prompt:L("挑一个财务指标，记录它的口径、期间和原始出处。", "Pick one financial metric. Note its definition, reporting period and primary source.") },
  { key:"data", icon:FileSpreadsheet, name:L("数据分析","Data analysis"),
    prompt:L("找一个能用表格或 SQL 复现的分析步骤，先写下输入和预期结果。", "Find a step you can reproduce in a spreadsheet or SQL. Record the inputs and expected result.") },
  { key:"automation", icon:Workflow, name:L("AI 与自动化","AI & automation"),
    prompt:L("选一个重复任务，标出可以交给工具的步骤和需要人工复核的地方。", "Choose a recurring task. Identify one step to automate and one that needs human review.") },
  { key:"business", icon:BriefcaseBusiness, name:L("商业与接单","Business & freelance"),
    prompt:L("核对客户是谁、交付物是什么，以及哪些数字有公开依据。招聘信息以原文为准。", "Identify the customer, deliverable and supporting numbers. Check openings at the source.") },
  { key:"campus", icon:GraduationCap, name:L("竞赛与实习","Campus & careers"),
    prompt:L("可能只是文章提及。请在主办方原文核实资格、地点和截止日期。", "A mention may be a past event. Verify eligibility, location and deadlines with the organizer.") },
];

function Item({ r, ctx, today = "" }: { r:Article; ctx: any; today?:string }) {
  const [busy, wait] = useState(false);
  const tr = useTranslatedItem(r);
  const [error, warn] = useState("");
  const [editing, edit] = useState(false);
  const [day, setDay] = useState("");
  const feedback = useRef<HTMLButtonElement>(null);
  const hit = r.match;
  const field = hit && L({title:"标题",tags:"标签",summary:"摘要"},{title:"Title",tags:"Tag",summary:"Summary"})[hit.field];
  async function update(fields) {
    if (busy) return;
    wait(true);
    warn("");
    try {
      await ctx.change([r.id], fields, Object.fromEntries(Object.keys(fields).map(k => [k, r[k]])));
      edit(false);
      feedback.current?.focus();
    } catch (e) {
      warn(e.message);
      if(e.status===409) ctx.refresh();
    } finally { wait(false); }
  }
  const remaining = r.review && today ? Math.round((Date.parse(r.review) - Date.parse(today)) / 86400000) : null;
  function after(n: number) {
    return new Date(Date.parse(today) + n * 86400000).toISOString().slice(0,10);
  }
  return <article className={"study-item" + (ctx.active === r.id ? " active" : "")} data-item={r.id}>
    <div className="study-row">
      <div className="study-content">
        <div className="flex wrap meta">
          <Brand s={r.source} /><strong>{r.source}</strong>
          <span>{cats(ctx.d,r.category)}</span>
          <time dateTime={r.published || r.created}>{r.published ? r.published.slice(0,10) : L("入库 ","Added ") + r.created.slice(0,10)}</time>
          {r.read_at && hit && <span>{L("已读","Read")}</span>}
          {(!hit || r.review) && <span className={remaining !== null && remaining <= 0 ? "amber" : "accent"}>
            {remaining === null ? states()[r.state] : remaining < 0 ? L("逾期 ","Overdue ") + (-remaining) + L(" 天","d") : remaining===0 ? L("今天复习","Due today") : r.review}
          </span>}
        </div>
        <button className={"storytitle" + (r.read_at ? " read":"")} title={tr.titleTranslated ? r.title : undefined} onClick={() => ctx.open(r)}>{tr.title}</button>
        {hit && <div className="match-text"><span>{field}</span> {hit.before}<mark>{hit.term}</mark>{hit.after}</div>}
      </div>
      <div className="study-tools flex">
        <RowTranslateButton item={r} />
        <button className={"icon"+(r.saved ? " chosen":"")} type="button" aria-pressed={Boolean(r.saved)}
          title={r.saved ? L("取消收藏","Unsave") : L("收藏","Save")} disabled={busy} onClick={() => update({saved: !r.saved})}>
          <Bookmark fill={r.saved ? "currentColor":"none"} />
        </button>
        <a href={r.url} target="_blank" rel="noreferrer" className="icon" title={L("打开原文","Original")}><ArrowUpRight /></a>
        <button type="button" className="btn schedule-due" disabled={busy} ref={feedback} aria-expanded={editing}
          onClick={() => { setDay(r.review || ""); edit(!editing); }}>
          <CalendarPlus />{r.review ? L("调整日期","Reschedule") : L("安排复习","Schedule")}
        </button>
      </div>
    </div>
    {error && <p className="amber" role="alert">{error}</p>}
    {editing && <div className="date-actions flex wrap">
      <span className="muted">{L("复习日期 · 北京时间","Review date · UTC+8")}</span>
      {[1,3,7].map(n=> <button key={n} className="btn" type="button" aria-pressed={day===after(n)}
        onClick={() => setDay(after(n))}>{n===1 ? L("明天","Tomorrow") : L(n+" 天后","In "+n+" days")}</button>)}
      <input type="date" aria-label={L("复习日期","Review date")} value={day} onChange={e=>setDay(e.target.value)}
        min={today} max="9999-12-31" />
      <button type="button" className="btn primary" disabled={busy || !day || day===r.review || day<today || day.length!==10}
        onClick={()=>update({review: day})}><Check/>{L("确认日期","Set date")}</button>
      <button type="button" className="btn" onClick={()=>edit(false)}>{L("取消","Cancel")}</button>
    </div>}
  </article>;
}

function goToTop() {
  window.scrollTo({top:0, behavior:"instant"});
}

export function StudyTracks({ ctx }) {
  const options = tracks();
  const [track, select] = useState("finance"), [view, filter] = useState("all"), [offset, turn] = useState(0);
  const query = usePage("study/tracks?track="+track+"&view="+view+"&offset="+offset, ctx.d);
  const data = query.data;
  const current = options.find(t=>t.key===track)!;
  return <div className="study">
    <div className="track-rail" role="group" aria-label={L("选择专题","Choose a track")}>
      {options.map(t => <button key={t.key} type="button" aria-pressed={track===t.key}
        onClick={()=>{select(t.key);turn(0);}}>
        <t.icon/><span>{t.name}</span><strong>{data?.counts[t.key] ?? "–"}</strong>
      </button>)}
    </div>
    <div className="study-guide">
      <div><NotebookPen/><b>{L("带着问题读","Reading prompt")}</b></div>
      <p>{current.prompt}</p>
    </div>
    <div className="flex wrap study-bar">
      <div className="segmented">
        {Object.entries({all:L("全部","All"),unread:L("未读","Unread"),saved:L("已收藏","Saved")}).map(([k,v])=>
          <button key={k} type="button" aria-pressed={view===k} onClick={()=>{filter(k);turn(0)}}>{v}</button>)}
      </div>
      <small>{L("匹配标题、标签和摘要，已排除归档、营销和疑似转载。","Matches titles, tags and excerpts. Hides archived, promotional and suspected reposts.")}</small>
    </div>
    <Notice {...query}/>
    {data && <>
      {data.items.map(r => <Item key={r.id} ctx={ctx} r={r} today={ctx.d.ts.slice(0,10)}/>)}
      {!data.items.length && <div className="study-empty">
        <BookOpenCheck/><b>{L("当前没有匹配的资料","No matches in this view")}</b>
        <p>{L("可以切换专题，或查看所有已采集的文章。","Try another track or browse all collected articles.")}</p>
        <button className="btn" onClick={()=>ctx.goto(1)}>{L("全球发现","Discover")}</button>
      </div>}
      <Pager data={data} turn={n=>{turn(n);goToTop()}}/>
    </>}
  </div>;
}

export function ReviewPlan({ ctx }) {
  const [group, select] = useState("due"), [day, setDay] = useState(""), [offset, turn] = useState(0);
  const today = ctx.d.ts.slice(0,10);
  useEffect(()=>{setDay("");turn(0)},[today]);
  const query = usePage("study/review?group="+group+"&offset="+offset+"&day="+day,ctx.d);
  const data=query.data;
  useEffect(()=>{
    if(data && !data.items.length && offset>0) turn(Math.max(0,offset-data.limit));
  },[data,offset]);
  function tab(key:string) {select(key);setDay("");turn(0)}
  return <div className="study">
    <div className="flex wrap review-intro">
      <CalendarClock/>
      <b>{L("未来七天","Next seven days")}</b>
      <span className="muted">{L("北京时间 · 仅本机","UTC+8 · Local only")}</span>
      {!!data?.counts.overdue && <button className="amber push" onClick={()=>tab("due")}>
        {data.counts.overdue}{L(" 条已逾期"," overdue")}</button>}
    </div>
    <div className="review-week" role="group" aria-label={L("按日期筛选","Filter by day")}>
      {data?.week?.map((slot,i) => <button key={slot.day} type="button" aria-pressed={day===slot.day}
        onClick={()=>{setDay(day===slot.day?"":slot.day);turn(0)}}>
        <small>{i===0 ? L("今天","Today") : new Date(slot.day).toLocaleDateString(en?"en-US":"zh-CN",{weekday:"short",timeZone:"UTC"})}</small>
        <b>{slot.day.slice(5).replace("-","/")}</b>
        <span className={slot.count?"has-items":""}>{slot.count || "–"}</span>
      </button>)}
    </div>
    <div className="flex wrap study-bar">
      <div className="segmented">
        {Object.entries({due:L("待复习","Due"),upcoming:L("已安排","Upcoming"),unscheduled:L("待安排","Unscheduled")}).map(([k,v])=>
          <button type="button" key={k} aria-pressed={!day&&group===k} onClick={()=>tab(k)}>{v} <span>{data?.counts[k] ?? "–"}</span></button>)}
      </div>
      <small>{day || (group==="unscheduled"
        ? L("已读、收藏或有实践记录，尚未设置日期。","Read, saved or practice items without a review date.")
        : L("打开文章不会自动更改复习日期。","Opening an item leaves its review date unchanged."))}</small>
    </div>
    <Notice {...query}/>
    {data&&<>
      {data.items.map(r=><Item key={r.id} r={r} ctx={ctx} today={data.today}/>)}
      {!data.items.length&&<div className="study-empty">
        <ListChecks/>
        <b>{day?L("当天没有复习安排","Nothing scheduled for this day"):group==="due"?L("今天没有待复习的内容","Nothing due today"):L("这里还没有内容","No items yet")}</b>
        {group!=="unscheduled"&&data.counts.unscheduled>0 ? <>
          <p>{L("有 ","You have ")}{data.counts.unscheduled}{L(" 条资料还没有复习日期。"," items without a review date.")}</p>
          <button className="btn" onClick={()=>tab("unscheduled")}><Clock3/>{L("挑一篇安排复习","Plan a review")}</button>
        </> : <button className="btn" onClick={()=>ctx.goto(13)}>{L("浏览学习专题","Browse study tracks")}</button>}
      </div>}
      <Pager data={data} turn={n=>{turn(n);goToTop()}}/>
    </>}
  </div>;
}
