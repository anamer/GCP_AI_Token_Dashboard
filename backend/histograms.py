"""Cloud Monitoring Distribution histogram extraction, merging, and percentile math."""

from __future__ import annotations

from typing import Iterable, List, Optional, Sequence

from backend.models import HistogramPayload


def extract_bounds_from_proto(distribution: object) -> List[float]:
    """Extract finite bucket upper bounds from a Cloud Monitoring Distribution protobuf.

    Cloud Monitoring bucket_counts has length N = len(bounds) + 1:
      - bucket 0: (-inf, bounds[0])
      - bucket i (1 <= i < len(bounds)): [bounds[i-1], bounds[i])
      - bucket len(bounds): [bounds[-1], +inf)
    """
    bucket_options = getattr(distribution, "bucket_options", None)
    if bucket_options is None:
        return []

    # Exponential buckets: scale * growth_factor^(i - 1) for i = 1..num_finite_buckets
    exp = getattr(bucket_options, "exponential_buckets", None)
    if exp is not None and getattr(exp, "num_finite_buckets", 0) > 0:
        num = int(exp.num_finite_buckets)
        scale = float(exp.scale)
        growth = float(exp.growth_factor)
        return [scale * (growth**i) for i in range(num + 1)]

    # Linear buckets: offset + width * i for i = 0..num_finite_buckets
    lin = getattr(bucket_options, "linear_buckets", None)
    if lin is not None and getattr(lin, "num_finite_buckets", 0) > 0:
        num = int(lin.num_finite_buckets)
        width = float(lin.width)
        offset = float(lin.offset)
        return [offset + width * i for i in range(num + 1)]

    # Explicit buckets
    explicit = getattr(bucket_options, "explicit_buckets", None)
    if explicit is not None and getattr(explicit, "bounds", None):
        return [float(b) for b in explicit.bounds]

    return []


def histogram_from_proto(distribution: object) -> Optional[HistogramPayload]:
    """Convert a Cloud Monitoring Distribution value into a compact HistogramPayload."""
    count = int(getattr(distribution, "count", 0) or 0)
    if count <= 0:
        return None
    mean = float(getattr(distribution, "mean", 0.0) or 0.0)
    bounds = extract_bounds_from_proto(distribution)
    raw_counts = [int(c) for c in getattr(distribution, "bucket_counts", [])]

    expected_len = len(bounds) + 1
    if expected_len > 1:
        if len(raw_counts) < expected_len:
            raw_counts.extend([0] * (expected_len - len(raw_counts)))
        elif len(raw_counts) > expected_len:
            raw_counts = raw_counts[:expected_len]
    elif not raw_counts:
        # Degenerate distribution without buckets; synthesize single bucket around mean.
        bounds = [max(mean, 0.0)]
        raw_counts = [0, count]

    return HistogramPayload(
        count=count,
        mean=round(mean, 3),
        bounds=[round(b, 4) for b in bounds],
        bucket_counts=raw_counts,
    )


def merge_histograms(histograms: Iterable[HistogramPayload]) -> Optional[HistogramPayload]:
    """Merge multiple histograms accurately.

    If histograms share identical bucket bounds (the standard case for a single Cloud Monitoring
    metric), bucket counts are summed element-wise. If bounds differ across disparate schemas,
    re-bins conservatively onto the union of bounds using uniform bucket density interpolation.
    """
    items = [h for h in histograms if h and h.count > 0]
    if not items:
        return None

    total_count = sum(h.count for h in items)
    weighted_mean = sum(h.mean * h.count for h in items) / total_count

    first_bounds = items[0].bounds
    same_bounds = all(h.bounds == first_bounds and len(h.bucket_counts) == len(first_bounds) + 1 for h in items)

    if same_bounds:
        merged_counts = [0] * (len(first_bounds) + 1)
        for h in items:
            for idx, c in enumerate(h.bucket_counts):
                merged_counts[idx] += c
        return HistogramPayload(
            count=total_count,
            mean=round(weighted_mean, 3),
            bounds=list(first_bounds),
            bucket_counts=merged_counts,
        )

    # Fallback: align onto sorted union of all bounds by midpoint allocation.
    union_bounds = sorted({b for h in items for b in h.bounds})
    if not union_bounds:
        return HistogramPayload(
            count=total_count,
            mean=round(weighted_mean, 3),
            bounds=[round(weighted_mean, 3)],
            bucket_counts=[0, total_count],
        )

    merged_counts = [0] * (len(union_bounds) + 1)
    for h in items:
        for i, c in enumerate(h.bucket_counts):
            if c <= 0:
                continue
            mid = _bucket_midpoint(h.bounds, i)
            target_idx = _find_bucket_index(union_bounds, mid)
            merged_counts[target_idx] += c

    return HistogramPayload(
        count=total_count,
        mean=round(weighted_mean, 3),
        bounds=union_bounds,
        bucket_counts=merged_counts,
    )


def _bucket_midpoint(bounds: Sequence[float], bucket_idx: int) -> float:
    if not bounds:
        return 0.0
    if bucket_idx == 0:
        return bounds[0] * 0.5
    if bucket_idx >= len(bounds):
        return bounds[-1] * 1.15
    return (bounds[bucket_idx - 1] + bounds[bucket_idx]) * 0.5


def _find_bucket_index(bounds: Sequence[float], value: float) -> int:
    for idx, upper in enumerate(bounds):
        if value < upper:
            return idx
    return len(bounds)


def compute_percentile(histogram: Optional[HistogramPayload], percentile: float) -> Optional[float]:
    """Compute an interpolated percentile (0..100) from a HistogramPayload."""
    if histogram is None or histogram.count <= 0:
        return None
    if not histogram.bounds or not histogram.bucket_counts:
        return round(histogram.mean, 2)

    p = max(0.0, min(100.0, float(percentile)))
    total_bucket_samples = sum(histogram.bucket_counts)
    if total_bucket_samples <= 0:
        return round(histogram.mean, 2)

    rank = (p / 100.0) * total_bucket_samples
    cumulative = 0.0
    bounds = histogram.bounds

    for idx, bucket_count in enumerate(histogram.bucket_counts):
        if bucket_count <= 0:
            continue
        next_cum = cumulative + bucket_count
        if next_cum >= rank:
            fraction = (rank - cumulative) / bucket_count if bucket_count > 0 else 0.0
            fraction = max(0.0, min(1.0, fraction))
            if idx == 0:
                lower = 0.0
                upper = bounds[0]
            elif idx >= len(bounds):
                # Overflow bucket: clamp gracefully at upper bound (or mean if higher)
                return round(max(bounds[-1], histogram.mean), 2)
            else:
                lower = bounds[idx - 1]
                upper = bounds[idx]
            return round(lower + fraction * (upper - lower), 2)
        cumulative = next_cum

    return round(bounds[-1], 2)
