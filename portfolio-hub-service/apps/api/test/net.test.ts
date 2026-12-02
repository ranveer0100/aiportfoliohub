import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clientIp } from '../src/net.ts';

const req = (xff?: string) => ({ headers: xff === undefined ? {} : { 'x-forwarded-for': xff }, socket: { remoteAddress: '10.0.0.5' } });
test('without trust, the socket address is used and the header is ignored', () => {
  assert.equal(clientIp(req('1.2.3.4'), false), '10.0.0.5');
});
test('with trust, the last forwarded entry is used, not a forged first one', () => {
  assert.equal(clientIp(req('9.9.9.9, 192.168.1.20'), true), '192.168.1.20');
  assert.equal(clientIp(req('192.168.1.20'), true), '192.168.1.20');
});
test('with trust but no header, falls back to the socket address', () => {
  assert.equal(clientIp(req(), true), '10.0.0.5');
});
