import { test } from 'node:test';
import assert from 'node:assert/strict';
import { roleFromGroups, denied, owns, stampOwner, permsFor } from '../src/roles.ts';
import { signSession, readSession } from '../src/sso.ts';

const cfg = { OKTA_GROUP_ADMIN: 'hub-admins', OKTA_GROUP_REVIEWER: 'Hub-Reviewers, board', OKTA_GROUP_CONTRIBUTOR: 'hub-users' };
test('roleFromGroups picks the highest role, ignores case, and returns null outside the Hub groups', () => {
  assert.equal(roleFromGroups(['hub-users', 'HUB-ADMINS'], cfg), 'admin');
  assert.equal(roleFromGroups(['hub-users', 'board'], cfg), 'reviewer');
  assert.equal(roleFromGroups(['hub-users'], cfg), 'contributor');
  assert.equal(roleFromGroups(['other'], cfg), null);
  assert.equal(roleFromGroups(undefined, cfg), null);
  assert.equal(roleFromGroups(['anything'], { ...cfg, OKTA_GROUP_CONTRIBUTOR: '' }), 'contributor');
  assert.deepEqual(permsFor('reviewer'), { add: true, edit: true, delete: false });
  assert.equal(permsFor('admin').delete, true);
});

const state: any = {
  P: [{ id: 'A', name: 'a', init: 'Priya Nair', biz: 'Boss', status: 'On track', gate: {}, _cb: 'cara@x.com' }],
  CAPS: [{ id: 'C1', name: 'c', owner: 'Team', state: 'Published', ad: {} }],
  REG: { tools: [{ id: 'T1', name: 't', owner: 'Team', extendedBy: [] }], servers: [], decisions: [{ id: 'D1' }] },
  TAX: [{ id: 'X', name: 'x', inits: [] }], TYPE_INFO: {}, EVENTS: [],
};
const patch = (coll: string, item: any) => ({ up: { [coll]: [item] }, del: {} }) as any;
const cara = { name: 'Cara', email: 'cara@x.com' }, dan = { name: 'Dan', email: 'dan@x.com' };

test('owns: creator, or a named owner matching name or email', () => {
  assert.equal(owns(state.P[0], cara), true);
  assert.equal(owns(state.P[0], dan), false);
  assert.equal(owns(state.P[0], { name: 'Priya Nair', email: 'p@x.com' }), true);
  assert.equal(owns(state.P[0], { name: 'boss', email: '' }), true);
  assert.equal(owns({ id: 'z' }, { name: '', email: '' }), false);
});

test('contributor: add is open, edit only own, board fields and review states are protected, delete never', () => {
  assert.equal(denied('contributor', dan, state, patch('P', { id: 'NEW', name: 'n' })), null);
  assert.equal(denied('contributor', cara, state, patch('P', { ...state.P[0], problem: 'x' })), null);
  assert.match(denied('contributor', dan, state, patch('P', { ...state.P[0], problem: 'x' }))!, /belongs to someone else/);
  assert.match(denied('contributor', cara, state, patch('P', { ...state.P[0], gate: { a: 1 } }))!, /Reviewer can change gate/);
  assert.equal(denied('contributor', cara, state, patch('P', { ...state.P[0], status: 'At risk' })), null);
  assert.match(denied('contributor', cara, state, patch('P', { ...state.P[0], status: 'Approved' }))!, /review states/);
  assert.match(denied('contributor', cara, state, { up: {}, del: { P: ['A'] } } as any)!, /admin can delete/);
  assert.match(denied('contributor', cara, state, patch('decisions', { id: 'D1', x: 1 }))!, /Reviewer/);
  assert.match(denied('contributor', cara, state, patch('CAPS', { ...state.CAPS[0], state: 'Withdrawn' }))!, /belongs to someone else/);
});

test('contributor may make the normal cross-item updates (join a type request, extend a tool, record adoption)', () => {
  assert.equal(denied('contributor', dan, state, patch('TAX', { ...state.TAX[0], inits: ['NEW'] })), null);
  assert.equal(denied('contributor', dan, state, patch('tools', { ...state.REG.tools[0], extendedBy: ['NEW'] })), null);
  assert.equal(denied('contributor', dan, state, patch('CAPS', { ...state.CAPS[0], ad: { Fabric: 'planned' } })), null);
  assert.match(denied('contributor', dan, state, patch('TAX', { ...state.TAX[0], name: 'renamed' }))!, /belongs to someone else/);
});

test('reviewer edits anything but cannot delete; admin can do both; unchanged items are not edits', () => {
  assert.equal(denied('reviewer', dan, state, patch('P', { ...state.P[0], gate: { a: 1 } })), null);
  assert.match(denied('reviewer', dan, state, { up: {}, del: { P: ['A'] } } as any)!, /admin/);
  assert.equal(denied('admin', dan, state, { up: {}, del: { P: ['A'] } } as any), null);
  assert.equal(denied('contributor', dan, state, patch('P', { ...state.P[0], _rev: 9, _by: 'z' })), null);
});

