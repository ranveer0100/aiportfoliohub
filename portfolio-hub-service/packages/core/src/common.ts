import type { Capability, ExposeKind, HubState, Initiative, Tool } from './types.ts';

/** Capability states in order of maturity. */
export const CSTATES = ['Proposed', 'Declared', 'Shape-checked', 'Quality-proven', 'Published'] as const;
export const csRank = (s?: string): number => CSTATES.indexOf(s as (typeof CSTATES)[number]);

export const activeInitiatives = (st: HubState): Initiative[] => st.P.filter((p) => p.status !== 'Merged');
export const liveCapabilities = (st: HubState): Capability[] => st.CAPS.filter((c) => c.state !== 'Withdrawn');
export const exposureOf = (o: { exposedAs?: ExposeKind }): ExposeKind => o.exposedAs || 'MCP';
export const domainOfType = (st: HubState, t: string): string => (st.TYPE_INFO[t] || {}).dom || '';

/** Capability types an initiative provides or consumes (falls back to its own type when none are declared). */
export function needsOf(st: HubState, p: Initiative): string[] {
  const out: string[] = [];
  (p.prov || []).forEach((r) => { if (r.type) out.push(r.type); });
  (p.cons || []).forEach((id) => { const c = st.CAPS.find((x) => x.id === id); if (c && c.cat) out.push(c.cat); });
  if (!out.length && p.cap) out.push(p.cap);
  return [...new Set(out)];
}

export interface CommonRow {
  type: string; dom: string; tracks: Record<string, string[]>; inits: string[]; nTracks: number;
  entry: Capability | null; confirmed: Capability['common'] | null; exposures: Tool[];
}

/** One row per capability type, with the product tracks that need it. Two or more tracks means common. */
export function commonByTrack(st: HubState): CommonRow[] {
  const rows: Record<string, { type: string; dom: string; tracks: Record<string, string[]>; inits: Set<string> }> = {};
  activeInitiatives(st).forEach((p) => {
    if (!p.track) return;
    needsOf(st, p).forEach((t) => {
      const r = (rows[t] = rows[t] || { type: t, dom: domainOfType(st, t) || 'Not mapped', tracks: {}, inits: new Set<string>() });
      (r.tracks[p.track as string] = r.tracks[p.track as string] || []).push(p.id);
      r.inits.add(p.id);
    });
  });
  return Object.values(rows).map((r): CommonRow => {
    const ents = liveCapabilities(st).filter((c) => c.cat === r.type).sort((a, b) => csRank(b.state) - csRank(a.state));
    return {
      type: r.type, dom: r.dom, tracks: r.tracks, inits: [...r.inits], nTracks: Object.keys(r.tracks).length,
      entry: ents[0] || null, confirmed: (ents.find((c) => c.common && c.common.by) || {} as Capability).common || null,
      exposures: st.REG.tools.filter((t) => { const c = st.CAPS.find((x) => x.id === t.capId); return !!c && c.cat === r.type; }),
    };
  }).sort((a, b) => Number(b.nTracks >= 2) - Number(a.nTracks >= 2) || b.nTracks - a.nTracks || a.type.localeCompare(b.type));
}

/** Initiative lifecycle, in order. The index is the value stored in `stage`. */
export const STAGES = ['Intake', 'Discovery', 'Approval', 'Development', 'Testing', 'Pilot', 'Production', 'Rollout', 'Scale'] as const;
/** The product tracks the Hub reports on. Initiatives may use other values (for example CR&A); those still appear. */
export const TRACKS = ['Enterprise Archive', 'Professional Archive', 'Fabric', 'Capture Mobile', 'Capture', 'Conduct', 'Cognition', 'Risk Intelligence'] as const;
