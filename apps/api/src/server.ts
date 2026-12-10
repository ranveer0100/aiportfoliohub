import http from 'node:http';
import { clientIp } from './net.ts';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Engine } from './engine.ts';
import { similar } from './similar.ts';
import { searchAll, describeInitiative } from './search.ts';
import { cleanDecision, decisionText, submittedText, createJiraIssue, record as recordOutbox, integrationStatus, teamsConnected, jiraConnected } from './integrations.ts';
import * as sso from './sso.ts';
import { unsafe } from './sanitize.ts';
import { roleFromGroups, permsFor, denied, stampOwner, ROLE_LABEL, tracksOwned, needsBoard, owns, cleanTrackOwners } from './roles.ts';
import { cleanRequest, makeLimiter, pending, permList, webhookBody, MAX_PENDING } from './requests.ts';
import { applyPatch, stampDiff, validatePatch, patchNeeds, resolvePatch } from './core.ts';
import { appendAudit, auditCsv, verifyAudit } from './audit.ts';
import { keyStatus, reviewStatus } from './access.ts';
import { healthOf } from './health.ts';
import { openStorage } from './storage/index.ts';
import * as agent from './agent.ts';
import * as llm from './llm.ts';
import { cfg, ROOT } from './config.ts';
process.umask(0o077);   // data files and backups readable by the service user only

const log = (o) => console.log(JSON.stringify(Object.assign({ t: new Date().toISOString() }, o)));
const today = () => new Date().toISOString().slice(0, 10);

const LEGACY = path.join(ROOT, 'legacy', 'index.html');
const REQUEST_ACCESS = path.join(ROOT, 'leadership', 'request-access.html');
const WEB_DIST = path.resolve(cfg.WEB_DIST);
const engine = new Engine(LEGACY);
let store;
try { store = await openStorage(cfg); } catch (e: any) { console.error(String(e.message || e)); process.exit(1); }
let data: any = await store.load();
if (!data) {
  const seed = engine.seed();
  if (cfg.SEED !== 'sample') { seed.P = []; seed.CAPS = []; seed.TAX = []; seed.REG.tools = []; seed.EVENTS = []; }
  if (cfg.SEED === 'conduct' || cfg.SEED === 'mcp') { engine.load(seed, new Date().toISOString().slice(0, 10)); engine.hub.addConductExample(); if (cfg.SEED === 'mcp') engine.hub.addMcpReuseExample(); Object.assign(seed, engine.dump()); }
  data = { rev: 1, createdAt: new Date().toISOString(), state: seed, agent: { findings: [], nextId: 1, runs: 0, lastRun: '' } };
  stampDiff({ P: [], CAPS: [], TAX: [], REG: { tools: [], servers: [] }, TYPE_INFO: {}, EVENTS: [] }, data.state, 1);
  await store.save(data);
  log({ msg: 'initialised', seed: cfg.SEED });
}
data.agent = data.agent || { findings: [], nextId: 1, runs: 0, lastRun: '' };
data.users = data.users || [];
data.audit = data.audit || [];
data.accessRequests = data.accessRequests || [];
data.sessionEpoch = data.sessionEpoch || 0;
data.revokedUsers = data.revokedUsers || {};
data.ssoPeople = data.ssoPeople || {};
const startedAt = Date.now();
let agentRunAt = 0, lastSaveOk = true, saveFailures = 0, lastSaveError = '';

