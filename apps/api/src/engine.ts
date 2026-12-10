/*
 * Runs the dashboard's own logic (domain mapping, overlap scan, workflow rules) on the server,
 * so the agent and the browser always apply the same rules. The dashboard script is loaded into
 * an isolated vm context with a stubbed DOM. This keeps one source of truth for the prototype.
 * For a long-lived product, extract this logic into a shared module and test it directly.
 */
import vm from 'node:vm';
import fs from 'node:fs';

function makeStub() {
  const p = new Proxy(function () {}, {
    get: (t, k) => (k === 'innerHTML' || k === 'textContent' || k === 'value' || k === 'id' ? '' : k === Symbol.toPrimitive ? () => '' : p),
    apply: () => p,
    set: () => true,
    has: () => true,
  });
  return p;
}

class Engine {
  win: any; ctx: any; hub: any;
  constructor(htmlPath: string) {
    const html = fs.readFileSync(htmlPath, 'utf8');
    const script = html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>'));
    const win: any = { scrollTo() {}, __LIVE__: false };
    const sandbox = {
      window: win,
      document: { querySelector: () => makeStub(), querySelectorAll: () => [], addEventListener() {}, documentElement: { dataset: {} }, activeElement: null },
      navigator: {},
      matchMedia: () => ({ matches: false }),
      setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0,
    };
    this.win = win;
    this.ctx = vm.createContext(sandbox);
    new vm.Script(script, { filename: 'dashboard.js' }).runInContext(this.ctx);
    this.hub = win.__hub;
  }
  /** Feature switches the dashboard code reads (for example whether tools are shown). */
  setFeatures(f) { this.win.__hub.setFeatures(f); }
  load(state, today) { this.hub.setToday(today); this.hub.applyState(JSON.parse(JSON.stringify(state))); }
  dump() { return this.hub.exportState(); }
  seed() { return this.hub.exportState(); }
  as(name) { this.win.__USER__ = name; }
}
export { Engine };
