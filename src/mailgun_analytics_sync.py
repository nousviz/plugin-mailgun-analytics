"""
src/mailgun_analytics_sync.py — the sync (every 6 hours and on Run sync).

For each switched-on domain: daily figures, the breakdowns, then the three
suppression lists. One domain failing does not stop the others; a rejected
key stops the run at once.

Reference: nousviz-plugin-authoring docs/06-sync-and-jobs.md
"""

from __future__ import annotations

import datetime as dt
import sys
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))

from nousviz_sdk.sync import BaseSyncScript
from nousviz_sdk.jobs import check_cancelled, heartbeat
from nousviz_sdk import log_event

from mailgun_analytics_client import CORE_METRICS, EXTRA_METRICS, MailgunClient, MailgunError, MailgunRefused
import mailgun_analytics_store as store

PLUGIN_SLUG = store.PLUGIN_SLUG
CHUNK_DAYS = 31


def window(today: dt.date, latest: dt.date | None, backfill_days: int, lookback_days: int) -> tuple[dt.date, dt.date]:
    """The days to fetch. First run: the backfill. Later: from the newest
    stored day less the lookback, never further back than Mailgun keeps."""
    floor = today - dt.timedelta(days=store.MAX_BACKFILL_DAYS)
    if latest is None:
        start = today - dt.timedelta(days=backfill_days - 1)
    else:
        start = min(latest, today) - dt.timedelta(days=lookback_days)
    return max(start, floor), today


def chunks(start: dt.date, end: dt.date, size: int = CHUNK_DAYS):
    day = start
    while day <= end:
        last = min(day + dt.timedelta(days=size - 1), end)
        yield day, last
        day = last + dt.timedelta(days=1)


def core_of(metrics: dict[str, Any]) -> dict[str, int]:
    return {col: int(metrics.get(name) or 0) for name, col in CORE_METRICS.items()}


class MailgunAnalyticsSync(BaseSyncScript):
    plugin_id = PLUGIN_SLUG

    def run(self, since: Any = None) -> dict[str, Any]:
        config = store.load_config()
        today = dt.datetime.now(dt.timezone.utc).date()
        totals = {"daily": 0, "breakdown": 0, "suppressions": 0}
        failed: dict[str, str] = {}
        with config.client() as client:
            found = store.discover_domains(client)
            domains = store.enabled_domains()
            log_event("info", "Mailgun sync starting",
                      detail={"domains": len(domains), "in_account": found["total"], "region": client.region})
            breakdown_state = store.get_state("breakdowns")
            for i, domain in enumerate(domains):
                if check_cancelled():
                    return self._finish(totals, failed, domains, cancelled=True)
                heartbeat(progress={"phase": "metrics", "domain": domain, "domains_done": i, "domains_total": len(domains)})
                try:
                    self._sync_domain(client, config, domain, today, totals, breakdown_state)
                    store.set_state(f"domain:{domain}", {"status": "success", "at": dt.datetime.now(dt.timezone.utc).isoformat()})
                except MailgunError as exc:
                    if "HTTP 401" in str(exc):
                        raise
                    failed[domain] = str(exc)
                    store.set_state(f"domain:{domain}", {"status": "error", "error": str(exc)[:500],
                                                         "at": dt.datetime.now(dt.timezone.utc).isoformat()})
                    log_event("error", f"Mailgun sync failed for {domain}", detail={"error": str(exc)[:500]})
            store.set_state("breakdowns", breakdown_state)
            requests = client.requests
        if domains and len(failed) == len(domains):
            raise RuntimeError("Every domain failed. First error: " + next(iter(failed.values())))
        return self._finish(totals, failed, domains, requests=requests)

    def _sync_domain(self, client: MailgunClient, config: store.Config, domain: str, today: dt.date,
                     totals: dict[str, int], breakdown_state: dict[str, Any]) -> None:
        start, end = window(today, store.latest_day(domain), config.backfill_days, config.lookback_days)
        for a, b in chunks(start, end):
            core_rows = client.metrics(domain, a, b, list(CORE_METRICS))
            try:
                extra_rows = client.metrics(domain, a, b, list(EXTRA_METRICS))
            except MailgunRefused as exc:
                # The bounce split is a bonus; the headline counts still go in.
                extra_rows = []
                breakdown_state["extra_metrics"] = {"offered": False, "message": str(exc)[:300]}
            extra_by_day = {r["date"]: {col: r["metrics"].get(name) for name, col in EXTRA_METRICS.items()}
                            for r in extra_rows}
            totals["daily"] += store.upsert_daily(domain, (
                {"date": r["date"], "core": core_of(r["metrics"]), "extra": extra_by_day.get(r["date"])}
                for r in core_rows if a <= r["date"] <= b))
            for dim in store.BREAKDOWNS:
                if check_cancelled():
                    return
                try:
                    rows = client.metrics(domain, a, b, list(CORE_METRICS), dimension=dim)
                except MailgunRefused as exc:
                    breakdown_state[dim] = {"offered": False, "message": str(exc)[:300]}
                    continue
                breakdown_state[dim] = {"offered": True}
                totals["breakdown"] += store.replace_breakdown(domain, dim, a, b, (
                    {"date": r["date"], "value": r["value"], "core": core_of(r["metrics"])} for r in rows))
            heartbeat(progress={"phase": "metrics", "domain": domain, "through": b.isoformat()})
        if config.suppressions:
            for api_kind, kind in store.KINDS.items():
                if check_cancelled():
                    return
                heartbeat(progress={"phase": "suppressions", "domain": domain, "list": kind})
                # Read the whole list before touching the table: a list cut
                # short by an error must not delete the addresses not reached.
                items = list(client.suppressions(domain, api_kind))
                totals["suppressions"] += store.replace_suppressions(domain, kind, items)

    def _finish(self, totals: dict[str, int], failed: dict[str, str], domains: list[str], **more: Any) -> dict[str, Any]:
        rows = sum(totals.values())
        details = {"rows": totals, "domains": len(domains), "failed": failed, **more}
        store.set_state("last_run", {"at": dt.datetime.now(dt.timezone.utc).isoformat(), **details})
        self.log_sync_result(rows_synced=rows, rows_failed=len(failed), details=details)
        log_event("warning" if failed else "info", "Mailgun sync finished", detail=details)
        return {"rows_synced": rows, **details}


if __name__ == "__main__":
    MailgunAnalyticsSync().main()
