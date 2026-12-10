/* Keyword search over stored initiatives. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { terms, searchInitiatives, searchAll, describeInitiative } from '../src/search.ts';

const P = (o: any) => ({ id: 'AI-1', name: '', problem: '', outcome: '', track: 'Fabric', dept: 'Ops', init: 'A', status: 'On track', stage: 2, target: '2027-01-01', domTags: [], prov: [], ...o });
const state: any = { P: [
  P({ id: 'AI-1', name: 'Support ticket triage', problem: 'Route incoming support tickets to the right team.', outcome: 'Faster first response' }),
  P({ id: 'AI-2', name: 'Invoice extraction', problem: 'Read invoices and extract fields.', outcome: 'Less manual entry' }),
  P({ id: 'AI-3', name: 'Merged ticket thing', status: 'Merged', problem: 'ticket triage duplicate' }),
  P({ id: 'AI-4', name: 'Draft ticket idea', status: 'draft', problem: 'ticket triage' }),
], CAPS: [] };

test('terms drops short words and stop words, lowercases, de-duplicates', () => {
  const t = terms('The Ticket TRIAGE for a ticket and IT');
  assert.deepEqual(t, ['ticket', 'triage']);
  assert.deepEqual(terms('a an of'), []);
});
test('search finds by name and by problem text, best first', () => {
  const r = searchInitiatives(state, 'ticket triage');
  assert.equal(r.hits[0].id, 'AI-1'); assert.ok(r.hits[0].score >= 60); assert.deepEqual(r.hits[0].matched.sort(), ['ticket', 'triage']);
  assert.ok(!r.hits.some((h: any) => h.id === 'AI-2'));
});
test('search matches the start of a word, not the middle', () => {
  assert.equal(searchInitiatives(state, 'tick').hits[0].id, 'AI-1');
  assert.equal(searchInitiatives(state, 'icket').hits.length, 0);
});
test('merged and draft initiatives are not suggested', () => {
  const ids = searchInitiatives(state, 'ticket triage').hits.map((h: any) => h.id);
  assert.ok(!ids.includes('AI-3') && !ids.includes('AI-4'));
});
test('weak matches under the threshold are dropped, and empty queries return nothing', () => {
  assert.equal(searchInitiatives(state, 'cafeteria menu planner').hits.length, 0);
  assert.equal(searchInitiatives(state, '  ').hits.length, 0);
});
test('describeInitiative returns what the picker shows and does not leak creator emails', () => {
  const d: any = describeInitiative(state, { ...state.P[0], _cb: 'someone@x.com' });
  assert.equal(d.id, 'AI-1'); assert.ok(d.problem && d.owner === 'A'); assert.ok(!JSON.stringify(d).includes('someone@x.com'));
});
test('capability names are de-duplicated ignoring case', () => {
  const st: any = { P: [], CAPS: [{ id: 'C1', name: 'Ticket Classification', src: 'AI-1' }, { id: 'C2', name: 'ticket classification', src: 'AI-1' }] };
  assert.deepEqual([...describeInitiative(st, P({ id: 'AI-1' })).capabilities], ['Ticket Classification']);
});
test('a long description does not dilute the keyword search', () => {
  const long = 'Payroll onboarding holidays workflow involving many unrelated words about something very different';
  assert.equal(searchInitiatives(state, 'ticket triage ' + long).hits.length, 0, 'combined into one query the keywords are diluted away');
  const r = searchAll(state, ['ticket triage', long]);
  assert.equal(r.hits[0].id, 'AI-1'); assert.ok(r.terms.includes('ticket') && r.terms.includes('payroll'));
  assert.equal(searchAll(state, []).hits.length, 0);
});
