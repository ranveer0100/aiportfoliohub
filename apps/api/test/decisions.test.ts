/* Board decisions on the Review queue: buttons that match the request, links back to the parent, merging, and sending work back. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import vm from 'node:vm';
import { Engine } from '../src/engine.ts';

const LEGACY = path.join(import.meta.dirname, '..', '..', '..', 'legacy', 'index.html');
function loaded() { const e = new Engine(LEGACY); e.load(e.seed(), '2026-12-02'); e.as('Reviewer Rae'); return e; }
const run = (e: any, code: string) => vm.runInContext(code, e.ctx);
const add = (e: any, o: any) => run(e, 'P.push(Object.assign({}, P[0], ' + JSON.stringify({ stage: 0, status: 'Awaiting review', flags: [], risks: [], deps: [], related: [], jira: null, log: [], reuse: { decision: 'No strong match' }, ...o }) + '))');
const card = (e: any, id: string) => { const q = run(e, 'String(queueCards())'); const parts = q.split('<div class="block qcard">'); return parts.find((x: string) => x.includes(id + ' · ')) || ''; };
const buttons = (html: string) => [...html.matchAll(/data-a="(decide|chgopen)"[^>]*?(?:data-k="(\w+)")?>([^<]+)</g)].map((m) => m[3]);
const P = (e: any, id: string) => JSON.parse(run(e, "JSON.stringify(byId('" + id + "'))"));

test('the buttons match what was asked for', () => {
  const e = loaded();
  add(e, { id: 'AI-9501', n: 9501, name: 'Brand new idea', init: 'Pat Doe' });
  add(e, { id: 'AI-9502', n: 9502, name: 'Legal router', init: 'Pat Doe', reuse: { decision: 'Extend the existing work', ref: 'AI-101', name: 'Support ticket auto-triage', kind: 'initiative', scope: 'Add a Legal queue', capabilities: 'Escalation', value: 'Faster' } });
  add(e, { id: 'AI-9503', n: 9503, name: 'Regional triage', init: 'Pat Doe', reuse: { decision: 'Reuse as is', ref: 'AI-101', name: 'Support ticket auto-triage', kind: 'initiative', scope: 'Call its service', value: 'No rebuild' } });
  assert.deepEqual(buttons(card(e, 'AI-9501')), ['Approve to discovery', 'Request changes']);
  assert.deepEqual(buttons(card(e, 'AI-9502')), ['Approve extension of AI-101', 'Request changes']);
  assert.deepEqual(buttons(card(e, 'AI-9503')), ['Approve reuse of AI-101', 'Request changes']);
  assert.match(card(e, 'AI-9502'), /asks to extend <b>AI-101<\/b>/); assert.match(card(e, 'AI-9502'), /Additional scope/);
  add(e, { id: 'AI-9504', n: 9504, name: 'Same again', init: 'Pat Doe', reuse: { decision: 'Extend the existing work', ref: 'AI-101', name: 'x', kind: 'initiative' }, flags: [{ t: 'dup', ref: 'AI-101', score: 90, d: 'open', why: 'same' }] });
  assert.deepEqual(buttons(card(e, 'AI-9504')), ['Approve extension of AI-101', 'Merge into AI-101', 'Request changes'], 'a real duplicate can still be merged');
});
test('approving an extension or reuse moves it on, links it to the parent, and is shown there', () => {
  const e = loaded();
  add(e, { id: 'AI-9502', n: 9502, name: 'Legal router', init: 'Pat Doe', reuse: { decision: 'Extend the existing work', ref: 'AI-101', name: 'Support ticket auto-triage', kind: 'initiative', scope: 'Add a Legal queue and its rules', capabilities: 'Escalation', value: 'Faster' } });
  add(e, { id: 'AI-9503', n: 9503, name: 'Regional triage', init: 'Pat Doe', reuse: { decision: 'Reuse as is', ref: 'AI-101', name: 'Support ticket auto-triage', kind: 'initiative', scope: 'Call its service', value: 'No rebuild' } });
  assert.equal(JSON.stringify(run(e, 'buildersOn(byId("AI-101")).map(p=>p.id)')), JSON.stringify(['AI-9502', 'AI-9503']), 'requests already show on the parent, still waiting');
  run(e, "decide('AI-9502','extend')"); run(e, "decide('AI-9503','reuse')");
  const a = P(e, 'AI-9502'), b = P(e, 'AI-9503');
  assert.equal(a.status, 'On track'); assert.equal(a.stage, 1); assert.match(a.log[0][0], /Approved extension of AI-101/); assert.equal(a.log[0][1], 'Reviewer Rae');
  assert.equal(b.status, 'On track'); assert.match(b.log[0][0], /Approved reuse of AI-101/);
  const drawer = run(e, "String(drawer(byId('AI-101')))"); assert.match(drawer, /Built on this initiative/); assert.match(drawer, /Extends<\/span>[\s\S]*AI-9502 Legal router/); assert.match(drawer, /Reuses<\/span>[\s\S]*AI-9503 Regional triage/); assert.match(drawer, /Add a Legal queue and its rules/);
  const rows = run(e, 'String(homeRows())'); const at = rows.indexOf('data-id="AI-101"'); const row = rows.slice(at, rows.indexOf('</tr>', at));
  assert.match(row, /Extended by: <button[^>]*>AI-9502</); assert.match(row, /Reused by: <button[^>]*>AI-9503</);
  assert.ok(!run(e, 'String(queueCards())').includes('AI-9502 · '), 'decided items leave the queue');
});
test('the messages do not claim things that are not wired up', () => {
  const e = loaded(); add(e, { id: 'AI-9501', n: 9501, name: 'x', init: 'Pat' });
  run(e, "decide('AI-9501','approve')");
  const ev = JSON.parse(run(e, 'JSON.stringify(EVENTS.slice(0,3).map(x=>x[1]))')).join(' ');
  assert.ok(!/notified/i.test(ev) && !/Jira ticket will be created/i.test(ev), ev);
  assert.ok(P(e, 'AI-9501').jira, 'on its own, the page still simulates a Jira key');
});
test('sending work back needs a comment, shows it to the submitter, and takes it out of the queue', () => {
  const e = loaded(); add(e, { id: 'AI-9501', n: 9501, name: 'Needs work', init: 'Pat Doe' });
  assert.match(card(e, 'AI-9501'), /data-a="chgopen"/);
  run(e, "S.chg='AI-9501';S.chgText=''"); let c = card(e, 'AI-9501'); assert.match(c, /What should Pat Doe change\?/); assert.match(c, /data-a="chgsend"/); assert.ok(!c.includes('data-k="approve"'), 'the decision buttons give way to the comment box');
  run(e, "S.chgErr=true"); assert.match(card(e, 'AI-9501'), /Add a short comment/);
  run(e, "decide('AI-9501','changes','Please name a business owner and a target date.')");
  const p = P(e, 'AI-9501'); assert.equal(p.status, 'Returned'); assert.equal(p.changes.comment, 'Please name a business owner and a target date.'); assert.equal(p.changes.by, 'Reviewer Rae'); assert.match(p.log[0][0], /Returned for changes: Please name/);
  assert.ok(!run(e, 'String(queueCards())').includes('AI-9501 · '));
  const d = run(e, "String(changesBlock(byId('AI-9501')))"); assert.match(d, /Changes requested/); assert.match(d, /Please name a business owner/); assert.match(d, /Asked by Reviewer Rae/); assert.match(d, /data-a="resubmit"/);
  assert.equal(run(e, "String(changesBlock({status:'On track'}))"), '');
  run(e, "S.f=emptyF();S.f.status='Returned'"); assert.ok(run(e, 'homeList().some(p=>p.id==="AI-9501")'), 'Returned shows on the Dashboard and can be filtered');
});
test('resubmitting keeps the same ID, clears the request and goes back to the queue', () => {
  const e = loaded(); const h = e.hub;
  run(e, 'sampleDraft()'); run(e, "S.draft.init='Pat Doe';S.draft.reuse='Build new';S.draft.reuseWhy='A different supplier format needs its own pipeline.'"); const n0 = h.P.length; h.submitDraft(); assert.equal(h.P.length, n0 + 1, 'the example submits'); const id = h.P[0].id; const n = h.P.length;
  const stubs = h.CAPS.filter((c: any) => c.src === id).length;
  run(e, "decide('" + id + "','changes','Add the exact owner please.')");
  run(e, "S.draft=draftFromInit(byId('" + id + "'))"); const d = JSON.parse(run(e, 'JSON.stringify(S.draft)'));
  assert.equal(d.resubmit, id); assert.equal(d.name, h.P[0].name); assert.ok(d.prov.length && d.prov[0].type && d.prov[0].inp, 'capabilities come back into the form');
  run(e, "S.draft.problem='Operations staff type supplier bills by hand. Owner is now named: Manoj Bhat.';S.draft.reuse='Build new';S.draft.reuseWhy='A different supplier format needs its own pipeline.'"); h.submitDraft();
  assert.equal(h.P.length, n, 'no new initiative'); assert.equal(h.P[0].id, id); assert.equal(h.P[0].status, 'Awaiting review'); assert.equal(h.P[0].stage, 0);
  assert.ok(!h.P[0].changes, 'the request is cleared'); assert.match(h.P[0].problem, /Manoj Bhat/);
  assert.ok(h.P[0].log.some((l: any) => /Returned for changes/.test(l[0])) && h.P[0].log.some((l: any) => /Resubmitted after changes/.test(l[0])), 'history is kept');
  const live = h.CAPS.filter((c: any) => c.src === id && c.state !== 'Withdrawn').length; assert.equal(live, stubs, 'old capability stubs are withdrawn, so no duplicates');
  assert.ok(run(e, 'String(queueCards())').includes(id + ' · '), 'back in the queue');
  assert.equal(run(e, "S.draft.resubmit"), '');
});
test('merging carries the content to the target and repoints everything that referred to it', () => {
  const e = loaded();
  add(e, { id: 'AI-9500', n: 9500, name: 'Duplicate idea', init: 'Pat Doe', reuse: { decision: 'Extend the existing work', ref: 'AI-101', scope: 'Add a Legal queue', kind: 'initiative' }, flags: [{ t: 'dup', ref: 'AI-101', score: 90, d: 'open', why: 'same' }] });
  add(e, { id: 'AI-9510', n: 9510, name: 'Follower', status: 'On track', related: ['AI-9500', 'AI-102'], deps: ['Needs the router (AI-9500) and AI-95001 and AI-9500.', 'AI-9500'], reuse: { decision: 'Extend the existing work', ref: 'AI-9500', name: 'Duplicate idea', kind: 'initiative' } });
  add(e, { id: 'AI-95001', n: 95001, name: 'Different id with the same start', status: 'On track', related: ['AI-95001'], deps: ['AI-95001'] });
  run(e, "decide('AI-9500','merge')");
  assert.equal(P(e, 'AI-9500').status, 'Merged'); assert.equal(P(e, 'AI-9500').mergedInto, 'AI-101');
  const t = P(e, 'AI-101'); assert.equal(t.mergedFrom.length, 1); assert.equal(t.mergedFrom[0].id, 'AI-9500'); assert.equal(t.mergedFrom[0].scope, 'Add a Legal queue'); assert.ok(t.log.some((l: any) => /Merged in AI-9500/.test(l[0])));
  const f = P(e, 'AI-9510'); assert.deepEqual(f.related, ['AI-101', 'AI-102']); assert.equal(f.deps[0], 'Needs the router (AI-101) and AI-95001 and AI-101.'); assert.equal(f.deps[1], 'AI-101'); assert.equal(f.reuse.ref, 'AI-101'); assert.equal(f.reuse.name, 'Support ticket auto-triage');
  const o = P(e, 'AI-95001'); assert.deepEqual(o.related, ['AI-95001']); assert.deepEqual(o.deps, ['AI-95001'], 'a longer ID that starts the same is left alone');
  assert.match(run(e, "String(mergedBlock(byId('AI-101')))"), /Merged into this initiative[\s\S]*AI-9500 Duplicate idea[\s\S]*Add a Legal queue/);
  assert.ok(!P(e, 'AI-101').related.includes('AI-9500'));
});
test('text from decisions is escaped on screen', () => {
  const e = loaded();
  add(e, { id: 'AI-9501', n: 9501, name: 'x', init: 'Pat', status: 'Returned', changes: { comment: '<img src=x onerror=1>', by: '<b>B</b>', at: '2026-12-01' } });
  const d = run(e, "String(changesBlock(byId('AI-9501')))"); assert.ok(!d.includes('<img') && !d.includes('<b>B') && d.includes('&lt;img'));
  run(e, "byId('AI-101').mergedFrom=[{id:'AI-9','name':'<script>1</script>',by:'<i>x</i>',at:'2026-12-01',scope:'<img src=y>',capabilities:'<u>c</u>'}]");
  const m = run(e, "String(mergedBlock(byId('AI-101')))"); assert.ok(!m.includes('<script>') && !m.includes('<img') && !m.includes('<u>'));
  add(e, { id: 'AI-9502', n: 9502, name: 'y', status: 'On track', reuse: { decision: 'Extend the existing work', ref: 'AI-101', scope: '<img src=z>' } });
  assert.ok(!run(e, "String(buildersBlock(byId('AI-101')))").includes('<img src=z>'));
});
test('Jira shows as waiting, created, or not yet', () => {
  const e = loaded(); add(e, { id: 'AI-9501', n: 9501, name: 'x', init: 'Pat', status: 'On track', stage: 1 });
  const jira = () => run(e, "String(drawer(byId('AI-9501')))");
  assert.match(jira(), /No Jira epic yet/);
  run(e, "byId('AI-9501').jiraQueued='2026-12-02'"); assert.match(jira(), /Waiting for Jira\. Jira is not connected yet/);
  run(e, "byId('AI-9501').jiraQueued='';byId('AI-9501').jira=['AI-44',0,0];byId('AI-9501').jiraUrl='https://x.atlassian.net/browse/AI-44'");
  const d = jira(); assert.match(d, /<b>AI-44<\/b>/); assert.match(d, /Created in Jira/); assert.match(d, /Open in Jira/); assert.ok(!d.includes('NaN') && !d.includes('Sync from Jira'));
  run(e, "byId('AI-9501').jiraUrl='javascript:alert(1)'"); assert.ok(!jira().includes('javascript:'));
});
test('the Integrations panel says what is connected, lists the outbox, and offers to create waiting tickets', () => {
  const e = loaded(); add(e, { id: 'AI-9501', n: 9501, name: 'Waiting one', status: 'On track', stage: 1, jiraQueued: '2026-12-02' });
  run(e, "S.ac.int={teams:false,jira:false,jiraProject:''};S.ac.outbox=[{at:'2026-12-02T10:00:00Z',channel:'teams',kind:'approve',ref:'AI-9501',text:'AI Portfolio Hub: <b>x</b> approved',state:'not connected'},{at:'2026-12-02T10:00:01Z',channel:'jira',kind:'approve',ref:'AI-9501',text:'Create a Jira Epic',state:'failed',detail:'Jira answered 401'}]");
  let h = run(e, 'String(intBlock())');
  assert.match(h, /Integrations/); assert.equal((h.match(/Not connected: recording only/g) || []).length, 2); assert.match(h, /1 approved initiative is waiting for Jira\. Connect it/); assert.ok(!h.includes('data-a="jirabackfill"'));
  assert.match(h, /Recorded only/); assert.match(h, /Failed/); assert.match(h, /Jira answered 401/); assert.ok(!h.includes('<b>x</b>') && h.includes('&lt;b&gt;x'));
  run(e, "S.ac.int={teams:true,jira:true,jiraProject:'AI'}"); h = run(e, 'String(intBlock())');
  assert.equal((h.match(/class="pill ok">Connected/g) || []).length, 2); assert.match(h, /project AI/); assert.match(h, /data-a="jirabackfill">Create Jira tickets for 1 approved initiative waiting for Jira/);
  run(e, "S.ac.int=null"); assert.equal(run(e, 'String(intBlock())'), '');
});
