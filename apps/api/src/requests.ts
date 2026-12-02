/* Access requests: validation, rate limiting and the notification message. No identity is verified here; the admin decides. */
import type { AccessRequest, HubData } from './core.ts';

const EMAIL = /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/;
const clip = (v: unknown, n: number) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);

export function cleanRequest(b: any): { ok: true; value: Omit<AccessRequest, 'id' | 'at' | 'status'> } | { ok: false; error: string } {
  const name = clip(b && b.name, 60), email = clip(b && b.email, 120).toLowerCase(), team = clip(b && b.team, 80), reason = clip(b && b.reason, 500);
  const perms = { add: !!(b && b.perms && b.perms.add), edit: !!(b && b.perms && b.perms.edit), delete: !!(b && b.perms && b.perms.delete) };
  if (name.length < 2) return { ok: false, error: 'Enter your name.' };
  if (!EMAIL.test(email)) return { ok: false, error: 'Enter a valid email address.' };
  if (!team) return { ok: false, error: 'Enter your team.' };
  if (reason.length < 10) return { ok: false, error: 'Say briefly what you need access for (at least 10 characters).' };
  if (!perms.add && !perms.edit && !perms.delete) return { ok: false, error: 'Choose at least one permission.' };
  return { ok: true, value: { name, email, team, perms, reason } };
}

/** At most `max` requests per address per hour. In memory, which is enough for one instance. */
export function makeLimiter(max = 5, windowMs = 60 * 60 * 1000) {
  const m = new Map<string, { n: number; t: number }>();
  return (ip: string, now = Date.now()) => {
    const e = m.get(ip);
    if (!e || now - e.t > windowMs) { m.set(ip, { n: 1, t: now }); return false; }
    e.n++; return e.n > max;
  };
}

export const MAX_PENDING = 100;
export const pending = (data: HubData) => (data.accessRequests || []).filter((r) => r.status === 'pending');
export const permList = (p: { add?: boolean; edit?: boolean; delete?: boolean }) => ['add', 'edit', 'delete'].filter((k) => (p as any)[k]).map((k) => k[0].toUpperCase() + k.slice(1)).join(', ');

/** 'text' = {text} (Slack and older Teams connectors). 'teams-card' = an Adaptive Card message for a Teams Workflows webhook. */
export function webhookBody(text: string, format: string): unknown {
  if (format === 'teams-card') return { type: 'message', attachments: [{ contentType: 'application/vnd.microsoft.card.adaptive', content: { $schema: 'http://adaptivecards.io/schemas/adaptive-card.json', type: 'AdaptiveCard', version: '1.4', body: [{ type: 'TextBlock', text, wrap: true }] } }] };
  return { text };
}
