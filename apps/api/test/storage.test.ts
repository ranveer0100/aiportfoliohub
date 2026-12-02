import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { RowDiff, fromRows, toRows } from '../src/storage/shape.ts';
import { SqliteStorage } from '../src/storage/sqlite.ts';
import { JsonStorage } from '../src/storage/json.ts';
import { openStorage } from '../src/storage/index.ts';
import type { HubData } from '../src/core.ts';

const sample = (): HubData => ({
  rev: 4, createdAt: '2026-11-12T00:00:00Z',
  state: {
    P: [{ id: 'AI-2', name: 'second' }, { id: 'AI-1', name: 'first' }], CAPS: [{ id: 'C1', name: 'cap' }], TAX: [],
    REG: { tools: [{ id: 'T1', name: 't', capId: 'C1' }], servers: [{ id: 'S1', name: 's' }], decisions: [{ id: 'D-1' }], extra: { keep: true } },
    TYPE_INFO: { Search: { dom: 'Knowledge Core', _rev: 2 } }, EVENTS: [['2026-11-12', 'hello', 'AI-1']], other: 'kept',
  },
  agent: { findings: [], nextId: 3, runs: 1, lastRun: 'x' },
  users: [{ id: 'U-1', name: 'Asha', keyHash: 'h', perms: { add: true, edit: false, delete: false }, created: '2026-11-12' }],
  audit: [{ t: 'now', who: 'Admin', what: 'x' }],
});
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'hubst-'));

test('rows round-trip keeps order, registry extras and unknown top-level keys', () => {
  const d = sample(), { core, rows } = toRows(d);
  assert.deepEqual(fromRows(core, rows), d);
  assert.deepEqual(fromRows(core, rows).state.P.map((x) => x.id), ['AI-2', 'AI-1']);
});
test('RowDiff writes only changed rows and reports deletions', () => {
  const diff = new RowDiff(), a = toRows(sample()).rows;
  const p1 = diff.plan(a); assert.equal(p1.upserts.length, a.length); p1.commit();
  assert.equal(diff.plan(a).upserts.length, 0);
  const d = sample(); d.state.P[0].name = 'changed'; d.state.TAX.push({ id: 'X1' }); d.state.REG.tools = [];
  const p2 = diff.plan(toRows(d).rows);
  assert.deepEqual(p2.upserts.map((r) => r.coll + ':' + r.id).sort(), ['P:AI-2', 'TAX:X1']);
  assert.deepEqual(p2.deletes, [{ coll: 'tools', id: 'T1' }]);
});
test('SQLite adapter: empty start, save, reload, update, delete', async () => {
  const dir = tmp(); let s = new SqliteStorage(dir);
  assert.equal(await s.load(), null);
  await s.save(sample()); await s.close();
  s = new SqliteStorage(dir); const back = await s.load();
  assert.deepEqual(back, sample());
  const d = back!; d.state.P.shift(); d.rev = 5; await s.save(d); await s.close();
  s = new SqliteStorage(dir); const again = (await s.load())!;
  assert.equal(again.rev, 5); assert.deepEqual(again.state.P.map((x) => x.id), ['AI-1']);
  assert.ok(fs.readdirSync(path.join(dir, 'backups')).some((f) => f.startsWith('hub-')));
  await s.close();
});
test('SQLite adapter imports an old state.json once', async () => {
  const dir = tmp(); fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify(sample()));
  const s = new SqliteStorage(dir); assert.deepEqual(await s.load(), sample());
  assert.ok(fs.existsSync(path.join(dir, 'state.json.migrated')) && !fs.existsSync(path.join(dir, 'state.json')));
  await s.close();
});
test('JSON adapter round-trips', async () => {
  const dir = tmp(), s = new JsonStorage(dir);
  assert.equal(await s.load(), null); await s.save(sample()); assert.deepEqual(await s.load(), sample());
});
test('openStorage picks adapters and rejects bad config', async () => {
  const base = { DATA_DIR: tmp(), DATABASE_URL: '', PGSSL: false };
  assert.equal((await openStorage({ ...base, STORE: 'json' })).kind, 'json');
  const sq = await openStorage({ ...base, STORE: 'sqlite' }); assert.equal(sq.kind, 'sqlite'); await sq.close();
  await assert.rejects(openStorage({ ...base, STORE: 'postgres' }), /DATABASE_URL/);
  await assert.rejects(openStorage({ ...base, STORE: 'mysql' }), /Unknown STORE/);
});
