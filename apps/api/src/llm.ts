/*
 * Optional: a short plain-language assessment of a new submission from the Claude API.
 * Off unless ANTHROPIC_API_KEY is set. When on, the initiative name, problem and the agent's scan result
 * are sent to Anthropic. Get InfoSec and data-owner approval before enabling it.
 * Not exercised by the automated tests, which have no API key.
 */
async function summarise(p, cfg) {
  if (!cfg.ANTHROPIC_API_KEY) return '';
  const prompt = 'You help an AI governance board. In two sentences, say whether this new initiative looks like a duplicate or can reuse existing work, using only the facts below. Do not invent details.\n\n'
    + 'Initiative: ' + p.name + '\nProblem: ' + p.problem + '\nExpected outcome: ' + p.outcome + '\nScan result: ' + JSON.stringify(p.scan) + '\nAgent recommendation: ' + (p.agent && p.agent.recommendation) + '. ' + (p.agent && p.agent.reason);
  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': cfg.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: cfg.ANTHROPIC_MODEL, max_tokens: 200, messages: [{ role: 'user', content: prompt }] }),
      signal: AbortSignal.timeout(15000),
    });
    if (!r.ok) return '';
    const j = await r.json();
    return (j.content && j.content[0] && j.content[0].text || '').trim().slice(0, 600);
  } catch (e) { return ''; }
}
export { summarise };
