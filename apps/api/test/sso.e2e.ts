// @ts-nocheck
/* Okta sign-in and the three roles, run against a fake Okta (discovery, keys, authorize, token) and a real Hub process. */
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import http from 'node:http'; import nc from 'node:crypto';

const __dirname = import.meta.dirname;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('PASS  ' + m); } else { fail++; console.log('FAIL  ' + m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'hub-sso-'));
const TOKEN = 'k'.repeat(40);

function start(env) {
  const port = +env.PORT;
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'src', 'server.ts')], { env: Object.assign({}, process.env, { AGENT_INTERVAL_MIN: '600' }, env), stdio: ['ignore', 'pipe', 'pipe'] });
  let out = ''; child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { out += d; });
  const base = 'http://127.0.0.1:' + port;
  const call = async (method, url, body) => {
    const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + TOKEN }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, json: await r.json().catch(() => ({})) };
  };
  const ready = (async () => { for (let i = 0; i < 100; i++) { try { const r = await fetch(base + '/healthz'); if (r.status) return; } catch {} await sleep(150); } throw new Error('server did not start: ' + out); })();
  return { base, call, ready, stop: () => new Promise((r) => { child.on('exit', r); child.kill('SIGTERM'); }) };
}

(async () => {
  const kp = nc.generateKeyPairSync('rsa', { modulusLength: 2048 }), kp2 = nc.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...kp.publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };
  const b64 = (x) => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url');
  const CLIENT = 'hub-client'; let fake = { user: null, mode: '' }; const codes = new Map(); let issuer = '';
  const idp = http.createServer((rq, rs) => {
    const u = new URL(rq.url, 'http://x'); const js = (o) => { rs.setHeader('content-type', 'application/json'); rs.end(JSON.stringify(o)); };
    if (u.pathname === '/.well-known/openid-configuration') return js({ issuer, authorization_endpoint: issuer + '/v1/authorize', token_endpoint: issuer + '/v1/token', jwks_uri: issuer + '/v1/keys' });
    if (u.pathname === '/v1/keys') return js({ keys: [jwk] });
    if (u.pathname === '/v1/authorize') {
      const c = 'code' + codes.size; codes.set(c, { user: fake.user, mode: fake.mode, nonce: u.searchParams.get('nonce'), challenge: u.searchParams.get('code_challenge') });
      rs.statusCode = 302; rs.setHeader('location', u.searchParams.get('redirect_uri') + '?code=' + c + '&state=' + u.searchParams.get('state')); return rs.end();
    }
    if (u.pathname === '/v1/token') {
      let b = ''; rq.on('data', (d) => { b += d; });
      rq.on('end', () => {
        const f = new URLSearchParams(b), t = codes.get(f.get('code')); rs.setHeader('content-type', 'application/json');
        if (!t || nc.createHash('sha256').update(f.get('code_verifier') || '').digest('base64url') !== t.challenge || f.get('client_id') !== CLIENT) { rs.statusCode = 400; return rs.end('{"error":"invalid_grant"}'); }
        const now = Math.floor(Date.now() / 1000);
        const claims = { iss: issuer, aud: t.mode === 'aud' ? 'someone-else' : CLIENT, sub: t.user.email, email: t.user.email, name: t.user.name, groups: t.user.groups, nonce: t.mode === 'nonce' ? 'wrong' : t.nonce, iat: now, exp: t.mode === 'expired' ? now - 3600 : now + 600 };
        const input = b64({ alg: t.mode === 'none' ? 'none' : 'RS256', kid: 'k1' }) + '.' + b64(claims);
        const sig = t.mode === 'none' ? '' : nc.sign('RSA-SHA256', Buffer.from(input), t.mode === 'key' ? kp2.privateKey : kp.privateKey).toString('base64url');
        rs.end(JSON.stringify({ id_token: input + '.' + sig, access_token: 'x', token_type: 'Bearer' }));
      });
      return;
    }
    rs.statusCode = 404; rs.end();
  });
  await new Promise((r) => idp.listen(0, '127.0.0.1', r)); issuer = 'http://127.0.0.1:' + idp.address().port;

  const hubPort = 20000 + Math.floor(Math.random() * 20000), dir = tmp();
  const env = { DATA_DIR: dir, API_TOKEN: TOKEN, SEED: 'sample', PORT: String(hubPort), PUBLIC_URL: 'http://127.0.0.1:' + hubPort, OKTA_ISSUER: issuer, OKTA_CLIENT_ID: CLIENT, OKTA_ALLOW_HTTP: 'true', SESSION_SECRET: 'unit-test-session-secret-0123456789abcdef', OKTA_GROUP_ADMIN: 'hub-admins', OKTA_GROUP_REVIEWER: 'hub-reviewers', OKTA_GROUP_CONTRIBUTOR: 'hub-users' };
  const h = start(env); await h.ready;

  const signIn = async (user, mode = '', opts = {}) => {
    const r1 = await fetch(h.base + '/auth/login', { redirect: 'manual' });
    const loc = r1.headers.get('location'); const oidc = /hub_oidc=([^;]+)/.exec(r1.headers.get('set-cookie') || '');
    fake = { user, mode };
    const r2 = await fetch(loc, { redirect: 'manual' }); const cb = r2.headers.get('location');
    const r3 = await fetch(cb, { redirect: 'manual', headers: opts.noCookie ? {} : { cookie: 'hub_oidc=' + oidc[1] } });
    const m = /hub_sso=([^;]+)/.exec(r3.headers.get('set-cookie') || '');
    return { status: r3.status, cookie: m && m[1] ? 'hub_sso=' + m[1] : null, cb, state: new URL(cb).searchParams.get('state') };
  };
  const as = (c) => async (m, u, b) => {
    const r = await fetch(h.base + u, { method: m, headers: { cookie: c, 'content-type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) });
    return { status: r.status, json: await r.json().catch(() => ({})) };
  };

  const me0 = await (await fetch(h.base + '/api/me')).json();
  ok(me0.role === 'viewer' && me0.ssoLogin === true, 'before signing in the Hub offers Okta sign-in');
  const lr = await fetch(h.base + '/auth/login', { redirect: 'manual' }); const ll = new URL(lr.headers.get('location'));
  ok(lr.status === 302 && ll.searchParams.get('code_challenge_method') === 'S256' && ll.searchParams.get('redirect_uri') === env.PUBLIC_URL + '/auth/callback' && /HttpOnly/.test(lr.headers.get('set-cookie')), 'sign-in redirects to Okta with PKCE and the callback address');

  const U = (n, e, g) => ({ name: n, email: e, groups: g });
  const adm = await signIn(U('Ada Admin', 'ada@x.com', ['hub-admins', 'hub-users']));
  const rev = await signIn(U('Rex Reviewer', 'rex@x.com', ['hub-reviewers', 'hub-users']));
  const cara = await signIn(U('Cara Cole', 'cara@x.com', ['hub-users']));
  const dan = await signIn(U('Dan Dee', 'dan@x.com', ['hub-users']));
  const priya = await signIn(U('Priya Nair', 'priya@x.com', ['hub-users']));
  ok(adm.cookie && rev.cookie && cara.cookie && dan.cookie, 'people sign in through Okta and receive a session');
  const A = as(adm.cookie), R = as(rev.cookie), C = as(cara.cookie), D = as(dan.cookie), PR = as(priya.cookie);
  ok((await A('GET', '/api/me')).json.hubRole === 'Admin' && (await R('GET', '/api/me')).json.hubRole === 'Reviewer' && (await C('GET', '/api/me')).json.hubRole === 'Contributor', 'roles come from Okta groups');
  ok((await A('GET', '/api/admin/users')).json.sso.enabled === true && (await C('GET', '/api/admin/users')).status === 403, 'only an admin opens the Access page data');
  ok((await signIn(U('Out Sider', 'o@x.com', ['other']))).cookie === null, 'someone outside the Hub groups gets no session');
  for (const [mode, label] of [['aud', 'a wrong audience'], ['expired', 'an expired token'], ['nonce', 'a wrong nonce'], ['key', 'a token signed with an unknown key'], ['none', 'an unsigned token']]) {
    ok((await signIn(U('X', 'x@x.com', ['hub-users']), mode)).cookie === null, 'sign-in refuses ' + label);
  }
  const rp = await signIn(U('Y', 'y@x.com', ['hub-users'])); ok(!!rp.cookie, 'a fresh sign-in works');
  const rp2 = await fetch(rp.cb, { redirect: 'manual', headers: { cookie: 'hub_oidc=' + rp.state } });
  ok(!/hub_sso=/.test(rp2.headers.get('set-cookie') || ''), 'a sign-in code cannot be replayed');
  ok((await signIn(U('Z', 'z@x.com', ['hub-users']), '', { noCookie: true })).cookie === null, 'a callback without the browser cookie is refused');
  ok((await as(cara.cookie.slice(0, -3) + 'abc')('GET', '/api/me')).json.role === 'viewer', 'a tampered session cookie is just a visitor');

  const init = (id) => ({ id, n: 900 + +id.slice(3), name: 'Test ' + id, dept: 'D', track: 'Fabric', init: 'Cara Cole', biz: 'Boss', cap: '', stage: 0, status: 'Awaiting review', sub: '2026-11-30', target: '2027-03-01', fc: '2027-03-01', jira: null, problem: 'p', outcome: 'o', roll: [], risks: [], deps: [], flags: [], log: [], gate: {}, tag: '', rev: 'No', related: [], prov: [], cons: [] });
  const P = async (id) => (await A('GET', '/api/state')).json.state.P.find((p) => p.id === id);
  const sv = async (who, up, del) => { const cur = (await A('GET', '/api/state')).json; return who('POST', '/api/patch', { base: cur.rev, up, del: del || {}, bases: {}, who: 'x' }); };

  let r0 = await sv(C, { P: [init('AI-901')] }); ok(r0.status === 200, 'a Contributor can add an initiative');
  const full = async (id) => (await h.call('GET', '/api/export')).json.state.P.find((p) => p.id === id);
  let cur = await P('AI-901'); ok((await full('AI-901'))._cb === 'cara@x.com', 'the creator is recorded from the sign-in (visible to the admin export only)');
  r0 = await sv(C, { P: [{ ...cur, problem: 'changed by owner' }] }); ok(r0.status === 200, 'a Contributor can edit their own item');
  cur = await P('AI-901');
  r0 = await sv(D, { P: [{ ...cur, problem: 'hijack' }] }); ok(r0.status === 403 && /belongs to someone else/.test(r0.json.message), "a Contributor cannot edit someone else's item");
  r0 = await sv(C, { P: [{ ...cur, gate: { board: 'approved' } }] }); ok(r0.status === 403 && /Reviewer/.test(r0.json.message), 'a Contributor cannot change board fields on their own item');
  r0 = await sv(C, { P: [{ ...cur, status: 'Approved' }] }); ok(r0.status === 403, 'a Contributor cannot approve their own initiative');
  r0 = await sv(C, { P: [{ ...cur, problem: 'edited again', _cb: 'dan@x.com' }] }); cur = await P('AI-901');
  ok(r0.status === 200 && (await full('AI-901'))._cb === 'cara@x.com', 'a forged creator field is ignored');
  r0 = await sv(C, { tools: [{ id: 'T-SSO1', name: 'sso_test_tool', capId: 'C1', owner: 'Cara Cole', domains: [], extendedBy: [] }] }); ok(r0.status === 200, 'a Contributor can register a tool');
  r0 = await sv(C, {}, { tools: ['T-SSO1'] }); ok(r0.status === 403 && /delete/i.test(r0.json.message), 'a Contributor cannot delete');
  r0 = await sv(PR, { P: [{ ...(await P('AI-101')), problem: 'Priya updates her own' }] }); ok(r0.status === 200, 'an existing item counts as theirs when the named owner matches their Okta name');
  r0 = await sv(D, { P: [{ ...(await P('AI-101')), problem: 'not mine' }] }); ok(r0.status === 403, 'but not for someone else');
  cur = await P('AI-901');
  r0 = await sv(R, { P: [{ ...cur, gate: { board: 'approved' }, status: 'Approved' }] }); ok(r0.status === 200, 'a Reviewer can edit any item, including board fields');
  r0 = await sv(R, {}, { tools: ['T-SSO1'] }); ok(r0.status === 403, 'a Reviewer cannot delete');
  r0 = await sv(A, {}, { tools: ['T-SSO1'] }); ok(r0.status === 200, 'an Admin can delete');
  r0 = await sv(A, {}, { P: ['AI-901'] }); ok(r0.status === 400, 'initiatives are never deleted, even by an Admin (existing rule)');
  ok(/Ada Admin|Cara Cole/.test(JSON.stringify((await A('GET', '/api/admin/users')).json.audit)), 'the activity log shows real names');
  ok((await h.call('GET', '/api/admin/users')).status === 200, 'the break-glass admin key still works with Okta on');
  const lo = await fetch(h.base + '/logout', { redirect: 'manual' }); ok(/hub_sso=;/.test(lo.headers.get('set-cookie') || ''), 'signing out clears the Okta session');


  /* ---- hardening ---- */
  {
    const st2 = (await as('')('GET', '/api/state')).json;
    ok(!JSON.stringify(st2).includes('"_cb"'), 'creator emails are not sent to browsers');
    ok(!/cara@x\.com/.test(JSON.stringify((await as('')('GET', '/api/state')).json)), 'and no email appears in the state any reader can fetch');
    const pg = await fetch(h.base + '/'); const csp = pg.headers.get('content-security-policy'); const html = await pg.text();
    const n = /'nonce-([^']+)'/.exec(csp);
    ok(n && !/script-src[^;]*unsafe-inline/.test(csp) && (html.match(/<script nonce="/g) || []).length >= 2 && !/<script>/.test(html) && html.includes('nonce="' + n[1] + '"'), 'pages carry a one-time nonce and scripts without it are not allowed');
    for (const u of ['/leadership', '/submit', '/request-access']) { const r = await fetch(h.base + u); ok(!/script-src[^;]*unsafe-inline/.test(r.headers.get('content-security-policy')) && !/<script>/.test(await r.text()), u + ' also runs scripts only with a nonce'); }
    // two people with the same Okta name: name-based ownership is switched off for both, creators still own their items
    const ed1 = await signIn(U('Priya Nair', 'priya2@x.com', ['hub-users'])); const PR2 = as(ed1.cookie);
    ok((await PR2('GET', '/api/me')).status === 200, 'a second person with the same name can sign in');
    let r1 = await sv(PR, { P: [{ ...(await P('AI-101')), problem: 'x again' }] }); ok(r1.status === 403, 'with a name clash, a name no longer proves ownership');
    r1 = await sv(PR2, { P: [init('AI-902')] }); const mine = await P('AI-902'); r1 = await sv(PR2, { P: [{ ...mine, problem: 'mine' }] }); ok(r1.status === 200, 'but the person who created an item still owns it');
    // sessions can be ended
    const ev = await signIn(U('Eve E', 'eve@x.com', ['hub-users'])); const EV = as(ev.cookie);
    ok((await EV('GET', '/api/me')).json.role === 'user', 'a signed-in person has a session');
    ok((await A('POST', '/api/admin/sessions/revoke', { email: 'eve@x.com' })).status === 200 && (await EV('GET', '/api/me')).json.role === 'viewer', 'an admin can sign one person out');
    const ev2 = await signIn(U('Eve E', 'eve@x.com', ['hub-users'])); ok((await as(ev2.cookie)('GET', '/api/me')).json.role === 'user', 'and they can sign in again');
    ok((await C('POST', '/api/admin/sessions/revoke', { all: true })).status === 403, 'only an admin can end sessions');
    ok((await h.call('POST', '/api/admin/sessions/revoke', { all: true })).status === 200 && (await C('GET', '/api/me')).json.role === 'viewer' && (await A('GET', '/api/me')).json.role === 'viewer', 'sign out everyone ends every Okta session');
    ok((await h.call('GET', '/api/admin/users')).status === 200, 'the break-glass admin key still works afterwards');
    const aj = await signIn(U('Ada Admin', 'ada@x.com', ['hub-admins'])); ok((await as(aj.cookie)('GET', '/api/me')).json.hubRole === 'Admin', 'people can sign in again after everyone was signed out');
    let n429 = 0; for (let i = 0; i < 40; i++) { const x = await fetch(h.base + '/api/similar', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'x', text: 'short' }) }); if (x.status === 429) n429++; }
    ok(n429 > 0, 'the similarity search is rate limited');
  }

  const kk = (await h.call('POST', '/api/admin/users', { name: 'Key Person', perms: { add: true } })).json.key;
  ok((await fetch(h.base + '/api/me', { headers: { Authorization: 'Bearer ' + kk } }).then((r) => r.json())).role === 'user', 'a personal key still works while keys are allowed');
  await h.stop();
  const h2 = start({ ...env, PERSONAL_KEYS: 'false' }); await h2.ready;
  ok((await fetch(h2.base + '/api/me', { headers: { Authorization: 'Bearer ' + kk } }).then((r) => r.json())).role === 'viewer', 'with personal keys retired, a key no longer signs in');
  ok((await h2.call('GET', '/api/admin/users')).status === 200, 'and the admin key still works');
  ok(/Access is by Okta group/.test(await (await fetch(h2.base + '/request-access')).text()), 'the request page points people to Okta groups');
  await h2.stop(); idp.close();

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
