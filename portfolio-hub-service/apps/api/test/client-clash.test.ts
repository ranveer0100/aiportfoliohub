/* The dashboard's side of field-level merge: when two people changed the same field, the person keeps their edit on
 * screen, chooses per field, and the result is measured against the other person's version so the next save goes through. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { Engine } from '../src/engine.ts';

const LEGACY = path.join(import.meta.dirname, '..', '..', '..', 'legacy', 'index.html');
function setup() {
  const e = new Engine(LEGACY); e.load(e.seed(), '2026-11-12'); const h = e.hub;
  h.takeSnap();
  const item = h.REG.decisions[0], base = JSON.parse(JSON.stringify(item));
  item.x = 'mine-x'; item.y = 'mine-y';                                     // my edits: x (only me) and y (both of us)
  const theirs = { ...base, y: 'their-y', z: 'their-z', _rev: 9, _by: 'Asha' };
  h.LIVE.clash = [{ coll: 'decisions', id: item.id, name: item.id, fields: [{ field: 'y', mine: 'mine-y', theirs: 'their-y' }], theirs, base, choose: {} }];
  return { h, item, theirs };
}
const cur = (h: any, id: string) => h.REG.decisions.find((x: any) => x.id === id);

test('the panel lists the field both people changed, with both values', () => {
  const { h } = setup(); const html = String(h.clashPanel());
  assert.match(html, /Someone else changed the same thing/); assert.match(html, /Keep mine/); assert.match(html, /mine-y/); assert.match(html, /their-y/);
});
test('keeping mine: my change to the clash field and to other fields, plus their other changes', () => {
  const { h, item, theirs } = setup();
  h.clashAct('clapply', { dataset: {} });
  const o = cur(h, item.id);
  assert.equal(o.y, 'mine-y'); assert.equal(o.x, 'mine-x'); assert.equal(o.z, 'their-z'); assert.equal(o._rev, 9);
  assert.equal(h.LIVE.clash, null); assert.equal(h.LIVE.snap.decisions[item.id], JSON.stringify(theirs));
});
test('keeping theirs for the clash field still keeps my other changes', () => {
  const { h, item } = setup();
  h.clashAct('clpick', { dataset: { ci: '0', f: 'y', v: 'theirs' } });
  assert.equal(h.LIVE.clash[0].choose.y, 'theirs');
  h.clashAct('clapply', { dataset: {} });
  const o = cur(h, item.id); assert.equal(o.y, 'their-y'); assert.equal(o.x, 'mine-x'); assert.equal(o.z, 'their-z');
});
test('discarding my change shows exactly their version', () => {
  const { h, item, theirs } = setup();
  h.clashAct('cldiscard', { dataset: {} });
  assert.equal(JSON.stringify(cur(h, item.id)), JSON.stringify(theirs)); assert.equal(h.LIVE.clash, null);
});
test('with no starting copy the panel says it cannot combine and applying uses their version', () => {
  const { h, item, theirs } = setup(); h.LIVE.clash[0].fields = null;
  assert.match(String(h.clashPanel()), /could not tell which fields differ/);
  h.clashAct('clapply', { dataset: {} });
  assert.equal(JSON.stringify(cur(h, item.id)), JSON.stringify(theirs));
});
