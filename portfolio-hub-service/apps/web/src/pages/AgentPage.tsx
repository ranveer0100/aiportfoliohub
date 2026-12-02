import { useEffect, useState } from 'react';
import { api, ApiError } from '../api.ts';
import type { Health } from '../api.ts';
import { PageHeader, Pill, Tile } from '../components/ui.tsx';
import { useHub } from '../hub.tsx';

const sev = (s: string) => (s === 'high' ? 'bad' : s === 'warn' ? 'warn' : 'info');

export function AgentPage() {
  const { findings, meta, me, refresh } = useHub();
  const [msg, setMsg] = useState('');
  const [health, setHealth] = useState<Health | null>(null);
  useEffect(() => { api.health().then(setHealth).catch(() => setHealth(null)); }, [meta]);
  const open = findings.filter((f) => f.status === 'open');
  const acked = findings.filter((f) => f.status === 'acknowledged');
  const act = async (fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); setMsg(ok); await refresh(); } catch (e) { setMsg(e instanceof ApiError ? e.message : 'Failed.'); }
  };
  return (
    <>
      <PageHeader title="Agent activity" sub="What the agent found and what it did with new submissions. It recommends; people decide." />
      {health ? (
        <section className="block">
          <h2>System health <Pill kind={health.status === 'ok' ? 'ok' : health.status === 'warning' ? 'warn' : 'bad'}>{health.status === 'ok' ? 'Healthy' : health.status === 'warning' ? 'Needs attention' : 'Problem'}</Pill></h2>
          <p className="muted">The same check an uptime monitor uses at /healthz.</p>
          {health.problems.map((x) => <p key={x}><Pill kind="bad">Problem</Pill> {x}</p>)}
          {health.warnings.map((x) => <p key={x}><Pill kind="warn">Warning</Pill> {x}</p>)}
          <p className="muted small">Storage: {health.storage} · Agent last ran {health.agentAgeMin} min ago · Last backup: {health.lastBackupAt ? health.lastBackupAt.slice(0, 16).replace('T', ' ') + ' UTC (' + health.backupAgeH + ' h ago)' : 'none yet'} · Failed saves since start: {health.saveFailures}</p>
        </section>
      ) : null}
      <div className="tiles">
        <Tile label="Last run" value={meta && meta.agent.lastRun ? meta.agent.lastRun : 'Not yet'} />
        <Tile label="Open findings" value={open.length} />
        <Tile label="Acknowledged" value={acked.length} />
      </div>
      {me.perms.edit ? <p><button className="btn" type="button" onClick={() => void act(api.runAgent, 'Agent run complete.')}>Run the agent now</button></p> : null}
      {msg ? <div className="banner" role="status">{msg}</div> : null}
      <h2>Open findings</h2>
      {open.length === 0 ? <div className="empty">Nothing needs attention.</div> : (
        <ul className="findings">{open.map((f) => (
          <li key={f.id} className="block">
            <div className="row between"><span><Pill kind={sev(f.severity)}>{f.severity}</Pill> <b>{f.title}</b></span>
              {me.perms.edit ? <button className="btn sm" type="button" onClick={() => void act(() => api.ack(f.id), 'Acknowledged.')}>Acknowledge</button> : null}</div>
            <p className="muted">{f.detail}</p>
            {f.refs.length ? <p className="small">Refers to: {f.refs.join(', ')}</p> : null}
          </li>
        ))}</ul>
      )}
    </>
  );
}
