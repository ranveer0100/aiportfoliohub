/*
 * Keyword search over existing initiatives, for the submit page. Read-only.
 * Scores each initiative by how many of the typed keywords appear in its name, capabilities, problem, outcome and owners,
 * counting a hit in the name or capability list for more than a hit in the text. Matching is on word beginnings, so
 * "extract" finds "extraction". It is keyword matching, not meaning: the page says so.
 */
const STOP = new Set(['the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'our', 'are', 'was', 'will', 'can', 'use', 'using', 'new', 'all', 'any', 'not', 'but', 'you', 'your', 'its', 'has', 'have', 'need', 'needs', 'want', 'wants', 'help', 'make', 'ai']);
const W = { name: 5, cap: 4, dom: 3, problem: 2, outcome: 2, who: 1 };

export function terms(q: string): string[] {
  const out: string[] = [];
  for (const raw of String(q || '').toLowerCase().split(/[^a-z0-9]+/)) {
    if (raw.length < 3 || STOP.has(raw)) continue;
    const t = raw.length > 4 && raw.endsWith('s') && !raw.endsWith('ss') ? raw.slice(0, -1) : raw;
    if (!out.includes(t)) out.push(t);
    if (out.length >= 12) break;
  }
  return out;
}

const has = (text: string, t: string) => new RegExp('(^|[^a-z0-9])' + t.replace(/[^a-z0-9]/g, '') + '[a-z0-9]*', 'i').test(text);

export interface Hit { id: string; name: string; track: string; dept: string; owner: string; status: string; stage: number; target: string; problem: string; outcome: string; capabilities: string[]; domains: string[]; score: number; matched: string[]; where: string[] }

const capNamesOf = (state: any, p: any): string[] => {
  const caps = state.CAPS || [];
  return [...(p.prov || []).map((r: any) => ((caps.find((c: any) => c.id === r.capId) || {}).name || r.type || '')), p.cap || '', ...caps.filter((c: any) => c.src === p.id).map((c: any) => c.name)].map((x) => String(x).trim()).filter((x, i, a) => x && a.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i).slice(0, 6);
};
/** The facts the submit page shows about one initiative. */
export function describeInitiative(state: any, p: any): Omit<Hit, 'score' | 'matched' | 'where'> {
  return { id: p.id, name: p.name, track: p.track || '', dept: p.dept || '', owner: p.init || '', status: p.status || '', stage: p.stage ?? 0, target: p.target || '', problem: String(p.problem || '').slice(0, 300), outcome: String(p.outcome || '').slice(0, 200), capabilities: capNamesOf(state, p), domains: p.domTags || [] };
}

export function searchInitiatives(state: any, q: string, limit = 8): { terms: string[]; hits: Hit[] } {
  const ts = terms(q);
  if (!ts.length) return { terms: ts, hits: [] };
  const caps = state.CAPS || [];
  const hits: Hit[] = [];
  for (const p of (state.P || [])) {
    if (p.status === 'Merged' || p.status === 'draft') continue;
    const capNames = [...(p.prov || []).map((r: any) => (r.type || '') + ' ' + ((caps.find((c: any) => c.id === r.capId) || {}).name || '')), p.cap || '', ...caps.filter((c: any) => c.src === p.id).map((c: any) => c.name + ' ' + (c.cat || ''))].filter(Boolean);
    const field = { name: String(p.name || ''), cap: capNames.join(' | '), dom: (p.domTags || []).join(' '), problem: String(p.problem || ''), outcome: String(p.outcome || ''), who: [p.track, p.dept, p.init, p.biz].join(' ') };
    let got = 0; const matched: string[] = []; const where = new Set<string>();
    for (const t of ts) {
      let best = 0;
      for (const [k, w] of Object.entries(W)) if (has((field as any)[k], t) && w > best) { best = w; where.add(k); }
      if (best) { got += best; matched.push(t); }
    }
    if (!matched.length) continue;
    const score = Math.min(100, Math.round(100 * got / (5 * ts.length)));
    if (score < 25) continue;
    hits.push({ ...describeInitiative(state, p), score, matched, where: [...where] });
  }
  hits.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  return { terms: ts, hits: hits.slice(0, limit) };
}

/** Several queries at once (for example the keyword box and the written description). Each is scored on its own, so a long
 *  description does not dilute the keywords; an initiative keeps its best score. */
export function searchAll(state: any, queries: string[], limit = 8): { terms: string[]; hits: Hit[] } {
  const best = new Map<string, Hit>(); const all: string[] = [];
  for (const q of queries) {
    const r = searchInitiatives(state, q, 50);
    r.terms.forEach((t) => { if (!all.includes(t)) all.push(t); });
    r.hits.forEach((h) => { const o = best.get(h.id); if (!o || h.score > o.score) best.set(h.id, h); });
  }
  const hits = [...best.values()].sort((a, b) => b.score - a.score || a.id.localeCompare(b.id)).slice(0, limit);
  return { terms: all, hits };
}
