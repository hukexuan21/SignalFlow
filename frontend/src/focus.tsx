import React, { useEffect, useState } from "react";
import { CheckCircle2, Circle, Pause, Play, RotateCcw, Shuffle } from "lucide-react";
import { L, loadPreference, savePreference } from "./i18n";
import "./focus.css";

const key = "signalflow.focus.v1";
const total = 20 * 60;
type Focus = {
  day:string;
  ids:number[];
  done:number[];
  left:number;
  since:number | null;
};
const isId = (id:unknown) => Number.isSafeInteger(id) && Number(id) > 0;
function fromLocal(): Focus | null {
  try {
    const value = JSON.parse(loadPreference(key, "null"));
    if (!value || typeof value.day !== "string" || !/^\d{4}-\d\d-\d\d$/.test(value.day) ||
        !Array.isArray(value.ids) || !value.ids.length || value.ids.length > 3 ||
        !value.ids.every(isId) || new Set(value.ids).size !== value.ids.length ||
        !Array.isArray(value.done) || value.done.length > value.ids.length ||
        !value.done.every((id:number)=>value.ids.includes(id)) ||
        new Set(value.done).size !== value.done.length ||
        !Number.isInteger(value.left) || value.left < 0 || value.left > total ||
        (value.since !== null && (!Number.isSafeInteger(value.since) || value.since <= 0))) return null;
    // Whitelist the stored fields so no article content can be written back.
    const {day, ids, done, left, since} = value;
    return {day, ids, done, left, since};
  } catch {
    return null;
  }
}
function remaining(plan:Focus, time:number) {
  return Math.max(0,plan.left - (plan.since === null ? 0 : Math.max(0,Math.floor((time-plan.since)/1000))));
}

// Keep the shortlist diverse. An event reported by two publishers uses one slot.
export function shortlist(candidates:any[], skip:number[] = []) {
  const sources=new Set<string>(),events=new Set<string>(),ids:number[]=[];
  for(const row of candidates) {
    if(!row || !isId(row.id) || skip.includes(row.id) || ids.includes(row.id) || row.read_at ||
       sources.has(row.source) || (row.event && events.has(row.event))) continue;
    ids.push(row.id);
    sources.add(row.source);
    if(row.event) events.add(row.event);
    if(ids.length===3) break;
  }
  return ids;
}

export function useFocusPlan(day?:string) {
  const [saved, setSaved] = useState<Focus | null>(fromLocal);
  const [retained, remember] = useState(true);
  const plan = day && saved?.day === day ? saved : null;
  function update(next:Focus) {
    remember(savePreference(key, JSON.stringify(next)));
    setSaved(next);
  }
  useEffect(()=>{
    const storage=(e:StorageEvent)=>{
      if(e.key===key || e.key===null) setSaved(fromLocal());
    };
    window.addEventListener("storage",storage);
    return ()=>window.removeEventListener("storage",storage);
  },[]);
  function begin(ids:number[]) {
    if(day && ids.length) update({day,ids,done:[],left:total,since:null});
  }
  function toggle(id:number) {
    if(!plan || !plan.ids.includes(id)) return;
    const done=plan.done.includes(id) ? plan.done.filter(x=>x!==id) : [...plan.done,id];
    const finished=done.length===plan.ids.length;
    update({...plan,done,...(finished ? {left:remaining(plan,Date.now()),since:null} : {})});
  }
  function pauseOrStart() {
    if(!plan) return;
    const at=Date.now();
    const left=remaining(plan,at);
    if(!left) update({...plan,left:total,since:null});
    else update({...plan,left,since:plan.since ? null : at});
  }
  return {plan,begin,toggle,pauseOrStart,retained};
}
type Controller = ReturnType<typeof useFocusPlan>;

