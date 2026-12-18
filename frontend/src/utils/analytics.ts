/** Zero-latency client-side multi-facet aggregation engine across all 5 Vertex AI metrics. */

import type {
  CharacterPoint,
  DashboardResponse,
  FilterState,
  HistogramPayload,
  InvocationPoint,
  LatencyPoint,
  ModelPricingRate,
  TokenPoint,
} from '../types/telemetry';
import {
  computeHistogramPercentile,
  estimateCostFromRate,
  formatDeltaPercent,
  mergeHistograms,
} from './format';

export interface KpiSummary {
  totalTokens: number;
  prevTotalTokens: number;
  tokensDeltaPct: number | null;
  tokensByType: Record<string, number>;
  prevTokensByType: Record<string, number>;

  inputTokens: number;
  prevInputTokens: number;
  inputTokensDeltaPct: number | null;

  outputTokens: number;
  prevOutputTokens: number;
  outputTokensDeltaPct: number | null;

  inputToOutputRatio: number | null;

  estimatedCost: number | null;
  prevEstimatedCost: number | null;
  costDeltaPct: number | null;
  inputCost: number | null;
  outputCost: number | null;
  pricedTokenShare: number; // 0..1

  totalInvocations: number;
  prevTotalInvocations: number;
  invocationsDeltaPct: number | null;
  avgTokensPerRequest: number | null;

  successCount: number;
  errorCount: number;
  throttled429Count: number;
  client4xxCount: number;
  server5xxCount: number;
  errorRatePct: number | null;
  prevErrorRatePct: number | null;
  errorRateDeltaPp: number | null;

  ttftP50: number | null;
  ttftP95: number | null;
  ttftP99: number | null;
  ttftMean: number | null;
  prevTtftP95: number | null;
  ttftDeltaPct: number | null;

  e2eP50: number | null;
  e2eP95: number | null;
  e2eP99: number | null;
  e2eMean: number | null;
  prevE2eP95: number | null;
  e2eDeltaPct: number | null;

  totalCharacters: number;
  prevTotalCharacters: number;
  charactersDeltaPct: number | null;
}

export interface ModelSummaryRow {
  model: string;
  family: string;
  pricingRate: ModelPricingRate | null;
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  thoughtsTokens: number;
  otherTokens: number;
  totalTokens: number;
  prevTokens: number;
  tokensDeltaPct: number | null;
  estimatedCost: number | null;
  invocations: number;
  errorCount: number;
  throttled429Count: number;
  errorRatePct: number | null;
  avgTokensPerReq: number | null;
  ttftP50: number | null;
  ttftP95: number | null;
  ttftP99: number | null;
  e2eP50: number | null;
  e2eP95: number | null;
  e2eP99: number | null;
  totalCharacters: number;
  locations: string[];
}

export interface RegionSummaryRow {
  location: string;
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  thoughtsTokens: number;
  otherTokens: number;
  totalTokens: number;
  prevTokens: number;
  tokensDeltaPct: number | null;
  estimatedCost: number | null;
  invocations: number;
  errorRatePct: number | null;
  throttled429Count: number;
  ttftP95: number | null;
  e2eP95: number | null;
  totalCharacters: number;
  models: string[];
}

export interface ComputedAnalytics {
  tokenPoints: TokenPoint[];
  invocationPoints: InvocationPoint[];
  characterPoints: CharacterPoint[];
  ttftPoints: LatencyPoint[];
  latencyPoints: LatencyPoint[];
  kpis: KpiSummary;
  modelRows: ModelSummaryRow[];
  regionRows: RegionSummaryRow[];
  mergedTtftHistogram: HistogramPayload | null;
  mergedE2eHistogram: HistogramPayload | null;
  responseCodeTotals: Record<string, number>;
}

function isErrorCode(code: string): boolean {
  if (!code || code === 'unknown') return false;
  return !code.startsWith('2');
}

