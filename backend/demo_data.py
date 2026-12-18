"""Deterministic synthetic Vertex AI telemetry generator for Demo Mode."""

from __future__ import annotations

import datetime
import hashlib
import math
import random
from collections import defaultdict
from typing import Dict, List, Tuple

from backend.histograms import merge_histograms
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
from backend.monitoring_client import TimeWindow, _format_iso_utc, generate_bucket_grid
from backend.pricing import build_pricing_map

# Realistic exponential-like millisecond bounds for latency histograms
TTFT_BOUNDS: List[float] = [
    50.0, 100.0, 175.0, 250.0, 350.0, 500.0, 750.0, 1000.0, 1500.0, 2250.0, 3500.0, 5000.0
]
E2E_BOUNDS: List[float] = [
    150.0, 300.0, 500.0, 800.0, 1200.0, 1800.0, 2600.0, 4000.0, 6000.0, 9000.0, 14000.0, 22000.0
]

DEMO_PROFILES = [
    {
        "model": "gemini-4-argon",
        "locations": [("global", 0.62), ("us-central1", 0.25), ("europe-west4", 0.13)],
        "req_per_hour": 190,
        "avg_input": 2650,
        "avg_output": 620,
        "cached_ratio": 0.34,
        "thoughts_ratio": 0.42,
        "ttft_ms": 480.0,
        "e2e_ms": 3400.0,
        "rate_429": 0.012,
        "rate_500": 0.002,
        "has_chars": False,
        "growth": 1.18,
    },
    {
        "model": "gemini-4-neon",
        "locations": [("global", 0.55), ("us-central1", 0.30), ("asia-northeast1", 0.15)],
        "req_per_hour": 460,
        "avg_input": 1750,
        "avg_output": 410,
        "cached_ratio": 0.41,
        "thoughts_ratio": 0.24,
        "ttft_ms": 290.0,
        "e2e_ms": 1750.0,
        "rate_429": 0.006,
        "rate_500": 0.001,
        "has_chars": False,
        "growth": 1.26,
    },
    {
        "model": "gemini-2.5-pro",
        "locations": [("us-central1", 0.58), ("europe-west4", 0.28), ("us-east4", 0.14)],
        "req_per_hour": 310,
        "avg_input": 4100,
        "avg_output": 820,
        "cached_ratio": 0.48,
        "thoughts_ratio": 0.31,
        "ttft_ms": 620.0,
        "e2e_ms": 4600.0,
        "rate_429": 0.009,
        "rate_500": 0.002,
        "has_chars": True,
        "growth": 0.94,
    },
    {
        "model": "gemini-2.5-flash",
        "locations": [("us-central1", 0.45), ("global", 0.35), ("europe-west4", 0.20)],
        "req_per_hour": 1420,
        "avg_input": 920,
        "avg_output": 240,
        "cached_ratio": 0.28,
        "thoughts_ratio": 0.08,
        "ttft_ms": 165.0,
        "e2e_ms": 840.0,
        "rate_429": 0.004,
        "rate_500": 0.001,
        "has_chars": True,
        "growth": 1.11,
    },
    {
        "model": "claude-sonnet-5-5",
        "locations": [("us-east5", 0.65), ("europe-west1", 0.35)],
        "req_per_hour": 145,
        "avg_input": 3100,
        "avg_output": 760,
        "cached_ratio": 0.22,
        "thoughts_ratio": 0.15,
        "ttft_ms": 540.0,
        "e2e_ms": 3850.0,
        "rate_429": 0.015,
        "rate_500": 0.003,
        "has_chars": False,
        "growth": 1.07,
    },
    {
        "model": "text-embedding-005",
        "locations": [("us-central1", 0.72), ("europe-west4", 0.28)],
        "req_per_hour": 980,
        "avg_input": 380,
        "avg_output": 0,
        "cached_ratio": 0.0,
        "thoughts_ratio": 0.0,
        "ttft_ms": 65.0,
        "e2e_ms": 110.0,
        "rate_429": 0.001,
        "rate_500": 0.0005,
        "has_chars": True,
        "growth": 1.03,
    },
]


