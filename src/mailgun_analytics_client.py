"""
src/mailgun_analytics_client.py — the only place that talks to Mailgun.

Read-only: domains, metrics and the three suppression lists. Written from
Mailgun's API reference (see PLAN.md "Evidence"); where the reference leaves a
detail open, the code checks what came back instead of assuming.
"""

from __future__ import annotations

import datetime as dt
import time
from email.utils import format_datetime, parsedate_to_datetime
from typing import Any, Iterator

import httpx

BASE_URLS = {"us": "https://api.mailgun.net", "eu": "https://api.eu.mailgun.net"}

# Mailgun allows 10 metrics per query. CORE fills the columns every table has.
CORE_METRICS: dict[str, str] = {
    "accepted_outgoing_count": "accepted",
    "delivered_count": "delivered",
    "opened_count": "opened",
    "unique_opened_count": "unique_opened",
    "clicked_count": "clicked",
    "unique_clicked_count": "unique_clicked",
    "unsubscribed_count": "unsubscribed",
    "complained_count": "complained",
    "permanent_failed_count": "permanent_failed",
    "temporary_failed_count": "temporary_failed",
}
# A second query, for the per-domain daily table only.
EXTRA_METRICS: dict[str, str] = {
    "bounced_count": "bounced",
    "hard_bounces_count": "hard_bounces",
    "soft_bounces_count": "soft_bounces",
    "failed_count": "failed",
    "sent_count": "sent",
    "processed_count": "processed",
    "accepted_incoming_count": "accepted_incoming",
    "stored_count": "stored",
    "suppressed_bounces_count": "suppressed_bounces",
    "delayed_bounce_count": "delayed_bounce",
}
PAGE = 1000
MAX_ATTEMPTS = 5


class MailgunError(Exception):
    """A problem the operator can act on; the message is shown as it is."""


class MailgunRefused(MailgunError):
    """Mailgun answered 400: it does not accept this query (e.g. a dimension)."""


def rfc2822(day: dt.date, end: bool = False) -> str:
    """Midnight UTC at the start of `day`, or of the day after when `end`."""
    d = day + dt.timedelta(days=1) if end else day
    return format_datetime(dt.datetime(d.year, d.month, d.day, tzinfo=dt.timezone.utc))


def parse_day(value: Any) -> dt.date | None:
    """The UTC day a `time` dimension value names. RFC 2822, ISO 8601 or a
    plain date; None when it is none of them."""
    text = str(value or "").strip()
    if not text:
        return None
    try:
        when = parsedate_to_datetime(text)
    except (TypeError, ValueError):
        when = None
    if when is None:
        try:
            when = dt.datetime.fromisoformat(text.replace("Z", "+00:00"))
        except ValueError:
            try:
                return dt.date.fromisoformat(text[:10])
            except ValueError:
                return None
    if when.tzinfo is not None:
        when = when.astimezone(dt.timezone.utc)
    return when.date()


def parse_when(value: Any) -> dt.datetime | None:
    """A suppression's `created_at` (RFC 822 in the reference)."""
    text = str(value or "").strip()
    if not text:
        return None
    try:
        when = parsedate_to_datetime(text)
    except (TypeError, ValueError):
        try:
            when = dt.datetime.fromisoformat(text.replace("Z", "+00:00"))
        except ValueError:
            return None
    return when if when.tzinfo else when.replace(tzinfo=dt.timezone.utc)


