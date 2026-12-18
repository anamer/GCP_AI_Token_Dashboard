/** Latency & Reliability Tab: Invocations by response code, TTFT & E2E percentile trends, and latency histograms. */

import React, { useMemo, useState } from 'react';
import type { EChartsCoreOption } from 'echarts';
import type { DashboardResponse, HistogramPayload, LatencyPoint, ThemeMode } from '../types/telemetry';
import type { ComputedAnalytics } from '../utils/analytics';
import {
  computeHistogramPercentile,
  formatBucketLabel,
  formatCompactNumber,
  formatFullTimestamp,
  formatLatencyMs,
  getResponseCodeColor,
  mergeHistograms,
} from '../utils/format';
import { buildAxisColors, buildTooltipStyle, ChartCard } from './ChartCard';

interface ReliabilityTabProps {
  data: DashboardResponse;
  analytics: ComputedAnalytics;
  theme: ThemeMode;
}

function buildPercentileSeriesOption(
  buckets: string[],
  alignmentSeconds: number,
  points: LatencyPoint[],
  theme: ThemeMode,
  axisColors: ReturnType<typeof buildAxisColors>,
  tooltipStyle: ReturnType<typeof buildTooltipStyle>
): EChartsCoreOption {
  const byBucket = new Map<string, HistogramPayload[]>();
  for (const p of points) {
    const arr = byBucket.get(p.ts) ?? [];
    arr.push(p.histogram);
    byBucket.set(p.ts, arr);
  }

  const p50: (number | null)[] = [];
  const p95: (number | null)[] = [];
  const p99: (number | null)[] = [];

  for (const b of buckets) {
    const merged = mergeHistograms(byBucket.get(b) ?? []);
    p50.push(computeHistogramPercentile(merged, 50));
    p95.push(computeHistogramPercentile(merged, 95));
    p99.push(computeHistogramPercentile(merged, 99));
  }

  const c50 = theme === 'dark' ? '#30D158' : '#1F9D45';
  const c95 = theme === 'dark' ? '#0A84FF' : '#007AFF';
  const c99 = theme === 'dark' ? '#FF9F0A' : '#FF9500';

  return {
    animationDuration: 360,
    tooltip: {
      ...tooltipStyle,
      trigger: 'axis',
      formatter: (params: unknown) => {
        const items = Array.isArray(params) ? params : [];
        if (items.length === 0) return '';
        const idx = items[0].dataIndex as number;
        const header = formatFullTimestamp(buckets[idx] ?? '');
        const rows = items.map(
          (it) => `<div style="display:flex;justify-content:space-between;gap:18px;margin-top:3px;font-variant-numeric:tabular-nums">
            <span><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${it.color};margin-right:6px"></span>${it.seriesName}</span>
            <strong>${formatLatencyMs(it.value === null || it.value === undefined ? null : Number(it.value))}</strong>
          </div>`
        );
        return `<div style="font-weight:600;margin-bottom:4px">${header}</div>${rows.join('')}`;
      },
    },
    legend: {
      bottom: 0,
      textStyle: { color: axisColors.legendText, fontSize: 12 },
      icon: 'circle',
      itemWidth: 9,
      itemHeight: 9,
    },
    grid: { top: 18, left: 10, right: 16, bottom: 40, containLabel: true },
    xAxis: {
      type: 'category',
      data: buckets.map((b) => formatBucketLabel(b, alignmentSeconds)),
      axisLine: { lineStyle: { color: axisColors.axisLine } },
      axisLabel: { color: axisColors.axisLabel, fontSize: 11 },
    },
    yAxis: {
      type: 'value',
      splitLine: { lineStyle: { color: axisColors.splitLine } },
      axisLabel: {
        color: axisColors.axisLabel,
        fontSize: 11,
        formatter: (v: number) => formatLatencyMs(v),
      },
    },
    series: [
      {
        name: 'p50 (Median)',
        type: 'line',
        smooth: 0.25,
        connectNulls: true,
        showSymbol: buckets.length <= 16,
        lineStyle: { width: 2, color: c50 },
        itemStyle: { color: c50 },
        data: p50,
      },
      {
        name: 'p95',
        type: 'line',
        smooth: 0.25,
        connectNulls: true,
        showSymbol: buckets.length <= 16,
        lineStyle: { width: 2.3, color: c95 },
        itemStyle: { color: c95 },
        areaStyle: { color: c95, opacity: theme === 'dark' ? 0.14 : 0.09 },
        data: p95,
      },
      {
        name: 'p99',
        type: 'line',
        smooth: 0.25,
        connectNulls: true,
        showSymbol: buckets.length <= 16,
        lineStyle: { width: 1.8, type: 'dashed', color: c99 },
        itemStyle: { color: c99 },
        data: p99,
      },
    ],
  };
}

