import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanRequest, makeLimiter, webhookBody, permList } from '../src/requests.ts';

const good = { name: ' Ravi ', email: 'Ravi@Example.com ', team: 'Billing', reason: 'Register our MCP server', perms: { add: true } };
test('cleanRequest trims, lowercases the email and normalises permissions', () => {
  const r: any = cleanRequest(good); assert.equal(r.ok, true);
  assert.equal(r.value.name, 'Ravi'); assert.equal(r.value.email, 'ravi@example.com'); assert.deepEqual(r.value.perms, { add: true, edit: false, delete: false });
});
test('cleanRequest rejects bad input with a reason', () => {
  for (const bad of [{ ...good, name: '' }, { ...good, email: 'x' }, { ...good, team: '' }, { ...good, reason: 'short' }, { ...good, perms: {} }, null])
    assert.equal((cleanRequest(bad) as any).ok, false);
});
test('cleanRequest strips control characters and caps length', () => {
  const r: any = cleanRequest({ ...good, reason: 'a\u0000b'.repeat(400) }); assert.ok(!/\u0000/.test(r.value.reason)); assert.ok(r.value.reason.length <= 500);
});
test('limiter blocks after the maximum and resets after the window', () => {
  const l = makeLimiter(2, 1000);
  assert.equal(l('a', 0), false); assert.equal(l('a', 1), false); assert.equal(l('a', 2), true); assert.equal(l('b', 2), false); assert.equal(l('a', 2000), false);
});
test('webhook bodies: plain text and Teams Adaptive Card', () => {
  assert.deepEqual(webhookBody('hi', 'text'), { text: 'hi' });
  const c: any = webhookBody('hi', 'teams-card'); assert.equal(c.attachments[0].contentType, 'application/vnd.microsoft.card.adaptive'); assert.equal(c.attachments[0].content.body[0].text, 'hi');
  assert.equal(permList({ add: true, delete: true }), 'Add, Delete');
});