class MailgunClient:
    def __init__(self, api_key: str, region: str = "us", *, transport: httpx.BaseTransport | None = None,
                 sleep=time.sleep) -> None:
        if not api_key:
            raise MailgunError("No Mailgun API key saved. Add it on the Settings tab.")
        self.base = BASE_URLS.get(str(region or "us").lower(), BASE_URLS["us"])
        self.region = "eu" if self.base == BASE_URLS["eu"] else "us"
        self._sleep = sleep
        self._http = httpx.Client(auth=("api", api_key), timeout=60.0, transport=transport,
                                  headers={"User-Agent": "nousviz-mailgun-analytics"})
        self.requests = 0

    def __enter__(self) -> "MailgunClient":
        return self

    def __exit__(self, *_exc) -> None:
        self._http.close()

    # ── transport ────────────────────────────────────────────────────────────

    def _send(self, method: str, url: str, **kw) -> dict[str, Any]:
        if not url.startswith("http"):
            url = self.base + url
        elif not url.startswith(self.base + "/"):
            # A paging address is followed only on the host the key was sent to.
            raise MailgunError("Mailgun returned a next-page address on another host; not followed.")
        last = ""
        for attempt in range(1, MAX_ATTEMPTS + 1):
            self.requests += 1
            try:
                r = self._http.request(method, url, **kw)
            except httpx.HTTPError as exc:
                last = f"{exc.__class__.__name__}: {exc}"
                self._sleep(min(2 ** attempt, 30))
                continue
            if r.status_code == 429:
                self._sleep(_wait_seconds(r.headers.get("X-RateLimit-Reset"), attempt))
                last = "Mailgun's rate limit (HTTP 429)"
                continue
            if r.status_code >= 500:
                last = f"Mailgun server error (HTTP {r.status_code})"
                self._sleep(min(2 ** attempt, 30))
                continue
            if r.status_code == 401:
                raise MailgunError(
                    "Mailgun rejected the API key (HTTP 401). Use an account API key, not a domain "
                    f"sending key, and check the region: this request went to the {self.region.upper()} region.")
            if r.status_code == 403:
                raise MailgunError("Mailgun says this key may not read that (HTTP 403).")
            if r.status_code == 404:
                raise MailgunError(f"Mailgun has nothing at {url.split('?')[0]} (HTTP 404). "
                                   f"Is the domain in the {self.region.upper()} region?")
            if r.status_code == 400:
                raise MailgunRefused(_message(r) or "Mailgun did not accept the request (HTTP 400).")
            if r.status_code >= 300:
                raise MailgunError(f"Mailgun answered HTTP {r.status_code}: {_message(r)[:200]}")
            try:
                body = r.json()
            except ValueError:
                raise MailgunError("Mailgun's reply was not JSON.")
            return body if isinstance(body, dict) else {"items": body}
        raise MailgunError(f"Gave up after {MAX_ATTEMPTS} tries: {last}.")

    # ── domains ──────────────────────────────────────────────────────────────

    def domains(self) -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        skip = 0
        while True:
            body = self._send("GET", "/v4/domains", params={"limit": PAGE, "skip": skip})
            items = body.get("items") or []
            out.extend(i for i in items if isinstance(i, dict) and i.get("name"))
            skip += len(items)
            total = body.get("total_count")
            if not items or len(items) < PAGE or (isinstance(total, int) and skip >= total):
                return out

    # ── metrics ──────────────────────────────────────────────────────────────

    def metrics(self, domain: str, start: dt.date, end: dt.date, metrics: list[str],
                dimension: str | None = None) -> list[dict[str, Any]]:
        """Daily rows for one domain over [start, end], optionally split by one
        more dimension. Each row: {"date", "value" (dimension value or None),
        "metrics": {...}}. Raises MailgunRefused when Mailgun rejects the query
        and MailgunError when the pages cannot be read completely."""
        dims = ["time"] + ([dimension] if dimension else [])
        body: dict[str, Any] = {
            "start": rfc2822(start), "end": rfc2822(end, end=True), "resolution": "day",
            "dimensions": dims, "metrics": metrics,
            "filter": {"AND": [{"attribute": "domain", "comparator": "=",
                                "values": [{"label": domain, "value": domain}]}]},
        }
        rows: list[dict[str, Any]] = []
        skip = 0
        first_of_previous: Any = None
        while True:
            reply = self._send("POST", "/v1/analytics/metrics",
                               json={**body, "pagination": {"sort": "time:asc", "skip": skip, "limit": PAGE}})
            items = reply.get("items") or []
            if skip and items and items[0] == first_of_previous:
                # The reference does not say how paging is sent. If asking for
                # the next page returns the first again, stop: half a day
                # stored as a whole one would be wrong without anyone knowing.
                raise MailgunError(
                    "Mailgun returned the same page twice, so its paging does not work the way this "
                    "plugin sends it. Nothing was stored for this range; narrow Backfill days and report this.")
            first_of_previous = items[0] if items else None
            for item in items:
                parsed = _row(item, dimension)
                if parsed:
                    rows.append(parsed)
            skip += len(items)
            total = (reply.get("pagination") or {}).get("total")
            if not items or (isinstance(total, int) and skip >= total) or (not isinstance(total, int) and len(items) < PAGE):
                return rows

    # ── suppressions ─────────────────────────────────────────────────────────

    def suppressions(self, domain: str, kind: str) -> Iterator[dict[str, Any]]:
        """Every address on one list. kind: bounces | complaints | unsubscribes."""
        url: str = f"/v3/{domain}/{kind}"
        params: dict[str, Any] | None = {"limit": PAGE}
        seen_urls: set[str] = set()
        while url and url not in seen_urls:
            seen_urls.add(url)
            body = self._send("GET", url, params=params)
            params = None
            items = body.get("items") or []
            if not items:
                return
            for item in items:
                if isinstance(item, dict) and item.get("address"):
                    yield item
            url = str((body.get("paging") or {}).get("next") or "")


def _row(item: Any, dimension: str | None) -> dict[str, Any] | None:
    if not isinstance(item, dict):
        return None
    day: dt.date | None = None
    value: str | None = None
    for d in item.get("dimensions") or []:
        if not isinstance(d, dict):
            continue
        if d.get("dimension") == "time":
            day = parse_day(d.get("value")) or parse_day(d.get("display_value"))
        elif dimension and d.get("dimension") == dimension:
            value = str(d.get("value") if d.get("value") not in (None, "") else d.get("display_value") or "")
    if day is None or (dimension and value is None):
        return None
    metrics = item.get("metrics") if isinstance(item.get("metrics"), dict) else {}
    return {"date": day, "value": value, "metrics": {k: _int(v) for k, v in metrics.items()}}


def _int(v: Any) -> int | None:
    if v is None or isinstance(v, bool):
        return None
    try:
        return int(float(v))
    except (TypeError, ValueError):
        return None


def _message(r: httpx.Response) -> str:
    try:
        body = r.json()
        return str(body.get("message") or body) if isinstance(body, dict) else str(body)
    except ValueError:
        return r.text[:200]


def _wait_seconds(reset_header: str | None, attempt: int) -> float:
    """X-RateLimit-Reset is "Unix milliseconds until the limit resets"; read it
    as a duration when small and as a timestamp when large, capped at 60s."""
    try:
        n = float(reset_header or "")
    except ValueError:
        return min(2 ** attempt, 30)
    if n > 10_000_000_000:           # a timestamp in ms
        n = n - time.time() * 1000
    return max(0.5, min(n / 1000.0, 60.0))
