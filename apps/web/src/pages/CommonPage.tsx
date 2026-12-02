import { useState } from 'react';
import { commonByTrack, exposureOf } from '@hub/core';
import { api, ApiError } from '../api.ts';
import { PageHeader, Pill, Tile } from '../components/ui.tsx';
import { useHub } from '../hub.tsx';

/** Capability types that two or more product tracks need, inferred from what each initiative provides or consumes. */
export function CommonPage() {
  const { state, me, refresh } = useHub();
  const [all, setAll] = useState(false);
  const [names, setNames] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState('');
  if (!state) return null;
  const rows = commonByTrack(state);
  const common = rows.filter((r) => r.nTracks >= 2);
  const shown = all ? rows : common;
  const tracks = [...new Set(rows.flatMap((r) => Object.keys(r.tracks)))].sort();
  const confirmed = common.filter((r) => r.confirmed);
  const exposed = common.filter((r) => r.exposures.length);

  async function confirm(type: string) {
    const r = rows.find((x) => x.type === type);
    const who = (me.role === 'user' ? me.name : names[type] || '').trim();
    if (!r || !r.entry) { setMsg('There is no catalogue entry for ' + type + ' yet. Define a shared entry first.'); return; }
    if (!who) { setMsg('Enter your name to confirm.'); return; }
    try {
      const entry = { ...r.entry, common: { by: who, at: new Date().toISOString().slice(0, 10), tracks: Object.keys(r.tracks), n: r.nTracks } };
      // The starting copy lets the server combine this with changes others made to other fields of the same entry.
      await api.patch({ up: { CAPS: [entry] }, del: {}, bases: { CAPS: { [r.entry.id]: r.entry } }, who });
      setMsg(type + ' confirmed as common.'); await refresh();
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) { setMsg('Someone else just changed this capability, so your confirmation was not saved. The latest version is shown; check it and confirm again if needed.'); await refresh(); }
      else setMsg(e instanceof ApiError ? e.message : 'Could not save.');
    }
  }

  return (
    <>
      <PageHeader title="Common capabilities" sub="Capability types that two or more product tracks need, inferred from what each initiative provides or consumes. Exposure as MCP, API, agent or library comes after." />
      <div className="banner">Inferred by the Hub from each initiative's product track and declared capability types. A row stays Inferred until an owner confirms it. Initiatives are counted once per track and type.</div>
      <div className="tiles">
        <Tile label="Common (2+ tracks)" value={common.length} sub={rows.length + ' capability types in use'} />
        <Tile label="Confirmed by an owner" value={confirmed.length + ' of ' + common.length} sub={common.length - confirmed.length + ' still inferred'} />
        <Tile label="With at least one exposure" value={exposed.length + ' of ' + common.length} sub={common.length - exposed.length ? common.length - exposed.length + ' not exposed yet' : 'All exposed'} />
      </div>
      <div className="row between">
        <h2>By capability type and track</h2>
        <div className="toggle" role="group" aria-label="Show">
          <button type="button" aria-pressed={!all} onClick={() => setAll(false)}>Common only</button>
          <button type="button" aria-pressed={all} onClick={() => setAll(true)}>All types</button>
        </div>
      </div>
      {msg ? <div className="banner" role="status">{msg}</div> : null}
      {shown.length === 0 ? <div className="empty">No capability type is needed by two or more tracks yet. Rows appear as initiatives from different tracks declare the same type.</div> : (
        <div className="scroll"><table className="tab"><thead><tr>
          <th>Domain</th><th>Capability type</th>{tracks.map((t) => <th key={t} className="c">{t}</th>)}<th>Shared entry</th><th>Exposed as</th><th>Status</th><th></th>
        </tr></thead><tbody>{shown.map((r) => {
          const kinds = [...new Set(r.exposures.map(exposureOf))];
          return (
            <tr key={r.type}>
              <td>{r.dom}</td>
              <td><b>{r.type}</b>{r.nTracks < 2 ? <> <Pill>One track</Pill></> : null}</td>
              {tracks.map((t) => <td key={t} className="c">{r.tracks[t] ? <b>{r.tracks[t].length}</b> : <span className="muted">-</span>}</td>)}
              <td>{r.entry ? r.entry.id + ' ' + r.entry.name : <span className="muted">None yet</span>}</td>
              <td>{kinds.length ? kinds.map((k) => <Pill key={k} kind="info">{k}</Pill>) : <span className="muted">Not exposed</span>}</td>
              <td>{r.nTracks < 2 ? <span className="muted">-</span> : r.confirmed ? <><Pill kind="ok">Confirmed</Pill><div className="muted small">{r.confirmed.by}, {r.confirmed.at}</div></> : <Pill kind="warn">Inferred</Pill>}</td>
              <td>{r.nTracks >= 2 && !r.confirmed && me.perms.edit ? (
                <span className="row">
                  {me.role !== 'user' ? <input value={names[r.type] || ''} onChange={(e) => setNames({ ...names, [r.type]: e.target.value })} placeholder="Your name" aria-label={'Your name to confirm ' + r.type} /> : null}
                  <button className="btn sm" type="button" onClick={() => void confirm(r.type)}>Confirm</button>
                </span>
              ) : null}</td>
            </tr>
          );
        })}</tbody></table></div>
      )}
    </>
  );
}
