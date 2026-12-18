"""FastAPI integration tests for health, demo telemetry, validation, and guardrails."""

from __future__ import annotations

from fastapi.testclient import TestClient

from backend.auth import AuthStatus
from backend.config import clear_settings_cache
from backend.main import create_app


class StubAuthProvider:
    def get_monitoring_client(self, quota_project_id=None):
        raise RuntimeError("Should not call live GCP in unit tests")

    def describe(self) -> AuthStatus:
        return AuthStatus(
            auth_mode="stub_adc",
            auth_ready=True,
            auth_detail="Stub credentials for testing",
            detected_project_id="my-default-proj",
        )


def test_health_endpoint(monkeypatch):
    monkeypatch.delenv("ALLOWED_PROJECTS", raising=False)
    monkeypatch.delenv("DEFAULT_PROJECT_ID", raising=False)
    clear_settings_cache()

    app = create_app(auth_provider=StubAuthProvider())
    client = TestClient(app)

    res = client.get("/api/health")
    assert res.status_code == 200
    data = res.json()
    assert data["status"] == "ok"
    assert data["auth_ready"] is True
    assert data["default_project_id"] == "my-default-proj"
    assert data["allowed_projects_configured"] is False


def test_demo_dashboard_endpoint(monkeypatch):
    monkeypatch.delenv("ALLOWED_PROJECTS", raising=False)
    clear_settings_cache()

    app = create_app(auth_provider=StubAuthProvider())
    client = TestClient(app)

    res = client.get("/api/dashboard?project_id=demo-project&preset=7d&demo=true")
    assert res.status_code == 200
    payload = res.json()
    assert payload["meta"]["is_demo"] is True
    assert payload["meta"]["project_id"] == "demo-project"
    assert len(payload["models"]) >= 5
    assert len(payload["token_points"]) > 0
    assert len(payload["invocation_points"]) > 0
    assert len(payload["ttft_points"]) > 0
    assert len(payload["latency_points"]) > 0
    assert len(payload["character_points"]) > 0
    assert len(payload["previous_tokens"]) > 0
    assert "gemini-4-argon" in payload["pricing"]


def test_invalid_project_id_rejected(monkeypatch):
    monkeypatch.delenv("ALLOWED_PROJECTS", raising=False)
    clear_settings_cache()

    app = create_app(auth_provider=StubAuthProvider())
    client = TestClient(app)

    res = client.get("/api/dashboard?project_id=BAD_PROJECT!&preset=7d&demo=false")
    assert res.status_code == 400
    assert res.json()["detail"]["code"] == "INVALID_PROJECT_ID"


def test_allowed_projects_guardrail(monkeypatch):
    monkeypatch.setenv("ALLOWED_PROJECTS", "prod-ai-123,staging-ai-456")
    clear_settings_cache()

    app = create_app(auth_provider=StubAuthProvider())
    client = TestClient(app)

    # Disallowed live project -> 403
    res = client.get("/api/dashboard?project_id=unauthorized-proj&preset=7d&demo=false")
    assert res.status_code == 403
    assert res.json()["detail"]["code"] == "PROJECT_NOT_ALLOWED"

    # Demo mode remains usable even when ALLOWED_PROJECTS is configured
    demo_res = client.get("/api/dashboard?project_id=demo-project&preset=24h&demo=true")
    assert demo_res.status_code == 200

    # Health exposes allowlist presence
    health = client.get("/api/health").json()
    assert health["allowed_projects_configured"] is True
    assert health["allowed_projects"] == ["prod-ai-123", "staging-ai-456"]

    clear_settings_cache()


def test_pricing_endpoint():
    clear_settings_cache()
    app = create_app(auth_provider=StubAuthProvider())
    client = TestClient(app)

    res = client.get("/api/pricing")
    assert res.status_code == 200
    catalog = res.json()
    assert any(item["pattern"] == "gemini-4-argon" for item in catalog)


def test_custom_time_range_and_granularity():
    clear_settings_cache()
    app = create_app(auth_provider=StubAuthProvider())
    client = TestClient(app)

    res = client.get(
        "/api/dashboard?project_id=demo-project&preset=custom"
        "&start_time=2026-12-01T00:00:00Z&end_time=2026-12-03T00:00:00Z"
        "&granularity=6h&demo=true"
    )
    assert res.status_code == 200
    meta = res.json()["meta"]
    assert meta["preset"] == "custom"
    assert meta["alignment_seconds"] == 21600
    assert meta["granularity_label"] == "6h"

    bad = client.get(
        "/api/dashboard?project_id=demo-project&preset=custom"
        "&start_time=2026-12-05T00:00:00Z&end_time=2026-12-01T00:00:00Z&demo=true"
    )
    assert bad.status_code == 400
    assert bad.json()["detail"]["code"] == "INVALID_TIME_RANGE"


def test_production_spa_serving():
    clear_settings_cache()
    app = create_app(auth_provider=StubAuthProvider())
    client = TestClient(app)

    res = client.get("/")
    assert res.status_code == 200
    assert '<div id="root"></div>' in res.text


