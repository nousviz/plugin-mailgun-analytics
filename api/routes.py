"""
api/routes.py — HTTP routes for mailgun-analytics.

Mounted at /api/plugins/mailgun-analytics/*. Every data route also requires a
logged-in user (defence in depth, docs/03-data-and-routes.md). No route is
named after a core-reserved word (connections, settings, sync): core answers
those first.
"""

from __future__ import annotations

import json
import re
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException, Query, Request

from nousviz_sdk import DictCursor, get_pg_conn, log_event

_PLUGIN_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(_PLUGIN_ROOT / "src"))

from mailgun_analytics_client import MailgunError  # noqa: E402
from mailgun_analytics_reports import (  # noqa: E402
    RANGES,
    build_breakdown,
    build_overview,
    build_suppressions,
)
from mailgun_analytics_store import (  # noqa: E402
    BREAKDOWNS,
    discover_domains,
    list_domains,
    load_config,
    set_domain_enabled,
)

router = APIRouter()
PLUGIN_SLUG = "mailgun-analytics"
BASE = f"/plugins/{PLUGIN_SLUG}"
_DOMAIN_RE = re.compile(r"^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$")


def _read_plugin_version() -> str:
    try:
        text = (_PLUGIN_ROOT / "plugin.yaml").read_text(encoding="utf-8")
        match = re.search(r"^version:\s*([0-9][0-9a-zA-Z.\-]*)\s*$", text, re.M)
        return match.group(1) if match else "0.0.0"
    except OSError:
        return "0.0.0"


PLUGIN_VERSION = _read_plugin_version()


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _require_analyst(request: Request) -> str:
    identity = getattr(request.state, "user_identity", None)
    if not identity:
        raise HTTPException(status_code=401, detail="Authentication required")
    return identity


def _domain(value: str | None) -> str | None:
    """A domain filter is matched against stored names only, and must look
    like a domain before it gets that far."""
    v = (value or "").strip().lower()
    if not v:
        return None
    if not _DOMAIN_RE.match(v):
        raise HTTPException(status_code=400, detail="Not a domain name.")
    return v


def _range(value: str) -> str:
    return value if value in RANGES else "30d"


def _record_action_run(*, job_id: str, status: str, duration_ms: int, detail: dict[str, Any]) -> None:
    """A job_runs row, so the setup checklist's "test" step ticks."""
    try:
        with get_pg_conn() as conn:
            conn.cursor().execute(
                """INSERT INTO job_runs (job_id, status, source, started_at, completed_at, duration_ms, details)
                   VALUES (%s, %s, 'manual', now(), now(), %s, %s::jsonb)""",
                (job_id, status, duration_ms, json.dumps(detail)))
            conn.commit()
    except Exception as exc:  # noqa: BLE001
        log_event("warning", f"Failed to write job_runs row for {job_id}",
                  detail={"error": f"{exc.__class__.__name__}: {exc}"})


# ── Health ──────────────────────────────────────────────────────────────────

@router.get(f"{BASE}/health-check")
def health_check() -> dict[str, Any]:
    """The version running on this host, and how much is stored. No names."""
    try:
        with get_pg_conn() as conn:
            cur = DictCursor(conn.cursor())
            cur.execute("""SELECT (SELECT count(*) FROM mg_domains) AS domains,
                                  (SELECT count(*) FROM mg_daily) AS daily_rows,
                                  (SELECT max(date) FROM mg_daily) AS latest_date""")
            stats = dict(cur.fetchone() or {})
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=500, detail=f"Health check failed: {exc.__class__.__name__}")
    latest = stats.get("latest_date")
    return {"plugin": PLUGIN_SLUG, "version": PLUGIN_VERSION, "ok": True, "domains": int(stats.get("domains") or 0),
            "daily_rows": int(stats.get("daily_rows") or 0),
            "latest_date": latest.isoformat() if latest is not None else None, "as_of": _now_iso()}


# ── Actions ─────────────────────────────────────────────────────────────────

@router.post(f"{BASE}/test-connection")
def test_connection(_: str = Depends(_require_analyst)) -> dict[str, Any]:
    """List the account's domains with the saved key, and store them."""
    started = time.monotonic()
    job = f"hook:{PLUGIN_SLUG}:test_connection"

    def fail(message: str, stage: str) -> dict[str, Any]:
        _record_action_run(job_id=job, status="error", duration_ms=int((time.monotonic() - started) * 1000),
                           detail={"stage": stage, "error": message[:500]})
        log_event("error", "Mailgun test connection failed", detail={"stage": stage, "error": message[:500]})
        return {"ok": False, "level": "error", "toast": message[:400]}

    try:
        config = load_config()
        with config.client() as client:
            found = discover_domains(client)
            region = client.region.upper()
    except MailgunError as exc:
        return fail(str(exc), "mailgun")
    except Exception as exc:  # noqa: BLE001
        return fail(f"{exc.__class__.__name__}: {exc}", "unexpected")

    _record_action_run(job_id=job, status="success", duration_ms=int((time.monotonic() - started) * 1000),
                       detail={"domains": found["total"], "new": found["new"]})
    if found["total"] == 0:
        return {"ok": True, "level": "warning", "refetch": True,
                "toast": f"The key works, but Mailgun lists no sending domains in the {region} region. "
                         "If yours are in the other region, change Region and save."}
    n = found["total"]
    return {"ok": True, "level": "info", "refetch": True,
            "toast": f"Connected to Mailgun ({region}): {n} sending domain{'' if n == 1 else 's'} found"
                     + (f", {found['new']} new." if found["new"] else ".")}


