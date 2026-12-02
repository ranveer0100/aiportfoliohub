import { useCallback, useEffect, useState } from 'react';
import type { AuditEntry } from '@hub/core';
import { api, ApiError } from '../api.ts';
import type { AuditCheck, KeyInfo, Review, UsersReply } from '../api.ts';
import type { PublicUser } from '@hub/core';
import { PageHeader } from '../components/ui.tsx';
import { useHub } from '../hub.tsx';

type PermKey = 'add' | 'edit' | 'delete';
const KEYS: PermKey[] = ['add', 'edit', 'delete'];
const label = (k: PermKey) => k[0].toUpperCase() + k.slice(1);

/** Admin only: give people a key and choose what they may do. Keys are shown once; only a hash is stored. */
export function AccessPage() {
  const { me } = useHub();
  const [users, setUsers] = useState<(PublicUser & KeyInfo)[]>([]);
  const [review, setReview] = useState<Review | null>(null);
  const [chain, setChain] = useState<AuditCheck | null>(null);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [name, setName] = useState('');
  const [perms, setPerms] = useState({ add: true, edit: false, delete: false });
  const [shown, setShown] = useState<{ name: string; key: string } | null>(null);
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    try { const r: UsersReply = await api.users(); setUsers(r.users); setAudit(r.audit); setReview(r.review); setChain(r.auditCheck); setLoaded(true); }
    catch (e) { setMsg(e instanceof ApiError ? e.message : 'Could not load access.'); }
  }, []);
  useEffect(() => { if (me.role === 'admin') void load(); }, [me.role, load]);

  if (me.role !== 'admin') return <><PageHeader title="Access" sub="Only the admin can assign access." /><div className="empty">Sign in with the admin key to manage access.</div></>;

  const run = async (fn: () => Promise<void>) => { try { setMsg(''); await fn(); await load(); } catch (e) { setMsg(e instanceof ApiError ? e.message : 'Failed.'); } };

  return (
    <>
      <PageHeader title="Access" sub="You are the admin. Anyone can view without signing in. Add, Edit and Delete work only for people you give a key and permissions to." />
      {shown ? <div className="banner"><b>Access key for {shown.name}:</b> <code>{shown.key}</code><br />Copy it now and send it to them privately. It is shown once and the Hub keeps only a hash. <button className="btn sm" type="button" onClick={() => setShown(null)}>Done</button></div> : null}
      {msg ? <div className="banner bad" role="alert">{msg}</div> : null}
      <section className="block">
        <h2>Give someone access</h2>
        <p className="muted">Add lets them submit new items. Edit lets them change existing items, including approving and answering requests. Delete lets them remove items.</p>
        <div className="filters">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Person's name" maxLength={60} aria-label="Person's name" />
          {KEYS.map((k) => <label key={k}><input type="checkbox" checked={perms[k]} onChange={(e) => setPerms({ ...perms, [k]: e.target.checked })} /> {label(k)}</label>)}
          <button className="btn primary" type="button" onClick={() => void run(async () => {
            if (!name.trim()) throw new ApiError(400, "Enter the person's name.");
            const r = await api.createUser(name.trim(), perms); setShown({ name: r.user.name, key: r.key }); setName('');
          })}>Create access key</button>
        </div>
      </section>
      {review ? (
        <div className="banner row">
          <span>{review.at ? 'Access last reviewed ' + review.at + '. ' : 'The access list has not been reviewed yet. '}{review.due ? <b>A review is due: {review.reason}. </b> : 'Review it every 90 days. '}</span>
          <button className={'btn sm' + (review.due ? ' primary' : '')} type="button" onClick={() => void run(async () => { await api.markReviewed(); })}>Mark access reviewed</button>
        </div>
      ) : null}
      <section className="block">
        <h2>People with access ({users.length})</h2>
        {users.length === 0 ? <p className="muted">{loaded ? 'No one yet. Everyone else is read-only.' : 'Loading.'}</p> : (
          <div className="scroll"><table className="tab"><thead><tr><th>Person</th><th>Permissions (select to toggle)</th><th>Key age</th><th>Last used</th><th></th></tr></thead>
            <tbody>{users.map((u) => (
              <tr key={u.id}>
                <td><b>{u.name}</b><div className="id">{u.id}{u.disabled ? ' · disabled' : ''}</div></td>
                <td><span className="row">{KEYS.map((k) => <button key={k} type="button" className={'btn sm' + (u.perms[k] ? ' primary' : '')} aria-pressed={u.perms[k]} onClick={() => void run(async () => { await api.updateUser(u.id, { perms: { ...u.perms, [k]: !u.perms[k] } }); })}>{label(k)}</button>)}</span></td>
                <td className="muted">{u.keyAgeDays} days old<div className="small">issued {u.keyAt}</div></td><td className="muted">{u.lastUsed || 'Never'}{u.stale ? <div><span className="pill warn">{u.staleReason}</span></div> : null}</td>
                <td><span className="row">
                  <button className="btn sm" type="button" onClick={() => void run(async () => { const r = await api.updateUser(u.id, { resetKey: true }); setShown({ name: u.name, key: r.key }); })}>New key</button>
                  <button className="btn sm" type="button" onClick={() => void run(async () => { await api.updateUser(u.id, { disabled: !u.disabled }); })}>{u.disabled ? 'Enable' : 'Disable'}</button>
                  <button className="btn sm" type="button" onClick={() => { if (window.confirm('Remove access for ' + u.name + '?')) void run(async () => { await api.updateUser(u.id, { remove: true }); }); }}>Remove</button>
                </span></td>
              </tr>
            ))}</tbody></table></div>
        )}
      </section>
      <section className="block">
        <h2>Recent activity</h2>
        <p className="muted">Access changes and saved edits with the items affected, most recent first. Entries are chained so edits to earlier entries are detectable{chain ? <>: <b>{chain.ok ? 'chain intact (' + chain.entries + ' entries' + (chain.legacy ? ', ' + chain.legacy + ' older unchained' : '') + ')' : 'chain broken at entry ' + chain.firstBad}</b></> : null}. It is a working log, not an audit-grade record. <a href="/api/admin/audit.csv">Download as CSV</a></p>
        {audit.length === 0 ? <p className="muted">Nothing yet.</p> : (
          <div className="scroll"><table className="tab"><thead><tr><th>When (UTC)</th><th>Who</th><th>What</th></tr></thead>
            <tbody>{audit.map((a, i) => <tr key={i}><td className="muted">{a.t.slice(0, 16).replace('T', ' ')}</td><td>{a.who}</td><td>{a.what}{a.ids && a.ids.length ? <div className="small muted">{a.ids.slice(0, 6).join(', ')}{a.ids.length > 6 ? ' and ' + (a.ids.length - 6) + ' more' : ''}</div> : null}</td></tr>)}</tbody></table></div>
        )}
      </section>
    </>
  );
}