def _synthesize_histogram(
    rng: random.Random,
    bounds: List[float],
    median_ms: float,
    sample_count: int,
) -> HistogramPayload:
    """Create a realistic log-normal latency distribution histogram."""
    counts = [0] * (len(bounds) + 1)
    if sample_count <= 0:
        return HistogramPayload(count=0, mean=0.0, bounds=bounds, bucket_counts=counts)

    # Approximate log-normal bucket weights analytically for speed & smoothness
    mu = math.log(max(median_ms, 10.0))
    sigma = 0.48
    cdf_prev = 0.0
    weights: List[float] = []

    def _lognorm_cdf(x: float) -> float:
        if x <= 0:
            return 0.0
        z = (math.log(x) - mu) / (sigma * math.sqrt(2.0))
        return 0.5 * (1.0 + math.erf(z))

    for upper in bounds:
        cdf_curr = _lognorm_cdf(upper)
        w = max(0.0, cdf_curr - cdf_prev)
        weights.append(w * rng.uniform(0.88, 1.14))
        cdf_prev = cdf_curr
    weights.append(max(0.0005, 1.0 - cdf_prev) * rng.uniform(0.85, 1.2))

    total_w = sum(weights) or 1.0
    assigned = 0
    for i, w in enumerate(weights):
        c = int(round((w / total_w) * sample_count))
        counts[i] = c
        assigned += c

    diff = sample_count - assigned
    peak_idx = max(range(len(weights)), key=lambda idx: weights[idx])
    counts[peak_idx] = max(0, counts[peak_idx] + diff)

    # Compute realistic sample mean from buckets
    mean_sum = 0.0
    for i, c in enumerate(counts):
        if i == 0:
            mid = bounds[0] * 0.65
        elif i >= len(bounds):
            mid = bounds[-1] * 1.22
        else:
            mid = (bounds[i - 1] + bounds[i]) * 0.5
        mean_sum += c * mid

    mean_val = mean_sum / max(sum(counts), 1)
    return HistogramPayload(
        count=sum(counts),
        mean=round(mean_val, 2),
        bounds=list(bounds),
        bucket_counts=counts,
    )


