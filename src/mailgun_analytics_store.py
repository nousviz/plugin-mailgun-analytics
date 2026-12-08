"""
src/mailgun_analytics_store.py — settings, sync state and writes.

Shared by the sync, the hooks and the routes. Credentials and settings come
through the SDK only (never os.environ).
"""

from __future__ import annotations

import datetime as dt
import json
from dataclasses import dataclass
from typing import Any, Iterable

from nousviz_sdk import DictCursor, get_credential, get_pg_conn
from nousviz_sdk.settings import get_connection_field

from mailgun_analytics_client import CORE_METRICS, MailgunClient, MailgunError, parse_when

PLUGIN_SLUG = "mailgun-analytics"
DEFAULT_BACKFILL_DAYS = 90
MAX_BACKFILL_DAYS = 365          # Mailgun keeps daily figures for a year
DEFAULT_LOOKBACK_DAYS = 7
BREAKDOWNS: tuple[str, ...] = ("tag", "recipient_provider", "country")
BREAKDOWN_LABELS = {"tag": "Tag", "recipient_provider": "Recipient provider", "country": "Country"}
KINDS = {"bounces": "bounce", "complaints": "complaint", "unsubscribes": "unsubscribe"}
COLUMNS: tuple[str, ...] = tuple(CORE_METRICS.values())


@dataclass
class Config:
    api_key: str
    region: str
    backfill_days: int
    lookback_days: int
    suppressions: bool

    def client(self, **kw) -> MailgunClient:
        return MailgunClient(self.api_key, self.region, **kw)


def _int(value: Any, default: int, low: int, high: int) -> int:
    try:
        n = int(float(str(value).strip()))
    except (TypeError, ValueError):
        return default
    return max(low, min(high, n))


def load_config() -> Config:
    """Raises MailgunError when no key is saved."""
    key = (get_credential(PLUGIN_SLUG, "api_key") or "").strip()
    if not key:
        raise MailgunError("No Mailgun API key saved. Add it on the Settings tab.")
    region = str(get_connection_field(PLUGIN_SLUG, "region") or "us").strip().lower()
    return Config(
        api_key=key,
        region="eu" if region == "eu" else "us",
        backfill_days=_int(get_connection_field(PLUGIN_SLUG, "backfill_days"), DEFAULT_BACKFILL_DAYS, 1, MAX_BACKFILL_DAYS),
        lookback_days=_int(get_connection_field(PLUGIN_SLUG, "lookback_days"), DEFAULT_LOOKBACK_DAYS, 1, 60),
        suppressions=str(get_connection_field(PLUGIN_SLUG, "sync_suppressions") or "yes").strip().lower() != "no",
    )


# ── state ────────────────────────────────────────────────────────────────────

def get_state(key: str) -> dict[str, Any]:
    with get_pg_conn() as conn:
        cur = conn.cursor()
        cur.execute("SELECT value FROM mg_sync_state WHERE key = %s", (key,))
        row = cur.fetchone()
    value = row[0] if row else {}
    if isinstance(value, str):
        value = json.loads(value)
    return value if isinstance(value, dict) else {}


def set_state(key: str, value: dict[str, Any]) -> None:
    with get_pg_conn() as conn:
        conn.cursor().execute(
            """INSERT INTO mg_sync_state (key, value, updated_at) VALUES (%s, %s::jsonb, now())
               ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()""",
            (key, json.dumps(value, default=str)))
        conn.commit()


# ── domains ──────────────────────────────────────────────────────────────────