@router.post(f"{BASE}/sync-now")
def sync_now(_: str = Depends(_require_analyst)) -> dict[str, Any]:
    """Queue a sync for the jobs worker; never run it inside the request."""
    job_id = f"sync:{PLUGIN_SLUG}"
    try:
        with get_pg_conn() as conn:
            cur = conn.cursor()
            cur.execute("""SELECT EXISTS (SELECT 1 FROM job_runs WHERE job_id = %s
                                          AND status IN ('queued', 'running', 'cancelling', 'paused'))""", (job_id,))
            if cur.fetchone()[0]:
                return {"level": "warning", "toast": "A sync is already running. Watch the Overview.",
                        "navigate": f"/plugin/{PLUGIN_SLUG}/overview"}
            cur.execute("""INSERT INTO job_runs (job_id, status, source, started_at, details)
                           VALUES (%s, 'queued', 'manual', now(), %s::jsonb) RETURNING id""",
                        (job_id, json.dumps({"via": "plugin_action"})))
            run_id = cur.fetchone()[0]
            conn.commit()
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=500, detail=f"Could not queue the sync: {exc.__class__.__name__}")
    return {"level": "info", "toast": f"Sync queued (job #{run_id}). The Overview shows its progress.",
            "navigate": f"/plugin/{PLUGIN_SLUG}/overview"}


@router.get(f"{BASE}/run-status")
def run_status(_: str = Depends(_require_analyst)) -> dict[str, Any]:
    """The newest sync run: for the progress line on the Overview."""
    with get_pg_conn() as conn:
        cur = DictCursor(conn.cursor())
        cur.execute("""SELECT id, status, started_at, completed_at, progress, error
                       FROM job_runs WHERE job_id = %s ORDER BY id DESC LIMIT 1""", (f"sync:{PLUGIN_SLUG}",))
        row = cur.fetchone()
    if not row:
        return {"run": None}
    row = dict(row)
    progress = row.get("progress")
    if isinstance(progress, str):
        try:
            progress = json.loads(progress)
        except ValueError:
            progress = None
    return {"run": {"id": row["id"], "status": row["status"],
                    "active": row["status"] in ("queued", "running", "cancelling", "paused"),
                    "started_at": row["started_at"].isoformat() if row.get("started_at") else None,
                    "completed_at": row["completed_at"].isoformat() if row.get("completed_at") else None,
                    "progress": progress if isinstance(progress, dict) else None,
                    "error": (row.get("error") or "")[:500] or None}}


# ── Data ────────────────────────────────────────────────────────────────────

@router.get(f"{BASE}/overview")
def overview(range: str = Query("30d"), domain: str | None = Query(None),
             _: str = Depends(_require_analyst)) -> dict[str, Any]:
    return {**build_overview(_range(range), _domain(domain)), "data_as_of": _now_iso()}


@router.get(f"{BASE}/breakdown")
def breakdown(dimension: str = Query("tag"), range: str = Query("30d"), domain: str | None = Query(None),
              limit: int = Query(50, ge=1, le=500), _: str = Depends(_require_analyst)) -> dict[str, Any]:
    if dimension not in BREAKDOWNS:
        raise HTTPException(status_code=400, detail="Unknown breakdown.")
    return build_breakdown(dimension, _range(range), _domain(domain), limit)


@router.get(f"{BASE}/suppressions")
def suppressions(kind: str | None = Query(None), domain: str | None = Query(None), search: str = Query("", max_length=200),
                 limit: int = Query(100, ge=1, le=1000), offset: int = Query(0, ge=0),
                 _: str = Depends(_require_analyst)) -> dict[str, Any]:
    return build_suppressions(kind, _domain(domain), search, limit, offset)


@router.get(f"{BASE}/domains")
def domains(_: str = Depends(_require_analyst)) -> dict[str, Any]:
    return {"domains": list_domains()}


@router.post(f"{BASE}/domains/enabled")
def domain_enabled(body: dict[str, Any] = Body(...), _: str = Depends(_require_analyst)) -> dict[str, Any]:
    name = _domain(str(body.get("domain") or ""))
    if not name or not isinstance(body.get("enabled"), bool):
        raise HTTPException(status_code=400, detail="Send a domain and enabled: true or false.")
    if not set_domain_enabled(name, body["enabled"]):
        raise HTTPException(status_code=404, detail="No such domain.")
    return {"ok": True, "domain": name, "enabled": body["enabled"]}
