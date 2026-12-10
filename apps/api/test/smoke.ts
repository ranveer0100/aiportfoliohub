// @ts-nocheck -- end-to-end spec script; the service code below it is type-checked.
/* End-to-end checks against a real running service. Run: npm test */
import { spawn, execFileSync } from 'node:child_process';
import vm from 'node:vm'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { Engine } from '../src/engine.ts';
import * as AG from '../src/agent.ts';
import * as __bundle from '../../../packages/core/src/index.ts';
void __bundle;
const __dirname = import.meta.dirname;
const LEGACY = path.join(__dirname, '..', '..', '..', 'legacy', 'index.html');
const TOKEN = 'test-token-123';
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function start(env) {
  const dir = env.DATA_DIR;
  const port = env.PORT ? +env.PORT : 20000 + Math.floor(Math.random() * 20000);
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'src', 'server.ts')], { env: Object.assign({}, process.env, { PORT: String(port), AGENT_INTERVAL_MIN: '600' }, env), stdio: ['ignore', 'pipe', 'pipe'] });
  let out = ''; child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { out += d; });
  const base = 'http://127.0.0.1:' + port;
  const call = async (method, url, body, extra) => {
    const r = await fetch(base + url, { method, redirect: 'manual', headers: Object.assign({ 'Content-Type': 'application/json', Authorization: 'Bearer ' + TOKEN }, extra || {}), body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)) });
    const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (e) {}
    return { status: r.status, json: j, text: t, headers: r.headers };
  };
  const ready = (async () => { for (let i = 0; i < 60; i++) { try { const r = await fetch(base + '/healthz'); if (r.ok) return; } catch (e) {} await sleep(150); } throw new Error('server did not start: ' + out); })();
  return { child, base, call, ready, dir, logs: () => out, stop: () => new Promise((r) => { child.on('exit', r); child.kill('SIGTERM'); }) };
}
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'hub-'));
const eng = new Engine(LEGACY);
function draft(o) {
  return Object.assign({ name: '', problem: '', init: 'Test User', dept: 'Engineering', track: 'Fabric', biz: 'Owner', deliv: '', tag: 'Productivity', rev: 'No', outcome: 'Outcome', target: '2027-03-31', plat: '', related: '', prov: [], cons: [], doms: [] }, o);
}
/* Build a real submission with the dashboard's own logic, then diff it into a patch. */
function submit(state, d) {
  eng.load(state, new Date().toISOString().slice(0, 10)); eng.as('Test User');
  const before = eng.dump(); eng.hub.S.draft = d; eng.hub.submitDraft(); const after = eng.dump();
  const up = {};
  const col = (s) => ({ P: s.P, CAPS: s.CAPS, tools: s.REG.tools, servers: s.REG.servers, TAX: s.TAX });
  const a = col(before), b = col(after);
  Object.keys(b).forEach((c) => { b[c].forEach((x) => { const o = a[c].find((y) => y.id === x.id); if (!o || JSON.stringify(o) !== JSON.stringify(x)) (up[c] = up[c] || []).push(x); }); });
  return { up, id: after.P[0].id };
}
async function untilFindings(s, n) { for (let i = 0; i < 40; i++) { const r = await s.call('GET', '/api/agent/findings'); if (r.json && r.json.findings.length >= n) return r.json.findings; await sleep(250); } return []; }

