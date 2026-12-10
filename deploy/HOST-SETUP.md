# Host setup checklist (for the machine owner / IT)

Draft for review. Not yet run on a real host or load balancer. Assumes the hub runs in Docker on a server in AWS behind an Application Load Balancer (ALB); confirm the server type (EC2, ECS or other) with your cloud team.

## Needs from IT
- A Linux server or VM with Docker Engine and Docker Compose v2, in a private subnet.
- An internal ALB (scheme "internal") with an HTTPS listener on 443 and a certificate from AWS Certificate Manager for the chosen name (`ai-portfoliohub.smarsh` is a placeholder; confirm the intended name).
- ALB security group: inbound 443 only from the corporate and VPN address ranges, supplied by the network team.
- Server security group: inbound 8080 only from the ALB's security group.
- Target group (HTTP, port 8080) with health check path `/livez`. Do not use `/healthz` for the target check: it returns 503 when the agent is stale or a save failed, and a single unhealthy target would make the whole site answer 503.
- DNS record for the name pointing at the ALB.
- An owner for patching, restarts and backups.

## Steps (run from the `deploy` folder on the server)
1. Copy `portfolio-hub-service-bundle.tar.gz` to the server and extract it, for example into `/opt/portfolio-hub-service`.
2. Create `deploy/.env`. `API_TOKEN` is the admin key: only you hold it. Anyone can view with no sign-in; you sign in with this key and issue personal Add/Edit/Delete keys on the Access page. Do not leave it empty (that makes everyone an editor).
   ```
   umask 077
   printf 'API_TOKEN=%s\nANTHROPIC_API_KEY=\nWEBHOOK_URL=\n' "$(openssl rand -hex 32)" > .env
   grep API_TOKEN .env    # note it down somewhere safe
   ```
3. Validate the compose file (prints nothing on success):
   ```
   docker compose -f docker-compose.internal.yml config -q && echo "config OK"
   ```
4. Start:
   ```
   docker compose -f docker-compose.internal.yml up -d --build
   docker compose -f docker-compose.internal.yml ps
   ```
5. On the server, check the process: `curl -s http://localhost:8080/healthz` should contain `"ok":true`.
6. Create the ALB, target group and security groups as listed above, and register the server.
7. Verify through the ALB: `./verify.sh https://<name> <admin key>` from an office machine, and `EXPECT_BLOCKED=1 ./verify.sh https://<name>` from a non-office network (expects no access). Schedule `uptime-check.sh` every 5 minutes against `/healthz`; that is where agent and backup problems show up.
8. Create your first people: open the URL, sign in with the admin key, open Access, and issue keys.
9. Backups: schedule `backup-offhost.sh` daily (see the comment in the script).
10. Start on boot: enable the Docker service (`systemctl enable docker`). The container uses `restart: unless-stopped`.
11. Updates: replace the files, then run step 4 again.

## Before go-live
- Viewing needs no sign-in, so anyone who can reach the ALB can read all hub data. The only restriction is the ALB scheme and security group. Test from a non-office network.
- Port 8080 on the server must not be open to anything except the ALB. If it is, the restriction and the real-client-address logic are bypassed (`TRUST_PROXY=true` trusts the last X-Forwarded-For entry, which is only reliable when requests arrive through the ALB).
- If a second proxy or CDN is added in front of the ALB, the client-address handling needs review.
- InfoSec confirms data classification and the access method for people outside the office (VPN). Do not expose the ALB publicly.
- SSO (for example Entra, via ALB OIDC authentication) is the next hardening step if per-user access control is needed. Not built or tested here.

## Okta sign-in (optional)
1. In Okta, create an OIDC web app using the authorization code flow. Sign-in redirect URI: `https://<hub address>/auth/callback`. Assign it to the people or groups who should reach the Hub.
2. Add a `groups` claim to the ID token (the authorization server you use, Claims, filter on the Hub groups).
3. Create three groups, for example `hub-admins`, `hub-reviewers`, `hub-users`, and add people.
4. Add to `deploy/.env`: `SESSION_SECRET` (`openssl rand -hex 32`, required, different from `API_TOKEN`), `PUBLIC_URL`, `OKTA_ISSUER` (for example `https://yourorg.okta.com/oauth2/default`), `OKTA_CLIENT_ID`, `OKTA_CLIENT_SECRET`, `OKTA_GROUP_ADMIN`, `OKTA_GROUP_REVIEWER`, `OKTA_GROUP_CONTRIBUTOR`. Restart.
5. Test with one person per role before announcing. Set `PERSONAL_KEYS=false` when everyone has moved over.
The server must be able to reach the Okta issuer address over HTTPS. Not run against a real Okta tenant.

## Infrastructure settings the Hub cannot enforce (check each)
- Security group on the server: inbound 8080 only from the load balancer's security group. Otherwise the real-client-address handling and the internal-only promise can be bypassed.
- Load balancer: the port 80 listener redirects to 443; internal scheme; security group limited to corporate and VPN ranges.
- Encryption at rest on the server disk (EBS encryption or equivalent). Set `BACKUP_PASSPHRASE` for off-host backups and store it somewhere other than the host.
- Okta: assign the app only to the Hub groups, and require MFA in the Okta sign-on policy.
- After go-live, rehearse "Sign everyone out" on the Access page once.

## Teams and Jira (optional, add when ready)

Board decisions work without either. Until connected, the Hub only records them (Access page, Integrations).
- **Teams:** set `WEBHOOK_URL` (and `WEBHOOK_FORMAT=teams-card` for a Teams Workflows webhook), then restart.
- **Jira:** set `JIRA_BASE_URL`, `JIRA_PROJECT`, `JIRA_EMAIL` and `JIRA_TOKEN` in `deploy/.env`, then restart. On the Access page, use "Create Jira tickets for N approved initiatives" for ones approved earlier.
- Neither has been tested against a real Teams channel or Jira site. Approve one test initiative first and check the Integrations list shows Sent.
