import { Link } from 'react-router-dom';
import { activeInitiatives, commonByTrack } from '@hub/core';
import { PageHeader, Tile } from '../components/ui.tsx';
import { useHub } from '../hub.tsx';

export function HomePage() {
  const { state, meta, findings } = useHub();
  if (!state) return null;
  const A = activeInitiatives(state);
  const common = commonByTrack(state).filter((r) => r.nTracks >= 2);
  const open = findings.filter((f) => f.status === 'open');
  return (
    <>
      <PageHeader title="Overview" sub="A quick read of the portfolio. Open a tile for the detail." />
      <div className="tiles">
        <Link to="/initiatives" className="tile-link"><Tile label="Initiatives" value={A.length} sub={state.P.length - A.length ? state.P.length - A.length + ' merged' : 'None merged'} /></Link>
        <Link to="/common" className="tile-link"><Tile label="Common capabilities" value={common.length} sub={common.filter((r) => r.confirmed).length + ' confirmed by an owner'} /></Link>
        <Link to="/agent" className="tile-link"><Tile label="Open agent findings" value={open.length} sub={meta && meta.agent.lastRun ? 'Last run ' + meta.agent.lastRun : 'Agent has not run yet'} /></Link>
        <Tile label="Tools registered" value={state.REG.tools.length} sub={state.REG.servers.length + ' MCP servers listed'} />
      </div>
      <div className="block">
        <h2>Where to go next</h2>
        <p>The full workflow, review queue, submission form and registry are in the classic dashboard until they are moved here, one page at a time.</p>
        <p><a className="btn primary" href="/legacy">Open the classic dashboard</a></p>
      </div>
    </>
  );
}
