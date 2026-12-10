# AI Portfolio Hub

Draft for human review: the agent recommends, people decide.

## Structure
```
packages/core   Typed domain logic shared by API and web (patch rules, permissions, common-capability inference)
apps/api        Node + TypeScript service: permissions, storage, agent, serves the web app
apps/web        React + TypeScript + Vite app with a real URL per page
legacy/         The original single-file dashboard (served at /legacy; the agent still runs its logic)
deploy/         Server setup (compose, ALB checklist, backups)
```
**Stack.** Frontend React 19, TypeScript, Vite, React Router. Backend Node 22+ running TypeScript directly (no build step for the API). Storage behind one interface with three adapters: SQLite (default), PostgreSQL, JSON file.

**Migration is incremental.** The new web app already has real pages for Overview, Common capabilities, All initiatives, Agent activity and Access. Pages not yet ported (Domain dashboard, Submit, Review queue, Capability registry) open in the classic dashboard at `/legacy`, which keeps working. Until `apps/web/dist` exists the service serves the classic dashboard at `/`, so nothing breaks.

**Run.**
```
npm install              # web app and optional Postgres driver (needs npm access)
npm run build            # builds apps/web/dist
API_TOKEN=<admin key> npm start     # http://localhost:8080
npm run dev:web          # optional: Vite on :5173, proxies the API on :8080
npm test                 # unit and end-to-end checks (need no install)
```

**What has and has not been verified.** The core and API are type-checked and covered by 15 unit and 118 end-to-end checks, including a parity test that the typed common-capability logic matches the classic dashboard row for row. The React app was only syntax- and import-checked and type-checked against stand-in React types; it has not been built with Vite or opened in a browser. The Postgres adapter has not been run against a database. Run `npm install && npm run build && npm run typecheck` once and fix anything it reports.

**Postgres and scale.** Postgres removes the SQLite file limit and brings managed backups and high availability for the data. The API still holds the working state in memory and saves changed rows, so run **one API instance** until reads and writes move to per-request queries with revision checks (next step below).

**Porting backlog (in order).** 1 Extract the remaining shared logic from the classic dashboard into `packages/core` (domain mapping, overlap scan, workflow rules, MCP standard), with a parity test for each; then the agent no longer needs the classic dashboard. 2 Port Review queue, Capability registry (with Reuse and Extend on capabilities), Submit, Domain dashboard. 3 Per-request API reads and writes with revision checks, then run more than one instance. 4 Retire `legacy/`.


## What runs
- **Dashboard** (`legacy/index.html`, served at `/legacy`), open to view with no sign-in; changes need a key from the admin. Changes sync to the server every few seconds.
- **Agent** (`apps/api/src/agent.ts`), runs on start, every `AGENT_INTERVAL_MIN` minutes, and ~1.5s after any change. It:
  - triages each new submission (re-scans catalogue, capabilities and MCP registry; writes a recommendation and log entry);
  - finds common capabilities (same domain and type, duplicate catalogue entries, similar wording across types);
  - tracks the MCP Tool Registry (pending mappings, stale or server-less tools, similar tools, incomplete servers, published capabilities with no tool);
  - raises hygiene findings (untagged initiatives, empty domains, type requests ready).
  Findings open, and close themselves when the cause is fixed. Board members can acknowledge them on the **Agent activity** page.
- It never approves anything unless `AUTO_APPROVE_CLEAN=true` (default false).

## Access (admin-assigned)
Anyone with the URL can view. Adding, editing and deleting need a personal key. The admin (the holder of `API_TOKEN`) signs in from the banner, opens **Access**, creates a key per person and switches **Add**, **Edit** and **Delete** on or off for them. A key is shown once and only its hash is stored; the admin can issue a new key, disable or remove a person. Add means creating new items, Edit means changing existing ones (including approvals and answering requests), Delete means removing items. The server checks this on every save, not only in the page. If the server has no `API_TOKEN`, it runs in open mode and everyone can edit.

## Internal-use safeguards
The Hub is for internal use only. These seven items decide whether its data can be trusted and recovered. Everything here is built and tested except where marked.

