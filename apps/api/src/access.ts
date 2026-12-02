import type { HubData, StoredUser } from './core.ts';

/* Key hygiene: how old a key is, whether it looks unused, and whether the periodic access review is due. */
export const STALE_UNUSED_DAYS = 90;     // a key not used for this long looks stale
export const NEVER_USED_DAYS = 30;       // a key never used this long after it was issued looks stale
export const REVIEW_EVERY_DAYS = 90;     // the admin should review the list this often
const days = (a: string, b: string) => Math.floor((Date.parse(b) - Date.parse(a)) / 864e5);

export function keyStatus(u: StoredUser, today: string): { ageDays: number; stale: boolean; reason: string } {
  const issued = u.keyAt || u.created;
  const ageDays = Math.max(0, days(issued, today));
  if (u.disabled) return { ageDays, stale: false, reason: '' };
  if (u.lastUsed) { const idle = days(u.lastUsed, today); return idle > STALE_UNUSED_DAYS ? { ageDays, stale: true, reason: 'Not used for ' + idle + ' days' } : { ageDays, stale: false, reason: '' }; }
  return ageDays > NEVER_USED_DAYS ? { ageDays, stale: true, reason: 'Never used, issued ' + ageDays + ' days ago' } : { ageDays, stale: false, reason: '' };
}

export function reviewStatus(data: HubData, today: string): { at: string; by: string; due: boolean; reason: string } {
  const r = data.accessReview;
  const active = data.users.filter((u) => !u.disabled);
  if (!active.length) return { at: r?.at || '', by: r?.by || '', due: false, reason: '' };
  if (r) { const d = days(r.at, today); return { ...r, due: d > REVIEW_EVERY_DAYS, reason: d > REVIEW_EVERY_DAYS ? 'Last reviewed ' + d + ' days ago' : '' }; }
  const oldest = Math.max(...active.map((u) => days(u.created, today)));
  return { at: '', by: '', due: oldest > REVIEW_EVERY_DAYS, reason: oldest > REVIEW_EVERY_DAYS ? 'Never reviewed; the oldest key was issued ' + oldest + ' days ago' : '' };
}
