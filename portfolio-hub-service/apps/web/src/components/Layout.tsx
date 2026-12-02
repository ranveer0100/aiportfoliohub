import { NavLink, Outlet } from 'react-router-dom';
import { useHub } from '../hub.tsx';
import { AccessBar } from './AccessBar.tsx';

interface NavItem { to: string; label: string; classic?: boolean; adminOnly?: boolean }
const NAV: NavItem[] = [
  { to: '/', label: 'Overview' },
  { to: '/domains', label: 'Domain dashboard', classic: true },
  { to: '/submit', label: 'Submit an initiative', classic: true },
  { to: '/queue', label: 'Review queue', classic: true },
  { to: '/common', label: 'Common capabilities' },
  { to: '/registry', label: 'Capability registry', classic: true },
  { to: '/initiatives', label: 'All initiatives' },
  { to: '/agent', label: 'Agent activity' },
  { to: '/access', label: 'Access', adminOnly: true },
];

export function Layout() {
  const { me, error, loading } = useHub();
  const items = NAV.filter((n) => !n.adminOnly || me.role === 'admin');
  return (
    <div className="shell">
      <aside className="side">
        <div className="brand"><b>AI Portfolio Hub</b><span>One view of every AI initiative</span></div>
        <nav aria-label="Main">
          {items.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === '/'} className={({ isActive }) => (isActive ? 'active' : '')}>
              {n.label}{n.classic ? <em title="Opens in the classic dashboard until ported">classic</em> : null}
            </NavLink>
          ))}
        </nav>
        <a className="classic-link" href="/legacy">Open the classic dashboard</a>
      </aside>
      <main className="main">
        <AccessBar />
        {error ? <div className="banner bad">Could not load data: {error}</div> : null}
        {loading ? <p className="muted">Loading.</p> : <Outlet />}
      </main>
    </div>
  );
}