(async () => {
  /* ---- sample data, token auth ---- */
  const s = start({ DATA_DIR: tmp(), API_TOKEN: TOKEN, SEED: 'sample' });
  await s.ready;
  ok((await s.call('GET', '/healthz')).status === 200, 'health check answers without sign-in');
  let r = await fetch(s.base + '/'); const anon = await r.text(); ok(r.status === 200 && /window\.__ME__=\{"role":"viewer"/.test(anon), 'anyone can open the dashboard without signing in (read-only viewer)');
  r = await fetch(s.base + '/api/state'); ok(r.status === 200, 'anyone can read state without a key');
  r = await fetch(s.base + '/submit', { redirect: 'manual' }); ok(r.status === 302 && r.headers.get('location') === '/#intake', '/submit now goes to the Submit page inside the Hub');
  r = await fetch(s.base + '/api/similar', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'x', text: 'short' }) }); ok(r.status === 200 && (await r.json()).ready === false, 'the similarity search answers for anyone and ignores very short text');
  r = await fetch(s.base + '/leadership', { redirect: 'manual' }); ok(r.status === 302 && r.headers.get('location') === '/', '/leadership now goes to the Dashboard inside the Hub');
  r = await fetch(s.base + '/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ base: 1, up: { P: [{ id: 'AI-999', name: 'x' }] }, del: {} }) }); ok(r.status === 403, 'a viewer cannot add, edit or delete');
  r = await fetch(s.base + '/api/admin/users'); ok(r.status === 401, 'admin API refuses anonymous callers');
  r = await fetch(s.base + '/api/export'); ok(r.status === 401, 'export needs the admin key');
  r = await fetch(s.base + '/login', { method: 'POST', body: 'token=wrong', headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }); ok(r.status === 401, 'wrong key rejected');
  r = await fetch(s.base + '/login', { method: 'POST', body: 'token=' + TOKEN, headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, redirect: 'manual' });
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  ok(r.status === 302 && /hub_session=/.test(cookie) && /HttpOnly/.test(r.headers.get('set-cookie')) && /SameSite=Strict/.test(r.headers.get('set-cookie')), 'login sets an HttpOnly, SameSite=Strict session cookie');
  r = await fetch(s.base + '/', { headers: { Cookie: cookie } }); const pageHtml = await r.text();
  ok(r.status === 200 && /window\.__LIVE__=true/.test(pageHtml) && /window\.__STATE__=/.test(pageHtml) && r.headers.get('content-security-policy'), 'signed-in dashboard loads with live state and security headers');
  const st = await s.call('GET', '/api/state'); ok(st.json.state.P.length === 24 && st.json.rev >= 1, 'sample state served (24 initiatives)');

  let findings = await untilFindings(s, 1);
  ok(findings.length > 0, 'agent ran on startup and produced findings');
  ok(findings.some((f) => f.kind === 'common-capability' && /Semantic Search/.test(f.title)), 'agent found the common Semantic Search capability');
  ok(findings.some((f) => f.kind === 'untagged'), 'agent flagged untagged initiatives');
  ok(findings.some((f) => f.kind === 'domain-gap' && /Data & Ingestion/.test(f.title)), 'agent flagged the Data & Ingestion coverage gap');

  /* ---- incoming submission is triaged automatically ---- */
  let cur = (await s.call('GET', '/api/state')).json;
  const sub = submit(cur.state, draft({ name: 'Conversation archive search tool', problem: 'Compliance officers need to search conversation archives in natural language and get answers with citations from approved records.', outcome: 'Cited answers.', prov: [{ name: 'Archive search', type: 'Semantic Search (RAG)', newType: '', dom: '', reusable: 'Yes', inp: 'Query and user role', out: 'Ranked passages with citations' }] }));
  const rev0 = cur.rev;
  r = await s.call('POST', '/api/patch', { base: rev0, up: sub.up, del: {} });
  ok(r.status === 200 && r.json.rev > rev0 && r.json.state.P.some((p) => p.id === sub.id), 'new submission accepted and stored');
  {
    const html = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'leadership', 'submit.html'), 'utf8');
    const w = {}; vm.runInNewContext(html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>')), { window: w, document: undefined });
    const st1 = (await s.call('GET', '/api/state')).json;
    const sim = (await s.call('POST', '/api/similar', { name: 'Fresh idea', text: 'Plan the weekly cafeteria menu from seasonal produce availability and headcount.' })).json;
    const item = w.__submit.buildInitiative({ name: 'Cafeteria planner', problem: 'Plan menus', outcome: 'Less waste', track: 'Fabric', dept: 'Ops', init: 'A', biz: 'B', target: '2027-03-01', deps: 'Facilities data' }, sim, st1.state, '2026-11-24', null);
    r = await s.call('POST', '/api/patch', { base: st1.rev, up: { P: [item] }, del: {}, bases: {}, who: 'A' });
    ok(r.status === 200 && r.json.state.P.some((p) => p.id === item.id && p.status === 'Awaiting review'), 'an initiative submitted from the separate /submit page is accepted and stored');
    ok((await s.call('POST', '/api/patch', { base: r.json.rev, up: { P: [{ ...item, id: 'AI-9999' }] }, del: {}, bases: {}, who: 'A' })).status === 200, 'and a second one is accepted too');
    /* ---- keyword search and select-to-extend ---- */
    const ks = await s.call('POST', '/api/search', { q: 'conversation archive search' });
    ok(ks.status === 200 && Array.isArray(ks.json.hits) && ks.json.hits.length > 0 && ks.json.terms.includes('archive'), '/api/search returns keyword matches');
    ok(ks.json.hits.every((h) => h.score >= 25 && h.matched.length > 0 && !('_cb' in h)), 'search hits are scored, say what matched, and carry no creator email');
    ok((await s.call('POST', '/api/search', { q: 'zzqx' })).json.hits.length === 0, 'a query that matches nothing returns no hits');
    ok((await s.call('POST', '/api/search', { q: 'conversation archive', more: 'Payroll onboarding holidays workflow involving many unrelated words about something very different' })).json.hits.some((h) => h.matched.length > 0), 'the keyword box and the description are scored separately');
    const top = ks.json.hits[0];
    const sim2 = (await s.call('POST', '/api/similar', { name: 'Archive search for Legal', text: 'Conversation archive search with citations for the Legal department, using approved records only.' })).json;
    ok(sim2.details && Object.keys(sim2.details).length > 0 && Object.values(sim2.details).every((d) => d.id && 'problem' in d), '/api/similar returns a description for each match');
    const st2 = (await s.call('GET', '/api/state')).json;
    const ext = w.__submit.buildInitiative({ name: 'Archive search for Legal', problem: 'Legal needs the same search over its own archive.', outcome: '', track: 'Fabric', dept: 'Legal', init: 'A', biz: 'B', target: '2027-03-01', deps: '' }, sim2, st2.state, '2026-11-24', null,
      { id: top.id, name: top.name, score: top.score, mode: 'Extend', scope: 'Add the Legal archive as a source.', capabilities: 'Legal-hold filtering of results.', value: 'Legal stops running a second search tool.' });
    r = await s.call('POST', '/api/patch', { base: st2.rev, up: { P: [ext] }, del: {}, bases: {}, who: 'A' });
    const saved = r.json.state && r.json.state.P.find((x) => x.id === ext.id);
    ok(r.status === 200 && saved && saved.reuse.decision === 'Extend the existing work' && saved.reuse.ref === top.id && /Additional scope: Add the Legal archive/.test(saved.reuse.why) && saved.reuse.value && saved.status === 'Awaiting review', 'an extension chosen from the search results is saved with its scope, capabilities and value');
    const bad = { ...ext, id: 'AI-9998', reuse: { ...ext.reuse, scope: '<script>1</script>' } };
    ok((await s.call('POST', '/api/patch', { base: r.json.rev, up: { P: [bad] }, del: {}, bases: {}, who: 'A' })).status === 400, 'script text in the declared scope is rejected');
  }
  let p = null; for (let i = 0; i < 30 && !(p && p.agent); i++) { await sleep(300); p = (await s.call('GET', '/api/state')).json.state.P.find((x) => x.id === sub.id); }
  ok(p && p.agent && /reuse|merge/i.test(p.agent.recommendation), 'agent triaged it: ' + (p && p.agent && p.agent.recommendation));
  ok(p && p.log.some((l) => l[1] === 'Portfolio agent'), 'agent recorded its triage in the decision log');
  ok(p && p.scan && p.scan.scanned >= 24, 'agent saved a fresh scan with the submission');
  findings = (await s.call('GET', '/api/agent/findings')).json.findings;
  ok(findings.some((f) => f.kind === 'submission' && f.refs.includes(sub.id) && f.status === 'open'), 'submission appears as an open finding for the board');

  /* ---- registry tracking ---- */
  cur = (await s.call('GET', '/api/state')).json;
  const tool = { id: 'T1', name: 'search_conversations', capId: 'C2', domains: ['Knowledge Core'], serverId: '', owner: 'Search team', version: '0.1.0', by: 'Direct registration', extendedBy: [], direct: true, state: 'Declared', checks: [false, false, false], desc: 'Search archived conversations in natural language.', inp: 'query', out: 'passages', ent: 'Per-user entitlements', client: 'Both', at: '2020-01-01' };
  await s.call('POST', '/api/patch', { base: cur.rev, up: { tools: [tool] }, del: {} });
  await sleep(2500);
  findings = (await s.call('GET', '/api/agent/findings')).json.findings;
  ok(findings.some((f) => f.kind === 'tool-stale' && f.refs.includes('T1')), 'agent flagged a tool stuck in Declared');
  ok(findings.some((f) => f.kind === 'tool-no-server' && f.refs.includes('T1')), 'agent flagged a tool with no server');
  ok(findings.some((f) => f.kind === 'server-incomplete'), 'agent flagged MCP servers with missing details');
  ok(findings.some((f) => f.kind === 'published-no-tool'), 'agent flagged published capabilities without a tool');
  /* fix the cause and the finding closes itself */
  cur = (await s.call('GET', '/api/state')).json;
  const t1 = cur.state.REG.tools.find((x) => x.id === 'T1'); t1.serverId = 'S1';
  await s.call('POST', '/api/patch', { base: cur.rev, up: { tools: [t1] }, del: {} }); await sleep(2500);
  findings = (await s.call('GET', '/api/agent/findings')).json.findings;
  ok(findings.find((f) => f.kind === 'tool-no-server' && f.refs.includes('T1')).status === 'resolved', 'finding closed by itself once the server was set');

  /* ---- acknowledge ---- */
  const f0 = findings.find((f) => f.status === 'open');
  r = await s.call('POST', '/api/agent/findings/' + f0.id + '/ack', {}); ok(r.status === 200, 'acknowledge accepted');
  ok((await s.call('GET', '/api/agent/findings')).json.findings.find((f) => f.id === f0.id).status === 'acknowledged', 'finding shows as acknowledged');

  /* ---- conflicts keep the agent notes and the log ---- */
  cur = (await s.call('GET', '/api/state')).json;
  const item = JSON.parse(JSON.stringify(cur.state.P.find((x) => x.id === sub.id))); item._rev = 1; item.name = 'Renamed by another user';
  r = await s.call('POST', '/api/patch', { base: 1, up: { P: [item] }, del: {} });
  const after = r.json.state.P.find((x) => x.id === sub.id);
  ok(r.json.conflicts >= 1 && after.name === 'Renamed by another user' && after.agent && after.agent.recommendation, 'conflict: client edit kept, agent notes kept (' + r.json.conflicts + ' conflict)');

  /* ---- validation ---- */
  r = await s.call('POST', '/api/patch', '{"up":{"P":[{"id":"AI-999","__proto__":{"x":1}}]},"del":{}}'); ok(r.status === 400, 'prototype keys rejected');
  r = await s.call('POST', '/api/patch', { base: 1, up: {}, del: { CAPS: ['C1'] } }); ok(r.status === 400, 'deleting capabilities is refused');
  r = await s.call('POST', '/api/patch', { up: { P: [{ id: 'bad' }] } }); ok(r.status === 400, 'bad initiative id refused');
  r = await fetch(s.base + '/api/patch', { method: 'POST', headers: { Authorization: 'Bearer ' + TOKEN, 'Content-Type': 'text/plain' }, body: '{}' }); ok(r.status === 415, 'non-JSON writes refused');

  /* ---- persistence across restart ---- */
  const revBefore = (await s.call('GET', '/api/state')).json.rev; const dir = s.dir;
  await s.stop();
  const s2 = start({ DATA_DIR: dir, API_TOKEN: TOKEN, SEED: 'sample' }); await s2.ready;
  const st2 = (await s2.call('GET', '/api/state')).json;
  ok(st2.rev >= revBefore && st2.state.P.some((x) => x.id === sub.id) && st2.state.REG.tools.some((x) => x.id === 'T1'), 'data survives a restart');
  ok(fs.existsSync(path.join(dir, 'backups')) && fs.readdirSync(path.join(dir, 'backups')).length >= 1, 'a backup file was written');
  ok(fs.existsSync(path.join(dir, 'hub.db')) && !fs.existsSync(path.join(dir, 'state.json')), 'data is stored in a SQLite file');

  /* ---- admin-assigned Add / Edit / Delete ---- */
  const asUser = (key) => (m, u, b) => s2.call(m, u, b, { Authorization: 'Bearer ' + key });
  r = await s2.call('POST', '/api/admin/users', { name: 'Asha Rao', perms: { add: true } });
  const ukey = r.json && r.json.key, uid = r.json && r.json.user.id;
  ok(r.status === 200 && /^hk_/.test(ukey) && r.json.user.perms.add && !r.json.user.perms.edit, 'admin creates a key with Add only');
  r = await s2.call('GET', '/api/admin/users'); ok(!/keyHash|hk_/.test(r.text) && r.json.users.length === 1, 'the user list never exposes keys or hashes');
  const U = asUser(ukey); const rv = (await s2.call('GET', '/api/state')).json.rev;
  let d99rev; const dec = (v) => ({ base: rv, up: { decisions: [{ id: 'D-99', title: v, _rev: d99rev }] }, del: {} });
  r = await U('POST', '/api/patch', dec('first')); ok(r.status === 200, 'a user with Add can add a new item');
  d99rev = (await s2.call('GET', '/api/state')).json.state.REG.decisions.find((x) => x.id === 'D-99')._rev;
  r = await U('POST', '/api/patch', dec('changed')); ok(r.status === 403 && /edit/.test(r.json.message), 'a user without Edit cannot change an existing item');
  r = await U('POST', '/api/patch', { base: rv, up: {}, del: { decisions: ['D-99'] } }); ok(r.status === 403, 'a user without Delete cannot delete');
  r = await U('POST', '/api/agent/run', {}); ok(r.status === 403, 'a user without Edit cannot trigger the agent');
  r = await U('GET', '/api/admin/users'); ok(r.status === 403, 'a keyed user cannot open the admin API');
  r = await s2.call('POST', '/api/admin/users/' + uid, { perms: { add: true, edit: true, delete: false } });
  r = await U('POST', '/api/patch', dec('changed')); ok(r.status === 200, 'after the admin grants Edit, the same user can edit');
  const staleRev = d99rev; d99rev = r.json.state.REG.decisions.find((x) => x.id === 'D-99')._rev;
  r = await s2.call('POST', '/api/patch', { base: rv, up: { decisions: [{ id: 'D-99', title: 'saved by someone on an old copy', _rev: staleRev }] }, del: {} });
  ok(r.status === 409 && r.json.error === 'conflict' && /Reload/.test(r.json.message) && r.json.items[0].id === 'D-99', 'a save based on an old copy of an item is rejected with 409, not silently overwritten');
  ok((await s2.call('GET', '/api/state')).json.state.REG.decisions.find((x) => x.id === 'D-99').title === 'changed', 'the rejected save changed nothing');
  r = await s2.call('POST', '/api/patch', { base: rv, up: { decisions: [{ id: 'D-99', title: 'saved with the current copy', _rev: d99rev }] }, del: {} }); ok(r.status === 200, 'a save based on the current copy is accepted');
  d99rev = r.json.state.REG.decisions.find((x) => x.id === 'D-99')._rev;

  /* ---- field-level merge: different fields combine, the same field asks a person ---- */
  const D = (o) => ({ id: 'D-88', title: 't0', note: 'n0', ...o });
  r = await s2.call('POST', '/api/patch', { base: rv, up: { decisions: [D({})] }, del: {} }); const r0 = r.json.state.REG.decisions.find((x) => x.id === 'D-88')._rev;
  const orig = { ...D({}), _rev: r0 };
  r = await s2.call('POST', '/api/patch', { base: rv, up: { decisions: [{ ...orig, title: 'A edited the title' }] }, del: {} }); ok(r.status === 200, 'first person saves a change to one field');
  r = await s2.call('POST', '/api/patch', { base: rv, up: { decisions: [{ ...orig, note: 'B edited the note' }] }, del: {}, bases: { decisions: { 'D-88': orig } } });
  const m88 = r.json.state && r.json.state.REG.decisions.find((x) => x.id === 'D-88');
  ok(r.status === 200 && m88.title === 'A edited the title' && m88.note === 'B edited the note' && r.json.merged.length === 1, 'two people editing different fields of one item are combined with no message');
  r = await s2.call('POST', '/api/patch', { base: rv, up: { decisions: [{ ...orig, title: 'B wants a different title' }] }, del: {}, bases: { decisions: { 'D-88': orig } } });
  ok(r.status === 409 && r.json.items[0].fields.length === 1 && r.json.items[0].fields[0].field === 'title' && r.json.items[0].fields[0].theirs === 'A edited the title' && r.json.items[0].theirs.note === 'B edited the note', 'two people changing the same field get a 409 that names the field and both values');
  ok((await s2.call('GET', '/api/state')).json.state.REG.decisions.find((x) => x.id === 'D-88').title === 'A edited the title', 'a clash saves nothing');
  r = await s2.call('POST', '/api/patch', { base: rv, up: {}, del: {}, bases: { decisions: { 'D-88': 'nope' } } }); ok(r.status === 400, 'a malformed starting copy is refused');
  r = await U('POST', '/api/patch', { base: rv, up: {}, del: { decisions: ['D-99'] } }); ok(r.status === 403, 'Delete is still refused until it is granted');
  r = await s2.call('POST', '/api/admin/users/' + uid, { perms: { add: true, edit: true, delete: true } });
  r = await U('POST', '/api/patch', { base: rv, up: {}, del: { decisions: ['D-99'] } }); ok(r.status === 200, 'after the admin grants Delete, the user can delete');
  r = await fetch(s2.base + '/', { headers: { Authorization: 'Bearer ' + ukey } }); ok(/"role":"user","name":"Asha Rao"/.test(await r.text()), 'the page shows the signed-in person and their permissions');
  r = await s2.call('GET', '/api/admin/users'); ok(r.json.audit.some((a) => a.who === 'Asha Rao') && r.json.audit.some((a) => /Created access for Asha/.test(a.what)), 'activity log records who changed what');
  r = await s2.call('POST', '/api/admin/users/' + uid, { disabled: true }); r = await U('POST', '/api/patch', dec('x')); ok(r.status === 403, 'a disabled key is treated as read-only');
  await s2.call('POST', '/api/admin/users/' + uid, { disabled: false });

  /* ---- internal-use safeguards: health, key hygiene, review, activity chain, scripts ---- */
  r = await s2.call('GET', '/healthz'); ok(r.status === 200 && r.json.ok === true && r.json.storage === 'sqlite' && r.json.status && Array.isArray(r.json.warnings), 'healthz reports status, storage and warnings');
  r = await s2.call('GET', '/api/admin/users'); const au = r.json.users.find((x) => x.id === uid);
  ok(au.keyAgeDays === 0 && au.stale === false && au.keyAt && au.lastUsed, 'a new key shows its age, is not stale, and records when it was last used');
  ok(r.json.review && r.json.review.due === false && r.json.auditCheck.ok === true && r.json.audit.some((a) => a.hash && Array.isArray(a.ids)), 'the activity log is hash-chained, verifies, and lists the items changed');
  r = await s2.call('POST', '/api/admin/access-review', {}); ok(r.status === 200 && r.json.review.at === new Date().toISOString().slice(0, 10), 'the admin can record an access review');
  r = await U('POST', '/api/admin/access-review', {}); ok(r.status === 403, 'a keyed user cannot record an access review');
  r = await fetch(s2.base + '/api/admin/audit.csv'); ok(r.status === 401, 'the activity export needs the admin key');
  r = await s2.call('GET', '/api/admin/audit.csv'); ok(r.status === 200 && /^n,when_utc,who,what,items,hash/.test(r.text) && /Asha Rao/.test(r.text), 'the admin can download the activity log as CSV');
  const sh = (script, args, env) => { try { return { code: 0, out: execFileSync('bash', [path.join(__dirname, '..', '..', '..', 'deploy', script), ...args], { env: { ...process.env, ...env }, encoding: 'utf8' }) }; } catch (e) { return { code: e.status, out: String(e.stdout || '') + String(e.stderr || '') }; } };
  let v = sh('verify.sh', [s2.base, TOKEN]);
  ok(/PASS {2}health check reports ok/.test(v.out) && /PASS {2}a visitor without a key cannot save \(403\)/.test(v.out) && /PASS {2}the admin key works/.test(v.out) && /PASS {2}the classic dashboard loads at \/legacy/.test(v.out), 'verify.sh checks health, read access, the save block and the admin key on a live server');
  ok(v.code !== 0 && /FAIL {2}not HTTPS/.test(v.out), 'verify.sh fails a plain-HTTP address, as the shared host must use HTTPS');
  v = sh('uptime-check.sh', [s2.base], { STATE_FILE: path.join(tmp(), 'state') }); ok(v.code === 0 && /^OK/m.test(v.out), 'uptime-check.sh passes when the hub is healthy');
  v = sh('uptime-check.sh', ['http://127.0.0.1:9'], { STATE_FILE: path.join(tmp(), 'state') }); ok(v.code === 1 && /check failed/.test(v.out), 'uptime-check.sh fails when the hub cannot be reached');
  await s2.stop();
  const s3 = start({ DATA_DIR: dir, API_TOKEN: TOKEN, SEED: 'sample' }); await s3.ready;
  r = await s3.call('GET', '/api/me', undefined, { Authorization: 'Bearer ' + ukey }); ok(r.json.role === 'user' && r.json.perms.delete, 'access keys survive a restart');
  r = await s3.call('GET', '/api/me', undefined, { Authorization: 'Bearer wrong-key' }); ok(r.json.role === 'viewer', 'an unknown key is a viewer');
  await s3.stop();

  /* ---- old JSON store is imported into SQLite ---- */
  const jdir = tmp(); const j1 = start({ DATA_DIR: jdir, API_TOKEN: TOKEN, SEED: 'sample', STORE: 'json' }); await j1.ready; await j1.stop();
  ok(fs.existsSync(path.join(jdir, 'state.json')), 'JSON store still works when STORE=json');
  const j2 = start({ DATA_DIR: jdir, API_TOKEN: TOKEN, SEED: 'sample' }); await j2.ready;
  ok((await j2.call('GET', '/api/state')).json.state.P.length === 24 && fs.existsSync(path.join(jdir, 'hub.db')) && fs.existsSync(path.join(jdir, 'state.json.migrated')), 'existing JSON data is imported into SQLite on first start');
  await j2.stop();

  /* ---- built web app is served with real page URLs; legacy stays at /legacy ---- */
  const dist = tmp(); fs.mkdirSync(path.join(dist, 'assets')); fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html><title>WEBAPP</title><script type="module" src="/assets/app-abc.js"></script>'); fs.writeFileSync(path.join(dist, 'assets', 'app-abc.js'), 'console.log(1)');
  const w = start({ DATA_DIR: tmp(), API_TOKEN: TOKEN, SEED: 'sample', WEB_DIST: dist, UI: 'react' }); await w.ready;
  r = await fetch(w.base + '/'); let wt = await r.text(); const csp = r.headers.get('content-security-policy') || '';
  ok(r.status === 200 && /WEBAPP/.test(wt) && /script-src 'self'/.test(csp) && !/unsafe-inline'?;? ?(style|img|font)/.test(csp.split('script-src')[1].split(';')[0]), 'built web app is served at / with a strict script policy');
  r = await fetch(w.base + '/common'); ok(r.status === 200 && /WEBAPP/.test(await r.text()), 'page URLs fall back to the app so refresh and links work');
  r = await fetch(w.base + '/assets/app-abc.js'); ok(r.status === 200 && /immutable/.test(r.headers.get('cache-control') || '') && /javascript/.test(r.headers.get('content-type') || ''), 'built assets are served with long-lived caching');
  r = await fetch(w.base + '/assets/nope.js'); ok(r.status === 404, 'a missing asset is a 404, not the app');
  r = await fetch(w.base + '/%2e%2e/%2e%2e/src/server.ts'); ok(r.status !== 200 || !/createServer/.test(await r.text()), 'path traversal outside the web folder is refused');
  r = await fetch(w.base + '/legacy'); ok(r.status === 200 && /window\.__LIVE__=true/.test(await r.text()), 'the classic dashboard is still available at /legacy');
  r = await fetch(w.base + '/api/state'); ok(r.status === 200 && (await r.json()).state.P.length === 24, 'the API is unaffected by the web app');
  await w.stop();

  /* ---- production start: empty data, agent still works ---- */
  const e = start({ DATA_DIR: tmp(), API_TOKEN: TOKEN, SEED: 'empty' }); await e.ready;
  const es = (await e.call('GET', '/api/state')).json;
  ok(es.state.P.length === 0 && es.state.CAPS.length === 0 && es.state.REG.servers.length === 8 && Object.keys(es.state.TYPE_INFO).length === 12, 'empty start: no sample initiatives, taxonomy and 8 server efforts kept');
  const ef = await untilFindings(e, 1);
  ok(ef.filter((f) => f.kind === 'domain-gap').length === 7, 'empty start: agent reports all 7 domains as gaps');
  const first = submit(es.state, draft({ name: 'First initiative', problem: 'Analysts need faster review of recorded customer calls every single week for compliance work.', prov: [{ name: 'Call review', type: 'Document Summarization', newType: '', dom: '', reusable: 'Yes', inp: 'Call transcript', out: 'Brief with sources' }] }));
  ok(first.id === 'AI-101', 'numbering starts at AI-101 on an empty database');
  r = await e.call('POST', '/api/patch', { base: es.rev, up: first.up, del: {} }); ok(r.status === 200, 'first initiative stored on an empty database');
  await sleep(2500);
  const fp = (await e.call('GET', '/api/state')).json.state.P[0];
  ok(fp.agent && fp.agent.recommendation === 'Approve: new coverage' || fp.agent && fp.agent.recommendation === 'Approve', 'agent triaged the first initiative: ' + (fp.agent && fp.agent.recommendation));
  ok(fp.stage === 0, 'auto-approve is off by default: the board still decides');
  await e.stop();

  /* ---- optional auto-approve of clean submissions ---- */
  const a = start({ DATA_DIR: tmp(), API_TOKEN: TOKEN, SEED: 'empty', AUTO_APPROVE_CLEAN: 'true' }); await a.ready;
  const as = (await a.call('GET', '/api/state')).json;
  const c1 = submit(as.state, draft({ name: 'Clean submission', problem: 'Analysts need faster review of recorded customer calls every single week for compliance work.', prov: [{ name: 'Call review', type: 'Document Summarization', newType: '', dom: '', reusable: 'Yes', inp: 'Call transcript', out: 'Brief with sources' }] }));
  await a.call('POST', '/api/patch', { base: as.rev, up: c1.up, del: {} }); await sleep(2500);
  const ap = (await a.call('GET', '/api/state')).json.state.P[0];
  ok(ap.stage === 1 && ap.log.some((l) => /Approved to discovery/.test(l[0])), 'with AUTO_APPROVE_CLEAN a clean submission moves to Discovery (flag is off by default)');
  await a.stop();

  /* ---- MCP Pod: 1-business-day onboarding clock ---- */
  const pd = start({ DATA_DIR: tmp(), API_TOKEN: TOKEN, SEED: 'empty' }); await pd.ready;
  const ps = (await pd.call('GET', '/api/state')).json;
  ok(ps.state.REG.servers.length === 8 && ps.state.REG.servers.every((x) => x.manifest === 'Not provided'), 'pod: the 8 listed efforts start with no manifest recorded');
  const sv = { id: 'S9', name: 'Capture Mobile MCP', kind: 'Standard server', status: 'Created', owner: 'Capture Mobile team', cloud: 'Both', gateway: 'To be captured', auth: 'To be captured', tenancy: 'To be captured', product: 'Capture Mobile', manifest: 'Not provided', template: 'Draft', createdAt: '2026-10-19' };
  await pd.call('POST', '/api/patch', { base: ps.rev, up: { servers: [sv] }, del: {} });
  const pf = await untilFindings(pd, 1); await sleep(1500);
  const pf2 = (await pd.call('GET', '/api/agent/findings')).json.findings;
  ok(pf2.some((f) => f.kind === 'server-onboarding-overdue' && f.refs.includes('S9')), 'pod: agent flags a server with no tool after 1 business day');
  eng.load((await pd.call('GET', '/api/state')).json.state, '2026-10-29');
  ok(eng.hub.bizDays('2026-10-23', '2026-10-26') === 1 && eng.hub.bizDays('2026-10-26', '2026-11-02') === 5, 'pod: business days skip weekends');
  ok(/Week 1 of 4/.test(eng.hub.podInfo().text), 'pod: 29 Oct 2026 is week 1 of 4');
  ok(eng.hub.podGoals().length === 7 && eng.hub.podGoals()[1].s === 'warn', 'pod: seven goals, business goal flagged as overdue');
  await pd.stop();

  /* ---- Conduct Reporting example ---- */
  const cd = start({ DATA_DIR: tmp(), API_TOKEN: TOKEN, SEED: 'conduct' }); await cd.ready;
  const cs = (await cd.call('GET', '/api/state')).json.state;
  const cp = cs.P[0];
  ok(cs.P.length === 1 && cp.demo && cp.demo.key === 'conduct-reporting' && cp.track === 'Conduct', 'conduct seed: one worked-example initiative');
  ok(cp.prov.length === 2 && cp.prov.map((r) => r.dom).sort().join() === 'Applications,Behavior Risk', 'conduct example: tagged to Behavior Risk and Applications');
  ok(cs.REG.tools.length === 2 && cs.REG.tools.every((t) => t.serverId === cs.REG.servers.find((x) => x.name === 'Conduct Reporting').id), 'conduct example: two tools registered on the Conduct Reporting server');
  ok(cs.CAPS.every((c) => c.state === 'Declared') && cs.CAPS.length === 2, 'conduct example: capabilities are Declared, not claimed as Published');
  eng.load(cs, '2026-10-28'); const dm = eng.hub.domainsOf(eng.hub.byId(cp.id));
  ok(dm.status === 'Confirmed' && dm.primary, 'conduct example: domain mapping Confirmed (' + dm.primary + ')');
  eng.hub.setToday('2026-10-29'); eng.hub.S.sf = eng.hub.newSf();
  Object.assign(eng.hub.S.sf, { name: 'Compliance assistant MCP', product: 'Conduct', cloud: 'Both', owner: 'Conduct team', tenancy: 'Multi-tenant', client: 'Both', gateway: 'APIM (Azure)', idp: 'IdentityServer', permModel: 'Agents and groups', region: 'US', limitRate: '120 req / 60 s', toolIds: cs.REG.tools.map((t) => t.id) });
  eng.hub.createServer(); const ns = eng.hub.REG.servers.find((x) => x.name === 'Compliance assistant MCP');
  ok(ns && ns.fromTemplate && eng.hub.serverDomains(ns).length === 2, 'golden template: server created with tools from two domains');
  ok(eng.hub.manifestDraft(ns).governance.inheritedFromTemplate.length === eng.hub.GOLDEN.gov.length && eng.hub.GOLDEN.gov.length === 9 && eng.hub.manifestDraft(ns).tools.length === 2, 'golden template: governance defaults inherited, instance config lists the tools');
  ok(ns.gateway === 'APIM (Azure)' && ns.idp === 'IdentityServer' && ns.limitRate === '120 req / 60 s' && ns.limitBudget === 'To be captured' && eng.hub.manifestDraft(ns).variationPoints.limits.perUserRate === '120 req / 60 s', 'golden template: variation points and limits are captured and appear in the instance config');
  eng.hub.S.sf = eng.hub.newSf(); Object.assign(eng.hub.S.sf, { name: 'Missing gateway MCP', product: 'Conduct', cloud: 'AWS', owner: 'x', tenancy: 'Multi-tenant', client: 'Both' });
  eng.hub.createServer(); ok(!eng.hub.REG.servers.some((x) => x.name === 'Missing gateway MCP'), 'golden template: a server without gateway, identity provider, permission model and region is refused'); eng.hub.S.sf = null;
  { const f = { exposedAs: 'MCP', team: 'dl@x', purpose: 'p', classification: 'Confidential (aggregate)', scope: 'Read', llm: 'No', regions: 'US', status: 'draft', a_readOnly: 'true', a_destructive: 'false', a_idempotent: 'true', a_openWorld: '' }; const m = eng.hub.mfFromForm(f); ok(m.team === 'dl@x' && m.ann.readOnly === true && m.ann.destructive === false && m.ann.openWorld === undefined, 'tool form: manifest fields carry into the tool record'); }
  ok(eng.hub.svClock(ns).done, 'golden template: onboarding clock met when tools are chosen at creation');
  ok(eng.hub.REG.servers[0].golden === 'Proposed', 'golden template: CR&A Interaction Intelligence marked as proposed golden image only');
  const cf = await untilFindings(cd, 1);
  ok(!cf.some((f) => f.kind === 'duplicate-capability' || f.kind === 'untagged'), 'conduct example: agent raises no duplicate or untagged finding');
  /* MCP standard: decisions persist through the service */
  {
    const g0 = (await cd.call('GET', '/api/state')).json;
    const d1 = Object.assign({}, g0.state.REG.decisions.find((x) => x.id === 'D-1'), { status: 'Decided', note: 'Agreed in pod session', by: 'Tester' });
    const pr = await cd.call('POST', '/api/patch', { base: g0.rev, up: { decisions: [d1] }, del: {} });
    const g1 = (await cd.call('GET', '/api/state')).json;
    ok(pr.status === 200 && g1.state.REG.decisions.find((x) => x.id === 'D-1').note === 'Agreed in pod session', 'standard: a decision update is saved by the service');
    ok(g0.state.REG.decisions.length === 10, 'standard: ten decisions seeded (eight from the draft, two raised here)');
  }
  await cd.stop();

  /* intake framework: reuse gate and coverage (engine only) */
  {
    const e2 = new Engine(LEGACY); const H = e2.hub; e2.setFeatures({ tools: true });
    e2.load(eng.seed(), '2026-11-02'); H.addConductExample();
    const o = H.overlapCheck({ self: null, name: 'Conduct alert and policy-hit reporting', problem: 'Report alerts and policy hits by policy and queue as a table and chart', outcome: '', cons: [], rows: [{ type: 'Compliance Reporting', dom: 'Behavior Risk', name: '', inp: '', out: '' }] });
    const m = H.strongMatch(o);
    ok(m && m.kind === 'tool', 'framework: a close registered tool is detected as a strong match');
    ok(!H.reuseOk(m, { reuse: '', reuseWhy: '' }), 'framework: submission blocked with no reuse decision');
    ok(!H.reuseOk(m, { reuse: 'Build new', reuseWhy: 'too short' }), 'framework: build new needs a reason');
    ok(H.reuseOk(m, { reuse: 'Build new', reuseWhy: 'Different tenancy model and entitlement scope.' }) && H.reuseOk(m, { reuse: 'Extend the existing work', reuseWhy: '' }), 'framework: reuse, extend, or reasoned build-new all pass');
    ok(H.reuseOk(null, { reuse: '', reuseWhy: '' }), 'framework: no match needs no decision');
    const k = H.intakeStats();
    ok(k.tools === 2 && k.toolsCovered === 2, 'framework: Conduct tools count as scanned through their initiative');
    H.REG.tools.push({ id: 'T99', name: 'orphan_tool', capId: 'C1', domains: [], serverId: '', owner: 'x', version: '0.1.0', by: 'Direct registration', extendedBy: [], at: '2026-11-02' });
    ok(H.intakeStats().toolsUncovered.length === 1, 'framework: a tool with no scan record is listed as uncovered');
    ok(/Capability intake and discovery/.test(String(H.frameworkView())), 'framework: page renders');
    /* reuse and extend from search */
    const T0 = H.REG.tools[0]; H.S.act = H.newAct('use', T0.id); Object.assign(H.S.act, { team: 'Professional Archive', by: 'A Person', server: 'S1' }); H.saveAct();
    ok((T0.consumers || []).length === 1 && H.REG.servers.find((x) => x.id === 'S1').toolIds.includes(T0.id), 'reuse: recorded against the tool and added to the chosen server');
    H.S.act = H.newAct('ext', T0.id); Object.assign(H.S.act, { team: 'Cognition', by: 'B Person', change: 'short' }); H.saveAct();
    ok(!(T0.ext || []).length, 'extend: request without a real description is refused');
    H.S.act.change = 'Add an insider-threat policy filter and a user-level breakdown.'; H.saveAct();
    ok(T0.ext.length === 1 && T0.ext[0].status === 'Requested' && !T0.ext[0].resp, 'extend: request recorded as awaiting the owner');
    /* generic registry: non-MCP endpoints are not held to the MCP delivery standard */
    H.REG.servers.push({ id: 'S77', name: 'Billing API', kind: 'New endpoint', status: 'Not converged', owner: 'x', cloud: 'To be captured', gateway: 'To be captured', auth: 'To be captured', tenancy: 'To be captured', product: 'x', manifest: 'Not provided', template: 'Not started', createdAt: '2026-10-01', exposedAs: 'API' });
    const gd = { state: e2.dump(), rev: 1, agent: { findings: [], nextId: 1 } };
    AG.run(e2, gd, { REG_DAYS: 14, STALE_DAYS: 30, AUTO_APPROVE_CLEAN: false, TELEMETRY_CONNECTED: false }, '2026-11-02');
    ok(!gd.agent.findings.some((f) => f.refs.includes('S77') || f.key === 'onboard:S77'), 'generic registry: a non-MCP server record gets no MCP onboarding or manifest finding');
    ok(H.xpOf({}) === 'MCP' && H.xpOf({ exposedAs: 'API' }) === 'API', 'generic registry: entries without a kind default to MCP');
  }

  /* MCP standard: checklist, manifest, approval and drift (engine only) */
  {
    const e3 = new Engine(LEGACY); const H = e3.hub; e3.setFeatures({ tools: true });
    e3.load(eng.seed(), '2026-11-02'); H.addConductExample();
    const cra = H.REG.servers[0], cc = H.confCount(cra);
    ok(H.CONF.length === 49 && cc.counts.Met === 24 && cc.counts.Gap === 17 && cc.closed === 25, 'standard: CR&A seeded from the draft (49 checks, 24 Met, 17 Gap)');
    ok(cc.gateOpen === 8 && H.GA_GATE.length === 8, 'standard: all eight proposed GA gate items are open for CR&A');
    ok(H.confCount(H.REG.servers[1]).counts['Not assessed'] === 49, 'standard: other products start as Not assessed');
    H.confSet('S2', 'ID-1', 'Met'); ok(H.confOf(H.REG.servers[1], 'ID-1').st === 'Met' && H.confOf(H.REG.servers[1], 'ID-2').st === 'Not assessed', 'standard: a status can be recorded for another product');
    const t = H.REG.tools[0];
    ok(H.approvalPath(t) === 'Not set', 'standard: approval path is not set before classification');
    Object.assign(t, { desc: 'd', inp: 'query', out: 'table' }); t.mf = { team: 'x', purpose: 'p', regions: 'US', classification: 'Confidential (aggregate)', scope: 'Read', llm: 'No', status: 'staging', ann: { readOnly: true, destructive: false, idempotent: true, openWorld: false } };
    ok(H.mfMissing(t).length === 0 && H.approvalPath(t) === 'Light', 'standard: complete manifest, aggregate read tool is Light path');
    t.mf.classification = 'Confidential: communications content'; ok(H.approvalPath(t) === 'Heavy', 'standard: communications content is Heavy path');
    t.mf.classification = 'Confidential'; ok(H.approvalPath(t) === 'To be confirmed', 'standard: plain Confidential is left for Infosec (the draft does not assign it)');
    t.mf.classification = 'Confidential (aggregate)'; t.mf.scope = 'Read/Write'; ok(H.approvalPath(t) === 'Heavy', 'standard: any write scope is Heavy path');
    t.mf.scope = 'Read'; t.mf.appr = { toolHash: H.toolHash(t), descHash: H.descHash(t), by: 'x', at: '2026-11-02', path: 'Light' };
    ok(H.mfDrift(t).state === 'Approved', 'standard: approved manifest shows as approved');
    t.desc = 'a different model-facing description'; ok(H.mfDrift(t).changed && /Description/.test(H.mfDrift(t).state), 'standard: a changed description is flagged as drift');
    ok(H.lintTool('get_calls', '').length > 0 && H.lintTool('find_topic_calls', 'date_from').length === 0 && H.lintTool('find_calls', 'tenant_id').length > 0, 'standard: naming and identity-argument lint');
    const gd = { state: e3.dump(), rev: 1, agent: { findings: [], nextId: 1 } };
    AG.run(e3, gd, { REG_DAYS: 14, STALE_DAYS: 30, AUTO_APPROVE_CLEAN: false, TELEMETRY_CONNECTED: false }, '2026-11-02');
    ok(gd.agent.findings.some((f) => f.kind === 'tool-drift' && f.refs.includes(t.id)) && gd.agent.findings.some((f) => f.kind === 'manifest-incomplete'), 'standard: agent raises drift and incomplete-manifest findings');
  }

  /* generic flow: several exposures per capability, common capabilities inferred from tracks */
  {
    const e4 = new Engine(LEGACY); const H = e4.hub; e4.setFeatures({ tools: true });
    e4.load(eng.seed(), '2026-11-02'); H.addConductExample();
    const base = H.P.find((x) => /Conduct Reporting MCP/.test(x.name)), cap = H.REG.tools[0].capId;
    ok(H.commonByTrack().every((r) => r.nTracks < 2), 'common: one track alone is not common');
    const twin = JSON.parse(JSON.stringify(base)); twin.id = 'AI-299'; twin.n = 299; twin.track = 'Cognition'; twin.name = 'Insider threat reporting'; twin.prov = base.prov.map((r) => Object.assign({}, r, { capId: null })); H.P.push(twin);
    const row = H.commonByTrack().find((r) => r.type === 'Compliance Reporting');
    ok(row && row.nTracks === 2 && row.tracks.Conduct && row.tracks.Cognition, 'common: the same type needed by two tracks is inferred as common');
    H.confirmCommon('Compliance Reporting', '');
    ok(!H.commonByTrack().find((r) => r.type === 'Compliance Reporting').confirmed, 'common: confirming needs a name');
    H.confirmCommon('Compliance Reporting', 'An Owner');
    const cr = H.commonByTrack().find((r) => r.type === 'Compliance Reporting');
    ok(cr.confirmed && cr.confirmed.by === 'An Owner' && cr.confirmed.n === 2, 'common: an owner can confirm it');
    H.S.tf = { name: 'conduct_report_api', desc: 'Report data over an API for other products to call.', capId: cap, type: '', newType: '', dom: '', capName: '', server: '', newServer: '', owner: 'A Person', inp: 'query', out: 'table', ent: '', client: '', version: '0.1.0', err: false, reuseWhy: 'Different consumers need a plain API, not an AI client.', exposedAs: 'API' };
    H.registerTool();
    ok(H.toolsFor(cap).length === 2 && H.toolsFor(cap).some((t) => H.xpOf(t) === 'API') && H.toolsFor(cap).some((t) => H.xpOf(t) === 'MCP'), 'exposures: one capability can be exposed as MCP and as an API');
    H.S.tf = { name: 'conduct_report_api_two', desc: 'A second API for the same capability.', capId: cap, type: '', newType: '', dom: '', capName: '', server: '', newServer: '', owner: 'A Person', inp: 'query', out: 'table', ent: '', client: '', version: '0.1.0', err: false, reuseWhy: 'Trying a duplicate on purpose, long enough.', exposedAs: 'API' };
    H.registerTool();
    ok(H.toolsFor(cap).length === 2, 'exposures: a second exposure of the same kind for one capability is refused');
    const gd = { state: e4.dump(), rev: 1, agent: { findings: [], nextId: 1 } };
    AG.run(e4, gd, { REG_DAYS: 14, STALE_DAYS: 30, AUTO_APPROVE_CLEAN: false, TELEMETRY_CONNECTED: false }, '2026-11-02');
    const cf = gd.agent.findings.find((f) => f.kind === 'common-capability' && /Compliance Reporting/.test(f.title));
    ok(cf && /track/.test(cf.title) && /exposed as/i.test(cf.detail) && !/MCP tool/.test(cf.detail), 'common: the agent names tracks and exposures, not just MCP');
  }

  /* ---- board decisions: Teams and Jira work as dummies until connected, and for real when configured ---- */
  {
    const http = await import('node:http');
    const dec = (q, who, b) => fetch(q.base + '/api/integrations/decision', { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { Authorization: 'Bearer ' + who } : {}) }, body: JSON.stringify(b) });
    /* 1. nothing connected: the flow works and records what it would have sent */
    const d1 = tmp(); const q = start({ DATA_DIR: d1, API_TOKEN: TOKEN, SEED: 'sample' }); await q.ready;
    ok((await dec(q, '', { id: 'AI-101', decision: 'approve' })).status === 403, 'a visitor cannot record a board decision');
    let r1 = await dec(q, TOKEN, { id: 'AI-101', decision: 'nonsense' }); ok(r1.status === 400, 'an unknown decision is refused');
    r1 = await dec(q, TOKEN, { id: '<b>', decision: 'approve' }); ok(r1.status === 400, 'a bad id is refused');
    r1 = await dec(q, TOKEN, { id: 'AI-130', decision: 'extend', name: 'Legal router', by: 'Pat Doe', parent: 'AI-101' }); const j1 = await r1.json();
    ok(r1.status === 200 && j1.teams.state === 'not connected' && j1.jira.state === 'not connected', 'with nothing connected a decision is recorded as a dummy for both Teams and Jira');
    r1 = await dec(q, TOKEN, { id: 'AI-130', decision: 'changes', name: 'Legal router', comment: 'Please add the owner', by: 'Pat Doe' }); const j1b = await r1.json();
    ok(r1.status === 200 && j1b.teams.state === 'not connected' && !j1b.jira, 'returning an initiative notifies Teams but does not create a ticket');
    r1 = await dec(q, TOKEN, { id: 'AI-130', decision: 'approve', name: 'Legal router', hasJira: true }); ok(!(await r1.json()).jira, 'no second ticket when the initiative already has one');
    const au = (await q.call('GET', '/api/admin/users')).json;
    ok(au.integrations.teams === false && au.integrations.jira === false, 'the Access page data says neither is connected');
    ok(au.outbox.length >= 4 && au.outbox.every((o) => o.state === 'not connected') && au.outbox.some((o) => /approved to extend/.test(o.text) && /AI-101/.test(o.text)), 'the outbox shows what would have been sent');
    ok(/Board decision extend on AI-130/.test(JSON.stringify(au.audit)), 'a board decision is in the activity log');
    const rv = await q.call('POST', '/api/admin/users', { name: 'Viewer Vic', perms: { add: true } }); const vk = rv.json.key;
    ok((await dec(q, vk, { id: 'AI-130', decision: 'approve' })).status === 403, 'a key without Edit cannot record a board decision');
    await q.stop();
    /* 2. connected: Teams gets the message and Jira creates the issue */
    const teamsGot = [], jiraGot = [];
    const hook = http.createServer((rq, rs) => { let b = ''; rq.on('data', (c) => { b += c; }); rq.on('end', () => { teamsGot.push(b); rs.end('ok'); }); });
    const jira = http.createServer((rq, rs) => { let b = ''; rq.on('data', (c) => { b += c; }); rq.on('end', () => { jiraGot.push({ url: rq.url, auth: rq.headers.authorization, body: b }); rs.setHeader('content-type', 'application/json'); if (/FAILME/.test(b)) { rs.statusCode = 401; return rs.end('{}'); } rs.statusCode = 201; rs.end(JSON.stringify({ id: '1', key: 'AI-' + (40 + jiraGot.length) })); }); });
    await new Promise((r) => hook.listen(0, '127.0.0.1', r)); await new Promise((r) => jira.listen(0, '127.0.0.1', r));
    const q2 = start({ DATA_DIR: tmp(), API_TOKEN: TOKEN, SEED: 'sample', WEBHOOK_URL: 'http://127.0.0.1:' + hook.address().port, PUBLIC_URL: 'https://hub.test', JIRA_BASE_URL: 'http://127.0.0.1:' + jira.address().port, JIRA_PROJECT: 'AI', JIRA_EMAIL: 'bot@example.com', JIRA_TOKEN: 'secret-token' }); await q2.ready;
    const r2 = await dec(q2, TOKEN, { id: 'AI-131', decision: 'reuse', name: 'Regional triage', by: 'Sam Lee', parent: 'AI-101' }); const j2 = await r2.json();
    ok(r2.status === 200 && j2.teams.state === 'sent' && j2.jira.state === 'sent' && /^AI-\d+$/.test(j2.jira.key) && /\/browse\/AI-/.test(j2.jira.url), 'when connected, Teams is told and a Jira issue is created');
    ok(teamsGot.length === 1 && /AI-131/.test(teamsGot[0]) && /approved to reuse/.test(teamsGot[0]) && /AI-101/.test(teamsGot[0]) && /hub\.test/.test(teamsGot[0]), 'the Teams message names the initiative, the decision and what it reuses');
    const jr = jiraGot[0]; const jb = JSON.parse(jr.body);
    ok(jr.url === '/rest/api/3/issue' && jr.auth === 'Basic ' + Buffer.from('bot@example.com:secret-token').toString('base64') && jb.fields.project.key === 'AI' && jb.fields.issuetype.name === 'Epic' && /AI-131 Regional triage/.test(jb.fields.summary), 'the Jira request has the right path, login, project, issue type and summary');
    const au2 = (await q2.call('GET', '/api/admin/users')).json;
    ok(au2.integrations.teams === true && au2.integrations.jira === true && au2.integrations.jiraProject === 'AI' && !JSON.stringify(au2).includes('secret-token'), 'the Access page data shows both connected and never exposes the Jira token');
    ok(au2.outbox.some((o) => o.channel === 'jira' && o.state === 'sent' && /^AI-\d+$/.test(o.detail)), 'the outbox records the created Jira key');
    const r3 = await dec(q2, TOKEN, { id: 'AI-132', decision: 'approve', name: 'FAILME now', by: 'x' }); const j3 = await r3.json();
    ok(r3.status === 200 && j3.teams.state === 'sent' && j3.jira.state === 'failed', 'a Jira failure is reported but does not stop the decision or the Teams message');
    const r4 = await dec(q2, TOKEN, { id: 'AI-131', decision: 'jira', name: 'Regional triage' }); const j4 = await r4.json();
    ok(r4.status === 200 && !j4.teams && j4.jira.state === 'sent', 'creating a missing ticket later does not send another Teams message');
    await q2.stop(); hook.close(); jira.close();
  }

  /* ---- access requests: anyone can ask, the admin is told, approval creates a key ---- */
  {
    const got = []; const hook = (await import('node:http')).createServer((rq, rs) => { let b = ''; rq.on('data', (d) => { b += d; }); rq.on('end', () => { got.push(b); rs.end('ok'); }); });
    await new Promise((r) => hook.listen(0, '127.0.0.1', r));
    const rd = tmp(); const q = start({ DATA_DIR: rd, API_TOKEN: TOKEN, SEED: 'sample', WEBHOOK_URL: 'http://127.0.0.1:' + hook.address().port, WEBHOOK_FORMAT: 'teams-card', PUBLIC_URL: 'https://hub.test' }); await q.ready;
    const anon = (u, b) => fetch(q.base + u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
    const good = { name: 'Ravi Menon', email: 'Ravi.Menon@example.com', team: 'Billing', reason: 'Register the billing MCP server', perms: { add: true } };
    ok((await fetch(q.base + '/request-access')).status === 200, 'the request-access page is open to anyone');
    let rr = await anon('/api/access-request', { ...good, email: 'nope' }); ok(rr.status === 400, 'an invalid email is refused');
    rr = await anon('/api/access-request', { ...good, perms: {} }); ok(rr.status === 400, 'a request with no permission chosen is refused');
    rr = await anon('/api/access-request', good); const j1 = await rr.json(); ok(rr.status === 200 && /^R-\d+$/.test(j1.id), 'anyone can request access without a key');
    rr = await anon('/api/access-request', good); ok((await rr.json()).duplicate === true, 'a second request from the same email is not duplicated');
    await sleep(600);
    ok(got.length === 1 && /AdaptiveCard/.test(got[0]) && /Ravi Menon/.test(got[0]) && /hub\.test/.test(got[0]), 'the admin is told in Teams (Adaptive Card format) with a link');
    let ar = await q.call('GET', '/api/admin/users'); ok(ar.json.requests.length === 1 && ar.json.requests[0].status === 'pending', 'the request shows on the Access page data as pending');
    ok(!JSON.stringify(ar.json.users).includes('keyHash'), 'key hashes are never returned');
    rr = await fetch(q.base + '/api/admin/users', { headers: {} }); ok(rr.status === 401, 'visitors cannot read the requests');
    const ap = await q.call('POST', '/api/admin/access-requests/' + j1.id + '/approve', { perms: { add: true, edit: true } });
    ok(ap.status === 200 && /^hk_/.test(ap.json.key) && ap.json.user.perms.edit === true && ap.json.request.status === 'approved', 'approval creates a key with the permissions the admin chose');
    ok((await q.call('POST', '/api/admin/access-requests/' + j1.id + '/approve', {})).status === 409, 'a request cannot be approved twice');
    const me = await fetch(q.base + '/api/me', { headers: { Authorization: 'Bearer ' + ap.json.key } }); const mj = await me.json(); ok(mj.name === 'Ravi Menon' && mj.perms.add && mj.perms.edit && !mj.perms.delete, 'the new key signs in with exactly those permissions');
    rr = await anon('/api/access-request', { ...good, email: 'b@example.com', name: 'Bee' }); const j2 = await rr.json();
    const rj = await q.call('POST', '/api/admin/access-requests/' + j2.id + '/reject', { note: 'Not needed' }); ok(rj.status === 200 && rj.json.request.status === 'rejected', 'a request can be rejected with a note');
    let lim = 0; for (let i = 0; i < 8; i++) { const x = await anon('/api/access-request', { ...good, email: 'x' + i + '@example.com' }); if (x.status === 429) lim++; }
    ok(lim > 0, 'repeated requests from one address are rate limited');
    ok(/Requested access/.test(JSON.stringify((await q.call('GET', '/api/admin/users')).json.audit)) && /Approved access request/.test(JSON.stringify((await q.call('GET', '/api/admin/users')).json.audit)), 'requests and decisions are in the activity log');
    await q.stop(); hook.close();
    const q2 = start({ DATA_DIR: rd, API_TOKEN: TOKEN, SEED: 'sample' }); await q2.ready;
    ok((await q2.call('GET', '/api/admin/users')).json.requests.length >= 2, 'requests survive a restart');
    await q2.stop();
  }

  /* ---- tools switch: hidden by default, admin can turn it on, it survives a restart ---- */
  {
    const td = tmp(); const t1 = start({ DATA_DIR: td, API_TOKEN: TOKEN, SEED: 'sample' }); await t1.ready;
    let m = await t1.call('GET', '/api/meta'); ok(m.json.settings && m.json.settings.showTools === false, 'MCP tools are hidden by default');
    const pg = await (await fetch(t1.base + '/')).text(); ok(/"showTools":false/.test(pg), 'the page is told that tools are hidden');
    let r = await fetch(t1.base + '/api/admin/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ showTools: true }) }); ok(r.status === 401, 'a visitor cannot change the switch');
    r = await t1.call('POST', '/api/admin/settings', { showTools: 'yes' }); ok(r.status === 400, 'only true or false is accepted');
    r = await t1.call('POST', '/api/admin/settings', { showTools: true }); ok(r.status === 200 && r.json.settings.showTools === true, 'the admin can turn tools on');
    m = await t1.call('GET', '/api/meta'); ok(m.json.settings.showTools === true, 'everyone then sees the new value');
    ok(/Turned on the MCP tools view/.test(JSON.stringify((await t1.call('GET', '/api/admin/users')).json.audit)), 'the change is in the activity log');
    await t1.stop();
    const t2 = start({ DATA_DIR: td, API_TOKEN: TOKEN, SEED: 'sample' }); await t2.ready;
    m = await t2.call('GET', '/api/meta'); ok(m.json.settings.showTools === true, 'the switch survives a restart');
    await t2.stop();
    const t3 = start({ DATA_DIR: tmp(), API_TOKEN: TOKEN, SEED: 'sample', SHOW_TOOLS: 'true' }); await t3.ready;
    ok((await t3.call('GET', '/api/meta')).json.settings.showTools === true, 'SHOW_TOOLS sets the starting value');
    await t3.stop();
  }

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
