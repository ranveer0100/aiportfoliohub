import { useState } from 'react';
import { signIn } from '../api.ts';
import { useHub } from '../hub.tsx';

/** Shows who is signed in, or the sign-in box for read-only visitors. */
export function AccessBar() {
  const { me } = useHub();
  const [key, setKey] = useState('');
  const [msg, setMsg] = useState('');
  if (me.open) return <div className="banner">Open mode: the server has no admin key, so anyone can add, edit and delete. Set API_TOKEN to turn on permissions.</div>;
  if (me.role === 'viewer') {
    return (
      <form className="banner row" onSubmit={async (e) => {
        e.preventDefault();
        if (!key.trim()) return;
        if (await signIn(key.trim())) location.reload(); else setMsg('That key is not right.');
      }}>
        <span><b>Read-only view.</b> To add, edit or delete, sign in with the access key the admin gave you.</span>
        <input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="Access key" autoComplete="off" aria-label="Access key" />
        <button className="btn primary sm" type="submit">Sign in</button>
        {msg ? <span className="err">{msg}</span> : null}
      </form>
    );
  }
  const allowed = (['add', 'edit', 'delete'] as const).filter((k) => me.perms[k]).map((k) => k[0].toUpperCase() + k.slice(1)).join(', ') || 'view only';
  return <p className="muted small">Signed in as <b>{me.name}</b> ({me.role === 'admin' ? 'Admin' : allowed}) · <a href="/logout">Sign out</a></p>;
}