export function computeDashboardAnalytics(
  data: DashboardResponse,
  filters: FilterState
): ComputedAnalytics {
  const modelSet = filters.models.length > 0 ? new Set(filters.models) : null;
  const locSet = filters.locations.length > 0 ? new Set(filters.locations) : null;
  const typeSet = filters.tokenTypes.length > 0 ? new Set(filters.tokenTypes) : null;

  const matchML = (m: string, l: string) =>
    (!modelSet || modelSet.has(m)) && (!locSet || locSet.has(l));

  const tokenPoints = data.token_points.filter(
    (p) => matchML(p.model, p.location) && (!typeSet || typeSet.has(p.token_type))
  );
  const invocationPoints = data.invocation_points.filter((p) => matchML(p.model, p.location));
  const characterPoints = data.character_points.filter((p) => matchML(p.model, p.location));
  const ttftPoints = data.ttft_points.filter((p) => matchML(p.model, p.location));
  const latencyPoints = data.latency_points.filter((p) => matchML(p.model, p.location));

  const prevTokens = data.previous_tokens.filter(
    (p) => matchML(p.model, p.location) && (!typeSet || typeSet.has(p.token_type))
  );
  const prevInv = data.previous_invocations.filter((p) => matchML(p.model, p.location));
  const prevChars = data.previous_characters.filter((p) => matchML(p.model, p.location));
  const prevTtft = data.previous_ttft.filter((p) => matchML(p.model, p.location));
  const prevE2e = data.previous_latency.filter((p) => matchML(p.model, p.location));

  // --- Aggregate Token Totals & Estimated Spend ---
  let totalTokens = 0;
  let pricedTokens = 0;
  let estimatedCostAcc = 0;
  let inputCostAcc = 0;
  let outputCostAcc = 0;
  let hasAnyPriced = false;
  const tokensByType: Record<string, number> = {
    input: 0,
    output: 0,
    cached: 0,
    thoughts: 0,
    other: 0,
  };

  for (const p of tokenPoints) {
    totalTokens += p.count;
    tokensByType[p.token_type] = (tokensByType[p.token_type] ?? 0) + p.count;
    const cost = estimateCostFromRate(data.pricing[p.model], p.token_type, p.count);
    if (cost !== null) {
      estimatedCostAcc += cost;
      if (p.token_type === 'input' || p.token_type === 'cached') {
        inputCostAcc += cost;
      } else if (p.token_type === 'output' || p.token_type === 'thoughts') {
        outputCostAcc += cost;
      }
      pricedTokens += p.count;
      hasAnyPriced = true;
    }
  }

  let prevTotalTokens = 0;
  let prevEstimatedCostAcc = 0;
  let hasAnyPrevPriced = false;
  const prevTokensByType: Record<string, number> = {
    input: 0,
    output: 0,
    cached: 0,
    thoughts: 0,
    other: 0,
  };
  for (const p of prevTokens) {
    prevTotalTokens += p.count;
    prevTokensByType[p.token_type] = (prevTokensByType[p.token_type] ?? 0) + p.count;
    const cost = estimateCostFromRate(data.pricing[p.model], p.token_type, p.count);
    if (cost !== null) {
      prevEstimatedCostAcc += cost;
      hasAnyPrevPriced = true;
    }
  }

  const inputTokens = tokensByType.input ?? 0;
  const prevInputTokens = prevTokensByType.input ?? 0;
  const outputTokens = tokensByType.output ?? 0;
  const prevOutputTokens = prevTokensByType.output ?? 0;

  const estimatedCost = hasAnyPriced ? estimatedCostAcc : null;
  const prevEstimatedCost = hasAnyPrevPriced ? prevEstimatedCostAcc : null;

  // --- Aggregate Invocations & Response Codes ---
  let totalInvocations = 0;
  let successCount = 0;
  let errorCount = 0;
  let throttled429Count = 0;
  let client4xxCount = 0;
  let server5xxCount = 0;
  const responseCodeTotals: Record<string, number> = {};

  for (const p of invocationPoints) {
    totalInvocations += p.count;
    responseCodeTotals[p.response_code] = (responseCodeTotals[p.response_code] ?? 0) + p.count;
    if (isErrorCode(p.response_code)) {
      errorCount += p.count;
      if (p.response_code === '429') throttled429Count += p.count;
      else if (p.response_code.startsWith('5')) server5xxCount += p.count;
      else if (p.response_code.startsWith('4')) client4xxCount += p.count;
    } else {
      successCount += p.count;
    }
  }

  let prevTotalInvocations = 0;
  let prevErrorCount = 0;
  for (const p of prevInv) {
    prevTotalInvocations += p.count;
    if (isErrorCode(p.response_code)) prevErrorCount += p.count;
  }

  const errorRatePct = totalInvocations > 0 ? (errorCount / totalInvocations) * 100 : null;
  const prevErrorRatePct =
    prevTotalInvocations > 0 ? (prevErrorCount / prevTotalInvocations) * 100 : null;

  // --- Aggregate Latency Histograms ---
  const mergedTtftHistogram = mergeHistograms(ttftPoints.map((p) => p.histogram));
  const mergedE2eHistogram = mergeHistograms(latencyPoints.map((p) => p.histogram));
  const prevMergedTtft = mergeHistograms(prevTtft.map((p) => p.histogram));
  const prevMergedE2e = mergeHistograms(prevE2e.map((p) => p.histogram));

  const ttftP50 = computeHistogramPercentile(mergedTtftHistogram, 50);
  const ttftP95 = computeHistogramPercentile(mergedTtftHistogram, 95);
  const ttftP99 = computeHistogramPercentile(mergedTtftHistogram, 99);
  const prevTtftP95 = computeHistogramPercentile(prevMergedTtft, 95);

  const e2eP50 = computeHistogramPercentile(mergedE2eHistogram, 50);
  const e2eP95 = computeHistogramPercentile(mergedE2eHistogram, 95);
  const e2eP99 = computeHistogramPercentile(mergedE2eHistogram, 99);
  const prevE2eP95 = computeHistogramPercentile(prevMergedE2e, 95);

  // --- Characters ---
  const totalCharacters = characterPoints.reduce((acc, p) => acc + p.count, 0);
  const prevTotalCharacters = prevChars.reduce((acc, p) => acc + p.count, 0);

  const kpis: KpiSummary = {
    totalTokens,
    prevTotalTokens,
    tokensDeltaPct: formatDeltaPercent(totalTokens, prevTotalTokens),
    tokensByType,
    prevTokensByType,

    inputTokens,
    prevInputTokens,
    inputTokensDeltaPct: formatDeltaPercent(inputTokens, prevInputTokens),

    outputTokens,
    prevOutputTokens,
    outputTokensDeltaPct: formatDeltaPercent(outputTokens, prevOutputTokens),

    inputToOutputRatio: outputTokens > 0 ? inputTokens / outputTokens : null,

    estimatedCost,
    prevEstimatedCost,
    costDeltaPct:
      estimatedCost !== null && prevEstimatedCost !== null
        ? formatDeltaPercent(estimatedCost, prevEstimatedCost)
        : null,
    inputCost: hasAnyPriced ? inputCostAcc : null,
    outputCost: hasAnyPriced ? outputCostAcc : null,
    pricedTokenShare: totalTokens > 0 ? pricedTokens / totalTokens : 1,

    totalInvocations,
    prevTotalInvocations,
    invocationsDeltaPct: formatDeltaPercent(totalInvocations, prevTotalInvocations),
    avgTokensPerRequest: totalInvocations > 0 ? totalTokens / totalInvocations : null,

    successCount,
    errorCount,
    throttled429Count,
    client4xxCount,
    server5xxCount,
    errorRatePct,
    prevErrorRatePct,
    errorRateDeltaPp:
      errorRatePct !== null && prevErrorRatePct !== null
        ? errorRatePct - prevErrorRatePct
        : null,

    ttftP50,
    ttftP95,
    ttftP99,
    ttftMean: mergedTtftHistogram ? mergedTtftHistogram.mean : null,
    prevTtftP95,
    ttftDeltaPct:
      ttftP95 !== null && prevTtftP95 !== null ? formatDeltaPercent(ttftP95, prevTtftP95) : null,

    e2eP50,
    e2eP95,
    e2eP99,
    e2eMean: mergedE2eHistogram ? mergedE2eHistogram.mean : null,
    prevE2eP95,
    e2eDeltaPct:
      e2eP95 !== null && prevE2eP95 !== null ? formatDeltaPercent(e2eP95, prevE2eP95) : null,

    totalCharacters,
    prevTotalCharacters,
    charactersDeltaPct: formatDeltaPercent(totalCharacters, prevTotalCharacters),
  };

  // --- Per-Model Breakdown ---
  const modelMap = new Map<
    string,
    {
      input: number;
      output: number;
      cached: number;
      thoughts: number;
      other: number;
      prevTokens: number;
      cost: number;
      hasCost: boolean;
      inv: number;
      err: number;
      r429: number;
      chars: number;
      ttftHists: HistogramPayload[];
      e2eHists: HistogramPayload[];
      locs: Set<string>;
    }
  >();

  const ensureModel = (m: string) => {
    let entry = modelMap.get(m);
    if (!entry) {
      entry = {
        input: 0,
        output: 0,
        cached: 0,
        thoughts: 0,
        other: 0,
        prevTokens: 0,
        cost: 0,
        hasCost: false,
        inv: 0,
        err: 0,
        r429: 0,
        chars: 0,
        ttftHists: [],
        e2eHists: [],
        locs: new Set<string>(),
      };
      modelMap.set(m, entry);
    }
    return entry;
  };

  for (const p of tokenPoints) {
    const m = ensureModel(p.model);
    m.locs.add(p.location);
    if (p.token_type === 'input') m.input += p.count;
    else if (p.token_type === 'output') m.output += p.count;
    else if (p.token_type === 'cached') m.cached += p.count;
    else if (p.token_type === 'thoughts') m.thoughts += p.count;
    else m.other += p.count;

    const c = estimateCostFromRate(data.pricing[p.model], p.token_type, p.count);
    if (c !== null) {
      m.cost += c;
      m.hasCost = true;
    }
  }
  for (const p of prevTokens) {
    ensureModel(p.model).prevTokens += p.count;
  }
  for (const p of invocationPoints) {
    const m = ensureModel(p.model);
    m.locs.add(p.location);
    m.inv += p.count;
    if (isErrorCode(p.response_code)) {
      m.err += p.count;
      if (p.response_code === '429') m.r429 += p.count;
    }
  }
  for (const p of characterPoints) {
    const m = ensureModel(p.model);
    m.locs.add(p.location);
    m.chars += p.count;
  }
  for (const p of ttftPoints) {
    const m = ensureModel(p.model);
    m.locs.add(p.location);
    m.ttftHists.push(p.histogram);
  }
  for (const p of latencyPoints) {
    const m = ensureModel(p.model);
    m.locs.add(p.location);
    m.e2eHists.push(p.histogram);
  }

  const modelRows: ModelSummaryRow[] = Array.from(modelMap.entries())
    .map(([model, m]) => {
      const total = m.input + m.output + m.cached + m.thoughts + m.other;
      const rate = data.pricing[model] ?? null;
      const mTtft = mergeHistograms(m.ttftHists);
      const mE2e = mergeHistograms(m.e2eHists);
      return {
        model,
        family: rate?.family ?? 'Publisher Model',
        pricingRate: rate,
        inputTokens: m.input,
        outputTokens: m.output,
        cachedTokens: m.cached,
        thoughtsTokens: m.thoughts,
        otherTokens: m.other,
        totalTokens: total,
        prevTokens: m.prevTokens,
        tokensDeltaPct: formatDeltaPercent(total, m.prevTokens),
        estimatedCost: m.hasCost ? m.cost : null,
        invocations: m.inv,
        errorCount: m.err,
        throttled429Count: m.r429,
        errorRatePct: m.inv > 0 ? (m.err / m.inv) * 100 : null,
        avgTokensPerReq: m.inv > 0 ? total / m.inv : null,
        ttftP50: computeHistogramPercentile(mTtft, 50),
        ttftP95: computeHistogramPercentile(mTtft, 95),
        ttftP99: computeHistogramPercentile(mTtft, 99),
        e2eP50: computeHistogramPercentile(mE2e, 50),
        e2eP95: computeHistogramPercentile(mE2e, 95),
        e2eP99: computeHistogramPercentile(mE2e, 99),
        totalCharacters: m.chars,
        locations: Array.from(m.locs).sort(),
      };
    })
    .filter((r) => r.totalTokens > 0 || r.invocations > 0 || r.totalCharacters > 0)
    .sort((a, b) => b.totalTokens - a.totalTokens);

  // --- Per-Region Breakdown ---
  const regionMap = new Map<
    string,
    {
      input: number;
      output: number;
      cached: number;
      thoughts: number;
      other: number;
      tokens: number;
      prevTokens: number;
      cost: number;
      hasCost: boolean;
      inv: number;
      err: number;
      r429: number;
      chars: number;
      ttftHists: HistogramPayload[];
      e2eHists: HistogramPayload[];
      models: Set<string>;
    }
  >();

  const ensureRegion = (loc: string) => {
    let entry = regionMap.get(loc);
    if (!entry) {
      entry = {
        input: 0,
        output: 0,
        cached: 0,
        thoughts: 0,
        other: 0,
        tokens: 0,
        prevTokens: 0,
        cost: 0,
        hasCost: false,
        inv: 0,
        err: 0,
        r429: 0,
        chars: 0,
        ttftHists: [],
        e2eHists: [],
        models: new Set<string>(),
      };
      regionMap.set(loc, entry);
    }
    return entry;
  };

  for (const p of tokenPoints) {
    const r = ensureRegion(p.location);
    r.tokens += p.count;
    if (p.token_type === 'input') r.input += p.count;
    else if (p.token_type === 'output') r.output += p.count;
    else if (p.token_type === 'cached') r.cached += p.count;
    else if (p.token_type === 'thoughts') r.thoughts += p.count;
    else r.other += p.count;
    r.models.add(p.model);
    const c = estimateCostFromRate(data.pricing[p.model], p.token_type, p.count);
    if (c !== null) {
      r.cost += c;
      r.hasCost = true;
    }
  }
  for (const p of prevTokens) ensureRegion(p.location).prevTokens += p.count;
  for (const p of invocationPoints) {
    const r = ensureRegion(p.location);
    r.models.add(p.model);
    r.inv += p.count;
    if (isErrorCode(p.response_code)) {
      r.err += p.count;
      if (p.response_code === '429') r.r429 += p.count;
    }
  }
  for (const p of characterPoints) {
    const r = ensureRegion(p.location);
    r.models.add(p.model);
    r.chars += p.count;
  }
  for (const p of ttftPoints) ensureRegion(p.location).ttftHists.push(p.histogram);
  for (const p of latencyPoints) ensureRegion(p.location).e2eHists.push(p.histogram);

  const regionRows: RegionSummaryRow[] = Array.from(regionMap.entries())
    .map(([location, r]) => ({
      location,
      inputTokens: r.input,
      outputTokens: r.output,
      cachedTokens: r.cached,
      thoughtsTokens: r.thoughts,
      otherTokens: r.other,
      totalTokens: r.tokens,
      prevTokens: r.prevTokens,
      tokensDeltaPct: formatDeltaPercent(r.tokens, r.prevTokens),
      estimatedCost: r.hasCost ? r.cost : null,
      invocations: r.inv,
      errorRatePct: r.inv > 0 ? (r.err / r.inv) * 100 : null,
      throttled429Count: r.r429,
      ttftP95: computeHistogramPercentile(mergeHistograms(r.ttftHists), 95),
      e2eP95: computeHistogramPercentile(mergeHistograms(r.e2eHists), 95),
      totalCharacters: r.chars,
      models: Array.from(r.models).sort(),
    }))
    .filter((r) => r.totalTokens > 0 || r.invocations > 0 || r.totalCharacters > 0)
    .sort((a, b) => b.totalTokens - a.totalTokens);

  return {
    tokenPoints,
    invocationPoints,
    characterPoints,
    ttftPoints,
    latencyPoints,
    kpis,
    modelRows,
    regionRows,
    mergedTtftHistogram,
    mergedE2eHistogram,
    responseCodeTotals,
  };
}
