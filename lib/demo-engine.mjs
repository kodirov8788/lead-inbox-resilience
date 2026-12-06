/** All payloads are fictional fixtures. This adapter never contacts a live CRM. */
export const SUPPORTED_TEMPLATES = ['booking', 'billing', 'support'];
export const SUPPORTED_MODES = ['normal', 'offline', 'timeout-after-write'];

export class DemoError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const MAX_PER_VISITOR = 25;
const MAX_VOLATILE_VISITORS = 2_500;
const COOKIE_AGE_MS = 86_400_000;
const visitors = new Map();

function getVolatileVisitor(id, create) {
  const now = Date.now();
  const state = visitors.get(id);
  if (state && state.expiresAt > now) return state.items;
  visitors.delete(id);
  if (!create) return null;
  if (visitors.size >= MAX_VOLATILE_VISITORS) {
    for (const [key, item] of visitors) if (item.expiresAt <= now) visitors.delete(key);
    if (visitors.size >= MAX_VOLATILE_VISITORS) {
      throw new DemoError(429, 'Demo capacity reached; try again later.');
    }
  }
  const items = new Map();
  visitors.set(id, {expiresAt: now + COOKIE_AGE_MS, items});
  return items;
}

function attempt(row, mode) {
  row.attempts += 1;
  if (mode === 'offline') {
    row.lastOutcome = 'offline';
    return;
  }
  // Upsert by inquiry ID, not by email (the same person can make two inquiries).
  row.crmWrites = 1;
  if (mode === 'timeout-after-write') {
    row.lastOutcome = 'timeout-after-write';
    return;
  }
  row.status = 'synced';
  row.lastOutcome = 'delivered';
}

export function volatileAction(visitorId, {action, requestId, template, mode='normal'}) {
  const items = getVolatileVisitor(visitorId, action === 'submit');
  return visitorAction(items, {action,requestId,template,mode}, MAX_PER_VISITOR);
}

export function cookieStateAction(previousItems, command) {
  const items = new Map(previousItems.slice().reverse().map(item => [item.id,{...item}]));
  return visitorAction(items, command, 10);
}

function visitorAction(items, {action,requestId,template,mode='normal'}, limit) {
  const row = items?.get(requestId);
  if (action === 'submit' && !row) {
    if (items.size >= limit) throw new DemoError(429, 'This visitor has reached the demo limit.');
    const newRow = {id:requestId, template, status:'pending', attempts:0, crmWrites:0, lastOutcome:'queued', createdAt:new Date().toISOString()};
    items.set(requestId, newRow);
    attempt(newRow, mode);
  } else if (action === 'retry') {
    if (!row) throw new DemoError(404, 'No inquiry found for this visitor.');
    if (row.status === 'pending') attempt(row, mode);
  }
  return Array.from(items?.values() ?? []).reverse().map(item => ({...item}));
}

export function hasDbConfig(env=process.env) {
  return ['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','SUPABASE_PUBLISHABLE_KEY','DEMO_DB_TOKEN'].some(key => Boolean(env[key]?.trim()));
}

function settings(env) {
  const url = env.SUPABASE_URL?.trim();
  const service = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const publishable = env.SUPABASE_PUBLISHABLE_KEY?.trim();
  const token = env.DEMO_DB_TOKEN?.trim();
  if (!hasDbConfig(env)) return null;
  if (!url || (!service && (!publishable || !token || token.length<32 || token.length>256))) throw new DemoError(503, 'Demo storage is not fully configured.');
  try {
    const parsed = new URL(url);
    // Plain HTTP allowed only for local Supabase development.
    if (parsed.username || parsed.password || (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(parsed.hostname)))) throw new Error();
    return {origin:parsed.origin, key:service||publishable, token:service?undefined:token};
  } catch {
    throw new DemoError(503, 'Demo storage is not fully configured.');
  }
}

async function rpc(cfg, fn, args) {
  let response;
  try {
    response = await fetch(new URL('/rest/v1/rpc/' + fn + (cfg.token?'_adapter':''), cfg.origin), {
      method:'POST',
      headers:{
        'Content-Type':'application/json',
        apikey:cfg.key,
        ...(cfg.key.startsWith('eyJ') ? { Authorization: 'Bearer '+cfg.key } : {})
      },
      cache:'no-store',
      redirect:'error',
      body:JSON.stringify(cfg.token?{...args,p_adapter_token:cfg.token}:args),
      signal:AbortSignal.timeout(12_000)
    });
  } catch {
    throw new DemoError(503, 'Demo storage is temporarily unavailable.');
  }
  if (response.status === 404 || !response.ok) {
    let payload;
    try { payload = await response.json(); } catch { /* do not send raw PostgREST details to browser */ }
    if (payload?.code === 'PT404') throw new DemoError(404, 'No inquiry found for this visitor.');
    if (payload?.code === 'PT429') throw new DemoError(429, 'This visitor has reached the demo limit.');
    throw new DemoError(503, 'Demo storage is temporarily unavailable.');
  }
  return response.json();
}

export async function demoAction(visitorId, command, env=process.env) {
  const cfg = settings(env);
  if (!cfg) return {items:volatileAction(visitorId, command),storage:'demo'};
  const items = await rpc(cfg, 'lead_inbox_demo_action', {
    p_visitor:visitorId, p_action:command.action, p_id:command.requestId ?? null,
    p_template:command.template ?? null, p_mode:command.mode ?? 'normal'
  });
  return {items,storage:'supabase'};
}

export async function retryQueued(limit, env=process.env) {
  const cfg = settings(env);
  if (!cfg) throw new DemoError(503, 'Supabase storage is required for workflow retries.');
  return rpc(cfg, 'lead_inbox_demo_worker', {p_limit:limit});
}
