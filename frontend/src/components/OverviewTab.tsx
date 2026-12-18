/** Overview Tab: Token timelines, dedicated Input vs. Output comparison charts, spend share, and top models table. */

import React, { useMemo, useState } from 'react';
import type { EChartsCoreOption } from 'echarts';
import { ArrowUpRight, ChevronRight } from 'lucide-react';
import type { DashboardResponse, ThemeMode } from '../types/telemetry';
import type { ComputedAnalytics } from '../utils/analytics';
import {
  formatBucketLabel,
  formatCompactNumber,
  formatCurrency,
  formatFullTimestamp,
  formatLatencyMs,
  getSeriesColor,
  getTokenTypeColor,
  getTokenTypeLabel,
} from '../utils/format';
import { buildAxisColors, buildTooltipStyle, ChartCard } from './ChartCard';

type GroupByMode = 'model' | 'token_type' | 'location';
type ChartKind = 'area' | 'bar';

interface OverviewTabProps {
  data: DashboardResponse;
  analytics: ComputedAnalytics;
  theme: ThemeMode;
  onSelectModel: (model: string) => void;
  onJumpToModels: () => void;
}

const ORDERED_TOKEN_TYPES = ['input', 'output', 'cached', 'thoughts', 'other'] as const;

export const OverviewTab: React.FC<OverviewTabProps> = ({
  data,
  analytics,
  theme,
  onSelectModel,
  onJumpToModels,
}) => {
  const [groupBy, setGroupBy] = useState<GroupByMode>('token_type');
  const [chartKind, setChartKind] = useState<ChartKind>('area');

  const axisColors = useMemo(() => buildAxisColors(theme), [theme]);
  const tooltipStyle = useMemo(() => buildTooltipStyle(theme), [theme]);

  // 1. Primary Token Consumption Over Time (defaults to Input / Output / Cached / Thoughts split)
  const timelineOption = useMemo<EChartsCoreOption>(() => {
    const buckets = data.buckets;
    const xLabels = buckets.map((b) => formatBucketLabel(b, data.meta.alignment_seconds));

    const totalsByKey = new Map<string, number>();
    const matrix = new Map<string, Map<string, number>>();

    for (const pt of analytics.tokenPoints) {
      const key =
        groupBy === 'model' ? pt.model : groupBy === 'token_type' ? pt.token_type : pt.location;
      totalsByKey.set(key, (totalsByKey.get(key) ?? 0) + pt.count);
      let row = matrix.get(key);
      if (!row) {
        row = new Map<string, number>();
        matrix.set(key, row);
      }
      row.set(pt.ts, (row.get(pt.ts) ?? 0) + pt.count);
    }

    const keys =
      groupBy === 'token_type'
        ? ORDERED_TOKEN_TYPES.filter((k) => (totalsByKey.get(k) ?? 0) > 0)
        : Array.from(totalsByKey.entries())
            .sort((a, b) => b[1] - a[1])
            .map(([k]) => k);

    const series = keys.map((key, idx) => {
      const color =
        groupBy === 'token_type' ? getTokenTypeColor(key, theme) : getSeriesColor(idx, theme);
      const displayName = groupBy === 'token_type' ? `${getTokenTypeLabel(key)} Tokens` : key;
      const row = matrix.get(key);
      const values = buckets.map((b) => row?.get(b) ?? 0);

      if (chartKind === 'bar') {
        return {
          name: displayName,
          type: 'bar',
          stack: 'tokens',
          barMaxWidth: 28,
          emphasis: { focus: 'series' },
          itemStyle: { color, borderRadius: idx === keys.length - 1 ? [4, 4, 0, 0] : [0, 0, 0, 0] },
          data: values,
        };
      }

      return {
        name: displayName,
        type: 'line',
        stack: 'tokens',
        smooth: 0.25,
        showSymbol: buckets.length <= 16,
        symbolSize: 5,
        lineStyle: { width: 2, color },
        itemStyle: { color },
        areaStyle: { color, opacity: theme === 'dark' ? 0.34 : 0.22 },
        emphasis: { focus: 'series' },
        data: values,
      };
    });

    return {
      animationDuration: 360,
      tooltip: {
        ...tooltipStyle,
        trigger: 'axis',
        axisPointer: { type: chartKind === 'bar' ? 'shadow' : 'line' },
        formatter: (params: unknown) => {
          const items = Array.isArray(params) ? params : [];
          if (items.length === 0) return '';
          const idx = items[0].dataIndex as number;
          const header = formatFullTimestamp(buckets[idx] ?? '');
          let total = 0;
          const lines = items
            .filter((it) => Number(it.value) > 0)
            .sort((a, b) => Number(b.value) - Number(a.value))
            .map((it) => {
              const v = Number(it.value);
              total += v;
              return `<div style="display:flex;justify-content:space-between;gap:18px;margin-top:3px;font-variant-numeric:tabular-nums">
                <span><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${it.color};margin-right:6px"></span>${it.seriesName}</span>
                <strong>${formatCompactNumber(v)}</strong>
              </div>`;
            });
          return `<div style="font-weight:600;margin-bottom:4px">${header}</div>
            ${lines.join('')}
            <div style="border-top:1px solid ${axisColors.splitLine};margin-top:6px;padding-top:5px;display:flex;justify-content:space-between;font-weight:650;font-variant-numeric:tabular-nums">
              <span>Total</span><span>${formatCompactNumber(total)}</span>
            </div>`;
        },
      },
      legend: {
        type: 'scroll',
        bottom: 0,
        textStyle: { color: axisColors.legendText, fontSize: 12 },
        icon: 'circle',
        itemWidth: 9,
        itemHeight: 9,
      },
      grid: { top: 18, left: 12, right: 16, bottom: 42, containLabel: true },
      xAxis: {
        type: 'category',
        data: xLabels,
        boundaryGap: chartKind === 'bar',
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
      series,
    };
  }, [analytics.tokenPoints, axisColors, chartKind, data.buckets, data.meta.alignment_seconds, groupBy, theme, tooltipStyle]);

  // 2. Input vs. Output Tokens by Model (stacked horizontal bar)
  const modelInOutOption = useMemo<EChartsCoreOption>(() => {
    const top = analytics.modelRows.slice(0, 8).reverse();
    const activeTypes = ORDERED_TOKEN_TYPES.filter((tt) =>
      top.some((r) =>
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
              return `<div style="display:flex;justify-content:space-between;gap:18px;margin-top:3px;font-variant-numeric:tabular-nums">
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
      grid: { top: 8, left: 8, right: 24, bottom: 38, containLabel: true },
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
        data: top.map((r) => r.model),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: axisColors.legendText, fontSize: 11.5 },
      },
      series: activeTypes.map((tt, idx) => ({
        name: getTokenTypeLabel(tt),
        type: 'bar',
        stack: 'model_io',
        barMaxWidth: 18,
        itemStyle: {
          color: getTokenTypeColor(tt, theme),
          borderRadius: idx === activeTypes.length - 1 ? [0, 5, 5, 0] : [0, 0, 0, 0],
        },
        data: top.map((r) =>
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
  }, [analytics.modelRows, axisColors, theme, tooltipStyle]);

  // 3. Token Type Composition Donut
  const tokenMixOption = useMemo<EChartsCoreOption>(() => {
    const entries = ORDERED_TOKEN_TYPES.map((k) => [k, analytics.kpis.tokensByType[k] ?? 0] as const).filter(
      ([, count]) => count > 0
    );

    return {
      animationDuration: 360,
      tooltip: {
        ...tooltipStyle,
        trigger: 'item',
        formatter: (p: { name: string; value: number; percent: number }) =>
          `<div style="font-weight:600">${p.name}</div>
           <div style="margin-top:2px;font-variant-numeric:tabular-nums">${formatCompactNumber(p.value)} tokens (${p.percent}%)</div>`,
      },
      legend: {
        bottom: 0,
        textStyle: { color: axisColors.legendText, fontSize: 12 },
        icon: 'circle',
        itemWidth: 9,
        itemHeight: 9,
        formatter: (name: string) => {
          const match = entries.find(([k]) => getTokenTypeLabel(k) === name);
          return match ? `${name}: ${formatCompactNumber(match[1])}` : name;
        },
      },
      series: [
        {
          name: 'Token Type',
          type: 'pie',
          radius: ['52%', '76%'],
          center: ['50%', '43%'],
          avoidLabelOverlap: true,
          itemStyle: {
            borderRadius: 6,
            borderColor: theme === 'dark' ? '#14161C' : '#FFFFFF',
            borderWidth: 2,
          },
          label: { show: false },
          emphasis: { scale: true, scaleSize: 5 },
          data: entries.map(([key, value]) => ({
            name: getTokenTypeLabel(key),
            value,
            itemStyle: { color: getTokenTypeColor(key, theme) },
          })),
        },
      ],
    };
  }, [analytics.kpis.tokensByType, axisColors.legendText, theme, tooltipStyle]);

  // 4. Estimated Spend by Model Horizontal Bar
  const spendOption = useMemo<EChartsCoreOption>(() => {
    const priced = analytics.modelRows
      .filter((r) => r.estimatedCost !== null && r.estimatedCost > 0)
      .sort((a, b) => (b.estimatedCost ?? 0) - (a.estimatedCost ?? 0))
      .slice(0, 8)
      .reverse();

    return {
      animationDuration: 360,
      tooltip: {
        ...tooltipStyle,
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (params: unknown) => {
          const item = Array.isArray(params) ? params[0] : null;
          if (!item) return '';
          return `<div style="font-weight:600">${item.name}</div>
            <div style="margin-top:3px;font-variant-numeric:tabular-nums">Est. List Spend: <strong>${formatCurrency(Number(item.value))}</strong></div>`;
        },
      },
      grid: { top: 8, left: 8, right: 26, bottom: 8, containLabel: true },
      xAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: axisColors.splitLine } },
        axisLabel: {
          color: axisColors.axisLabel,
          fontSize: 11,
          formatter: (v: number) => formatCurrency(v),
        },
      },
      yAxis: {
        type: 'category',
        data: priced.map((r) => r.model),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: axisColors.legendText, fontSize: 11.5 },
      },
      series: [
        {
          type: 'bar',
          barMaxWidth: 18,
          data: priced.map((r, i) => ({
            value: Number((r.estimatedCost ?? 0).toFixed(4)),
            itemStyle: {
              color: getSeriesColor(priced.length - 1 - i, theme),
              borderRadius: [0, 6, 6, 0],
            },
          })),
        },
      ],
    };
  }, [analytics.modelRows, axisColors, theme, tooltipStyle]);

  const topModels = analytics.modelRows.slice(0, 6);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.05rem' }}>
      {/* Primary Consumption Timeline (Input / Output / Cached / Thoughts by default, switchable to Model or Region) */}
      <ChartCard
        title="Token Consumption Over Time"
        subtitle={`Input ${formatCompactNumber(analytics.kpis.inputTokens)} · Output ${formatCompactNumber(analytics.kpis.outputTokens)} · ${data.meta.granularity_label} buckets`}
        height={330}
        theme={theme}
        isEmpty={analytics.tokenPoints.length === 0}
        emptyMessage="No token consumption matches your active filters."
        option={timelineOption}
        headerRight={
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            <div className="segmented-control" role="group" aria-label="Group timeline by">
              {(
                [
                  ['token_type', 'Input / Output'],
                  ['model', 'By Model'],
                  ['location', 'By Region'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className={`segmented-item pressable ${groupBy === id ? 'is-active' : ''}`}
                  style={{
                    padding: '0.28rem 0.62rem',
                    fontSize: '0.75rem',
                    background: groupBy === id ? 'var(--bg-surface)' : 'transparent',
                    boxShadow: groupBy === id ? 'var(--shadow-pill)' : 'none',
                  }}
                  onClick={() => setGroupBy(id)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="segmented-control" role="group" aria-label="Chart visual style">
              {(
                [
                  ['area', 'Area'],
                  ['bar', 'Stacked Bar'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className={`segmented-item pressable ${chartKind === id ? 'is-active' : ''}`}
                  style={{
                    padding: '0.28rem 0.62rem',
                    fontSize: '0.75rem',
                    background: chartKind === id ? 'var(--bg-surface)' : 'transparent',
                    boxShadow: chartKind === id ? 'var(--shadow-pill)' : 'none',
                  }}
                  onClick={() => setChartKind(id)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        }
      />

      {/* Input vs. Output by Model & Token Composition */}
      <div className="grid-3-2">
        <ChartCard
          title="Input vs. Output Tokens by Model"
          subtitle="Per-model comparison across input, output, cached, and thinking tokens"
          height={280}
          theme={theme}
          isEmpty={analytics.modelRows.length === 0}
          option={modelInOutOption}
          onPointClick={(p) => {
            const name = (p as { name?: string })?.name;
            if (name) onSelectModel(name);
          }}
        />
        <ChartCard
          title="Token Composition"
          subtitle="Share and exact totals for Input, Output, Cached, and Thoughts"
          height={280}
          theme={theme}
          isEmpty={analytics.kpis.totalTokens === 0}
          option={tokenMixOption}
        />
      </div>

      {/* Estimated Spend by Model */}
      <ChartCard
        title="Estimated List Spend by Model"
        subtitle={
          analytics.kpis.inputCost !== null && analytics.kpis.outputCost !== null
            ? `Input/Cached: ${formatCurrency(analytics.kpis.inputCost)} · Output/Thoughts: ${formatCurrency(analytics.kpis.outputCost)} (built-in Vertex AI list pricing)`
            : 'Built-in Vertex AI list pricing applied to input, output, cached, and reasoning tokens'
        }
        height={250}
        theme={theme}
        isEmpty={analytics.modelRows.every((r) => !r.estimatedCost)}
        emptyMessage="No priced models found in this view (unrecognized models are shown as Unpriced)."
        option={spendOption}
        onPointClick={(p) => {
          const name = (p as { name?: string })?.name;
          if (name) onSelectModel(name);
        }}
      />

      {/* Top Models Quick Table with Explicit Input & Output Token Columns */}
      <section className="surface-card">
        <div className="card-header">
          <div>
            <h3 className="card-title">Top Publisher Models</h3>
            <p className="card-subtitle">
              Input, output, and total token consumption — click any row to open the fluid inspection drawer
            </p>
          </div>
          {analytics.modelRows.length > 0 && (
            <button
              type="button"
              className="btn-surface pressable"
              style={{ height: '1.95rem', fontSize: '0.78rem' }}
              onClick={onJumpToModels}
            >
              <span>All {analytics.modelRows.length} Models</span>
              <ArrowUpRight size={13} />
            </button>
          )}
        </div>
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>Model</th>
                <th>Mix</th>
                <th className="num">Input Tokens</th>
                <th className="num">Output Tokens</th>
                <th className="num">Total Tokens</th>
                <th className="num">Est. Spend</th>
                <th className="num">Invocations</th>
                <th className="num">P95 TTFT</th>
                <th className="num">P95 E2E</th>
                <th aria-label="Inspect" />
              </tr>
            </thead>
            <tbody>
              {topModels.map((row, idx) => {
                const total = Math.max(row.totalTokens, 1);
                return (
                  <tr
                    key={row.model}
                    className="clickable-row"
                    onClick={() => onSelectModel(row.model)}
                  >
                    <td>
                      <div className="model-cell">
                        <span
                          className="model-dot"
                          style={{ background: getSeriesColor(idx, theme) }}
                        />
                        <span className="model-name-primary mono">{row.model}</span>
                        <span className="model-family-tag">{row.family}</span>
                      </div>
                    </td>
                    <td>
                      <div
                        className="token-mix-bar"
                        title={`Input ${formatCompactNumber(row.inputTokens)} · Output ${formatCompactNumber(row.outputTokens)} · Cached ${formatCompactNumber(row.cachedTokens)} · Thoughts ${formatCompactNumber(row.thoughtsTokens)}`}
                      >
                        <span
                          style={{
                            width: `${(row.inputTokens / total) * 100}%`,
                            background: getTokenTypeColor('input', theme),
                          }}
                        />
                        <span
                          style={{
                            width: `${(row.outputTokens / total) * 100}%`,
                            background: getTokenTypeColor('output', theme),
                          }}
                        />
                        <span
                          style={{
                            width: `${(row.cachedTokens / total) * 100}%`,
                            background: getTokenTypeColor('cached', theme),
                          }}
                        />
                        <span
                          style={{
                            width: `${(row.thoughtsTokens / total) * 100}%`,
                            background: getTokenTypeColor('thoughts', theme),
                          }}
                        />
                      </div>
                    </td>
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
                    <td className="num tabular">{formatLatencyMs(row.ttftP95)}</td>
                    <td className="num tabular">{formatLatencyMs(row.e2eP95)}</td>
                    <td style={{ textAlign: 'right', color: 'var(--text-tertiary)' }}>
                      <ChevronRight size={15} />
                    </td>
                  </tr>
                );
              })}
              {topModels.length === 0 && (
                <tr>
                  <td colSpan={10} style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-tertiary)' }}>
                    No models recorded for the selected filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
