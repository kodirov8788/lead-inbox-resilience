import { test } from 'node:test';
import assert from 'node:assert/strict';
import { upsertSyntheticDeal } from './hubspot-test-deal.mjs';

const config = { token: 'synthetic-test-bearer-000000', portalId: '100001', pipeline: 'default', stage: 'appointmentscheduled' };

test('Blocks a standard portal and another developer test portal before any write', async () => {
  for (const account of [
    {accountType:'STANDARD',portalId:100001},
    {accountType:'DEVELOPER_TEST',portalId:100002},
    {portalId:100001},
  ]) {
    const methods = [];
    await assert.rejects(upsertSyntheticDeal({...config,fetcher:async (url, options) => {
      methods.push(options.method);
      return Response.json(account);
    }}), /blocked/i);
    assert.deepEqual(methods, ['GET']);
  }
});

test('On retry, sends the identical unique inquiry key and returns the same deal ID', async () => {
  const writes = new Map();
  const fetcher = async (url, options) => {
    assert.equal(new URL(url).hostname, 'api.hubapi.com');
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers.authorization, 'Bearer ' + config.token);
    if (options.method === 'GET') {
      assert.match(url, /account-info\/2026-09\/details$/);
      return Response.json({accountType:'DEVELOPER_TEST',portalId:100001});
    }
    assert.match(url, /crm\/v3\/objects\/deals\/batch\/upsert$/);
    const [input] = JSON.parse(options.body).inputs;
    assert.equal(input.idProperty, 'lead_inbox_demo_inquiry_id');
    assert.equal(input.id, input.properties[input.idProperty]);
    assert.equal('email' in input.properties, false);
    if (!writes.has(input.id)) writes.set(input.id, String(writes.size + 1));
    return Response.json({status:'COMPLETE',numErrors:0,results:[{id:writes.get(input.id)}]});
  };
  const one = await upsertSyntheticDeal({...config,fetcher});
  const two = await upsertSyntheticDeal({...config,fetcher});
  const other = await upsertSyntheticDeal({...config,scenario:'002',fetcher});
  assert.deepEqual(one,two);
  assert.notEqual(one.dealId,other.dealId);
  assert.equal(writes.size,2);
});

test('Never writes when account verification fails; surfaces a failed batch', async () => {
  let calls = 0;
  await assert.rejects(upsertSyntheticDeal({...config,fetcher:async () => {
    calls++;
    return Response.json({}, {status: 403});
  }}), /verification failed \(HTTP 403\)/i);
  assert.equal(calls,1);
  await assert.rejects(upsertSyntheticDeal({...config,fetcher:async (_url, options) =>
    options.method === 'GET'
      ? Response.json({accountType:'DEVELOPER_TEST',portalId:100001})
      : Response.json({numErrors:1}, {status:207})
  }), /upsert failed \(HTTP 207\)/i);
});
