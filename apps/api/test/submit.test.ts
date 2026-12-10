/* Pre-submission search, dependency view and reusable-initiatives view. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import vm from 'node:vm';
import { Engine } from '../src/engine.ts';
import { similar } from '../src/similar.ts';

const ROOT = path.join(import.meta.dirname, '..', '..', '..');
const script = (f: string) => { const h = fs.readFileSync(path.join(ROOT, 'leadership', f), 'utf8'); return h.slice(h.indexOf('<script>') + 8, h.lastIndexOf('</script>')); };
const load = (f: string, key: string) => { const w: any = {}; vm.runInNewContext(script(f), { window: w, document: undefined }); return w[key]; };
function setup() { const e = new Engine(path.join(ROOT, 'legacy', 'index.html')); e.load(e.seed(), '2026-11-24'); e.hub.addConductExample(); e.hub.addMcpReuseExample(); return { e, st: e.dump() }; }

test('similar(): a near-copy of an existing initiative is a strong match', () => {
  const { e, st } = setup(); const p = st.P.find((x: any) => x.id === 'AI-101');
  const r = similar(e, st, '2026-11-24', p.name, p.problem + ' ' + p.outcome);
  assert.equal(r.ready, true); assert.ok(r.strong, 'expected a strong match'); assert.equal(r.strong.ref, 'AI-101'); assert.ok(r.strong.score >= r.gate.initiative);
});
test('similar(): text unrelated to anything is not a strong match, and short text is not searched', () => {
  const { e, st } = setup();
  const r = similar(e, st, '2026-11-24', 'Cafeteria menu planner', 'Plan the weekly cafeteria menu from seasonal produce availability and headcount.');
  assert.equal(r.ready, true); assert.equal(r.strong, null);
  assert.equal(similar(e, st, '2026-11-24', 'x', 'short').ready, false);
});
test('similar() does not change stored data', () => {
  const { e, st } = setup(); const before = JSON.stringify(st);
  similar(e, st, '2026-11-24', 'Ticket triage', 'Classify and route support tickets automatically for faster first response times.');
  assert.equal(JSON.stringify(st), before);
});
test('submit page: a strong match must be reused, extended, or explained; the record carries the decision', () => {
  const S = load('submit.html', '__submit'), { e, st } = setup(); const p = st.P.find((x: any) => x.id === 'AI-101');
  const r = similar(e, st, '2026-11-24', p.name, p.problem);
  const f = { name: 'Ticket router 2', problem: p.problem, outcome: 'Faster', track: 'Fabric', dept: 'Support', init: 'A', biz: 'B', target: '2027-03-01', deps: 'Legal sign-off\n' };
  assert.match(S.check(f, r, null, null).msg, /close match/);
  assert.match(S.check(f, r, { v: 'Build new', why: 'x' }, null).msg, /Explain why/);
  assert.equal(S.check(f, r, { v: 'Build new', why: 'It needs on-prem hosting that AI-101 cannot do.' }, null), null);
  assert.ok(S.check({ ...f, name: '' }, r, { v: 'Build new', why: 'a long enough reason here' }, null).miss.includes('name'));
  const nb = S.buildInitiative(f, r, st, '2026-11-24', { v: 'Build new', why: 'It needs on-prem hosting that AI-101 cannot do.' }, null);
  assert.equal(nb.status, 'Awaiting review'); assert.ok(/^AI-\d+$/.test(nb.id)); assert.ok(!st.P.some((x: any) => x.id === nb.id));
  assert.equal(nb.reuse.decision, 'Build new'); assert.equal(nb.reuse.ref, 'AI-101');
});
test('submit page: extending an initiative needs scope, capabilities and incremental value', () => {
  const S = load('submit.html', '__submit'), { e, st } = setup(); const p = st.P.find((x: any) => x.id === 'AI-101');
  const r = similar(e, st, '2026-11-24', p.name, p.problem);
  const f = { name: 'Router for Legal', problem: 'Route legal queries', outcome: '', track: 'Fabric', dept: 'Legal', init: 'A', biz: 'B', target: '2027-03-01', deps: '' };
  const sel = { id: 'AI-101', name: p.name, score: 88, mode: 'Extend', scope: '', capabilities: '', value: '' };
  assert.match(S.check(f, r, null, sel).msg, /additional scope/);
  assert.deepEqual([...S.check(f, r, null, sel).bad].sort(), ['s-caps', 's-scope', 's-value']);
  sel.scope = 'Add a Legal queue and its routing rules.'; sel.capabilities = 'Legal-specific classification and escalation.'; sel.value = 'Legal gets first response in hours, not days.';
  assert.equal(S.check(f, r, null, sel), null, 'outcome is optional when extending');
  const item = S.buildInitiative(f, r, st, '2026-11-24', null, sel);
  assert.equal(item.reuse.decision, 'Extend the existing work'); assert.equal(item.reuse.ref, 'AI-101'); assert.equal(item.reuse.kind, 'initiative');
  assert.match(item.reuse.why, /Additional scope: Add a Legal queue/); assert.match(item.reuse.why, /Incremental value: Legal gets/);
  assert.deepEqual([...item.related], ['AI-101']); assert.ok(item.deps.some((d: string) => d.startsWith('Extends ') && d.includes('AI-101')));
  assert.equal(item.outcome, sel.value, 'outcome falls back to the incremental value'); assert.equal(item.status, 'Awaiting review'); assert.equal(item.stage, 0);
});
test('submit page: reuse needs scope and value but not new capabilities', () => {
  const S = load('submit.html', '__submit'), { e, st } = setup();
  const f = { name: 'x', problem: 'y', outcome: '', track: 'Fabric', dept: 'D', init: 'A', biz: 'B', target: '2027-03-01', deps: '' };
  const sel = { id: 'AI-101', name: 'n', score: 90, mode: 'Reuse', scope: 'We will call its triage service.', capabilities: '', value: 'Saves us building a second classifier.' };
  assert.equal(S.check(f, null, null, sel), null);
  const item = S.buildInitiative(f, null, st, '2026-11-24', null, sel);
  assert.equal(item.reuse.decision, 'Reuse as is'); assert.ok(item.deps.some((d: string) => d.startsWith('Reuses ')));
});
test('submit page: no match means a plain new submission', () => {
  const S = load('submit.html', '__submit'), { st } = setup();
  const f = { name: 'Cafeteria', problem: 'Menus', outcome: 'Less waste', track: 'Fabric', dept: 'Ops', init: 'A', biz: 'B', target: '2027-03-01', deps: '' };
  assert.equal(S.check(f, { strong: null }, null, null), null);
  const item = S.buildInitiative(f, { strong: null, flags: [], scanned: 4, entries: 9, domains: [] }, st, '2026-11-24', null, null);
  assert.equal(item.reuse.decision, 'No strong match'); assert.equal(item.status, 'Awaiting review');
});
test('submit page: keywords are highlighted without breaking escaping', () => {
  const S = load('submit.html', '__submit');
  assert.equal(S.mark('Ticket triage for <b>support</b>', ['triage']), 'Ticket <mark>triage</mark> for &lt;b&gt;support&lt;/b&gt;');
  assert.equal(S.mark('Triaging tickets', ['triag']), '<mark>Triaging</mark> tickets');
  assert.equal(S.mark('a & b', ['amp']), 'a &amp; b');
  assert.equal(S.mark('x', []), 'x');
});
test('submit page: results merge keyword and overlap hits, best first, and escape returned text', () => {
  const S = load('submit.html', '__submit');
  const kw = { terms: ['ticket'], hits: [{ id: 'AI-1', name: 'Ticket <script>1</script> triage', score: 60, matched: ['ticket'], problem: 'p', capabilities: ['c'], domains: [] }, { id: 'AI-2', name: 'Other', score: 30, matched: [] }] };
  const ov = { ready: true, details: { 'AI-3': { id: 'AI-3', name: 'Overlap only', problem: 'q', capabilities: [], domains: [] } }, same: [{ id: 'AI-1', name: 'x', score: 82, why: 'Same domain' }], peers: [{ id: 'AI-3', name: 'Overlap only', score: 70, why: 'Peer' }], adjacent: [], wording: [] };
  const list = S.mergeResults(kw, ov);
  assert.deepEqual([...list.map((x: any) => x.id)], ['AI-1', 'AI-3', 'AI-2']); assert.equal(list[0].score, 82); assert.equal(list[0].ovScore, 82); assert.equal(list[0].kwScore, 60);
  const h = S.resultsHtml(list, { terms: ['ticket'], sel: null, strong: { ref: 'AI-1', name: 'n', score: 82 }, gate: 75 });
  assert.ok(!h.includes('<script>') && h.includes('&lt;script&gt;')); assert.match(h, /Possible duplicate/); assert.match(h, /data-a="reuse"/); assert.match(h, /data-a="extend"/);
  assert.match(h, /None of these fit/); assert.match(h, /Something very similar already exists/);
  assert.match(S.resultsHtml([], {}), /No similar initiative found/);
  const picked = S.resultsHtml(list, { terms: [], sel: { id: 'AI-1', mode: 'Extend' }, gate: 75 }); assert.match(picked, /Selected to extend/); assert.ok(!picked.includes('None of these fit'));
});
test('dependency view links initiatives and capabilities and flags concerns', () => {
  const L = load('index.html', '__lead'), { st } = setup(), dm = L.depModel(st, '2026-11-24');
  assert.ok(dm.sum.total >= 10 && dm.sum.linked >= 3 && dm.sum.external >= 3);
  const d = dm.deps.find((x: any) => x.from.id === 'AI-102'); assert.equal(d.up.id, 'AI-101'); assert.equal(d.kind, 'Initiative');
  assert.ok(dm.deps.find((x: any) => x.kind === 'External or unlinked').note.length > 0); assert.equal(dm.sum.flagged, dm.deps.filter((x: any) => x.why.length).length);
  assert.ok(L.depHtml(dm).includes('Dependencies recorded'));
  assert.ok(L.depHtml({ deps: [], top: [], sum: { total: 0, linked: 0, external: 0, flagged: 0 } }).includes('No dependencies recorded'));
});
test('dependency view: late or at-risk upstream is flagged', () => {
  const L = load('index.html', '__lead');
  const dm = L.depModel({ P: [
    { id: 'AI-1', name: 'up', status: 'At risk', stage: 2, target: '2026-09-01', fc: '2026-12-01', deps: [] },
    { id: 'AI-2', name: 'down', status: 'On track', stage: 4, target: '2026-10-01', fc: '2026-10-01', deps: ['Needs up (AI-1)'] },
  ], CAPS: [] }, '2026-11-24');
  assert.equal(dm.deps[0].why.length, 3);
});
test('reusable view lists capabilities that came from initiatives, with adoption', () => {
  const L = load('index.html', '__lead'), { st } = setup(), rm = L.reuseModel(st);
  assert.ok(rm.rows.length >= 5); const c1 = rm.rows.find((r: any) => r.cap.id === 'C1');
  assert.equal(c1.src.id, 'AI-101'); assert.ok(c1.adoption.length >= 3); assert.ok(c1.consumers.includes('AI-102'));
  assert.ok(L.reuseHtml(rm).includes('Reusable capabilities'));
});

test('leadership: reuse and extension requests list the parent, scope, capabilities and value, and escape text', () => {
  const L = load('index.html', '__lead');
  const st: any = { P: [
    { id: 'AI-1', name: 'Parent', status: 'On track' },
    { id: 'AI-2', name: 'Child <b>x</b>', track: 'Fabric', status: 'Awaiting review', reuse: { decision: 'Extend the existing work', kind: 'initiative', ref: 'AI-1', name: 'Parent', scope: 'More <i>scope</i>', capabilities: 'cap', value: 'val' } },
    { id: 'AI-3', name: 'Other', status: 'Awaiting review', reuse: { decision: 'Build new', ref: 'AI-1' } },
    { id: 'AI-4', name: 'Merged', status: 'Merged', reuse: { decision: 'Reuse as is', kind: 'initiative', ref: 'AI-1' } },
  ] };
  const rq = L.reqModel(st); assert.equal(rq.sum.total, 1); assert.equal(rq.sum.extend, 1); assert.equal(rq.rows[0].parent.id, 'AI-1');
  const h = L.reqHtml(rq); assert.match(h, /Reuse and extension requests/); assert.ok(!h.includes('<b>x</b>') && !h.includes('<i>') && h.includes('&lt;i&gt;scope'));
  assert.match(L.reqHtml({ rows: [], sum: {} }), /No initiative has been submitted/);
});
