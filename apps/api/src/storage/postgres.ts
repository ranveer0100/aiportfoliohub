import type { HubData } from '../core.ts';
import type { Storage } from './types.ts';
import { RowDiff, fromRows, toRows } from './shape.ts';
import type { Row } from './shape.ts';

/** PostgreSQL adapter (AWS RDS, Azure Database for PostgreSQL, or any Postgres 13+).
 * The `pg` package is loaded only when this adapter is used, so SQLite and JSON need no install.
 * NOT YET RUN against a real database: the build sandbox had no Postgres or npm access. Test it before relying on it. */
export class PostgresStorage implements Storage {
  readonly kind = 'postgres' as const;
  private pool: any; private diff = new RowDiff();
  private constructor() {}
  static async connect(url: string, ssl: boolean): Promise<PostgresStorage> {
    const s = new PostgresStorage();
    let pg: any;
    const mod = 'pg'; // variable specifier: optional dependency, not resolved at type-check time
    try { pg = await import(mod); } catch { throw new Error('STORE=postgres needs the "pg" package: run npm install in the project root.'); }
    const Pool = (pg.default || pg).Pool;
    s.pool = new Pool({ connectionString: url, ssl: ssl ? { rejectUnauthorized: true } : undefined, max: 5 });
    await s.pool.query('CREATE TABLE IF NOT EXISTS hub_meta(k text PRIMARY KEY, v jsonb NOT NULL)');
    await s.pool.query('CREATE TABLE IF NOT EXISTS hub_items(coll text NOT NULL, id text NOT NULL, ord integer NOT NULL, doc jsonb NOT NULL, PRIMARY KEY(coll,id))');
    return s;
  }
  async load(): Promise<HubData | null> {
    const m = await this.pool.query("SELECT v FROM hub_meta WHERE k='core'");
    if (!m.rows.length) return null;
    const r = await this.pool.query('SELECT coll,id,ord,doc FROM hub_items');
    const rows: Row[] = r.rows.map((x: any) => ({ coll: x.coll, id: x.id, ord: x.ord, json: JSON.stringify(x.doc) }));
    this.diff.prime(rows);
    return fromRows(JSON.stringify(m.rows[0].v), rows);
  }
  async save(data: HubData): Promise<void> {
    const { core, rows } = toRows(data), plan = this.diff.plan(rows);
    const c = await this.pool.connect();
    try {
      await c.query('BEGIN');
      for (const r of plan.upserts) await c.query('INSERT INTO hub_items(coll,id,ord,doc) VALUES($1,$2,$3,$4::jsonb) ON CONFLICT (coll,id) DO UPDATE SET ord=EXCLUDED.ord, doc=EXCLUDED.doc', [r.coll, r.id, r.ord, r.json]);
      for (const d of plan.deletes) await c.query('DELETE FROM hub_items WHERE coll=$1 AND id=$2', [d.coll, d.id]);
      await c.query("INSERT INTO hub_meta(k,v) VALUES('core',$1::jsonb) ON CONFLICT (k) DO UPDATE SET v=EXCLUDED.v", [core]);
      await c.query('COMMIT');
    } catch (e) { try { await c.query('ROLLBACK'); } catch { /* connection already failed */ } throw e; }
    finally { c.release(); }
    plan.commit();
  }
  /** Backups are the managed database service's job (point-in-time recovery), so none are reported here. */
  async status(): Promise<{ lastBackupAt: string }> { return { lastBackupAt: '' }; }
  async close(): Promise<void> { await this.pool.end(); }
}
