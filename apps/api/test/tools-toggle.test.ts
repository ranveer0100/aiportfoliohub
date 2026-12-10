/* MCP tools are hidden by default and shown only when the switch is on. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import vm from 'node:vm';
import { Engine } from '../src/engine.ts';

const LEGACY = path.join(import.meta.dirname, '..', '..', '..', 'legacy', 'index.html');
function loaded() { const e = new Engine(LEGACY); e.load(e.seed(), '2026-12-03'); e.hub.addConductExample(); e.hub.addMcpReuseExample(); return e; }
const run = (e: any, code: string) => vm.runInContext('String(' + code + ')', e.ctx);

test('off by default: no Tools tab, no tool buttons, no tool rows in the Catalog', () => {
  const e = loaded();
  assert.equal(e.hub.FEAT.tools, false);
  vm.runInContext("S.regTab='tools'", e.ctx);
  const reg = run(e, 'registryPage()');
  assert.ok(!reg.includes('data-v="tools"') && reg.includes('data-v="caps"') && /MCP tools: <b>Off/.test(reg));
  assert.ok(!reg.includes('Register a tool'));
  assert.ok(!e.hub.catalogEntries().some((x: any) => x.kind === 'Tool'));
  assert.ok(!run(e, 'catalogView()').includes('<option>Tool</option>'));
  assert.ok(!run(e, 'frameworkView()').includes('data-a="toolnew"'));
});

test('on: the Tools tab, tool rows and tool buttons come back', () => {
  const e = loaded(); e.hub.setFeatures({ tools: true });
  vm.runInContext("S.regTab='tools'", e.ctx);
  const reg = run(e, 'registryPage()');
  assert.ok(reg.includes('data-v="tools"') && /MCP tools: <b>On/.test(reg));
  assert.ok(e.hub.catalogEntries().some((x: any) => x.kind === 'Tool'));
  assert.ok(run(e, 'frameworkView()').includes('data-a="toolnew"'));
});

test('a close tool match does not gate submissions while tools are hidden', () => {
  const e = loaded(); const o = { same: [], registry: [{ kind: 'tool', id: 'T1', name: 't', score: 99 }] };
  const sm = (x: any) => vm.runInContext('strongMatch(' + JSON.stringify(x) + ')', e.ctx);
  assert.equal(sm(o), null);
  e.hub.setFeatures({ tools: true });
  assert.equal(sm(o).kind, 'tool');
});

test('applySettings follows the server value', () => {
  const e = loaded(); e.hub.applySettings({ showTools: true }); assert.equal(e.hub.FEAT.tools, true);
  e.hub.applySettings({ showTools: false }); assert.equal(e.hub.FEAT.tools, false);
  e.hub.applySettings({}); assert.equal(e.hub.FEAT.tools, false);
});