def discover_domains(client: MailgunClient) -> dict[str, int]:
    """Store the account's domains. New ones start switched on, except
    sandbox domains (Mailgun's test domains). A domain no longer in the
    account is marked gone; its history stays."""
    found = client.domains()
    new = 0
    with get_pg_conn() as conn:
        cur = conn.cursor()
        for d in found:
            sandbox = str(d.get("type") or "") == "sandbox"
            cur.execute(
                """INSERT INTO mg_domains (domain, state, domain_type, is_disabled, mailgun_created, enabled, seen_at, gone)
                   VALUES (%s, %s, %s, %s, %s, %s, now(), false)
                   ON CONFLICT (domain) DO UPDATE SET state = EXCLUDED.state, domain_type = EXCLUDED.domain_type,
                       is_disabled = EXCLUDED.is_disabled, mailgun_created = EXCLUDED.mailgun_created,
                       seen_at = now(), gone = false
                   RETURNING (xmax = 0)""",
                (str(d["name"]).lower(), d.get("state"), d.get("type"), bool(d.get("is_disabled")),
                 parse_when(d.get("created_at")), not sandbox))
            if cur.fetchone()[0]:
                new += 1
        names = [str(d["name"]).lower() for d in found]
        cur.execute("UPDATE mg_domains SET gone = true WHERE NOT (domain = ANY(%s))", (names,))
        conn.commit()
    return {"total": len(found), "new": new}


def list_domains() -> list[dict[str, Any]]:
    with get_pg_conn() as conn:
        cur = DictCursor(conn.cursor())
        cur.execute(
            """SELECT d.domain, d.state, d.domain_type, d.is_disabled, d.enabled, d.gone, d.mailgun_created,
                      s.first_date, s.last_date, COALESCE(s.days, 0) AS days, COALESCE(s.accepted, 0) AS accepted,
                      COALESCE(x.suppressed, 0) AS suppressed
               FROM mg_domains d
               LEFT JOIN (SELECT domain, min(date) AS first_date, max(date) AS last_date, count(*) AS days,
                                 sum(accepted) AS accepted FROM mg_daily GROUP BY domain) s USING (domain)
               LEFT JOIN (SELECT domain, count(*) AS suppressed FROM mg_suppressions GROUP BY domain) x USING (domain)
               ORDER BY d.gone, d.domain""")
        rows = [dict(r) for r in cur.fetchall()]
    for r in rows:
        for k in ("mailgun_created", "first_date", "last_date"):
            if r.get(k) is not None:
                r[k] = r[k].isoformat()
        r["days"], r["accepted"], r["suppressed"] = int(r["days"]), int(r["accepted"]), int(r["suppressed"])
        r["sync"] = get_state(f"domain:{r['domain']}")
    return rows


def set_domain_enabled(domain: str, enabled: bool) -> bool:
    with get_pg_conn() as conn:
        cur = conn.cursor()
        cur.execute("UPDATE mg_domains SET enabled = %s WHERE domain = %s", (enabled, domain))
        changed = cur.rowcount > 0
        conn.commit()
    return changed


def enabled_domains() -> list[str]:
    with get_pg_conn() as conn:
        cur = conn.cursor()
        cur.execute("SELECT domain FROM mg_domains WHERE enabled AND NOT gone ORDER BY domain")
        return [r[0] for r in cur.fetchall()]


def latest_day(domain: str) -> dt.date | None:
    with get_pg_conn() as conn:
        cur = conn.cursor()
        cur.execute("SELECT max(date) FROM mg_daily WHERE domain = %s", (domain,))
        return cur.fetchone()[0]


# ── writes ───────────────────────────────────────────────────────────────────

