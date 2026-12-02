import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyPatch, validatePatch, patchNeeds, stampDiff, commonByTrack, needsOf, itemsOf, detectConflicts } from '../src/index.ts';
import type { HubState } from '../src/index.ts';

const base = (): HubState => ({
  P: [
    { id: 'AI-1', name: 'a', track: 'Fabric', cap: 'Search', status: 'On track' },
    { id: 'AI-2', name: 'b', track: 'Conduct', cap: 'Search', status: 'On track' },
    { id: 'AI-3', name: 'c', track: 'Conduct', cap: 'Other', status: 'Merged' },
  ],
  CAPS: [{ id: 'C1', name: 'Search', cat: 'Search', state: 'Published' }],
  TAX: [], REG: { tools: [{ id: 'T1', name: 't', capId: 'C1' }], servers: [], decisions: [] },
  TYPE_INFO: { Search: { dom: 'Knowledge Core' } }, EVENTS: [],
});

test('validatePatch accepts good bodies and fills defaults', () => {
  const p: any = { up: { P: [{ id: 'AI-9' }] } };
  assert.equal(validatePatch(p), ''); assert.deepEqual(p.del, {});
});
test('validatePatch rejects prototype keys, bad ids and deletes of P/CAPS', () => {
  assert.equal(validatePatch(JSON.parse('{"up":{"P":[{"id":"AI-1","__proto__":{"x":1}}]},"del":{}}')), 'invalid body');
  assert.equal(validatePatch({ up: { P: [{ id: 'bad' }] } }), 'invalid initiative id');
  assert.equal(validatePatch({ up: {}, del: { CAPS: ['C1'] } }), 'initiatives and capabilities cannot be deleted');
  assert.equal(validatePatch({ up: { nope: [] } }), 'invalid collection nope');
});
test('patchNeeds: new ids need add, existing need edit, removals need delete', () => {
  const st = base();
  assert.deepEqual(patchNeeds(st, { up: { P: [{ id: 'AI-9' }] }, del: {} }), ['add']);
  assert.deepEqual(patchNeeds(st, { up: { P: [{ id: 'AI-1' }] }, del: {} }), ['edit']);
  assert.deepEqual(patchNeeds(st, { up: { P: [{ id: 'AI-1' }, { id: 'AI-9' }] }, del: { tools: ['T1'] } }).sort(), ['add', 'delete', 'edit']);
  assert.deepEqual(patchNeeds(st, { up: { types: [{ id: 'Search' }, { id: 'New' }] }, del: {} }).sort(), ['add', 'edit']);
});
test('applyPatch: client wins on conflict, agent notes and log are kept, deletes apply', () => {
  const st = base(); (st.P[0] as any)._rev = 5; (st.P[0] as any).agent = { r: 'keep' }; (st.P[0] as any).log = [['a']];
  const n = applyPatch(st, { up: { P: [{ id: 'AI-1', name: 'new', _rev: 1, log: [['b']] } as any] }, del: { tools: ['T1'] } }, 6);
  assert.equal(n, 1); assert.equal(st.P[0].name, 'new'); assert.deepEqual((st.P[0] as any).agent, { r: 'keep' });
  assert.equal((st.P[0] as any).log.length, 2); assert.equal(st.P[0]._rev, 6); assert.equal(st.REG.tools.length, 0);
});
test('stampDiff stamps only changed items', () => {
  const prev = base(), next = base(); next.P[1].name = 'changed';
  stampDiff(prev, next, 7);
  assert.equal(next.P[1]._rev, 7); assert.equal(next.P[0]._rev, undefined);
});
test('itemsOf lifts TYPE_INFO into items', () => {
  assert.deepEqual(itemsOf(base()).types.map((x) => x.id), ['Search']);
});
test('commonByTrack: two tracks make a type common; merged initiatives are ignored', () => {
  const rows = commonByTrack(base());
  const s = rows.find((r) => r.type === 'Search')!;
  assert.equal(s.nTracks, 2); assert.equal(s.dom, 'Knowledge Core'); assert.equal(s.entry!.id, 'C1'); assert.equal(s.exposures.length, 1);
  assert.equal(rows.find((r) => r.type === 'Other'), undefined);
  assert.deepEqual(needsOf(base(), base().P[0]), ['Search']);
});

