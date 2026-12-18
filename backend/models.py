"""Pydantic v2 data contracts shared between backend API and frontend client."""

from __future__ import annotations

from typing import Dict, List, Literal, Optional
from pydantic import BaseModel, Field


class ModelPricingRate(BaseModel):
    """Estimated Vertex AI list pricing in USD per 1 million tokens."""

    pattern: str
    display_name: str
    family: str
    input_per_1m: float = Field(ge=0)
    output_per_1m: float = Field(ge=0)
    cached_per_1m: float = Field(ge=0)
    thoughts_per_1m: Optional[float] = Field(
        default=None,
        description="Rate for thinking/reasoning tokens; defaults to output_per_1m if null.",
    )
    notes: str = ""


class MetricStatus(BaseModel):
    """Per-metric fetch status so partial failures degrade gracefully."""

    metric: str
    status: Literal["ok", "empty", "error", "demo"]
    series_count: int = 0
    message: Optional[str] = None


class TokenPoint(BaseModel):
    """Single aligned time-bucket token observation."""

    ts: str  # ISO-8601 UTC timestamp
    model: str
    location: str
    token_type: str  # normalized: input, output, cached, thoughts, other
    raw_type: str
    count: int


class InvocationPoint(BaseModel):
    """Single aligned time-bucket model invocation observation."""

    ts: str
    model: str
    location: str
    response_code: str  # e.g. "200", "429", "500", "unknown"
    count: int


class CharacterPoint(BaseModel):
    """Single aligned time-bucket character count observation."""

    ts: str
    model: str
    location: str
    char_type: str
    count: int


class HistogramPayload(BaseModel):
    """Compact Cloud Monitoring distribution histogram for exact client-side merging."""

    count: int
    mean: float
    # Upper boundaries for each finite bucket (len == len(bucket_counts) - 1,
    # where bucket_counts[0] is underflow (-inf, bounds[0]) and last is overflow [bounds[-1], +inf)).
    bounds: List[float]
    bucket_counts: List[int]


class LatencyPoint(BaseModel):
    """Single aligned time-bucket latency distribution observation (milliseconds)."""

    ts: str
    model: str
    location: str
    histogram: HistogramPayload


class PreviousTokenTotal(BaseModel):
    """Previous-period aggregate token count by dimension for period-over-period deltas."""

    model: str
    location: str
    token_type: str
    count: int


class PreviousInvocationTotal(BaseModel):
    """Previous-period aggregate invocation count by dimension."""

    model: str
    location: str
    response_code: str
    count: int


class PreviousCharacterTotal(BaseModel):
    """Previous-period aggregate character count by dimension."""

    model: str
    location: str
    char_type: str
    count: int


class PreviousLatencyTotal(BaseModel):
    """Previous-period merged latency histogram by model & location."""

    model: str
    location: str
    histogram: HistogramPayload


class QueryMetadata(BaseModel):
    """Metadata describing the executed monitoring query and cache state."""

    project_id: str
    preset: str
    start_time: str
    end_time: str
    previous_start_time: str
    previous_end_time: str
    alignment_seconds: int
    granularity_label: str
    is_demo: bool = False
    cached: bool = False
    fetched_at: str
    cache_age_seconds: float = 0.0
    query_duration_ms: int = 0


class DashboardResponse(BaseModel):
    """Complete Vertex AI PublisherModel telemetry payload for a GCP project."""

    meta: QueryMetadata
    buckets: List[str]
    models: List[str]
    locations: List[str]
    token_types: List[str]

    token_points: List[TokenPoint]
    invocation_points: List[InvocationPoint]
    character_points: List[CharacterPoint]
    ttft_points: List[LatencyPoint]
    latency_points: List[LatencyPoint]

    previous_tokens: List[PreviousTokenTotal]
    previous_invocations: List[PreviousInvocationTotal]
    previous_characters: List[PreviousCharacterTotal]
    previous_ttft: List[PreviousLatencyTotal]
    previous_latency: List[PreviousLatencyTotal]

    pricing: Dict[str, Optional[ModelPricingRate]]
    metric_statuses: List[MetricStatus]


class HealthResponse(BaseModel):
    """Service readiness, auth status, and operator guardrail hints."""

    status: Literal["ok"]
    auth_mode: str
    auth_ready: bool
    auth_detail: str
    default_project_id: Optional[str] = None
    allowed_projects_configured: bool = False
    allowed_projects: List[str] = Field(default_factory=list)
    cache_ttl_seconds: int
