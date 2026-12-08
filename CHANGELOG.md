# Changelog

All notable changes to this plugin are documented here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.1] — The Overview, Suppressions and Domains tabs show

### Fixed

- The plugin now shows its **Overview**, **Suppressions** and **Domains**
  tabs. Version 0.1.0 declared one navigation entry, so NousViz showed only
  the Data guide and Settings tabs, and the three pages opened only by
  typing their address. In the sidebar, Suppressions and Domains are under
  Mailgun Analytics → Dashboards.

## [0.1.0] — Mailgun sending metrics and suppression lists

### Added

- **Connect a Mailgun account** with one API key and a region (US or EU).
  **Test connection** says how many sending domains the key can read.
- **Overview**: accepted, delivered, opened, clicked, bounced, complained,
  unsubscribed and failed for a date range, each against the period before,
  with a daily chart, a table by domain, and breakdowns by tag, recipient
  provider and country. Rates are worked out from the totals shown.
- **Suppressions**: the bounce, complaint and unsubscribe lists for every
  domain, searchable, with what was added per day and CSV export.
- **Domains**: choose which sending domains sync.
- A sync every 6 hours (and **Run sync**): the first one fetches 90 days of
  daily figures (up to a year, in Settings); each later one re-fetches the
  last 7 days, because opens, clicks and complaints arrive after the send.
- What each table and column means, for agents and the data catalog.

### Not included

- Individual message logs (who was sent what). They hold recipients'
  addresses and subjects and Mailgun keeps them only for days.

### Known limits

- Built from Mailgun's API reference without a live key. Four details the
  reference leaves open are handled defensively and listed in `PLAN.md`; the
  first sync on a real account is the first live test.

### Plugin author release checklist (every release)

1. Bump `version:` in `plugin.yaml` to match this CHANGELOG entry's heading.
2. Commit code: `git commit -m "feat/fix: ..."`.
3. Push code: `git push origin main`.
4. **Tag the release**: `git tag -a v0.1.0 -m "v0.1.0 — ..."`.
5. **Push the tag**: `git push origin v0.1.0`. (`git push` alone doesn't push tags.)
6. Only then tell operators to install / Update.

NousViz pulls the latest semver tag — without step 4+5, install fails with `Plugin not found at tag vX.Y.Z`.

### Operator workflow on first install

- Install plugin → click **Trust this plugin** when the consent banner appears → hard-refresh the page once.
- Configure credentials on the Settings tab → click **Test connection** → click **Run sync**.
- Setup checklist guides you through the four steps; once all four are checked, the plugin is fully operational.
