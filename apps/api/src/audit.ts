import crypto from 'node:crypto';
import type { AuditEntry, HubData } from './core.ts';

/* A tamper-evident activity log. Each entry carries the hash of the one before it, so changing or deleting an
 * earlier entry breaks every later hash and verifyAudit reports where. This detects edits to the log; it does not
 * stop someone with write access to the database from rewriting the whole chain, so it is not an audit-grade record. */
export const AUDIT_MAX = 20000;
const sha = (e: AuditEntry, prev: string) => crypto.createHash('sha256').update([e.n, e.t, e.who, e.what, (e.ids || []).join(','), prev].join('|')).digest('hex');

export function appendAudit(data: HubData, who: string, what: string, ids: string[] = []): AuditEntry {
  const last = data.audit[data.audit.length - 1];
  const prev = (last && last.hash) || data.auditBase || '';
  const e: AuditEntry = { n: ((last && last.n) || 0) + 1, t: new Date().toISOString(), who, what, ids: ids.slice(0, 30), prev };
  e.hash = sha(e, prev);
  data.audit.push(e);
  if (data.audit.length > AUDIT_MAX) { const cut = data.audit.splice(0, data.audit.length - AUDIT_MAX); data.auditBase = cut[cut.length - 1].hash || data.auditBase || ''; }
  return e;
}

/** Entries written before chaining existed have no hash and are counted as legacy, not as failures. */
export function verifyAudit(data: HubData): { ok: boolean; entries: number; legacy: number; firstBad: number | null } {
  let prev = data.auditBase || '', legacy = 0, firstBad: number | null = null;
  for (const e of data.audit) {
    if (!e.hash) { legacy++; continue; }
    if (e.prev !== prev || sha(e, prev) !== e.hash) { firstBad = e.n ?? null; break; }
    prev = e.hash;
  }
  return { ok: firstBad === null, entries: data.audit.length, legacy, firstBad };
}

const q = (s: unknown) => '"' + String(s ?? '').replace(/"/g, '""') + '"';
export function auditCsv(data: HubData): string {
  return ['n,when_utc,who,what,items,hash'].concat(data.audit.map((e) => [e.n ?? '', q(e.t), q(e.who), q(e.what), q((e.ids || []).join(' ')), e.hash ?? ''].join(','))).join('\n') + '\n';
}
