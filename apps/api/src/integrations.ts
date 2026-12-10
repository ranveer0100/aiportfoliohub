/*
 * Outbound integrations: Microsoft Teams and Jira.
 * Both work as dummies until they are configured. A dummy records what it would have sent in the outbox,
 * so you can see the flow work before anything is connected. Nothing here is required to run the Hub.
 *
 *   Teams  set WEBHOOK_URL (and WEBHOOK_FORMAT=teams-card for a Teams Workflows webhook).
 *   Jira   set JIRA_BASE_URL, JIRA_PROJECT, JIRA_EMAIL and JIRA_TOKEN. JIRA_ISSUE_TYPE defaults to Epic.
 *
 * The Jira call follows Atlassian's Cloud REST API (POST /rest/api/3/issue, basic auth with an API token).
 * It has been tested only against a local stand-in server, not against a real Jira. Check it on first connect.
 */
import type { HubData } from './core.ts';

export interface OutboxEntry { at: string; channel: 'teams' | 'jira'; kind: string; ref: string; text: string; state: 'sent' | 'failed' | 'not connected'; detail?: string }
export interface IntegrationCfg { WEBHOOK_URL: string; JIRA_BASE_URL: string; JIRA_PROJECT: string; JIRA_EMAIL: string; JIRA_TOKEN: string; JIRA_ISSUE_TYPE: string }

export const teamsConnected = (c: IntegrationCfg) => !!c.WEBHOOK_URL;
export const jiraConnected = (c: IntegrationCfg) => !!(c.JIRA_BASE_URL && c.JIRA_PROJECT && c.JIRA_EMAIL && c.JIRA_TOKEN);
export const integrationStatus = (c: IntegrationCfg) => ({ teams: teamsConnected(c), jira: jiraConnected(c), jiraProject: jiraConnected(c) ? c.JIRA_PROJECT : '' });

const MAX_OUTBOX = 100;
/** Keeps the last 100 entries, newest last. */
export function record(data: HubData, e: OutboxEntry): void {
  const list = data.notifications || (data.notifications = []);
  list.push(e); if (list.length > MAX_OUTBOX) list.splice(0, list.length - MAX_OUTBOX);
}
const clean = (s: unknown, n: number) => String(s ?? '').replace(/[<>\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

export interface Decision { id: string; decision: string; name: string; by: string; parent: string; comment: string; actor: string }
export function cleanDecision(b: any, actor: string): Decision | { error: string } {
  const id = String((b && b.id) ?? '').trim(), decision = String((b && b.decision) ?? '').trim();   // checked as sent, not after cleaning
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,59}$/.test(id)) return { error: 'bad id' };
  if (!['approve', 'reuse', 'extend', 'keep', 'merge', 'changes', 'jira'].includes(decision)) return { error: 'bad decision' };
  return { id, decision, name: clean(b.name, 160), by: clean(b.by, 80), parent: clean(b.parent, 60), comment: clean(b.comment, 400), actor: clean(actor, 80) };
}
const VERB: Record<string, string> = { approve: 'approved to discovery', reuse: 'approved to reuse', extend: 'approved to extend', keep: 'kept as a separate initiative', merge: 'merged', changes: 'returned for changes' };
/** The Teams message for a board decision. Plain text, no links to anything private. */
export function decisionText(d: Decision, publicUrl: string): string {
  const base = 'AI Portfolio Hub: ' + d.id + (d.name ? ' ' + d.name : '') + ' ' + (VERB[d.decision] || 'updated');
  const to = d.parent && ['reuse', 'extend', 'merge'].includes(d.decision) ? ' (' + d.parent + ')' : '';
  const who = d.actor ? ' by ' + d.actor : '';
  const note = d.comment ? '. Comment: ' + d.comment : '';
  const sub = d.by ? ' Submitter: ' + d.by + '.' : '';
  const link = publicUrl ? ' ' + publicUrl.replace(/\/$/, '') + '/' : '';
  return base + to + who + note + '.' + sub + link;
}

export function jiraDescription(d: Decision): unknown {
  const t = 'Created by the AI Portfolio Hub for ' + d.id + (d.name ? ' ' + d.name : '') + (d.by ? '. Submitted by ' + d.by : '') + (d.parent ? '. Builds on ' + d.parent : '') + '.';
  return { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] };
}
/** Creates one issue. Throws with a short message on any failure. */
export async function createJiraIssue(c: IntegrationCfg, d: Decision, f: typeof fetch = fetch): Promise<{ key: string; url: string }> {
  const base = c.JIRA_BASE_URL.replace(/\/$/, '');
  const r = await f(base + '/rest/api/3/issue', {
    method: 'POST', signal: AbortSignal.timeout(10000),
    headers: { 'content-type': 'application/json', accept: 'application/json', authorization: 'Basic ' + Buffer.from(c.JIRA_EMAIL + ':' + c.JIRA_TOKEN).toString('base64') },
    body: JSON.stringify({ fields: { project: { key: c.JIRA_PROJECT }, summary: (d.id + ' ' + d.name).trim().slice(0, 240), issuetype: { name: c.JIRA_ISSUE_TYPE || 'Epic' }, description: jiraDescription(d), labels: ['ai-portfolio-hub'] } }),
  });
  if (!r.ok) throw new Error('Jira answered ' + r.status);
  const j: any = await r.json().catch(() => ({}));
  if (!j || !/^[A-Z][A-Z0-9_]*-\d+$/.test(String(j.key || ''))) throw new Error('Jira gave no issue key');
  return { key: j.key, url: base + '/browse/' + j.key };
}

/** The Teams message when an initiative is submitted: it names the track and who has to approve. */
export function submittedText(it: { id: string; name?: string; init?: string; dept?: string; track?: string }, owner: string, publicUrl: string, resubmitted: boolean): string {
  const where = [it.dept, it.track].filter(Boolean).map((x) => clean(x, 60)).join(' · ');
  const link = publicUrl ? ' ' + publicUrl.replace(/\/$/, '') + '/' : '';
  return 'AI Portfolio Hub: ' + clean(it.id, 40) + ' ' + clean(it.name, 160) + (resubmitted ? ' was resubmitted' : ' was submitted') + (it.init ? ' by ' + clean(it.init, 80) : '') + (where ? ' (' + where + ')' : '') + '. ' + (owner ? 'Waiting for ' + clean(owner, 80) + ', the track owner.' : 'No track owner is set, so the board decides.') + link;
}
