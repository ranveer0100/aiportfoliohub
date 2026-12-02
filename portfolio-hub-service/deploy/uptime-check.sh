#!/usr/bin/env bash
# Uptime check for cron or any monitoring tool. Exits non-zero when /healthz is down or reports a problem.
#   */5 * * * * /opt/portfolio-hub-service/deploy/uptime-check.sh https://hub.internal.example
# /healthz answers 503 when the agent has stopped running or the last save to storage failed.
# Set WEBHOOK_URL (Teams or Slack compatible) to be told once when it goes down and once when it recovers.
set -uo pipefail
URL="${1:?usage: uptime-check.sh <base-url>}"; URL="${URL%/}"
STATE="${STATE_FILE:-/tmp/hub-uptime.state}"
out=$(curl -sk --max-time 10 -w '\n%{http_code}' "$URL/healthz" 2>&1); status="${out##*$'\n'}"; body="${out%$'\n'*}"
notify() { [ -n "${WEBHOOK_URL:-}" ] && curl -s --max-time 10 -H 'Content-Type: application/json' -d "{\"text\":\"$1\"}" "$WEBHOOK_URL" >/dev/null || true; }
if [ "$status" = "200" ]; then
  warn=$(echo "$body" | sed -n 's/.*"warnings":\(\[[^]]*\]\).*/\1/p'); [ "$warn" != "[]" ] && echo "WARNING: $warn"
  [ -f "$STATE" ] && { rm -f "$STATE"; notify "AI Portfolio Hub has recovered."; }
  echo "OK"; exit 0
fi
msg="AI Portfolio Hub check failed (HTTP ${status:-none}): $(echo "$body" | sed -n 's/.*"problems":\(\[[^]]*\]\).*/\1/p' | head -c 300)"
echo "$msg"; [ -f "$STATE" ] || { date > "$STATE"; notify "$msg"; }
exit 1
