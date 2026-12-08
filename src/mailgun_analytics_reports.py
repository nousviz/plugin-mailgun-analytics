"""
src/mailgun_analytics_reports.py — what the pages show, as plain queries.

Every rate is a sum divided by a sum over the rows in view. Only switched-on
domains count, so switching a domain off removes it from every figure
without deleting its history.
"""

from __future__ import annotations

import datetime as dt
from typing import Any

from nousviz_sdk import DictCursor, get_pg_conn

from mailgun_analytics_store import BREAKDOWN_LABELS, BREAKDOWNS, COLUMNS, get_state

RANGES: dict[str, int] = {"7d": 7, "30d": 30, "90d": 90, "365d": 365}
SUMS = ", ".join(f"COALESCE(sum(f.{c}), 0)::bigint AS {c}" for c in COLUMNS)
EXTRA_SUMS = ("sum(f.bounced)::bigint AS bounced, sum(f.hard_bounces)::bigint AS hard_bounces, "
              "sum(f.soft_bounces)::bigint AS soft_bounces, sum(f.failed)::bigint AS failed")
# name: (numerator, denominator). The denominators follow what each event can
# happen to: a message is delivered out of those accepted, opened out of
# those delivered.
RATES: dict[str, tuple[str, str]] = {
    "delivered_rate": ("delivered", "accepted"),
    "open_rate": ("unique_opened", "delivered"),
    "click_rate": ("unique_clicked", "delivered"),
    "click_to_open_rate": ("unique_clicked", "unique_opened"),
    "permanent_fail_rate": ("permanent_failed", "accepted"),
    "complaint_rate": ("complained", "delivered"),
    "unsubscribe_rate": ("unsubscribed", "delivered"),
}


def with_rates(row: dict[str, Any]) -> dict[str, Any]:
    out = {k: (int(v) if v is not None and k not in ("domain", "value", "date") else v) for k, v in row.items()}
    for name, (num, den) in RATES.items():
        d = out.get(den) or 0
        out[name] = round((out.get(num) or 0) / d, 6) if d else None
    return out


def period(range_code: str, today: dt.date | None = None) -> dict[str, dt.date]:
    """The days shown and the equally long period before. Ends yesterday (UTC):
    today is still filling up."""
    days = RANGES.get(range_code, 30)
    today = today or dt.datetime.now(dt.timezone.utc).date()
    end = today - dt.timedelta(days=1)
    start = end - dt.timedelta(days=days - 1)
    prev_end = start - dt.timedelta(days=1)
    return {"start": start, "end": end, "previous_start": prev_end - dt.timedelta(days=days - 1), "previous_end": prev_end}


def _scope(domain: str | None) -> tuple[str, list[Any]]:
    sql = "JOIN mg_domains d ON d.domain = f.domain AND d.enabled"
    return (sql + " AND d.domain = %s", [domain]) if domain else (sql, [])


def build_overview(range_code: str = "30d", domain: str | None = None, today: dt.date | None = None) -> dict[str, Any]:
    p = period(range_code, today)
    join, args = _scope(domain)
    with get_pg_conn() as conn:
        cur = DictCursor(conn.cursor())

        def totals(a: dt.date, b: dt.date) -> dict[str, Any]:
            cur.execute(f"SELECT {SUMS}, {EXTRA_SUMS}, count(DISTINCT f.date) AS days FROM mg_daily f {join} "
                        "WHERE f.date BETWEEN %s AND %s", (*args, a, b))
            return with_rates(dict(cur.fetchone() or {}))

        now, before = totals(p["start"], p["end"]), totals(p["previous_start"], p["previous_end"])
        cur.execute(f"SELECT f.date, {SUMS} FROM mg_daily f {join} WHERE f.date BETWEEN %s AND %s "
                    "GROUP BY f.date ORDER BY f.date", (*args, p["start"], p["end"]))
        by_day = {r["date"]: dict(r) for r in cur.fetchall()}
        cur.execute(f"SELECT f.domain, {SUMS}, {EXTRA_SUMS} FROM mg_daily f {join} WHERE f.date BETWEEN %s AND %s "
                    "GROUP BY f.domain ORDER BY sum(f.accepted) DESC, f.domain", (*args, p["start"], p["end"]))
        by_domain = [with_rates(dict(r)) for r in cur.fetchall()]
        cur.execute("SELECT count(*) FILTER (WHERE enabled AND NOT gone) AS enabled, count(*) AS total FROM mg_domains")
        counts = dict(cur.fetchone() or {})
        cur.execute("SELECT min(f.date) AS first, max(f.date) AS last FROM mg_daily f "
                    "JOIN mg_domains d ON d.domain = f.domain AND d.enabled")
        held = dict(cur.fetchone() or {})
        cur.execute("SELECT domain FROM mg_domains WHERE enabled AND NOT gone ORDER BY domain")
        domains = [r["domain"] for r in cur.fetchall()]

    series = []
    day = p["start"]
    while day <= p["end"]:
        row = by_day.get(day)
        series.append({"date": day.isoformat(), **({c: int(row[c]) for c in COLUMNS} if row else {c: 0 for c in COLUMNS}),
                       "stored": row is not None})
        day += dt.timedelta(days=1)
    return {
        "range": range_code if range_code in RANGES else "30d", "ranges": list(RANGES), "domain": domain,
        "period": {k: v.isoformat() for k, v in p.items()},
        "totals": now, "previous": before, "series": series, "by_domain": by_domain,
        "domains": domains, "domains_enabled": int(counts.get("enabled") or 0), "domains_total": int(counts.get("total") or 0),
        "held": {k: (v.isoformat() if v else None) for k, v in held.items()},
        "last_run": get_state("last_run"),
        "breakdowns": [{"code": b, "label": BREAKDOWN_LABELS[b]} for b in BREAKDOWNS],
    }


