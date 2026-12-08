# PLAN.md

The SOP for this plugin. Every change goes through these gates **before** code is written:

1. **Ticket** — what's broken / what's missing, with specific evidence
2. **Plan** — 3-5 lines of how
3. **Test plan** — what success looks like (operator-visible checks — see `docs/11-verification-spec.md` in the parent guide for the template)
4. **CHANGELOG stub** — draft the user-facing entry

If any gate is missing, you don't have permission to write code. Same applies to Claude Code — it refuses without these gates filled in.

Reference: see `docs/08-sop-and-discipline.md` in the parent `nousviz-plugin-authoring` guide.

---

## Intake answers (the eight questions, answered 2026-12-07)

1. **Where is the data coming from?** External API: Mailgun. The Metrics API
   (`POST /v1/analytics/metrics`), the domain list (`GET /v4/domains`) and the
   suppression lists (`GET /v3/{domain}/bounces|complaints|unsubscribes`).
   The older Stats API is not used: Mailgun marks it deprecated in favour of
   Metrics.
2. **What credentials?** One Mailgun account API key (HTTP Basic, user `api`).
   A domain sending key cannot read analytics. Plus the region the sending
   domains are in (US or EU; the owner's are US).
3. **What does ONE row look like?** A day of sending for one domain: how many
   messages were accepted, delivered, opened, clicked, bounced, complained
   about, unsubscribed from and failed. The same counts again per tag, per
   recipient provider and per country. And one row per suppressed address:
   which list (bounce, complaint, unsubscribe), when, and the bounce code and
   error.
4. **What does the operator want to SEE?** An Overview: headline counts and
   rates for a date range against the period before, a daily chart, a table by
   domain, and breakdowns by tag, provider and country. A Suppressions page:
   the lists, searchable, with what was added per day. A Domains page: which
   domains sync.
5. **What does the operator want to DO?** Test the connection, run a sync on
   demand, choose which domains sync, change the date range and domain,
   search suppressions, export a table to CSV.
6. **How fresh?** Every 6 hours, plus Run sync. Each sync re-fetches the last
   7 days because opens, clicks and complaints arrive after the send.
7. **Who can see it?** Anyone logged into NousViz. Every data route requires a
   logged-in user; Settings and sync stay with admins (core's own rule).
8. **What does success look like?** The v0.1.0 test plan below.

Not in the first version (owner's choice, 2026-12-07): individual message
logs. They hold recipients' addresses and subjects, and Mailgun keeps them
only for days.

### Evidence: Mailgun's API reference, read 2026-12-07

No Mailgun key was available while building, so nothing here has been run
against the live API. What the reference states:

- Base URLs: `https://api.mailgun.net/` (US), `https://api.eu.mailgun.net/`
  (EU). Metrics, suppressions and tags are region-bound.
- `POST /v1/analytics/metrics` body: `start`, `end` (RFC 2822), `resolution`
  (`hour`, `day`, `month`), `duration`, `dimensions`, `metrics`, `filter`
  (`{"AND": [{"attribute", "comparator", "values": [{"label", "value"}]}]}`),
  `include_subaccounts`, `include_aggregates`. Response: `items[]` of
  `{dimensions: [{dimension, value, display_value}], metrics: {...}}` and
  `pagination {sort, skip, limit, total}`. At most 10 metrics and 3
  dimensions per query.
- Retention: hourly 60 days, daily 1 year, monthly kept.
- Rate limit: 500 requests per 10 seconds; a 429 carries
  `X-RateLimit-Reset`.
- `GET /v4/domains`: `limit` (max 1000), `skip`; `items[]` with `name`,
  `state`, `type`, `created_at`, `is_disabled`; `total_count`.
- `GET /v3/{domain}/bounces`: `limit` (max 1000); `items[]` of `{address,
  code, error, created_at}`; `paging.next` is the next page's address.

Not confirmed by the reference, so the code does not depend on them:

- **How Metrics pagination is sent.** The overview says `skip` and `limit`
  are request attributes; the request schema shows no such field. The client
  sends a `pagination` object and checks the reply's `total`; if the reply is
  short and a second page comes back identical, the sync stops with a message
  that says so instead of storing a partial day as complete.
- **The full list of dimensions.** `time`, `domain`, `tag`, `country` and
  `recipient_domain` appear in the reference; `recipient_provider` appears
  only as a filter attribute. A breakdown Mailgun refuses is recorded as
  "not offered by Mailgun" and the rest of the sync carries on.
- **The shape of a `time` value.** It is parsed as RFC 2822, then ISO 8601,
  then a plain date.
- **Complaints and unsubscribes paging.** Read the same way as bounces.

The first sync on a real install is therefore the first live test. Its
result is written to the sync log in enough detail to correct any of these.

---

## Implementation phases

### v0.1.0: Mailgun sending metrics and suppression lists

**Ticket.** The owner asked on 2026-12-07 for a Mailgun Analytics plugin
built with the NousViz SDK. Mailgun's own dashboard shows one domain at a
time, keeps daily figures for a year, and cannot be read by agents or set
beside other NousViz data.

**Plan.**
1. Tables (`mg_` prefix): `mg_domains`, `mg_daily` (domain × day),
   `mg_breakdown_daily` (domain × day × dimension × value),
   `mg_suppressions` (domain × list × address), `mg_sync_state`.
2. A small Mailgun client (`httpx`, Basic auth, region base URL, 429 and 5xx
   back-off) and a sync that: lists domains; for each enabled domain fetches
   daily metrics from the newest stored day less 7 (first run: `Backfill
   days`, default 90, up to 365); the same for each breakdown; then the three
   suppression lists in full.
3. Routes: health check, test connection (lists domains), run sync, sync
   status, overview, breakdown, domains (list, switch on or off),
   suppressions (list, per day).
4. Three pages with their own widgets: Overview, Suppressions, Domains.
   Rates are always sums divided by sums, never averaged.
5. `datasets:` and `semantics.yaml` say what each table and column means.

**Test plan.**

Without an install (run while building):
- [ ] `python tests/test_sync.py`: pure checks (dates, parsing, rates) and,
      against a throwaway Postgres, a full sync from a made-up Mailgun
      (two domains, 30 days, paging, a refused dimension, a 429) run twice
      with identical row counts; every route's SQL; suppressions removed at
      Mailgun disappear.
- [ ] Headless browser: each widget renders from the routes above in light
      and dark, with no console errors; range and domain switches change the
      numbers; an empty install shows what to do next.
- [ ] Kit checks: `validate-manifest.py`, `smoke-test.sh`, `preflight.sh`;
      widget typecheck, build and bundle hygiene.

On an install (the owner, after installing v0.1.0):
- [ ] Install, click **Trust this plugin**, hard-refresh. The sidebar shows
      Mailgun Analytics; no "failed to load" banner.
- [ ] Settings: the API key field is masked; Region offers US and EU.
- [ ] Save the key → **Test connection** says how many domains it found.
- [ ] **Run sync** → the Overview shows progress, then figures. The setup
      checklist's four items tick.
- [ ] Overview: delivered, opened and bounced for the last 7 days match
      Mailgun's own dashboard for the same days and domain.
- [ ] Switch the range to 30 days and pick one domain: figures and chart
      change; the comparison says which days it compares with.
- [ ] Breakdowns: By tag lists your tags; a breakdown Mailgun does not offer
      says so instead of showing an empty table.
- [ ] Suppressions: counts per list match Mailgun; search finds an address;
      Export CSV downloads what is shown.
- [ ] Domains: switch a domain off, run a sync: it is no longer fetched and
      drops out of the Overview; its history stays.
- [ ] `GET /api/plugins/mailgun-analytics/health-check` reports 0.1.0.

**CHANGELOG stub.** See `CHANGELOG.md` "[0.1.0]".

### v0.1.1: the Overview, Suppressions and Domains tabs show

**Ticket.** The owner asked on 2026-12-08 for this fix before the plugin's
nousviz.com page goes up. v0.1.0 declares one navigation entry,
`/plugin/mailgun-analytics`.
- **Why it hides the pages.** NousViz (core v1.2.0) builds a plugin's tab
  bar only from navigation entries with a segment after the slug
  (`apps/web/src/pages/PluginPage.tsx:724-730`). So the plugin shows only the
  Data guide and Settings tabs, which core adds itself (`:745-749`,
  `:764-771`). After setup it lands on Data guide, and Overview, Suppressions
  and Domains open only by typing their address.
- **The icon.** `icon: Mail` is not in the sidebar's icon list
  (`apps/web/src/components/layout/Sidebar.tsx:48-62`), so v0.1.0's single
  sidebar link shows a puzzle piece (`:280`). The new entries use names from
  that list; only the minimised sidebar shows them. The expanded group's
  header uses the top-level `icon: mail` (`:263`), also not in the list.
  That is left as it is, as in the other plugins (`wallet`, `calendar`).

**Plan.**
1. `navigation:` gets one entry per dashboard: Overview
   (`/plugin/mailgun-analytics/overview`, LayoutDashboard), Suppressions
   (`/suppressions`, ShieldAlert), Domains (`/domains`, Globe). The icons
   come from the sidebar's list.
2. `version: 0.1.1`, with a CHANGELOG entry. No change to code, dashboards,
   widgets or migrations.

**Test plan.**

Before tagging:
- [x] Rendered headless with core v1.2.0's web app and this manifest: the
      plugin lands on Overview and the tab bar reads Overview, Suppressions,
      Domains, Data guide, Settings. Each of the three tabs opens its page.
      The sidebar group lists Overview, then Suppressions and Domains under
      Dashboards. With v0.1.0's manifest the same check landed on Data guide.
- [x] `validate-manifest.py`, `smoke-test.sh` and `preflight.sh` pass, and
      so do `tests/test_sync.py`'s checks that need no database.
- [ ] `git ls-remote --tags origin` shows v0.1.1.

On an install (the owner, after clicking Update):
- [ ] The plugin shows v0.1.1, and the health check reports 0.1.1.
- [ ] Once setup is done the plugin opens on Overview. The Suppressions and
      Domains tabs open their pages.
- [ ] No "failed to load" banner and no browser console errors.

**CHANGELOG stub.** See `CHANGELOG.md` "[0.1.1]".

---

<!--
Template for subsequent versions — copy-paste and fill in:

### vX.Y.Z — <one-line summary>

**Ticket.** What's broken / what's missing. Cite specific evidence (error
message, log entry, file:line). Why this needs fixing now vs later.

**Plan.**
1. First step.
2. Second step.

**Test plan.** Use the template from `docs/11-verification-spec.md`. The
full template covers install, settings, configure/test/sync, dashboards,
custom-widget interactions, update flow, and "what the operator should
NOT see." For a small change, include just the sections affected.

- [ ] `git ls-remote --tags origin` shows the new tag (not just local)
- [ ] `plugin.yaml` `version:` matches the tag
- [ ] `scripts/smoke-test.sh` passes
- [ ] `scripts/preflight.sh` passes
- [ ] Operator-visible check 1 (specific to this version's change)
- [ ] Operator-visible check 2
- [ ] No regression on X
- [ ] No browser console errors

**CHANGELOG stub.**
\```
### Fixed/Added/Changed — vX.Y.Z: <summary>
- Bullet 1
\```
-->