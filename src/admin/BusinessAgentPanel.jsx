import { useEffect, useState } from "react";

const fields=[["goods","Goods / COGS"],["courier","Actual courier"],["paymentFees","Payment fees"],["otherCosts","Packaging, taxes & other order costs"]];
const money=n=>new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR"}).format(n);
function OrderCost({row,save,busy}) {
  const [values,setValues]=useState(()=>Object.fromEntries(fields.map(([key])=>[key,row.cost?.[key]??""])));
  return <article>
    <h4>{row.orderNumber}</h4><p>Recorded order value: {money(row.orderValue)} · Wallet used: {money(row.walletUsed)}</p>
    <p>Recorded contribution: {row.contribution===null?"Costs incomplete":money(row.contribution)}</p>
    <form className="bc-cost-form" onSubmit={e=>{e.preventDefault();if(fields.some(([key])=>values[key]===""))return;save(row.id,Object.fromEntries(fields.map(([key])=>[key,Number(values[key])])));}}>
      {fields.map(([key,label])=><label key={key}>{label}<input type="number" required min="0" max="10000000" step="0.01" value={values[key]} onChange={e=>setValues(v=>({...v,[key]:e.target.value}))}/></label>)}
      <button disabled={busy} type="submit">Save actual costs</button>
    </form>
  </article>;
}
export default function BusinessAgentPanel({apiUrl,token}){
  const [data,setData]=useState(null),[error,setError]=useState(""),[busy,setBusy]=useState(false),[notice,setNotice]=useState(""),[version,setVersion]=useState(0);
  const base=apiUrl+"/api/admin/business-agent";
  useEffect(()=>{
    const ctl=new AbortController();
    setData(null);setError("");
    if(!token){setError("Admin sign-in required");return ()=>ctl.abort();}
    (async()=>{try{const r=await fetch(base,{headers:{Authorization:"Bearer "+token},cache:"no-store",signal:ctl.signal});const j=await r.json();if(!r.ok||!j.success||!j.profit||!Array.isArray(j.runs))throw Error(j.message||"Agent data unavailable");if(!ctl.signal.aborted)setData(j);}catch(e){if(!ctl.signal.aborted)setError(e.message);}})();
    return ()=>ctl.abort();
  },[base,token,version]);
  async function action(path,method,body){
    if(busy||!token)return;
    setBusy(true);setError("");setNotice("");
    try{const r=await fetch(base+path,{method,headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},...(body?{body:JSON.stringify(body)}:{})});const j=await r.json();if(!r.ok||!j.success)throw Error(j.message||"Action failed");setNotice(j.skipped==="already_run"?"Today's review already exists.":j.skipped==="paused"?"Scanner is paused.":"Saved successfully.");setVersion(v=>v+1);}catch(e){setError(e.message);}finally{setBusy(false);}
  }
  return <section className="bc-root">
    <h3>Agent task manager</h3>
    <p className="bc-note">One internal review per India calendar day when the backend is awake. No ads, offers, orders or messages are executed. Pause stops future scans, not other store systems.</p>
    {error&&<p role="alert" className="bc-error">{error}</p>}{notice&&<p role="status">{notice}</p>}
    {!data&&!error&&<p role="status">Loading agent data…</p>}
    {!data&&error&&<button type="button" onClick={()=>setVersion(v=>v+1)}>Retry</button>}
    {data&&<>
      <div className="bc-agent-buttons">
        <strong>Scanner: {data.paused?"Paused":"Enabled"}</strong>
        <button type="button" disabled={busy||data.paused} onClick={()=>action("/scan","POST")}>Run today's review</button>
        <button type="button" disabled={busy} onClick={()=>action("/control","PUT",{paused:!data.paused})}>{data.paused?"Resume scanner":"Pause scanner"}</button>
      </div>
      {data.runs.length===0?<p>No recorded review yet.</p>:data.runs.map(run=><details key={run._id} open={run===data.runs[0]}><summary>{run._id} · {run.source} · {run.tasks.filter(t=>t.status==="open").length} open tasks</summary>
      <div className="bc-actions">{run.tasks.length===0?<p>No matching action conditions.</p>:run.tasks.map(t=><article key={t.id}><small>{t.agent} · {t.status}</small><h4>{t.title}</h4><p>{t.detail}</p>{t.status==="open"&&<div className="bc-agent-buttons"><button type="button" disabled={busy} onClick={()=>action("/tasks/"+run._id+"/"+t.id,"PUT",{status:"done"})}>Mark done</button><button type="button" disabled={busy} onClick={()=>action("/tasks/"+run._id+"/"+t.id,"PUT",{status:"dismissed"})}>Dismiss</button></div>}</article>)}</div></details>)}
      <h3>Order contribution — recorded costs</h3>
      <p className="bc-note">Latest 25 paid, delivered orders created within the last 7 days. Excludes advertising, overhead, subsequent returns and unrecorded expenses. Not net profit or verified settlement.</p>
      <div className="bc-grid"><article><small>Orders with complete usable costs (shown)</small><strong>{data.profit.covered} / {data.profit.rows.length}</strong></article><article><small>Eligible orders (7 days)</small><strong>{data.profit.totalEligible}</strong></article><article><small>Contribution for covered orders only</small><strong>{data.profit.covered?money(data.profit.knownContribution):"Unavailable"}</strong></article></div>
      <div className="bc-actions">{data.profit.rows.map(row=><OrderCost key={row.id+":"+version} row={row} busy={busy} save={(id,cost)=>action("/costs/"+id,"PUT",cost)}/>)}</div>
    </>}
  </section>;
}
