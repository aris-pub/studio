import sentry_sdk

from aris.sentry_config import sentry_options


def _options(env="PROD"):
    return sentry_options(dsn="https://key@o0.ingest.sentry.io/0", env=env, release="abc123")


def test_the_installed_sentry_accepts_the_options():
    # Sentry raises TypeError for an option it does not know. Sentry 3 removed
    # profiles_sample_rate and send_default_pii, and the backend then failed at
    # startup in production (std-w2rm).
    client = sentry_sdk.Client(**_options())
    assert client.options["environment"] == "PROD"


def test_errors_carry_no_user_details():
    # GDPR: no user emails or IP addresses in error reports. Request bodies
    # hold login emails and manuscript text.
    collected = _options()["data_collection"]
    assert collected["user_info"] is False
    assert collected["cookies"] == {"mode": "off"}
    assert collected["http_bodies"] == []


def test_production_samples_a_twentieth_of_traces_and_profiles():
    opts = _options("PROD")
    assert opts["traces_sample_rate"] == 0.05
    assert opts["profile_session_sample_rate"] == 0.05
    assert opts["profile_lifecycle"] == "trace"
    assert _options("LOCAL")["traces_sample_rate"] == 1.0
