/* Track owners: who may approve, what goes to the board, support entries, and how the queue and Dashboard show it. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import vm from 'node:vm';
import { denied, needsBoard, tracksOwned, cleanTrackOwners } from '../src/roles.ts';
import { submittedText } from '../src/integrations.ts';
import { Engine } from '../src/engine.ts';

const owners = { Fabric: { name: 'Ola Owner', email: 'Ola@X.com' }, 'Professional Archive': { name: 'Pat', email: 'pat@x.com', deputyName: 'Dee', deputyEmail: 'dee@x.com' } };
test('owners and deputies are recognised by email, ignoring case', () => {
  assert.deepEqual(tracksOwned(owners, 'ola@x.com'), ['Fabric']);
  assert.deepEqual(tracksOwned(owners, ' DEE@x.com '), ['Professional Archive']);
  assert.deepEqual(tracksOwned(owners, 'nobody@x.com'), []);
  assert.deepEqual(tracksOwned(undefined, 'ola@x.com'), []);
  assert.deepEqual(tracksOwned(owners, undefined), []);
});
test('the admin list is checked: a name and a valid email, markup removed, size limited', () => {
  assert.ok('error' in cleanTrackOwners({ Fabric: { name: 'Ola' } }));
  assert.ok('error' in cleanTrackOwners({ Fabric: { name: 'Ola', email: 'not-an-email' } }));
  assert.ok('error' in cleanTrackOwners({ Fabric: { name: 'Ola', email: 'o@x.com', deputyName: 'Dee' } }));
  assert.ok('error' in cleanTrackOwners({ '<x>': { name: 'Ola', email: 'o@x.com' } }));
  assert.ok('error' in cleanTrackOwners([]));
  assert.ok('error' in cleanTrackOwners({ Fabric: { name: '<b>Ola</b>', email: 'o@x.com' } }));
  const ok: any = cleanTrackOwners({ Fabric: { name: '  Ola   Owner ', email: ' O@X.com ' }, Empty: {}, Conduct: { name: '', email: '' } });
  assert.deepEqual(ok.owners, { Fabric: { name: 'Ola Owner', email: 'o@x.com' } });
});
const P = (o: any) => ({ id: 'AI-1', name: 'n', init: 'Cara', biz: 'Boss', track: 'Fabric', status: 'Awaiting review', stage: 0, gate: {}, flags: [], ...o });
const st = (...items: any[]): any => ({ P: [P({ id: 'AI-2', track: 'Capture' }), ...items], CAPS: [], REG: { tools: [], servers: [], decisions: [] }, TAX: [], TYPE_INFO: {}, EVENTS: [] });
const approve = (it: any) => ({ up: { P: [{ ...it, stage: 1, status: 'On track', gate: { board: 'approved' } }] }, del: {} }) as any;
const owner = { name: 'Ola Owner', email: 'ola@x.com', ownsTracks: ['Fabric'] };
test('the board is needed for a duplicate and for work that touches another track, and for nothing else', () => {
  const s = st(P({ id: 'AI-3', flags: [{ t: 'dup', ref: 'AI-2', d: 'open' }] }), P({ id: 'AI-4', flags: [{ t: 'sim', ref: 'AI-2', d: 'open' }] }), P({ id: 'AI-5', flags: [{ t: 'sim', ref: 'AI-1', d: 'decided' }] }), P({ id: 'AI-6', reuse: { ref: 'AI-2' } }), P({ id: 'AI-7', track: 'Capture', flags: [{ t: 'sim', ref: 'AI-2', d: 'open' }] }));
  const g = (id: string) => s.P.find((x: any) => x.id === id);
  assert.match(needsBoard(s, g('AI-3'))!, /possible duplicate of AI-2/);
  assert.match(needsBoard(s, g('AI-4'))!, /touches Capture, not only Fabric/);
  assert.equal(needsBoard(s, g('AI-5')), null);
  assert.match(needsBoard(s, g('AI-6'))!, /touches Capture/);
  assert.equal(needsBoard(s, g('AI-7')), null);
});
test('a track owner can approve in their own track, and nowhere else', () => {
  const it = P({ id: 'AI-9' }), s = st(it);
  assert.equal(denied('contributor', owner, s, approve(it)), null);
  assert.match(denied('contributor', { ...owner, ownsTracks: ['Capture'] }, s, approve(it))!, /belongs to someone else/);
  assert.match(denied('contributor', { name: 'Dan', email: 'dan@x.com' }, s, approve(it))!, /belongs to someone else/);
  assert.match(denied('contributor', owner, s, { up: { P: [{ ...it, track: 'Capture' }] }, del: {} } as any)!, /belongs to someone else/);
  assert.match(denied('contributor', owner, s, { up: { P: [{ ...it, status: 'Merged' }] }, del: {} } as any)!, /belongs to someone else|Reviewer/);
  assert.match(denied('contributor', owner, s, { up: {}, del: { P: ['AI-9'] } } as any)!, /admin/);
});
test('the owner cannot approve a duplicate, a cross-track item, or their own submission', () => {
  const dup = P({ id: 'AI-3', flags: [{ t: 'dup', ref: 'AI-2', d: 'open' }] }), x = P({ id: 'AI-4', flags: [{ t: 'sim', ref: 'AI-2', d: 'open' }] }), mine = P({ id: 'AI-8', init: 'Ola Owner' });
  const s = st(dup, x, mine);
  assert.match(denied('contributor', owner, s, approve(dup))!, /duplicate/);
  assert.match(denied('contributor', owner, s, approve(x))!, /Capture/);
  assert.match(denied('contributor', owner, s, approve(mine))!, /Only a Reviewer can change/);
  assert.equal(denied('reviewer', owner, s, approve(dup)), null);
});
test('the Teams message names the track and the owner who is waiting, or says the board decides', () => {
  const t = submittedText({ id: 'AI-9', name: 'Router', init: 'Cara', dept: 'Marketing', track: 'Professional Archive' }, 'Pat', 'https://hub.test/', false);
  assert.match(t, /AI-9 Router was submitted by Cara \(Marketing · Professional Archive\)\. Waiting for Pat, the track owner\. https:\/\/hub\.test\/$/);
  assert.match(submittedText({ id: 'AI-9', name: 'R', track: 'Fabric' }, '', '', true), /was resubmitted .*No track owner is set, so the board decides\./);
  assert.ok(!/[<>]/.test(submittedText({ id: 'AI-9', name: '<b>x</b>' }, '<i>', '', false)));
});

/* ---- the dashboard code ---- */
const LEGACY = path.join(import.meta.dirname, '..', '..', '..', 'legacy', 'index.html');
function loaded(me: any = {}, owners: any = { 'Professional Archive': { name: 'Pat Arch', deputy: '' } }) {
  const e = new Engine(LEGACY); e.load(e.seed(), '2026-12-02'); e.as('Test User');
  vm.runInContext(`LIVE.on=true;LIVE.meta={settings:{trackOwners:${JSON.stringify(owners)}}};Object.assign(ME,${JSON.stringify({ role: 'user', name: 'Test User', hubRole: '', perms: { add: true, edit: true, delete: false }, ownsTracks: [], ...me })})`, e.ctx);
  return e;
}
const run = (e: any, code: string) => vm.runInContext(code, e.ctx);
const add = (e: any, it: any) => run(e, `P.push(Object.assign(${JSON.stringify(P({ plat: 'x', problem: 'p', outcome: 'o', sub: '2026-12-01', target: '2027-03-01', fc: '2027-03-01', jira: null, roll: [], risks: [], deps: [], related: [], prov: [], cons: [], log: [], dept: 'Marketing', ...it }))},{}))`);

