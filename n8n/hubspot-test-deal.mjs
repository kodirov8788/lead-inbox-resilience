/**
 * Optional HubSpot developer-test smoke test, separate from the mock n8n worker.
 * No browser form, email, contact records, custom destinations, or automatic runs.
 */
import { pathToFileURL } from 'node:url';

const ACCOUNT_URL = 'https://api.hubapi.com/account-info/2026-09/details';
const UPSERT_URL = 'https://api.hubapi.com/crm/v3/objects/deals/batch/upsert';
const ID_PROPERTY = 'lead_inbox_demo_inquiry_id';
const validSettingId = /^[-a-zA-Z0-9_]{1,80}$/;

export async function upsertSyntheticDeal({
  token, portalId, pipeline, stage, scenario = '001', fetcher = globalThis.fetch,
}) {
  if (typeof token !== 'string' || !/^[a-zA-Z0-9_.-]{16,1024}$/.test(token)) {
    throw Error('Set a usable HUBSPOT_TEST_ACCESS_TOKEN.');
  }
  if (!/^[1-9]\d{0,19}$/.test(portalId ?? '')) throw Error('Set the developer test portal ID.');
  if (!validSettingId.test(pipeline ?? '') || !validSettingId.test(stage ?? '')) {
    throw Error('Set the test pipeline and stage internal IDs.');
  }
  if (!/^\d{3}$/.test(scenario)) throw Error('Use a three-digit fictional fixture ID.');

  async function request(url, method, operation, body) {
    const response = await fetcher(url, {
      method, redirect: 'error', signal: AbortSignal.timeout(12000),
      headers: {
        authorization: 'Bearer ' + token, accept: 'application/json',
        ...(body ? {'content-type':'application/json'} : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if ((method === 'GET' && response.status !== 200) || (method === 'POST' && ![200, 201].includes(response.status))) {
      throw Error(`${operation} failed (HTTP ${response.status}).`);
    }
    try {
      return await response.json();
    } catch {
      throw Error(`${operation} returned an invalid response.`);
    }
  }

  const account = await request(ACCOUNT_URL, 'GET', 'Account verification');
  if (account?.accountType !== 'DEVELOPER_TEST' || String(account.portalId) !== portalId) {
    throw Error('Blocked: credential must belong to the configured HubSpot developer test account.');
  }

  const inquiryId = `lead-inbox-demo-${scenario}`;
  const batch = await request(UPSERT_URL, 'POST', 'Test deal upsert', {
    inputs: [{
      id: inquiryId,
      idProperty: ID_PROPERTY,
      properties: {
        [ID_PROPERTY]: inquiryId,
        dealname: `[Synthetic test] Lead Inbox inquiry ${scenario}`,
        pipeline, dealstage: stage,
      },
    }],
  });
  if (batch?.status !== 'COMPLETE' || Number(batch.numErrors || 0) !== 0 || batch.results?.length !== 1) {
    throw Error('HubSpot did not confirm exactly one test deal result.');
  }
  const dealId = String(batch.results[0]?.id ?? '');
  if (!/^\d+$/.test(dealId)) throw Error('HubSpot did not return a valid deal ID.');
  return { inquiryId, dealId };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { HUBSPOT_TEST_ACCESS_TOKEN: token, HUBSPOT_TEST_PORTAL_ID: portalId,
    HUBSPOT_TEST_PIPELINE_ID: pipeline, HUBSPOT_TEST_STAGE_ID: stage } = process.env;
  try {
    console.log(JSON.stringify(await upsertSyntheticDeal({
      token, portalId, pipeline, stage, scenario: process.argv[2] ?? '001',
    })));
  } catch (error) {
    console.error(error instanceof Error && !('cause' in error)
      ? error.message : 'HubSpot connection failed. Verify the developer test configuration.');
    process.exitCode = 1;
  }
}
