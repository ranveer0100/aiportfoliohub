/* Restore the Hub's database from a daily backup. Stop the service first.
 *   node apps/api/src/restore.ts <backup-file.db> [data-dir]
 * The current database is kept next to it as hub.db.before-restore-<time>, so a restore can itself be undone. */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export interface RestoreResult { initiatives: number; capabilities: number; tools: number; auditEntries: number; keptAs: string }

export function restoreBackup(backup: string, dataDir: string): RestoreResult {
  if (!fs.existsSync(backup)) throw new Error('Backup file not found: ' + backup);
  // Prove the backup is a readable Hub database before touching anything.
  const probe = new DatabaseSync(backup, { readOnly: true });
  let counts: RestoreResult;
  try {
    const core = probe.prepare("SELECT v FROM meta WHERE k='core'").get();
    if (!core) throw new Error('This file is not a Hub backup (no core record).');
    const n = (c: string) => (probe.prepare('SELECT COUNT(*) AS n FROM items WHERE coll=?').get(c) as { n: number }).n;
    counts = { initiatives: n('P'), capabilities: n('CAPS'), tools: n('tools'), auditEntries: n('audit'), keptAs: '' };
  } finally { probe.close(); }
  const db = path.join(dataDir, 'hub.db');
  fs.mkdirSync(dataDir, { recursive: true });
  if (fs.existsSync(db)) {
    counts.keptAs = db + '.before-restore-' + new Date().toISOString().replace(/[:.]/g, '-');
    fs.copyFileSync(db, counts.keptAs);
  }
  for (const ext of ['-wal', '-shm']) fs.rmSync(db + ext, { force: true });  // stale write-ahead files would replay over the restored data
  fs.copyFileSync(backup, db);
  return counts;
}

if (import.meta.url === 'file://' + process.argv[1]) {
  const [backup, dir] = process.argv.slice(2);
  if (!backup) { console.error('Usage: node apps/api/src/restore.ts <backup-file.db> [data-dir]'); process.exit(2); }
  try {
    const r = restoreBackup(backup, dir || process.env.DATA_DIR || path.join(import.meta.dirname, '..', '..', '..', 'data'));
    console.log('Restored. ' + r.initiatives + ' initiatives, ' + r.capabilities + ' capabilities, ' + r.tools + ' tools, ' + r.auditEntries + ' activity entries.');
    if (r.keptAs) console.log('The previous database was kept as ' + r.keptAs);
    console.log('Start the service and check the data.');
  } catch (e: any) { console.error(e.message); process.exit(1); }
}
