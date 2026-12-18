"""Built-in Vertex AI Publisher Model estimated list pricing catalog (USD per 1M tokens).

Rates represent standard pay-as-you-go global/base list pricing for estimation purposes.
Unrecognized models return None so the UI clearly renders 'Unpriced' rather than $0.00.
"""

from __future__ import annotations

import re
from typing import Dict, List, Optional, Tuple

from backend.models import ModelPricingRate

# Ordered from most specific pattern to broadest family fallback.
BUILTIN_PRICING_CATALOG: List[ModelPricingRate] = [
    # --- Gemini 4 family ---
    ModelPricingRate(
        pattern="gemini-4-argon",
        display_name="Gemini 4 Argon",
        family="Gemini 4",
        input_per_1m=4.00,
        output_per_1m=20.00,
        cached_per_1m=0.20,
        thoughts_per_1m=20.00,
        notes="Estimated Vertex AI Standard PAYG list pricing (Global).",
    ),
    ModelPricingRate(
        pattern="gemini-4-carbon",
        display_name="Gemini 4 Carbon",
        family="Gemini 4",
        input_per_1m=4.00,
        output_per_1m=20.00,
        cached_per_1m=0.20,
        thoughts_per_1m=20.00,
        notes="Estimated Vertex AI Standard PAYG list pricing (Global).",
    ),
    ModelPricingRate(
        pattern="gemini-4-neon",
        display_name="Gemini 4 Neon",
        family="Gemini 4",
        input_per_1m=3.00,
        output_per_1m=15.00,
        cached_per_1m=0.15,
        thoughts_per_1m=15.00,
        notes="Estimated Vertex AI Standard PAYG list pricing (Global).",
    ),
    ModelPricingRate(
        pattern="gemini-4-hydrogen",
        display_name="Gemini 4 Hydrogen",
        family="Gemini 4",
        input_per_1m=1.50,
        output_per_1m=7.50,
        cached_per_1m=0.075,
        thoughts_per_1m=7.50,
        notes="Estimated Vertex AI Standard PAYG list pricing (Global).",
    ),
    # --- Gemini 3.x family ---
    ModelPricingRate(
        pattern="gemini-3-pro",
        display_name="Gemini 3 Pro",
        family="Gemini 3",
        input_per_1m=2.00,
        output_per_1m=12.00,
        cached_per_1m=0.20,
        thoughts_per_1m=12.00,
        notes="Estimated Vertex AI Standard PAYG list pricing (<=200k tier).",
    ),
    ModelPricingRate(
        pattern="gemini-3-flash",
        display_name="Gemini 3 Flash",
        family="Gemini 3",
        input_per_1m=0.50,
        output_per_1m=3.00,
        cached_per_1m=0.05,
        thoughts_per_1m=3.00,
        notes="Estimated Vertex AI Standard PAYG list pricing.",
    ),
    # --- Gemini 2.5 family ---
    ModelPricingRate(
        pattern="gemini-2.5-pro",
        display_name="Gemini 2.5 Pro",
        family="Gemini 2.5",
        input_per_1m=1.25,
        output_per_1m=10.00,
        cached_per_1m=0.125,
        thoughts_per_1m=10.00,
        notes="Estimated Vertex AI Standard PAYG list pricing (<=200k prompt tier).",
    ),
    ModelPricingRate(
        pattern="gemini-2.5-flash-lite",
        display_name="Gemini 2.5 Flash-Lite",
        family="Gemini 2.5",
        input_per_1m=0.10,
        output_per_1m=0.40,
        cached_per_1m=0.01,
        thoughts_per_1m=0.40,
        notes="Estimated Vertex AI Standard PAYG list pricing.",
    ),
    ModelPricingRate(
        pattern="gemini-2.5-flash",
        display_name="Gemini 2.5 Flash",
        family="Gemini 2.5",
        input_per_1m=0.30,
        output_per_1m=2.50,
        cached_per_1m=0.03,
        thoughts_per_1m=2.50,
        notes="Estimated Vertex AI Standard PAYG list pricing.",
    ),
    # --- Gemini 2.0 & 1.5 families ---
    ModelPricingRate(
        pattern="gemini-2.0-flash-lite",
        display_name="Gemini 2.0 Flash-Lite",
        family="Gemini 2.0",
        input_per_1m=0.075,
        output_per_1m=0.30,
        cached_per_1m=0.01875,
        notes="Estimated Vertex AI list pricing.",
    ),
    ModelPricingRate(
        pattern="gemini-2.0-flash",
        display_name="Gemini 2.0 Flash",
        family="Gemini 2.0",
        input_per_1m=0.15,
        output_per_1m=0.60,
        cached_per_1m=0.0375,
        notes="Estimated Vertex AI list pricing.",
    ),
    ModelPricingRate(
        pattern="gemini-1.5-pro",
        display_name="Gemini 1.5 Pro",
        family="Gemini 1.5",
        input_per_1m=1.25,
        output_per_1m=5.00,
        cached_per_1m=0.3125,
        notes="Estimated Vertex AI list pricing.",
    ),
    ModelPricingRate(
        pattern="gemini-1.5-flash",
        display_name="Gemini 1.5 Flash",
        family="Gemini 1.5",
        input_per_1m=0.075,
        output_per_1m=0.30,
        cached_per_1m=0.01875,
        notes="Estimated Vertex AI list pricing.",
    ),
    # --- Anthropic Claude on Vertex AI Model Garden ---
    ModelPricingRate(
        pattern="claude-opus-5",
        display_name="Claude Opus 5.x",
        family="Claude",
        input_per_1m=4.00,
        output_per_1m=20.00,
        cached_per_1m=0.40,
        thoughts_per_1m=20.00,
        notes="Estimated Model Garden PAYG list pricing.",
    ),
    ModelPricingRate(
        pattern="claude-sonnet-5",
        display_name="Claude Sonnet 5.x",
        family="Claude",
        input_per_1m=2.00,
        output_per_1m=10.00,
        cached_per_1m=0.20,
        thoughts_per_1m=10.00,
        notes="Estimated Model Garden PAYG list pricing.",
    ),
    ModelPricingRate(
        pattern="claude-haiku-5",
        display_name="Claude Haiku 5.x",
        family="Claude",
        input_per_1m=0.10,
        output_per_1m=0.50,
        cached_per_1m=0.01,
        notes="Estimated Model Garden PAYG list pricing.",
    ),
    ModelPricingRate(
        pattern="claude-opus-4",
        display_name="Claude Opus 4",
        family="Claude",
        input_per_1m=15.00,
        output_per_1m=75.00,
        cached_per_1m=1.50,
        notes="Estimated Model Garden PAYG list pricing.",
    ),
    ModelPricingRate(
        pattern="claude-sonnet-4",
        display_name="Claude Sonnet 4",
        family="Claude",
        input_per_1m=3.00,
        output_per_1m=15.00,
        cached_per_1m=0.30,
        notes="Estimated Model Garden PAYG list pricing.",
    ),
    ModelPricingRate(
        pattern="claude-3-7-sonnet",
        display_name="Claude 3.7 Sonnet",
        family="Claude",
        input_per_1m=3.00,
        output_per_1m=15.00,
        cached_per_1m=0.30,
        notes="Estimated Model Garden PAYG list pricing.",
    ),
    ModelPricingRate(
        pattern="claude-3-5-sonnet",
        display_name="Claude 3.5 Sonnet",
        family="Claude",
        input_per_1m=3.00,
        output_per_1m=15.00,
        cached_per_1m=0.30,
        notes="Estimated Model Garden PAYG list pricing.",
    ),
    ModelPricingRate(
        pattern="claude-3-5-haiku",
        display_name="Claude 3.5 Haiku",
        family="Claude",
        input_per_1m=0.80,
        output_per_1m=4.00,
        cached_per_1m=0.08,
        notes="Estimated Model Garden PAYG list pricing.",
    ),
    # --- Embeddings & Open MaaS ---
    ModelPricingRate(
        pattern="gemini-embedding",
        display_name="Gemini Embedding",
        family="Embeddings",
        input_per_1m=0.15,
        output_per_1m=0.00,
        cached_per_1m=0.00,
        notes="Estimated Vertex AI embedding token pricing.",
    ),
    ModelPricingRate(
        pattern="text-embedding",
        display_name="Text Embedding",
        family="Embeddings",
        input_per_1m=0.025,
        output_per_1m=0.00,
        cached_per_1m=0.00,
        notes="Estimated Vertex AI embedding token pricing.",
    ),
    ModelPricingRate(
        pattern="llama-4",
        display_name="Llama 4 (MaaS)",
        family="Llama",
        input_per_1m=0.25,
        output_per_1m=0.90,
        cached_per_1m=0.05,
        notes="Estimated Vertex AI Model Garden MaaS pricing.",
    ),
    ModelPricingRate(
        pattern="llama-3",
        display_name="Llama 3.x (MaaS)",
        family="Llama",
        input_per_1m=0.35,
        output_per_1m=0.70,
        cached_per_1m=0.07,
        notes="Estimated Vertex AI Model Garden MaaS pricing.",
    ),
    ModelPricingRate(
        pattern="mistral-large",
        display_name="Mistral Large (MaaS)",
        family="Mistral",
        input_per_1m=2.00,
        output_per_1m=6.00,
        cached_per_1m=0.20,
        notes="Estimated Vertex AI Model Garden MaaS pricing.",
    ),
]