export function FocusHeader({focus, another, visible}:{focus:Controller,another:number[],visible:number}) {
  const {plan}=focus;
  const [now,tick]=useState(()=>Date.now());
  const left=plan ? remaining(plan,Math.max(now,plan.since || 0)) : total;
  const running=!!plan?.since && left>0;
  useEffect(()=>{
    if(!running) return;
    const update=()=>tick(Date.now());
    const interval=window.setInterval(update,500);
    document.addEventListener("visibilitychange",update);
    update();
    return ()=>{
      clearInterval(interval);
      document.removeEventListener("visibilitychange",update);
    };
  },[running,plan?.since]);
  if(!plan) return <p className="muted">{L("暂时没有适合本轮的未读内容。","No eligible unread items for this session.")}</p>;
  const done=plan.done.length;
  const finished=done===plan.ids.length;
  const TimerIcon = !left ? RotateCcw : running ? Pause : Play;
  const clockLabel=!left?L("重置计时","Reset timer"):running?L("暂停","Pause"):
      left===total?L("开始计时","Start timer"):L("继续计时","Resume");
  const t=(v:number)=>String(v).padStart(2,"0");
  const elapsed=total-left;
  const stages=[
    {secs:300,name:L("扫读","Scan")},
    {secs:600,name:L("核对原文","Verify")},
    {secs:300,name:L("记下收获","Reflect")},
  ];
  return <section className="focus-panel" aria-label={L("今日阅读清单","Today's reading list")}>
    <div className="focus-heading">
      <h2>{finished ? L("完成本轮","Session complete"):L("今日阅读清单","Today's reading list")}</h2>
      <span className="focus-progress" role="status">{done} / {plan.ids.length} {L("已完成","done")}</span>
      <button className="focus-next" disabled={!another.length} onClick={()=>focus.begin(another)}>
        <Shuffle/>{L("换一组","New set")}
      </button>
    </div>
    <div className="focus-clock">
      <div className="focus-timing">
        <span role="timer">{t(Math.floor(left/60))}:{t(left%60)}</span>
        <button type="button" className="btn focus-play" onClick={focus.pauseOrStart} disabled={finished && left>0}>
          <TimerIcon/>{clockLabel}
        </button>
      </div>
      <div className="focus-phases">
        {stages.map((stage,i)=>{
          const start=[0,300,900][i];
          const fill=Math.min(100,Math.max(0,(elapsed-start)*100/stage.secs));
          return <div key={i} className={elapsed>=start && elapsed<start+stage.secs ? "current":""}>
            <div className="focus-track"><b style={{width:fill+"%"}}/></div>
            <span>{stage.name} · {stage.secs/60}{L(" 分","m")}</span>
          </div>
        })}
      </div>
    </div>
    <div className="focus-caption">{!focus.retained ? L("本机存储不可用，刷新会丢失本轮进度。","Storage unavailable. This session will reset on reload."):
      finished ? L("今天的进度已保留。可以换一组继续。","Progress retained for today. Choose a new set to keep reading."):
      !left ? L("计时结束，可继续阅读或手动重置计时。","Time is up. Keep reading or reset the timer."):
      visible<plan.ids.length ? L("部分条目未加载、已归档或被过滤，可换一组。","Some items are unavailable, archived or filtered. You can choose a new set."):
      L("清单保留到今天结束。打开文章后，手动勾选完成。","Today's list stays in place. Mark each item done when you're ready.")}</div>
  </section>;
}

export function FocusCheck({focus,r,quiet}:{focus:Controller,r:any,quiet:boolean}) {
  const done=focus.plan?.done.includes(r.id);
  const reason=r.saved ? L("回看收藏","Revisit a save") : quiet ? L("低互动 · 核对步骤","Low engagement · Verify steps") :
    L("规则推荐 · 对照原文","Rule pick · Check source");
  return <div className="focus-check">
    <button type="button" aria-pressed={!!done} onClick={()=>focus.toggle(r.id)}>
      {done?<CheckCircle2/>:<Circle/>}{done?L("已完成","Done"):L("标记完成","Mark done")}
    </button>
    <span>{reason}</span>
  </div>;
}
