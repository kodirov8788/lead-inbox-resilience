import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';

const base = new URL(process.argv[2] ?? 'http://127.0.0.1:4391');
let cookie = '';
async function post(command) {
  const res = await fetch(new URL('/api/demo', base), {
    method:'POST', headers:{'content-type':'application/json',cookie},
    body:JSON.stringify(command), signal:AbortSignal.timeout(16000)
  });
  const json=await res.json();
  assert.equal(res.status,200,JSON.stringify(json));
  const jar=new Map(cookie.split('; ').filter(Boolean).map(pair=>[pair.split('=')[0],pair]));
  for (const entry of res.headers.getSetCookie()) {
    const pair=entry.split(';')[0];
    jar.set(pair.split('=')[0],pair);
  }
  cookie=[...jar.values()].join('; ');
  return json;
}
const index=await fetch(base,{signal:AbortSignal.timeout(16000)});
assert.ok(index.ok && (await index.text()).includes('Never lose a lead'));
const first=await post({action:'list'});
assert.equal(first.items.length,0);
if(process.env.EXPECT_STORAGE)assert.equal(first.storage,process.env.EXPECT_STORAGE);
const a=randomUUID(), b=randomUUID();
const fixture={action:'submit',requestId:a,template:'booking',mode:'timeout-after-write'};
let items=(await post(fixture)).items;
assert.deepEqual([items.length,items[0].status,items[0].crmWrites],[1,'pending',1]);
items=(await post(fixture)).items;
assert.deepEqual([items.length,items[0].attempts],[1,1]);
items=(await post({action:'retry',requestId:a,mode:'normal'})).items;
assert.deepEqual([items[0].status,items[0].crmWrites,items[0].attempts],['synced',1,2]);
items=(await post({action:'submit',requestId:b,template:'booking',mode:'offline'})).items;
const offline=items.find(x=>x.id===b);
assert.deepEqual([items.length,offline.status,offline.crmWrites],[2,'pending',0]);
const saved=cookie;cookie='';
assert.deepEqual((await post({action:'list'})).items,[]);
cookie=saved;
assert.equal((await post({action:'list'})).items.length,2);
await post({action:'retry',requestId:b,mode:'normal'});
console.log('OK: '+first.storage+' storage, app page, repeated submit, timeout after write, retry, offline queue, distinct inquiries, visitor isolation.');
