import path from 'node:path';

/** Project root (the folder that holds apps/, packages/ and legacy/). */
export const ROOT = path.resolve(import.meta.dirname, '..', '..', '..');

/** All settings come from environment variables. See .env.example. */
export const cfg = {
  PORT: +(process.env.PORT || 0) || 8080,
  DATA_DIR: process.env.DATA_DIR || path.join(ROOT, 'data'),
  API_TOKEN: process.env.API_TOKEN || '',
  // Okta single sign-on (OpenID Connect, authorization code with PKCE). Leave OKTA_ISSUER empty to keep access keys only.
  OKTA_ISSUER: (process.env.OKTA_ISSUER || '').replace(/\/$/, ''),   // for example https://yourorg.okta.com/oauth2/default
  OKTA_CLIENT_ID: process.env.OKTA_CLIENT_ID || '',
  OKTA_CLIENT_SECRET: process.env.OKTA_CLIENT_SECRET || '',          // leave empty for a public (PKCE only) Okta app
  OKTA_GROUPS_CLAIM: process.env.OKTA_GROUPS_CLAIM || 'groups',
  OKTA_GROUP_ADMIN: process.env.OKTA_GROUP_ADMIN || '',
  OKTA_GROUP_REVIEWER: process.env.OKTA_GROUP_REVIEWER || '',
  OKTA_GROUP_CONTRIBUTOR: process.env.OKTA_GROUP_CONTRIBUTOR || '',  // empty = every signed-in person is a Contributor
  OKTA_ALLOW_HTTP: process.env.OKTA_ALLOW_HTTP === 'true',           // tests only; Okta is always https
  SESSION_SECRET: process.env.SESSION_SECRET || '',                  // signs the sign-in cookie; falls back to API_TOKEN
  PERSONAL_KEYS: process.env.PERSONAL_KEYS !== 'false',              // false retires personal access keys once Okta is live
  TRUST_PROXY: process.env.TRUST_PROXY === 'true',          // true behind a load balancer that sets X-Forwarded-For (AWS ALB)
  COOKIE_SECURE: process.env.COOKIE_SECURE === 'true',
  STORE: process.env.STORE || 'sqlite',                     // sqlite | postgres | json
  PUBLIC_READ: process.env.PUBLIC_READ !== 'false',         // anyone can view without signing in
  BACKUP_COPY_DIR: process.env.BACKUP_COPY_DIR || '',        // optional second copy of each daily backup (another disk or a mounted share)
  DATABASE_URL: process.env.DATABASE_URL || '',            // used when STORE=postgres
  PGSSL: process.env.PGSSL === 'true',
  SHOW_TOOLS: process.env.SHOW_TOOLS === 'true',             // starting value for showing MCP tools in the registry; the admin toggle overrides it
  UI: process.env.UI || 'dashboard',                         // dashboard (default) serves the main dashboard at /. react serves the unfinished React app instead
  WEB_DIST: process.env.WEB_DIST || path.join(ROOT, 'apps', 'web', 'dist'),   // built React app; when absent the legacy dashboard is served at /
  SEED: process.env.SEED || 'empty',                       // empty | sample
  AGENT_INTERVAL_MIN: +(process.env.AGENT_INTERVAL_MIN || 0) || 15,
  AUTO_APPROVE_CLEAN: process.env.AUTO_APPROVE_CLEAN === 'true',
  REG_DAYS: +(process.env.REG_DAYS || 0) || 14,
  STALE_DAYS: +(process.env.STALE_DAYS || 0) || 30,
  TELEMETRY_CONNECTED: process.env.TELEMETRY_CONNECTED === 'true',
  WEBHOOK_URL: process.env.WEBHOOK_URL || '',
  WEBHOOK_FORMAT: process.env.WEBHOOK_FORMAT || 'text',      // text | teams-card (use teams-card for a Teams Workflows webhook)
  JIRA_BASE_URL: process.env.JIRA_BASE_URL || '',            // for example https://yourcompany.atlassian.net (all four JIRA_ values are needed to connect)
  JIRA_PROJECT: process.env.JIRA_PROJECT || '',              // the project key, for example AI
  JIRA_EMAIL: process.env.JIRA_EMAIL || '',                  // the account the API token belongs to
  JIRA_TOKEN: process.env.JIRA_TOKEN || '',                  // an Atlassian API token
  JIRA_ISSUE_TYPE: process.env.JIRA_ISSUE_TYPE || 'Epic',
  PUBLIC_URL: process.env.PUBLIC_URL || '',                  // used in notification links, for example https://hub.example.internal
  ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY || '',
  ANTHROPIC_MODEL: process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5',
};
