import React, { useEffect, useState } from "react";
import { Check, Copy, ArrowUpRight } from "lucide-react";
import { L } from "./i18n";

type Reference = {
  url:string;
  original_url?:string;
  title:string;
  source:string;
  discovered:string;
};

function publicLink(value?:string) {
  if(!value) return null;
  try {
    const url=new URL(value);
    if(!["https:","http:"].includes(url.protocol) || url.username || url.password) return null;
    return url;
  } catch {
    return null;
  }
}

// Only bibliographic fields go into the preview and the user-initiated copy.
// Use the canonical URL to keep tracking arguments out of the citation.
function citation(row:any) {
  const url=publicLink(row.url);
  const date=row.published?.slice(0,10);
  return [row.author,row.title,row.source,date,url ? row.url : ""]
    .filter(Boolean)
    .map((text:string)=>text.replace(/[\r\n\t]+/g," ").trim()).join(" · ");
}

export function References({row, refs}:{row:any,refs:Reference[]}) {
  const [status, setStatus]=useState<"idle"|"copied"|"manual">("idle");
  const preview=citation(row);
  const hosts=new Set(refs.map(x=>publicLink(x.url)?.hostname).filter(Boolean));
  const captured=refs.filter(x=>publicLink(x.original_url)).length;
  useEffect(()=>{
    if(status!=="copied") return;
    const timer=setTimeout(()=>setStatus("idle"),2500);
    return ()=>clearTimeout(timer);
  },[status]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(preview);
      setStatus("copied");
    } catch {
      setStatus("manual");
    }
  }
  return <details className="ref-trail">
    <summary>{L("核对来源","Check sources")}
      <span>{refs.length}{L(" 条记录",refs.length===1?" record":" records")} · {hosts.size}{L(" 个域名",hosts.size===1?" host":" hosts")}</span>
    </summary>
    <div className="ref-help">
      {L("已保留采集时地址","As-collected links")} {captured}/{refs.length}{L("。",". ")}
      {L("域名数量不代表独立证据数量。","Different sites can repeat the same report.")}
    </div>
    {refs.length===0 && <p className="amber">{L("缺失来源记录，请核对文章链接。","Missing source records. Check the article link.")}</p>}
    <ol>
      {refs.map(ref=>{
        const clean=publicLink(ref.url);
        const original=publicLink(ref.original_url);
        return <li key={JSON.stringify([ref.source,ref.url])}>
          <div className="ref-label">
            <strong>{ref.source}</strong>
            {ref.discovered && <span>{L("首次收录","First seen")} {ref.discovered.slice(0,16).replace("T"," ")}</span>}
          </div>
          {ref.title!==row.title && <div>{ref.title}</div>}
          {clean && <a className="ref-url" href={ref.url} target="_blank" rel="noreferrer">{ref.url} <ArrowUpRight/></a>}
          {original ? ref.original_url===ref.url ?
            <small>{L("采集时地址与规范链接一致","As-collected and canonical links match")}</small>:
            <a className="ref-original" href={ref.original_url} target="_blank" rel="noreferrer">
              {L("采集时地址","As collected")} · {original.hostname} ↗
            </a> :
            <small className="amber">{L("采集时地址缺失，仅有规范链接","As-collected URL missing. Canonical link only.")}</small>}
        </li>
      })}
    </ol>
    <div className="ref-actions">
      <strong>{L("引用草稿","Citation draft")}</strong>
      <button type="button" className="btn" onClick={copy}>
        {status==="copied"? <Check/>:<Copy/>}
        {status==="copied"? L("已复制","Copied"):L("复制引用","Copy citation")}
      </button>
    </div>
    <p className="ref-preview">{preview}</p>
    {status==="manual" && <p className="amber" role="status">{L("无法访问剪贴板。请选中上方草稿，手动复制。","Clipboard unavailable. Select the citation above to copy it manually.")}</p>}
    {(!row.published || !row.author) && <small>{L("缺失字段已省略","Missing fields omitted")} · {[!row.published && L("发布日期","Publication date"),!row.author && L("作者","Author")].filter(Boolean).join(" / ")}</small>}
  </details>;
}