/* ---------- access: anyone can view; adding, editing and deleting need a key the admin issued ---------- */
/* The admin is whoever holds API_TOKEN. The admin creates a personal key per person and sets Add / Edit / Delete for them. */
const sessionValue = () => crypto.createHmac('sha256', cfg.API_TOKEN).update('hub-session|' + (data.sessionEpoch || 0)).digest('hex');
const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const hashKey = (k) => crypto.createHash('sha256').update(String(k)).digest('hex');
const SSO_SECRET = cfg.SESSION_SECRET;
const ssoOn = sso.enabled(cfg) && !!SSO_SECRET;
if (sso.enabled(cfg) && cfg.SESSION_SECRET.length < 32) { console.error('Okta sign-in needs SESSION_SECRET: a random value of at least 32 characters, different from API_TOKEN. Generate one with: openssl rand -hex 32'); process.exit(1); }
if (sso.enabled(cfg) && !cfg.API_TOKEN) { console.error('Okta sign-in needs API_TOKEN (the break-glass admin key and the cookie signing secret). Set it and start again.'); process.exit(1); }
const ALL = { add: true, edit: true, delete: true }, NONE = { add: false, edit: false, delete: false };
function whoIs(req) {
  if (!cfg.API_TOKEN) return { role: 'admin', name: 'Open mode', perms: ALL };
  const h = req.headers.authorization || '', ck = req.headers.cookie || '';
  let key = h.startsWith('Bearer ') ? h.slice(7) : '';
  if (!key) { const m = /(?:^|;\s*)hub_key=([A-Za-z0-9_-]+)/.exec(ck); if (m) key = m[1]; }
  if (key && safeEq(key, cfg.API_TOKEN)) return { role: 'admin', name: 'Admin', perms: ALL };
  const m = /(?:^|;\s*)hub_session=([a-f0-9]+)/.exec(ck);
  if (m && safeEq(m[1], sessionValue())) return { role: 'admin', name: 'Admin', perms: ALL };
  const sm = /(?:^|;\s*)hub_sso=([A-Za-z0-9_.-]+)/.exec(ck);
  let ss = ssoOn && sm ? sso.readSession(sm[1], SSO_SECRET) : null;
  if (ss && ((ss.ep || 0) !== (data.sessionEpoch || 0) || (ss.iat || 0) <= ((data.revokedUsers || {})[ss.email] || 0))) ss = null;   // signed out by the admin
  if (ss) {
    const nm = String(ss.name || '').trim().toLowerCase();
    const nameUnique = !(Object.entries(data.ssoPeople || {}) as [string, { name: string }][]).some(([e, v]) => e !== ss.email && String(v.name).trim().toLowerCase() === nm);
    return { role: ss.role === 'admin' ? 'admin' : 'user', hubRole: ss.role, sso: true, name: ss.name || ss.email, email: ss.email, nameUnique, ownsTracks: tracksOwned(trackOwners(), ss.email), perms: permsFor(ss.role) };
  }
  if (key && cfg.PERSONAL_KEYS) {
    const hk = hashKey(key), u = data.users.find((x) => !x.disabled && safeEq(x.keyHash, hk));
    if (u) {
      if (u.lastUsed !== today()) { u.lastUsed = today(); void persist(); }   // once a day, so key age and idle keys can be reviewed
      return { role: 'user', id: u.id, name: u.name, perms: { add: !!u.perms.add, edit: !!u.perms.edit, delete: !!u.perms.delete } };
    }
  }
  return { role: 'viewer', name: '', perms: NONE };
}
const canSee = (me) => cfg.PUBLIC_READ || me.role !== 'viewer';
const fails = new Map();
function throttled(ip) { const f = fails.get(ip); return !!f && f.n >= 10 && Date.now() - f.t < 10 * 60 * 1000; }
function failed(ip) { const f = fails.get(ip); if (!f || Date.now() - f.t > 10 * 60 * 1000) fails.set(ip, { n: 1, t: Date.now() }); else { f.n++; f.t = Date.now(); } }
const cookieFlags = () => '; HttpOnly; SameSite=Strict; Path=/' + (cfg.COOKIE_SECURE ? '; Secure' : '');
const LOGIN = (msg) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>AI Portfolio Hub</title><style>body{font-family:system-ui,sans-serif;background:#EDF0F3;display:grid;place-items:center;min-height:100vh;margin:0}form{background:#fff;border:1px solid #D9DFE5;border-radius:12px;padding:28px;width:320px}h1{font-size:20px;margin:0 0 6px}p{color:#5B6773;font-size:14px;margin:0 0 16px}input,button{width:100%;box-sizing:border-box;padding:10px;border-radius:8px;font-size:14px}input{border:1px solid #D9DFE5;margin-bottom:12px}button{background:#0F5C7A;color:#fff;border:0;cursor:pointer}.e{color:#B03A2E;font-size:13px;margin-bottom:10px}</style><form method="post" action="/login"><h1>AI Portfolio Hub</h1><p>Enter your access key.</p>${msg ? '<div class="e">' + msg + '</div>' : ''}<input type="password" name="token" autocomplete="current-password" autofocus required><button>Sign in</button></form>`;

const audit = (who: string, what: string, ids: string[] = []) => appendAudit(data, who, what, ids);
const pubUser = (u: any) => { const k = keyStatus(u, today()); return { id: u.id, name: u.name, perms: u.perms, disabled: !!u.disabled, created: u.created, keyAt: u.keyAt || u.created, keyAgeDays: k.ageDays, stale: k.stale, staleReason: k.reason, lastUsed: u.lastUsed || '' }; };

/* ---------- state helpers ---------- */
/* Saves are queued so two writes never overlap. Callers await it before answering, so a reply means the change is stored. */
let chain: Promise<void> = Promise.resolve();
function persist(): Promise<void> {
  chain = chain.then(() => store.save(data)).then(() => { lastSaveOk = true; }).catch((e) => { lastSaveOk = false; saveFailures++; lastSaveError = String(e && e.message || e).slice(0, 200); log({ msg: 'save failed', err: lastSaveError }); });
  return chain;
}
const trackOwners = () => (data.settings && data.settings.trackOwners) || {};
/** Names only, for everyone who can read the Hub. Emails stay on the server. */
const publicOwners = () => Object.fromEntries(Object.entries(trackOwners()).filter(([, o]: any) => o && (o.name || o.deputyName)).map(([t, o]: any) => [t, { name: o.name || '', deputy: o.deputyName || '' }]));
const showTools = () => (data.settings && typeof data.settings.showTools === 'boolean' ? data.settings.showTools : cfg.SHOW_TOOLS);
const meta = () => Object.assign(agent.meta(data, cfg), { settings: { showTools: showTools(), trackOwners: publicOwners() } });
/* Creator emails are used on the server to decide who owns an item; they are not sent to browsers. */
const noCb = (k: string, v: unknown) => (k === '_cb' ? undefined : v);
const viewState = () => JSON.parse(JSON.stringify(data.state, noCb));
function bundle() { return { rev: data.rev, state: viewState(), meta: meta(), findings: data.agent.findings }; }

/** True when Teams accepted the message, false when it failed or Teams is not connected. */
async function sendWebhook(text: string): Promise<boolean> {
  if (!cfg.WEBHOOK_URL) return false;
  try { const r = await fetch(cfg.WEBHOOK_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(webhookBody(text, cfg.WEBHOOK_FORMAT)), signal: AbortSignal.timeout(8000) }); return r.ok; }
  catch (e: any) { log({ msg: 'webhook failed', err: String(e.message || e) }); return false; }
}
const requestLimited = makeLimiter(5);
const similarLimited = makeLimiter(30, 60 * 1000), patchLimited = makeLimiter(120, 60 * 1000);
const actor = (me: any) => (me && me.sso ? me.name + ' (Admin)' : 'Admin');
async function notify(handled) {
  if (!cfg.WEBHOOK_URL || !handled.length) return;
  try {
    await fetch(cfg.WEBHOOK_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'AI Portfolio Hub agent handled ' + handled.length + ' submission(s)', items: handled }), signal: AbortSignal.timeout(8000) });
  } catch (e: any) { log({ msg: 'webhook failed', err: String(e.message || e) }); }
}

