# Mailgun Analytics for NousViz

Mailgun sending figures in [NousViz](https://github.com/nousviz): accepted,
delivered, opened, clicked, failed, complained and unsubscribed per day for
every sending domain, split by tag, recipient provider and country, plus the
bounce, complaint and unsubscribe lists. Read-only: it never sends mail and
never changes a list.

## Install

In NousViz: Plugins → Install from URL →
`https://github.com/nousviz/plugin-mailgun-analytics.git`, then click
**Trust this plugin** and hard-refresh once.

## Connect

1. Mailgun → Account settings → API keys: create or copy an **account API
   key** (a domain sending key cannot read figures).
2. This plugin's Settings tab: paste the key, pick the region (US or EU),
   save.
3. **Test connection**, then **Run sync**. The first sync fetches 90 days.

## Pages

- **Overview**: figures for 7, 30, 90 days or 12 months against the period
  before; a daily chart; by domain; by tag, provider and country.
- **Suppressions**: the three lists, searchable, with what was added per day
  and why addresses bounced.
- **Domains**: which sending domains sync.

## What to know

- Days are UTC. The last 7 days are fetched again on every sync.
- The suppression lists hold recipients' email addresses; switch them off in
  Settings if they should not be stored.
- Built from Mailgun's API reference. See `PLAN.md` for what the reference
  leaves open and how the sync handles it.

## Develop

```
python tests/test_sync.py                                    # pure checks
MG_TEST_DSN=postgresql://postgres@127.0.0.1:5432/mg_test python tests/test_sync.py
cd widget && npm install && npx tsc --noEmit -p . && ./build.sh
```

The database named in `MG_TEST_DSN` is wiped. Changes follow `PLAN.md`:
ticket, plan, test plan and changelog entry before code.

MIT licence.
