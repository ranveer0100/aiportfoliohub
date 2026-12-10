/* Row shape shared by the SQL adapters: collections become one row per item, everything else stays in one
 * JSON "core" document. Keeping this here means the SQLite and Postgres adapters cannot drift apart. */
import { COLL, itemsOf } from '../core.ts';
import type { AccessRequest, AgentState, AuditEntry, Collection, HubData, HubState, StoredUser } from '../core.ts';

/** Collections plus the activity log, which is stored one row per entry so a save appends instead of rewriting it. */
export type RowColl = Collection | 'audit';
export interface Row { coll: RowColl; id: string; ord: number; json: string }
interface Core { rev: number; createdAt: string; agent: AgentState; users: StoredUser[]; audit?: AuditEntry[]; auditBase?: string; accessReview?: { at: string; by: string }; accessRequests?: AccessRequest[]; settings?: { showTools?: boolean }; sessionEpoch?: number; revokedUsers?: Record<string, number>; ssoPeople?: Record<string, { name: string; at: string }>; notifications?: any[]; rest: Record<string, any> }

export function toRows(data: HubData): { core: string; rows: Row[] } {
  const st = data.state, it = itemsOf(st);
  const rest: Record<string, any> = { ...st };
  (['P', 'CAPS', 'TAX', 'TYPE_INFO'] as const).forEach((k) => delete rest[k]);
  rest.REG = { ...st.REG }; (['tools', 'servers', 'decisions'] as const).forEach((k) => delete rest.REG[k]);
  const core: Core = { rev: data.rev, createdAt: data.createdAt, agent: data.agent, users: data.users || [], auditBase: data.auditBase, accessReview: data.accessReview, accessRequests: data.accessRequests, settings: data.settings, sessionEpoch: data.sessionEpoch, revokedUsers: data.revokedUsers, ssoPeople: data.ssoPeople, notifications: data.notifications, rest };
  const rows: Row[] = [];
  COLL.forEach((c) => it[c].forEach((x, i) => rows.push({ coll: c, id: x.id, ord: i, json: JSON.stringify(x) })));
  (data.audit || []).forEach((e, i) => rows.push({ coll: 'audit', id: String(e.n ?? i + 1).padStart(9, '0'), ord: i, json: JSON.stringify(e) }));
  return { core: JSON.stringify(core), rows };
}

export function fromRows(coreJson: string, rows: Row[]): HubData {
  const core: Core = JSON.parse(coreJson);
  const by = (c: Collection) => rows.filter((r) => r.coll === c).sort((a, b) => a.ord - b.ord).map((r) => JSON.parse(r.json));
  const st: any = core.rest || {};
  st.P = by('P'); st.CAPS = by('CAPS'); st.TAX = by('TAX');
  st.REG = { ...st.REG, tools: by('tools'), servers: by('servers'), decisions: by('decisions') };
  st.TYPE_INFO = {}; by('types').forEach((x) => { const id = x.id; delete x.id; st.TYPE_INFO[id] = x; });
  const auditRows = rows.filter((r) => r.coll === 'audit').sort((a, b) => a.ord - b.ord).map((r) => JSON.parse(r.json) as AuditEntry);
  // Older databases kept the log inside the core document; those entries have no hash and are treated as legacy.
  return { rev: core.rev, createdAt: core.createdAt, state: st as HubState, agent: core.agent, users: core.users || [], audit: auditRows.length ? auditRows : (core.audit || []), ...(core.auditBase ? { auditBase: core.auditBase } : {}), ...(core.accessReview ? { accessReview: core.accessReview } : {}), ...(core.accessRequests ? { accessRequests: core.accessRequests } : {}), ...(core.settings ? { settings: core.settings } : {}), ...(core.sessionEpoch ? { sessionEpoch: core.sessionEpoch } : {}), ...(core.revokedUsers ? { revokedUsers: core.revokedUsers } : {}), ...(core.ssoPeople ? { ssoPeople: core.ssoPeople } : {}), ...(core.notifications ? { notifications: core.notifications } : {}) };
}

/** Remembers what is already stored so a save writes only changed rows. */
export class RowDiff {
  private sig = new Map<string, string>();
  prime(rows: Row[]): void { this.sig.clear(); rows.forEach((r) => this.sig.set(r.coll + '|' + r.id, r.ord + '#' + r.json)); }
  plan(rows: Row[]): { upserts: Row[]; deletes: { coll: RowColl; id: string }[]; commit: () => void } {
    const now = new Map(rows.map((r) => [r.coll + '|' + r.id, r]));
    const upserts = rows.filter((r) => this.sig.get(r.coll + '|' + r.id) !== r.ord + '#' + r.json);
    const deletes = [...this.sig.keys()].filter((k) => !now.has(k)).map((k) => { const i = k.indexOf('|'); return { coll: k.slice(0, i) as RowColl, id: k.slice(i + 1) }; });
    return { upserts, deletes, commit: () => { this.prime(rows); } };
  }
}