def upsert_daily(domain: str, rows: Iterable[dict[str, Any]]) -> int:
    """rows: {"date", "core": {column: n}, "extra": {name: n} | None}."""
    n = 0
    with get_pg_conn() as conn:
        cur = conn.cursor()
        for r in rows:
            core = r["core"]
            extra = r.get("extra")
            cur.execute(
                f"""INSERT INTO mg_daily (domain, date, {", ".join(COLUMNS)}, bounced, hard_bounces, soft_bounces, failed, extra, synced_at)
                    VALUES (%s, %s, {", ".join(["%s"] * len(COLUMNS))}, %s, %s, %s, %s, %s::jsonb, now())
                    ON CONFLICT (domain, date) DO UPDATE SET
                        {", ".join(f"{c} = EXCLUDED.{c}" for c in COLUMNS)},
                        bounced = COALESCE(EXCLUDED.bounced, mg_daily.bounced),
                        hard_bounces = COALESCE(EXCLUDED.hard_bounces, mg_daily.hard_bounces),
                        soft_bounces = COALESCE(EXCLUDED.soft_bounces, mg_daily.soft_bounces),
                        failed = COALESCE(EXCLUDED.failed, mg_daily.failed),
                        extra = CASE WHEN EXCLUDED.extra = '{{}}'::jsonb THEN mg_daily.extra ELSE EXCLUDED.extra END,
                        synced_at = now()""",
                (domain, r["date"], *[int(core.get(c) or 0) for c in COLUMNS],
                 *[(extra or {}).get(k) for k in ("bounced", "hard_bounces", "soft_bounces", "failed")],
                 json.dumps({k: v for k, v in (extra or {}).items()
                             if k not in ("bounced", "hard_bounces", "soft_bounces", "failed") and v is not None})))
            n += 1
        conn.commit()
    return n


def replace_breakdown(domain: str, dimension: str, start: dt.date, end: dt.date,
                      rows: Iterable[dict[str, Any]]) -> int:
    """Swap the stored rows for [start, end] with what Mailgun says now, in one
    transaction: a value Mailgun no longer reports for a day must not linger."""
    n = 0
    with get_pg_conn() as conn:
        cur = conn.cursor()
        cur.execute("DELETE FROM mg_breakdown_daily WHERE domain = %s AND dimension = %s AND date BETWEEN %s AND %s",
                    (domain, dimension, start, end))
        for r in rows:
            if not (start <= r["date"] <= end):
                continue
            cur.execute(
                f"""INSERT INTO mg_breakdown_daily (domain, date, dimension, value, {", ".join(COLUMNS)})
                    VALUES (%s, %s, %s, %s, {", ".join(["%s"] * len(COLUMNS))})
                    ON CONFLICT (domain, date, dimension, value) DO UPDATE SET
                        {", ".join(f"{c} = mg_breakdown_daily.{c} + EXCLUDED.{c}" for c in COLUMNS)}""",
                (domain, r["date"], dimension, (r["value"] or "(none)")[:300], *[int(r["core"].get(c) or 0) for c in COLUMNS]))
            n += 1
        conn.commit()
    return n


def replace_suppressions(domain: str, kind: str, items: Iterable[dict[str, Any]]) -> int:
    """Store one whole list, then drop addresses no longer on it. Called only
    with a list that was read to its end."""
    n = 0
    with get_pg_conn() as conn:
        cur = conn.cursor()
        cur.execute("SELECT now()")
        started = cur.fetchone()[0]
        for it in items:
            tags = it.get("tags")
            cur.execute(
                """INSERT INTO mg_suppressions (domain, kind, address, code, error, tags, suppressed_at, seen_at)
                   VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                   ON CONFLICT (domain, kind, address) DO UPDATE SET code = EXCLUDED.code, error = EXCLUDED.error,
                       tags = EXCLUDED.tags, suppressed_at = EXCLUDED.suppressed_at, seen_at = EXCLUDED.seen_at""",
                (domain, kind, str(it["address"]).strip().lower()[:320],
                 str(it["code"])[:20] if it.get("code") not in (None, "") else None,
                 str(it["error"])[:1000] if it.get("error") else None,
                 ", ".join(map(str, tags))[:500] if isinstance(tags, list) else (str(tags)[:500] if tags else None),
                 parse_when(it.get("created_at")), started))
            n += 1
        cur.execute("DELETE FROM mg_suppressions WHERE domain = %s AND kind = %s AND seen_at < %s", (domain, kind, started))
        conn.commit()
    return n
