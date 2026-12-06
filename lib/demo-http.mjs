import {createHmac, randomBytes, randomUUID, timingSafeEqual} from 'node:crypto';
import {DemoError, hasDbConfig, SUPPORTED_MODES, SUPPORTED_TEMPLATES} from './demo-engine.mjs';

const COOKIE = 'lead_inbox_demo_visitor';
const STATE_COOKIE = 'lead_inbox_demo_state';
const COOKIE_AGE = 86_400;
const MAX_BODY_BYTES = 2048;
const UUID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const LOCAL_SECRET = randomBytes(48).toString('base64url');

export function reply(body, status=200, headers={}) {
  const outgoing = new Headers(headers);
  outgoing.set('Cache-Control','no-store');
  return Response.json(body, {status, headers:outgoing});
}

export function reportError(error) {
  if (error instanceof DemoError) return reply({error:error.message}, error.status);
  return reply({error:'Unexpected demo error.'},500);
}

export function compareSecret(a,b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x,y);
}

export function visitorCookie(request, env=process.env, now=Date.now()) {
  const secret = env.DEMO_SESSION_SECRET;
  if ((hasDbConfig(env) || env.VERCEL || secret) && (!secret || secret.length < 32)) {
    throw new DemoError(503, 'Demo sessions are not configured.');
  }
  const sign = text => createHmac('sha256', secret || LOCAL_SECRET).update(text).digest('base64url');
  const secure = new URL(request.url).protocol === 'https:' || Boolean(env.VERCEL);
  const cookieOptions = '; Path=/api; Max-Age='+COOKIE_AGE+'; HttpOnly; SameSite=Lax'+(secure?'; Secure':'');
  const readCookie = name => request.headers.get('cookie')?.split(';').map(s => s.trim())
    .find(part => part.startsWith(name+'='))?.slice(name.length+1) ?? '';
  const raw = readCookie(COOKIE);
  const [id, until, sig, ...extra] = raw.split('.');
  const timestamp = Number(until);
  const stateHelpers = visitorId => ({
    readState() {
      const [blob, hash, ...remainder] = readCookie(STATE_COOKIE).split('.');
      if (!blob || blob.length > 3500 || remainder.length || !compareSecret(hash,sign('state/'+visitorId+'/'+blob))) return [];
      try {
        const packed = JSON.parse(Buffer.from(blob, 'base64url').toString('utf8'));
        if (!Array.isArray(packed) || packed.length > 10) return [];
        return packed.map(([id,template,status,attempts,crmWrites,lastOutcome,createdAt])=>({id,template,status,attempts,crmWrites,lastOutcome,createdAt}));
      } catch { return []; }
    },
    writeState(items) {
      const blob = Buffer.from(JSON.stringify(items.map(i=>[i.id,i.template,i.status,i.attempts,i.crmWrites,i.lastOutcome,i.createdAt]))).toString('base64url');
      return STATE_COOKIE+'='+blob+'.'+sign('state/'+visitorId+'/'+blob)+cookieOptions;
    }
  });
  if (extra.length===0 && UUID.test(id) && Number.isSafeInteger(timestamp) && timestamp > now &&
      timestamp <= now + COOKIE_AGE*1000 && compareSecret(sig, sign(id+'.'+until))) return {id,...stateHelpers(id)};
  const newId = randomUUID();
  const token = newId + '.' + (now+COOKIE_AGE*1000);
  return {id:newId, cookie:COOKIE+'='+token+'.'+sign(token)+cookieOptions,...stateHelpers(newId)};
}

export async function readSmallJson(request) {
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')??'')) {
    throw new DemoError(415,'Use application/json.');
  }
  const declared = Number(request.headers.get('content-length')??'0');
  if (declared > MAX_BODY_BYTES) throw new DemoError(413,'Request body is too large.');
  const reader = request.body?.getReader();
  if (!reader) throw new DemoError(400,'Expected a JSON request body.');
  let total=0;
  const chunks=[];
  while (true) {
    const {done,value} = await reader.read();
    if (done) break;
    total+=value.length;
    if (total>MAX_BODY_BYTES) {
      await reader.cancel();
      throw new DemoError(413,'Request body is too large.');
    }
    chunks.push(value);
  }
  let body;
  try { body=JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new DemoError(400,'Expected a valid JSON request body.'); }
  if (!body || typeof body!=='object' || Array.isArray(body)) throw new DemoError(400,'Expected a JSON object.');
  return body;
}

export function parseDemoCommand(body) {
  const {action,requestId,template,mode='normal'}=body;
  if (action==='list') return {action};
  if (!['submit','retry'].includes(action)) throw new DemoError(400,'Unknown demo action.');
  if (typeof requestId!=='string' || !UUID.test(requestId)) throw new DemoError(400,'A UUID requestId is required.');
  if (action==='submit' && !SUPPORTED_TEMPLATES.includes(template)) throw new DemoError(400,'Choose one of the example inquiries.');
  if (!SUPPORTED_MODES.includes(mode)) throw new DemoError(400,'Unknown test condition.');
  return {action,requestId:requestId.toLowerCase(),mode,...(action==='submit'?{template}:{})};
}