| Concern | What the Hub does | What you do |
|---|---|---|
| Lost updates | A save from an old copy is merged field by field: changes to different fields of the same item are combined automatically (the page sends the copy it started from). Only when two people changed the same field does the server refuse (HTTP 409), naming the field and both values. The dashboard then keeps the person's edit on screen and offers Keep mine / Keep theirs per field. Agent notes and decision logs are never overwritten. | Nothing. The new web app handles a clash on Common capabilities by refreshing; its other pages do not edit yet. |
| Backups | A consistent database copy daily into `/data/backups` (14 kept). `BACKUP_COPY_DIR` also copies each one to a second disk or mounted share. `node apps/api/src/restore.ts <backup.db> [data-dir]` restores one and keeps the old database beside it (stop the service first). | Set `BACKUP_COPY_DIR` or schedule `deploy/backup-offhost.sh`. Do a test restore once and record the steps. Restore inside Docker has not been run: `docker compose -f docker-compose.internal.yml stop hub`, then `docker compose -f docker-compose.internal.yml run --rm --no-deps hub node apps/api/src/restore.ts /data/backups/hub-YYYY-MM-DD.db /data`, then `up -d hub`. |
| Verification | `deploy/verify.sh <url> [admin-key]` checks HTTPS, health, page URLs, read access, that a visitor cannot save, and the admin key. `EXPECT_BLOCKED=1 deploy/verify.sh <url>` from a non-office network expects 403. | Run it after every deploy. Build the web app and the Docker image once (`npm run ci`, `docker compose ... up --build`) and open every page in two browsers. These have not been run from the build environment. |
| Key hygiene | The Access page shows each key's age and last use, flags keys unused for 90 days (or never used 30 days after issue), and has "Mark access reviewed". The agent raises findings when a review is due or keys look stale. A warning is logged when `API_TOKEN` is shorter than 32 characters. | Keep the admin key in a password manager. Rotate it by changing `API_TOKEN` and restarting (admin sessions end; personal keys are unaffected). Disable or remove a person's key when they leave. Review the list every 90 days. |
| Audit | The activity log is hash-chained, records the items changed and who (the key holder), shows whether the chain verifies, and can be downloaded as CSV (admin). It is tamper-evident, not tamper-proof: someone who can rewrite the whole database can rewrite the chain. | Ask Compliance whether the Hub is meant to be the record of approvals. If yes, add SSO identity and an append-only store. Approver names typed in the classic dashboard are unverified. This is not legal or regulatory advice. |
| Minimal pipeline | `npm run ci` runs type-check, tests and the web build. `.github/workflows/ci.yml` and `azure-pipelines.yml` run it on every change. | Keep the file for your CI system and delete the other. Neither has been run. |
| Monitoring | `/healthz` returns HTTP 503 when the agent has stopped (no run for twice the interval plus 5 minutes) or the last save failed, and lists warnings (stale backup, review due, chain broken). The Agent activity page shows the same. `deploy/uptime-check.sh <url>` is a cron-ready check that can post once to `WEBHOOK_URL` on failure and on recovery. The compose files rotate Docker logs (10 MB, 5 files). | Schedule `uptime-check.sh` every 5 minutes or point your monitoring tool at `/healthz`. |

## Navigation
Domain dashboard (the single workflow and tiles), Submit, Review queue (including build-new decisions), Common capabilities, Capability registry (Capabilities and Tools, with MCP servers and conformance), All initiatives, Agent activity. Reuse opportunities opens from workflow step 8.

## Common capability flow (generic, not tied to MCP)
Declare (by product track) → Classify (type sets the pipeline domain) → Scan → Common found → Owner confirms → Provide once → Expose → Adopt by track. A capability type is **common** when two or more distinct product tracks provide or consume it; the **Common capabilities** page infers this from the data already on each initiative and keeps it *Inferred* until a named owner confirms it (typed, not verified). **Expose** is a decision, not an MCP step: each capability needs an exposure decision before its initiative clears the Approval gate, and can have several exposures (MCP, API, agent, library) or be marked not exposed. MCP-specific rules (manifest, conformance, golden template) apply only to exposures of kind MCP.

## Capability intake and discovery framework
New initiatives and directly registered tools are scanned against existing initiatives, the capability catalogue, the MCP Tool Registry and MCP servers. A close match (initiative 75%+, tool 60%+, starting values) requires a recorded decision: reuse, extend, or build new with a written reason. The decision and the scan are saved on the record. Scan coverage is a tile on the Domain dashboard, build-new decisions are listed on the Review queue, and the agent raises findings for tools with no scan on record. There is no separate Intake framework page. The Hub gates only work that comes through it. A mandate to use it, and detection of servers built elsewhere, are outside the code.

