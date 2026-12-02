import fs from 'node:fs';
import path from 'node:path';
import type { HubData } from '../core.ts';
import type { Storage } from './types.ts';

/** The original single-file store. Kept for Node versions without SQLite and for simple local use. */
export class JsonStorage implements Storage {
  readonly kind = 'json' as const;
  private file: string; private lastBackup = 0; private dir: string;
  constructor(dir: string) { this.dir = dir; this.file = path.join(dir, 'state.json'); fs.mkdirSync(path.join(dir, 'backups'), { recursive: true }); }
  async load(): Promise<HubData | null> { try { return JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { return null; } }
  async save(data: HubData): Promise<void> {
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data));
    fs.renameSync(tmp, this.file);
    const now = Date.now();
    if (now - this.lastBackup < 10 * 60 * 1000) return;
    this.lastBackup = now;
    const day = new Date().toISOString().slice(0, 10), dir = path.join(this.dir, 'backups');
    fs.copyFileSync(this.file, path.join(dir, 'state-' + day + '.json'));
    const files = fs.readdirSync(dir).filter((f) => f.startsWith('state-')).sort();
    files.slice(0, Math.max(0, files.length - 14)).forEach((f) => fs.unlinkSync(path.join(dir, f)));
  }
  async status(): Promise<{ lastBackupAt: string }> {
    const dir = path.join(this.dir, 'backups');
    const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((x) => x.startsWith('state-')) : [];
    const newest = files.map((x) => fs.statSync(path.join(dir, x)).mtimeMs).sort((a, b) => b - a)[0];
    return { lastBackupAt: newest ? new Date(newest).toISOString() : '' };
  }
  async close(): Promise<void> { /* nothing to release */ }
}
