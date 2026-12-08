"""
hooks/lifecycle.py — lifecycle hooks for mailgun-analytics.

Reference: nousviz-plugin-authoring docs/06-sync-and-jobs.md "Lifecycle hooks"
"""

from __future__ import annotations

import sys
from pathlib import Path

_PLUGIN_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(_PLUGIN_ROOT / "src"))

from nousviz_sdk.hooks import HookContext, HookResult

from mailgun_analytics_client import MailgunError  # noqa: E402
from mailgun_analytics_store import discover_domains, load_config  # noqa: E402


def on_credentials_saved(ctx: HookContext) -> HookResult:
    """Try the key at once, so a wrong key or region is known before a sync."""
    try:
        config = load_config()
        with config.client() as client:
            found = discover_domains(client)
            region = client.region.upper()
    except MailgunError as exc:
        return HookResult(ok=False, message=f"Saved, but Mailgun did not accept it: {exc}")
    except Exception as exc:  # noqa: BLE001
        return HookResult(ok=False, message=f"Saved, but the check failed: {exc.__class__.__name__}: {exc}")
    n = found["total"]
    if n == 0:
        return HookResult(ok=True, data=found,
                          message=f"Saved. The key works, but there are no sending domains in the {region} region.")
    return HookResult(ok=True, data=found,
                      message=f"Saved. {n} sending domain{'' if n == 1 else 's'} found. Click Run sync to fetch the figures.")


def on_first_run_success(ctx: HookContext) -> HookResult:
    return HookResult(ok=True, message="Mailgun Analytics is live: the first sync finished. Open the Overview.")
