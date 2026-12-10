/* The suggested domain and type come from stored entries, and nothing on the screens names an AI vendor. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import vm from 'node:vm';
import { Engine } from '../src/engine.ts';

const LEGACY = path.join(import.meta.dirname, '..', '..', '..', 'legacy', 'index.html');
const loaded = () => { const e = new Engine(LEGACY); e.load(e.seed(), '2026-12-02'); e.as('Test User'); return e; };
const run = (e: any, code: string) => vm.runInContext(code, e.ctx);

test('the suggested type and domain are copied from the closest stored entry and say which one', () => {
  const e = loaded();
  const sg = run(e, "JSON.stringify(suggestDomain('Automatically triage incoming support tickets and route them to the right queue'))");
  const o = JSON.parse(sg);
  assert.ok(o.type && o.dom, sg);
  assert.ok(o.from && /^AI-|^CAP-|\d/.test(o.from.id), sg);
  assert.match(o.why, /^Taken from /);
  assert.ok(o.why.includes(o.from.id) && o.why.includes(o.type));
  const stored = JSON.parse(run(e, `JSON.stringify(active().map(p=>({id:p.id,t:((p.prov||[])[0]||{}).type||p.cap})).concat(liveCaps().map(c=>({id:c.id,t:c.cat}))))`));
  const src = stored.find((r: any) => r.id === o.from.id);
  assert.ok(src && src.t === o.type, 'the type must equal the stored type of ' + o.from.id);
});
test('with nothing close the page says so and suggests no type', () => {
  const e = loaded();
  const o = JSON.parse(run(e, "JSON.stringify(suggestDomain('zzz qqq xxx unrelated'))"));
  assert.equal(o.type, ''); assert.equal(o.from, null); assert.match(o.why, /No stored initiative or catalogue entry is close enough/);
});
test('no screen names an AI vendor as the source of a suggestion', () => {
  const e = loaded();
  e.hub.addConductExample(); e.hub.addMcpReuseExample();
  for (const call of ['homeView()', 'queueCards()', 'catalogPage()', 'intake()', 'domainsView()', 'commonView()', 'portfolio()']) {
    let html = ''; try { html = String(run(e, call)); } catch { continue; }
    assert.ok(!/Claude/.test(html), call + ' still mentions Claude');
  }
  run(e, "S.draft=emptyDraft();S.draft.kw='ticket triage';S.draft.problem='Automatically triage incoming support tickets and route them to the right queue every day';");
  assert.ok(!/Claude/.test(String(run(e, 'intake()'))));
  assert.ok(!/Claude/.test(String(run(e, "overlapHtml(overlapCheck({self:null,name:'Triage',problem:'Automatically triage incoming support tickets',outcome:'',cons:[],rows:[]}),suggestDomain('Automatically triage incoming support tickets'),'')"))));
});