**Generic registry.** The registry tab is Tools, with the MCP servers listed below the tools. Each tool has an *Exposed as* kind (MCP by default; API, Agent, Library). Only MCP tools sit on an MCP server; other kinds have no server. The MCP delivery standard (manifest, golden template, 1-business-day clock) applies to MCP tools and servers. Entries saved before this field existed are treated as MCP.

**Reuse or extend from search.** Each registry search result has Reuse and Extend. Reuse records the team on the tool and adds it to a chosen server and/or links a dependent initiative. Extend records a request (new version, new tool under the capability, or co-build) that the owner answers: accept, accept with conditions, or decline. Owners are not notified automatically, and the Hub does not verify who answers (names are typed). The agent flags requests unanswered past `REG_DAYS`.

## MCP common standard (working draft v0.1, not ratified)
The eight seeded MCP servers are examples of existing or in-flight efforts named in the pod brief. They are a starting list, not part of the standard and not an approved list.
*Display note:* the checklist, proposed GA gate, variation points and open decisions are not shown on the MCP standard page at the moment (removed from view on request). The data, the create-server and register-tool forms, and the agent still use them; conformance counts are shown on each server row in Tools.

There is no separate MCP standard page: the Tools tab shows each MCP server's conformance (closed items, MUST open, basis) in its row. The data compares each listed MCP server against the 49-item conformance checklist in the draft (MUST/SHOULD, how it is verified, status, evidence note). CR&A Interaction Intelligence is seeded from the draft's own self-reported statuses (24 Met, 17 Gap, and so on); other products start as Not assessed. The eight GA gate items the draft proposes are shown as proposed only (decision D-7). Ten open decisions are tracked (D-1 to D-8 from the draft, D-9 and D-10 raised here) and saved by the service. Each MCP tool has a manifest panel with the A.1 fields, derived Light/Heavy approval path, naming and identity-argument lint (advisory), tool and description hashes, approval, history and JSON import. A changed description or schema after approval raises a drift finding. Hashes from an imported manifest are used when present; otherwise the Hub computes its own (not cryptographic). Plain "Confidential" has no approval path in the draft and is left for Infosec to confirm.

**Creating an MCP server** now captures the standard's Part C variation points (gateway, identity provider, permission model, region and residency, classification mapping, the five limits, MCP Apps) and shows the fixed requirements from the standard as non-editable. Gateway, identity provider, permission model and region are required; limits may be left as "To be captured". The tool registration form has an optional manifest section for MCP tools.

