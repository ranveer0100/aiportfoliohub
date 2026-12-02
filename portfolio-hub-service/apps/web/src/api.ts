import type { AuditEntry, Finding, HubState, Me, Patch, Perms, PublicUser } from '@hub/core';

/** Thrown for any non-2xx reply. `message` is safe to show to the person. */
export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const r = await fetch(url, {
    method, credentials: 'same-origin',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let j: any = null;
  try { j = await r.json(); } catch { /* empty body */ }
  if (!r.ok) throw new ApiError(r.status, (j && (j.message || j.error)) || 'Request failed (' + r.status + ')');
  return j as T;
}

export interface Meta { rev: number; agent: { open: number; lastRun: string; [k: string]: unknown }; [k: string]: unknown }
export interface KeyInfo { keyAt: string; keyAgeDays: number; stale: boolean; staleReason: string }
export interface Review { at: string; by: string; due: boolean; reason: string }
export interface AuditCheck { ok: boolean; entries: number; legacy: number; firstBad: number | null }
export interface UsersReply { users: (PublicUser & KeyInfo)[]; audit: AuditEntry[]; review: Review; auditCheck: AuditCheck }
export interface Health { ok: boolean; status: 'ok' | 'warning' | 'problem'; problems: string[]; warnings: string[]; storage: string; agentAgeMin: number; lastBackupAt: string; backupAgeH: number | null; saveFailures: number }
export interface KeyReply { user: PublicUser; key: string }

export const api = {
  me: () => call<Me>('GET', '/api/me'),
  /** /healthz answers 503 with the same body when something needs action, so read the body whatever the status. */
  health: async (): Promise<Health> => (await fetch('/healthz', { credentials: 'same-origin' })).json(),
  markReviewed: () => call<{ review: Review }>('POST', '/api/admin/access-review', {}),
  meta: () => call<Meta>('GET', '/api/meta'),
  state: () => call<{ rev: number; state: HubState }>('GET', '/api/state'),
  findings: () => call<{ findings: Finding[] }>('GET', '/api/agent/findings'),
  patch: (p: Patch) => call<{ rev: number; state: HubState; conflicts: number }>('POST', '/api/patch', p),
  runAgent: () => call<{ rev: number }>('POST', '/api/agent/run', {}),
  ack: (id: string) => call<{ ok: boolean }>('POST', '/api/agent/findings/' + id + '/ack', {}),
  users: () => call<UsersReply>('GET', '/api/admin/users'),
  createUser: (name: string, perms: Partial<Perms>) => call<KeyReply>('POST', '/api/admin/users', { name, perms }),
  updateUser: (id: string, change: { perms?: Perms; disabled?: boolean; resetKey?: boolean; remove?: boolean }) => call<KeyReply>('POST', '/api/admin/users/' + id, change),
};

/** Sign in with an access key. The server sets an HttpOnly cookie; returns false when the key is wrong. */
export async function signIn(key: string): Promise<boolean> {
  const r = await fetch('/login', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'token=' + encodeURIComponent(key), redirect: 'manual', credentials: 'same-origin' });
  return !(r.status === 401 || r.status === 429);
}
