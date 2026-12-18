"""Sentry settings and event filtering for the backend (std-rg1qqt).

`before_send` runs on every event before it is sent to Sentry and returns None to
drop it. It filters expected 404s, which are normal traffic rather than actionable
errors. Abuse-reporting helpers (rate-limit hits, etc.) can be added later mirroring
press/app/sentry_config.py, when abuse monitoring is wired up.

`sentry_options` holds the arguments for sentry_sdk.init, so a test can check
them against the installed Sentry, which raises TypeError for an unknown option.
"""

from sentry_sdk.integrations.asyncio import AsyncioIntegration
from sentry_sdk.integrations.fastapi import FastApiIntegration
from sentry_sdk.integrations.sqlalchemy import SqlalchemyIntegration


def sentry_options(dsn: str, env: str, release: str) -> dict:
    rate = 0.05 if env in ("PROD", "STAGING") else 1.0
    return {
        "dsn": dsn,
        "integrations": [FastApiIntegration(), SqlalchemyIntegration(), AsyncioIntegration()],
        "traces_sample_rate": rate,
        "profile_session_sample_rate": rate,
        "profile_lifecycle": "trace",
        "environment": env,
        "release": release,
        "attach_stacktrace": True,
        # GDPR: no user emails or IP addresses in errors. Request bodies hold
        # login emails and manuscript text.
        "data_collection": {"user_info": False, "cookies": {"mode": "off"}, "http_bodies": []},
        "max_breadcrumbs": 50,
        "before_send": before_send,
    }


def before_send(event: dict, hint: dict) -> dict | None:
    """Filter Sentry events before sending. Return None to drop the event."""
    # 404s are expected behavior, not bugs.
    if event.get("level") == "error":
        for exc in event.get("exception", {}).get("values", []):
            if "404" in str(exc.get("value", "")):
                return None
    return event