function buildHistogramOption(
  histogram: HistogramPayload | null,
  axisColors: ReturnType<typeof buildAxisColors>,
  tooltipStyle: ReturnType<typeof buildTooltipStyle>,
  barColor: string
): EChartsCoreOption {
  if (!histogram) return {};
  const labels = histogram.bucket_counts.map((_, idx) => {
    if (idx === 0) return `<${formatLatencyMs(histogram.bounds[0])}`;
    if (idx >= histogram.bounds.length) return `≥${formatLatencyMs(histogram.bounds[histogram.bounds.length - 1])}`;
    return `${formatLatencyMs(histogram.bounds[idx - 1])}–${formatLatencyMs(histogram.bounds[idx])}`;
  });

  return {
    animationDuration: 360,
    tooltip: {
      ...tooltipStyle,
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      formatter: (params: unknown) => {
        const item = Array.isArray(params) ? params[0] : null;
        if (!item) return '';
        const pct = histogram.count > 0 ? ((Number(item.value) / histogram.count) * 100).toFixed(1) : '0.0';
        return `<div style="font-weight:600">${item.name}</div>
          <div style="margin-top:3px;font-variant-numeric:tabular-nums">${formatCompactNumber(Number(item.value))} requests (${pct}%)</div>`;
      },
    },
    grid: { top: 16, left: 10, right: 16, bottom: 26, containLabel: true },
    xAxis: {
      type: 'category',
      data: labels,
      axisLine: { lineStyle: { color: axisColors.axisLine } },
      axisLabel: { color: axisColors.axisLabel, fontSize: 10.5, rotate: 28 },
    },
    yAxis: {
      type: 'value',
      splitLine: { lineStyle: { color: axisColors.splitLine } },
      axisLabel: {
        color: axisColors.axisLabel,
        fontSize: 11,
        formatter: (v: number) => formatCompactNumber(v),
      },
    },
    series: [
      {
        type: 'bar',
        barMaxWidth: 26,
        itemStyle: { color: barColor, borderRadius: [5, 5, 0, 0] },
        data: histogram.bucket_counts,
      },
    ],
  };
}

