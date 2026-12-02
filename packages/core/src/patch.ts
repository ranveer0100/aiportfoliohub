import { COLL, arrOf, itemsOf } from './collections.ts';
import type { Collection, HubState, Item, Need, Patch } from './types.ts';

const strip = (x: Item): string => { const o: any = { ...x }; delete o._rev; delete o._by; return JSON.stringify(o); };

/** Stamp every item that differs from the previous state with the new revision, and with who changed it
 * (`_by`, for example the agent). */
export function stampDiff(prev: HubState, next: HubState, rev: number, by = ''): void {
  const a = itemsOf(prev), b = itemsOf(next);
  void b;
  COLL.forEach((c) => {
    const before = new Map(a[c].map((x) => [x.id, strip(x)]));
    if (c === 'types') {
      Object.keys(next.TYPE_INFO).forEach((k) => {
        const cur: any = { id: k, ...next.TYPE_INFO[k] }; delete cur._rev; delete cur._by;
        if (before.get(k) !== JSON.stringify(cur)) { next.TYPE_INFO[k]._rev = rev; (next.TYPE_INFO[k] as any)._by = by; }
      });
    } else {
      arrOf(next, c).forEach((x) => { if (before.get(x.id) !== strip(x)) { x._rev = rev; x._by = by; } });
    }
  });
}

/** Items in a patch that someone else has changed since the saver last loaded them. A change made only by the agent
 * is not a conflict (its notes are kept when the patch is applied); a change by a person is, so nobody is overwritten silently. */
export function detectConflicts(state: HubState, patch: Patch): { coll: Collection; id: string }[] {
  const out: { coll: Collection; id: string }[] = [];
  COLL.forEach((c) => {
    (patch.up[c] || []).forEach((item: any) => {
      const cur: any = c === 'types' ? (state.TYPE_INFO[item.id] ? { ...state.TYPE_INFO[item.id] } : null) : arrOf(state, c).find((y) => y.id === item.id);
      if (cur && (cur._rev || 0) > (item._rev || 0) && cur._by !== 'agent') out.push({ coll: c, id: item.id });
    });
  });
  return out;
}

export function unionLog(a: any[] = [], b: any[] = []): any[] {
  const seen = new Set<string>(); const out: any[] = [];
  [...a, ...b].forEach((l) => { const k = JSON.stringify(l); if (!seen.has(k)) { seen.add(k); out.push(l); } });
  return out;
}

/** Apply a client patch item by item. The client's version wins on a conflict, except the agent's own
 * annotations and the decision log, which are kept from the server. Returns the number of conflicts. */
export function applyPatch(state: HubState, patch: Patch, rev: number, by = ''): number {
  let conflicts = 0;
  COLL.forEach((c) => {
    (patch.up[c] || []).forEach((item: any) => {
      if (c === 'types') {
        const cur = state.TYPE_INFO[item.id];
        const o: any = { ...item }; delete o.id;
        if (cur && (cur._rev || 0) > (item._rev || 0)) conflicts++;
        o._rev = rev; o._by = by; state.TYPE_INFO[item.id] = o; return;
      }
      const arr = arrOf(state, c);
      const i = arr.findIndex((y) => y.id === item.id);
      const merged: any = { ...item };
      if (i >= 0) {
        const cur: any = arr[i];
        if ((cur._rev || 0) > (item._rev || 0)) {
          conflicts++;
          if (c === 'P') { merged.agent = cur.agent || merged.agent; merged.log = unionLog(cur.log, merged.log); }
        }
      }
      merged._rev = rev; merged._by = by;
      if (i >= 0) arr[i] = merged; else arr.push(merged);
    });
    (patch.del[c] || []).forEach((id) => {
      if (c === 'types') { delete state.TYPE_INFO[id]; return; }
      const arr = arrOf(state, c); const i = arr.findIndex((y) => y.id === id); if (i >= 0) arr.splice(i, 1);
    });
  });
  return conflicts;
}

/** Reject bodies that could alter object prototypes or are structurally wrong. Returns '' when valid and
 * normalises missing up/del to empty objects. */
export function validatePatch(p: any): string {
  const bad = (o: any, d: number): boolean => {
    if (d > 12) return true;
    if (o && typeof o === 'object') {
      for (const k of Object.keys(o)) { if (k === '__proto__' || k === 'constructor' || k === 'prototype') return true; if (bad(o[k], d + 1)) return true; }
    }
    return false;
  };
  if (!p || typeof p !== 'object' || bad(p, 0)) return 'invalid body';
  p.up = p.up || {}; p.del = p.del || {}; p.bases = p.bases || {};
  for (const c of Object.keys(p.bases)) {
    const b = p.bases[c];
    if (!COLL.includes(c as Collection) || !b || typeof b !== 'object' || Array.isArray(b)) return 'invalid bases';
    if (Object.values(b).some((x) => !x || typeof x !== 'object' || Array.isArray(x))) return 'invalid bases';
  }
  for (const c of Object.keys(p.up)) {
    if (!COLL.includes(c as Collection) || !Array.isArray(p.up[c])) return 'invalid collection ' + c;
    for (const x of p.up[c]) {
      if (!x || typeof x.id !== 'string' || x.id.length > 80) return 'invalid item id';
      if (c === 'P' && !/^AI-\d+$/.test(x.id)) return 'invalid initiative id';
    }
  }
  for (const c of Object.keys(p.del)) {
    if (!COLL.includes(c as Collection) || !Array.isArray(p.del[c]) || p.del[c].some((id: unknown) => typeof id !== 'string')) return 'invalid deletes';
    if (c === 'P' || c === 'CAPS') return 'initiatives and capabilities cannot be deleted';
  }
  return '';
}

/** Which permissions a patch needs: Add for new ids, Edit for existing ids, Delete for any removal. */
export function patchNeeds(state: HubState, body: Patch): Need[] {
  const need = new Set<Need>();
  COLL.forEach((c) => {
    (body.up[c] || []).forEach((x) => {
      const exists = c === 'types' ? !!state.TYPE_INFO[x.id] : arrOf(state, c).some((y) => y.id === x.id);
      need.add(exists ? 'edit' : 'add');
    });
    if ((body.del[c] || []).length) need.add('delete');
  });
  return [...need];
}