def test_refresh_error_returns_401_instead_of_500(monkeypatch):
    from google.auth.exceptions import RefreshError

    monkeypatch.delenv("ALLOWED_PROJECTS", raising=False)
    clear_settings_cache()

    class RefreshFailingProvider:
        def get_monitoring_client(self, quota_project_id=None):
            raise RefreshError("Reauthentication is needed. Please run gcloud auth application-default login")

        def describe(self, verify: bool = False) -> AuthStatus:
            if verify:
                return AuthStatus(
                    auth_mode="expired",
                    auth_ready=False,
                    auth_detail="Credentials expired; run gcloud auth application-default login --no-launch-browser.",
                )
            return AuthStatus(auth_mode="gcloud_adc", auth_ready=True, auth_detail="ADC file loaded.")

    app = create_app(auth_provider=RefreshFailingProvider())
    client = TestClient(app)

    # Active verify probe surfaces expired auth
    health_res = client.get("/api/health?verify=true")
    assert health_res.status_code == 200
    assert health_res.json()["auth_ready"] is False
    assert health_res.json()["auth_mode"] == "expired"

    # Dashboard query catches RefreshError cleanly as 401 UNAUTHENTICATED
    res = client.get("/api/dashboard?project_id=test-vertex-proj&preset=7d&demo=false")
    assert res.status_code == 401
    detail = res.json()["detail"]
    assert detail["code"] == "UNAUTHENTICATED"
    assert "--no-launch-browser" in detail["hint"]


def test_unexpected_500_runs_auth_check_and_returns_structured_diagnostics(monkeypatch):
    monkeypatch.delenv("ALLOWED_PROJECTS", raising=False)
    clear_settings_cache()

    # Case 1: Unexpected exception + active auth check detects expired credentials -> 401 with auth_check
    class UnexpectedCrashWithExpiredAuth:
        def get_monitoring_client(self, quota_project_id=None):
            raise RuntimeError("Unexpected transport failure")

        def describe(self, verify: bool = False) -> AuthStatus:
            if verify:
                return AuthStatus(
                    auth_mode="expired",
                    auth_ready=False,
                    auth_detail="Token expired; re-authenticate with gcloud auth application-default login --no-launch-browser.",
                )
            return AuthStatus(auth_mode="gcloud_adc", auth_ready=True, auth_detail="ADC loaded")

    app_expired = create_app(auth_provider=UnexpectedCrashWithExpiredAuth())
    client_expired = TestClient(app_expired)

    res_expired = client_expired.get("/api/dashboard?project_id=test-vertex-proj&preset=7d&demo=false")
    assert res_expired.status_code == 401
    detail = res_expired.json()["detail"]
    assert detail["code"] == "UNAUTHENTICATED"
    assert detail["auth_check"]["auth_ready"] is False
    assert detail["auth_check"]["auth_mode"] == "expired"

    # Case 2: Unexpected exception + auth check passes -> structured 500 JSON with auth_check & hint
    class UnexpectedCrashWithValidAuth:
        def get_monitoring_client(self, quota_project_id=None):
            raise RuntimeError("Unexpected internal error")

        def describe(self, verify: bool = False) -> AuthStatus:
            return AuthStatus(
                auth_mode="gcloud_adc",
                auth_ready=True,
                auth_detail="Authenticated via local Application Default Credentials (gcloud ADC).",
            )

    app_valid = create_app(auth_provider=UnexpectedCrashWithValidAuth())
    client_valid = TestClient(app_valid)

    res_500 = client_valid.get("/api/dashboard?project_id=test-vertex-proj&preset=7d&demo=false")
    assert res_500.status_code == 500
    detail_500 = res_500.json()["detail"]
    assert detail_500["code"] == "INTERNAL_SERVER_ERROR"
    assert "HTTP 500" in detail_500["message"]
    assert "roles/monitoring.viewer" in detail_500["hint"]
    assert detail_500["auth_check"]["auth_ready"] is True


def test_adc_auth_provider_verify_detects_expired_credentials(monkeypatch):
    from google.auth.exceptions import RefreshError
    from backend.auth import ADCAuthProvider

    class ExpiredCredentials:
        valid = False

        def refresh(self, _request):
            raise RefreshError("Reauthentication is needed")

    monkeypatch.setattr(
        ADCAuthProvider,
        "_load_credentials",
        lambda self: (ExpiredCredentials(), "demo-quota-proj"),
    )

    provider = ADCAuthProvider()
    # Fast check without verify sees loaded ADC file
    fast = provider.describe(verify=False)
    assert fast.auth_ready is True
    assert fast.auth_mode == "gcloud_adc"

    # Active verify detects expired token cleanly
    verified = provider.describe(verify=True)
    assert verified.auth_ready is False
    assert verified.auth_mode == "expired"
    assert "--no-launch-browser" in verified.auth_detail



