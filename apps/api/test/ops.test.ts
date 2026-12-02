/* Operational safeguards: audit chain, key hygiene, health, backup copy and restore. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { appendAudit, auditCsv, verifyAudit, AUDIT_MAX } from '../src/audit.ts';
import { keyStatus, reviewStatus } from '../src/access.ts';
import { healthOf } from '../src/health.ts';
import { restoreBackup } from '../src/restore.ts';
import { SqliteStorage } from '../src/storage/sqlite.ts';
import type { HubData } from '../src/core.ts';

const data = (): HubData => ({ rev: 1, createdAt: 'x', state: { P: [{ id: 'AI-1', name: 'a' }], CAPS: [], TAX: [], REG: { tools: [], servers: [] }, TYPE_INFO: {}, EVENTS: [] }, agent: { findings: [], nextId: 1, runs: 0, lastRun: '' }, users: [], audit: [] });
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'hubops-'));

test('audit chain verifies, and editing or removing an earlier entry is detected', () => {
  const d = data(); for (let i = 0; i < 5; i++) appendAudit(d, 'Asha', 'Changed item ' + i, ['P:AI-' + i]);
  assert.deepEqual(verifyAudit(d), { ok: true, entries: 5, legacy: 0, firstBad: null });
  d.audit[1].what = 'Changed item 99';
  assert.equal(verifyAudit(d).ok, false); assert.equal(verifyAudit(d).firstBad, 2);
  const e = data(); for (let i = 0; i < 4; i++) appendAudit(e, 'A', 'x' + i); e.audit.splice(1, 1);
  assert.equal(verifyAudit(e).ok, false);
});
test('audit: older unhashed entries are legacy, not failures; trimming keeps the chain valid; CSV escapes quotes', () => {
  const d = data(); d.audit.push({ t: 'old', who: 'Admin', what: 'before chaining' });
  appendAudit(d, 'Asha', 'say "hi"', ['P:AI-1']);
  assert.deepEqual(verifyAudit(d), { ok: true, entries: 2, legacy: 1, firstBad: null });
  assert.match(auditCsv(d), /"say ""hi"""/);
  const big = data(); for (let i = 0; i < AUDIT_MAX + 5; i++) appendAudit(big, 'A', 'x');
  assert.equal(big.audit.length, AUDIT_MAX); assert.ok(big.auditBase); assert.equal(verifyAudit(big).ok, true);
});
test('key hygiene: new keys are fine, idle and never-used keys are flagged, disabled keys are not', () => {
  const u = (o: object) => ({ id: 'U-1', name: 'A', keyHash: 'h', perms: { add: true, edit: false, delete: false }, created: '2026-01-01', ...o });
  assert.equal(keyStatus(u({ created: '2026-11-01' }), '2026-11-12').stale, false);
  assert.match(keyStatus(u({ created: '2026-08-01' }), '2026-11-12').reason, /Never used/);
  assert.match(keyStatus(u({ lastUsed: '2026-06-01' }), '2026-11-12').reason, /Not used for 164 days/);
  assert.equal(keyStatus(u({ lastUsed: '2026-11-01' }), '2026-11-12').stale, false);
  assert.equal(keyStatus(u({ disabled: true }), '2026-11-12').stale, false);
  assert.equal(keyStatus(u({ keyAt: '2026-11-10' }), '2026-11-12').ageDays, 2);
});
test('access review: due when never reviewed for 90+ days or last review is old; clears when reviewed', () => {
  const d = data(); assert.equal(reviewStatus(d, '2026-11-12').due, false);
  d.users.push({ id: 'U-1', name: 'A', keyHash: 'h', perms: { add: true, edit: false, delete: false }, created: '2026-06-01' });
  assert.equal(reviewStatus(d, '2026-11-12').due, true);
  d.accessReview = { at: '2026-10-20', by: 'Admin' }; assert.equal(reviewStatus(d, '2026-11-12').due, false);
  assert.equal(reviewStatus(d, '2027-02-01').due, true);
});
test('health: problems fail the check; warnings do not', () => {
  const base = { rev: 3, storage: 'sqlite', uptimeMs: 5 * 60000, agentIntervalMin: 15, agentLastRunMs: 0, agentLastRun: '', lastSaveOk: true, saveFailures: 0, lastSaveError: '', lastBackupAt: '', accessReviewDue: false, auditOk: true, now: Date.now() };
  assert.equal(healthOf(base).ok, true);
  assert.equal(healthOf({ ...base, agentLastRunMs: base.now - 60 * 60000 }).ok, false);
  const failed = healthOf({ ...base, lastSaveOk: false, lastSaveError: 'disk full' }); assert.equal(failed.ok, false); assert.match(failed.problems[0], /disk full/);
  const warn = healthOf({ ...base, accessReviewDue: true, auditOk: false }); assert.equal(warn.ok, true); assert.equal(warn.status, 'warning'); assert.equal(warn.warnings.length, 2);
  assert.match(healthOf({ ...base, uptimeMs: 40 * 36e5, lastBackupAt: new Date(base.now - 50 * 36e5).toISOString() }).warnings[0], /50 hours old/);
});
test('backup is copied off the primary folder and a restore brings the data back', async () => {
  const dir = tmp(), copy = tmp();
  let s = new SqliteStorage(dir, copy); const d = data(); d.users = []; appendAudit(d, 'Admin', 'first');
  await s.save(d);
  assert.ok(fs.readdirSync(copy).some((f) => f.startsWith('hub-')), 'daily backup copied to the second location');
  assert.ok((await s.status()).lastBackupAt, 'status reports the last backup time');
  const backup = path.join(dir, 'backups', fs.readdirSync(path.join(dir, 'backups')).find((f) => f.startsWith('hub-'))!);
  d.state.P.push({ id: 'AI-2', name: 'added after the backup' }); await s.save(d); await s.close();
  const r = restoreBackup(backup, dir);
  assert.equal(r.initiatives, 1); assert.ok(r.keptAs && fs.existsSync(r.keptAs), 'previous database is kept');
  s = new SqliteStorage(dir); const back = (await s.load())!; await s.close();
  assert.deepEqual(back.state.P.map((x) => x.id), ['AI-1']); assert.equal(back.audit.length, 1); assert.equal(verifyAudit(back).ok, true);
  assert.throws(() => restoreBackup(path.join(dir, 'nope.db'), dir), /not found/);
  const junk = path.join(dir, 'junk.db'); fs.writeFileSync(junk, 'not a database'); assert.throws(() => restoreBackup(junk, dir));
});
