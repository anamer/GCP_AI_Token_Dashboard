/** Compact number formatting, color assignment, and exact histogram percentile math. */

import type { HistogramPayload, ModelPricingRate, ThemeMode } from '../types/telemetry';

const LIGHT_SERIES_COLORS = [
  '#007AFF', // Apple System Blue
  '#5856D6', // Apple Indigo
  '#30B0C7', // Apple Teal
  '#34C759', // Apple Green
  '#FF9500', // Apple Orange
  '#AF52DE', // Apple Purple
  '#FF375F', // Apple Pink
  '#5AC8FA', // Sky
];

const DARK_SERIES_COLORS = [
  '#0A84FF',
  '#7C7AFF',
  '#64D2FF',
  '#30D158',
  '#FF9F0A',
  '#BF5AF2',
  '#FF375F',
  '#5E5CE6',
];

export const TOKEN_TYPE_COLORS: Record<string, { light: string; dark: string; label: string }> = {
  input: { light: '#007AFF', dark: '#0A84FF', label: 'Input' },
  output: { light: '#5856D6', dark: '#7C7AFF', label: 'Output' },
  cached: { light: '#30B0C7', dark: '#64D2FF', label: 'Cached' },
  thoughts: { light: '#AF52DE', dark: '#BF5AF2', label: 'Thoughts' },
  other: { light: '#8E8E93', dark: '#98989D', label: 'Other' },
};

export const RESPONSE_CODE_COLORS: Record<string, { light: string; dark: string; label: string }> = {
  '200': { light: '#34C759', dark: '#30D158', label: '200 OK' },
  '429': { light: '#FF9500', dark: '#FF9F0A', label: '429 Quota / Throttled' },
  '400': { light: '#5856D6', dark: '#7C7AFF', label: '4xx Client Error' },
  '500': { light: '#FF3B30', dark: '#FF453A', label: '5xx Server Error' },
};

export function getSeriesColor(index: number, theme: ThemeMode): string {
  const palette = theme === 'dark' ? DARK_SERIES_COLORS : LIGHT_SERIES_COLORS;
  return palette[index % palette.length];
}

export function getTokenTypeColor(tokenType: string, theme: ThemeMode): string {
  const entry = TOKEN_TYPE_COLORS[tokenType] ?? TOKEN_TYPE_COLORS.other;
  return theme === 'dark' ? entry.dark : entry.light;
}

export function getTokenTypeLabel(tokenType: string): string {
  return TOKEN_TYPE_COLORS[tokenType]?.label ?? tokenType;
}

export function getResponseCodeColor(code: string, theme: ThemeMode): string {
  if (code.startsWith('2')) return theme === 'dark' ? '#30D158' : '#34C759';
  if (code === '429') return theme === 'dark' ? '#FF9F0A' : '#FF9500';
  if (code.startsWith('5')) return theme === 'dark' ? '#FF453A' : '#FF3B30';
  if (code.startsWith('4')) return theme === 'dark' ? '#7C7AFF' : '#5856D6';
  return theme === 'dark' ? '#98989D' : '#8E8E93';
}

export function formatCompactNumber(value: number): string {
  if (!Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (abs >= 10_000) return `${(value / 1_000).toFixed(1)}K`;
  if (abs >= 1_000) return `${(value / 1_000).toFixed(2)}K`;
  return Math.round(value).toLocaleString();
}

export function formatExactNumber(value: number): string {
  if (!Number.isFinite(value)) return '—';
  return Math.round(value).toLocaleString();
}

export function formatCurrency(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return 'Unpriced';
  if (value === 0) return '$0.00';
  if (value < 0.01) return `<$0.01`;
  if (value < 100) return `$${value.toFixed(2)}`;
  if (value < 10_000) return `$${value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return `$${(value / 1_000).toFixed(2)}K`;
}

export function formatLatencyMs(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return '—';
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)}s`;
  return `${Math.round(ms)}ms`;
}

export function formatCountdown(totalSeconds: number | null): string {
  if (totalSeconds === null || !Number.isFinite(totalSeconds)) return '';
  const clamped = Math.max(0, Math.floor(totalSeconds));
  if (clamped < 60) return `${clamped}s`;
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

export function formatPercent(value: number | null, digits = 2): string {
  if (value === null || !Number.isFinite(value)) return '—';
  return `${value.toFixed(digits)}%`;
}

export function formatDeltaPercent(current: number, previous: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous)) return null;
  if (previous <= 0) {
    return current > 0 ? 100 : 0;
  }
  return ((current - previous) / previous) * 100;
}

