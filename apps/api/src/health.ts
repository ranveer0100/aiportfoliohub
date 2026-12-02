/* Health for uptime monitors. `ok` is false (and /healthz answers 503) only for conditions an operator must act on:
 * the agent has stopped running, or the last save to storage failed. Backup age and access review are warnings. */
export interface HealthInput {
  rev: number; storage: string; uptimeMs: number; agentIntervalMin: number; agentLastRunMs: number; agentLastRun: string;
  lastSaveOk: boolean; saveFailures: number; lastSaveError: string; lastBackupAt: string; accessReviewDue: boolean; auditOk: boolean; now: number;
}
export function healthOf(h: HealthInput) {
  const staleAfter = (2 * h.agentIntervalMin + 5) * 60000;
  const ref = h.agentLastRunMs || (h.now - h.uptimeMs);
  const agentAgeMin = Math.round((h.now - ref) / 60000);
  const agentStale = h.now - ref > staleAfter;
  const backupAgeH = h.lastBackupAt ? Math.round((h.now - Date.parse(h.lastBackupAt)) / 36e5) : null;
  const warnings: string[] = [];
  if (h.storage === 'sqlite' || h.storage === 'json') {
    if (backupAgeH === null && h.uptimeMs > 36 * 36e5) warnings.push('No backup has been taken yet');
    else if (backupAgeH !== null && backupAgeH > 36) warnings.push('Last backup is ' + backupAgeH + ' hours old');
  }
  if (h.accessReviewDue) warnings.push('Access review is due');
  if (!h.auditOk) warnings.push('Activity log chain does not verify');
  const problems: string[] = [];
  if (agentStale) problems.push('The agent has not run for ' + agentAgeMin + ' minutes');
  if (!h.lastSaveOk) problems.push('The last save to storage failed: ' + h.lastSaveError);
  return { ok: problems.length === 0, status: problems.length ? 'problem' : warnings.length ? 'warning' : 'ok', problems, warnings, rev: h.rev, storage: h.storage,
    agentLastRun: h.agentLastRun, agentAgeMin, saveFailures: h.saveFailures, lastBackupAt: h.lastBackupAt, backupAgeH };
}
