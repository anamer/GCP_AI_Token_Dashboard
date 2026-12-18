"""Concurrent Cloud Monitoring v3 client for Vertex AI PublisherModel observability."""

from __future__ import annotations

import asyncio
import datetime
import logging
import time
from collections import defaultdict
from dataclasses import dataclass
from typing import Dict, List, Optional, Tuple

from google.api_core import exceptions as gcp_exceptions
from google.auth.exceptions import DefaultCredentialsError, GoogleAuthError, RefreshError
from google.cloud import monitoring_v3

from backend.auth import AuthProvider
from backend.histograms import histogram_from_proto, merge_histograms
from backend.models import (
    CharacterPoint,
    DashboardResponse,
    HistogramPayload,
    InvocationPoint,
    LatencyPoint,
    MetricStatus,
    PreviousCharacterTotal,
    PreviousInvocationTotal,
    PreviousLatencyTotal,
    PreviousTokenTotal,
    QueryMetadata,
    TokenPoint,
)
from backend.pricing import build_pricing_map, normalize_token_type

logger = logging.getLogger(__name__)

RESOURCE_TYPE = "aiplatform.googleapis.com/PublisherModel"

METRIC_TOKEN_COUNT = "aiplatform.googleapis.com/publisher/online_serving/token_count"
METRIC_INVOCATION_COUNT = "aiplatform.googleapis.com/publisher/online_serving/model_invocation_count"
METRIC_TTFT_LATENCY = "aiplatform.googleapis.com/publisher/online_serving/first_token_latencies"
METRIC_E2E_LATENCY = "aiplatform.googleapis.com/publisher/online_serving/model_invocation_latencies"
METRIC_CHARACTER_COUNT = "aiplatform.googleapis.com/publisher/online_serving/character_count"

PRESET_DURATIONS: Dict[str, datetime.timedelta] = {
    "1h": datetime.timedelta(hours=1),
    "24h": datetime.timedelta(hours=24),
    "7d": datetime.timedelta(days=7),
    "30d": datetime.timedelta(days=30),
    "90d": datetime.timedelta(days=90),
}

GRANULARITY_MAP: Dict[str, int] = {
    "5m": 300,
    "1h": 3600,
    "6h": 21600,
    "1d": 86400,
}


class MonitoringQueryError(Exception):
    """Structured error raised when Cloud Monitoring cannot be queried."""

    def __init__(self, status_code: int, code: str, message: str, hint: Optional[str] = None):
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.hint = hint


_AUTH_ERROR_MARKERS = (
    "reauthentication is needed",
    "invalid_grant",
    "token has been expired or revoked",
    "could not automatically determine credentials",
    "refreshing access token",
    "getting metadata from plugin failed",
    "unauthenticated",
    "credentials were not found",
)


def _is_auth_error(exc: BaseException) -> bool:
    """Return True if an exception (or its causal chain) indicates a GCP authentication error."""
    seen: set[int] = set()
    curr: Optional[BaseException] = exc
    while curr is not None and id(curr) not in seen:
        seen.add(id(curr))
        if isinstance(
            curr,
            (
                DefaultCredentialsError,
                RefreshError,
                GoogleAuthError,
                gcp_exceptions.Unauthenticated,
            ),
        ):
            return True
        msg = str(curr).lower()
        if any(marker in msg for marker in _AUTH_ERROR_MARKERS):
            return True
        curr = (
            getattr(curr, "cause", None)
            or getattr(curr, "__cause__", None)
            or getattr(curr, "__context__", None)
        )
    return False


@dataclass(frozen=True)
class TimeWindow:
    preset: str
    start: datetime.datetime
    end: datetime.datetime
    prev_start: datetime.datetime
    prev_end: datetime.datetime
    alignment_seconds: int
    granularity_label: str


def _parse_iso_utc(raw: str) -> datetime.datetime:
    cleaned = raw.strip()
    if cleaned.endswith("Z"):
        cleaned = cleaned[:-1] + "+00:00"
    dt = datetime.datetime.fromisoformat(cleaned)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=datetime.timezone.utc)
    return dt.astimezone(datetime.timezone.utc)


