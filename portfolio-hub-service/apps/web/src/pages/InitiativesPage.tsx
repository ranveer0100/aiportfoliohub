import { useMemo, useState } from 'react';
import { STAGES, activeInitiatives } from '@hub/core';
import { PageHeader, Pill } from '../components/ui.tsx';
import { useHub } from '../hub.tsx';

const statusKind = (s?: string) => (s === 'On track' ? 'ok' : s === 'At risk' ? 'warn' : s === 'Blocked' ? 'bad' : s === 'Awaiting review' ? 'info' : 'mute');

export function InitiativesPage() {
  const { state } = useHub();
  const [q, setQ] = useState('');
  const [track, setTrack] = useState('');
  const [status, setStatus] = useState('');
  const all = useMemo(() => (state ? activeInitiatives(state) : []), [state]);
  const tracks = useMemo(() => [...new Set(all.map((p) => p.track).filter(Boolean) as string[])].sort(), [all]);
  const statuses = useMemo(() => [...new Set(all.map((p) => p.status).filter(Boolean) as string[])].sort(), [all]);
  const rows = all.filter((p) => (!track || p.track === track) && (!status || p.status === status)
    && (!q || (p.id + ' ' + p.name + ' ' + (p.cap || '') + ' ' + (p.track || '')).toLowerCase().includes(q.toLowerCase())));
  return (
    <>
      <PageHeader title="All initiatives" sub={rows.length + ' of ' + all.length + ' shown'} />
      <div className="filters">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, type, track or ID" aria-label="Search initiatives" />
        <select value={track} onChange={(e) => setTrack(e.target.value)} aria-label="Product track"><option value="">All tracks</option>{tracks.map((t) => <option key={t}>{t}</option>)}</select>
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status"><option value="">Any status</option>{statuses.map((t) => <option key={t}>{t}</option>)}</select>
      </div>
      {rows.length === 0 ? <div className="empty">No initiatives match.</div> : (
        <div className="scroll"><table className="tab"><thead><tr><th>Initiative</th><th>Track</th><th>Capability type</th><th>Stage</th><th>Status</th></tr></thead>
          <tbody>{rows.map((p) => (
            <tr key={p.id}><td><b>{p.name}</b><div className="id">{p.id}</div></td><td>{p.track}</td><td>{p.cap}</td><td>{STAGES[p.stage ?? 0]}</td><td><Pill kind={statusKind(p.status)}>{p.status}</Pill></td></tr>
          ))}</tbody></table></div>
      )}
    </>
  );
}
