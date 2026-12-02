import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { Finding, HubState, Me } from '@hub/core';
import { api } from './api.ts';
import type { Meta } from './api.ts';

interface HubValue {
  loading: boolean; error: string; me: Me; state: HubState | null; rev: number; meta: Meta | null; findings: Finding[];
  refresh: () => Promise<void>;
}
const viewer: Me = { role: 'viewer', name: '', perms: { add: false, edit: false, delete: false } };
const Ctx = createContext<HubValue | null>(null);

export function useHub(): HubValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useHub must be used inside <HubProvider>');
  return v;
}

/** Loads the Hub's data once, then checks the revision every 20 seconds and reloads only when it changed. */
export function HubProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me>(viewer);
  const [state, setState] = useState<HubState | null>(null);
  const [rev, setRev] = useState(0);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [findings, setFindings] = useState<Finding[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const [m, s, f, mt] = await Promise.all([api.me(), api.state(), api.findings(), api.meta()]);
      setMe(m); setState(s.state); setRev(s.rev); setFindings(f.findings); setMeta(mt); setError('');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load data'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    const t = setInterval(() => {
      api.meta().then((m) => { if (m.rev > rev) void refresh(); else setMeta(m); }).catch(() => { /* keep showing the last data */ });
    }, 20000);
    return () => clearInterval(t);
  }, [rev, refresh]);

  const value = useMemo(() => ({ loading, error, me, state, rev, meta, findings, refresh }), [loading, error, me, state, rev, meta, findings, refresh]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
