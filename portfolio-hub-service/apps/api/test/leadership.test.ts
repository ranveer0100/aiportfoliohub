/* The leadership page is separate from the main dashboard and only reads Hub data. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import vm from 'node:vm';
import { Engine } from '../src/engine.ts';

const ROOT = path.join(import.meta.dirname, '..', '..', '..');
function lead() {
  const html = fs.readFileSync(path.join(ROOT, 'leadership', 'index.html'), 'utf8');
  const script = html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>'));
  const win: any = {};
  vm.runInNewContext(script, { window: win, document: undefined });
  return win.__lead;
}
const state = () => { const e = new Engine(path.join(ROOT, 'legacy', 'index.html')); e.load(e.seed(), '2026-11-12'); return e.dump(); };

test('model covers every active initiative and counts add up', () => {
  const L = lead(), st = state(), m = L.model(st, '2026-11-12');
  const expected = st.P.filter((p: any) => p.status !== 'Merged' && p.status !== 'draft').length;
  assert.equal(m.rows.length, expected); assert.ok(expected > 5);
  assert.equal(m.sum.total, expected);
  assert.ok(m.sum.ok + m.sum.atRisk <= expected);
  assert.ok(m.lo < m.hi);
});
test('slip is forecast minus target in days, and blocked/at-risk sort first', () => {
  const L = lead(), m = L.model({ P: [
    { id: 'A', name: 'a', status: 'On track', stage: 3, sub: '2026-01-01', target: '2026-06-01', fc: '2026-06-11', risks: [], deps: [] },
    { id: 'B', name: 'b', status: 'Blocked', stage: 2, sub: '2026-02-01', target: '2026-08-01', fc: '2026-08-01', risks: [['bad', 'x']], deps: ['d'] },
  ] }, '2026-11-12');
  assert.equal(m.rows[0].id, 'B'); assert.equal(m.rows.find((r: any) => r.id === 'A').slip, 10);
  assert.equal(m.sum.slipping, 1); assert.equal(m.sum.withRisk, 1);
});
test('rendering escapes text, supports filters and shows detail only when opened', () => {
  const L = lead(), m = L.model({ P: [{ id: 'X', name: '<img onerror=1>', status: 'At risk', track: 'T', stage: 1, sub: '2026-01-01', target: '2026-06-01', fc: '2026-06-01', risks: [['warn', '<b>r</b>']], deps: [] }] }, '2026-11-12');
  const closed = L.rowsHtml(m, m.rows, null), open = L.rowsHtml(m, m.rows, 'X');
  assert.ok(!closed.includes('<img') && closed.includes('&lt;img')); assert.ok(!closed.includes('class="detail"'));
  assert.ok(open.includes('class="detail"') && open.includes('&lt;b&gt;r&lt;/b&gt;'));
  assert.equal(L.filtered(m, { track: 'Nope' }).length, 0); assert.equal(L.filtered(m, { risk: true }).length, 1);
  assert.ok(L.rowsHtml(m, [], null).includes('No initiatives match'));
});
test('the original dashboard file is not changed by the leadership page', () => {
  const s = fs.readFileSync(path.join(ROOT, 'legacy', 'index.html'), 'utf8');
  assert.ok(!s.includes('Leadership view') && !s.includes('__lead'));
});
