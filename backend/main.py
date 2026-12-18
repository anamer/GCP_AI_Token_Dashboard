"""FastAPI entrypoint for the GCP AI Token Consumption & Observability Dashboard."""

from __future__ import annotations

import asyncio
import inspect
import logging
from pathlib import Path
from typing import List, Optional

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from backend.auth import AuthProvider, create_default_auth_provider, describe_provider_auth
from backend.cache import TTLCache
from backend.config import get_settings
from backend.demo_data import generate_demo_dashboard
from backend.models import DashboardResponse, HealthResponse, ModelPricingRate
from backend.monitoring_client import (
    MonitoringQueryError,
    VertexMonitoringService,
    resolve_time_window,
)
from backend.pricing import get_full_catalog

logger = logging.getLogger(__name__)


def create_app(auth_provider: Optional[AuthProvider] = None) -> FastAPI:
    """Create and configure the FastAPI application instance."""
    settings = get_settings()
    logging.basicConfig(
        level=getattr(logging, settings.log_level.upper(), logging.INFO),
        format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
    )

    provider = auth_provider or create_default_auth_provider()
    monitoring_service = VertexMonitoringService(provider)
    cache: TTLCache[DashboardResponse] = TTLCache(ttl_seconds=settings.cache_ttl_seconds)

    fastapi_kwargs = {
        "title": "Vertex AI Token & Observability Dashboard",
        "version": "1.0.0",
        "description": "GCP Vertex AI PublisherModel token consumption, cost estimation, and latency observability.",
    }
    if "telemetry" in inspect.signature(FastAPI.__init__).parameters:
        fastapi_kwargs["telemetry"] = {
            "tracing": False,
            "metrics": False,
            "logs": False,
        }

    app = FastAPI(**fastapi_kwargs)

    # Allow local Vite dev server during development; same-origin in Cloud Run.
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[
            "http://localhost:5173",
            "http://127.0.0.1:5173",
            "http://localhost:8000",
            "http://127.0.0.1:8000",
        ],
        allow_credentials=False,
        allow_methods=["GET"],
        allow_headers=["*"],
    )

    @app.get("/api/health", response_model=HealthResponse)
    async def health(
        verify: bool = Query(
            False,
            description="Actively verify GCP credential validity/refreshability",
        ),
    ) -> HealthResponse:
        cfg = get_settings()
        if verify:
            auth_status = await asyncio.to_thread(describe_provider_auth, provider, verify=True)
        else:
            auth_status = describe_provider_auth(provider, verify=False)
        default_proj = cfg.default_project_id or auth_status.detected_project_id
        allowed = cfg.allowed_projects
        return HealthResponse(
            status="ok",
            auth_mode=auth_status.auth_mode,
            auth_ready=auth_status.auth_ready,
            auth_detail=auth_status.auth_detail,
            default_project_id=default_proj,
            allowed_projects_configured=bool(allowed),
            allowed_projects=allowed,
            cache_ttl_seconds=cfg.cache_ttl_seconds,
        )

    @app.get("/api/pricing", response_model=List[ModelPricingRate])
    async def pricing_catalog() -> List[ModelPricingRate]:
        return get_full_catalog()

    @app.get("/api/dashboard", response_model=DashboardResponse)
    async def get_dashboard(
        project_id: str = Query(..., description="Target GCP Project ID"),
        preset: str = Query("7d", description="1h | 24h | 7d | 30d | 90d | custom"),
        start_time: Optional[str] = Query(None, description="ISO-8601 UTC start for custom preset"),
        end_time: Optional[str] = Query(None, description="ISO-8601 UTC end for custom preset"),
        granularity: str = Query("auto", description="auto | 5m | 1h | 6h | 1d"),
        demo: bool = Query(False, description="Return deterministic demo telemetry"),
        force_refresh: bool = Query(False, description="Bypass backend TTL cache"),
    ) -> DashboardResponse:
        cfg = get_settings()

        try:
            validated_project = cfg.validate_project_id(project_id, allow_demo=demo)
        except ValueError as exc:
            raise HTTPException(
                status_code=400,
                detail={"code": "INVALID_PROJECT_ID", "message": str(exc)},
            ) from exc
        except PermissionError as exc:
            raise HTTPException(
                status_code=403,
                detail={
                    "code": "PROJECT_NOT_ALLOWED",
                    "message": str(exc),
                    "hint": "Ask your administrator to add this project to ALLOWED_PROJECTS.",
                },
            ) from exc

        try:
            window = resolve_time_window(
                preset=preset,
                start_time=start_time,
                end_time=end_time,
                granularity=granularity,
            )
        except ValueError as exc:
            raise HTTPException(
                status_code=400,
                detail={"code": "INVALID_TIME_RANGE", "message": str(exc)},
            ) from exc

        if demo:
            return generate_demo_dashboard(validated_project, window)

        cache_key = (
            f"{validated_project}:{window.preset}:{window.alignment_seconds}:"
            f"{start_time or ''}:{end_time or ''}"
        )
        if not force_refresh:
            hit = cache.get(cache_key)
            if hit is not None:
                cached_payload, age_seconds = hit
                return cached_payload.model_copy(
                    update={
                        "meta": cached_payload.meta.model_copy(
                            update={
                                "cached": True,
                                "cache_age_seconds": round(age_seconds, 1),
                            }
                        )
                    }
                )

        try:
            response = await monitoring_service.fetch_dashboard(validated_project, window)
        except MonitoringQueryError as exc:
            return JSONResponse(
                status_code=exc.status_code,
                content={
                    "detail": {
                        "code": exc.code,
                        "message": exc.message,
                        "hint": exc.hint,
                    }
                },
            )
        except Exception:
            logger.exception("Unhandled error querying Cloud Monitoring for %s", validated_project)
            auth_status = await asyncio.to_thread(describe_provider_auth, provider, verify=True)
            auth_check = {
                "auth_mode": auth_status.auth_mode,
                "auth_ready": auth_status.auth_ready,
                "auth_detail": auth_status.auth_detail,
            }
            if not auth_status.auth_ready:
                err_code = "ADC_NOT_FOUND" if auth_status.auth_mode == "unconfigured" else "UNAUTHENTICATED"
                return JSONResponse(
                    status_code=401,
                    content={
                        "detail": {
                            "code": err_code,
                            "message": "Google Cloud authentication check failed while querying Cloud Monitoring.",
                            "hint": auth_status.auth_detail,
                            "auth_check": auth_check,
                        }
                    },
                )
            return JSONResponse(
                status_code=500,
                content={
                    "detail": {
                        "code": "INTERNAL_SERVER_ERROR",
                        "message": "Request failed with HTTP 500 while querying Cloud Monitoring.",
                        "hint": (
                            "Verify that your Google Cloud credentials are valid, your identity has "
                            "`roles/monitoring.viewer` on this project, and `monitoring.googleapis.com` "
                            "is enabled. Run the authentication commands below to refresh your session."
                        ),
                        "auth_check": auth_check,
                    }
                },
            )

        cache.set(cache_key, response)
        return response

    # Mount built Vite static assets in production / Cloud Run
    dist_dir: Path = settings.resolved_frontend_dist
    assets_dir = dist_dir / "assets"
    if assets_dir.is_dir():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    async def serve_spa(full_path: str):
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="API endpoint not found.")
        index_html = dist_dir / "index.html"
        if index_html.is_file():
            # Serve exact static file (e.g. favicon.svg) if it exists within dist_dir
            candidate = (dist_dir / full_path).resolve()
            if full_path and candidate.is_file() and dist_dir in candidate.parents:
                return FileResponse(str(candidate))
            return FileResponse(str(index_html))
        return JSONResponse(
            status_code=200,
            content={
                "service": "Vertex AI Token & Observability Dashboard API",
                "status": "running",
                "note": "Frontend build not found at frontend/dist. Run `npm run dev` in frontend/ or `npm run build`.",
            },
        )

    return app


app = create_app()
