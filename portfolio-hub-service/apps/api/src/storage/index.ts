import type { Storage } from './types.ts';
export type { Storage } from './types.ts';

export interface StorageConfig { STORE: string; DATA_DIR: string; DATABASE_URL: string; PGSSL: boolean; BACKUP_COPY_DIR?: string }

/** Picks the adapter from configuration. Adapters are loaded lazily so unused ones need nothing installed. */
export async function openStorage(cfg: StorageConfig): Promise<Storage> {
  if (cfg.STORE === 'postgres') {
    if (!cfg.DATABASE_URL) throw new Error('STORE=postgres needs DATABASE_URL.');
    return (await import('./postgres.ts')).PostgresStorage.connect(cfg.DATABASE_URL, cfg.PGSSL);
  }
  if (cfg.STORE === 'json') return new (await import('./json.ts')).JsonStorage(cfg.DATA_DIR);
  if (cfg.STORE === 'sqlite') {
    try { return new (await import('./sqlite.ts')).SqliteStorage(cfg.DATA_DIR, cfg.BACKUP_COPY_DIR || ''); }
    catch (e: any) { throw new Error('SQLite is not available (needs Node 22.5+): ' + e.message + '. Set STORE=json or STORE=postgres.'); }
  }
  throw new Error('Unknown STORE "' + cfg.STORE + '". Use sqlite, postgres or json.');
}
