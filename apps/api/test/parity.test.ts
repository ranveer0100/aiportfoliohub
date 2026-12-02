/* The typed core must give the same answers as the legacy dashboard logic it was extracted from. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { Engine } from '../src/engine.ts';
import { commonByTrack, needsOf } from '../src/core.ts';

/* The legacy code runs in another vm realm, so compare by value as JSON. */
const J = (x: unknown) => JSON.stringify(x);

const LEGACY = path.join(import.meta.dirname, '..', '..', '..', 'legacy', 'index.html');
function loaded() {
  const e = new Engine(LEGACY);
  e.load(e.seed(), '2026-11-12'); e.hub.addConductExample(); e.hub.addMcpReuseExample();
  return e;
}
test('commonByTrack matches the legacy dashboard row for row', () => {
  const e = loaded(), st = e.dump(), old = e.hub.commonByTrack(), neu = commonByTrack(st);
  assert.equal(neu.length, old.length); assert.ok(neu.length > 5);
  neu.forEach((r: any, i: number) => {
    const o = old[i];
    assert.equal(r.type, o.type); assert.equal(r.dom, o.dom); assert.equal(r.nTracks, o.nTracks);
    assert.equal(J(r.tracks), J(o.tracks)); assert.equal(r.entry && r.entry.id, o.entry && o.entry.id);
    assert.equal(r.exposures.length, o.exposures.length); assert.equal(J(r.confirmed), J(o.confirmed));
  });
});
test('needsOf matches the legacy dashboard for every initiative', () => {
  const e = loaded(), st = e.dump();
  st.P.forEach((p: any) => assert.equal(J(needsOf(st, p)), J(e.hub.needsOf(p))));
});