test('stampDiff records who changed an item', () => {
  const prev = base(), next = base(); next.P[0].name = 'x'; stampDiff(prev, next, 8, 'agent');
  assert.equal((next.P[0] as any)._by, 'agent'); assert.equal((next.P[1] as any)._by, undefined);
});
test('detectConflicts: a stale save of a person-changed item is a conflict; agent-only changes and new items are not', () => {
  const st = base(); (st.P[0] as any)._rev = 5; (st.P[0] as any)._by = 'Asha';
  assert.deepEqual(detectConflicts(st, { up: { P: [{ id: 'AI-1', _rev: 3 } as any] }, del: {} }), [{ coll: 'P', id: 'AI-1' }]);
  assert.deepEqual(detectConflicts(st, { up: { P: [{ id: 'AI-1', _rev: 5 } as any] }, del: {} }), []);
  (st.P[0] as any)._by = 'agent';
  assert.deepEqual(detectConflicts(st, { up: { P: [{ id: 'AI-1', _rev: 3 } as any] }, del: {} }), []);
  assert.deepEqual(detectConflicts(st, { up: { P: [{ id: 'AI-77' } as any] }, del: {} }), []);
});

import { mergeItem, resolvePatch } from '../src/index.ts';
test('mergeItem: different fields combine, same field clashes, same change is fine, agent notes and logs are kept', () => {
  const base: any = { id: 'X', a: 1, b: 1, c: 1, d: 1, agent: { r: 'old' }, log: [['one']] };
  const theirs: any = { id: 'X', a: 2, b: 1, c: 5, d: 1, agent: { r: 'new' }, log: [['one'], ['two']], _rev: 9, _by: 'Asha' };
  const mine: any = { id: 'X', a: 1, b: 3, c: 6, d: 1, agent: { r: 'old' }, log: [['one'], ['three']], _rev: 4 };
  const r = mergeItem(base, mine, theirs);
  assert.equal(r.merged.a, 2, 'their change survives'); assert.equal(r.merged.b, 3, 'my change is applied');
  assert.deepEqual(r.clashes.map((x) => x.field), ['c']); assert.equal(r.merged.c, 5, 'a clash keeps the stored value until a person chooses');
  assert.deepEqual(r.merged.agent, { r: 'new' }); assert.equal(r.merged.log.length, 3);
  assert.equal(r.merged._rev, 9);
  const same = mergeItem({ id: 'X', a: 1 } as any, { id: 'X', a: 2 } as any, { id: 'X', a: 2, _rev: 3 } as any); assert.equal(same.clashes.length, 0);
});
test('resolvePatch: merges stale items that have a base, reports real clashes, and falls back when there is no base', () => {
  const st = base(); (st.P[0] as any)._rev = 5; (st.P[0] as any)._by = 'Asha'; (st.P[0] as any).status = 'Blocked';
  const orig: any = { id: 'AI-1', name: 'a', track: 'Fabric', cap: 'Search', status: 'On track' };
  const p1: any = { up: { P: [{ ...orig, name: 'renamed', _rev: 2 }] }, del: {}, bases: { P: { 'AI-1': { ...orig, _rev: 2 } } } };
  const r1 = resolvePatch(st, p1); assert.equal(r1.clashes.length, 0); assert.equal(r1.merged.length, 1);
  assert.equal(p1.up.P[0].name, 'renamed'); assert.equal(p1.up.P[0].status, 'Blocked'); assert.equal(p1.up.P[0]._rev, 5);
  const p2: any = { up: { P: [{ ...orig, status: 'At risk', _rev: 2 }] }, del: {}, bases: { P: { 'AI-1': { ...orig, _rev: 2 } } } };
  const r2 = resolvePatch(st, p2); assert.equal(r2.clashes[0].fields![0].field, 'status'); assert.equal(r2.clashes[0].fields![0].theirs, 'Blocked');
  const p3: any = { up: { P: [{ ...orig, name: 'x', _rev: 2 }] }, del: {} };
  assert.equal(resolvePatch(st, p3).clashes[0].fields, null);
  (st.P[0] as any)._by = 'agent'; assert.equal(resolvePatch(st, { up: { P: [{ ...orig, name: 'x', _rev: 2 } as any] }, del: {} }).clashes.length, 0);
  assert.equal(validatePatch({ up: {}, bases: { P: { A: 'nope' } } }), 'invalid bases');
});
