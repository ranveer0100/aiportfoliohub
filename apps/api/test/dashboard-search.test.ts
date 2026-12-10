/* The main dashboard's Submit form: keyword search, results, and choosing an initiative to reuse or extend. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import vm from 'node:vm';
import { Engine } from '../src/engine.ts';
import { searchInitiatives } from '../src/search.ts';

const LEGACY = path.join(import.meta.dirname, '..', '..', '..', 'legacy', 'index.html');
function loaded() {
  const e = new Engine(LEGACY);
  e.load(e.seed(), '2026-11-12'); e.hub.addConductExample(); e.hub.addMcpReuseExample(); e.as('Test User');
  return e;
}
const draft = (o: any = {}) => ({ name: '', problem: '', init: 'Test User', dept: 'Engineering', track: 'Fabric', biz: 'Owner', deliv: '', tag: 'Productivity', rev: 'No', outcome: '', target: '2027-03-31', plat: '', related: '', prov: [{ name: 'Routing', type: 'Document Extraction', newType: '', dom: 'Intelligent Enrichment', reusable: 'Unsure', inp: 'Ticket text', out: 'Routed ticket' }], cons: [], doms: [], reuse: '', reuseWhy: '', kw: '', sel: '', selName: '', selScore: 0, selMode: '', selScope: '', selCaps: '', selValue: '', none: false, ...o });

test('dashboard keyword search gives the same answers as the /submit page search', () => {
  const e = loaded(), st = e.dump();
  for (const q of ['ticket triage', 'invoice extraction', 'support', 'archive search citations', 'zzqx', 'the and for']) {
    const a = e.hub.kwSearch(q), b = searchInitiatives(st, q);
    assert.equal(JSON.stringify(a.terms), JSON.stringify(b.terms), q);
    assert.equal(JSON.stringify(a.hits.map((h: any) => [h.id, h.score, [...h.matched].join()])), JSON.stringify(b.hits.map((h: any) => [h.id, h.score, h.matched.join()])), q);
  }
  assert.ok(e.hub.kwSearch('ticket triage').hits.length > 0);
});
test('results show matches with highlights and Reuse / Extend buttons, and flag a close duplicate', () => {
  const e = loaded(), h = e.hub, p = e.dump().P.find((x: any) => x.id === 'AI-101');
  h.S.draft = draft({ kw: 'ticket triage', name: p.name, problem: p.problem, prov: [] });
  const html = h.checkHtml();
  assert.match(html, /Existing initiatives/); assert.match(html, /<mark>/); assert.match(html, /data-a="selpick"[^>]*data-m="Reuse"/); assert.match(html, /data-a="selpick"[^>]*data-m="Extend"/);
  assert.match(html, /Possible duplicate/); assert.match(html, /Something very similar already exists: AI-101/); assert.match(html, /None of these fit/);
  assert.match(html, /Reuse decision needed/, 'the old reuse gate is still there until an initiative is chosen');
});
test('with nothing similar, the form says so and lets the person submit a new initiative', () => {
  const h = loaded().hub; h.S.draft = draft({ kw: 'cafeteria menu planner' });
  assert.match(h.checkHtml(), /No similar initiative found/);
  h.S.draft = draft(); assert.match(h.checkHtml(), /Type a few keywords/);
});
test('results escape text and keep highlights well-formed', () => {
  const h = loaded().hub;
  assert.equal(h.kwMark('Ticket triage for <b>support</b>', ['triage']), 'Ticket <mark>triage</mark> for &lt;b&gt;support&lt;/b&gt;');
  assert.equal(h.kwMark('a & b', ['amp']), 'a &amp; b');
  h.P.push({ ...h.P[0], id: 'AI-9001', n: 9001, name: 'Ticket <img src=x onerror=1> triage', status: 'On track', problem: 'ticket "triage" <script>1</script>' });
  h.S.draft = draft({ kw: 'ticket triage' }); const html = h.checkHtml();
  assert.ok(html.includes('AI-9001')); assert.ok(!html.includes('<img') && !html.includes('<script>'));
});
test('choosing an initiative shows the scope fields, hides the old gate, and needs the three fields to submit', () => {
  const e = loaded(), h = e.hub, before = h.P.length;
  h.S.draft = draft({ name: 'Router for Legal', problem: 'Legal needs queries routed to the right counsel quickly and with an audit trail.', kw: 'ticket triage' });
  h.selPick('AI-101', 'Extend', 88);
  assert.equal(h.S.draft.sel, 'AI-101'); assert.equal(h.S.draft.selMode, 'Extend');
  const box = h.selBoxHtml(); assert.match(box, /Additional scope/); assert.match(box, /Additional capabilities/); assert.match(box, /Incremental value/);
  assert.ok(!h.checkHtml().includes('Reuse decision needed'), 'the selection replaces the old reuse decision');
  h.submitDraft(); assert.equal(h.P.length, before, 'nothing is saved without the three fields');
  assert.ok(['selScope', 'selValue', 'selCaps'].every((k) => h.S.errs.includes(k)), 'all three are flagged');
  h.S.draft.selScope = 'Add a Legal queue and its routing rules.'; h.S.draft.selCaps = 'Legal-specific classification and escalation.'; h.S.draft.selValue = 'Legal gets a first response in hours, not days.';
  h.submitDraft(); assert.equal(h.P.length, before + 1);
  const n = h.P[0];
  assert.equal(n.status, 'Awaiting review'); assert.equal(n.stage, 0);
  assert.equal(n.reuse.decision, 'Extend the existing work'); assert.equal(n.reuse.ref, 'AI-101'); assert.equal(n.reuse.kind, 'initiative');
  assert.match(n.reuse.scope, /Legal queue/); assert.match(n.reuse.capabilities, /escalation/); assert.match(n.reuse.value, /hours, not days/); assert.match(n.reuse.why, /Additional scope: Add a Legal queue/);
  assert.ok(n.related.includes('AI-101')); assert.ok(n.deps.some((d: string) => d.startsWith('Extends ') && d.includes('AI-101')));
  assert.equal(n.outcome, 'Legal gets a first response in hours, not days.', 'outcome falls back to the incremental value');
});
test('reuse needs scope and value but not new capabilities, and is counted as reuse in the intake stats', () => {
  const e = loaded(), h = e.hub, before = h.intakeStats().reused;
  h.S.draft = draft({ name: 'Second support bot', problem: 'Support in another region wants the same triage service for its own queue.', outcome: 'Same triage.' });
  h.selPick('AI-101', 'Reuse', 90); h.S.draft.selScope = 'We will call its triage service.'; h.S.draft.selValue = 'Saves building a second classifier.';
  h.submitDraft(); assert.equal(h.P[0].reuse.decision, 'Reuse as is');
  assert.equal(h.intakeStats().reused, before + 1);
});
test('"None of these fit" falls back to the old rule: a close match needs a written reason', () => {
  const e = loaded(), h = e.hub, p = e.dump().P.find((x: any) => x.id === 'AI-101'), n0 = h.P.length;
  const row = { name: 'Routing', type: 'Ticket Classification', newType: '', dom: 'Intelligent Enrichment', reusable: 'Unsure', inp: 'Ticket text', out: 'Routed ticket' };
  h.S.draft = draft({ name: p.name + ' again', problem: p.problem, outcome: 'Same', kw: 'ticket triage', prov: [row] });
  h.selNone(); assert.equal(h.S.draft.none, true); assert.equal(h.S.draft.reuse, 'Build new');
  h.submitDraft(); assert.equal(h.P.length, n0, 'no reason, no submission'); assert.ok(h.S.errs.includes('reuse'));
  h.S.draft.reuseWhy = 'It must run on-prem, which AI-101 cannot do.'; h.submitDraft(); assert.equal(h.P.length, n0 + 1); assert.equal(h.P[0].reuse.decision, 'Build new');
});
test('clearing the selection returns to the normal form', () => {
  const h = loaded().hub; h.S.draft = draft({ name: 'x', problem: 'y'.repeat(30) }); h.selPick('AI-101', 'Reuse', 80); h.selClear();
  assert.equal(h.S.draft.sel, ''); assert.equal(h.selBoxHtml(), '');
});
test('on the dashboard the keyword box still finds a match when a long description is typed', () => {
  const h = loaded().hub;
  h.S.draft = draft({ kw: 'ticket triage', name: 'Something different', problem: 'We would like something that helps with onboarding payroll holidays and many other unrelated workflow words here.' });
  const html = h.checkHtml(); assert.match(html, /AI-101/); assert.match(html, /data-a="selpick"/);
  const a = h.kwSearchAll(['ticket triage', 'zzqx']), b = h.kwSearch('ticket triage'); assert.equal(a.hits[0].id, b.hits[0].id);
});
test('reviewers and leaders can see the declared scope, capabilities and incremental value', () => {
  const e = loaded(), h = e.hub;
  h.S.draft = draft({ name: 'Router for Legal', problem: 'Legal needs queries routed to the right counsel quickly and with an audit trail.' });
  h.selPick('AI-101', 'Extend', 88);
  h.S.draft.selScope = 'Add a Legal queue and its routing rules.'; h.S.draft.selCaps = 'Legal-specific classification and escalation.'; h.S.draft.selValue = 'Legal gets a first response in hours, not days.';
  h.submitDraft(); const n = h.P[0]; assert.equal(n.reuse.decision, 'Extend the existing work');
  const drawer = vm.runInContext("String(drawer(byId('" + n.id + "')))", e.ctx), queue = vm.runInContext('String(queueCards())', e.ctx);
  for (const html of [drawer, queue]) {
    assert.match(html, /Extends: /); assert.match(html, /data-id="AI-101"/); assert.match(html, /Additional scope/); assert.match(html, /Add a Legal queue/);
    assert.match(html, /Additional capabilities/); assert.match(html, /Legal-specific classification/); assert.match(html, /Incremental value/); assert.match(html, /hours, not days/);
  }
});
test('a build-new decision shows its reason, and the declared text is escaped', () => {
  const e = loaded(), h = e.hub;
  h.P.push({ ...h.P[0], id: 'AI-9200', n: 9200, name: 'x', status: 'Awaiting review', reuse: { decision: 'Build new', ref: 'AI-101', name: 'Support ticket auto-triage', score: 80, kind: 'initiative', why: 'Needs on-prem <b>hosting</b>' } });
  h.P.push({ ...h.P[0], id: 'AI-9201', n: 9201, name: 'y', status: 'On track', reuse: { decision: 'Reuse as is', ref: 'AI-101', name: 'n', kind: 'initiative', scope: '<script>1</script>', capabilities: '', value: 'v', why: '' } });
  const a = vm.runInContext("String(reuseBlock(byId('AI-9200')))", e.ctx), b = vm.runInContext("String(reuseBlock(byId('AI-9201')))", e.ctx);
  assert.match(a, /Why a new build/); assert.ok(a.includes('&lt;b&gt;hosting') && !a.includes('<b>hosting'));
  assert.match(b, /Reuses: /); assert.ok(!b.includes('<script>') && b.includes('&lt;script&gt;'));
  assert.equal(vm.runInContext("String(reuseBlock({reuse:{decision:'No strong match'}}))", e.ctx), '');
});
const essentials = (o: any = {}) => draft({ name: 'Router for Legal', problem: 'Legal needs queries routed to the right counsel quickly and with an audit trail.', tag: '', rev: '', outcome: '', prov: [{ name: '', type: '', newType: '', dom: '', reusable: 'Unsure', inp: '', out: '' }], ...o });

test('choosing Reuse or Extend opens the fields inside the chosen result, in place', () => {
  const h = loaded().hub;
  h.S.draft = essentials({ kw: 'ticket triage' });
  const before = h.checkHtml(); assert.ok(!before.includes('id="selbox"')); assert.match(before, /data-a="selpick"[^>]*data-m="Reuse"/);
  h.selPick('AI-101', 'Reuse', 90);
  const html = h.checkHtml(); const card = html.slice(html.indexOf('class="match" style="border:2px'), html.indexOf('id="selbox"') + 1500);
  assert.match(card, /AI-101/); assert.match(card, /Tell us what you add to AI-101/); assert.match(card, /aria-pressed="true">Reuse as is/); assert.match(card, /aria-pressed="false">Extend it/);
  assert.match(card, /data-d="selScope"/); assert.match(card, /data-d="selValue"/);
  assert.equal((html.match(/id="selbox"/g) || []).length, 1, 'one panel only');
  assert.match(html, /data-a="selpick"[^>]*data-m="Reuse"/, 'other results still offer the buttons');
});
test('Reuse works end to end with only the essentials', () => {
  const e = loaded(), h = e.hub, n0 = h.P.length;
  h.S.draft = essentials({ init: 'Test User' }); h.selPick('AI-101', 'Reuse', 90);
  h.submitDraft(); assert.equal(h.P.length, n0, 'scope and value still needed');
  assert.ok(['selScope', 'selValue'].every((k) => h.S.errs.includes(k)) && !h.S.errs.includes('selCaps'));
  assert.ok(!['tag', 'rev', 'outcome', 'prov'].some((k) => h.S.errs.includes(k)), 'the long form fields are not required');
  h.S.draft.selScope = 'We will call its triage service for Legal.'; h.S.draft.selValue = 'Saves us building a second classifier.';
  h.submitDraft(); assert.equal(h.P.length, n0 + 1); const n = h.P[0];
  assert.equal(n.reuse.decision, 'Reuse as is'); assert.equal(n.reuse.ref, 'AI-101'); assert.equal(n.status, 'Awaiting review');
  const par = e.dump().P.find((x: any) => x.id === 'AI-101');
  assert.equal(n.tag, par.tag); assert.equal(n.cap, par.cap); assert.equal(n.plat, par.plat); assert.ok(n.domTags.length >= 0);
  assert.ok(n.related.includes('AI-101'));
});
test('switching between Reuse and Extend keeps what was typed', () => {
  const h = loaded().hub; h.S.draft = essentials(); h.selPick('AI-101', 'Extend', 88);
  h.S.draft.selScope = 'Add a Legal queue and its rules.'; h.S.draft.selValue = 'Faster first response for Legal.';
  h.selMode('Reuse'); assert.equal(h.S.draft.selMode, 'Reuse'); assert.equal(h.S.draft.selScope, 'Add a Legal queue and its rules.');
  assert.match(h.checkHtml(), /Add a Legal queue and its rules\./); h.selMode('Extend'); assert.equal(h.S.draft.selMode, 'Extend');
});
test('the Submit page is two steps, and the long form shrinks once an initiative is chosen', () => {
  const h = loaded().hub; h.S.draft = essentials({ kw: 'ticket triage' });
  const full = h.intake(); assert.match(full, /Step 1 of 2/); assert.match(full, /Step 2 of 2/); assert.ok(full.indexOf('id="check"') < full.indexOf('Initiative details'));
  assert.ok(!full.includes('<details style="margin-top:12px"') && full.includes('id="d_tag"') && full.includes('id="d_outcome"'));
  h.selPick('AI-101', 'Extend', 88);
  const small = h.intake(); const at = small.indexOf('<details style="margin-top:12px"');
  assert.ok(at > 0, 'extra fields move into More details'); assert.ok(small.indexOf('id="d_tag"') > at && small.indexOf('id="d_outcome"') > at);
  for (const f of ['d_init', 'd_dept', 'd_track', 'd_biz', 'd_target']) assert.ok(small.indexOf('id="' + f + '"') < at, f + ' stays visible');
  assert.match(small, /Your request: extend AI-101/);
  h.selClear(); assert.ok(h.intake().includes('Initiative details') && !h.intake().includes('Your request:'));
});

test('the chosen initiative stays on screen even if the typed text stops matching it', () => {
  const h = loaded().hub; h.S.draft = essentials({ kw: 'ticket triage' }); h.selPick('AI-101', 'Extend', 88);
  h.S.draft.kw = 'zzqx unrelated words'; h.S.draft.name = 'Something else entirely'; h.S.draft.problem = 'A completely different cafeteria idea about menus and produce.';
  const html = h.checkHtml(); assert.match(html, /id="selbox"/); assert.match(html, /AI-101/); assert.match(html, /Selected to extend/);
  h.S.draft.kw = ''; h.S.draft.name = ''; h.S.draft.problem = ''; assert.match(h.checkHtml(), /id="selbox"/, 'even with an empty search');
});
