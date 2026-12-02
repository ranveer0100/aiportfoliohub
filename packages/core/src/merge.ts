import { COLL, arrOf } from './collections.ts';
import { unionLog } from './patch.ts';
import type { Collection, HubState, Item, Patch } from './types.ts';

/* Field-level merge. When someone saves an item from an old copy, the server compares three versions of each field:
 * what the saver started from (base), what they saved (mine) and what is stored now (theirs).
 *   - saver did not change it       -> keep what is stored now (other people's change survives)
 *   - only the saver changed it     -> take the saver's value
 *   - both made the same change     -> fine
 *   - both changed it differently   -> a real clash, a person must choose
 * Only real clashes are sent back to a person. */
export interface FieldClash { field: string; mine: unknown; theirs: unknown }
export interface ItemClash { coll: Collection; id: string; name: string; fields: FieldClash[] | null; theirs: Item }
const SKIP = new Set(['id', '_rev', '_by']);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function mergeItem(base: Item, mine: Item, theirs: Item): { merged: Item; clashes: FieldClash[] } {
  const merged: Record<string, unknown> = { id: theirs.id };
  const clashes: FieldClash[] = [];
  const keys = new Set([...Object.keys(base), ...Object.keys(mine), ...Object.keys(theirs)]);
  keys.forEach((f) => {
    if (SKIP.has(f)) return;
    let v: unknown;
    if (f === 'agent') v = theirs[f] !== undefined ? theirs[f] : mine[f];                    // the agent's notes are never the saver's to change
    else if (f === 'log' && Array.isArray(mine[f]) && Array.isArray(theirs[f])) v = unionLog(theirs[f], mine[f]);   // decision logs only grow
    else if (same(mine[f], base[f])) v = theirs[f];
    else if (same(theirs[f], base[f]) || same(theirs[f], mine[f])) v = mine[f];
    else { clashes.push({ field: f, mine: mine[f], theirs: theirs[f] }); v = theirs[f]; }
    if (v !== undefined) merged[f] = v;
  });
  merged._rev = theirs._rev; merged._by = theirs._by;
  return { merged: merged as Item, clashes };
}

/** True when the stored item has changed since the saver loaded it. */
export const isStale = (cur: Item, mine: Item) => (cur._rev || 0) > (mine._rev || 0);

/** Merges stale items in a patch (in place) where the saver sent their starting copy in `patch.bases`. Returns the items
 * that really clash. Items with no starting copy fall back to the older rule: stale is a clash unless only the agent changed it. */
export function resolvePatch(state: HubState, patch: Patch): { clashes: ItemClash[]; merged: { coll: Collection; id: string }[] } {
  const clashes: ItemClash[] = [], merged: { coll: Collection; id: string }[] = [];
  COLL.forEach((c) => {
    const list = patch.up[c];
    if (!list) return;
    list.forEach((item, i) => {
      const cur: Item | undefined = c === 'types' ? (state.TYPE_INFO[item.id] ? ({ id: item.id, ...state.TYPE_INFO[item.id] } as Item) : undefined) : arrOf(state, c).find((y) => y.id === item.id);
      if (!cur || !isStale(cur, item)) return;
      const base = patch.bases && patch.bases[c] && patch.bases[c]![item.id];
      if (!base) { if (cur._by !== 'agent') clashes.push({ coll: c, id: item.id, name: String(cur.name || item.id), fields: null, theirs: cur }); return; }
      const r = mergeItem(base, item, cur);
      if (r.clashes.length) { clashes.push({ coll: c, id: item.id, name: String(cur.name || item.id), fields: r.clashes, theirs: cur }); return; }
      list[i] = r.merged; merged.push({ coll: c, id: item.id });
    });
  });
  return { clashes, merged };
}