**As a system of record:** approver names are typed and not verified, people are identified only by keys the admin issues, and the store is one SQLite file with daily backups. That is not an append-only, per-user audit trail (the draft's AU-1 and AU-2 describe that for the product servers). Before the Hub is relied on for "who approved what", add per-user sign-in through the identity proxy and an append-only history store, and get Infosec review.

## MCP Pod alignment (26 Oct to 20 Nov 2026)
The pod goals are no longer shown on the dashboard. The registry tab opens with the common capability flow instead. The pod model underneath is kept: 1-business-day onboarding (clock starts when a standard server is created in the Hub and stops at the first tool), a searchable tool registry, redundancy review, deployment manifest (SBOM) coverage, Azure/AWS targets, and template coverage by product and cloud. The agent flags servers with no tool after 1 business day. **Golden template.** Teams create a server from the golden template (name, product, owner, cloud, port, authentication, tenancy, target client), pick tools from the catalogue across domains, and get a draft instance configuration. Governance defaults (per-user entitlements, every call audited, no bulk export, redaction) are locked, not form fields. CR&A Interaction Intelligence is marked as the *proposed* golden image; the pod has not agreed it and the Hub does not know its real configuration. Sign-in and the MCP gateway are out of scope for now. The pod window dates are constants (`POD`) in `legacy/index.html`. The manifest download is a draft; the SBOM format and template content are for the pod to define.

## Run
```
cp .env.example .env     # set API_TOKEN
npm test                 # unit tests and 137 end-to-end checks
API_TOKEN=... npm start                # http://localhost:8080
# or
docker compose up --build
```
Node 22.18+ (runs the TypeScript sources directly and has built-in SQLite). The API needs no npm packages; the web app build and `STORE=postgres` do (see below).

## Config
| Variable | Default | Purpose |
|---|---|---|
| API_TOKEN | required | Admin key. Only the admin holds it |
| PUBLIC_READ | true | Anyone can view without signing in; set false to require sign-in for everyone |
| STORE | sqlite | `sqlite` (hub.db in DATA_DIR), `postgres` (needs DATABASE_URL, PGSSL) or `json` |
| DATABASE_URL / PGSSL | empty / false | Postgres connection string; PGSSL=true for TLS |
| BACKUP_COPY_DIR | empty | Second copy of each daily SQLite backup (another disk or mounted share) |
| WEB_DIST | apps/web/dist | Folder of the built web app. If absent, the classic dashboard is served at `/` |
| PORT / DATA_DIR | 8080 / ./data | Listen port, storage folder |
| COOKIE_SECURE | false | Set true behind HTTPS |
| WEBHOOK_URL | empty | Teams or Slack webhook. Told about new access requests, agent activity and board decisions |
| JIRA_BASE_URL | empty | Jira Cloud address, for example https://yourcompany.atlassian.net. Empty means Jira is not connected |
| JIRA_PROJECT | empty | Project key where tickets are created |
| JIRA_EMAIL | empty | Account email of the Jira API user |
| JIRA_TOKEN | empty | Jira API token for that account. Keep it out of git |
| JIRA_ISSUE_TYPE | Epic | Issue type to create |
| WEBHOOK_FORMAT | text | `teams-card` for a Teams Workflows webhook |
| PUBLIC_URL | empty | Base address for links in notifications |
| OKTA_ISSUER, OKTA_CLIENT_ID, OKTA_CLIENT_SECRET | empty | Okta sign-in; see Okta sign-in and roles |
| OKTA_GROUP_ADMIN, OKTA_GROUP_REVIEWER, OKTA_GROUP_CONTRIBUTOR | empty | Okta group names for each role (comma separated allowed) |
| PERSONAL_KEYS | true | false retires personal access keys |
| SHOW_TOOLS | false | Starting value for showing MCP tools in the Capability registry. The admin switch overrides it |
| UI | dashboard | `dashboard` serves the main dashboard at `/`. `react` serves the unfinished React app (needs `npm run build`) |
| TRUST_PROXY | false | Set true behind a load balancer (AWS ALB) so the login throttle uses the real client address |
| SEED | empty | `sample` loads demo data; `conduct` loads only the Conduct Reporting MCP worked example; `mcp` loads that plus the MCP reuse example (Conduct and Cognition contribute, PA, CR&A and EA reuse) |
| AGENT_INTERVAL_MIN | 15 | Agent schedule |
| AUTO_APPROVE_CLEAN | false | Move clean, tagged submissions to Discovery |
| REG_DAYS / STALE_DAYS | 14 / 30 | Escalation thresholds (starting values) |
| TELEMETRY_CONNECTED | false | Hide the "telemetry not connected" note |
| WEBHOOK_URL | empty | Notify on new high/warn findings |
| ANTHROPIC_API_KEY | empty | Optional, off by default and not needed. Adds a short written summary to new submissions if you ever choose to use it (untested; needs InfoSec approval). Nothing on the screens depends on it |

## Deploy to AWS or Azure
Build the image, push it to your registry (ECR/ACR), run it as a single container (ECS Fargate, App Runner, Azure Container Apps) with a persistent volume at `/data` (EFS / Azure Files) and the env vars above, behind HTTPS. Not tested on either cloud from here.

## Limitations
- Single instance only: state is a SQLite file `hub.db` (daily `VACUUM INTO` copies in `data/backups`, 14 kept). Move to a server database before running multiple replicas.
- Access is by personal keys the admin issues; there is no SSO. Keys identify people only as well as they are kept private, and the activity log is a working record, not audit-grade. Viewing needs no sign-in, so keep the URL on the corporate network or VPN unless Infosec approves wider exposure.
- Sync is last-writer-wins per item; agent notes and the decision log are preserved.
- Matching uses keyword similarity with starting thresholds. Tune against real submissions.
- Domain taxonomy, controls and approval rules need sign-off by governance and InfoSec.

## Security checklist before go-live
HTTPS, `COOKIE_SECURE=true`, long random admin key, restrict network access, back up `/data`, decide on Claude API use.

## Catalog

The Catalog page lists every initiative, capability and tool grouped by pipeline domain, with search and kind/domain filters and Reuse/Extend actions on tools. The Submit form's similarity check scans the same catalog and links to it ("See everything in this domain"). Matching is keyword-based. The page is in the served legacy UI; the React app does not have it yet.

## Leadership view

A separate read-only page at `/leadership` shows every active AI initiative with status, stage, risks, dependencies and a timeline (submission to target date, with forecast slippage). It reads `/api/state` and does not change or embed the main dashboard. Same visibility rule as the rest of the Hub (`PUBLIC_READ`).

### Dependencies, reusable initiatives and pre-submission search

`/leadership` has three tabs: Timeline, Dependencies (recorded dependencies linked to initiatives or capabilities, with concerns such as an at-risk or late upstream) and Reusable initiatives (capabilities that came from initiatives, with adoption by track).

`/submit` is a separate submission page. As the person describes the idea it calls `POST /api/similar`, which runs the main dashboard's own matching rules against the stored data (read-only). A close match (initiative 75%+, tool 60%+, starting values) requires the person to choose Reuse, Extend or Build new with a reason before submitting. The record is saved through the normal `/api/patch` route, so it needs an access key with Add permission and appears in the main dashboard's review queue as Awaiting review. It has no capability stubs or provides/consumes detail; the board completes those. The main dashboard file is unchanged.

**Keyword search and reuse/extend on `/submit`.** Step 1 is a keyword box. As the person types (and as they fill the name and problem), the page calls `POST /api/search` (keyword scoring over name, capabilities, domain, problem and outcome; word-start matching; merged and draft initiatives excluded; weak matches under 25% dropped) and `POST /api/similar` (the overlap rules), then merges both into one list, best first, with the typed keywords highlighted. Each result has **Reuse this** and **Extend this** buttons. Choosing one opens fields for the additional scope, additional capabilities and incremental value (Extend needs all three; Reuse needs scope and value), which are saved on the new record as `reuse.scope`, `reuse.capabilities`, `reuse.value` with a readable summary in `reuse.why`, plus a dependency line and a `related` link. **None of these fit** continues as a new initiative; if a strong match exists the person must then give a reason. The leadership view's Reusable initiatives tab lists these requests. Both search endpoints are read-only, rate-limited, and keyword-based, so they will not catch a similar idea described in very different words.

**The same keyword search on the main dashboard.** The dashboard's own Submit form (`Submit an AI initiative`) now has the same keyword box, merged results with highlighting, Reuse this / Extend this buttons, and the additional scope, capabilities and incremental value fields. It runs in the browser against the data already loaded (`kwSearch` in `legacy/index.html` mirrors `apps/api/src/search.ts`; a test checks they give identical answers). The keyword box and the written description are scored separately, so a long description does not hide a keyword match. Choosing an initiative replaces the old "Reuse decision needed" box; "None of these fit" falls back to it. The form still requires the capability section, because that describes what the initiative provides or consumes. Reuse and extend decisions are saved as `Reuse as is` and `Extend the existing work` on both pages, so the dashboard's reuse counts include them. The Submit page is two steps: step 1 is the keywords, the name and the problem, with matching initiatives listed straight below. Clicking **Reuse this** or **Extend this** opens the scope, capabilities and value fields inside that result (with a Reuse as is / Extend it switch and Cancel), scrolls to them and moves the cursor into the first one. Step 2 then asks only for the essentials (your name, department, track, business owner, target date); platform, category tag, capability section and the other details move into "More details (optional)" and default to the chosen initiative's values. A new initiative with no match still gets the full form.

**Menu and pages (simplified).** The left menu has four items: **Dashboard** (landing page), **Submit an initiative**, **Review queue** and **Catalog**, plus **Access** for admins. The Dashboard is one table of every submitted initiative (status, short description, owner, platform/stack, related and dependent initiatives) with five filter tiles and a search box; selecting a row opens the existing detail panel with overlaps, reuse, dependencies, risks and the decision log. **Catalog** is a guided journey: *Browse the catalog* on its own, or follow an initiative through six numbered steps (1 Submit and scan, 2 Workflow, 3 Pipeline, 4 Common capabilities, 5 Capability registry, 6 Agent activity). Each step opens with a plain description, a "Follow an initiative" picker that shows where that initiative stands at the step, and Back and Next buttons. Submitting an initiative selects it for following. The separate `/leadership` and `/submit` pages now redirect into the Hub (`/` and `/#intake`); their files stay in `leadership/` but are no longer served. `/request-access` is unchanged. The table has an **Initiative type** column (New, Reuse or Extend; Reuse and Extend rows name the initiative they build on) and an **Initiative type** filter. An initiative counts as Extend or Reuse only if its recorded decision says so; everything else (including "Build new" and anything submitted before decisions were recorded) counts as New.

### Access requests

People without a key open `/request-access` (linked from the read-only banner), give name, email, team, the permissions they want and a reason. The request is stored, written to the activity log, and sent to `WEBHOOK_URL` (set `WEBHOOK_FORMAT=teams-card` for a Teams Workflows webhook). The admin sees pending requests, with a count on the Access menu item, on the Access page. Approving creates a personal key (shown once, send it privately) with the permissions the admin chooses; rejecting records an optional note. A pending request older than 3 days becomes an agent finding. Requests are not verified; limits are 5 per address per hour and 100 pending in total.

## Okta sign-in and roles

The Hub runs the Okta login itself (OpenID Connect, authorization code with PKCE). Set `PUBLIC_URL` to the address people use, then in Okta register a web app with sign-in redirect URI `<PUBLIC_URL>/auth/callback`, add a `groups` claim to the ID token, and set the `OKTA_*` variables. People use **Sign in with Okta** on the read-only banner.

| Role | Okta group | Can do |
|---|---|---|
| Admin | `OKTA_GROUP_ADMIN` | Everything, including Delete and the Access page |
| Reviewer | `OKTA_GROUP_REVIEWER` | Add; edit any item, including board fields |
| Contributor | `OKTA_GROUP_CONTRIBUTOR` (empty = everyone who signs in) | Add; edit items they own |

Ownership: the person who added the item, or a named owner on it (initiative owner, business owner, delivery lead, tool or capability owner) matching their Okta name or email. Contributors cannot change `gate`, `follow`, `stage`, `flags`, `reuse`, `jira` on initiatives, `state` or `mat` on capabilities, or `golden` on servers, cannot move an initiative in or out of the review states, and can only add to decisions and types. Joining a type request, extending a tool and recording adoption stay open to everyone. Delete is Admin only. Initiatives and capabilities cannot be deleted by anyone (existing rule).

Roles are read from Okta groups at sign-in; sessions last 4 hours. A person in none of the groups (when a Contributor group is set) gets no session. `API_TOKEN` stays required as a break-glass admin key and for automation. `PERSONAL_KEYS=false` stops accepting personal keys and points the request-access page to Okta groups. Not tested against a real Okta tenant: the tests use a fake Okta that follows the same protocol.

## Track owners, approval and stakeholder support

- **Track owners:** an admin sets an owner (and an optional deputy) for each product track on the Access page, with name and Okta email. The email must match the person's Okta sign-in. Everyone sees the names; emails stay on the server.
- **Queue card header:** each card leads with a highlighted line such as "Marketing · Professional Archive" and who approves it.
- **Approval:** the owner of the track approves, reuses, extends or sends back initiatives in that track. The board (Reviewers and Admins) decides duplicates, anything that touches another track, merges, and any track with no owner set. An owner cannot approve their own submission. The server enforces this on the save route and the decision route, not only on the buttons.
- **Support:** any signed-in person can add Support or Raise a concern with a short comment (280 characters, a concern needs at least 10). One response per person; sending again replaces it. It is advice and does not block approval. The submitter cannot support their own initiative.
- **Dashboard:** the status column shows who an initiative is waiting on and the support and concern counts; the detail panel lists the responses.
- **Teams (dummy until connected):** a new or resubmitted initiative sends "Waiting for <owner>, the track owner", or says the board decides when no owner is set.
- **Limits:** owners are matched by email, so only people signed in with Okta can be track owners. Personal-key holders count as the board. "Touches another track" is judged from the reuse parent and open overlap flags, not from every link between initiatives.

## Suggested domain and type

The Submit page, the Review queue and the agent suggest a domain and type from the data already stored in the Hub. The closest initiative or catalogue entry, by keyword similarity, supplies its own stored type and domain, and the suggestion says which entry it came from (for example "Taken from AI-101 ..."). If nothing stored is close enough, it says so and suggests nothing. No outside AI service is called. The match strength shown (High, Medium, Low) is a word-overlap score, not a judgement of meaning.

## Board decisions, Teams and Jira

The Review queue buttons depend on what the submitter asked for:

| Request | Buttons |
|---|---|
| New initiative | Approve to discovery, Request changes (and Merge into AI-xx when it is a real duplicate) |
| Extension | Approve extension of AI-xx, Request changes |
| Reuse | Approve reuse of AI-xx, Request changes |

- **Link to the parent:** approving a reuse or extension adds the child to the parent. The parent's detail and the Dashboard's Related column then show "Extended by" and "Reused by".
- **Merge:** the merged initiative's scope and capabilities are kept as a note on the target, and other initiatives that pointed at it are repointed.
- **Request changes:** the board writes a comment. The submitter sees it as status "Returned", edits the same record and resubmits it (it keeps its id and history). The owner of a Returned initiative may resubmit even as a Contributor.
- **Who decides:** the owner of the initiative's product track, Reviewers and Admins (see the next section). Other Okta Contributors cannot record board decisions.
- **Teams:** each decision sends a message to `WEBHOOK_URL` (format set by `WEBHOOK_FORMAT`). Until a webhook is set, the message is only recorded.
- **Jira:** approving creates a Jira issue (default type Epic) in `JIRA_PROJECT` through `JIRA_BASE_URL`, using `JIRA_EMAIL` and `JIRA_TOKEN`. Until those are set, the initiative shows "Jira ticket pending", and nothing is created. After you connect Jira, the Access page has a button that creates tickets for approved initiatives that are waiting.
- **Access page, Integrations:** shows what is connected and the last 20 messages and Jira calls with their state (Recorded only, Sent, Failed).
- **Not verified:** the Teams message and the Jira call have only been tested against local stand-in servers, not a real Teams channel or Jira site. Check the first real run in the Integrations list.

## Input checks and security notes

Every write is checked on the server: ids may contain only letters, digits, dot, dash and underscore; text may not contain `<`, `>` or control characters; state-like fields (anything not listed as free text in `apps/api/src/sanitize.ts`) may not contain quotes. Only new or changed values are checked. A Contributor's new items must start at the first stage (Intake, Awaiting review, Proposed, Open).

Also in place:
- HTML pages carry a one-time nonce and scripts without it are blocked (no `unsafe-inline` for scripts).
- Creator emails are used on the server for ownership and are not sent to browsers.
- The Access page can sign one person or everyone out, which ends Okta and admin-cookie sessions immediately.
- `SESSION_SECRET` (32+ characters, different from `API_TOKEN`) is required when Okta is on.
- Saves are limited to 120 a minute per person and searches to 30 a minute per address. Access requests are limited to 5 an hour per address, and pending requests expire after 30 days.
- If two signed-in people share a display name, a name no longer proves ownership for either; items they created still count as theirs.
- Data files are created readable by the service user only. Set `BACKUP_PASSPHRASE` in `deploy/backup-offhost.sh` to encrypt off-host backups. The live database file is not encrypted by the Hub; use disk encryption on the host.

Still open, to decide before go-live:
- Last-editor names are visible to readers in the state data.
- Style attributes may still contain inline styles (the policy allows inline styles), so the main protection against markup injection is escaping plus the write checks.
- Only some views were scanned for unescaped fields.
- Server port 8080 must accept traffic from the load balancer only, and port 80 on the load balancer should redirect to 443. These are infrastructure settings the Hub cannot enforce.
- The pending-request cap (100) can still be filled by several addresses; the admin can reject them from the Access page.
- Nothing here replaces an independent security test.

## MCP tools switch

The Tools tab of the Capability registry, the tool rows in the Catalog, the tool buttons on other pages, and tool matches in the similarity search are hidden by default. An admin turns them on with the **MCP tools** switch on the Capability registry page or in the Features block on the Access page. The setting is saved with the data, applies to everyone, is written to the activity log, and survives restarts. `SHOW_TOOLS=true` sets the starting value on a new install. The tool data itself is kept while hidden, and the agent's tool checks keep running.
