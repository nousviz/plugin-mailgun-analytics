#!/usr/bin/env python3
"""The sync and the report queries, without NousViz and without Mailgun.

The SDK is replaced by small stand-ins and Mailgun by an in-memory server
(httpx.MockTransport) that pages, refuses one dimension and rate-limits once.

    python tests/test_sync.py                       # pure checks only
    MG_TEST_DSN=postgresql://postgres@127.0.0.1:5432/mg_test python tests/test_sync.py

The database named in MG_TEST_DSN is wiped: every mg_ table is dropped and
recreated from storage/migrations. Never point it at a real install.
Needs httpx and psycopg2. Every domain and address here is made up.
"""
from __future__ import annotations

import contextlib
import datetime as dt
import json
import os
import sys
import types
from email.utils import format_datetime
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parent.parent
DSN = os.environ.get("MG_TEST_DSN", "")
SETTINGS: dict[str, object] = {}
CREDS: dict[str, str] = {"api_key": "key-test"}
EVENTS: list[tuple[str, str]] = []
failures = 0


def check(name: str, ok: bool, detail: str = "") -> None:
    global failures
    print(f"  {'ok  ' if ok else 'FAIL'}  {name}{('  ' + detail) if detail else ''}")
    if not ok:
        failures += 1


class DictCursor:
    def __init__(self, cursor) -> None:
        self._c = cursor

    def execute(self, *a, **kw):
        return self._c.execute(*a, **kw)

    def _names(self):
        return [d[0] for d in self._c.description]

    def fetchall(self):
        names = self._names()
        return [dict(zip(names, r)) for r in self._c.fetchall()]

    def fetchone(self):
        row = self._c.fetchone()
        return dict(zip(self._names(), row)) if row is not None else None


@contextlib.contextmanager
def get_pg_conn():
    import psycopg2
    conn = psycopg2.connect(DSN)
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


class BaseSyncScript:
    def log_sync_result(self, **kw) -> None:
        self.logged = kw


sdk = types.ModuleType("nousviz_sdk")
sdk.get_pg_conn = get_pg_conn
sdk.DictCursor = DictCursor
sdk.log_event = lambda level, message, detail=None, **_: EVENTS.append((level, message))
sdk.get_credential = lambda _slug, key, **_k: CREDS.get(key)
sdk_settings = types.ModuleType("nousviz_sdk.settings")
sdk_settings.get_connection_field = lambda _slug, name, default=None: SETTINGS.get(name, default)
sdk_jobs = types.ModuleType("nousviz_sdk.jobs")
sdk_jobs.check_cancelled = lambda: False
sdk_jobs.heartbeat = lambda progress=None, **_: None
sdk_sync = types.ModuleType("nousviz_sdk.sync")
sdk_sync.BaseSyncScript = BaseSyncScript
sys.modules.update({"nousviz_sdk": sdk, "nousviz_sdk.settings": sdk_settings,
                    "nousviz_sdk.jobs": sdk_jobs, "nousviz_sdk.sync": sdk_sync})
sys.path.insert(0, str(ROOT / "src"))

import mailgun_analytics_client as client_mod  # noqa: E402
import mailgun_analytics_reports as reports  # noqa: E402
import mailgun_analytics_store as store  # noqa: E402
import mailgun_analytics_sync as sync  # noqa: E402

TODAY = dt.datetime.now(dt.timezone.utc).date()


# ── a made-up Mailgun ────────────────────────────────────────────────────────

