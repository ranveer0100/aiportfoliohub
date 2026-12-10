/* Teams and Jira adapters: message text, validation, outbox, and the Jira request against a stand-in server. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { cleanDecision, decisionText, record, createJiraIssue, integrationStatus, jiraConnected, teamsConnected } from '../src/integrations.ts';

const cfg = { WEBHOOK_URL: '', JIRA_BASE_URL: '', JIRA_PROJECT: '', JIRA_EMAIL: '', JIRA_TOKEN: '', JIRA_ISSUE_TYPE: 'Epic' };

test('nothing is connected by default, and all four Jira values are needed', () => {
  assert.deepEqual(integrationStatus(cfg), { teams: false, jira: false, jiraProject: '' });
  assert.equal(jiraConnected({ ...cfg, JIRA_BASE_URL: 'https://x.atlassian.net', JIRA_PROJECT: 'AI', JIRA_EMAIL: 'a@b.c' }), false);
  assert.equal(jiraConnected({ ...cfg, JIRA_BASE_URL: 'https://x.atlassian.net', JIRA_PROJECT: 'AI', JIRA_EMAIL: 'a@b.c', JIRA_TOKEN: 't' }), true);
  assert.equal(teamsConnected({ ...cfg, WEBHOOK_URL: 'https://hook' }), true);
});
test('a decision is validated as sent, then cleaned', () => {
  assert.ok('error' in (cleanDecision({ id: '<b>', decision: 'approve' }, 'x') as any));
  assert.ok('error' in (cleanDecision({ id: 'AI-1', decision: 'delete' }, 'x') as any));
  assert.ok('error' in (cleanDecision(null, 'x') as any));
  const d: any = cleanDecision({ id: 'AI-9', decision: 'changes', name: 'A <script>x</script> name', comment: 'line one\nline two', by: 'Pat', parent: 'AI-1' }, 'Reviewer <i>R</i>');
  assert.equal(d.id, 'AI-9'); assert.ok(!/[<>\n]/.test(d.name + d.comment + d.actor));
});
test('the Teams text names the initiative, the decision, the target and the person, with a link', () => {
  const d: any = cleanDecision({ id: 'AI-9', decision: 'extend', name: 'Legal router', parent: 'AI-101', by: 'Pat Doe' }, 'Dana Reviewer');
  const t = decisionText(d, 'https://hub.example.internal/');
  assert.match(t, /AI-9 Legal router approved to extend \(AI-101\) by Dana Reviewer/); assert.match(t, /Submitter: Pat Doe/); assert.match(t, /https:\/\/hub\.example\.internal\/$/);
  const c = decisionText(cleanDecision({ id: 'AI-9', decision: 'changes', comment: 'Add an owner' }, '') as any, '');
  assert.match(c, /returned for changes/); assert.match(c, /Comment: Add an owner/); assert.ok(!/http/.test(c));
  assert.match(decisionText(cleanDecision({ id: 'AI-9', decision: 'merge', parent: 'AI-101' }, '') as any, ''), /merged \(AI-101\)/);
});
test('the outbox keeps the latest 100 entries', () => {
  const data: any = { notifications: [] };
  for (let i = 0; i < 130; i++) record(data, { at: '2026-12-01T00:00:00Z', channel: 'teams', kind: 'approve', ref: 'AI-' + i, text: 't', state: 'not connected' });
  assert.equal(data.notifications.length, 100); assert.equal(data.notifications[0].ref, 'AI-30'); assert.equal(data.notifications[99].ref, 'AI-129');
});
test('the Jira request goes to the Cloud API with the right login and fields', async () => {
  const seen: any[] = [];
  const srv = http.createServer((rq, rs) => { let b = ''; rq.on('data', (c) => { b += c; }); rq.on('end', () => { seen.push({ m: rq.method, u: rq.url, a: rq.headers.authorization, b: JSON.parse(b) }); rs.setHeader('content-type', 'application/json'); rs.statusCode = 201; rs.end(JSON.stringify({ key: 'AI-77' })); }); });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
  const c = { ...cfg, JIRA_BASE_URL: 'http://127.0.0.1:' + (srv.address() as any).port + '/', JIRA_PROJECT: 'AI', JIRA_EMAIL: 'bot@example.com', JIRA_TOKEN: 'tok', JIRA_ISSUE_TYPE: 'Story' };
  const j = await createJiraIssue(c, cleanDecision({ id: 'AI-9', decision: 'approve', name: 'Legal router', by: 'Pat', parent: 'AI-101' }, '') as any);
  srv.close();
  assert.deepEqual(j.key, 'AI-77'); assert.match(j.url, /\/browse\/AI-77$/);
  const r = seen[0]; assert.equal(r.m, 'POST'); assert.equal(r.u, '/rest/api/3/issue'); assert.equal(r.a, 'Basic ' + Buffer.from('bot@example.com:tok').toString('base64'));
  assert.equal(r.b.fields.project.key, 'AI'); assert.equal(r.b.fields.issuetype.name, 'Story'); assert.equal(r.b.fields.summary, 'AI-9 Legal router'); assert.deepEqual(r.b.fields.labels, ['ai-portfolio-hub']);
  assert.equal(r.b.fields.description.type, 'doc'); assert.match(JSON.stringify(r.b.fields.description), /Builds on AI-101/);
});
test('Jira errors become short messages', async () => {
  const srv = http.createServer((rq, rs) => { rq.resume(); rq.on('end', () => { rs.statusCode = (srv as any).code; rs.end((srv as any).body || '{}'); }); });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
  const c = { ...cfg, JIRA_BASE_URL: 'http://127.0.0.1:' + (srv.address() as any).port, JIRA_PROJECT: 'AI', JIRA_EMAIL: 'a@b.c', JIRA_TOKEN: 't' };
  const d: any = cleanDecision({ id: 'AI-9', decision: 'approve' }, '');
  (srv as any).code = 401; await assert.rejects(createJiraIssue(c, d), /Jira answered 401/);
  (srv as any).code = 201; (srv as any).body = '{"key":"not a key"}'; await assert.rejects(createJiraIssue(c, d), /no issue key/);
  srv.close();
});
