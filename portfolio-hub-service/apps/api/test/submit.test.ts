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
test('submit page: strong match needs a decision, build-new needs a reason, then the record carries the decision', () => {
  const S = load('submit.html', '__submit'), { e, st } = setup(); const p = st.P.find((x: any) => x.id === 'AI-101');
  const r = similar(e, st, '2026-11-24', p.name, p.problem);
  const f = { name: 'Ticket router 2', problem: p.problem, outcome: 'Faster', track: 'Fabric', dept: 'Support', init: 'A', biz: 'B', target: '2027-03-01', deps: 'Legal sign-off\n' };
  assert.match(S.check(f, r, null).msg, /close match/);
  assert.match(S.check(f, r, { v: 'Build new', why: 'x' }).msg, /Explain why/);
  assert.equal(S.check(f, r, { v: 'Extend' }), null);
  assert.ok(S.check({ ...f, name: '' }, r, { v: 'Extend' }).miss.includes('name'));
  const item = S.buildInitiative(f, r, st, '2026-11-24', { v: 'Extend' });
  assert.equal(item.status, 'Awaiting review'); assert.ok(/^AI-\d+$/.test(item.id)); assert.ok(!st.P.some((x: any) => x.id === item.id));
  assert.equal(item.reuse.decision, 'Extend'); assert.equal(item.reuse.ref, 'AI-101');
  assert.ok(item.deps.includes('Legal sign-off') && item.deps.some((d: string) => d.includes('AI-101')));
});
test('submit page escapes returned text', () => {
  const S = load('submit.html', '__submit');
  const h = S.simHtml({ ready: true, suggestion: {}, strong: { ref: 'X', name: '<script>1</script>', score: 90 }, same: [], peers: [], adjacent: [], wording: [], caps: [], registry: [], gate: { initiative: 75, tool: 60 }, scanned: 1, entries: 1, tools: 1 }, null);
  assert.ok(!h.includes('<script>') && h.includes('&lt;script&gt;'));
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