class FakeMailgun:
    """Two domains and a sandbox. alpha sends 1000 a day, beta 200."""

    def __init__(self) -> None:
        self.page = 1000            # rows per metrics page the server returns
        self.paging_works = True
        self.rate_limit_once = True
        self.calls: list[tuple[str, str]] = []
        self.bounces = {"alpha.example": [f"user{i}@inbox.example" for i in range(2300)], "beta.example": []}
        self.auth_ok = True
        self.time_format = "rfc2822"

    def handler(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path
        self.calls.append((request.method, path))
        if not self.auth_ok:
            return httpx.Response(401, json={"message": "Invalid private key"})
        if path == "/v4/domains":
            items = [{"name": "alpha.example", "state": "active", "type": "custom", "created_at": "Mon, 01 Jan 2024 00:00:00 GMT"},
                     {"name": "beta.example", "state": "active", "type": "custom", "created_at": "Tue, 02 Jan 2024 00:00:00 GMT"},
                     {"name": "sandbox123.mailgun.example", "state": "active", "type": "sandbox"}]
            return httpx.Response(200, json={"total_count": len(items), "items": items})
        if path == "/v1/analytics/metrics":
            if self.rate_limit_once:
                self.rate_limit_once = False
                return httpx.Response(429, headers={"X-RateLimit-Reset": "50"}, json={"message": "slow down"})
            return self.metrics(json.loads(request.content))
        for kind in ("bounces", "complaints", "unsubscribes"):
            if path.endswith("/" + kind):
                return self.suppressions(request, path.split("/")[2], kind)
        return httpx.Response(404, json={"message": "not found"})

    def metrics(self, body: dict) -> httpx.Response:
        dims = body["dimensions"]
        domain = body["filter"]["AND"][0]["values"][0]["value"]
        if "recipient_provider" in dims:
            return httpx.Response(400, json={"message": "invalid dimension: recipient_provider"})
        if "bounced_count" in body["metrics"] and domain == "beta.example":
            return httpx.Response(400, json={"message": "unknown metric"})
        start = client_mod.parse_day(body["start"])
        end = client_mod.parse_day(body["end"]) - dt.timedelta(days=1)
        base = 1000 if domain == "alpha.example" else 200
        items = []
        day = start
        while day <= end:
            if day <= TODAY:
                when = dt.datetime(day.year, day.month, day.day, tzinfo=dt.timezone.utc)
                t = format_datetime(when) if self.time_format == "rfc2822" else when.isoformat()
                full = {"accepted_outgoing_count": base, "delivered_count": base - 20, "opened_count": base // 2,
                        "unique_opened_count": base // 4, "clicked_count": base // 10, "unique_clicked_count": base // 20,
                        "unsubscribed_count": 2, "complained_count": 1, "permanent_failed_count": 15,
                        "temporary_failed_count": 5, "bounced_count": 15, "hard_bounces_count": 10,
                        "soft_bounces_count": 5, "failed_count": 20, "sent_count": base, "processed_count": base}
                values = [None]
                if "tag" in dims:
                    values = ["welcome", "newsletter", "receipt"]
                elif "country" in dims:
                    values = ["us", "ca"]
                for v in values:
                    share = len(values)
                    d = [{"dimension": "time", "value": t, "display_value": t}]
                    if v is not None:
                        d.append({"dimension": dims[1], "value": v, "display_value": v})
                    items.append({"dimensions": d, "metrics": {k: (full[k] // share if v is not None else full[k])
                                                                 for k in body["metrics"] if k in full}})
            day += dt.timedelta(days=1)
        pg = body.get("pagination") or {}
        skip = int(pg.get("skip") or 0) if self.paging_works else 0
        return httpx.Response(200, json={"items": items[skip:skip + self.page],
                                         "pagination": {"skip": skip, "limit": self.page, "total": len(items)}})

    def suppressions(self, request: httpx.Request, domain: str, kind: str) -> httpx.Response:
        if kind != "bounces":
            items = [{"address": f"{kind}-{i}@inbox.example", "created_at": format_datetime(
                dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=i)), "tags": ["*"]} for i in range(3)] if domain == "alpha.example" else []
            return httpx.Response(200, json={"items": items, "paging": {"next": f"https://api.mailgun.net/v3/{domain}/{kind}?page=next&address=zzz"}}
                                  if "page" not in str(request.url) else {"items": []})
        addresses = self.bounces.get(domain, [])
        offset = int(request.url.params.get("offset") or 0)
        chunk = addresses[offset:offset + 1000]
        items = [{"address": a, "code": "550", "error": "5.1.1 mailbox does not exist",
                  "created_at": format_datetime(dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=2))} for a in chunk]
        return httpx.Response(200, json={"items": items, "paging": {
            "next": f"https://api.mailgun.net/v3/{domain}/bounces?page=next&offset={offset + 1000}"}})


