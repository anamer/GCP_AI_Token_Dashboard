"""GCP Authentication provider abstraction (local gcloud ADC & Cloud Run ready).

Designed with a clean AuthProvider protocol so per-user OAuth bearer tokens can be
plugged in later without modifying Cloud Monitoring query orchestration.
"""

from __future__ import annotations

import inspect
from dataclasses import dataclass
from typing import Optional, Protocol

import google.auth
from google.auth.exceptions import DefaultCredentialsError, GoogleAuthError, RefreshError
from google.auth.transport.requests import Request as GoogleAuthRequest
from google.cloud import monitoring_v3


@dataclass(frozen=True)
class AuthStatus:
    auth_mode: str
    auth_ready: bool
    auth_detail: str
    detected_project_id: Optional[str] = None


class AuthProvider(Protocol):
    """Protocol for obtaining an authenticated Cloud Monitoring client."""

    def get_monitoring_client(
        self, quota_project_id: Optional[str] = None
    ) -> monitoring_v3.MetricServiceClient:
        ...

    def describe(self) -> AuthStatus:
        ...


class ADCAuthProvider:
    """Application Default Credentials provider for local gcloud ADC and Cloud Run."""

    def _load_credentials(self):
        return google.auth.default()

    def get_monitoring_client(
        self, quota_project_id: Optional[str] = None
    ) -> monitoring_v3.MetricServiceClient:
        credentials, _ = self._load_credentials()
        client_options = None
        if quota_project_id:
            if hasattr(credentials, "with_quota_project"):
                credentials = credentials.with_quota_project(quota_project_id)
            client_options = {"quota_project_id": quota_project_id}
        return monitoring_v3.MetricServiceClient(
            credentials=credentials,
            client_options=client_options,
        )

    def describe(self, verify: bool = False) -> AuthStatus:
        detected_project: Optional[str] = None
        try:
            credentials, detected_project = self._load_credentials()
            cred_type = type(credentials).__name__
            if "ComputeEngine" in cred_type or "Metadata" in cred_type:
                mode = "cloud_run_service_account"
                detail = "Authenticated via GCE / Cloud Run Service Account metadata."
            elif "ServiceAccount" in cred_type:
                mode = "service_account_key"
                detail = "Authenticated via service account credentials."
            else:
                mode = "gcloud_adc"
                detail = "Authenticated via local Application Default Credentials (gcloud ADC)."

            if verify and not getattr(credentials, "valid", False):
                credentials.refresh(GoogleAuthRequest())

            return AuthStatus(
                auth_mode=mode,
                auth_ready=True,
                auth_detail=detail,
                detected_project_id=detected_project,
            )
        except DefaultCredentialsError:
            return AuthStatus(
                auth_mode="unconfigured",
                auth_ready=False,
                auth_detail=(
                    "No Google Cloud Application Default Credentials (ADC) found. Run "
                    "`gcloud auth application-default login --no-launch-browser` locally, attach a "
                    "service account on Cloud Run, or enable Demo Mode."
                ),
                detected_project_id=None,
            )
        except RefreshError as exc:
            return AuthStatus(
                auth_mode="expired",
                auth_ready=False,
                auth_detail=(
                    f"Google Cloud credentials expired or require reauthentication ({exc}). "
                    "Run `gcloud auth login --no-launch-browser` and "
                    "`gcloud auth application-default login --no-launch-browser`."
                ),
                detected_project_id=detected_project,
            )
        except GoogleAuthError as exc:
            return AuthStatus(
                auth_mode="auth_error",
                auth_ready=False,
                auth_detail=(
                    f"Google Cloud authentication failed ({exc}). "
                    "Re-authenticate with `gcloud auth application-default login --no-launch-browser`."
                ),
                detected_project_id=detected_project,
            )
        except Exception as exc:  # pragma: no cover - defensive
            return AuthStatus(
                auth_mode="error",
                auth_ready=False,
                auth_detail=f"Credential check error: {exc}",
                detected_project_id=detected_project,
            )


def describe_provider_auth(provider: AuthProvider, *, verify: bool = False) -> AuthStatus:
    """Invoke provider.describe() passing verify=verify when supported by the provider."""
    params = inspect.signature(provider.describe).parameters
    if "verify" in params:
        return provider.describe(verify=verify)  # type: ignore[call-arg]
    return provider.describe()


def create_default_auth_provider() -> AuthProvider:
    """Factory returning the configured authentication provider."""
    return ADCAuthProvider()
