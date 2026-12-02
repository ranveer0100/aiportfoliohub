import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unsafe } from '../src/sanitize.ts';

const state: any = { P: [{ id: 'A', name: 'Fine "quoted" name', status: 'On track', mat: 'x' }], CAPS: [], REG: { tools: [], servers: [], decisions: [] }, TAX: [], TYPE_INFO: {}, EVENTS: [] };
const up = (coll: string, item: any) => ({ up: { [coll]: [item] }, del: {} }) as any;

test('plain data passes, including quotes and ampersands in free-text fields', () => {
  assert.equal(unsafe(state, up('P', { id: 'AI-9', name: 'R&D "pilot" for O\'Neil', problem: 'Cut time to <5 min'.replace('<', 'under '), status: 'On track', risks: [['bad', 'Legal says "no"']] })), null);
});
test('ids must be plain', () => {
  for (const id of ['x" onmouseover="1', 'a b', '<b>', '', 'a/b']) assert.match(unsafe(state, up('P', { id }))!, /ids may contain|Not saved/);
  assert.equal(unsafe(state, up('P', { id: 'AI-101_x.1' })), null);
});
test('angle brackets and control characters are refused everywhere', () => {
  assert.match(unsafe(state, up('P', { id: 'A1', problem: '<img src=x onerror=1>' }))!, /not allowed/);
  assert.match(unsafe(state, up('P', { id: 'A1', name: 'a\u0000b' }))!, /not allowed/);
  assert.match(unsafe(state, up('CAPS', { id: 'C1', ad: { Fabric: 'live<script>' } }))!, /not allowed/);
});
test('state-like fields may not carry quotes (they end up in attributes and class names)', () => {
  assert.match(unsafe(state, up('CAPS', { id: 'C1', state: 'x" onmouseover="1' }))!, /quotes/);
  assert.match(unsafe(state, up('tools', { id: 'T1', version: "0.1'0" }))!, /quotes/);
  assert.match(unsafe(state, up('CAPS', { id: 'C1', ad: { Fabric: 'a" b' } }))!, /quotes/);
});
test('only new or changed values are checked, so old data never blocks a save', () => {
  const old: any = { ...state, P: [{ id: 'OLD', status: 'bad"value', problem: 'x' }] };
  assert.equal(unsafe(old, up('P', { id: 'OLD', status: 'bad"value', problem: 'edited' })), null);
  assert.match(unsafe(old, up('P', { id: 'OLD', status: 'new"bad' }))!, /quotes/);
});
