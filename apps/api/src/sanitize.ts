/*
 * Defence in depth against stored script injection. The dashboard escapes text when it draws it, but some fields (ids, states,
 * versions, owners) end up inside HTML attributes and class names. So on every write:
 *   - ids must be plain (letters, digits, dot, dash, underscore)
 *   - no text may contain < > or control characters
 *   - fields other than free-text ones may not contain quotes or backticks either
 * Only values that are new or changed are checked, so existing data is never blocked.
 */
import { COLL, arrOf } from './core.ts';
import type { HubState, Patch } from './core.ts';

const ID = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,59}$/;
const CTRL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const ANGLE = /[<>]/;
const QUOTES = /["'`]/;
/** Fields that hold sentences or names and may contain quotes. They are still checked for < > and control characters. */
const FREE = new Set(['name', 'problem', 'outcome', 'desc', 'description', 'why', 'reason', 'note', 'notes', 'text', 'detail', 'title', 'summary', 'inp', 'out', 'in', 'comment', 'message', 'body', 'scope', 'capabilities', 'value', 'risks', 'deps', 'log', 'follow', 'dept', 'biz', 'init', 'deliv', 'owner', 'plat', 'by']);
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

function walk(v: any, key: string, where: string, out: string[]): void {
  if (typeof v === 'string') {
    if (CTRL.test(v) || ANGLE.test(v)) out.push(where + ' contains characters that are not allowed (< > or control characters)');
    else if (!FREE.has(key) && QUOTES.test(v)) out.push(where + ' (' + key + ') may not contain quotes');
  } else if (Array.isArray(v)) v.forEach((x) => walk(x, key, where, out));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) {
    if (k.startsWith('_')) continue;
    if (ANGLE.test(k) || QUOTES.test(k) || CTRL.test(k)) out.push(where + ' has a field name with characters that are not allowed');
    walk(x, k, where, out);
  }
}

/** Null when the patch is clean, otherwise a message for the person saving. */
export function unsafe(state: HubState, body: Patch): string | null {
  const out: string[] = [];
  for (const c of COLL) {
    for (const id of (body.del[c] || [])) if (!ID.test(String(id))) out.push('A deleted id is not valid');
    for (const x of (body.up[c] || [])) {
      const label = c + ' ' + String(x.id).slice(0, 40);
      if (!ID.test(String(x.id))) { out.push(label + ': ids may contain only letters, digits, dot, dash and underscore'); continue; }
      const cur: any = c === 'types' ? (state.TYPE_INFO[x.id] ? { id: x.id, ...state.TYPE_INFO[x.id] } : null) : arrOf(state, c).find((y: any) => y.id === x.id);
      for (const [k, v] of Object.entries<any>(x)) {
        if (k.startsWith('_')) continue;
        if (cur && same(cur[k], v)) continue;
        walk({ [k]: v }, '', label, out);
      }
    }
  }
  return out.length ? 'Not saved. ' + out[0] + (out.length > 1 ? ' (and ' + (out.length - 1) + ' more)' : '') + '.' : null;
}
