/* The Catalog lists every initiative, capability and tool under a pipeline domain. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { Engine } from '../src/engine.ts';

const LEGACY = path.join(import.meta.dirname, '..', '..', '..', 'legacy', 'index.html');
function loaded() {
  const e = new Engine(LEGACY);
  e.load(e.seed(), '2026-11-12'); e.hub.addConductExample(); e.hub.addMcpReuseExample();
  return e;
}
test('catalog includes all three kinds (tools switched on), each with a domain or "Not mapped"', () => {
  const e = loaded(); e.hub.setFeatures({ tools: true }); const L = e.hub.catalogEntries();
  const kinds = new Set(L.map((x: any) => x.kind));
  assert.ok(kinds.has('Initiative') && kinds.has('Capability') && kinds.has('Tool'));
  L.forEach((x: any) => { assert.ok(x.id && x.name); assert.ok(typeof x.dom === 'string' && x.dom.length); });
  assert.equal(L.filter((x: any) => x.kind === 'Tool').length, e.hub.REG.tools.length);
});
test('catalog view and filters render without error', () => {
  const e = loaded(), h = e.hub, dom = h.catalogEntries()[0].dom;
  assert.ok(h.catalogView().includes('Catalog'));
  h.S.ctk = 'Tool'; assert.ok(!h.catalogBody().includes('>Initiative<'));
  h.S.ctk = ''; h.S.ctd = dom; assert.ok(h.catalogBody().length > 50);
  h.S.ctd = ''; h.S.ctq = 'zzzz-no-such-thing'; assert.ok(h.catalogBody().includes('may be new'));
});