export const ReliabilityTab: React.FC<ReliabilityTabProps> = ({ data, analytics, theme }) => {
  const [histView, setHistView] = useState<'ttft' | 'e2e'>('ttft');
  const axisColors = useMemo(() => buildAxisColors(theme), [theme]);
  const tooltipStyle = useMemo(() => buildTooltipStyle(theme), [theme]);

  // 1. Invocations by Response Code stacked bar
  const invocationsOption = useMemo<EChartsCoreOption>(() => {
    const codes = Object.entries(analytics.responseCodeTotals)
      .sort((a, b) => b[1] - a[1])
      .map(([c]) => c);

    const matrix = new Map<string, Map<string, number>>();
    for (const p of analytics.invocationPoints) {
      let row = matrix.get(p.response_code);
      if (!row) {
        row = new Map<string, number>();
        matrix.set(p.response_code, row);
      }
      row.set(p.ts, (row.get(p.ts) ?? 0) + p.count);
    }

    return {
      animationDuration: 360,
      tooltip: {
        ...tooltipStyle,
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (params: unknown) => {
          const items = Array.isArray(params) ? params : [];
          if (items.length === 0) return '';
          const idx = items[0].dataIndex as number;
          const header = formatFullTimestamp(data.buckets[idx] ?? '');
          let total = 0;
          const rows = items
            .filter((it) => Number(it.value) > 0)
            .map((it) => {
              total += Number(it.value);
              return `<div style="display:flex;justify-content:space-between;gap:18px;margin-top:3px;font-variant-numeric:tabular-nums">
                <span><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${it.color};margin-right:6px"></span>HTTP ${it.seriesName}</span>
                <strong>${formatCompactNumber(Number(it.value))}</strong>
              </div>`;
            });
          return `<div style="font-weight:600;margin-bottom:4px">${header}</div>${rows.join('')}
            <div style="border-top:1px solid ${axisColors.splitLine};margin-top:6px;padding-top:5px;display:flex;justify-content:space-between;font-weight:650;font-variant-numeric:tabular-nums">
              <span>Total</span><span>${formatCompactNumber(total)}</span>
            </div>`;
        },
      },
      legend: {
        bottom: 0,
        textStyle: { color: axisColors.legendText, fontSize: 12 },
        icon: 'circle',
        itemWidth: 9,
        itemHeight: 9,
      },
      grid: { top: 18, left: 10, right: 16, bottom: 40, containLabel: true },
      xAxis: {
        type: 'category',
        data: data.buckets.map((b) => formatBucketLabel(b, data.meta.alignment_seconds)),
        axisLine: { lineStyle: { color: axisColors.axisLine } },
        axisLabel: { color: axisColors.axisLabel, fontSize: 11 },
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: axisColors.splitLine } },
        axisLabel: {
          color: axisColors.axisLabel,
          fontSize: 11,
          formatter: (v: number) => formatCompactNumber(v),
        },
      },
      series: codes.map((code, idx) => ({
        name: code,
        type: 'bar',
        stack: 'inv',
        barMaxWidth: 26,
        itemStyle: {
          color: getResponseCodeColor(code, theme),
          borderRadius: idx === codes.length - 1 ? [4, 4, 0, 0] : [0, 0, 0, 0],
        },
        data: data.buckets.map((b) => matrix.get(code)?.get(b) ?? 0),
      })),
    };
  }, [analytics.invocationPoints, analytics.responseCodeTotals, axisColors, data.buckets, data.meta.alignment_seconds, theme, tooltipStyle]);

  const ttftOption = useMemo(
    () =>
      buildPercentileSeriesOption(
        data.buckets,
        data.meta.alignment_seconds,
        analytics.ttftPoints,
        theme,
        axisColors,
        tooltipStyle
      ),
    [analytics.ttftPoints, axisColors, data.buckets, data.meta.alignment_seconds, theme, tooltipStyle]
  );

  const e2eOption = useMemo(
    () =>
      buildPercentileSeriesOption(
        data.buckets,
        data.meta.alignment_seconds,
        analytics.latencyPoints,
        theme,
        axisColors,
        tooltipStyle
      ),
    [analytics.latencyPoints, axisColors, data.buckets, data.meta.alignment_seconds, theme, tooltipStyle]
  );

  const activeHistogram = histView === 'ttft' ? analytics.mergedTtftHistogram : analytics.mergedE2eHistogram;
  const histOption = useMemo(
    () =>
      buildHistogramOption(
        activeHistogram,
        axisColors,
        tooltipStyle,
        histView === 'ttft'
          ? theme === 'dark'
            ? '#BF5AF2'
            : '#9B3FD1'
          : theme === 'dark'
            ? '#0A84FF'
            : '#007AFF'
      ),
    [activeHistogram, axisColors, histView, theme, tooltipStyle]
  );

  const sortedCodes = Object.entries(analytics.responseCodeTotals).sort((a, b) => b[1] - a[1]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.05rem' }}>
      {/* Invocations & Response Codes */}
      <ChartCard
        title="Model Invocations & Response Codes"
        subtitle="Request volume split by HTTP/gRPC response status (200 OK, 429 Quota, 4xx, 5xx)"
        height={295}
        theme={theme}
        isEmpty={analytics.invocationPoints.length === 0}
        emptyMessage="No invocation metrics recorded for the selected filters."
        option={invocationsOption}
        headerRight={
          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
            {sortedCodes.map(([code, count]) => (
              <span
                key={code}
                className="tabular"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                  padding: '0.2rem 0.55rem',
                  borderRadius: 'var(--radius-pill)',
                  background: 'var(--bg-surface-secondary)',
                  border: '1px solid var(--border-subtle)',
                  fontSize: '0.75rem',
                  fontWeight: 600,
                }}
              >
                <span
                  style={{
                    width: '0.45rem',
                    height: '0.45rem',
                    borderRadius: '50%',
                    background: getResponseCodeColor(code, theme),
                  }}
                />
                <span>{code}:</span>
                <span>{formatCompactNumber(count)}</span>
              </span>
            ))}
          </div>
        }
      />

      {/* Latency Percentiles Row */}
      <div className="grid-2">
        <ChartCard
          title="Time to First Token (TTFT)"
          subtitle="Merged Cloud Monitoring histogram percentiles (p50, p95, p99)"
          height={285}
          theme={theme}
          isEmpty={analytics.ttftPoints.length === 0}
          emptyMessage="No first_token_latencies data found (populated primarily on streaming requests)."
          option={ttftOption}
        />
        <ChartCard
          title="End-to-End Invocation Latency"
          subtitle="Total model prediction duration percentiles (p50, p95, p99)"
          height={285}
          theme={theme}
          isEmpty={analytics.latencyPoints.length === 0}
          emptyMessage="No model_invocation_latencies data recorded in this window."
          option={e2eOption}
        />
      </div>

      {/* Merged Distribution Histogram */}
      <ChartCard
        title="Latency Distribution Histogram"
        subtitle={
          activeHistogram
            ? `${formatCompactNumber(activeHistogram.count)} samples · mean ${formatLatencyMs(activeHistogram.mean)}`
            : 'Exact distribution buckets aggregated across active filters'
        }
        height={265}
        theme={theme}
        isEmpty={!activeHistogram}
        emptyMessage="No distribution histogram samples available."
        option={histOption}
        headerRight={
          <div className="segmented-control" role="group" aria-label="Histogram metric toggle">
            <button
              type="button"
              className={`segmented-item pressable ${histView === 'ttft' ? 'is-active' : ''}`}
              style={{
                padding: '0.28rem 0.65rem',
                fontSize: '0.75rem',
                background: histView === 'ttft' ? 'var(--bg-surface)' : 'transparent',
                boxShadow: histView === 'ttft' ? 'var(--shadow-pill)' : 'none',
              }}
              onClick={() => setHistView('ttft')}
            >
              TTFT Distribution
            </button>
            <button
              type="button"
              className={`segmented-item pressable ${histView === 'e2e' ? 'is-active' : ''}`}
              style={{
                padding: '0.28rem 0.65rem',
                fontSize: '0.75rem',
                background: histView === 'e2e' ? 'var(--bg-surface)' : 'transparent',
                boxShadow: histView === 'e2e' ? 'var(--shadow-pill)' : 'none',
              }}
              onClick={() => setHistView('e2e')}
            >
              End-to-End Distribution
            </button>
          </div>
        }
      />
    </div>
  );
};