def build_breakdown(dimension: str, range_code: str = "30d", domain: str | None = None, limit: int = 50,
                    today: dt.date | None = None) -> dict[str, Any]:
    if dimension not in BREAKDOWNS:
        raise ValueError("Unknown breakdown")
    p = period(range_code, today)
    join, args = _scope(domain)
    with get_pg_conn() as conn:
        cur = DictCursor(conn.cursor())
        cur.execute(f"SELECT f.value, {SUMS} FROM mg_breakdown_daily f {join} "
                    "WHERE f.dimension = %s AND f.date BETWEEN %s AND %s "
                    "GROUP BY f.value ORDER BY sum(f.accepted) DESC, sum(f.delivered) DESC, sum(f.opened) DESC, f.value LIMIT %s",
                    (*args, dimension, p["start"], p["end"], max(1, min(int(limit), 500))))
        rows = [with_rates(dict(r)) for r in cur.fetchall()]
        cur.execute(f"SELECT count(DISTINCT f.value) AS n FROM mg_breakdown_daily f {join} "
                    "WHERE f.dimension = %s AND f.date BETWEEN %s AND %s", (*args, dimension, p["start"], p["end"]))
        total = int((cur.fetchone() or {}).get("n") or 0)
    state = get_state("breakdowns").get(dimension) or {}
    return {"dimension": dimension, "label": BREAKDOWN_LABELS[dimension], "rows": rows, "total": total,
            "offered": state.get("offered", None), "message": state.get("message"),
            "period": {k: v.isoformat() for k, v in p.items()}}


def build_suppressions(kind: str | None = None, domain: str | None = None, search: str = "", limit: int = 100,
                       offset: int = 0, today: dt.date | None = None) -> dict[str, Any]:
    where = ["d.enabled"]
    args: list[Any] = []
    if domain:
        where.append("s.domain = %s"); args.append(domain)
    scope_sql, scope_args = " AND ".join(where), list(args)
    if kind in ("bounce", "complaint", "unsubscribe"):
        where.append("s.kind = %s"); args.append(kind)
    q = search.strip().lower()
    if q:
        where.append("(s.address LIKE %s OR lower(COALESCE(s.error, '')) LIKE %s)")
        like = "%" + q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
        args += [like, like]
    base = "FROM mg_suppressions s JOIN mg_domains d ON d.domain = s.domain WHERE "
    today = today or dt.datetime.now(dt.timezone.utc).date()
    since = today - dt.timedelta(days=29)
    with get_pg_conn() as conn:
        cur = DictCursor(conn.cursor())
        cur.execute(f"SELECT s.domain, s.kind, s.address, s.code, s.error, s.tags, s.suppressed_at {base}{' AND '.join(where)} "
                    "ORDER BY s.suppressed_at DESC NULLS LAST, s.address LIMIT %s OFFSET %s",
                    (*args, max(1, min(int(limit), 1000)), max(0, int(offset))))
        rows = [dict(r) for r in cur.fetchall()]
        cur.execute(f"SELECT count(*) AS n {base}{' AND '.join(where)}", args)
        total = int(cur.fetchone()["n"])
        cur.execute(f"SELECT s.kind, count(*) AS n, count(*) FILTER (WHERE s.suppressed_at >= %s) AS recent {base}{scope_sql} GROUP BY s.kind",
                    (since, *scope_args))
        counts = {r["kind"]: {"total": int(r["n"]), "last_30_days": int(r["recent"])} for r in cur.fetchall()}
        cur.execute(f"SELECT (s.suppressed_at AT TIME ZONE 'UTC')::date AS day, s.kind, count(*) AS n {base}{scope_sql} "
                    "AND s.suppressed_at >= %s GROUP BY 1, 2", (*scope_args, since))
        added: dict[dt.date, dict[str, int]] = {}
        for r in cur.fetchall():
            added.setdefault(r["day"], {})[r["kind"]] = int(r["n"])
        cur.execute(f"SELECT COALESCE(NULLIF(s.code, ''), '(no code)') AS code, count(*) AS n, min(s.error) AS example {base}{scope_sql} "
                    "AND s.kind = 'bounce' GROUP BY 1 ORDER BY n DESC LIMIT 8", scope_args)
        codes = [{"code": r["code"], "count": int(r["n"]), "example": (r["example"] or "")[:200]} for r in cur.fetchall()]
    for r in rows:
        r["suppressed_at"] = r["suppressed_at"].astimezone(dt.timezone.utc).isoformat() if r["suppressed_at"] else None
    series = []
    day = since
    while day <= today:
        got = added.get(day, {})
        series.append({"date": day.isoformat(), "bounce": got.get("bounce", 0), "complaint": got.get("complaint", 0),
                       "unsubscribe": got.get("unsubscribe", 0)})
        day += dt.timedelta(days=1)
    return {"rows": rows, "total": total, "counts": {k: counts.get(k, {"total": 0, "last_30_days": 0})
                                                      for k in ("bounce", "complaint", "unsubscribe")},
            "added": series, "bounce_codes": codes}
