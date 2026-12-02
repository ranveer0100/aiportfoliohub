/*
 * Okta sign-in: OpenID Connect authorization code flow with PKCE, using only Node built-ins.
 * The Hub redirects to Okta, Okta redirects back to <PUBLIC_URL>/auth/callback with a code, the Hub exchanges it for an
 * ID token, checks the token's signature and claims, and sets a signed cookie holding the person's name, email and role.
 * Roles come from Okta groups at sign-in; a change in Okta applies the next time the person signs in.
 */
import crypto from 'node:crypto';
import type { HubRole } from './roles.ts';

export interface SsoCfg { OKTA_ISSUER: string; OKTA_CLIENT_ID: string; OKTA_CLIENT_SECRET: string; OKTA_GROUPS_CLAIM: string; OKTA_ALLOW_HTTP: boolean; PUBLIC_URL: string }
export const SESSION_HOURS = 4;

const b64u = (b: Buffer | string) => Buffer.from(b).toString('base64url');
const fromB64u = (s: string) => Buffer.from(s, 'base64url');
export const enabled = (c: SsoCfg) => !!(c.OKTA_ISSUER && c.OKTA_CLIENT_ID && c.PUBLIC_URL);
export const redirectUri = (c: SsoCfg) => c.PUBLIC_URL.replace(/\/$/, '') + '/auth/callback';

/* ---- signed session cookie ---- */
export interface Session { email: string; name: string; role: HubRole; exp: number; iat?: number; ep?: number }
export function signSession(s: Session, secret: string): string {
  const body = b64u(JSON.stringify(s));
  return body + '.' + crypto.createHmac('sha256', secret).update('hub-sso|' + body).digest('base64url');
}
export function readSession(v: string | undefined, secret: string, now = Date.now()): Session | null {
  if (!v || !secret) return null;
  const [body, sig] = v.split('.'); if (!body || !sig) return null;
  const want = crypto.createHmac('sha256', secret).update('hub-sso|' + body).digest('base64url');
  const a = Buffer.from(sig), b = Buffer.from(want);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try { const s = JSON.parse(fromB64u(body).toString()) as Session; return s && s.email && s.role && s.exp > now ? s : null; } catch { return null; }
}

/* ---- discovery and signing keys, cached ---- */
interface Disc { issuer: string; authorization_endpoint: string; token_endpoint: string; jwks_uri: string }
let disc: { at: number; d: Disc } | null = null, jwks: { at: number; keys: any[] } | null = null;
const okUrl = (u: string, c: SsoCfg) => u.startsWith('https://') || (c.OKTA_ALLOW_HTTP && u.startsWith('http://'));
async function getJson(url: string, c: SsoCfg, init?: RequestInit) {
  if (!okUrl(url, c)) throw new Error('refusing a non-https address');
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error('HTTP ' + r.status + ' from ' + new URL(url).host);
  return r.json();
}
export async function discovery(c: SsoCfg): Promise<Disc> {
  if (disc && Date.now() - disc.at < 3600e3) return disc.d;
  const d = await getJson(c.OKTA_ISSUER + '/.well-known/openid-configuration', c) as Disc;
  if (d.issuer !== c.OKTA_ISSUER) throw new Error('issuer mismatch in discovery');
  disc = { at: Date.now(), d }; return d;
}
async function keyFor(kid: string, c: SsoCfg) {
  const find = () => jwks?.keys.find((k) => k.kid === kid);
  if (!jwks || Date.now() - jwks.at > 3600e3 || !find()) { const j = await getJson((await discovery(c)).jwks_uri, c); jwks = { at: Date.now(), keys: j.keys || [] }; }
  const k = find(); if (!k) throw new Error('unknown signing key');
  return crypto.createPublicKey({ key: k, format: 'jwk' });
}
export const resetCaches = () => { disc = null; jwks = null; };

/* ---- ID token ---- */
export async function verifyIdToken(token: string, c: SsoCfg, nonce: string, now = Date.now()): Promise<Record<string, any>> {
  const parts = String(token).split('.'); if (parts.length !== 3) throw new Error('malformed token');
  const head = JSON.parse(fromB64u(parts[0]).toString());
  if (head.alg !== 'RS256') throw new Error('unexpected signing algorithm');
  const key = await keyFor(head.kid, c);
  if (!crypto.verify('RSA-SHA256', Buffer.from(parts[0] + '.' + parts[1]), key, fromB64u(parts[2]))) throw new Error('bad signature');
  const p = JSON.parse(fromB64u(parts[1]).toString());
  if (p.iss !== c.OKTA_ISSUER) throw new Error('wrong issuer');
  const aud = Array.isArray(p.aud) ? p.aud : [p.aud]; if (!aud.includes(c.OKTA_CLIENT_ID)) throw new Error('wrong audience');
  if (!(p.exp * 1000 > now - 60e3)) throw new Error('token expired');
  if (p.iat && p.iat * 1000 > now + 5 * 60e3) throw new Error('token issued in the future');
  if (!nonce || p.nonce !== nonce) throw new Error('nonce mismatch');
  return p;
}

/* ---- login transaction ---- */
const pending = new Map<string, { verifier: string; nonce: string; t: number }>();
export function begin(c: SsoCfg): { state: string; nonce: string; verifier: string; challenge: string } {
  const state = crypto.randomBytes(18).toString('base64url'), nonce = crypto.randomBytes(18).toString('base64url'), verifier = crypto.randomBytes(48).toString('base64url');
  const now = Date.now(); pending.forEach((v, k) => { if (now - v.t > 10 * 60e3) pending.delete(k); });
  if (pending.size > 2000) throw new Error('too many sign-ins in progress');
  pending.set(state, { verifier, nonce, t: now });
  return { state, nonce, verifier, challenge: crypto.createHash('sha256').update(verifier).digest('base64url') };
}
export async function authorizeUrl(c: SsoCfg, t: { state: string; nonce: string; challenge: string }): Promise<string> {
  const u = new URL((await discovery(c)).authorization_endpoint);
  Object.entries({ client_id: c.OKTA_CLIENT_ID, response_type: 'code', scope: 'openid profile email groups', redirect_uri: redirectUri(c), state: t.state, nonce: t.nonce, code_challenge: t.challenge, code_challenge_method: 'S256' }).forEach(([k, v]) => u.searchParams.set(k, v));
  return u.toString();
}
/** Exchanges the code and returns the verified identity claims. The state is single-use. */
export async function finish(c: SsoCfg, code: string, state: string): Promise<Record<string, any>> {
  const tx = pending.get(state); pending.delete(state);
  if (!tx || Date.now() - tx.t > 10 * 60e3) throw new Error('sign-in expired or unknown');
  const form = new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri(c), client_id: c.OKTA_CLIENT_ID, code_verifier: tx.verifier });
  if (c.OKTA_CLIENT_SECRET) form.set('client_secret', c.OKTA_CLIENT_SECRET);
  const tok = await getJson((await discovery(c)).token_endpoint, c, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: form });
  if (!tok.id_token) throw new Error('no id_token in the response');
  return verifyIdToken(tok.id_token, c, tx.nonce);
}
