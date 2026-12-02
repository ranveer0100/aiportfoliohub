/*
 * The portfolio agent. It recommends and records; people decide.
 * What it does on every run:
 *   1. Triage incoming submissions: re-run the scan on current data, check the domain, recommend an action.
 *   2. Find common capabilities: initiatives that share a type and domain, duplicate catalogue entries,
 *      and near-identical initiatives of different types.
 *   3. Track the MCP Tool Registry: unmapped capabilities, tools stuck before publishing, tools without a server,
 *      similar tools, missing server details, published capabilities with no tool.
 *   4. Check data hygiene: untagged initiatives, domains with no coverage, type requests ready to promote.
 * Findings are keyed, so they update in place and close by themselves when the cause is fixed.
 */
import { keyStatus, reviewStatus } from './access.ts';
const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const sigOf = (p) => [p.name, (p.prov || []).map((r) => r.type + ':' + r.capId).join(','), (p.cons || []).join(',')].join('|');
const AGENT_V = 1;

function run(engine, data, cfg, today) {
  const h = engine.hub;
  engine.load(data.state, today);
  engine.as('Portfolio agent');
  const A = data.agent;
  A.findings = A.findings || []; A.nextId = A.nextId || 1;
  const before = JSON.stringify(engine.dump());
  const found = new Map();
  const add = (key, kind, severity, title, detail, refs) => { found.set(key, { key, kind, severity, title, detail, refs: refs || [] }); };
  const ageOf = (key) => { const f = A.findings.find((x) => x.key === key && x.status !== 'resolved'); return f ? days(f.firstSeen, today) : 0; };
  const handled: any[] = [];

  /* 1. incoming submissions */
  h.P.filter((p) => p.status === 'Awaiting review' && p.stage === 0).forEach((p) => {
    const sig = sigOf(p);
    const ov = h.overlapCheck(h.candidateOf(p));
    const sg = h.suggestDomain(p.name + ' ' + p.problem + ' ' + p.outcome);
    const primary = h.primaryDom(p);
    const top = ov.same[0];
    const reg = (ov.registry || []).find((x) => x.kind === 'tool' && x.score >= 60);
    let rec, reason;
    if (top && top.score >= 75) { rec = 'Merge or reuse'; reason = 'Likely duplicate of ' + top.id + ' ' + top.name + ' (' + top.score + '%), same domain and type.'; }
    else if (top || reg || ov.caps[0]) {
      rec = 'Reuse and extend';
      reason = top ? 'Overlaps ' + top.id + ' ' + top.name + ' (' + top.score + '%) in the same domain and type.'
        : reg ? 'Registered MCP tool ' + reg.name + ' already covers this type.' : 'Catalogue entry ' + ov.caps[0].name + ' could be reused.';
    } else if (ov.gaps.length) { rec = 'Approve: new coverage'; reason = 'First initiative in ' + ov.gaps.join(', ') + '.'; }
    else { rec = 'Approve'; reason = 'No overlap found in the initiative catalogue, capability catalogue or MCP Tool Registry.'; }
    if (!(p.agent && p.agent.v === AGENT_V && p.agent.sig === sig)) {
      p.scan = h.scanSummary(ov);
      p.flags = h.flagsFromOverlap(ov);
      p.agent = { at: today, v: AGENT_V, sig, recommendation: rec, reason, suggestedDomain: sg.dom || '', suggestedType: sg.type || '', confidence: sg.conf };
      h.logIt(p, 'Agent triage: ' + rec + '. ' + reason, 'Portfolio agent');
      handled.push({ id: p.id, name: p.name, rec, reason });
      if (cfg.AUTO_APPROVE_CLEAN && rec === 'Approve' && p.tagged) { h.decide(p.id, 'approve'); engine.as('Portfolio agent'); }
    }
    if (p.status === 'Awaiting review') {
      add('sub:' + p.id, 'submission', rec === 'Merge or reuse' ? 'high' : rec === 'Reuse and extend' ? 'warn' : 'info',
        p.id + ' ' + p.name + ': ' + rec, reason, [p.id]);
    }
    if (sg.type && sg.conf === 'High' && primary && sg.dom !== primary) {
      add('mismatch:' + p.id, 'domain-mismatch', 'warn', p.id + ' may be in the wrong domain',
        'Tagged ' + primary + ', but the wording is closest to ' + sg.type + ' (' + sg.dom + ').', [p.id]);
    }
  });

  /* 2. common capabilities */
  const act = h.active();
  const groups = {};
  act.forEach((p) => { const d = h.primaryDom(p); if (d && p.cap) (groups[d + '|' + p.cap] = groups[d + '|' + p.cap] || []).push(p); });
  Object.keys(groups).forEach((k) => {
    const v = groups[k]; if (v.length < 2) return;
    const [d, t] = k.split('|');
    const own = h.CAPS.find((c) => c.cat === t && c.state !== 'Withdrawn' && String(c.src).startsWith('AI-'));
    const tools = own ? h.REG.tools.filter((t) => t.capId === own.id) : [];
    const trackSet = [...new Set(v.map((p) => p.track).filter(Boolean))];
    const providers = v.filter((p) => (p.prov || []).some((r) => r.capId && r.type === t));
    add('common:' + k, 'common-capability', providers.length >= 2 ? 'warn' : 'info',
      v.length + ' initiatives share ' + t + ' in ' + d + (trackSet.length ? ' across ' + trackSet.length + ' track' + (trackSet.length === 1 ? '' : 's') : ''),
      (providers.length >= 2 ? providers.length + ' of them each provide their own. ' : '')
      + (own ? 'Suggested: one shared entry (' + own.id + ' ' + own.name + '), the others consume it. ' : 'Suggested: define one shared ' + t + ' capability. ')
      + (tools.length ? 'Already exposed as ' + tools.map((t2) => h.xpOf(t2) + ' ' + t2.id).join(', ') + '.' : 'Not exposed yet.'), v.map((p) => p.id));
  });
  const byType = {};
  h.CAPS.filter((c) => c.state !== 'Withdrawn' && c.reusable !== 'No').forEach((c) => { (byType[c.cat] = byType[c.cat] || []).push(c); });
  Object.keys(byType).forEach((t) => {
    if (byType[t].length >= 2) add('dupcap:' + t, 'duplicate-capability', 'info', byType[t].length + ' catalogue entries of type ' + t,
      byType[t].map((c) => c.id + ' ' + c.name).join('; ') + '. Check whether they should be one entry.', byType[t].map((c) => c.id));
  });
  for (let i = 0; i < act.length; i++) for (let j = i + 1; j < act.length; j++) {
    const a = act[i], b = act[j];
    if (a.cap === b.cap && h.primaryDom(a) === h.primaryDom(b)) continue;
    const s = h.sim(a.name + ' ' + a.problem + ' ' + a.outcome, b.name + ' ' + b.problem + ' ' + b.outcome, false);
    if (s >= 75) add('pair:' + a.id + ':' + b.id, 'common-capability', 'warn', a.id + ' and ' + b.id + ' read as the same work',
      'Wording match ' + s + '% although the types differ (' + a.cap + ' and ' + b.cap + '). One may be mis-typed.', [a.id, b.id]);
  }

  /* 3. MCP Tool Registry tracking */
  act.filter((p) => p.stage >= 1 && h.regNeeded(p) && !h.regDone(p)).forEach((p) => {
    const age = ageOf('regp:' + p.id);
    add('regp:' + p.id, 'registry-pending', age > cfg.REG_DAYS ? 'high' : 'info', p.id + ' has a capability not mapped to the registry',
      'Approved ' + (age ? age + ' days ago' : 'recently') + ' but no tool decision yet. It cannot clear the Approval gate until mapped.', [p.id]);
  });
  h.P.filter((p) => p.reuse && p.reuse.decision === 'Build new' && p.status === 'Awaiting review').forEach((p) => {
    add('buildnew:' + p.id, 'build-new-review', 'warn', p.id + ' chose to build new despite a close match', 'Closest: ' + p.reuse.ref + ' (' + p.reuse.score + '%). Reason given: ' + p.reuse.why, [p.id, p.reuse.ref]);
  });
  const mcpTools = h.REG.tools.filter((t) => h.xpOf(t) === 'MCP');
  const mfInc = mcpTools.filter((t) => h.mfMissing(t).length);
  if (mfInc.length) add('mf:incomplete', 'manifest-incomplete', 'info', mfInc.length + ' of ' + mcpTools.length + ' MCP tools have an incomplete manifest', 'The standard (A.1) lists the required fields. Each tool shows what is missing.', mfInc.map((t) => t.id));
  mcpTools.forEach((t) => {
    const d = h.mfDrift(t);
    if (d.changed) add('drift:' + t.id, 'tool-drift', 'warn', t.id + ' ' + t.name + ': ' + d.state.toLowerCase(), 'Re-review is needed on its approval path (' + h.approvalPath(t) + ') before the change is accepted.', [t.id]);
  });
  h.REG.tools.forEach((t) => {
    (t.ext || []).filter((e) => !e.resp).forEach((e) => {
      const age = days(e.at, today);
      add('ext:' + t.id + ':' + e.id, 'extension-pending', age > cfg.REG_DAYS ? 'warn' : 'info', e.team + ' asked ' + t.owner + ' to extend ' + t.name + ' (' + t.id + ')', 'No owner response' + (age ? ' after ' + age + ' days' : ' yet') + '. Request: ' + e.how + '.', [t.id]);
    });
  });
  h.REG.tools.forEach((t) => {
    if (!h.toolIntake(t)) add('noscan:' + t.id, 'tool-no-intake', 'info', t.id + ' ' + t.name + ' has no intake scan on record', 'Registered before scanning existed or outside the intake paths. Re-register through intake or record a scan.', [t.id]);
  });
  h.REG.tools.forEach((t) => {
    if (t.direct && t.state !== 'Published' && t.at && days(t.at, today) > cfg.STALE_DAYS)
      add('stale:' + t.id, 'tool-stale', 'warn', t.id + ' ' + t.name + ' has been ' + t.state + ' for ' + days(t.at, today) + ' days', 'Next check: ' + ['shape check', 'quality numbers', 'governance controls'][t.checks.filter(Boolean).length] + '.', [t.id]);
    if (h.xpOf(t) === 'MCP' && !t.serverId && !h.serversOfTool(t).length) add('noserver:' + t.id, 'tool-no-server', 'info', t.id + ' ' + t.name + ' has no MCP server', 'Pick the MCP server it will be composed into.', [t.id]);
  });
  for (let i = 0; i < h.REG.tools.length; i++) for (let j = i + 1; j < h.REG.tools.length; j++) {
    const a = h.REG.tools[i], b = h.REG.tools[j];
    const ca = h.capById(a.capId), cb = h.capById(b.capId);
    const s = h.sim(a.name.replace(/_/g, ' ') + ' ' + (a.desc || ''), b.name.replace(/_/g, ' ') + ' ' + (b.desc || ''), false);
    if (ca && cb && ca.cat === cb.cat && s >= 60) add('tooldup:' + a.id + ':' + b.id, 'tool-duplicate', 'warn', a.id + ' and ' + b.id + ' look alike', 'Same type (' + ca.cat + '), description match ' + s + '%. Extend one instead of keeping both.', [a.id, b.id]);
  }
  const incompl = h.REG.servers.filter((s) => (s.exposedAs || 'MCP') === 'MCP' && ([s.cloud, s.gateway, s.auth, s.tenancy].some((x) => x === 'To be captured') || (s.manifest || 'Not provided') !== 'Provided'));
  if (incompl.length) add('servers:incomplete', 'server-incomplete', 'info', incompl.length + ' MCP servers have missing details', 'Cloud, gateway, sign-in, tenancy or the deployment manifest (SBOM) is still to be captured. These are needed to tell accidental from legitimate differences and to meet the pod goal of one standard manifest.', incompl.map((s) => s.id));
  h.REG.servers.filter((s) => (s.exposedAs || 'MCP') === 'MCP' && s.createdAt && !h.serverTools(s).length && h.bizDays(s.createdAt, today) > 1).forEach((s) => add('onboard:' + s.id, 'server-onboarding-overdue', 'warn', s.id + ' ' + s.name + ' has no tool after ' + h.bizDays(s.createdAt, today) + ' business days', 'Pod goal: register a tool within 1 business day of creating a standard server. Ask the owning team (' + s.owner + ') what is blocking it.', [s.id]));
  const notool = h.CAPS.filter((c) => c.state === 'Published' && c.reusable !== 'No' && !h.REG.tools.some((t) => t.capId === c.id) && !h.P.some((p) => (p.reg || []).some((r) => r.capId === c.id && r.action === 'none')));
  if (notool.length) add('published:notool', 'published-no-tool', 'info', notool.length + ' published capabilities have no exposure', 'Decide whether each should be exposed (MCP, API, agent or library) or recorded as not exposed.', notool.map((c) => c.id));
  if (h.REG.tools.length && !cfg.TELEMETRY_CONNECTED) add('telemetry', 'telemetry', 'info', 'Tool usage counts initiatives only', 'Call counts need telemetry from the MCP gateways. Not connected.', []);

  /* 4. data hygiene */
  const untagged = act.filter((p) => !p.tagged);
  if (untagged.length) add('untagged', 'untagged', 'warn', untagged.length + ' initiatives have no confirmed domain tags', 'The scan cannot compare against them until a delivery owner confirms tags.', untagged.map((p) => p.id));
  h.DOMAINS.forEach((d) => {
    const n = act.filter((p) => h.primaryDom(p) === d.name).length + h.CAPS.filter((c) => c.dom === d.name && c.state !== 'Withdrawn').length;
    if (!n) add('gap:' + d.name, 'domain-gap', 'info', 'No coverage in ' + d.name, 'No initiative or catalogue entry is mapped here.', []);
  });
  h.TAX.filter((t) => t.state === 'Open' && t.inits.length >= 2).forEach((t) => add('type:' + t.id, 'type-ready', 'warn', 'Type request "' + t.name + '" meets the promotion threshold', t.inits.length + ' initiatives need it. The board decides.', t.inits));

  /* 5. access hygiene: who holds a key, and whether the list has been reviewed */
  const users = data.users || [];
  if (users.length) {
    const rv = reviewStatus({ users, accessReview: data.accessReview } as any, today);
    if (rv.due) add('access:review', 'access-review', 'info', 'The access list is due for review', rv.reason + '. Open Access, check that each person still needs their key, then select "Mark access reviewed".', []);
    const stale = users.filter((u: any) => keyStatus(u, today).stale);
    if (stale.length) add('access:stale', 'stale-keys', 'warn', stale.length + ' access key' + (stale.length === 1 ? ' looks' : 's look') + ' unused', stale.map((u: any) => u.name + ' (' + keyStatus(u, today).reason + ')').join('; ') + '. Disable or remove keys that are no longer needed.', stale.map((u: any) => u.id));
  }

  /* 5b. access requests waiting for the admin */
  const waiting = (data.accessRequests || []).filter((r: any) => r.status === 'pending' && Math.floor((Date.parse(today) - Date.parse(r.at)) / 864e5) >= 3);
  if (waiting.length) add('access:requests', 'access-request', 'warn', waiting.length + ' access request' + (waiting.length === 1 ? ' has' : 's have') + ' waited 3 days or more', waiting.map((r: any) => r.name + ' (' + r.id + ', ' + r.at + ')').join('; ') + '. Open Access to approve or reject.', []);

  /* findings lifecycle */
  found.forEach((d, key) => {
    const f = A.findings.find((x) => x.key === key && x.status !== 'resolved');
    if (!f) A.findings.push(Object.assign({ id: 'F-' + (A.nextId++), status: 'open', firstSeen: today, lastSeen: today }, d));
    else Object.assign(f, { title: d.title, detail: d.detail, refs: d.refs, severity: d.severity, lastSeen: today });
  });
  A.findings.forEach((f) => { if (f.status !== 'resolved' && !found.has(f.key)) { f.status = 'resolved'; f.resolvedAt = today; } });
  A.findings = A.findings.filter((f) => f.status !== 'resolved' || days(f.resolvedAt, today) <= 30).slice(-500);

  const next = engine.dump();
  A.lastRun = new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
  A.runs = (A.runs || 0) + 1;
  return { state: next, mutated: JSON.stringify(next) !== before, handled };
}

function meta(data, cfg) {
  const open = (data.agent.findings || []).filter((f) => f.status === 'open');
  return { rev: data.rev, agent: { lastRun: data.agent.lastRun || '', runs: data.agent.runs || 0, open: open.length, high: open.filter((f) => f.severity === 'high').length, auto: !!cfg.AUTO_APPROVE_CLEAN, llm: !!cfg.ANTHROPIC_API_KEY } };
}

export { run, meta };
