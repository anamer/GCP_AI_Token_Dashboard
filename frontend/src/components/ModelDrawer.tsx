/**
 * Fluid Apple-Design Slide-Over Inspection Drawer
 *
 * Implements WWDC Designing Fluid Interfaces physics:
 * - Symmetric right-edge enter/exit path
 * - 1:1 Pointer Events direct manipulation with setPointerCapture & grab-offset tracking
 * - Progressive rubber-banding when dragged past the resting left edge
 * - Velocity ring-buffer & exponential-decay momentum projection (projectMomentum)
 * - Velocity handoff into interruptible Motion springs (mid-flight re-grab supported)
 * - Reduced-motion accessible cross-fade fallback
 */

import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { animate, AnimatePresence, motion, useMotionValue, useTransform } from 'motion/react';
import type { AnimationPlaybackControls } from 'motion/react';
import type { EChartsCoreOption } from 'echarts';
import { X } from 'lucide-react';
import type { DashboardResponse, ThemeMode } from '../types/telemetry';
import type { ComputedAnalytics } from '../utils/analytics';
import {
  formatBucketLabel,
  formatCompactNumber,
  formatCurrency,
  formatExactNumber,
  formatFullTimestamp,
  formatLatencyMs,
  formatPercent,
  getResponseCodeColor,
  getTokenTypeColor,
  getTokenTypeLabel,
} from '../utils/format';
import {
  APPLE_SPRING_MOMENTUM,
  APPLE_SPRING_SMOOTH,
  prefersReducedMotion,
  projectMomentum,
  rubberband,
} from '../utils/spring';
import { buildAxisColors, buildTooltipStyle, ChartCard } from './ChartCard';

interface ModelDrawerProps {
  modelName: string | null;
  data: DashboardResponse | null;
  analytics: ComputedAnalytics | null;
  theme: ThemeMode;
  onClose: () => void;
}

interface VelocitySample {
  x: number;
  t: number;
}