let timer: NodeJS.Timeout | undefined, running = false;
function scheduleAgent(ms?: number) { clearTimeout(timer); timer = setTimeout(runAgent, ms == null ? 1500 : ms); }
function runAgent() {
  if (running) return { skipped: true };
  running = true;
  try {
    const prev = JSON.parse(JSON.stringify(data.state));
    engine.setFeatures({ tools: showTools() });
    const r = agent.run(engine, data, cfg, today());
    if (r.mutated) { data.rev += 1; stampDiff(prev, r.state, data.rev, 'agent'); data.state = r.state; }
    agentRunAt = Date.now();
    void persist();
    log({ msg: 'agent run', rev: data.rev, handled: r.handled.length, open: meta().agent.open });
    if (r.handled.length) {
      notify(r.handled);
      if (cfg.ANTHROPIC_API_KEY) enrich(r.handled.map((x: any) => x.id));
    }
    return { handled: r.handled.length, mutated: r.mutated };
  } catch (e: any) { log({ msg: 'agent error', err: String(e && e.stack || e) }); return { error: String(e.message || e) }; }
  finally { running = false; }
}
async function enrich(ids) {
  for (const id of ids) {
    const p = data.state.P.find((x) => x.id === id); if (!p || !p.agent) continue;
    const text = await llm.summarise(p, cfg); if (!text) continue;
    const cur = data.state.P.find((x) => x.id === id); if (!cur || !cur.agent) continue;
    cur.agent.summary = text; data.rev += 1; cur._rev = data.rev; cur._by = 'agent'; await persist();
  }
}