FAKE = FakeMailgun()
_real_client = store.Config.client
store.Config.client = lambda self, **kw: client_mod.MailgunClient(
    self.api_key, self.region, transport=httpx.MockTransport(FAKE.handler), sleep=lambda _s: None)


# ── 1. pure checks ───────────────────────────────────────────────────────────

print("Pure checks")
d = dt.date(2026, 3, 9)
check("start of a day is midnight UTC in RFC 2822", client_mod.rfc2822(d) == "Mon, 09 Mar 2026 00:00:00 +0000", client_mod.rfc2822(d))
check("end is midnight after the last day", client_mod.rfc2822(d, end=True).startswith("Tue, 10 Mar 2026 00:00:00"))
check("a time value in RFC 2822 is read", client_mod.parse_day("Mon, 09 Mar 2026 00:00:00 +0000") == d)
check("a time value in ISO 8601 is read", client_mod.parse_day("2026-03-09T00:00:00Z") == d)
check("a plain date is read", client_mod.parse_day("2026-03-09") == d)
check("a time in another zone lands on its UTC day", client_mod.parse_day("Sun, 08 Mar 2026 20:00:00 -0600") == d)
check("nonsense is not a day", client_mod.parse_day("soon") is None)
w = sync.window(d, None, 90, 7)
check("first run fetches the backfill, today included", w == (d - dt.timedelta(days=89), d), str(w))
w = sync.window(d, d - dt.timedelta(days=1), 90, 7)
check("later runs go back 7 days from the newest stored day", w[0] == d - dt.timedelta(days=8), str(w))
w = sync.window(d, d - dt.timedelta(days=900), 90, 7)
check("never further back than Mailgun keeps", w[0] == d - dt.timedelta(days=365), str(w))
cs = list(sync.chunks(dt.date(2026, 1, 1), dt.date(2026, 3, 10)))
check("chunks cover the range with no gap or overlap",
      cs[0][0] == dt.date(2026, 1, 1) and cs[-1][1] == dt.date(2026, 3, 10)
      and all(cs[i][1] + dt.timedelta(days=1) == cs[i + 1][0] for i in range(len(cs) - 1)), str(len(cs)))
r = reports.with_rates({"accepted": 1000, "delivered": 900, "unique_opened": 300, "unique_clicked": 30,
                        "permanent_failed": 50, "complained": 9, "unsubscribed": 18})
check("rates are sums over sums", r["delivered_rate"] == 0.9 and r["open_rate"] == round(300 / 900, 6)
      and r["click_to_open_rate"] == 0.1 and r["permanent_fail_rate"] == 0.05)
check("no rate without a denominator", reports.with_rates({"accepted": 0, "delivered": 0})["delivered_rate"] is None)
p = reports.period("7d", d)
check("a range ends yesterday and the comparison is the 7 days before",
      p["end"] == d - dt.timedelta(days=1) and p["start"] == d - dt.timedelta(days=7)
      and p["previous_end"] == d - dt.timedelta(days=8) and p["previous_start"] == d - dt.timedelta(days=14), str(p))
check("wait time reads a duration in ms", client_mod._wait_seconds("2000", 1) == 2.0)
check("wait time is capped", client_mod._wait_seconds("999999", 1) == 60.0)
try:
    client_mod.MailgunClient("")
    check("no key is refused before any request", False)
except client_mod.MailgunError:
    check("no key is refused before any request", True)
c = client_mod.MailgunClient("k", "EU", transport=httpx.MockTransport(FAKE.handler))
check("EU goes to the EU address", c.base == "https://api.eu.mailgun.net")
try:
    c._send("GET", "https://elsewhere.example/v3/x/bounces")
    check("a next-page address on another host is not followed", False)
except client_mod.MailgunError:
    check("a next-page address on another host is not followed", True)

if not DSN:
    print("\nMG_TEST_DSN not set: database checks skipped.")
    sys.exit(1 if failures else 0)

# ── 2. against a throwaway Postgres ──────────────────────────────────────────

