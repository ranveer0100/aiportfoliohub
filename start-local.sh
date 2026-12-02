#!/usr/bin/env bash
# Starts the hub locally without Docker. Sign-in is OFF by default (internal use).
# Usage: ./start-local.sh            sign-in off
#        AUTH=on ./start-local.sh    sign-in on, token read from deploy/.env
# Leave the terminal open; Ctrl+C stops the hub.
set -euo pipefail
cd "$(dirname "$0")"

command -v node >/dev/null || { echo "node not found: install Node 22.18 or later" >&2; exit 1; }

if [ "${AUTH:-off}" = "on" ]; then
  [ -f deploy/.env ] || { echo "deploy/.env not found" >&2; exit 1; }
  API_TOKEN=$(grep '^API_TOKEN=' deploy/.env | cut -d= -f2- | tr -d '[:space:]')
  [ "${#API_TOKEN}" -eq 64 ] || { echo "API_TOKEN in deploy/.env is missing or not 64 characters" >&2; exit 1; }
  export API_TOKEN
else
  unset API_TOKEN
  echo "WARNING: sign-in is OFF. Anyone who can reach this port can read and change the data." >&2
fi

export PORT="${PORT:-8080}"
export COOKIE_SECURE="${COOKIE_SECURE:-false}"   # plain HTTP locally; set true behind HTTPS
echo "Hub starting on http://localhost:$PORT"
exec node apps/api/src/server.ts
