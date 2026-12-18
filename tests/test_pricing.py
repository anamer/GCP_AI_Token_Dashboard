"""Unit tests for built-in Vertex AI pricing catalog and cost estimation."""

import pytest

from backend.pricing import (
    estimate_token_cost,
    lookup_model_pricing,
    normalize_token_type,
)


def test_lookup_exact_and_versioned_models():
    argon = lookup_model_pricing("gemini-4-argon")
    assert argon is not None
    assert argon.input_per_1m == 4.00
    assert argon.output_per_1m == 20.00
    assert argon.cached_per_1m == 0.20

    flash_lite = lookup_model_pricing("gemini-2.5-flash-lite-001")
    assert flash_lite is not None
    assert flash_lite.pattern == "gemini-2.5-flash-lite"

    flash = lookup_model_pricing("publishers/google/models/gemini-2.5-flash@20250501")
    assert flash is not None
    assert flash.pattern == "gemini-2.5-flash"

    claude = lookup_model_pricing("claude-sonnet-5-5@20260401")
    assert claude is not None
    assert claude.family == "Claude"


def test_unknown_model_returns_none():
    assert lookup_model_pricing("my-custom-unpriced-model-v9") is None
    assert estimate_token_cost("my-custom-unpriced-model-v9", "input", 1_000_000) is None


def test_normalize_token_type():
    assert normalize_token_type("input") == "input"
    assert normalize_token_type("PROMPT_TOKENS") == "input"
    assert normalize_token_type("request_tokens") == "input"
    assert normalize_token_type("output") == "output"
    assert normalize_token_type("candidates") == "output"
    assert normalize_token_type("response_tokens") == "output"
    assert normalize_token_type("cached_input") == "cached"
    assert normalize_token_type("thoughts") == "thoughts"
    assert normalize_token_type("thinking") == "thoughts"
    assert normalize_token_type("mystery_bucket") == "other"


def test_estimate_token_cost_math():
    # 500k input + 100k output + 1M cached for gemini-4-argon
    in_cost = estimate_token_cost("gemini-4-argon", "input", 500_000)
    out_cost = estimate_token_cost("gemini-4-argon", "output", 100_000)
    cache_cost = estimate_token_cost("gemini-4-argon", "cached", 1_000_000)
    assert in_cost == pytest.approx(2.00)
    assert out_cost == pytest.approx(2.00)
    assert cache_cost == pytest.approx(0.20)