import psycopg2  # noqa: E402

print("\nDatabase checks")
with psycopg2.connect(DSN) as conn:
    cur = conn.cursor()
    cur.execute((ROOT / "storage/migrations/001_mg_tables_down.sql").read_text())
    cur.execute((ROOT / "storage/migrations/001_mg_tables.sql").read_text())
    conn.commit()


def count(sql: str, *args) -> int:
    with psycopg2.connect(DSN) as c2:
        k = c2.cursor()
        k.execute(sql, args)
        return int(k.fetchone()[0] or 0)


SETTINGS.update({"backfill_days": 30, "region": "us"})
FAKE.page = 25                       # force paging: 30 days x 3 tags = 90 rows
job = sync.MailgunAnalyticsSync()
result = job.run()
check("the run finishes", result["rows_synced"] > 0, str(result["rows"]))
check("the rate limit was waited out, not fatal", not FAKE.rate_limit_once)
check("three domains stored, the sandbox switched off",
      count("SELECT count(*) FROM mg_domains") == 3 and count("SELECT count(*) FROM mg_domains WHERE enabled") == 2)
check("30 days per domain", count("SELECT count(*) FROM mg_daily WHERE domain = 'alpha.example'") == 30
      and count("SELECT count(*) FROM mg_daily WHERE domain = 'beta.example'") == 30)
check("counts are Mailgun's", count("SELECT sum(accepted) FROM mg_daily WHERE domain = 'alpha.example'") == 30000
      and count("SELECT sum(delivered) FROM mg_daily WHERE domain = 'beta.example'") == 180 * 30)
check("the bounce split is stored where Mailgun gave it",
      count("SELECT sum(hard_bounces) FROM mg_daily WHERE domain = 'alpha.example'") == 300)
check("and left empty, not zero, where Mailgun refused it",
      count("SELECT count(*) FROM mg_daily WHERE domain = 'beta.example' AND bounced IS NOT NULL") == 0)
check("every tag row arrived across pages (30 days x 3 tags)",
      count("SELECT count(*) FROM mg_breakdown_daily WHERE domain = 'alpha.example' AND dimension = 'tag'") == 90)
check("country rows arrived", count("SELECT count(*) FROM mg_breakdown_daily WHERE dimension = 'country'") == 120)
state = store.get_state("breakdowns")
check("the refused dimension is recorded, with Mailgun's words",
      state.get("recipient_provider", {}).get("offered") is False and "recipient_provider" in state["recipient_provider"]["message"])
check("the offered ones are recorded too", state.get("tag", {}).get("offered") is True)
check("all 2,300 bounces arrived across pages", count("SELECT count(*) FROM mg_suppressions WHERE kind = 'bounce'") == 2300)
check("complaints and unsubscribes arrived", count("SELECT count(*) FROM mg_suppressions WHERE kind <> 'bounce'") == 6)
check("both domains are marked synced", store.get_state("domain:alpha.example").get("status") == "success")

before = [count(f"SELECT count(*) FROM {t}") for t in ("mg_daily", "mg_breakdown_daily", "mg_suppressions")]
sums = count("SELECT sum(accepted) FROM mg_daily")
calls_before = len(FAKE.calls)
job.run()
after = [count(f"SELECT count(*) FROM {t}") for t in ("mg_daily", "mg_breakdown_daily", "mg_suppressions")]
check("a second run changes no row count and no total", before == after and sums == count("SELECT sum(accepted) FROM mg_daily"), f"{before} {after}")
check("the second run asked for fewer days", len(FAKE.calls) - calls_before < calls_before)

FAKE.bounces["alpha.example"] = FAKE.bounces["alpha.example"][:100]
job.run()
check("addresses removed at Mailgun disappear", count("SELECT count(*) FROM mg_suppressions WHERE kind = 'bounce'") == 100)

FAKE.time_format = "iso"
job.run()
check("ISO time values store the same days", count("SELECT count(*) FROM mg_daily WHERE domain = 'alpha.example'") == 30)

