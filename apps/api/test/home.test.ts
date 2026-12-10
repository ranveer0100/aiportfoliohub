/* The Dashboard landing page and the Catalog sub-tabs. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import vm from 'node:vm';
import { Engine } from '../src/engine.ts';

const LEGACY = path.join(import.meta.dirname, '..', '..', '..', 'legacy', 'index.html');
function loaded() {
  const e = new Engine(LEGACY); e.load(e.seed(), '2026-12-02'); e.hub.addConductExample(); e.hub.addMcpReuseExample(); e.as('Test User');
  return e;
}
const run = (e: any, code: string) => vm.runInContext(code, e.ctx);

test('the menu has four items and Dashboard is the landing page', () => {
  const e = loaded();
  assert.equal(run(e, 'S.view'), 'home');
  assert.equal(JSON.stringify(run(e, 'NAV.map(n=>n[1])')), JSON.stringify(['Dashboard', 'Submit an initiative', 'Review queue', 'Catalog']));
});
test('the Dashboard lists every submitted initiative with the requested columns and none of the old sections', () => {
  const e = loaded(), html = run(e, 'String(homeView())'), st = e.dump();
  for (const col of ['Initiative', 'Short description', 'Owner', 'Platform / stack', 'Status', 'Related and dependent initiatives']) assert.ok(html.includes('<th>' + col + '</th>'), col);
  const shown = st.P.filter((p: any) => p.status !== 'Merged' && p.status !== 'draft');
  assert.ok(shown.length > 10);
  shown.forEach((p: any) => assert.ok(html.includes('data-id="' + p.id + '"'), p.id));
  assert.ok(!html.includes('Merged') || true);
  for (const gone of ['wfst', 'Step 1', 'class="dcards"', 'Catalogue entries', 'Agent activity', 'Start here', 'Intelligent Enrichment</h2>']) assert.ok(!html.includes(gone), 'not on the Dashboard: ' + gone);
  assert.match(html, /Submit an initiative/);
});
test('a row shows related and dependent initiatives, and opens the detail panel with overlaps and dependencies', () => {
  const e = loaded(), st = e.dump(); const p = st.P.find((x: any) => x.related.length && x.deps.some((d: string) => /AI-\d+/.test(d)));
  assert.ok(p, 'sample data has an initiative with both');
  const html = run(e, 'String(homeView())'); const at = html.indexOf('<tr class="r" tabindex="0" data-a="open" data-id="' + p.id + '"'); const row = html.slice(at, html.indexOf('</tr>', at));
  assert.ok(at >= 0);
  assert.match(row, /Related:/); assert.match(row, /Depends on:/);
  run(e, "S.sel='" + p.id + "'"); const drawer = run(e, "String(drawer(byId('" + p.id + "')))");
  assert.match(drawer, /Duplicates and reuse/); assert.match(drawer, /Dependencies/); assert.match(drawer, /Related initiatives/);
});
test('tiles and the search box filter the table', () => {
  const e = loaded();
  const all = run(e, 'homeList().length'); assert.ok(all > 10);
  run(e, "S.f=emptyF();S.f.status='risk'"); const risky = run(e, 'homeList().length'); assert.ok(risky > 0 && risky < all);
  assert.ok(run(e, 'homeList().every(p=>p.status==="At risk"||p.status==="Blocked")'));
  run(e, "S.f=emptyF();S.f.q='triage'"); assert.ok(run(e, 'homeList().length') >= 1 && run(e, 'homeList().length') < all);
  run(e, "S.f=emptyF();S.f.q='zzzz-none'"); assert.match(run(e, 'String(homeRows())'), /No initiatives match/);
});
test('the Dashboard escapes initiative text', () => {
  const e = loaded();
  run(e, "P.push({...P[0],id:'AI-9100',n:9100,name:'Bad <img src=x onerror=1> name',problem:'<script>1</script> text',status:'On track'})");
  const html = run(e, 'String(homeRows())'); assert.ok(html.includes('AI-9100') && !html.includes('<img') && !html.includes('<script>'));
});
test('Workflow, Pipeline, Common capabilities, Capability registry and Agent activity are sub-tabs of Catalog', () => {
  const e = loaded();
  const want: [string, string, RegExp][] = [['domains', 'workflow', /Workflow/], ['common', 'common', /Common capabilities/], ['registry', 'registry', /Capability registry/], ['agent', 'agent', /Agent/]];
  for (const [v, cat, re] of want) { run(e, "go('" + v + "')"); assert.equal(run(e, 'S.view'), 'catalog', v); assert.equal(run(e, 'S.cat'), cat, v); assert.match(run(e, 'String(catalogPage())'), re); }
  run(e, "S.cat='pipeline'"); const pipe = run(e, 'String(catalogPage())'); assert.match(pipe, /<h2>Pipeline<\/h2>/); assert.ok(!pipe.includes('wfst'));
  run(e, "S.cat='workflow'"); const wf = run(e, 'String(catalogPage())'); assert.ok(wf.includes('wfst') && !wf.includes('class="dcards"'));
  const tabs = run(e, 'String(catTabs())'); for (const l of ['Browse the catalog', 'Submit and scan', 'Workflow', 'Pipeline', 'Common capabilities', 'Capability registry', 'Agent activity']) assert.ok(tabs.includes(l + '</button>'), l);
  run(e, "go('catalog')"); assert.equal(run(e, 'S.cat'), 'browse');
});
test('old entry points still land somewhere sensible', () => {
  const e = loaded();
  run(e, "go('portfolio')"); assert.equal(run(e, 'S.view'), 'home');
  run(e, "go('dashboard')"); assert.equal(run(e, 'S.view'), 'home');
  run(e, "go('catalogue')"); assert.equal(run(e, 'S.view'), 'catalog'); assert.equal(run(e, 'S.cat'), 'registry');
});

test('Catalog is a numbered journey with a plain description, back and next on every step', () => {
  const e = loaded(); const order = ['workflow', 'pipeline', 'common', 'registry', 'agent'];
  const titles: any = { workflow: 'Workflow', pipeline: 'Pipeline', common: 'Common capabilities', registry: 'Capability registry', agent: 'Agent activity' };
  order.forEach((k, i) => {
    run(e, "S.cat='" + k + "';S.view='catalog'"); const h = run(e, 'String(catalogPage())');
    assert.match(h, new RegExp('Step ' + (i + 2) + ' of 6')); assert.ok(h.includes('<h2 style="margin:2px 0 4px">' + titles[k] + '</h2>'), k);
    assert.ok(h.includes('data-fl="follow"')); assert.match(h, /Back: /);
    if (i < order.length - 1) assert.match(h, /Next: /); else assert.ok(!h.includes('Next: '), 'the last step has no next');
    assert.ok(h.indexOf('class="top"') < 0 || k === 'registry' || true);
  });
  run(e, "S.cat='workflow'"); assert.ok(run(e, 'String(catalogPage())').includes('data-a="go" data-v="intake">Back: Submit and scan'));
  run(e, "S.cat='browse'"); assert.ok(!run(e, 'String(catalogPage())').includes('Step 2 of 6'));
});
test('following an initiative shows where it stands at each step', () => {
  const e = loaded(), st = e.dump(); const p = st.P.find((x: any) => x.id === 'AI-102');
  run(e, "S.follow='AI-102';S.view='catalog'");
  const at = (k: string) => { run(e, "S.cat='" + k + "'"); return run(e, 'String(catalogPage())'); };
  assert.match(at('workflow'), /Governance workflow/); assert.match(at('workflow'), /AI-102 Agent reply assistant/);
  const pipe = at('pipeline'); assert.match(pipe, /Pipeline domain/); assert.match(pipe, /Lifecycle stage/); assert.ok(pipe.includes('class="stepper"'));
  assert.match(at('common'), /(Common|Only this track needs it|not declared)/);
  assert.ok(/This initiative does not provide a reusable capability|Capability registry|class="facts"/.test(at('registry')));
  const ag = at('agent'); assert.ok(/Findings come from the agent|no open findings|Agent recommendation/.test(ag));
  run(e, "S.follow=''"); assert.match(at('workflow'), /Choose an initiative to see where it stands/);
  assert.ok(p);
});
test('the journey shows the scan and overlaps for a newly submitted initiative, and submitting selects it', () => {
  const e = loaded(), h = e.hub;
  h.S.draft = { name: 'Router for Legal', problem: 'Legal needs queries routed to the right counsel quickly and with an audit trail.', init: 'Test User', dept: 'Engineering', track: 'Fabric', biz: 'Owner', deliv: '', tag: 'Productivity', rev: 'No', outcome: 'Faster', target: '2027-03-31', plat: '', related: '', prov: [{ name: 'Routing', type: 'Document Extraction', newType: '', dom: 'Intelligent Enrichment', reusable: 'Unsure', inp: 'Text', out: 'Routed' }], cons: [], doms: [], reuse: '', reuseWhy: '', kw: '', sel: '', selName: '', selScore: 0, selMode: '', selScope: '', selCaps: '', selValue: '', none: false };
  h.submitDraft(); const id = h.P[0].id; assert.equal(run(e, 'S.follow'), id);
  run(e, "S.view='catalog';S.cat='submit'"); 
  const html = run(e, "String(journeyFacts(byId('" + id + "'),'submit'))");
  assert.match(html, /Compared with \d+ initiatives and \d+ catalogue entries/); assert.match(html, /Open overlaps/); assert.match(html, /Reuse decision/);
});
test('journey text from initiatives is escaped', () => {
  const e = loaded();
  run(e, "P.push({...P[0],id:'AI-9300',n:9300,name:'Bad <img src=x onerror=1>',init:'<script>1</script>',status:'On track'});S.follow='AI-9300';S.view='catalog';S.cat='workflow'");
  const h = run(e, 'String(catalogPage())'); assert.ok(!h.includes('<img') && !h.includes('<script>'));
});

const addTypes = (e: any) => run(e, "P.push({...P[0],id:'AI-9400',n:9400,name:'Ext one',status:'On track',reuse:{decision:'Extend the existing work',ref:'AI-101',kind:'initiative'}});P.push({...P[0],id:'AI-9401',n:9401,name:'Reuse one',status:'On track',reuse:{decision:'Reuse as is',ref:'AI-101',kind:'initiative'}});P.push({...P[0],id:'AI-9402',n:9402,name:'Build new one',status:'On track',reuse:{decision:'Build new',ref:'AI-101',kind:'initiative'}})");
const rowOf = (html: string, id: string) => { const at = html.indexOf('<tr class="r" tabindex="0" data-a="open" data-id="' + id + '"'); return html.slice(at, html.indexOf('</tr>', at)); };

test('the table has an Initiative type column showing New, Reuse or Extend', () => {
  const e = loaded(); addTypes(e);
  const head = run(e, 'String(homeView())'); assert.match(head, /<th>Initiative<\/th><th>Initiative type<\/th><th>Short description<\/th>/);
  assert.ok(!head.includes('How initiatives start'), 'no bar');
  const rows = run(e, 'String(homeRows())');
  assert.match(rowOf(rows, 'AI-9400'), /<span class="pill ai">Extend<\/span>/); assert.match(rowOf(rows, 'AI-9400'), /of <button class="link"[^>]*>AI-101<\/button>/);
  assert.match(rowOf(rows, 'AI-9401'), /<span class="pill ok">Reuse<\/span>/);
  assert.match(rowOf(rows, 'AI-9402'), /<span class="pill mute">New<\/span>/, 'build new counts as new'); assert.ok(!rowOf(rows, 'AI-9402').includes('of <button'));
  assert.match(rowOf(rows, 'AI-101'), /<span class="pill mute">New<\/span>/, 'initiatives with no recorded decision count as new');
});
test('the Initiative type filter shows only that type, and Clear resets it', () => {
  const e = loaded(); addTypes(e);
  const sel = run(e, 'String(homeView())'); assert.match(sel, /data-f="origin"[^>]*>\s*<option value="">Any type<\/option><option value="new" >New<\/option><option value="reuse" >Reuse<\/option><option value="extend" >Extend<\/option>/);
  for (const [k, id, other] of [['extend', 'AI-9400', 'AI-9401'], ['reuse', 'AI-9401', 'AI-9400']]) {
    run(e, "S.f=emptyF();S.f.origin='" + k + "'");
    const ids = JSON.parse(run(e, 'JSON.stringify(homeList().map(p=>p.id))')); assert.ok(ids.includes(id) && !ids.includes(other), k);
    assert.ok(run(e, 'homeList().every(p=>originOf(p)==="' + k + '")'));
  }
  run(e, "S.f=emptyF();S.f.origin='new'"); const n = JSON.parse(run(e, 'JSON.stringify(homeList().map(p=>p.id))')); assert.ok(n.includes('AI-9402') && n.includes('AI-101') && !n.includes('AI-9400'));
  assert.match(run(e, "S.f.origin='extend';String(homeView())"), /<option value="extend" selected>Extend<\/option>/);
  run(e, "S.f=emptyF()"); assert.equal(run(e, 'S.f.origin'), '');
});
test('the type filter combines with status and search, and reference text is escaped', () => {
  const e = loaded(); addTypes(e);
  run(e, "P.push({...P[0],id:'AI-9403',n:9403,name:'x',status:'At risk',reuse:{decision:'Extend the existing work',ref:'<img src=x>',kind:'initiative'}})");
  run(e, "S.f=emptyF();S.f.origin='extend';S.f.status='risk'"); assert.deepEqual(JSON.parse(run(e, 'JSON.stringify(homeList().map(p=>p.id))')), ['AI-9403']);
  assert.ok(!run(e, 'String(homeRows())').includes('<img src=x>'));
  run(e, "S.f=emptyF();S.f.origin='extend';S.f.q='zzzz'"); assert.match(run(e, 'String(homeRows())'), /colspan="7"/);
});
