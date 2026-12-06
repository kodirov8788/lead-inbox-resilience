import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import test from 'node:test';
import {POST as demo} from '../app/api/demo/route.js';
import {POST as automation} from '../app/api/automation/retry/route.js';

const url='http://localhost:3000';
async function call(body,cookie='') {
  const response=await demo(new Request(url+'/api/demo',{
    method:'POST',headers:{'content-type':'application/json',...(cookie?{cookie}:{})},
    body:JSON.stringify(body)
  }));
  return {code:response.status,cookie:response.headers.get('set-cookie')?.split(';')[0],headers:response.headers, ...await response.json()};
}

test('HTTP API isolates visitors, accepts only fixtures and never trusts a body session ID',async()=>{
  const first=await call({action:'list'});
  assert.equal(first.code,200);
  assert.match(first.headers.get('set-cookie'),/HttpOnly; SameSite=Lax/);
  assert.equal(first.headers.get('cache-control'),'no-store');
  assert.equal(first.storage,'demo');
  const id=randomUUID();
  const firstSubmission=await call({action:'submit',requestId:id,template:'booking'},first.cookie);
  assert.equal(firstSubmission.items[0].status,'synced');
  const stranger=await call({action:'list',sessionId:first.cookie});
  assert.deepEqual(stranger.items,[]);
  assert.notEqual(stranger.cookie,first.cookie);
  assert.equal((await call({action:'retry',requestId:id},stranger.cookie)).code,404);
  const forged=first.cookie.replace(/=./,match=>'='+ (match[1]==='a'?'b':'a'));
  assert.deepEqual((await call({action:'list'},forged)).items,[]);
  const bad=await call({action:'submit',requestId:randomUUID(),template:'My real name'},first.cookie);
  assert.equal(bad.code,400);
  assert.equal((await call({action:'list',tooLarge:'a'.repeat(2100)},first.cookie)).code,413);
});

test('offline, timeout after committed receipt, and concurrent retry preserve exactly one record',async()=>{
  const {cookie}=await call({action:'list'});
  const id=randomUUID();
  const command={action:'submit',requestId:id,template:'billing',mode:'offline'};
  let result=await call(command,cookie);
  assert.equal(result.items[0].status,'pending');
  assert.equal(result.items[0].crmWrites,0);
  assert.equal(result.items[0].attempts,1);
  result=await call({...command,mode:'normal'},cookie);
  assert.equal(result.items[0].status,'pending');
  assert.equal(result.items[0].attempts,1);
  assert.equal(result.items.length,1);
  result=await call({action:'retry',requestId:id,mode:'timeout-after-write'},cookie);
  assert.equal(result.items[0].status,'pending');
  assert.equal(result.items[0].crmWrites,1);
  assert.equal(result.items[0].attempts,2);
  const retry={action:'retry',requestId:id};
  const pair=await Promise.all([call(retry,cookie),call(retry,cookie)]);
  for(const entry of pair) {
    assert.equal(entry.items[0].status,'synced');
    assert.equal(entry.items[0].crmWrites,1);
    assert.equal(entry.items[0].attempts,3);
  }
  const secondInquiry=await call({...command,requestId:randomUUID(),mode:'normal'},cookie);
  assert.equal(secondInquiry.items.length,2,'Two genuine inquiries may use the same template');
});

test('workflow endpoint rejects unconfigured or unauthenticated callers',async()=>{
  const old=process.env.DEMO_N8N_TOKEN;
  const req=()=>new Request(url+'/api/automation/retry',{method:'POST',headers:{'content-type':'application/json'},body:'{}'});
  delete process.env.DEMO_N8N_TOKEN;
  assert.equal((await automation(req())).status,503);
  process.env.DEMO_N8N_TOKEN='demo-only-unusable-fake-testing-value-42';
  assert.equal((await automation(req())).status,401);
  const authed=new Request(url+'/api/automation/retry',{
    method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+process.env.DEMO_N8N_TOKEN},body:'{"limit":100}'
  });
  assert.equal((await automation(authed)).status,400);
  if(old===undefined) delete process.env.DEMO_N8N_TOKEN; else process.env.DEMO_N8N_TOKEN=old;
});

test('serverless cookie mode restores state, rejects tampering, and keeps cookies small',async()=>{
  const old=process.env.DEMO_SESSION_SECRET;
  process.env.DEMO_SESSION_SECRET='not-a-real-secret-valid-only-for-tests-001';
  try {
    const initial=await call({action:'list'});
    const submit=await call({action:'submit',requestId:randomUUID(),template:'billing',mode:'timeout-after-write'},initial.cookie);
    assert.equal(submit.code,200);
    assert.equal(submit.items[0].crmWrites,1);
    assert.ok(submit.cookie.startsWith('lead_inbox_demo_state='));
    let state=submit.cookie;
    const preserved=await call({action:'list'},initial.cookie+'; '+state);
    assert.deepEqual(preserved.items,submit.items);
    const faked=state.replace(/=./,s=>'='+(s[1]==='a'?'b':'a'));
    assert.deepEqual((await call({action:'list'},initial.cookie+'; '+faked)).items,[]);
    const another=(await call({action:'list'})).cookie;
    assert.deepEqual((await call({action:'list'},another+'; '+state)).items,[]);
    for(let i=0;i<9;i++) {
      const next=await call({action:'submit',requestId:randomUUID(),template:'support',mode:'timeout-after-write'},initial.cookie+'; '+state);
      assert.equal(next.code,200);
      assert.equal(next.items.length,i+2);
      state=next.cookie;
      assert.ok(state.length<3500);
    }
    const full=await call({action:'submit',requestId:randomUUID(),template:'support'},initial.cookie+'; '+state);
    assert.equal(full.code,429);
  } finally {
    if(old===undefined) delete process.env.DEMO_SESSION_SECRET; else process.env.DEMO_SESSION_SECRET=old;
  }
});

test('Supabase adapter uses only narrowed RPCs and surfaces no raw adapter errors',async()=>{
  const {demoAction,retryQueued}=await import('../lib/demo-engine.mjs');
  const original=globalThis.fetch;
  const env={
    SUPABASE_URL:'https://example.invalid/',
    SUPABASE_PUBLISHABLE_KEY:'sb_publishable_fixture',
    DEMO_DB_TOKEN:'a-fake-token-for-testing-not-usable-42',
  };
  const id=randomUUID();
  const seen=[];
  globalThis.fetch=async(url,options)=>{
    seen.push({path:url.pathname,opts:options});
    if(seen.length===1) return Response.json([]);
    if(seen.length===2) return Response.json({processed:1,synced:1});
    return Response.json({code:'PT401',message:'sensitive details from adapter'}, {status:401});
  };
  try {
    assert.deepEqual(await demoAction(id,{action:'list'},env),{items:[],storage:'supabase'});
    assert.deepEqual(await retryQueued(2,env),{processed:1,synced:1});
    assert.deepEqual(seen.map(r=>r.path),['/rest/v1/rpc/lead_inbox_demo_action_adapter','/rest/v1/rpc/lead_inbox_demo_worker_adapter']);
    assert.equal(JSON.parse(seen[0].opts.body).p_adapter_token,env.DEMO_DB_TOKEN);
    assert.equal(seen[0].opts.headers.apikey,env.SUPABASE_PUBLISHABLE_KEY);
    assert.equal(seen[0].opts.redirect,'error');
    await assert.rejects(()=>retryQueued(2,env),e=>e.status===503 && !e.message.includes('sensitive'));
  } finally { globalThis.fetch=original; }
});
