/* Guards against over-escaping: with ordinary data, no view may show HTML tags as visible text. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import vm from 'node:vm';
import { Engine } from '../src/engine.ts';

const LEGACY = path.join(import.meta.dirname, '..', '..', '..', 'legacy', 'index.html');
const CALLS = ['domainsView()', 'kpiView()', 'portfolio()', 'queueCards()', 'catalogView()', 'commonView()', 'frameworkView()', 'registryBody()', 'catalogueBody()', 'standardView()', 'agentView()', 'accessView()', 'commonFlow()', 'taxHtml()', 'intake()', 'domainDetail("Applications")', 'podPanel(REG.servers[0])', 'overlapHtml(overlapCheck({self:null,name:"x",problem:"ticket triage support",outcome:"",cons:[],rows:[]}),suggestDomain("ticket triage support"),undefined)'];
const KPIS = ['total', 'new', 'risk', 'dup', 'reuse', 'shared'];

test('no view shows escaped HTML tags as text (ordinary data)', () => {
  const e = new Engine(LEGACY); e.load(e.seed(), '2026-12-02'); e.hub.addConductExample(); e.hub.addMcpReuseExample();
  const bad: string[] = [];
  const run = (code: string) => { try { return vm.runInContext('String(' + code + ')', e.ctx); } catch { return ''; } };
  for (const c of CALLS) { const out = run(c); if (/&lt;\/?(span|div|b|button|table|tr|td|svg|i|p|ul|li|h[1-6]|small|a)[\s&>]/.test(out)) bad.push(c); }
  for (const k of KPIS) { vm.runInContext("S.kpi='" + k + "'", e.ctx); const out = run('kpiView()'); if (/&lt;\/?(span|div|b|button|table|tr|td|svg)[\s&>]/.test(out)) bad.push('kpiView:' + k); }
  assert.deepEqual(bad, [], 'views showing escaped markup: ' + bad.join(', '));
});

test('the Workflow strip draws real step boxes', () => {
  const e = new Engine(LEGACY); e.load(e.seed(), '2026-12-02');
  const out = vm.runInContext('String(commonFlow())', e.ctx);
  assert.ok(out.includes('<span class="wn">Step') && !out.includes('&lt;span class=&quot;wn'));
});