test('stampOwner records the creator once and ignores forged values', () => {
  const prev: any = JSON.parse(JSON.stringify(state)), next: any = JSON.parse(JSON.stringify(state));
  next.P.push({ id: 'NEW', _cb: 'forged@x.com' });
  next.P[0]._cb = 'forged@x.com';
  stampOwner(prev, next, { up: { P: [{ id: 'NEW' }, { id: 'A' }] }, del: {} } as any, 'dan@x.com');
  assert.equal(next.P.find((x: any) => x.id === 'NEW')._cb, 'dan@x.com');
  assert.equal(next.P[0]._cb, 'cara@x.com');
});

test('session cookie: signed, expiring, tamper-evident', () => {
  const v = signSession({ email: 'a@x.com', name: 'A', role: 'reviewer', exp: 2000 }, 'secret');
  assert.equal(readSession(v, 'secret', 1000)?.role, 'reviewer');
  assert.equal(readSession(v, 'secret', 3000), null);
  assert.equal(readSession(v, 'other', 1000), null);
  const [b, s] = v.split('.');
  const forged = Buffer.from(JSON.stringify({ email: 'a@x.com', name: 'A', role: 'admin', exp: 2000 })).toString('base64url');
  assert.equal(readSession(forged + '.' + s, 'secret', 1000), null);
  assert.equal(readSession(b, 'secret', 1000), null);
  assert.equal(readSession('', 'secret'), null);
});

test('contributor cannot add items that skip the board', () => {
  const add = (coll: string, item: any) => denied('contributor', dan, state, patch(coll, item));
  assert.equal(add('P', { id: 'N1', stage: 0, status: 'Awaiting review', gate: {}, jira: null }), null);
  assert.match(add('P', { id: 'N2', stage: 6, status: 'Awaiting review' })!, /Intake/);
  assert.match(add('P', { id: 'N3', status: 'Approved' })!, /Awaiting review/);
  assert.match(add('P', { id: 'N4', gate: { board: 'approved' } })!, /gates/);
  assert.equal(add('CAPS', { id: 'C9', state: 'Proposed', mat: 'Emerging', ad: {} }), null);
  assert.match(add('CAPS', { id: 'C8', state: 'Published' })!, /Proposed/);
  assert.match(add('CAPS', { id: 'C7', state: 'Proposed', mat: 'Proven' })!, /Emerging/);
  assert.match(add('servers', { id: 'S9', golden: 'Approved' })!, /golden/);
  assert.match(add('types', { id: 'Newtype' })!, /Reviewer/);
  assert.match(add('TAX', { id: 'T9', state: 'Promoted to taxonomy' })!, /Open/);
  assert.equal(add('tools', { id: 'T1x', name: 'tool' }), null);
  assert.equal(denied('reviewer', dan, state, patch('CAPS', { id: 'C6', state: 'Published' })), null);
});

/* ---- resubmitting an initiative the board returned ---- */
const returned = (): any => ({ id: 'AI-300', name: 'Returned one', init: 'Pat Doe', status: 'Returned', stage: 0, gate: {}, flags: [{ t: 'sim' }], follow: 'Board to review overlaps', reuse: { decision: 'No strong match' }, changes: { comment: 'Please add detail', by: 'Board', at: '2026-12-01' }, problem: 'old' });
const stateWith = (p: any): any => ({ P: [p], CAPS: [], TAX: [], TYPE_INFO: {}, REG: { tools: [], servers: [], decisions: [] } });
const patchOf = (p: any): any => ({ base: 1, up: { P: [p] }, del: {}, bases: {} });
test('the owner of a returned initiative can resubmit it, with the board fields untouched', () => {
  const cur = returned(), st = stateWith(cur);
  const next = { ...cur, status: 'Awaiting review', stage: 0, problem: 'new detail', flags: [], follow: 'Board to review submission', reuse: { decision: 'Extend the existing work', ref: 'AI-101' }, changes: undefined };
  assert.equal(denied('contributor', { name: 'Pat Doe' }, st, patchOf(next)), null);
});
test('resubmitting is refused for someone else, or when it also touches board fields', () => {
  const cur = returned(), st = stateWith(cur), ok = { ...cur, status: 'Awaiting review', stage: 0 };
  assert.match(String(denied('contributor', { name: 'Someone Else' }, st, patchOf(ok))), /only items you own/);
  assert.match(String(denied('contributor', { name: 'Pat Doe' }, st, patchOf({ ...ok, gate: { approved: true } }))), /Only a Reviewer/);
  assert.match(String(denied('contributor', { name: 'Pat Doe' }, st, patchOf({ ...ok, stage: 2 }))), /Only a Reviewer/);
  assert.match(String(denied('contributor', { name: 'Pat Doe' }, st, patchOf({ ...ok, jira: ['X-1', 0, 0] }))), /Only a Reviewer/);
  assert.match(String(denied('contributor', { name: 'Pat Doe' }, st, patchOf({ ...ok, status: 'On track' }))), /Only a Reviewer/);
  const live = { ...returned(), status: 'On track', id: 'AI-301' };
  assert.match(String(denied('contributor', { name: 'Pat Doe' }, stateWith(live), patchOf({ ...live, status: 'Awaiting review', flags: [] }))), /Only a Reviewer/, 'only a Returned item can be resubmitted');
});