test('each queue card leads with a highlighted department and track, and says who approves', () => {
  const e = loaded(); add(e, { id: 'AI-9001', n: 9001, name: 'Brand router', track: 'Professional Archive' }); add(e, { id: 'AI-9002', n: 9002, name: 'No owner', track: 'Conduct' });
  const h = String(run(e, 'queueCards()'));
  assert.match(h, /<div class="trackband"><span class="tb">Marketing · Professional Archive<\/span><span class="ap">Approver: <b[^>]*>Pat Arch<\/b>, Professional Archive owner<\/span>/);
  assert.match(h, /Marketing · Conduct<\/span><span class="ap">No owner is set for Conduct, so the board decides\./);
});
test('a board member sees the decision buttons, an ordinary person sees who is waiting', () => {
  const e = loaded({ hubRole: 'Reviewer' }); add(e, { id: 'AI-9001', n: 9001, name: 'Brand router', track: 'Professional Archive' });
  assert.match(String(run(e, 'queueCards()')), /data-a="decide" data-id="AI-9001" data-k="approve"/);
  const c = loaded({ hubRole: 'Contributor', ownsTracks: [] }); add(c, { id: 'AI-9001', n: 9001, name: 'Brand router', track: 'Professional Archive' });
  const hc = String(run(c, 'queueCards()')); assert.ok(!/data-id="AI-9001" data-k="approve"/.test(hc)); assert.match(hc, /Waiting for Pat Arch, the Professional Archive owner, or the board\./);
  const o = loaded({ hubRole: 'Contributor', ownsTracks: ['Professional Archive'], name: 'Pat Arch' }); add(o, { id: 'AI-9001', n: 9001, name: 'Brand router', track: 'Professional Archive' });
  assert.match(String(run(o, 'queueCards()')), /data-id="AI-9001" data-k="approve"/);
});
test('the owner gets no button for a duplicate or for work in another track, and never merge or keep apart', () => {
  const o = loaded({ hubRole: 'Contributor', ownsTracks: ['Professional Archive'], name: 'Pat Arch' });
  add(o, { id: 'AI-9001', n: 9001, name: 'Dup', track: 'Professional Archive', flags: [{ t: 'dup', ref: 'AI-101', score: 90, d: 'open', why: 'same' }] });
  let h = String(run(o, 'queueCards()')); assert.ok(!/data-id="AI-9001" data-k="(approve|merge|keep)"/.test(h)); assert.match(h, /Waiting for the board\. It is flagged as a possible duplicate of AI-101/);
  add(o, { id: 'AI-9003', n: 9003, name: 'Mine', track: 'Professional Archive', init: 'Pat Arch' });
  h = String(run(o, 'queueCards()')); assert.match(h, /You submitted this, so another approver has to decide\./);
  const sim = loaded({ hubRole: 'Contributor', ownsTracks: ['Professional Archive'], name: 'Pat Arch' });
  add(sim, { id: 'AI-9004', n: 9004, name: 'Sim', track: 'Professional Archive', flags: [{ t: 'sim', ref: 'AI-101', score: 60, d: 'open', why: 'close' }] });
  const trk = JSON.parse(run(sim, "JSON.stringify(byId('AI-101').track)"));
  h = String(run(sim, 'queueCards()')); const cardOf = h.slice(h.indexOf('AI-9004')); assert.ok(!/data-k="keep"|data-k="merge"/.test(cardOf), 'no keep or merge for a track owner');
  assert.ok(trk !== 'Professional Archive' ? /Waiting for the board\. It touches/.test(cardOf) : /data-k="reuse"/.test(cardOf));
});
test('support and concerns show names and comments, escaped, with counts, and a form opens in the card', () => {
  const e = loaded({ hubRole: 'Reviewer' }); add(e, { id: 'AI-9001', n: 9001, name: 'Brand router', track: 'Professional Archive', support: [{ by: 'Sam <i>', at: '2026-12-01', kind: 'support', comment: 'We need <b>this</b>', k: 'a' }, { by: 'Lee', at: '2026-12-01', kind: 'concern', comment: 'Overlaps with archive search', k: 'b' }] });
  let h = String(run(e, 'queueCards()'));
  assert.match(h, /1 support · 1 concern/); assert.match(h, /Overlaps with archive search/); assert.ok(!/<i>|<b>this/.test(h.slice(h.indexOf('Stakeholder support'), h.indexOf('Stakeholder support') + 900))); assert.match(h, /Sam &lt;i&gt;/);
  assert.match(h, /data-a="supopen" data-id="AI-9001" data-k="support">Support/); assert.match(h, /data-k="concern">Raise a concern/);
  run(e, "S.sup={id:'AI-9001',kind:'concern'}"); h = String(run(e, 'queueCards()')); assert.match(h, /What is the concern\?/); assert.match(h, /data-a="supsend" data-id="AI-9001">Send concern/); assert.ok(!/data-a="supopen" data-id="AI-9001"/.test(h));
  run(e, "S.supErr=true"); assert.match(String(run(e, 'queueCards()')), /at least 10 characters/);
});
test('a visitor and the submitter get no support buttons, and everyone sees the counts', () => {
  const v = loaded({ role: 'viewer', perms: { add: false, edit: false, delete: false } }); add(v, { id: 'AI-9001', n: 9001, name: 'X', track: 'Professional Archive', support: [{ by: 'Sam', kind: 'support', comment: '', k: 'a' }] });
  const hv = String(run(v, 'queueCards()')); assert.ok(!/data-a="supopen"/.test(hv)); assert.match(hv, /1 support/);
  const s = loaded({ hubRole: 'Reviewer' }); add(s, { id: 'AI-9001', n: 9001, name: 'X', track: 'Professional Archive', init: 'Test User' }); const hs = String(run(s, 'queueCards()')); assert.ok(!/data-a="supopen" data-id="AI-9001"/.test(hs)); assert.match(hs, /data-a="supopen" data-id="AI-117"/, 'but other people\'s initiatives still offer it');
});
test('the Dashboard says who an item is waiting on and shows support counts', () => {
  const e = loaded(); add(e, { id: 'AI-9001', n: 9001, name: 'Brand router', track: 'Professional Archive', support: [{ by: 'Sam', kind: 'support', comment: '', k: 'a' }, { by: 'Lee', kind: 'concern', comment: 'long enough concern', k: 'b' }] }); add(e, { id: 'AI-9002', n: 9002, name: 'No owner', track: 'Conduct' });
  const h = String(run(e, 'homeRows()')); const a = h.slice(h.indexOf('data-id="AI-9001"'), h.indexOf('data-id="AI-9002"'));
  assert.match(a, /Waiting on Pat Arch/); assert.match(a, /1 support · 1 concern/); assert.match(h.slice(h.indexOf('data-id="AI-9002"')), /Waiting on the board/);
});
test('the detail panel shows the track owner and the support block, and the Access page has an owners editor', () => {
  const e = loaded({ hubRole: 'Reviewer' }); run(e, "const q=byId('AI-101');q.track='Professional Archive';q.support=[{by:'Sam',kind:'support',comment:'Helps us',k:'a'}]");
  const d = String(run(e, "drawer(byId('AI-101'))")); assert.match(d, /Track owner \(Professional Archive\)<\/span><b>Pat Arch/); assert.match(d, /Stakeholder support/); assert.match(d, /Helps us/);
  run(e, "S.ac={owners:{Fabric:{name:'Ola \"x\" <b>',email:'ola@x.com'}}}"); const a = String(run(e, 'ownersBlock()'));
  assert.match(a, /Track owners/); assert.match(a, /id="to_2_n"/); assert.match(a, /data-a="ownerssave"/); assert.ok(!/<b>"|Ola "x"/.test(a)); assert.match(a, /1 of 8 tracks have an owner/);
});
test('without a server, support is simply recorded on the page', () => {
  const e = new Engine(LEGACY); e.load(e.seed(), '2026-12-02'); e.as('Alex');
  run(e, "sendSupport('AI-101','support','Good idea');sendSupport('AI-101','concern','This overlaps with AI-102 a lot')");
  assert.equal(run(e, "byId('AI-101').support.length"), 1); assert.equal(run(e, "byId('AI-101').support[0].kind"), 'concern');
});
