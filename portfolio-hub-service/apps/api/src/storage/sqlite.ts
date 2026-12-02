import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { HubData } from '../core.ts';
import type { Storage } from './types.ts';
import { RowDiff, fromRows, toRows } from './shape.ts';
import type { Row } from './shape.ts';

/** SQLite ("database lite"): one file, no server. Uses Node's built-in node:sqlite (Node 22.5+). */
export class SqliteStorage implements Storage {
  readonly kind = 'sqlite' as const;
  private db: DatabaseSync; private diff = new RowDiff(); private lastBackup = 0; private file: string; private dir: string; private copyDir: string;
  constructor(dir: string, copyDir = '') {
    this.dir = dir; this.copyDir = copyDir;
    this.file = path.join(dir, 'hub.db');
    fs.mkdirSync(path.join(dir, 'backups'), { recursive: true });
    this.db = new DatabaseSync(this.file);
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;');
    this.db.exec('CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT NOT NULL);' +
      'CREATE TABLE IF NOT EXISTS items(coll TEXT NOT NULL, id TEXT NOT NULL, ord INTEGER NOT NULL, json TEXT NOT NULL, PRIMARY KEY(coll,id));');
  }
  async load(): Promise<HubData | null> {
    const row = this.db.prepare("SELECT v FROM meta WHERE k='core'").get() as { v: string } | undefined;
    if (!row) return this.migrateJson();
    const rows = this.db.prepare('SELECT coll,id,ord,json FROM items').all() as unknown as Row[];
    this.diff.prime(rows);
    return fromRows(row.v, rows);
  }
  /** First start after upgrading from the older single-file store: import state.json once. */
  private async migrateJson(): Promise<HubData | null> {
    const legacy = path.join(this.dir, 'state.json');
    if (!fs.existsSync(legacy)) return null;
    const data = JSON.parse(fs.readFileSync(legacy, 'utf8')) as HubData;
    await this.save(data);
    fs.renameSync(legacy, legacy + '.migrated');
    return data;
  }
  async save(data: HubData): Promise<void> {
    const { core, rows } = toRows(data), plan = this.diff.plan(rows), db = this.db;
    db.exec('BEGIN');
    try {
      const up = db.prepare('INSERT OR REPLACE INTO items(coll,id,ord,json) VALUES(?,?,?,?)');
      const del = db.prepare('DELETE FROM items WHERE coll=? AND id=?');
      plan.upserts.forEach((r) => up.run(r.coll, r.id, r.ord, r.json));
      plan.deletes.forEach((d) => del.run(d.coll, d.id));
      db.prepare("INSERT OR REPLACE INTO meta(k,v) VALUES('core',?)").run(core);
      db.exec('COMMIT');
    } catch (e) { try { db.exec('ROLLBACK'); } catch { /* already rolled back */ } throw e; }
    plan.commit();
    this.backup();
  }
  private backup(): void {
    const now = Date.now();
    if (now - this.lastBackup < 10 * 60 * 1000) return;
    this.lastBackup = now;
    const dir = path.join(this.dir, 'backups'), f = path.join(dir, 'hub-' + new Date().toISOString().slice(0, 10) + '.db');
    try { fs.rmSync(f, { force: true }); this.db.exec("VACUUM INTO '" + f.replace(/'/g, "''") + "'"); } catch (e: any) { console.error('backup failed', e.message); return; }
    const files = fs.readdirSync(dir).filter((x) => x.startsWith('hub-')).sort();
    files.slice(0, Math.max(0, files.length - 14)).forEach((x) => fs.unlinkSync(path.join(dir, x)));
    // Optional second copy on another disk or a mounted network share, so a lost host does not lose the backups.
    if (this.copyDir) { try { fs.mkdirSync(this.copyDir, { recursive: true }); fs.copyFileSync(f, path.join(this.copyDir, path.basename(f))); } catch (e: any) { console.error('off-host backup copy failed', e.message); } }
  }
  async status(): Promise<{ lastBackupAt: string }> {
    const dir = path.join(this.dir, 'backups');
    const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((x) => x.startsWith('hub-')) : [];
    const newest = files.map((x) => fs.statSync(path.join(dir, x)).mtimeMs).sort((a, b) => b - a)[0];
    return { lastBackupAt: newest ? new Date(newest).toISOString() : '' };
  }
  async close(): Promise<void> { this.db.close(); }
}