_VERSION_REGEX = re.compile(r"(?:@[\w.-]+|-exp.*|-preview.*|-latest|-\d{3,8})$")


def normalize_model_id(model_id: str) -> str:
    """Normalize a Vertex AI publisher model_user_id for pricing lookup."""
    cleaned = (model_id or "").strip().lower()
    if "/" in cleaned:
        cleaned = cleaned.rsplit("/", 1)[-1]
    cleaned = cleaned.replace("_", "-")
    return cleaned


def normalize_token_type(raw_type: str) -> str:
    """Map Cloud Monitoring metric.label.type variants to canonical token buckets."""
    val = (raw_type or "").strip().lower()
    if not val:
        return "other"
    if "cache" in val or "cached" in val:
        return "cached"
    if "thought" in val or "reason" in val or "think" in val:
        return "thoughts"
    if "input" in val or "prompt" in val or "request" in val:
        return "input"
    if (
        "output" in val
        or "candidate" in val
        or "completion" in val
        or "generated" in val
        or "response" in val
    ):
        return "output"
    return "other"


def lookup_model_pricing(model_id: str) -> Optional[ModelPricingRate]:
    """Match a Vertex AI model_user_id to its built-in pricing rate, or None if unknown."""
    norm = normalize_model_id(model_id)
    if not norm:
        return None
    stripped = _VERSION_REGEX.sub("", norm)
    # Match exact or prefix; sort patterns longest-first so flash-lite wins over flash.
    sorted_catalog = sorted(BUILTIN_PRICING_CATALOG, key=lambda r: len(r.pattern), reverse=True)
    for rate in sorted_catalog:
        pat = rate.pattern.lower()
        if norm == pat or stripped == pat or norm.startswith(pat) or pat in norm:
            return rate
    # Handle minor-version Gemini 3.x (e.g. gemini-3.8-flash -> gemini-3-flash)
    if norm.startswith("gemini-3.") and "flash" in norm:
        return next((r for r in BUILTIN_PRICING_CATALOG if r.pattern == "gemini-3-flash"), None)
    if norm.startswith("gemini-3.") and "pro" in norm:
        return next((r for r in BUILTIN_PRICING_CATALOG if r.pattern == "gemini-3-pro"), None)
    return None


def estimate_token_cost(
    model_id: str,
    token_type: str,
    count: int,
    rate: Optional[ModelPricingRate] = None,
) -> Optional[float]:
    """Estimate USD cost for a token count and normalized token type."""
    resolved = rate if rate is not None else lookup_model_pricing(model_id)
    if resolved is None:
        return None
    canonical = normalize_token_type(token_type)
    if canonical == "input":
        unit = resolved.input_per_1m
    elif canonical == "output":
        unit = resolved.output_per_1m
    elif canonical == "cached":
        unit = resolved.cached_per_1m
    elif canonical == "thoughts":
        unit = resolved.thoughts_per_1m if resolved.thoughts_per_1m is not None else resolved.output_per_1m
    else:
        unit = resolved.input_per_1m
    return (count / 1_000_000.0) * unit


def build_pricing_map(models: List[str]) -> Dict[str, Optional[ModelPricingRate]]:
    """Build a pricing lookup map for all models seen in a query response."""
    return {model: lookup_model_pricing(model) for model in sorted(set(models))}


def get_full_catalog() -> List[ModelPricingRate]:
    """Return the complete built-in pricing reference catalog."""
    return list(BUILTIN_PRICING_CATALOG)
