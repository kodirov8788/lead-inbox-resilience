'use client';
import {useEffect,useRef,useState} from 'react';

const presets = [
  {id:'booking', name:'Booking inquiry', company:'Northstar Studio', text:'Could we reserve your studio for a Thursday recording session?'},
  {id:'billing', name:'Billing inquiry', company:'Harbor Fitness', text:'Could you send a copy of our last invoice?'},
  {id:'support', name:'Support inquiry', company:'Juniper Workshop', text:'Can a second team member access our account?'},
];
const scenarios = [
  {id:'normal', name:'Healthy', hint:'CRM responds normally.'},
  {id:'offline', name:'CRM offline', hint:'Fails before writing.'},
  {id:'timeout-after-write', name:'Timeout after write', hint:'CRM writes, but never confirms.'},
];
const outcome = {'queued':'Saved for delivery','delivered':'CRM confirmed delivery','offline':'CRM offline; safely queued','timeout-after-write':'CRM did not confirm; safely queued'};
export default function Home(){
  const [template,setTemplate]=useState('booking');
  const [mode,setMode]=useState('normal');
  const [items,setItems]=useState([]);
  const [storage,setStorage]=useState(null);
  const [busy,setBusy]=useState(true);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const sessionId=useRef('');
  const last=useRef(null);
  const pending=useRef(false);
  const selected=presets.find(p=>p.id===template);
  async function run(action,extras={},success='') {
    if(pending.current)return;
    pending.current=true;
    setBusy(true); setError(''); setNotice('');
    try {
      const res=await fetch('/api/demo',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,sessionId:sessionId.current,...extras})});
      const data=await res.json();
      if(!res.ok) throw Error(data.error || 'The demo could not complete this step.');
      setItems(data.items);setStorage(data.storage);setNotice(success);
    } catch(e) { setError(e.message || 'Could not reach the demo. Please try again.'); }
    finally {pending.current=false;setBusy(false);}
  }
  useEffect(()=>{
    try { sessionId.current=sessionStorage.getItem('lead-inbox-demo') || crypto.randomUUID();sessionStorage.setItem('lead-inbox-demo',sessionId.current); }catch{}
    void run('list');
  },[]);
  function submit(repeat=false){
    if(!repeat)last.current={requestId:crypto.randomUUID(),template,mode};
    if(last.current)void run('submit',last.current,repeat?'Repeated with the same inquiry ID. No new record was created.':'Sample inquiry processed.');
  }
  function exportCsv(){
    const cells=items.map(x=>[x.id,presets.find(p=>p.id===x.template)?.name,x.status,x.attempts,x.crmWrites,x.createdAt]);
    const csv=[['Inquiry ID','Template','Status','Attempts','CRM records','Created at'],...cells].map(row=>row.map(v=>'"'+String(v??'').replaceAll('"','""')+'"').join(',')).join('\n');
    const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));a.download='lead-inbox-demo.csv'; a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  }
  const queued=items.filter(x=>x.status==='pending').length;
  return <main className="shell">
    <header><div className="logo"><span aria-hidden="true">◈</span> Lead Inbox</div><span className="badge"><i/> Portfolio sandbox · synthetic data only</span></header>
    <section className="hero">
      <p className="eyebrow">INTEGRATION RELIABILITY / INTERACTIVE DEMO</p>
      <h1>Never lose a lead<br/>when the CRM goes down.</h1>
      <p className="intro">Save the inquiry first. Recover from outages and ambiguous timeouts without creating duplicate CRM records.</p>
      <ol className="diagram" aria-label="Workflow"><li><b>01</b> Capture inquiry</li><li><b>02</b> Save it first</li><li><b>03</b> Sync to CRM</li></ol>
    </section>
    <div className="columns">
      <section className="card" aria-labelledby="sim-title">
        <div className="section-key">01 / SIMULATOR</div><h2 id="sim-title">Send a sample inquiry</h2>
        <label htmlFor="template">Sample scenario</label>
        <select id="template" value={template} onChange={e=>setTemplate(e.target.value)}>{presets.map(p=><option value={p.id} key={p.id}>{p.name}</option>)}</select>
        <blockquote><strong>{selected.company}</strong><br/>{selected.text}</blockquote>
        <fieldset><legend>Simulated CRM behavior</legend>{scenarios.map(s=><label className={'scenario '+(mode===s.id?'selected':'')} key={s.id}><input type="radio" name="crm" checked={mode===s.id} value={s.id} onChange={()=>setMode(s.id)}/><span><strong>{s.name}</strong><small>{s.hint}</small></span></label>)}</fieldset>
        <div className="buttons"><button className="primary" disabled={busy} onClick={()=>submit()}>Send sample</button><button className="secondary" disabled={busy||!last.current} onClick={()=>submit(true)}>Repeat last</button></div>
        <p className="help">Try <strong>Timeout after write</strong>, then <strong>Retry delivery</strong>. The CRM count should stay at one.</p>
      </section>
      <section className="card inbox" aria-labelledby="inbox-title">
        <div className="section-key">02 / OPERATIONS</div><div className="heading-row"><h2 id="inbox-title">Your demo inbox</h2><button className="secondary small" disabled={!items.length} onClick={exportCsv}>Export CSV</button></div>
        <div className="stats"><div><strong>{items.length}</strong><span>Saved</span></div><div><strong>{queued}</strong><span>Queued</span></div><div><strong>{items.length-queued}</strong><span>Synced</span></div></div>
        <p className="help storage">{storage==='supabase'?'Storage: Supabase · CRM: simulated':storage==='demo'?'Storage: simulated demo · CRM: simulated':'Connecting to demo…'}</p>
        <div aria-live="polite" role="status">{error?<p className="error">{error}</p>:notice?<p className="notice">{notice}</p>:null}</div>
        {!items.length&&<div className="empty"><span aria-hidden="true">◎</span><strong>{busy?'Loading inbox…':'No inquiries yet'}</strong><p>Send a sample to see its delivery status here.</p></div>}
        <ul className="records">{items.map(x=><li key={x.id}>
          <div className="heading-row"><strong>{presets.find(p=>p.id===x.template)?.name||x.template}</strong><span className={'tag '+x.status}>{x.status==='synced'?'Synced':'Queued'}</span></div>
          <p>{outcome[x.lastOutcome]||x.lastOutcome} · {x.attempts} {x.attempts===1?'attempt':'attempts'} · {x.crmWrites} CRM {x.crmWrites===1?'record':'records'}</p>
          {x.status==='pending'&&<button className="secondary small" disabled={busy} onClick={()=>run('retry',{requestId:x.id,mode:'normal'},'Delivery retried with the original inquiry ID.')}>Retry delivery</button>}
        </li>)}</ul>
      </section>
    </div>
    <footer>Next.js · Supabase-ready · n8n workflow included <span>Demo by Mukhammadali Kodirov</span></footer>
  </main>;
}
