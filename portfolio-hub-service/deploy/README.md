# Internal host deployment

Runs the hub in Docker on a server behind an AWS Application Load Balancer, which provides HTTPS and the internal-only restriction. See `HOST-SETUP.md` for the full checklist.

## Quick start

1. Create `deploy/.env` (never commit it) with `API_TOKEN` (generate with `openssl rand -hex 32`), and optionally `ANTHROPIC_API_KEY` (leave empty unless InfoSec approves Claude API use) and `WEBHOOK_URL`.
2. Check and start (from the `deploy` folder):
   ```
   docker compose -f docker-compose.internal.yml config -q && echo "config OK"
   docker compose -f docker-compose.internal.yml up -d --build
   curl -s http://localhost:8080/healthz
   ```
3. Configure the ALB (internal scheme, ACM certificate, security groups, target group on port 8080 with health check `/livez`).
4. Run `./verify.sh https://<name> <admin key>`.
5. Schedule the off-host backup (see the comment in `backup-offhost.sh`).

## Access from outside the office

Use the corporate VPN, with InfoSec approval. Do not make the ALB public.

## Not verified

These files have not been run. Validate the compose file, the first start and the ALB settings on the real environment before relying on them. The shared admin key plus issued personal keys are the only sign-in.