export function formatBucketLabel(isoTs: string, alignmentSeconds: number): string {
  const date = new Date(isoTs);
  if (Number.isNaN(date.getTime())) return isoTs;
  if (alignmentSeconds >= 86400) {
    return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }
  if (alignmentSeconds >= 21600) {
    return date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric' });
  }
  return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

export function formatFullTimestamp(isoTs: string): string {
  const date = new Date(isoTs);
  if (Number.isNaN(date.getTime())) return isoTs;
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function estimateCostFromRate(
  rate: ModelPricingRate | null | undefined,
  tokenType: string,
  count: number
): number | null {
  if (!rate) return null;
  let unit = rate.input_per_1m;
  if (tokenType === 'output') unit = rate.output_per_1m;
  else if (tokenType === 'cached') unit = rate.cached_per_1m;
  else if (tokenType === 'thoughts') unit = rate.thoughts_per_1m ?? rate.output_per_1m;
  return (count / 1_000_000) * unit;
}

/**
 * Merge Cloud Monitoring Distribution histograms accurately across any filtered subset.
 */
export function mergeHistograms(histograms: HistogramPayload[]): HistogramPayload | null {
  const valid = histograms.filter((h) => h && h.count > 0);
  if (valid.length === 0) return null;

  let totalCount = 0;
  let weightedSum = 0;
  for (const h of valid) {
    totalCount += h.count;
    weightedSum += h.mean * h.count;
  }
  const mean = totalCount > 0 ? weightedSum / totalCount : 0;

  const refBounds = valid[0].bounds;
  const sameBounds = valid.every(
    (h) =>
      h.bounds.length === refBounds.length &&
      h.bucket_counts.length === refBounds.length + 1 &&
      h.bounds.every((b, idx) => b === refBounds[idx])
  );

  if (sameBounds) {
    const mergedCounts = new Array<number>(refBounds.length + 1).fill(0);
    for (const h of valid) {
      for (let i = 0; i < mergedCounts.length; i += 1) {
        mergedCounts[i] += h.bucket_counts[i] ?? 0;
      }
    }
    return {
      count: totalCount,
      mean,
      bounds: [...refBounds],
      bucket_counts: mergedCounts,
    };
  }

  // Fallback across heterogeneous bucket schemas: align onto union of bounds.
  const unionSet = new Set<number>();
  for (const h of valid) {
    for (const b of h.bounds) unionSet.add(b);
  }
  const unionBounds = Array.from(unionSet).sort((a, b) => a - b);
  if (unionBounds.length === 0) {
    return { count: totalCount, mean, bounds: [mean], bucket_counts: [0, totalCount] };
  }

  const mergedCounts = new Array<number>(unionBounds.length + 1).fill(0);
  for (const h of valid) {
    for (let i = 0; i < h.bucket_counts.length; i += 1) {
      const c = h.bucket_counts[i];
      if (!c) continue;
      const mid =
        i === 0
          ? (h.bounds[0] ?? 0) * 0.5
          : i >= h.bounds.length
            ? (h.bounds[h.bounds.length - 1] ?? 0) * 1.15
            : ((h.bounds[i - 1] ?? 0) + (h.bounds[i] ?? 0)) * 0.5;
      let targetIdx = unionBounds.length;
      for (let j = 0; j < unionBounds.length; j += 1) {
        if (mid < unionBounds[j]) {
          targetIdx = j;
          break;
        }
      }
      mergedCounts[targetIdx] += c;
    }
  }

  return { count: totalCount, mean, bounds: unionBounds, bucket_counts: mergedCounts };
}

/**
 * Compute an interpolated percentile (0..100) from a merged HistogramPayload.
 */
export function computeHistogramPercentile(
  histogram: HistogramPayload | null,
  percentile: number
): number | null {
  if (!histogram || histogram.count <= 0) return null;
  const { bounds, bucket_counts: counts, mean } = histogram;
  if (!bounds.length || !counts.length) return mean;

  const total = counts.reduce((acc, c) => acc + c, 0);
  if (total <= 0) return mean;

  const p = Math.max(0, Math.min(100, percentile));
  const rank = (p / 100) * total;
  let cumulative = 0;

  for (let i = 0; i < counts.length; i += 1) {
    const c = counts[i];
    if (c <= 0) continue;
    const next = cumulative + c;
    if (next >= rank) {
      const frac = Math.max(0, Math.min(1, (rank - cumulative) / c));
      if (i === 0) return frac * bounds[0];
      if (i >= bounds.length) return Math.max(bounds[bounds.length - 1], mean);
      const lower = bounds[i - 1];
      const upper = bounds[i];
      return lower + frac * (upper - lower);
    }
    cumulative = next;
  }

  return bounds[bounds.length - 1];
}
