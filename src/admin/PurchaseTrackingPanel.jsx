import { useEffect, useState } from "react";
export default function PurchaseTrackingPanel({apiUrl,token,revision}) {
 const [data,setData]=useState(null),[error,setError]=useState("");
 useEffect(()=>{
  const ctl=new AbortController();setData(null);setError("");
  if(!token){setError("Admin sign-in required");return ()=>ctl.abort();}
  (async()=>{try{const r=await fetch(apiUrl+"/api/admin/purchase-tracking",{headers:{Authorization:"Bearer "+token},cache:"no-store",signal:ctl.signal});const j=await r.json();if(!r.ok||!j.success)throw Error(j.message||"Tracking diagnostics unavailable");if(!ctl.signal.aborted)setData(j);}catch(e){if(!ctl.signal.aborted)setError(e.message);}})();
  return ()=>ctl.abort();
 },[apiUrl,token,revision]);
 return <section className="bc-root"><h3>Purchase tracking health</h3><p className="bc-note">Server-side Meta CAPI acknowledgements for newly eligible storefront orders, last 7 days. Not Meta Ads attributed purchases or browser Pixel verification.</p>
 {error?<p role="alert" className="bc-error">{error}</p>:!data?<p role="status">Loading tracking diagnostics…</p>:<>
 <p>CAPI: {data.configured?"Configured":"Not configured"} · Test event mode: {data.testMode?"Enabled":"Off"}</p>
 <div className="bc-grid">{[["Eligible orders",data.queued],["Acknowledged by Meta",data.acknowledged],["Attempted, not acknowledged",data.attemptedNotAcknowledged],["Awaiting first attempt",data.awaitingAttempt]].map(([label,value])=><article key={label}><small>{label}</small><strong>{value}</strong></article>)}</div>
 </>}</section>;
}