# paging that does not work must fail loudly, not store part of a range
FAKE.paging_works = False
with psycopg2.connect(DSN) as conn:
    conn.cursor().execute("DELETE FROM mg_breakdown_daily; DELETE FROM mg_daily WHERE domain = 'alpha.example'")
    conn.commit()
res = job.run()
err = store.get_state("domain:alpha.example").get("error", "")
check("broken paging fails that domain with a message that says why", "same page twice" in err, err[:80])
check("the other domain (one page) still syncs", "alpha.example" in res["failed"] and "beta.example" not in res["failed"])
check("and nothing partial was stored for the failed domain",
      count("SELECT count(*) FROM mg_daily WHERE domain = 'alpha.example'") == 0
      and count("SELECT count(*) FROM mg_breakdown_daily WHERE domain = 'alpha.example'") == 0)
check("the domain shows the error", store.get_state("domain:alpha.example").get("status") == "error")
FAKE.paging_works = True
FAKE.page = 1000
job.run()

FAKE.auth_ok = False
try:
    job.run()
    check("a rejected key stops the run", False)
except client_mod.MailgunError as exc:
    check("a rejected key stops the run and names the region", "HTTP 401" in str(exc) and "US region" in str(exc))
FAKE.auth_ok = True

print("\nReports")
o = reports.build_overview("7d")
check("7 days, two domains: 7 x 1200 accepted", o["totals"]["accepted"] == 8400, str(o["totals"]["accepted"]))
check("the comparison period has the same total", o["previous"]["accepted"] == 8400)
check("delivered rate is 1160/1200", o["totals"]["delivered_rate"] == round(8120 / 8400, 6))
check("the series has one point per day, all stored", len(o["series"]) == 7 and all(s["stored"] for s in o["series"]))
check("by domain, biggest first", [r["domain"] for r in o["by_domain"]] == ["alpha.example", "beta.example"])
check("bounces add up only where known", o["by_domain"][1]["bounced"] is None and o["by_domain"][0]["bounced"] == 105)
one = reports.build_overview("7d", "beta.example")
check("one domain only", one["totals"]["accepted"] == 1400 and len(one["by_domain"]) == 1)
store.set_domain_enabled("beta.example", False)
check("a switched-off domain leaves every figure", reports.build_overview("7d")["totals"]["accepted"] == 7000)
check("its history stays", count("SELECT count(*) FROM mg_daily WHERE domain = 'beta.example'") == 30)
store.set_domain_enabled("beta.example", True)
b = reports.build_breakdown("tag", "7d")
check("tags: three values", b["total"] == 3 and len(b["rows"]) == 3 and b["offered"] is True)
b = reports.build_breakdown("recipient_provider", "7d")
check("a refused breakdown says so", b["offered"] is False and b["rows"] == [] and b["message"])
s = reports.build_suppressions()
check("suppressions: counts per list", s["counts"]["bounce"]["total"] == 100 and s["counts"]["complaint"]["total"] == 3)
check("30 days of additions", len(s["added"]) == 30 and sum(x["bounce"] for x in s["added"]) == 100)
check("bounce codes are grouped", s["bounce_codes"][0]["code"] == "550" and s["bounce_codes"][0]["count"] == 100)
s = reports.build_suppressions(search="user42@")
check("search finds an address", s["total"] == 1 and s["rows"][0]["address"] == "user42@inbox.example")
s = reports.build_suppressions(search="100%_")
check("search treats % and _ as text", s["total"] == 0)
s = reports.build_suppressions(kind="unsubscribe")
check("one list only", s["total"] == 3 and all(r["kind"] == "unsubscribe" for r in s["rows"]))
dl = store.list_domains()
check("domains list carries days and the sync result", dl[0]["days"] == 30 and dl[0]["sync"].get("status") == "success")

# the declarative panel's SQL runs
import re  # noqa: E402
text = (ROOT / "dashboards/overview.yaml").read_text()
q = re.search(r"query: >\n(.*?)\n    columns:", text, re.S).group(1)
check("the Overview's table query runs", count(f"SELECT count(*) FROM ({q}) x") == 2)

print(f"\n{'ALL PASS' if not failures else str(failures) + ' FAILED'}")
sys.exit(1 if failures else 0)
