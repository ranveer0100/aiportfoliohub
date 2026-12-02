import type { Collection, HubState, Item } from './types.ts';

export const COLL: Collection[] = ['P', 'CAPS', 'tools', 'servers', 'TAX', 'types', 'decisions'];

/** Every collection as a list of items with ids (types are keyed in TYPE_INFO, so they are lifted into items). */
export function itemsOf(st: HubState): Record<Collection, Item[]> {
  return {
    P: st.P, CAPS: st.CAPS, tools: st.REG.tools, servers: st.REG.servers, decisions: st.REG.decisions || [], TAX: st.TAX,
    types: Object.keys(st.TYPE_INFO).map((k) => ({ id: k, ...st.TYPE_INFO[k] })),
  };
}
/** The live array behind a collection (not for 'types'). Creates REG.decisions when missing. */
export function arrOf(st: HubState, c: Collection): Item[] {
  return c === 'P' ? st.P : c === 'CAPS' ? st.CAPS : c === 'tools' ? st.REG.tools : c === 'servers' ? st.REG.servers
    : c === 'decisions' ? (st.REG.decisions = st.REG.decisions || []) : st.TAX;
}
