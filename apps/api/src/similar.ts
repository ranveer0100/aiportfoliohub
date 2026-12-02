/*
 * Pre-submission search. Runs the dashboard's own matching rules (domain suggestion, overlap scan, strong-match gate)
 * against the stored data, so the separate /submit page and the main dashboard give the same answer.
 * Read-only: it never changes the stored data.
 */
import vm from 'node:vm';

const FN = `(function(name,text){
  var t=(name+' '+text).trim();
  if(t.length<24) return {ready:false};
  var sg=suggestDomain(t);
  var o=overlapCheck({self:null,name:name||'New idea',problem:text,outcome:'',cons:[],rows:sg.type?[{type:sg.type,dom:sg.dom,name:'',inp:'',out:''}]:[]});
  return JSON.parse(JSON.stringify({ready:true,suggestion:sg,same:o.same,peers:o.peers,adjacent:o.adjacent,wording:o.wording,
    caps:o.caps.slice(0,3),registry:o.registry.slice(0,3),domains:o.domains,strong:strongMatch(o),flags:flagsFromOverlap(o),
    scanned:active().length,entries:liveCaps().length,tools:REG.tools.length,gate:{initiative:GATE_INIT,tool:GATE_TOOL}}));
})`;

export function similar(engine: any, state: any, today: string, name: unknown, text: unknown) {
  engine.load(state, today);
  const fn = vm.runInContext(FN, engine.ctx);
  return fn(String(name || '').slice(0, 300), String(text || '').slice(0, 4000));
}