export const ModelDrawer: React.FC<ModelDrawerProps> = ({
  modelName,
  data,
  analytics,
  theme,
  onClose,
}) => {
  const reduced = prefersReducedMotion();
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const animRef = useRef<AnimationPlaybackControls | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startClientX: number;
    startSheetX: number;
    samples: VelocitySample[];
  }>({ active: false, pointerId: null, startClientX: 0, startSheetX: 0, samples: [] });

  const x = useMotionValue(0);
  const scrimOpacity = useTransform(x, [0, 560], [1, 0]);

  // Reset horizontal offset cleanly whenever a model opens
  useEffect(() => {
    if (modelName) {
      animRef.current?.stop();
      x.set(0);
    }
  }, [modelName, x]);

  // Escape key dismissal
  useEffect(() => {
    if (!modelName) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modelName, onClose]);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (reduced || e.button !== 0) return;
      // Ignore clicks on close button inside header
      if ((e.target as HTMLElement).closest('button')) return;

      // Interrupt any in-flight spring cleanly from live presentation value
      animRef.current?.stop();
      e.currentTarget.setPointerCapture(e.pointerId);

      const liveX = x.get();
      dragStateRef.current = {
        active: true,
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startSheetX: liveX,
        samples: [{ x: liveX, t: performance.now() }],
      };
    },
    [reduced, x]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      const state = dragStateRef.current;
      if (!state.active || state.pointerId !== e.pointerId) return;

      const sheetWidth = sheetRef.current?.getBoundingClientRect().width || 560;
      const delta = e.clientX - state.startClientX;
      const rawX = state.startSheetX + delta;

      // 1:1 tracking rightward; soft rubber-band past left resting edge (0)
      const nextX = rawX < 0 ? rubberband(rawX, sheetWidth, 0.55) : rawX;
      x.set(nextX);

      const now = performance.now();
      state.samples.push({ x: rawX, t: now });
      // Retain trailing 100ms window for crisp release velocity
      const cutoff = now - 100;
      while (state.samples.length > 2 && state.samples[0].t < cutoff) {
        state.samples.shift();
      }
    },
    [x]
  );

  const finishDrag = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      const state = dragStateRef.current;
      if (!state.active || state.pointerId !== e.pointerId) return;
      state.active = false;
      state.pointerId = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }

      const sheetWidth = sheetRef.current?.getBoundingClientRect().width || 560;
      const currentX = x.get();

      // Compute px/s release velocity from recent pointer samples
      let velocity = 0;
      if (state.samples.length >= 2) {
        const first = state.samples[0];
        const last = state.samples[state.samples.length - 1];
        const dt = (last.t - first.t) / 1000;
        if (dt > 0.004) {
          velocity = (last.x - first.x) / dt;
        }
      }

      // Project resting endpoint using Apple's exponential decay formula
      const projected = currentX + projectMomentum(velocity, 0.994);
      const shouldDismiss = projected > sheetWidth * 0.36;

      if (shouldDismiss) {
        animRef.current = animate(x, sheetWidth + 32, {
          type: 'spring',
          bounce: 0,
          duration: 0.3,
          velocity,
          onComplete: () => {
            onClose();
          },
        });
      } else {
        // Momentum-driven snap back with velocity handoff
        const hadFlick = Math.abs(velocity) > 180;
        animRef.current = animate(x, 0, {
          ...(hadFlick ? APPLE_SPRING_MOMENTUM : APPLE_SPRING_SMOOTH),
          velocity,
        });
      }
    },
    [onClose, x]
  );

  const modelSummary = useMemo(() => {
    if (!modelName || !analytics) return null;
    return analytics.modelRows.find((r) => r.model === modelName) ?? null;
  }, [analytics, modelName]);

  const axisColors = useMemo(() => buildAxisColors(theme), [theme]);
  const tooltipStyle = useMemo(() => buildTooltipStyle(theme), [theme]);

  const modelTimelineOption = useMemo<EChartsCoreOption>(() => {
    if (!modelName || !data || !analytics) return {};
    const pts = analytics.tokenPoints.filter((p) => p.model === modelName);
    const orderedTypes = ['input', 'output', 'cached', 'thoughts', 'other'];
    const presentSet = new Set(pts.map((p) => p.token_type));
    const types = [
      ...orderedTypes.filter((t) => presentSet.has(t)),
      ...Array.from(presentSet).filter((t) => !orderedTypes.includes(t)).sort(),
    ];

    const matrix = new Map<string, Map<string, number>>();
    const activeBucketSet = new Set<string>();
    for (const p of pts) {
      if (p.count > 0) activeBucketSet.add(p.ts);
      let row = matrix.get(p.token_type);
      if (!row) {
        row = new Map<string, number>();
        matrix.set(p.token_type, row);
      }
      row.set(p.ts, (row.get(p.ts) ?? 0) + p.count);
    }

    // Use stacked bars when traffic is sparse (<=3 active buckets) so single-bucket spikes render cleanly
    const useBar = activeBucketSet.size <= 3;

    return {
      animationDuration: 300,
      tooltip: {
        ...tooltipStyle,
        trigger: 'axis',
        axisPointer: { type: useBar ? 'shadow' : 'line' },
        formatter: (params: unknown) => {
          const items = Array.isArray(params) ? params : [];
          if (!items.length) return '';
          const idx = items[0].dataIndex as number;
          const header = formatFullTimestamp(data.buckets[idx] ?? '');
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
          if (!lines.length) {
            return `<div style="font-weight:600">${header}</div><div style="margin-top:2px;opacity:0.7">No tokens</div>`;
          }
          return `<div style="font-weight:600;margin-bottom:4px">${header}</div>${lines.join('')}
            <div style="border-top:1px solid ${axisColors.splitLine};margin-top:6px;padding-top:5px;display:flex;justify-content:space-between;font-weight:650;font-variant-numeric:tabular-nums">
              <span>Total</span><span>${formatCompactNumber(total)}</span>
            </div>`;
        },
      },
      legend: {
        bottom: 0,
        textStyle: { color: axisColors.legendText, fontSize: 11.5 },
        icon: 'circle',
        itemWidth: 8,
        itemHeight: 8,
      },
      grid: { top: 14, left: 8, right: 14, bottom: 38, containLabel: true },
      xAxis: {
        type: 'category',
        data: data.buckets.map((b) => formatBucketLabel(b, data.meta.alignment_seconds)),
        boundaryGap: useBar,
        axisLine: { lineStyle: { color: axisColors.axisLine } },
        axisLabel: { color: axisColors.axisLabel, fontSize: 10.5 },
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: axisColors.splitLine } },
        axisLabel: {
          color: axisColors.axisLabel,
          fontSize: 10.5,
          formatter: (v: number) => formatCompactNumber(v),
        },
      },
      series: types.map((tt, idx) => {
        const color = getTokenTypeColor(tt, theme);
        const seriesData = data.buckets.map((b) => matrix.get(tt)?.get(b) ?? 0);
        if (useBar) {
          return {
            name: getTokenTypeLabel(tt),
            type: 'bar',
            stack: 'm',
            barMaxWidth: 24,
            itemStyle: {
              color,
              borderRadius: idx === types.length - 1 ? [4, 4, 0, 0] : [0, 0, 0, 0],
            },
            data: seriesData,
          };
        }
        return {
          name: getTokenTypeLabel(tt),
          type: 'line',
          stack: 'm',
          smooth: 0.25,
          showSymbol: data.buckets.length <= 16,
          symbolSize: 5,
          lineStyle: { width: 1.9, color },
          itemStyle: { color },
          areaStyle: { color, opacity: theme === 'dark' ? 0.3 : 0.2 },
          data: seriesData,
        };
      }),
    };
  }, [analytics, axisColors, data, modelName, theme, tooltipStyle]);

  const modelRegionSplit = useMemo(() => {
    if (!modelName || !analytics) return [];
    const byLoc = new Map<string, number>();
    for (const p of analytics.tokenPoints) {
      if (p.model !== modelName) continue;
      byLoc.set(p.location, (byLoc.get(p.location) ?? 0) + p.count);
    }
    const total = Array.from(byLoc.values()).reduce((a, b) => a + b, 0) || 1;
    return Array.from(byLoc.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([loc, count]) => ({ loc, count, pct: (count / total) * 100 }));
  }, [analytics, modelName]);

  const modelCodes = useMemo(() => {
    if (!modelName || !analytics) return [];
    const byCode = new Map<string, number>();
    for (const p of analytics.invocationPoints) {
      if (p.model !== modelName) continue;
      byCode.set(p.response_code, (byCode.get(p.response_code) ?? 0) + p.count);
    }
    return Array.from(byCode.entries()).sort((a, b) => b[1] - a[1]);
  }, [analytics, modelName]);

  return (
    <AnimatePresence>
      {modelName && modelSummary && (
        <>
          <motion.div
            className="drawer-scrim"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            style={{ opacity: reduced ? undefined : scrimOpacity }}
            onClick={onClose}
            aria-hidden="true"
          />

          <motion.aside
            ref={sheetRef}
            className="drawer-sheet"
            role="dialog"
            aria-modal="true"
            aria-label={`Inspect ${modelSummary.model}`}
            initial={reduced ? { opacity: 0 } : { x: '104%', opacity: 0.85 }}
            animate={reduced ? { opacity: 1 } : { x: 0, opacity: 1 }}
            exit={reduced ? { opacity: 0 } : { x: '104%', opacity: 0.85 }}
            transition={reduced ? { duration: 0.16 } : APPLE_SPRING_SMOOTH}
            style={reduced ? undefined : { x }}
          >
            {/* Left-edge drag handle for 1:1 swipe-to-dismiss */}
            <div
              className="drawer-grab-strip"
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={finishDrag}
              onPointerCancel={finishDrag}
              title="Drag right to dismiss"
            >
              <div className="drawer-grab-pill" />
            </div>

            <div
              className="drawer-header"
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={finishDrag}
              onPointerCancel={finishDrag}
            >
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <h2
                    className="mono"
                    style={{
                      margin: 0,
                      fontSize: '1.08rem',
                      fontWeight: 700,
                      letterSpacing: '-0.02em',
                    }}
                  >
                    {modelSummary.model}
                  </h2>
                  <span className="model-family-tag">{modelSummary.family}</span>
                </div>
                <p style={{ margin: '0.25rem 0 0', fontSize: '0.78rem', color: 'var(--text-tertiary)' }}>
                  Drag header or edge right to dismiss · {modelSummary.locations.join(', ')}
                </p>
              </div>
              <button
                id="close-drawer-btn"
                type="button"
                className="btn-surface btn-icon pressable"
                onClick={onClose}
                aria-label="Close inspection drawer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="drawer-content">
              {/* Quick KPI Grid */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                  gap: '0.7rem',
                }}
              >
                <div className="kpi-card" style={{ padding: '0.85rem 0.95rem' }}>
                  <span className="kpi-title">Input Tokens</span>
                  <span className="kpi-value tabular" style={{ fontSize: '1.3rem', color: 'var(--accent)' }}>
                    {formatCompactNumber(modelSummary.inputTokens)}
                  </span>
                  <span className="kpi-subtext tabular">
                    Exact: {formatExactNumber(modelSummary.inputTokens)}
                  </span>
                </div>
                <div className="kpi-card" style={{ padding: '0.85rem 0.95rem' }}>
                  <span className="kpi-title">Output Tokens</span>
                  <span className="kpi-value tabular" style={{ fontSize: '1.3rem', color: 'var(--indigo)' }}>
                    {formatCompactNumber(modelSummary.outputTokens)}
                  </span>
                  <span className="kpi-subtext tabular">
                    Exact: {formatExactNumber(modelSummary.outputTokens)}
                  </span>
                </div>
                <div className="kpi-card" style={{ padding: '0.85rem 0.95rem' }}>
                  <span className="kpi-title">Total Tokens</span>
                  <span className="kpi-value tabular" style={{ fontSize: '1.3rem' }}>
                    {formatCompactNumber(modelSummary.totalTokens)}
                  </span>
                  <span className="kpi-subtext tabular">
                    Exact: {formatExactNumber(modelSummary.totalTokens)}
                  </span>
                </div>
                <div className="kpi-card" style={{ padding: '0.85rem 0.95rem' }}>
                  <span className="kpi-title">Est. List Spend</span>
                  <span className="kpi-value tabular" style={{ fontSize: '1.3rem' }}>
                    {formatCurrency(modelSummary.estimatedCost)}
                  </span>
                  <span className="kpi-subtext">
                    {modelSummary.pricingRate
                      ? `$${modelSummary.pricingRate.input_per_1m}/1M in · $${modelSummary.pricingRate.output_per_1m}/1M out`
                      : 'No built-in pricing rate'}
                  </span>
                </div>
                <div className="kpi-card" style={{ padding: '0.85rem 0.95rem' }}>
                  <span className="kpi-title">TTFT (p50 / p95 / p99)</span>
                  <span className="kpi-value tabular" style={{ fontSize: '1.12rem' }}>
                    {formatLatencyMs(modelSummary.ttftP50)} / {formatLatencyMs(modelSummary.ttftP95)} /{' '}
                    {formatLatencyMs(modelSummary.ttftP99)}
                  </span>
                  <span className="kpi-subtext">First token latency</span>
                </div>
                <div className="kpi-card" style={{ padding: '0.85rem 0.95rem' }}>
                  <span className="kpi-title">End-to-End (p50 / p95 / p99)</span>
                  <span className="kpi-value tabular" style={{ fontSize: '1.12rem' }}>
                    {formatLatencyMs(modelSummary.e2eP50)} / {formatLatencyMs(modelSummary.e2eP95)} /{' '}
                    {formatLatencyMs(modelSummary.e2eP99)}
                  </span>
                  <span className="kpi-subtext">
                    {formatCompactNumber(modelSummary.invocations)} reqs ·{' '}
                    {formatPercent(modelSummary.errorRatePct, 2)} err
                  </span>
                </div>
              </div>

              {/* Per-Model Token Timeline */}
              <ChartCard
                title="Token Breakdown Over Time"
                height={240}
                theme={theme}
                isEmpty={modelSummary.totalTokens === 0}
                option={modelTimelineOption}
              />

              {/* Token Type Exact Breakdown */}
              <section className="surface-card" style={{ padding: '0.9rem 1.05rem' }}>
                <h4 className="card-title" style={{ fontSize: '0.88rem', marginBottom: '0.65rem' }}>
                  Token Type Breakdown
                </h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                  {(
                    [
                      ['input', modelSummary.inputTokens],
                      ['output', modelSummary.outputTokens],
                      ['cached', modelSummary.cachedTokens],
                      ['thoughts', modelSummary.thoughtsTokens],
                      ['other', modelSummary.otherTokens],
                    ] as const
                  )
                    .filter(([, cnt]) => cnt > 0)
                    .map(([tt, cnt]) => {
                      const pct =
                        modelSummary.totalTokens > 0
                          ? (cnt / modelSummary.totalTokens) * 100
                          : 0;
                      return (
                        <div key={tt} style={{ display: 'flex', flexDirection: 'column', gap: '0.22rem' }}>
                          <div
                            className="tabular"
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              fontSize: '0.8rem',
                            }}
                          >
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                              <span
                                style={{
                                  width: '0.5rem',
                                  height: '0.5rem',
                                  borderRadius: '50%',
                                  background: getTokenTypeColor(tt, theme),
                                }}
                              />
                              <span>{getTokenTypeLabel(tt)}</span>
                            </span>
                            <span>
                              <strong>{formatExactNumber(cnt)}</strong>{' '}
                              <span style={{ color: 'var(--text-tertiary)' }}>({pct.toFixed(1)}%)</span>
                            </span>
                          </div>
                          <div
                            style={{
                              height: '0.32rem',
                              borderRadius: 'var(--radius-pill)',
                              background: 'var(--bg-inset)',
                              overflow: 'hidden',
                            }}
                          >
                            <div
                              style={{
                                width: `${pct}%`,
                                height: '100%',
                                background: getTokenTypeColor(tt, theme),
                                borderRadius: 'var(--radius-pill)',
                              }}
                            />
                          </div>
                        </div>
                      );
                    })}
                </div>
              </section>

              {/* Regional Split & Response Codes */}
              <div className="grid-2" style={{ gap: '0.75rem' }}>
                <section className="surface-card" style={{ padding: '0.9rem 1rem' }}>
                  <h4 className="card-title" style={{ fontSize: '0.86rem', marginBottom: '0.55rem' }}>
                    Regional Split
                  </h4>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                    {modelRegionSplit.map(({ loc, count, pct }) => (
                      <div
                        key={loc}
                        className="tabular"
                        style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.79rem' }}
                      >
                        <span className="mono">{loc}</span>
                        <span>
                          <strong>{formatCompactNumber(count)}</strong>{' '}
                          <span style={{ color: 'var(--text-tertiary)' }}>({pct.toFixed(0)}%)</span>
                        </span>
                      </div>
                    ))}
                    {modelRegionSplit.length === 0 && (
                      <span style={{ fontSize: '0.79rem', color: 'var(--text-tertiary)' }}>No region data</span>
                    )}
                  </div>
                </section>

                <section className="surface-card" style={{ padding: '0.9rem 1rem' }}>
                  <h4 className="card-title" style={{ fontSize: '0.86rem', marginBottom: '0.55rem' }}>
                    Response Codes
                  </h4>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                    {modelCodes.map(([code, count]) => (
                      <div
                        key={code}
                        className="tabular"
                        style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.79rem' }}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                          <span
                            style={{
                              width: '0.45rem',
                              height: '0.45rem',
                              borderRadius: '50%',
                              background: getResponseCodeColor(code, theme),
                            }}
                          />
                          <span className="mono">HTTP {code}</span>
                        </span>
                        <strong>{formatCompactNumber(count)}</strong>
                      </div>
                    ))}
                    {modelCodes.length === 0 && (
                      <span style={{ fontSize: '0.79rem', color: 'var(--text-tertiary)' }}>
                        No invocation data
                      </span>
                    )}
                  </div>
                </section>
              </div>

              {/* Pricing Reference Footnote */}
              {modelSummary.pricingRate && (
                <section
                  className="surface-card"
                  style={{
                    padding: '0.8rem 1rem',
                    background: 'var(--bg-surface-secondary)',
                    fontSize: '0.77rem',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <div style={{ fontWeight: 650, color: 'var(--text-primary)', marginBottom: '0.25rem' }}>
                    Applied Estimated List Rates ({modelSummary.pricingRate.display_name})
                  </div>
                  <div className="tabular">
                    Input: <strong>${modelSummary.pricingRate.input_per_1m}/1M</strong> · Output:{' '}
                    <strong>${modelSummary.pricingRate.output_per_1m}/1M</strong> · Cached:{' '}
                    <strong>${modelSummary.pricingRate.cached_per_1m}/1M</strong>
                    {modelSummary.pricingRate.thoughts_per_1m !== null && (
                      <>
                        {' · '}Thoughts: <strong>${modelSummary.pricingRate.thoughts_per_1m}/1M</strong>
                      </>
                    )}
                  </div>
                  {modelSummary.pricingRate.notes && (
                    <div style={{ marginTop: '0.25rem', color: 'var(--text-tertiary)' }}>
                      {modelSummary.pricingRate.notes}
                    </div>
                  )}
                </section>
              )}
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
};