def _format_iso_utc(dt: datetime.datetime) -> str:
    return dt.astimezone(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _floor_to_bucket(dt: datetime.datetime, alignment_seconds: int) -> datetime.datetime:
    epoch = int(dt.astimezone(datetime.timezone.utc).timestamp())
    floored = (epoch // alignment_seconds) * alignment_seconds
    return datetime.datetime.fromtimestamp(floored, tz=datetime.timezone.utc)


def _label_for_seconds(seconds: int) -> str:
    for label, secs in GRANULARITY_MAP.items():
        if secs == seconds:
            return label
    if seconds < 3600:
        return f"{seconds // 60}m"
    if seconds < 86400:
        return f"{seconds // 3600}h"
    return f"{seconds // 86400}d"


def resolve_time_window(
    preset: str = "7d",
    start_time: Optional[str] = None,
    end_time: Optional[str] = None,
    granularity: str = "auto",
) -> TimeWindow:
    """Resolve time interval, previous comparison interval, and safe alignment period."""
    now = datetime.datetime.now(datetime.timezone.utc).replace(second=0, microsecond=0)

    if preset == "custom" and start_time and end_time:
        start = _parse_iso_utc(start_time)
        end = _parse_iso_utc(end_time)
        if end <= start:
            raise ValueError("end_time must be after start_time.")
        if (end - start) > datetime.timedelta(days=180):
            raise ValueError("Custom time range cannot exceed 180 days.")
    else:
        normalized_preset = preset if preset in PRESET_DURATIONS else "7d"
        preset = normalized_preset
        end = now
        start = end - PRESET_DURATIONS[normalized_preset]

    span = end - start
    span_seconds = int(span.total_seconds())

    if granularity in GRANULARITY_MAP:
        alignment_seconds = GRANULARITY_MAP[granularity]
    else:
        if span_seconds <= 3 * 3600:
            alignment_seconds = 300
        elif span_seconds <= 48 * 3600:
            alignment_seconds = 3600
        elif span_seconds <= 14 * 86400:
            alignment_seconds = 21600
        else:
            alignment_seconds = 86400

    # Ensure no query produces excessive time-series points (> 400 buckets per series)
    while span_seconds / alignment_seconds > 400 and alignment_seconds < 86400:
        if alignment_seconds < 3600:
            alignment_seconds = 3600
        elif alignment_seconds < 21600:
            alignment_seconds = 21600
        else:
            alignment_seconds = 86400

    prev_end = start
    prev_start = start - span

    return TimeWindow(
        preset=preset,
        start=start,
        end=end,
        prev_start=prev_start,
        prev_end=prev_end,
        alignment_seconds=alignment_seconds,
        granularity_label=_label_for_seconds(alignment_seconds),
    )


def generate_bucket_grid(window: TimeWindow) -> List[str]:
    """Generate sorted ISO-8601 UTC bucket timestamps spanning [start, end]."""
    cursor = _floor_to_bucket(window.start, window.alignment_seconds)
    end_bucket = _floor_to_bucket(window.end, window.alignment_seconds)
    step = datetime.timedelta(seconds=window.alignment_seconds)
    buckets: List[str] = []
    while cursor <= end_bucket:
        buckets.append(_format_iso_utc(cursor))
        cursor += step
    return buckets


def _extract_point_time(point: object) -> datetime.datetime:
    end_time = getattr(getattr(point, "interval", None), "end_time", None)
    if isinstance(end_time, datetime.datetime):
        if end_time.tzinfo is None:
            return end_time.replace(tzinfo=datetime.timezone.utc)
        return end_time.astimezone(datetime.timezone.utc)
    # Protobuf Timestamp fallback
    seconds = getattr(end_time, "seconds", None)
    if seconds is not None:
        return datetime.datetime.fromtimestamp(int(seconds), tz=datetime.timezone.utc)
    return datetime.datetime.now(datetime.timezone.utc)


def _extract_int_value(point: object) -> int:
    val = getattr(point, "value", None)
    if val is None:
        return 0
    int_v = getattr(val, "int64_value", 0)
    if int_v:
        return int(int_v)
    double_v = getattr(val, "double_value", 0.0)
    if double_v:
        return int(round(double_v))
    return 0


class VertexMonitoringService:
    """Fetches and normalizes Vertex AI PublisherModel observability telemetry."""

    def __init__(self, auth_provider: AuthProvider) -> None:
        self._auth_provider = auth_provider

    def _list_series_with_quota_fallback(
        self,
        project_id: str,
        metric_type: str,
        interval: monitoring_v3.TimeInterval,
        aggregation: monitoring_v3.Aggregation,
    ) -> list:
        """Query Cloud Monitoring, trying project quota header first and falling back cleanly."""
        metric_filter = (
            f'metric.type = "{metric_type}" '
            f'AND resource.type = "{RESOURCE_TYPE}"'
        )
        request = {
            "name": f"projects/{project_id}",
            "filter": metric_filter,
            "interval": interval,
            "view": monitoring_v3.ListTimeSeriesRequest.TimeSeriesView.FULL,
            "aggregation": aggregation,
        }

        try:
            client = self._auth_provider.get_monitoring_client(quota_project_id=project_id)
            return list(client.list_time_series(request=request))
        except gcp_exceptions.PermissionDenied as exc:
            err_text = str(exc).lower()
            # If user/SA lacks serviceusage.services.use on target project, retry without quota override.
            if "serviceusage" in err_text or "quota" in err_text or "user_project" in err_text:
                logger.info(
                    "Quota project override denied for %s; retrying with default ADC quota project.",
                    project_id,
                )
                fallback_client = self._auth_provider.get_monitoring_client(quota_project_id=None)
                return list(fallback_client.list_time_series(request=request))
            raise

    def _fetch_token_count(
        self, project_id: str, window: TimeWindow
    ) -> Tuple[List[TokenPoint], List[PreviousTokenTotal], MetricStatus]:
        interval = monitoring_v3.TimeInterval(
            start_time=window.prev_start,
            end_time=window.end,
        )
        aggregation = monitoring_v3.Aggregation(
            alignment_period={"seconds": window.alignment_seconds},
            per_series_aligner=monitoring_v3.Aggregation.Aligner.ALIGN_SUM,
            cross_series_reducer=monitoring_v3.Aggregation.Reducer.REDUCE_SUM,
            group_by_fields=[
                "resource.label.model_user_id",
                "resource.label.location",
                "metric.label.type",
            ],
        )
        series_list = self._list_series_with_quota_fallback(
            project_id, METRIC_TOKEN_COUNT, interval, aggregation
        )

        current_agg: Dict[Tuple[str, str, str, str, str], int] = defaultdict(int)
        prev_agg: Dict[Tuple[str, str, str], int] = defaultdict(int)

        for series in series_list:
            model = series.resource.labels.get("model_user_id", "unknown") or "unknown"
            location = series.resource.labels.get("location", "unknown") or "unknown"
            raw_type = series.metric.labels.get("type", "unknown") or "unknown"
            norm_type = normalize_token_type(raw_type)
            for pt in series.points:
                count = _extract_int_value(pt)
                if count <= 0:
                    continue
                pt_time = _extract_point_time(pt)
                if pt_time < window.start:
                    prev_agg[(model, location, norm_type)] += count
                else:
                    bucket_ts = _format_iso_utc(_floor_to_bucket(pt_time, window.alignment_seconds))
                    current_agg[(bucket_ts, model, location, norm_type, raw_type)] += count

        points = [
            TokenPoint(
                ts=ts,
                model=model,
                location=loc,
                token_type=norm_type,
                raw_type=raw_type,
                count=cnt,
            )
            for (ts, model, loc, norm_type, raw_type), cnt in sorted(current_agg.items())
        ]
        prev_totals = [
            PreviousTokenTotal(model=model, location=loc, token_type=tt, count=cnt)
            for (model, loc, tt), cnt in sorted(prev_agg.items())
        ]
        status = MetricStatus(
            metric="token_count",
            status="ok" if points else "empty",
            series_count=len(series_list),
            message=None if points else "No Vertex AI token consumption recorded in this window.",
        )
        return points, prev_totals, status

    def _fetch_invocations(
        self, project_id: str, window: TimeWindow
    ) -> Tuple[List[InvocationPoint], List[PreviousInvocationTotal], MetricStatus]:
        interval = monitoring_v3.TimeInterval(
            start_time=window.prev_start,
            end_time=window.end,
        )
        aggregation = monitoring_v3.Aggregation(
            alignment_period={"seconds": window.alignment_seconds},
            per_series_aligner=monitoring_v3.Aggregation.Aligner.ALIGN_SUM,
            cross_series_reducer=monitoring_v3.Aggregation.Reducer.REDUCE_SUM,
            group_by_fields=[
                "resource.label.model_user_id",
                "resource.label.location",
                "metric.label.response_code",
            ],
        )
        try:
            series_list = self._list_series_with_quota_fallback(
                project_id, METRIC_INVOCATION_COUNT, interval, aggregation
            )
        except gcp_exceptions.InvalidArgument:
            # Fallback if response_code label is absent on this project's descriptor
            fallback_agg = monitoring_v3.Aggregation(
                alignment_period={"seconds": window.alignment_seconds},
                per_series_aligner=monitoring_v3.Aggregation.Aligner.ALIGN_SUM,
                cross_series_reducer=monitoring_v3.Aggregation.Reducer.REDUCE_SUM,
                group_by_fields=[
                    "resource.label.model_user_id",
                    "resource.label.location",
                ],
            )
            series_list = self._list_series_with_quota_fallback(
                project_id, METRIC_INVOCATION_COUNT, interval, fallback_agg
            )

        current_agg: Dict[Tuple[str, str, str, str], int] = defaultdict(int)
        prev_agg: Dict[Tuple[str, str, str], int] = defaultdict(int)

        for series in series_list:
            model = series.resource.labels.get("model_user_id", "unknown") or "unknown"
            location = series.resource.labels.get("location", "unknown") or "unknown"
            code = str(series.metric.labels.get("response_code", "") or "200")
            for pt in series.points:
                count = _extract_int_value(pt)
                if count <= 0:
                    continue
                pt_time = _extract_point_time(pt)
                if pt_time < window.start:
                    prev_agg[(model, location, code)] += count
                else:
                    bucket_ts = _format_iso_utc(_floor_to_bucket(pt_time, window.alignment_seconds))
                    current_agg[(bucket_ts, model, location, code)] += count

        points = [
            InvocationPoint(
                ts=ts, model=model, location=loc, response_code=code, count=cnt
            )
            for (ts, model, loc, code), cnt in sorted(current_agg.items())
        ]
        prev_totals = [
            PreviousInvocationTotal(model=model, location=loc, response_code=code, count=cnt)
            for (model, loc, code), cnt in sorted(prev_agg.items())
        ]
        status = MetricStatus(
            metric="model_invocation_count",
            status="ok" if points else "empty",
            series_count=len(series_list),
        )
        return points, prev_totals, status

    def _fetch_characters(
        self, project_id: str, window: TimeWindow
    ) -> Tuple[List[CharacterPoint], List[PreviousCharacterTotal], MetricStatus]:
        interval = monitoring_v3.TimeInterval(
            start_time=window.prev_start,
            end_time=window.end,
        )
        aggregation = monitoring_v3.Aggregation(
            alignment_period={"seconds": window.alignment_seconds},
            per_series_aligner=monitoring_v3.Aggregation.Aligner.ALIGN_SUM,
            cross_series_reducer=monitoring_v3.Aggregation.Reducer.REDUCE_SUM,
            group_by_fields=[
                "resource.label.model_user_id",
                "resource.label.location",
                "metric.label.type",
            ],
        )
        try:
            series_list = self._list_series_with_quota_fallback(
                project_id, METRIC_CHARACTER_COUNT, interval, aggregation
            )
        except gcp_exceptions.InvalidArgument:
            fallback_agg = monitoring_v3.Aggregation(
                alignment_period={"seconds": window.alignment_seconds},
                per_series_aligner=monitoring_v3.Aggregation.Aligner.ALIGN_SUM,
                cross_series_reducer=monitoring_v3.Aggregation.Reducer.REDUCE_SUM,
                group_by_fields=[
                    "resource.label.model_user_id",
                    "resource.label.location",
                ],
            )
            series_list = self._list_series_with_quota_fallback(
                project_id, METRIC_CHARACTER_COUNT, interval, fallback_agg
            )

        current_agg: Dict[Tuple[str, str, str, str], int] = defaultdict(int)
        prev_agg: Dict[Tuple[str, str, str], int] = defaultdict(int)

        for series in series_list:
            model = series.resource.labels.get("model_user_id", "unknown") or "unknown"
            location = series.resource.labels.get("location", "unknown") or "unknown"
            char_type = normalize_token_type(series.metric.labels.get("type", "input") or "input")
            for pt in series.points:
                count = _extract_int_value(pt)
                if count <= 0:
                    continue
                pt_time = _extract_point_time(pt)
                if pt_time < window.start:
                    prev_agg[(model, location, char_type)] += count
                else:
                    bucket_ts = _format_iso_utc(_floor_to_bucket(pt_time, window.alignment_seconds))
                    current_agg[(bucket_ts, model, location, char_type)] += count

        points = [
            CharacterPoint(
                ts=ts, model=model, location=loc, char_type=ct, count=cnt
            )
            for (ts, model, loc, ct), cnt in sorted(current_agg.items())
        ]
        prev_totals = [
            PreviousCharacterTotal(model=model, location=loc, char_type=ct, count=cnt)
            for (model, loc, ct), cnt in sorted(prev_agg.items())
        ]
        status = MetricStatus(
            metric="character_count",
            status="ok" if points else "empty",
            series_count=len(series_list),
            message=None if points else "No character_count data recorded for these models.",
        )
        return points, prev_totals, status

    def _fetch_latency_distribution(
        self,
        project_id: str,
        window: TimeWindow,
        metric_type: str,
        short_name: str,
    ) -> Tuple[List[LatencyPoint], List[PreviousLatencyTotal], MetricStatus]:
        interval = monitoring_v3.TimeInterval(
            start_time=window.prev_start,
            end_time=window.end,
        )
        aggregation = monitoring_v3.Aggregation(
            alignment_period={"seconds": window.alignment_seconds},
            per_series_aligner=monitoring_v3.Aggregation.Aligner.ALIGN_DELTA,
            cross_series_reducer=monitoring_v3.Aggregation.Reducer.REDUCE_SUM,
            group_by_fields=[
                "resource.label.model_user_id",
                "resource.label.location",
            ],
        )
        series_list = self._list_series_with_quota_fallback(
            project_id, metric_type, interval, aggregation
        )

        current_buckets: Dict[Tuple[str, str, str], List[HistogramPayload]] = defaultdict(list)
        prev_buckets: Dict[Tuple[str, str], List[HistogramPayload]] = defaultdict(list)

        for series in series_list:
            model = series.resource.labels.get("model_user_id", "unknown") or "unknown"
            location = series.resource.labels.get("location", "unknown") or "unknown"
            for pt in series.points:
                dist = getattr(getattr(pt, "value", None), "distribution_value", None)
                hist = histogram_from_proto(dist) if dist is not None else None
                if hist is None:
                    continue
                pt_time = _extract_point_time(pt)
                if pt_time < window.start:
                    prev_buckets[(model, location)].append(hist)
                else:
                    bucket_ts = _format_iso_utc(_floor_to_bucket(pt_time, window.alignment_seconds))
                    current_buckets[(bucket_ts, model, location)].append(hist)

        points: List[LatencyPoint] = []
        for (ts, model, loc), hists in sorted(current_buckets.items()):
            merged = merge_histograms(hists)
            if merged is not None:
                points.append(
                    LatencyPoint(ts=ts, model=model, location=loc, histogram=merged)
                )

        prev_totals: List[PreviousLatencyTotal] = []
        for (model, loc), hists in sorted(prev_buckets.items()):
            merged = merge_histograms(hists)
            if merged is not None:
                prev_totals.append(
                    PreviousLatencyTotal(model=model, location=loc, histogram=merged)
                )

        status = MetricStatus(
            metric=short_name,
            status="ok" if points else "empty",
            series_count=len(series_list),
        )
        return points, prev_totals, status

    async def fetch_dashboard(
        self,
        project_id: str,
        window: TimeWindow,
    ) -> DashboardResponse:
        """Fetch all 5 Vertex AI PublisherModel metrics in parallel and assemble DashboardResponse."""
        t0 = time.perf_counter()

        async def _safe_secondary(coro, metric_name: str):
            try:
                return await coro
            except (
                DefaultCredentialsError,
                RefreshError,
                GoogleAuthError,
                gcp_exceptions.Unauthenticated,
                gcp_exceptions.PermissionDenied,
                gcp_exceptions.NotFound,
            ):
                raise
            except Exception as exc:
                if _is_auth_error(exc):
                    raise
                logger.warning("Secondary metric %s failed for %s: %s", metric_name, project_id, exc)
                return [], [], MetricStatus(
                    metric=metric_name,
                    status="error",
                    series_count=0,
                    message=str(exc),
                )

        try:
            token_task = asyncio.to_thread(self._fetch_token_count, project_id, window)
            inv_task = _safe_secondary(
                asyncio.to_thread(self._fetch_invocations, project_id, window),
                "model_invocation_count",
            )
            char_task = _safe_secondary(
                asyncio.to_thread(self._fetch_characters, project_id, window),
                "character_count",
            )
            ttft_task = _safe_secondary(
                asyncio.to_thread(
                    self._fetch_latency_distribution,
                    project_id,
                    window,
                    METRIC_TTFT_LATENCY,
                    "first_token_latencies",
                ),
                "first_token_latencies",
            )
            e2e_task = _safe_secondary(
                asyncio.to_thread(
                    self._fetch_latency_distribution,
                    project_id,
                    window,
                    METRIC_E2E_LATENCY,
                    "model_invocation_latencies",
                ),
                "model_invocation_latencies",
            )

            (
                (token_points, prev_tokens, token_status),
                (inv_points, prev_inv, inv_status),
                (char_points, prev_char, char_status),
                (ttft_points, prev_ttft, ttft_status),
                (e2e_points, prev_e2e, e2e_status),
            ) = await asyncio.gather(token_task, inv_task, char_task, ttft_task, e2e_task)

        except DefaultCredentialsError as exc:
            raise MonitoringQueryError(
                status_code=401,
                code="ADC_NOT_FOUND",
                message="Google Cloud Application Default Credentials (ADC) are not configured.",
                hint=(
                    "Run `gcloud auth login --no-launch-browser` and "
                    "`gcloud auth application-default login --no-launch-browser` locally "
                    "(or attach a Service Account with `roles/monitoring.viewer` on Cloud Run)."
                ),
            ) from exc
        except (RefreshError, GoogleAuthError, gcp_exceptions.Unauthenticated) as exc:
            raise MonitoringQueryError(
                status_code=401,
                code="UNAUTHENTICATED",
                message="Google Cloud credentials expired, revoked, or require reauthentication.",
                hint=(
                    "Refresh your local session with `gcloud auth login --no-launch-browser` and "
                    "`gcloud auth application-default login --no-launch-browser`, then retry."
                ),
            ) from exc
        except gcp_exceptions.PermissionDenied as exc:
            raise MonitoringQueryError(
                status_code=403,
                code="PERMISSION_DENIED",
                message=f"Access denied querying Cloud Monitoring on project '{project_id}'.",
                hint=(
                    "Ensure your account or Cloud Run service account has the "
                    "`roles/monitoring.viewer` IAM role and that the Cloud Monitoring API "
                    "(`monitoring.googleapis.com`) is enabled."
                ),
            ) from exc
        except gcp_exceptions.NotFound as exc:
            raise MonitoringQueryError(
                status_code=404,
                code="PROJECT_NOT_FOUND",
                message=f"GCP project '{project_id}' was not found or is inaccessible.",
                hint="Verify the Project ID spelling and check that Cloud Monitoring is initialized.",
            ) from exc
        except (gcp_exceptions.GoogleAPICallError, gcp_exceptions.RetryError) as exc:
            if _is_auth_error(exc):
                raise MonitoringQueryError(
                    status_code=401,
                    code="UNAUTHENTICATED",
                    message="Google Cloud credentials expired, revoked, or require reauthentication.",
                    hint=(
                        "Refresh your local session with `gcloud auth login --no-launch-browser` and "
                        "`gcloud auth application-default login --no-launch-browser`, then retry."
                    ),
                ) from exc
            raise MonitoringQueryError(
                status_code=502,
                code="GCP_API_ERROR",
                message=f"Cloud Monitoring API returned an error: {getattr(exc, 'message', None) or str(exc)}",
                hint="Retry shortly or verify Cloud Monitoring quotas and authentication for this project.",
            ) from exc

        all_models = sorted(
            {
                *(p.model for p in token_points),
                *(p.model for p in inv_points),
                *(p.model for p in char_points),
                *(p.model for p in ttft_points),
                *(p.model for p in e2e_points),
                *(p.model for p in prev_tokens),
            }
        )
        all_locations = sorted(
            {
                *(p.location for p in token_points),
                *(p.location for p in inv_points),
                *(p.location for p in char_points),
                *(p.location for p in ttft_points),
                *(p.location for p in e2e_points),
                *(p.location for p in prev_tokens),
            }
        )
        all_token_types = sorted(
            {*(p.token_type for p in token_points), *(p.token_type for p in prev_tokens)}
        )

        # Merge canonical bucket grid with any observed bucket timestamps
        bucket_set = set(generate_bucket_grid(window))
        for pt in token_points:
            bucket_set.add(pt.ts)
        for pt in inv_points:
            bucket_set.add(pt.ts)
        for pt in char_points:
            bucket_set.add(pt.ts)
        for pt in ttft_points:
            bucket_set.add(pt.ts)
        for pt in e2e_points:
            bucket_set.add(pt.ts)

        duration_ms = int((time.perf_counter() - t0) * 1000)

        return DashboardResponse(
            meta=QueryMetadata(
                project_id=project_id,
                preset=window.preset,
                start_time=_format_iso_utc(window.start),
                end_time=_format_iso_utc(window.end),
                previous_start_time=_format_iso_utc(window.prev_start),
                previous_end_time=_format_iso_utc(window.prev_end),
                alignment_seconds=window.alignment_seconds,
                granularity_label=window.granularity_label,
                is_demo=False,
                cached=False,
                fetched_at=_format_iso_utc(datetime.datetime.now(datetime.timezone.utc)),
                cache_age_seconds=0.0,
                query_duration_ms=duration_ms,
            ),
            buckets=sorted(bucket_set),
            models=all_models,
            locations=all_locations,
            token_types=all_token_types,
            token_points=token_points,
            invocation_points=inv_points,
            character_points=char_points,
            ttft_points=ttft_points,
            latency_points=e2e_points,
            previous_tokens=prev_tokens,
            previous_invocations=prev_inv,
            previous_characters=prev_char,
            previous_ttft=prev_ttft,
            previous_latency=prev_e2e,
            pricing=build_pricing_map(all_models),
            metric_statuses=[token_status, inv_status, ttft_status, e2e_status, char_status],
        )
