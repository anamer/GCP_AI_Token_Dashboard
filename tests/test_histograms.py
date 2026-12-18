"""Unit tests for Cloud Monitoring Distribution histogram merging and percentiles."""

from types import SimpleNamespace

import pytest

from backend.histograms import (
    compute_percentile,
    extract_bounds_from_proto,
    histogram_from_proto,
    merge_histograms,
)
from backend.models import HistogramPayload


def test_extract_exponential_and_linear_bounds():
    exp_dist = SimpleNamespace(
        bucket_options=SimpleNamespace(
            exponential_buckets=SimpleNamespace(num_finite_buckets=3, scale=10.0, growth_factor=2.0),
            linear_buckets=None,
            explicit_buckets=None,
        )
    )
    assert extract_bounds_from_proto(exp_dist) == [10.0, 20.0, 40.0, 80.0]

    lin_dist = SimpleNamespace(
        bucket_options=SimpleNamespace(
            exponential_buckets=None,
            linear_buckets=SimpleNamespace(num_finite_buckets=3, width=50.0, offset=0.0),
            explicit_buckets=None,
        )
    )
    assert extract_bounds_from_proto(lin_dist) == [0.0, 50.0, 100.0, 150.0]


def test_histogram_from_proto_pads_trailing_zero_buckets():
    proto = SimpleNamespace(
        count=10,
        mean=25.0,
        bucket_options=SimpleNamespace(
            exponential_buckets=None,
            linear_buckets=None,
            explicit_buckets=SimpleNamespace(bounds=[10.0, 20.0, 50.0]),
        ),
        bucket_counts=[2, 5],  # trailing zeros omitted by Cloud Monitoring
    )
    hist = histogram_from_proto(proto)
    assert hist is not None
    assert hist.bucket_counts == [2, 5, 0, 0]


def test_merge_histograms_and_percentiles():
    h1 = HistogramPayload(
        count=50,
        mean=150.0,
        bounds=[100.0, 200.0, 500.0],
        bucket_counts=[10, 30, 10, 0],
    )
    h2 = HistogramPayload(
        count=50,
        mean=250.0,
        bounds=[100.0, 200.0, 500.0],
        bucket_counts=[0, 20, 25, 5],
    )
    merged = merge_histograms([h1, h2])
    assert merged is not None
    assert merged.count == 100
    assert merged.mean == pytest.approx(200.0)
    assert merged.bucket_counts == [10, 50, 35, 5]

    # 50th percentile is rank 50 -> 10 in [0,100), 40/50 into [100,200) -> 180.0
    assert compute_percentile(merged, 50) == pytest.approx(180.0)
    # 95th percentile is rank 95 -> 60 before [200,500), 35/35 into [200,500) -> 500.0
    assert compute_percentile(merged, 95) == pytest.approx(500.0)
