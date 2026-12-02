#!/usr/bin/env bash
# Post-deploy check. Run it once after the first deploy and after every update.
#   ./verify.sh https://hub.internal.example [ADMIN_KEY]
#   EXPECT_BLOCKED=1 ./verify.sh https://hub.internal.example     (run from a NON-office network: expects the request to be refused or time out)
# -k is used so the check works before the certificate is trusted; set STRICT_TLS=1 to enforce it.
set -uo pipefail
BASE="${1:?usage: verify.sh <base-url> [admin-key]}"; KEY="${2:-}"; BASE="${BASE%/}"
C=(curl -s --max-time 10); [ "${STRICT_TLS:-0}" = "1" ] || C+=(-k)
pass=0; fail=0
ok()   { echo "PASS  $1"; pass=$((pass+1)); }
bad()  { echo "FAIL  $1"; fail=$((fail+1)); }
code() { "${C[@]}" -o /dev/null -w '%{http_code}' "$@"; }

if [ "${EXPECT_BLOCKED:-0}" = "1" ]; then
  s=$(code "$BASE/")
  # An internal ALB behind a security group usually drops the connection (000); an extra rule may return 403.
  case "$s" in 000|403) ok "outside the private network the hub is not reachable (got $s)";; *) bad "expected no access (000 or 403) from outside the private network, got $s";; esac
  echo; echo "$pass passed, $fail failed"; [ "$fail" -eq 0 ]; exit $?
fi

case "$BASE" in https://*) ok "served over HTTPS";; *) bad "not HTTPS (fine for a local test, not for the shared host)";; esac
h=$("${C[@]}" "$BASE/healthz"); echo "$h" | grep -q '"ok":true' && ok "health check reports ok" || bad "health check is not ok: $h"
echo "$h" | grep -q '"warnings":\[\]' && ok "no health warnings" || echo "NOTE  health warnings: $(echo "$h" | sed -n 's/.*"warnings":\(\[[^]]*\]\).*/\1/p')"
root=$("${C[@]}" "$BASE/")
if echo "$root" | grep -q 'id="root"'; then
  ok "the new web app is served at /"
  [ "$(code "$BASE/common")" = "200" ] && ok "page URLs work (/common)" || bad "/common does not load, so page URLs are broken"
elif echo "$root" | grep -q '__LIVE__'; then echo "NOTE  the classic dashboard is served at / (the web app has not been built into this image)"
else bad "/ does not look like the dashboard"; fi
[ "$(code "$BASE/legacy")" = "200" ] && ok "the classic dashboard loads at /legacy" || bad "/legacy does not load"
[ "$(code "$BASE/api/state")" = "200" ] && ok "anyone on the network can read" || bad "/api/state is not readable"
"${C[@]}" -D - -o /dev/null "$BASE/" | grep -qi '^content-security-policy:' && ok "content security policy header present" || bad "content security policy header missing"
s=$(code -X POST -H 'Content-Type: application/json' -d '{"up":{"decisions":[{"id":"verify-probe"}]},"del":{}}' "$BASE/api/patch")
[ "$s" = "403" ] && ok "a visitor without a key cannot save (403)" || bad "an unauthenticated save returned $s, expected 403"
if [ -n "$KEY" ]; then
  me=$("${C[@]}" -H "Authorization: Bearer $KEY" "$BASE/api/me"); echo "$me" | grep -q '"role":"admin"' && ok "the admin key works" || bad "the admin key was not accepted: $me"
  [ "$(code -H "Authorization: Bearer $KEY" "$BASE/api/admin/users")" = "200" ] && ok "the admin API answers" || bad "the admin API does not answer"
else echo "NOTE  no admin key given, so sign-in was not checked"; fi
echo; echo "Also: from a non-office network run  EXPECT_BLOCKED=1 ./verify.sh $BASE  and open every page in two browsers."
echo "$pass passed, $fail failed"; [ "$fail" -eq 0 ]
