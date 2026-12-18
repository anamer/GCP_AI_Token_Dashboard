/** Regions & Characters Tab: GCP regional Input/Output token & latency breakdown plus character_count telemetry. */

import React, { useMemo } from 'react';
import type { EChartsCoreOption } from 'echarts';
import type { DashboardResponse, ThemeMode } from '../types/telemetry';
import type { ComputedAnalytics } from '../utils/analytics';
import {
  formatBucketLabel,
  formatCompactNumber,
  formatCurrency,
  formatFullTimestamp,
  formatLatencyMs,
  formatPercent,
  getSeriesColor,
  getTokenTypeColor,
  getTokenTypeLabel,
} from '../utils/format';
import { buildAxisColors, buildTooltipStyle, ChartCard } from './ChartCard';

interface RegionsTabProps {
  data: DashboardResponse;
  analytics: ComputedAnalytics;
  theme: ThemeMode;
}

const ORDERED_TOKEN_TYPES = ['input', 'output', 'cached', 'thoughts', 'other'] as const;

export const RegionsTab: React.FC<RegionsTabProps> = ({ data, analytics, theme }) => {
  const axisColors = useMemo(() => buildAxisColors(theme), [theme]);
  const tooltipStyle = useMemo(() => buildTooltipStyle(theme), [theme]);

  // 1. Input vs. Output Tokens by GCP Region (stacked horizontal bar)
  const regionBarOption = useMemo<EChartsCoreOption>(() => {
    const ordered = [...analytics.regionRows].reverse();
    const activeTypes = ORDERED_TOKEN_TYPES.filter((tt) =>
      ordered.some((r) =>
        tt === 'input'
          ? r.inputTokens > 0
          : tt === 'output'
            ? r.outputTokens > 0
            : tt === 'cached'
              ? r.cachedTokens > 0
              : tt === 'thoughts'
                ? r.thoughtsTokens > 0
                : r.otherTokens > 0
      )
    );

    return {
      animationDuration: 360,
      tooltip: {
        ...tooltipStyle,
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (params: unknown) => {
          const items = Array.isArray(params) ? params : [];
          if (!items.length) return '';
          const header = items[0].name as string;
          let total = 0;
          const lines = items
            .filter((it) => Number(it.value) > 0)
            .map((it) => {
              const v = Number(it.value);
              total += v;
              return `<div style="display:flex;justify-content:space-between;gap:16px;margin-top:3px;font-variant-numeric:tabular-nums">
                <span><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${it.color};margin-right:6px"></span>${it.seriesName}</span>
                <strong>${formatCompactNumber(v)}</strong>
              </div>`;
            });
          return `<div style="font-weight:600;margin-bottom:4px">${header}</div>${lines.join('')}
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
      grid: { top: 10, left: 10, right: 26, bottom: 38, containLabel: true },
      xAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: axisColors.splitLine } },
        axisLabel: {
          color: axisColors.axisLabel,
          fontSize: 11,
          formatter: (v: number) => formatCompactNumber(v),
        },
      },
      yAxis: {
        type: 'category',
        data: ordered.map((r) => r.location),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: axisColors.legendText, fontSize: 11.5 },
      },
      series: activeTypes.map((tt, idx) => ({
        name: getTokenTypeLabel(tt),
        type: 'bar',
        stack: 'region_io',
        barMaxWidth: 20,
        itemStyle: {
          color: getTokenTypeColor(tt, theme),
          borderRadius: idx === activeTypes.length - 1 ? [0, 6, 6, 0] : [0, 0, 0, 0],
        },
        data: ordered.map((r) =>
          tt === 'input'
            ? r.inputTokens
            : tt === 'output'
              ? r.outputTokens
              : tt === 'cached'
                ? r.cachedTokens
                : tt === 'thoughts'
                  ? r.thoughtsTokens
                  : r.otherTokens
        ),
      })),
    };
  }, [analytics.regionRows, axisColors, theme, tooltipStyle]);

  // 2. Regional Latency Comparison (P95 TTFT vs P95 E2E)
  const regionLatencyOption = useMemo<EChartsCoreOption>(() => {
    const locs = analytics.regionRows.map((r) => r.location);
    return {
      animationDuration: 360,
      tooltip: {
        ...tooltipStyle,
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (params: unknown) => {
          const items = Array.isArray(params) ? params : [];
          if (!items.length) return '';
          const header = items[0].name as string;
          const rows = items.map(
            (it) => `<div style="display:flex;justify-content:space-between;gap:16px;margin-top:3px;font-variant-numeric:tabular-nums">
              <span><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${it.color};margin-right:6px"></span>${it.seriesName}</span>
              <strong>${formatLatencyMs(it.value === null ? null : Number(it.value))}</strong>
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
      grid: { top: 16, left: 10, right: 16, bottom: 38, containLabel: true },
      xAxis: {
        type: 'category',
        data: locs,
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
          name: 'P95 TTFT',
          type: 'bar',
          barMaxWidth: 20,
          itemStyle: { color: theme === 'dark' ? '#BF5AF2' : '#9B3FD1', borderRadius: [5, 5, 0, 0] },
          data: analytics.regionRows.map((r) => r.ttftP95 ?? 0),
        },
        {
          name: 'P95 End-to-End',
          type: 'bar',
          barMaxWidth: 20,
          itemStyle: { color: theme === 'dark' ? '#0A84FF' : '#007AFF', borderRadius: [5, 5, 0, 0] },
          data: analytics.regionRows.map((r) => r.e2eP95 ?? 0),
        },
      ],
    };
  }, [analytics.regionRows, axisColors, theme, tooltipStyle]);

  // 3. Character Count Over Time
  const charOption = useMemo<EChartsCoreOption>(() => {
    const types = Array.from(new Set(analytics.characterPoints.map((p) => p.char_type))).sort();
    const matrix = new Map<string, Map<string, number>>();
    for (const p of analytics.characterPoints) {
      let row = matrix.get(p.char_type);
      if (!row) {
        row = new Map<string, number>();
        matrix.set(p.char_type, row);
      }
      row.set(p.ts, (row.get(p.ts) ?? 0) + p.count);
    }

    return {
      animationDuration: 360,
      tooltip: {
        ...tooltipStyle,
        trigger: 'axis',
        formatter: (params: unknown) => {
          const items = Array.isArray(params) ? params : [];
          if (!items.length) return '';
          const idx = items[0].dataIndex as number;
          const header = formatFullTimestamp(data.buckets[idx] ?? '');
          const rows = items
            .filter((it) => Number(it.value) > 0)
            .map(
              (it) => `<div style="display:flex;justify-content:space-between;gap:16px;margin-top:3px;font-variant-numeric:tabular-nums">
                <span><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${it.color};margin-right:6px"></span>${it.seriesName}</span>
                <strong>${formatCompactNumber(Number(it.value))} chars</strong>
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
      series: types.map((ct) => {
        const color = getTokenTypeColor(ct, theme);
        return {
          name: `${getTokenTypeLabel(ct)} Characters`,
          type: 'line',
          stack: 'chars',
          smooth: 0.25,
          showSymbol: data.buckets.length <= 16,
          lineStyle: { width: 2, color },
          itemStyle: { color },
          areaStyle: { color, opacity: theme === 'dark' ? 0.28 : 0.18 },
          data: data.buckets.map((b) => matrix.get(ct)?.get(b) ?? 0),
        };
      }),
    };
  }, [analytics.characterPoints, axisColors, data.buckets, data.meta.alignment_seconds, theme, tooltipStyle]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.05rem' }}>
      <div className="grid-2">
        <ChartCard
          title="Input vs. Output Tokens by GCP Region"
          subtitle="Token volume stacked by type across global and regional serving endpoints"
          height={285}
          theme={theme}
          isEmpty={analytics.regionRows.length === 0}
          option={regionBarOption}
        />
        <ChartCard
          title="Regional P95 Latency Comparison"
          subtitle="Compare TTFT and end-to-end latency across serving locations"
          height={285}
          theme={theme}
          isEmpty={analytics.regionRows.every((r) => r.ttftP95 === null && r.e2eP95 === null)}
          option={regionLatencyOption}
        />
      </div>

      {/* Regional Breakdown Table */}
      <section className="surface-card">
        <div className="card-header">
          <div>
            <h3 className="card-title">Regional Serving Summary</h3>
            <p className="card-subtitle">
              Endpoint location breakdown across input, output, and total tokens, spend, requests, latency, and characters
            </p>
          </div>
        </div>
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>Region / Location</th>
                <th className="num">Models</th>
                <th className="num">Input Tokens</th>
                <th className="num">Output Tokens</th>
                <th className="num">Total Tokens</th>
                <th className="num">Est. Spend</th>
                <th className="num">Invocations</th>
                <th className="num">Error Rate</th>
                <th className="num">P95 TTFT</th>
                <th className="num">P95 E2E</th>
                <th className="num">Characters</th>
              </tr>
            </thead>
            <tbody>
              {analytics.regionRows.map((row, idx) => (
                <tr key={row.location}>
                  <td>
                    <div className="model-cell">
                      <span className="model-dot" style={{ background: getSeriesColor(idx, theme) }} />
                      <span className="model-name-primary mono">{row.location}</span>
                    </div>
                  </td>
                  <td className="num tabular">{row.models.length}</td>
                  <td className="num tabular" style={{ color: 'var(--accent)', fontWeight: 550 }}>
                    {formatCompactNumber(row.inputTokens)}
                  </td>
                  <td className="num tabular" style={{ color: 'var(--indigo)', fontWeight: 550 }}>
                    {formatCompactNumber(row.outputTokens)}
                  </td>
                  <td className="num tabular" style={{ fontWeight: 650 }}>
                    {formatCompactNumber(row.totalTokens)}
                  </td>
                  <td className="num tabular">{formatCurrency(row.estimatedCost)}</td>
                  <td className="num tabular">{formatCompactNumber(row.invocations)}</td>
                  <td className="num tabular">{formatPercent(row.errorRatePct, 2)}</td>
                  <td className="num tabular">{formatLatencyMs(row.ttftP95)}</td>
                  <td className="num tabular">{formatLatencyMs(row.e2eP95)}</td>
                  <td className="num tabular">
                    {row.totalCharacters > 0 ? formatCompactNumber(row.totalCharacters) : '—'}
                  </td>
                </tr>
              ))}
              {analytics.regionRows.length === 0 && (
                <tr>
                  <td colSpan={11} style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-tertiary)' }}>
                    No regional data available for active filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Character Count Telemetry */}
      <ChartCard
        title="Character Count Consumption"
        subtitle={
          analytics.kpis.totalCharacters > 0
            ? `${formatCompactNumber(analytics.kpis.totalCharacters)} total characters processed (publisher/online_serving/character_count)`
            : 'Tracks aiplatform.googleapis.com/publisher/online_serving/character_count where emitted'
        }
        height={265}
        theme={theme}
        isEmpty={analytics.characterPoints.length === 0}
        emptyMessage="No character_count metrics emitted for the currently filtered models (newer models primarily report token_count)."
        option={charOption}
      />
    </div>
  );
};