def generate_demo_dashboard(project_id: str, window: TimeWindow) -> DashboardResponse:
    """Build deterministic, rich demo telemetry matching the live DashboardResponse schema."""
    seed_str = f"{project_id}:{window.preset}:{window.alignment_seconds}"
    seed_int = int(hashlib.sha256(seed_str.encode()).hexdigest()[:12], 16)
    rng = random.Random(seed_int)

    buckets = generate_bucket_grid(window)
    hours_per_bucket = window.alignment_seconds / 3600.0

    token_points: List[TokenPoint] = []
    inv_points: List[InvocationPoint] = []
    char_points: List[CharacterPoint] = []
    ttft_points: List[LatencyPoint] = []
    latency_points: List[LatencyPoint] = []

    prev_tokens_acc: Dict[Tuple[str, str, str], int] = defaultdict(int)
    prev_inv_acc: Dict[Tuple[str, str, str], int] = defaultdict(int)
    prev_char_acc: Dict[Tuple[str, str, str], int] = defaultdict(int)
    prev_ttft_acc: Dict[Tuple[str, str], List[HistogramPayload]] = defaultdict(list)
    prev_e2e_acc: Dict[Tuple[str, str], List[HistogramPayload]] = defaultdict(list)

    num_buckets = max(len(buckets), 1)

    for b_idx, ts in enumerate(buckets):
        # Diurnal business-hours wave + gentle upward trend + occasional realistic traffic burst
        dt = datetime.datetime.fromisoformat(ts.replace("Z", "+00:00"))
        hour_wave = 0.72 + 0.42 * math.sin(((dt.hour - 7) / 24.0) * 2.0 * math.pi)
        weekday_mult = 0.76 if dt.weekday() >= 5 else 1.08
        trend_mult = 0.92 + 0.16 * (b_idx / num_buckets)
        spike_mult = 1.48 if (b_idx == int(num_buckets * 0.68) or b_idx == int(num_buckets * 0.25)) else 1.0
        global_wave = hour_wave * weekday_mult * trend_mult * spike_mult

        for prof in DEMO_PROFILES:
            model = str(prof["model"])
            growth = float(prof["growth"])
            for loc, loc_share in prof["locations"]:
                # Current bucket requests
                base_reqs = float(prof["req_per_hour"]) * hours_per_bucket * loc_share * global_wave
                reqs = max(1, int(round(base_reqs * rng.uniform(0.86, 1.16))))

                # Response code split (higher 429 during traffic bursts)
                r429_rate = float(prof["rate_429"]) * (2.6 if spike_mult > 1.2 else 1.0)
                r500_rate = float(prof["rate_500"])
                n_429 = int(round(reqs * r429_rate * rng.uniform(0.5, 1.5)))
                n_500 = int(round(reqs * r500_rate * rng.uniform(0.3, 1.6)))
                n_400 = int(round(reqs * 0.0025 * rng.uniform(0.4, 1.5)))
                n_200 = max(1, reqs - n_429 - n_500 - n_400)

                inv_points.append(InvocationPoint(ts=ts, model=model, location=loc, response_code="200", count=n_200))
                if n_429 > 0:
                    inv_points.append(InvocationPoint(ts=ts, model=model, location=loc, response_code="429", count=n_429))
                if n_400 > 0:
                    inv_points.append(InvocationPoint(ts=ts, model=model, location=loc, response_code="400", count=n_400))
                if n_500 > 0:
                    inv_points.append(InvocationPoint(ts=ts, model=model, location=loc, response_code="500", count=n_500))

                # Tokens
                total_input = int(round(n_200 * float(prof["avg_input"]) * rng.uniform(0.9, 1.12)))
                cached_tok = int(round(total_input * float(prof["cached_ratio"]) * rng.uniform(0.85, 1.15)))
                billable_input = max(0, total_input - cached_tok)
                output_tok = int(round(n_200 * float(prof["avg_output"]) * rng.uniform(0.88, 1.15)))
                thoughts_tok = int(round(output_tok * float(prof["thoughts_ratio"]) * rng.uniform(0.8, 1.2)))

                if billable_input > 0:
                    token_points.append(
                        TokenPoint(ts=ts, model=model, location=loc, token_type="input", raw_type="input", count=billable_input)
                    )
                if cached_tok > 0:
                    token_points.append(
                        TokenPoint(ts=ts, model=model, location=loc, token_type="cached", raw_type="cached_input", count=cached_tok)
                    )
                if output_tok > 0:
                    token_points.append(
                        TokenPoint(ts=ts, model=model, location=loc, token_type="output", raw_type="output", count=output_tok)
                    )
                if thoughts_tok > 0:
                    token_points.append(
                        TokenPoint(ts=ts, model=model, location=loc, token_type="thoughts", raw_type="thoughts", count=thoughts_tok)
                    )

                # Characters (~4 chars/token for models emitting character_count)
                if prof["has_chars"]:
                    in_chars = int(round((billable_input + cached_tok) * rng.uniform(3.7, 4.2)))
                    out_chars = int(round(output_tok * rng.uniform(3.8, 4.3)))
                    if in_chars > 0:
                        char_points.append(CharacterPoint(ts=ts, model=model, location=loc, char_type="input", count=in_chars))
                    if out_chars > 0:
                        char_points.append(CharacterPoint(ts=ts, model=model, location=loc, char_type="output", count=out_chars))

                # Regional latency variation
                loc_lat_mult = 1.0 if loc in ("global", "us-central1") else 1.14 if "europe" in loc else 1.19
                burst_lat_mult = 1.24 if spike_mult > 1.2 else 1.0

                ttft_hist = _synthesize_histogram(
                    rng, TTFT_BOUNDS, float(prof["ttft_ms"]) * loc_lat_mult * burst_lat_mult, n_200
                )
                e2e_hist = _synthesize_histogram(
                    rng, E2E_BOUNDS, float(prof["e2e_ms"]) * loc_lat_mult * burst_lat_mult, n_200
                )
                ttft_points.append(LatencyPoint(ts=ts, model=model, location=loc, histogram=ttft_hist))
                latency_points.append(LatencyPoint(ts=ts, model=model, location=loc, histogram=e2e_hist))

                # Previous-period aggregates (scaled inversely by growth factor)
                inv_growth = 1.0 / growth
                prev_tokens_acc[(model, loc, "input")] += int(round(billable_input * inv_growth))
                if cached_tok > 0:
                    prev_tokens_acc[(model, loc, "cached")] += int(round(cached_tok * inv_growth * 0.92))
                if output_tok > 0:
                    prev_tokens_acc[(model, loc, "output")] += int(round(output_tok * inv_growth))
                if thoughts_tok > 0:
                    prev_tokens_acc[(model, loc, "thoughts")] += int(round(thoughts_tok * inv_growth))

                prev_inv_acc[(model, loc, "200")] += int(round(n_200 * inv_growth))
                if n_429 > 0:
                    prev_inv_acc[(model, loc, "429")] += int(round(n_429 * inv_growth * 1.15))
                if n_400 > 0:
                    prev_inv_acc[(model, loc, "400")] += int(round(n_400 * inv_growth))
                if n_500 > 0:
                    prev_inv_acc[(model, loc, "500")] += int(round(n_500 * inv_growth * 1.25))

                if prof["has_chars"]:
                    prev_char_acc[(model, loc, "input")] += int(round((billable_input + cached_tok) * 3.95 * inv_growth))
                    if output_tok > 0:
                        prev_char_acc[(model, loc, "output")] += int(round(output_tok * 4.05 * inv_growth))

                # Slightly slower previous-period latency so delta shows realistic improvement/drift
                prev_ttft_acc[(model, loc)].append(
                    _synthesize_histogram(rng, TTFT_BOUNDS, float(prof["ttft_ms"]) * loc_lat_mult * 1.06, max(1, int(n_200 * inv_growth)))
                )
                prev_e2e_acc[(model, loc)].append(
                    _synthesize_histogram(rng, E2E_BOUNDS, float(prof["e2e_ms"]) * loc_lat_mult * 1.05, max(1, int(n_200 * inv_growth)))
                )

    models = sorted({str(p["model"]) for p in DEMO_PROFILES})
    locations = sorted({loc for p in DEMO_PROFILES for loc, _ in p["locations"]})
    token_types = ["cached", "input", "output", "thoughts"]

    prev_ttft_list: List[PreviousLatencyTotal] = []
    for (model, loc), hists in sorted(prev_ttft_acc.items()):
        merged = merge_histograms(hists)
        if merged:
            prev_ttft_list.append(PreviousLatencyTotal(model=model, location=loc, histogram=merged))

    prev_e2e_list: List[PreviousLatencyTotal] = []
    for (model, loc), hists in sorted(prev_e2e_acc.items()):
        merged = merge_histograms(hists)
        if merged:
            prev_e2e_list.append(PreviousLatencyTotal(model=model, location=loc, histogram=merged))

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
            is_demo=True,
            cached=False,
            fetched_at=_format_iso_utc(datetime.datetime.now(datetime.timezone.utc)),
            cache_age_seconds=0.0,
            query_duration_ms=14,
        ),
        buckets=buckets,
        models=models,
        locations=locations,
        token_types=token_types,
        token_points=token_points,
        invocation_points=inv_points,
        character_points=char_points,
        ttft_points=ttft_points,
        latency_points=latency_points,
        previous_tokens=[
            PreviousTokenTotal(model=m, location=l, token_type=tt, count=c)
            for (m, l, tt), c in sorted(prev_tokens_acc.items())
            if c > 0
        ],
        previous_invocations=[
            PreviousInvocationTotal(model=m, location=l, response_code=rc, count=c)
            for (m, l, rc), c in sorted(prev_inv_acc.items())
            if c > 0
        ],
        previous_characters=[
            PreviousCharacterTotal(model=m, location=l, char_type=ct, count=c)
            for (m, l, ct), c in sorted(prev_char_acc.items())
            if c > 0
        ],
        previous_ttft=prev_ttft_list,
        previous_latency=prev_e2e_list,
        pricing=build_pricing_map(models),
        metric_statuses=[
            MetricStatus(metric="token_count", status="demo", series_count=len(models) * 3),
            MetricStatus(metric="model_invocation_count", status="demo", series_count=len(models) * 3),
            MetricStatus(metric="first_token_latencies", status="demo", series_count=len(models) * 2),
            MetricStatus(metric="model_invocation_latencies", status="demo", series_count=len(models) * 2),
            MetricStatus(metric="character_count", status="demo", series_count=6),
        ],
    )