/* ---------- HTTP ---------- */
const SEC = {
  'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'",
};
/* HTML pages get a one-time nonce and no 'unsafe-inline' for scripts, so a script that slips into the page markup will not run. */
const send = (res: http.ServerResponse, code: number, body: unknown, type?: string, extra?: Record<string, string | string[]>) => {
  let out = typeof body === 'string' ? body : JSON.stringify(body), csp = SEC['Content-Security-Policy'];
  if (typeof body === 'string' && (type || '').startsWith('text/html')) {
    const n = crypto.randomBytes(16).toString('base64');
    out = out.replace(/<script(?=[\s>])/g, '<script nonce="' + n + '"');
    csp = csp.replace("script-src 'self' 'unsafe-inline'", "script-src 'self' 'nonce-" + n + "'");
  }
  res.writeHead(code, Object.assign({ 'Content-Type': type || 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, SEC, { 'Content-Security-Policy': csp }, extra || {}));
  res.end(out);
};
function readBody(req: http.IncomingMessage, max: number): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    let n = 0; const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => { n += c.length; if (n > max) { reject(Object.assign(new Error('too large'), { code: 413 })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}
const html = () => fs.readFileSync(LEGACY, 'utf8');
const SSO_PAGE = (title: string, msg: string) => '<!doctype html><meta charset="utf-8"><title>' + title + '</title><body style="font:15px system-ui;max-width:520px;margin:12vh auto;padding:0 20px"><h2>' + title + '</h2><p>' + msg.replace(/[<>&]/g, '') + '</p><p><a href="/">Back to the Hub</a>' + (ssoOn ? ' · <a href="/auth/login">Sign in with Okta</a>' : '') + '</p></body>';
function page(me) {
  const inj = '<script>window.__ME__=' + JSON.stringify({ role: me.role, name: me.name, perms: me.perms, open: !cfg.API_TOKEN, hubRole: me.hubRole ? ROLE_LABEL[me.hubRole] : '', ssoLogin: ssoOn, ownsTracks: me.ownsTracks || [] }) + ';window.__LIVE__=true;window.__TODAY__=' + JSON.stringify(today()) + ';window.__STATE__=' + JSON.stringify(bundle()).replace(/</g, '\\u003c') + ';</script>\n';
  const h = html(); const i = h.indexOf('<script>');
  return h.slice(0, i) + inj + h.slice(i);
}

const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.woff2': 'font/woff2', '.map': 'application/json' };
const WEB_CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";
const hasWeb = () => cfg.UI === 'react' && fs.existsSync(path.join(WEB_DIST, 'index.html'));
/** Serves the built React app. Unknown paths without a file extension fall back to index.html so page URLs work on refresh. */
function sendWeb(res: http.ServerResponse, p: string) {
  let rel = decodeURIComponent(p).replace(/^\/+/, '');
  let file = path.resolve(WEB_DIST, rel || 'index.html');
  if (!file.startsWith(WEB_DIST + path.sep) && file !== WEB_DIST) return send(res, 404, { error: 'not found' });
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    if (path.extname(rel)) return send(res, 404, { error: 'not found' });
    file = path.join(WEB_DIST, 'index.html');
  }
  const ext = path.extname(file);
  const immutable = file.includes(path.sep + 'assets' + path.sep);
  const extra: Record<string, string> = { 'Content-Security-Policy': WEB_CSP };
  if (immutable) extra['Cache-Control'] = 'public, max-age=31536000, immutable';
  res.writeHead(200, Object.assign({}, SEC, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' }, extra));
  res.end(fs.readFileSync(file));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://x'); const p = url.pathname;
  try {
    if (p === '/livez') return send(res, 200, { ok: true });   // process is up; use for a load balancer target check
    if (p === '/healthz') {
      const st = await store.status().catch(() => ({ lastBackupAt: '' }));
      const h = healthOf({ rev: data.rev, storage: store.kind, uptimeMs: Date.now() - startedAt, agentIntervalMin: cfg.AGENT_INTERVAL_MIN, agentLastRunMs: agentRunAt, agentLastRun: data.agent.lastRun || '',
        lastSaveOk, saveFailures, lastSaveError, lastBackupAt: st.lastBackupAt, accessReviewDue: reviewStatus(data, today()).due, auditOk: verifyAudit(data).ok, now: Date.now() });
      return send(res, h.ok ? 200 : 503, h);
    }
    const me = whoIs(req);
    if (p === '/login' && req.method === 'POST' && cfg.API_TOKEN) {
      const ip = clientIp(req, cfg.TRUST_PROXY);
      if (throttled(ip)) return send(res, 429, LOGIN('Too many attempts. Try again in a few minutes.'), 'text/html; charset=utf-8');
      const body = await readBody(req, 4096); const t = (new URLSearchParams(body).get('token') || '').trim();
      if (safeEq(t, cfg.API_TOKEN)) { fails.delete(ip); return send(res, 302, '', 'text/plain', { Location: '/', 'Set-Cookie': 'hub_session=' + sessionValue() + cookieFlags() + '; Max-Age=28800' }); }
      const u = t && data.users.find((x) => !x.disabled && safeEq(x.keyHash, hashKey(t)));
      if (u) { fails.delete(ip); u.lastUsed = today(); return send(res, 302, '', 'text/plain', { Location: '/', 'Set-Cookie': 'hub_key=' + t.replace(/[^A-Za-z0-9_-]/g, '') + cookieFlags() + '; Max-Age=2592000' }); }
      failed(ip); log({ msg: 'login failed', ip });
      return send(res, 401, LOGIN('That key is not right.'), 'text/html; charset=utf-8');
    }
    if (p === '/auth/login' && ssoOn) {
      try { const t = sso.begin(cfg); const url = await sso.authorizeUrl(cfg, t); return send(res, 302, '', 'text/plain', { Location: url, 'Set-Cookie': 'hub_oidc=' + t.state + '; HttpOnly; SameSite=Lax; Path=/auth; Max-Age=600' + (cfg.COOKIE_SECURE ? '; Secure' : '') }); }
      catch (e: any) { log({ msg: 'sso begin failed', err: String(e.message || e) }); return send(res, 502, SSO_PAGE('Sign-in is unavailable', 'The Hub could not reach Okta. Try again in a moment, or contact the admin.'), 'text/html; charset=utf-8'); }
    }
    if (p === '/auth/callback' && ssoOn) {
      const ip = clientIp(req, cfg.TRUST_PROXY);
      const bad = (why: string, msg: string, code = 400) => { failed(ip); log({ msg: 'sso failed', why }); return send(res, code, SSO_PAGE('Sign-in did not complete', msg), 'text/html; charset=utf-8', { 'Set-Cookie': 'hub_oidc=; Max-Age=0; Path=/auth' }); };
      if (throttled(ip)) return send(res, 429, SSO_PAGE('Too many attempts', 'Try again in a few minutes.'), 'text/html; charset=utf-8');
      const q = url.searchParams, state = q.get('state') || '', code = q.get('code') || '';
      const ck = /(?:^|;\s*)hub_oidc=([A-Za-z0-9_-]+)/.exec(req.headers.cookie || '');
      if (q.get('error')) return bad('okta error ' + q.get('error'), 'Okta did not complete the sign-in (' + String(q.get('error')).slice(0, 60) + ').');
      if (!state || !code || !ck || !safeEq(ck[1], state)) return bad('state or cookie mismatch', 'The sign-in could not be matched to this browser. Start again from the Hub.');
      try {
        const c = await sso.finish(cfg, code, state);
        const email = String(c.email || c.preferred_username || '').toLowerCase(); if (!email) return bad('no email claim', 'Okta did not send your email address. Ask IT to include the email scope.');
        const role = roleFromGroups(c[cfg.OKTA_GROUPS_CLAIM], cfg);
        if (!role) return bad('no matching group: ' + email, 'Your account is not in a group that can use the Hub. Ask IT to add you to ' + (cfg.OKTA_GROUP_CONTRIBUTOR || 'the Hub group') + '.', 403);
        log({ msg: 'sso sign-in', email, role });
        const nm = String(c.name || email).slice(0, 80), people = data.ssoPeople || (data.ssoPeople = {});
        if (Object.keys(people).length < 5000 || people[email]) { people[email] = { name: nm, at: today() }; await persist(); }
        const sess = sso.signSession({ email, name: nm, role, iat: Date.now(), ep: data.sessionEpoch || 0, exp: Date.now() + sso.SESSION_HOURS * 3600e3 }, SSO_SECRET);
        return send(res, 302, '', 'text/plain', { Location: '/', 'Set-Cookie': ['hub_sso=' + sess + '; HttpOnly; SameSite=Lax; Path=/; Max-Age=' + sso.SESSION_HOURS * 3600 + (cfg.COOKIE_SECURE ? '; Secure' : ''), 'hub_oidc=; Max-Age=0; Path=/auth'] });
      } catch (e: any) { return bad(String(e.message || e), 'Sign-in could not be verified. Try again, or contact the admin.'); }
    }
    if (p === '/logout') return send(res, 302, '', 'text/plain', { Location: '/', 'Set-Cookie': ['hub_session=; Max-Age=0; Path=/', 'hub_key=; Max-Age=0; Path=/', 'hub_sso=; Max-Age=0; Path=/'] });
    if (!canSee(me)) {
      if (p === '/' || p === '/index.html') return send(res, 401, LOGIN(''), 'text/html; charset=utf-8');
      return send(res, 401, { error: 'unauthorised' });
    }
    if (p === '/signin' && req.method === 'GET') return send(res, 200, LOGIN(''), 'text/html; charset=utf-8');
    if (p === '/legacy' || p === '/legacy/') return send(res, 200, page(me), 'text/html; charset=utf-8');
    if ((p === '/request-access' || p === '/request-access/') && ssoOn && !cfg.PERSONAL_KEYS) return send(res, 200, SSO_PAGE('Access is by Okta group', 'Sign in with Okta. If you cannot use the Hub, ask IT to add you to ' + (cfg.OKTA_GROUP_CONTRIBUTOR || 'the Hub group') + ' (to add and edit your own items) or ' + (cfg.OKTA_GROUP_REVIEWER || 'the reviewers group') + ' (to review).'), 'text/html; charset=utf-8');
    if (p === '/request-access' || p === '/request-access/') return send(res, 200, fs.readFileSync(REQUEST_ACCESS, 'utf8'), 'text/html; charset=utf-8');
    /* The separate pages were folded into the main dashboard: Dashboard is the landing page and Submit is a menu item. */
    if (p === '/submit' || p === '/submit/') { res.writeHead(302, { location: '/#intake', 'cache-control': 'no-store' }); return res.end(); }
    if (p === '/leadership' || p === '/leadership/') { res.writeHead(302, { location: '/', 'cache-control': 'no-store' }); return res.end(); }
    const web = hasWeb();
    if (web && !p.startsWith('/api/') && req.method === 'GET') return sendWeb(res, p);
    if (p === '/' || p === '/index.html') return send(res, 200, page(me), 'text/html; charset=utf-8');
    if (p === '/api/me') return send(res, 200, { role: me.role, name: me.name, perms: me.perms, hubRole: me.hubRole ? ROLE_LABEL[me.hubRole] : '', ssoLogin: ssoOn, ownsTracks: me.ownsTracks || [] });
    if (p.startsWith('/api/admin/')) {
      if (me.role !== 'admin') return send(res, me.role === 'viewer' ? 401 : 403, { error: 'admin only' });
      if (p === '/api/admin/users' && req.method === 'GET') return send(res, 200, { users: data.users.map(pubUser), audit: data.audit.slice(-100).reverse(), review: reviewStatus(data, today()), auditCheck: verifyAudit(data), requests: (data.accessRequests || []).slice().reverse().slice(0, 100), integrations: integrationStatus(cfg), trackOwners: trackOwners(), outbox: (data.notifications || []).slice().reverse().slice(0, 20), sso: { enabled: ssoOn, personalKeys: cfg.PERSONAL_KEYS, redirectUri: ssoOn ? sso.redirectUri(cfg) : '', groups: { admin: cfg.OKTA_GROUP_ADMIN, reviewer: cfg.OKTA_GROUP_REVIEWER, contributor: cfg.OKTA_GROUP_CONTRIBUTOR || '(everyone who signs in)' } } });
      if (p === '/api/admin/audit.csv' && req.method === 'GET') return send(res, 200, auditCsv(data), 'text/csv; charset=utf-8', { 'Content-Disposition': 'attachment; filename="hub-activity-' + today() + '.csv"' });
      if (req.method === 'POST') {
        let b: any; try { b = JSON.parse(await readBody(req, 10000)); } catch (e) { return send(res, 400, { error: 'bad body' }); }
        const flags = (x) => ({ add: !!(x && x.add), edit: !!(x && x.edit), delete: !!(x && x.delete) });
        if (p === '/api/admin/access-review') { data.accessReview = { at: today(), by: 'Admin' }; audit(actor(me), 'Reviewed the access list (' + data.users.filter((x) => !x.disabled).length + ' active)'); await persist(); return send(res, 200, { review: reviewStatus(data, today()) }); }
        if (p === '/api/admin/users') {
          const name = String(b.name || '').trim().slice(0, 60); if (!name) return send(res, 400, { error: 'Name is required' });
          const key = 'hk_' + crypto.randomBytes(18).toString('hex');
          const n = data.users.reduce((m, u) => Math.max(m, +u.id.slice(2)), 0) + 1;
          const u = { id: 'U-' + n, name, keyHash: hashKey(key), perms: flags(b.perms), created: today(), keyAt: today() };
          data.users.push(u); audit(actor(me), 'Created access for ' + name + ' (' + Object.keys(u.perms).filter((k) => u.perms[k]).join(', ') + ')', [u.id]); await persist();
          return send(res, 200, { user: pubUser(u), key });
        }
        if (p === '/api/admin/settings') {
          if (b.trackOwners !== undefined) {
            const to = cleanTrackOwners(b.trackOwners); if ('error' in to) return send(res, 400, { error: to.error });
            data.settings = Object.assign({}, data.settings, { trackOwners: to.owners });
            audit(actor(me), 'Updated the track owners (' + Object.keys(to.owners).length + ' track' + (Object.keys(to.owners).length === 1 ? '' : 's') + ')'); await persist();
            return send(res, 200, { settings: { showTools: showTools(), trackOwners: publicOwners() } });
          }
          if (typeof b.showTools !== 'boolean') return send(res, 400, { error: 'showTools must be true or false' });
          data.settings = Object.assign({}, data.settings, { showTools: b.showTools });
          audit(actor(me), (b.showTools ? 'Turned on' : 'Turned off') + ' the MCP tools view in the capability registry'); await persist();
          return send(res, 200, { settings: { showTools: showTools(), trackOwners: publicOwners() } });
        }
        if (p === '/api/admin/sessions/revoke') {
          if (b.all) { data.sessionEpoch = (data.sessionEpoch || 0) + 1; audit(actor(me), 'Signed everyone out (all sessions ended)'); await persist(); return send(res, 200, { ok: true, all: true }); }
          const em = String(b.email || '').trim().toLowerCase(); if (!em || !em.includes('@')) return send(res, 400, { error: 'Enter the person\'s email address' });
          const rv = data.revokedUsers || (data.revokedUsers = {}); rv[em] = Date.now();
          Object.keys(rv).forEach((k) => { if (Date.now() - rv[k] > 24 * 3600e3) delete rv[k]; });
          audit(actor(me), 'Signed out ' + em, []); await persist(); return send(res, 200, { ok: true, email: em });
        }
        const rq = /^\/api\/admin\/access-requests\/(R-\d+)\/(approve|reject)$/.exec(p);
        if (rq) {
          const r = (data.accessRequests || []).find((x) => x.id === rq[1]);
          if (!r) return send(res, 404, { error: 'not found' });
          if (r.status !== 'pending') return send(res, 409, { error: 'Already ' + r.status });
          r.decidedAt = today();
          if (rq[2] === 'reject') { r.status = 'rejected'; r.note = String(b.note || '').slice(0, 200); audit(actor(me), 'Rejected access request from ' + r.name + (r.note ? ': ' + r.note : ''), [r.id]); await persist(); return send(res, 200, { request: r }); }
          const key = 'hk_' + crypto.randomBytes(18).toString('hex');
          const n = data.users.reduce((m2, u2) => Math.max(m2, +u2.id.slice(2)), 0) + 1;
          const perms = b.perms ? flags(b.perms) : r.perms;
          const u = { id: 'U-' + n, name: r.name, keyHash: hashKey(key), perms, created: today(), keyAt: today() };
          data.users.push(u); r.status = 'approved'; r.userId = u.id; r.perms = perms;
          audit(actor(me), 'Approved access request from ' + r.name + ' (' + permList(perms) + ')', [r.id, u.id]); await persist();
          return send(res, 200, { request: r, user: pubUser(u), key });
        }
        const m = /^\/api\/admin\/users\/(U-\d+)$/.exec(p); const u = m && data.users.find((x) => x.id === m[1]);
        if (!u) return send(res, 404, { error: 'not found' });
        let key = '';
        if (b.perms) u.perms = flags(b.perms);
        if (typeof b.disabled === 'boolean') u.disabled = b.disabled;
        if (b.resetKey) { key = 'hk_' + crypto.randomBytes(18).toString('hex'); u.keyHash = hashKey(key); u.keyAt = today(); }
        if (b.remove) data.users = data.users.filter((x) => x.id !== u.id);
        audit(actor(me), (b.remove ? 'Removed ' : b.resetKey ? 'Reset key for ' : 'Changed access for ') + u.name + (b.perms ? ' (' + Object.keys(u.perms).filter((k) => u.perms[k]).join(', ') + ')' : '') + (typeof b.disabled === 'boolean' ? (b.disabled ? ' disabled' : ' enabled') : ''), [u.id]);
        await persist(); return send(res, 200, { user: pubUser(u), key });
      }
      return send(res, 404, { error: 'not found' });
    }
    if (p === '/api/meta' && req.method === 'GET') return send(res, 200, meta());
    if (p === '/api/state' && req.method === 'GET') return send(res, 200, { rev: data.rev, state: viewState() });
    if (p === '/api/export' && req.method === 'GET') { if (me.role !== 'admin') return send(res, me.role === 'viewer' ? 401 : 403, { error: 'admin only' }); return send(res, 200, Object.assign({}, data, { users: data.users.map(pubUser) }), 'application/json', { 'Content-Disposition': 'attachment; filename="hub-export-' + today() + '.json"' }); }
    if (p === '/api/agent/findings' && req.method === 'GET') return send(res, 200, { findings: data.agent.findings });
    if (req.method === 'POST') {
      if (!/application\/json/.test(req.headers['content-type'] || '')) return send(res, 415, { error: 'JSON required' });
      if (p === '/api/access-request') {
        let b: any; try { b = JSON.parse(await readBody(req, 8000)); } catch (e: any) { return send(res, e.code === 413 ? 413 : 400, { error: 'bad body' }); }
        if (requestLimited(clientIp(req, cfg.TRUST_PROXY))) return send(res, 429, { error: 'Too many requests from this address. Try again later.' });
        const c = cleanRequest(b); if (!c.ok) return send(res, 400, { error: c.error });
        const list = data.accessRequests || (data.accessRequests = []);
        const dup = list.find((r) => r.status === 'pending' && r.email === c.value.email);
        if (dup) return send(res, 200, { id: dup.id, duplicate: true, message: 'You already have a pending request (' + dup.id + '). The admin has been told.' });
        if (pending(data).length >= MAX_PENDING) return send(res, 503, { error: 'Too many pending requests. Contact the admin directly.' });
        list.forEach((x) => { if (x.status === 'pending' && Date.parse(today()) - Date.parse(x.at) > 30 * 864e5) { x.status = 'rejected'; x.note = 'Expired after 30 days'; x.decidedAt = today(); } });
        const n = list.reduce((m2, r) => Math.max(m2, +r.id.slice(2)), 0) + 1;
        const r = { id: 'R-' + n, ...c.value, at: today(), status: 'pending' as const };
        list.push(r); audit(r.name + ' (unverified)', 'Requested access: ' + permList(r.perms) + ' for ' + r.team, [r.id]); await persist();
        sendWebhook('AI Portfolio Hub: access request ' + r.id + ' from ' + r.name + ' (' + r.team + '), wants ' + permList(r.perms) + '. Reason: ' + r.reason + '. Review it on the Access page' + (cfg.PUBLIC_URL ? ': ' + cfg.PUBLIC_URL.replace(/\/$/, '') + '/legacy#access' : '.'));
        return send(res, 200, { id: r.id, message: 'Request ' + r.id + ' sent. The admin will contact you with a key if it is approved.' });
      }
      if (p === '/api/integrations/decision') {
        if (me.role === 'viewer' || !me.perms.edit) return send(res, 403, { error: 'permission', message: 'Only a Reviewer, a track owner or an admin can record board decisions.' });
        if (patchLimited('int:' + (me.email || me.name || clientIp(req, cfg.TRUST_PROXY)))) return send(res, 429, { error: 'Too many requests. Wait a moment.' });
        let b: any; try { b = JSON.parse(await readBody(req, 4000)); } catch (e: any) { return send(res, e.code === 413 ? 413 : 400, { error: 'bad body' }); }
        const d = cleanDecision(b, me.name || ''); if ('error' in d) return send(res, 400, { error: d.error });
        if (me.hubRole === 'contributor') {   // a track owner may approve, reuse, extend or send back an initiative in their own track; the board takes the rest
          const it: any = ((data.state as any).P || []).find((x: any) => x.id === d.id);
          const deny = (m: string) => send(res, 403, { error: 'permission', message: m });
          if (!it) return deny('Only a Reviewer, a track owner or an admin can record board decisions.');
          if (!(me.ownsTracks || []).includes(it.track)) return deny('Only the ' + it.track + ' track owner, a Reviewer or an admin can decide on ' + d.id + '.');
          if (!['approve', 'reuse', 'extend', 'changes'].includes(d.decision)) return deny('Merging and keeping duplicates apart are board decisions.');
          if (owns(it, me)) return deny('You submitted ' + d.id + ', so another approver has to decide on it.');
          const nb = needsBoard(data.state, it); if (nb) return deny(nb);
        }
        const out: any = {};
        if (d.decision !== 'jira') {
          const text = decisionText(d, cfg.PUBLIC_URL), ok = await sendWebhook(text);
          const state = !teamsConnected(cfg) ? 'not connected' : ok ? 'sent' : 'failed';
          recordOutbox(data, { at: new Date().toISOString(), channel: 'teams', kind: d.decision, ref: d.id, text, state });
          out.teams = { state };
        }
        if (['approve', 'reuse', 'extend', 'keep', 'jira'].includes(d.decision) && !(b && b.hasJira)) {
          const text = 'Create a Jira ' + (cfg.JIRA_ISSUE_TYPE || 'Epic') + ' for ' + d.id + ' ' + d.name;
          if (!jiraConnected(cfg)) { recordOutbox(data, { at: new Date().toISOString(), channel: 'jira', kind: d.decision, ref: d.id, text, state: 'not connected' }); out.jira = { state: 'not connected' }; }
          else {
            try { const j = await createJiraIssue(cfg, d); recordOutbox(data, { at: new Date().toISOString(), channel: 'jira', kind: d.decision, ref: d.id, text, state: 'sent', detail: j.key }); out.jira = { state: 'sent', key: j.key, url: j.url }; }
            catch (e: any) { recordOutbox(data, { at: new Date().toISOString(), channel: 'jira', kind: d.decision, ref: d.id, text, state: 'failed', detail: String(e.message || e).slice(0, 120) }); out.jira = { state: 'failed' }; }
          }
        }
        audit(actor(me), 'Board decision ' + d.decision + ' on ' + d.id, [d.id]); await persist();
        return send(res, 200, out);
      }
      if (p === '/api/support' && req.method === 'POST') {
        if (me.role === 'viewer') return send(res, 403, { error: 'permission', message: 'Sign in to add your support.' });
        if (patchLimited('sup:' + (me.email || me.name || clientIp(req, cfg.TRUST_PROXY)))) return send(res, 429, { error: 'Too many requests. Wait a moment.' });
        let b: any; try { b = JSON.parse(await readBody(req, 2000)); } catch (e: any) { return send(res, e.code === 413 ? 413 : 400, { error: 'bad body' }); }
        const kind = b && b.kind === 'concern' ? 'concern' : b && b.kind === 'support' ? 'support' : '';
        if (!kind) return send(res, 400, { error: 'bad kind', message: 'Choose Support or Concern.' });
        const comment = String((b && b.comment) ?? '').trim();
        if (/[<>\u0000-\u001f]/.test(comment)) return send(res, 400, { error: 'invalid text', message: 'The comment cannot contain < or > or control characters.' });
        if (comment.length > 280) return send(res, 400, { error: 'too long', message: 'Keep the comment to 280 characters.' });
        if (kind === 'concern' && comment.length < 10) return send(res, 400, { error: 'too short', message: 'Say what the concern is, in at least 10 characters.' });
        const cur: any = ((data.state as any).P || []).find((x: any) => x.id === String((b && b.id) ?? ''));
        if (!cur || cur.status === 'Merged' || cur.status === 'draft') return send(res, 404, { error: 'not found', message: 'That initiative was not found.' });
        if (owns(cur, me)) return send(res, 403, { error: 'permission', message: 'You submitted this initiative. Support has to come from someone else.' });
        const k = crypto.createHash('sha256').update(me.sso ? 'e:' + String(me.email).toLowerCase() : 'n:' + String(me.name).toLowerCase()).digest('hex').slice(0, 12);
        const by = me.sso ? me.name : me.role === 'admin' ? 'Admin' : me.name;
        const list = (Array.isArray(cur.support) ? cur.support : []).filter((s: any) => s && s.k !== k);
        list.push({ by, at: today(), kind, comment, k });
        const body: any = { up: { P: [Object.assign({}, cur, { support: list.slice(-50) })] }, del: {} };
        const prev = JSON.parse(JSON.stringify(data.state));
        data.rev += 1; applyPatch(data.state, body, data.rev, by); stampDiff(prev, data.state, data.rev, by);
        audit(by, (kind === 'concern' ? 'Raised a concern on ' : 'Supported ') + cur.id, [cur.id]); await persist();
        return send(res, 200, { rev: data.rev, state: viewState() });
      }
      if (p === '/api/search') {
        let b: any; try { b = JSON.parse(await readBody(req, 8 * 1024)); } catch (e: any) { return send(res, e.code === 413 ? 413 : 400, { error: 'bad body' }); }
        if (similarLimited(clientIp(req, cfg.TRUST_PROXY))) return send(res, 429, { error: 'Too many searches. Wait a moment.' });
        return send(res, 200, searchAll(data.state, [String(b.q || '').slice(0, 300), String(b.more || '').slice(0, 600)].filter((x) => x.trim())));
      }
      if (p === '/api/similar') {
        if (similarLimited(clientIp(req, cfg.TRUST_PROXY))) return send(res, 429, { error: 'Too many searches. Wait a moment.' });
        let b: any; try { b = JSON.parse(await readBody(req, 64 * 1024)); } catch (e: any) { return send(res, e.code === 413 ? 413 : 400, { error: 'bad body' }); }
        engine.setFeatures({ tools: showTools() });
        const sr = similar(engine, data.state, today(), b.name, b.text);
        if (sr && sr.ready && !showTools()) { sr.registry = []; if (sr.strong && sr.strong.kind === 'tool') sr.strong = null; }
        if (sr && sr.ready) { sr.details = {}; for (const m of ([] as any[]).concat(sr.same, sr.peers, sr.adjacent, sr.wording)) { const pp = data.state.P.find((x: any) => x.id === m.id); if (pp && !sr.details[m.id]) sr.details[m.id] = describeInitiative(data.state, pp); } }
        return send(res, 200, sr);
      }
      if (p === '/api/patch') {
        if (patchLimited(me.email || me.name || clientIp(req, cfg.TRUST_PROXY))) return send(res, 429, { error: 'Too many saves. Wait a moment.' });
        let body: any; try { body = JSON.parse(await readBody(req, 5 * 1024 * 1024)); } catch (e: any) { return send(res, e.code === 413 ? 413 : 400, { error: 'bad body' }); }
        const bad = validatePatch(body); if (bad) return send(res, 400, { error: bad });
        const unclean = unsafe(data.state, body); if (unclean) return send(res, 400, { error: 'invalid text', message: unclean });
        if (me.role === 'viewer') return send(res, 403, { error: 'permission', message: 'Read-only. Sign in with an access key to make changes.', need: patchNeeds(data.state, body) });
        const need = patchNeeds(data.state, body), lacking = need.filter((k) => !me.perms[k]);
        const why = me.sso && !lacking.length ? denied(me.hubRole, me, data.state, body) : null;
        if (why) return send(res, 403, { error: 'permission', message: why, need });
        if (lacking.length) return send(res, 403, { error: 'permission', message: 'You do not have permission to ' + lacking.join(' or ') + '. Ask the admin.', need: lacking });
        // Items saved from an old copy are merged field by field when the page sent its starting copy; only real clashes are refused.
        const rp = resolvePatch(data.state, body);
        if (rp.clashes.length) {
          const canMerge = rp.clashes.every((c) => c.fields);
          return send(res, 409, { error: 'conflict', message: 'Someone else changed ' + rp.clashes.slice(0, 3).map((c) => c.name).join(', ') + (rp.clashes.length > 3 ? ' and more' : '') + ' while you were editing. Your change was not saved. ' + (canMerge ? 'Choose whose value to keep for each field that you both changed.' : 'Reload to see their version, then redo your edit.'), items: rp.clashes });
        }
        const by = me.sso ? me.name : me.role === 'admin' ? 'Admin' : me.name;
        const prev = JSON.parse(JSON.stringify(data.state));
        data.rev += 1;
        const conflicts = applyPatch(data.state, body, data.rev, by);
        stampDiff(prev, data.state, data.rev, by);
        stampOwner(prev, data.state, body, me.sso ? me.email : '');
        // Tell the track owner (Teams, a dummy until the webhook is set) when something new is waiting for them.
        for (const it of ((body.up as any).P || []) as any[]) {
          const was = ((prev as any).P || []).find((x: any) => x.id === it.id);
          if (it.status !== 'Awaiting review' || (was && was.status === 'Awaiting review')) continue;
          const o: any = trackOwners()[it.track] || {};
          const text = submittedText(it, o.name || '', cfg.PUBLIC_URL, !!(was && was.status === 'Returned'));
          void sendWebhook(text).then((ok) => recordOutbox(data, { at: new Date().toISOString(), channel: 'teams', kind: 'submitted', ref: it.id, text, state: !teamsConnected(cfg) ? 'not connected' : ok ? 'sent' : 'failed' }));
        }
        const nUp = Object.values<any[]>(body.up).reduce((n, a) => n + a.length, 0), nDel = Object.values<any[]>(body.del).reduce((n, a) => n + a.length, 0);
        const ids = [...Object.entries<any[]>(body.up).flatMap(([c, a]) => a.map((x) => c + ':' + x.id)), ...Object.entries<string[]>(body.del).flatMap(([c, a]) => a.map((x) => 'deleted ' + c + ':' + x))];
        audit(by, 'Changed ' + nUp + ' item(s), deleted ' + nDel + ' (' + need.join(', ') + ')' + (rp.merged.length ? ', combined with others\' changes to ' + rp.merged.length : ''), ids); await persist();
        log({ msg: 'patch', rev: data.rev, who: me.name || String(body.who || '').slice(0, 60), conflicts });
        scheduleAgent(1500);
        return send(res, 200, { rev: data.rev, state: viewState(), conflicts, merged: rp.merged });
      }
      if (!me.perms.edit) return send(res, 403, { error: 'permission', message: 'You do not have permission to edit.' });
      if (p === '/api/agent/run') { const r = runAgent(); return send(res, 200, Object.assign({ rev: data.rev }, r)); }
      const m = /^\/api\/agent\/findings\/(F-\d+)\/ack$/.exec(p);
      if (m) {
        const f = data.agent.findings.find((x) => x.id === m[1]);
        if (!f) return send(res, 404, { error: 'not found' });
        if (f.status === 'open') { f.status = 'acknowledged'; f.ackAt = today(); await persist(); }
        return send(res, 200, { ok: true });
      }
    }
    return send(res, 404, { error: 'not found' });
  } catch (e: any) {
    log({ msg: 'request error', path: p, err: String(e && e.message || e) });
    return send(res, 500, { error: 'server error' });
  }
});

server.listen(cfg.PORT, () => {
  log({ msg: 'listening', port: cfg.PORT, store: cfg.STORE, web: hasWeb() ? 'react app' : 'legacy dashboard', auth: cfg.API_TOKEN ? (cfg.PUBLIC_READ ? 'public read, keyed write' : 'key required') : 'DISABLED', seed: cfg.SEED, autoApprove: cfg.AUTO_APPROVE_CLEAN, llm: !!cfg.ANTHROPIC_API_KEY });
  if (cfg.API_TOKEN && cfg.API_TOKEN.length < 32) log({ msg: 'WARNING: API_TOKEN is shorter than 32 characters. Use a longer random value, for example openssl rand -hex 32.' });
  if (!cfg.API_TOKEN) log({ msg: 'WARNING: API_TOKEN is not set, so there is no admin and anyone who can reach this port can read and change data.' });
  scheduleAgent(3000);
  setInterval(() => scheduleAgent(0), cfg.AGENT_INTERVAL_MIN * 60 * 1000).unref();
});
async function shutdown() {
  log({ msg: 'shutting down' });
  setTimeout(() => process.exit(0), 8000).unref();
  server.close();
  try { await chain; await store.close(); } catch { /* exiting anyway */ }
  process.exit(0);
}
process.on('SIGTERM', shutdown); process.on('SIGINT', shutdown);
export { server };
