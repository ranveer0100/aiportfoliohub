/*
 * Roles for people who sign in with Okta.
 *   Admin        everything, including Delete and the Access page
 *   Reviewer     Add, and Edit any item, including board decisions
 *   Contributor  Add, and Edit only items they own; board fields stay with Reviewers
 * Access keys keep their own Add / Edit / Delete flags and are not affected by anything here.
 */
import { COLL, arrOf } from './core.ts';
import type { HubState, Patch } from './core.ts';

export type HubRole = 'admin' | 'reviewer' | 'contributor';
export interface RoleCfg { OKTA_GROUP_ADMIN: string; OKTA_GROUP_REVIEWER: string; OKTA_GROUP_CONTRIBUTOR: string }

const norm = (s: unknown) => String(s ?? '').trim().toLowerCase();
const list = (v: string) => v.split(',').map(norm).filter(Boolean);

/** The highest role the person's Okta groups give. Null means signed in but not allowed to use the Hub. */
export function roleFromGroups(groups: unknown, c: RoleCfg): HubRole | null {
  const g = new Set((Array.isArray(groups) ? groups : typeof groups === 'string' ? [groups] : []).map(norm));
  const has = (v: string) => list(v).some((x) => g.has(x));
  if (has(c.OKTA_GROUP_ADMIN)) return 'admin';
  if (has(c.OKTA_GROUP_REVIEWER)) return 'reviewer';
  if (!c.OKTA_GROUP_CONTRIBUTOR || has(c.OKTA_GROUP_CONTRIBUTOR)) return 'contributor';
  return null;
}

export const ROLE_LABEL: Record<HubRole, string> = { admin: 'Admin', reviewer: 'Reviewer', contributor: 'Contributor' };
export const permsFor = (r: HubRole) => ({ add: true, edit: true, delete: r === 'admin' });

/** Fields a Contributor may not change, even on an item they own: board decisions and what the agent writes. */
const PROTECTED: Record<string, string[]> = {
  P: ['gate', 'follow', 'stage', 'flags', 'agent', 'reuse', 'jira'],
  CAPS: ['state', 'mat'],
  servers: ['golden'],
};
/** Collections a Contributor can only add to. */
const REVIEWER_ONLY = new Set(['decisions', 'types']);
/** Fields anyone may change on someone else's item, because normal use of the Hub does it (for example, adding your initiative to a type request). */
const OPEN_FIELDS: Record<string, string[]> = { TAX: ['inits'], tools: ['extendedBy'], CAPS: ['ad'], P: ['related'] };
const OWNER_FIELDS = ['init', 'biz', 'deliv', 'owner'];
const STATUS_OWNER_SET = new Set(['On track', 'At risk', 'Blocked']);
const IGNORE = new Set(['_rev', '_by', '_cb']);
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export interface Who { name: string; email?: string; nameUnique?: boolean }

/** The creator, or a named owner on the item matching the person's name or email. */
export function owns(item: any, me: Who): boolean {
  const e = norm(me.email), n = norm(me.name);
  if (e && norm(item._cb) === e) return true;
  return OWNER_FIELDS.some((f) => { const v = norm(item[f]); return !!v && (v === e || (!!n && me.nameUnique !== false && v === n)); });
}

function changedFields(cur: any, next: any): string[] {
  const keys = new Set([...Object.keys(cur), ...Object.keys(next)].filter((k) => !IGNORE.has(k)));
  return [...keys].filter((k) => !same(cur[k], next[k]));
}

/** Null when the patch is allowed for a signed-in person, otherwise a message to show them. */
export function denied(role: HubRole, who: Who, state: HubState, body: Patch): string | null {
  if (role === 'admin') return null;
  if (COLL.some((c) => (body.del[c] || []).length)) return 'Only an admin can delete.';
  if (role === 'reviewer') return null;
  for (const c of COLL) {
    for (const x of (body.up[c] || [])) {
      const cur: any = c === 'types' ? (state.TYPE_INFO[x.id] ? { id: x.id, ...state.TYPE_INFO[x.id] } : null) : arrOf(state, c).find((y: any) => y.id === x.id);
      if (!cur) { const w = newItemRule(c, x); if (w) return w; continue; }   // a new item: Add is allowed, but it must start in the first state
      const ch = changedFields(cur, x);
      if (!ch.length) continue;
      const name = x.name || x.id;
      if (REVIEWER_ONLY.has(c)) return 'Only a Reviewer can change ' + name + '.';
      const open = OPEN_FIELDS[c] || [];
      if (ch.every((f) => open.includes(f))) continue;
      if (!owns(cur, who)) return 'You can edit only items you own. ' + name + ' belongs to someone else; ask its owner or a Reviewer.';
      // The owner of an initiative the board returned may resubmit it: back to Awaiting review at Intake, with the board's own fields untouched.
      if (c === 'P' && cur.status === 'Returned' && x.status === 'Awaiting review' && x.stage === 0 && same(cur.gate, x.gate) && same(cur.jira, x.jira) && same(cur.agent, x.agent)) continue;
      const prot = (PROTECTED[c] || []).filter((f) => ch.includes(f));
      if (prot.length) return 'Only a Reviewer can change ' + prot.join(', ') + ' on ' + name + '.';
      if (c === 'P' && ch.includes('status') && !(STATUS_OWNER_SET.has(cur.status) && STATUS_OWNER_SET.has(x.status))) return 'Only a Reviewer can move ' + name + ' in or out of the review states.';
    }
  }
  return null;
}

/** A Contributor can add items but not skip the board: new items must start where the normal flow starts them. */
function newItemRule(c: string, x: any): string | null {
  const name = x.name || x.id, empty = (v: unknown) => v == null || (typeof v === 'object' && Object.keys(v as object).length === 0) || v === '';
  if (c === 'types') return 'Only a Reviewer can add a type to the taxonomy.';
  if (c === 'P') {
    if (x.stage != null && x.stage !== 0) return 'A new initiative must start at Intake (' + name + ').';
    if (x.status != null && !['Awaiting review', 'Requested', 'draft'].includes(x.status)) return 'A new initiative must start as Awaiting review (' + name + ').';
    if (!empty(x.gate)) return 'A new initiative cannot arrive with board gates already set (' + name + ').';
    if (x.jira) return 'A new initiative cannot arrive with a Jira link already set (' + name + ').';
  }
  if (c === 'CAPS') {
    if (x.state != null && x.state !== 'Proposed') return 'A new capability must start as Proposed (' + name + ').';
    if (x.mat != null && x.mat !== 'Emerging') return 'A new capability must start as Emerging (' + name + ').';
  }
  if (c === 'servers' && !empty(x.golden)) return 'Only a Reviewer can mark a server as a golden template (' + name + ').';
  if (c === 'TAX' && x.state != null && x.state !== 'Open') return 'A new type request must start as Open (' + name + ').';
  return null;
}

/** After a save: new items record who created them, and existing items keep their original creator even if a client sent something else. */
export function stampOwner(prev: HubState, next: HubState, body: Patch, creator: string): void {
  COLL.forEach((c) => {
    if (c === 'types') return;
    const before = new Map(arrOf(prev, c).map((y: any) => [y.id, y._cb]));
    (body.up[c] || []).forEach((x) => {
      const it: any = arrOf(next, c).find((y: any) => y.id === x.id); if (!it) return;
      if (!before.has(x.id)) { if (creator) it._cb = creator; else delete it._cb; }
      else if (before.get(x.id) !== undefined) it._cb = before.get(x.id); else delete it._cb;
    });
  });
}
