/** Eight primary observability KPI cards featuring dedicated Input & Output Token counters and period deltas. */

import React from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDownLeft,
  ArrowDownRight,
  ArrowUpRight,
  Clock,
  Coins,
  ExternalLink,
  Minus,
  Zap,
} from 'lucide-react';
import type { KpiSummary } from '../utils/analytics';
import {
  formatCompactNumber,
  formatCurrency,
  formatExactNumber,
  formatLatencyMs,
  formatPercent,
} from '../utils/format';
import { InfoTooltip } from './InfoTooltip';

interface KpiStripProps {
  kpis: KpiSummary;
  presetLabel: string;
}

interface DeltaBadgeProps {
  delta: number | null;
  suffix?: string;
  invertGood?: boolean;
  neutralVolume?: boolean;
}

const DeltaBadge: React.FC<DeltaBadgeProps> = ({
  delta,
  suffix = '%',
  invertGood = false,
  neutralVolume = false,
}) => {
  if (delta === null || !Number.isFinite(delta)) {
    return (
      <span className="delta-pill is-flat tabular">
        <Minus size={11} />
        <span>n/a</span>
      </span>
    );
  }

  const abs = Math.abs(delta);
  if (abs < 0.05) {
    return (
      <span className="delta-pill is-flat tabular">
        <Minus size={11} />
        <span>0.0{suffix}</span>
      </span>
    );
  }

  const isUp = delta > 0;
  let toneClass = 'is-up-neutral';
  if (!neutralVolume) {
    const isGood = invertGood ? !isUp : isUp;
    toneClass = isGood ? 'is-good' : 'is-bad';
  }

  return (
    <span className={`delta-pill ${toneClass} tabular`} title="Change vs previous equivalent period">
      {isUp ? <ArrowUpRight size={12} /> : <ArrowDownRight size={12} />}
      <span>
        {isUp ? '+' : ''}
        {delta.toFixed(1)}
        {suffix}
      </span>
    </span>
  );
};

export const KpiStrip: React.FC<KpiStripProps> = ({ kpis, presetLabel }) => {
  const inputShare =
    kpis.totalTokens > 0 ? ((kpis.inputTokens / kpis.totalTokens) * 100).toFixed(1) : '0.0';
  const outputShare =
    kpis.totalTokens > 0 ? ((kpis.outputTokens / kpis.totalTokens) * 100).toFixed(1) : '0.0';
  const cachedTokens = kpis.tokensByType.cached ?? 0;
  const thoughtsTokens = kpis.tokensByType.thoughts ?? 0;

  return (
    <section className="kpi-grid" aria-label="Key telemetry indicators">
      {/* 1. Total Tokens */}
      <article className="kpi-card" title={`Exact total: ${formatExactNumber(kpis.totalTokens)} tokens`}>
        <div className="kpi-header">
          <span className="kpi-title">Total Tokens</span>
          <Zap size={15} style={{ color: 'var(--accent)' }} />
        </div>
        <div className="kpi-value tabular">{formatCompactNumber(kpis.totalTokens)}</div>
        <div className="kpi-footer">
          <DeltaBadge delta={kpis.tokensDeltaPct} neutralVolume />
          <span className="kpi-subtext tabular">
            {kpis.inputToOutputRatio !== null
              ? `${kpis.inputToOutputRatio.toFixed(1)}:1 in:out`
              : `vs prior ${presetLabel}`}
          </span>
        </div>
      </article>

      {/* 2. Input Tokens */}
      <article className="kpi-card" title={`Exact input tokens: ${formatExactNumber(kpis.inputTokens)}`}>
        <div className="kpi-header">
          <span className="kpi-title">Input Tokens</span>
          <ArrowDownLeft size={15} style={{ color: 'var(--accent)' }} />
        </div>
        <div className="kpi-value tabular">{formatCompactNumber(kpis.inputTokens)}</div>
        <div className="kpi-footer">
          <DeltaBadge delta={kpis.inputTokensDeltaPct} neutralVolume />
          <span className="kpi-subtext tabular">
            {inputShare}% of total{cachedTokens > 0 ? ` · ${formatCompactNumber(cachedTokens)} cached` : ''}
          </span>
        </div>
      </article>

      {/* 3. Output Tokens */}
      <article className="kpi-card" title={`Exact output tokens: ${formatExactNumber(kpis.outputTokens)}`}>
        <div className="kpi-header">
          <span className="kpi-title">Output Tokens</span>
          <ArrowUpRight size={15} style={{ color: 'var(--indigo)' }} />
        </div>
        <div className="kpi-value tabular">{formatCompactNumber(kpis.outputTokens)}</div>
        <div className="kpi-footer">
          <DeltaBadge delta={kpis.outputTokensDeltaPct} neutralVolume />
          <span className="kpi-subtext tabular">
            {outputShare}% of total
            {thoughtsTokens > 0 ? ` · ${formatCompactNumber(thoughtsTokens)} thoughts` : ''}
          </span>
        </div>
      </article>

      {/* 4. Estimated List Spend */}
      <article className="kpi-card">
        <div className="kpi-header">
          <span className="kpi-title-group">
            <span className="kpi-title">Est. Spend (List)</span>
            <InfoTooltip
              label="About Estimated List Spend"
              title="Estimated List-Price Spend"
              align="right"
            >
              <p>
                Estimated from Vertex AI standard Pay-As-You-Go list pricing per 1M tokens (input,
                output, cached, and thinking tokens) matched by model ID in the built-in catalog.
              </p>
              <p>
                Regional premiums, Provisioned Throughput, &gt;200k prompt tiers, or custom billing
                discounts are not included; unrecognized models show as <strong>Unpriced</strong>.
              </p>
              <a
                className="info-tooltip-link"
                href="https://cloud.google.com/vertex-ai/generative-ai/pricing"
                target="_blank"
                rel="noopener noreferrer"
              >
                <span>Google Cloud Vertex AI Pricing</span>
                <ExternalLink size={12} />
              </a>
            </InfoTooltip>
          </span>
          <Coins size={15} style={{ color: 'var(--positive)' }} />
        </div>
        <div className="kpi-value tabular">{formatCurrency(kpis.estimatedCost)}</div>
        <div className="kpi-footer">
          <DeltaBadge delta={kpis.costDeltaPct} neutralVolume />
          <span className="kpi-subtext tabular">
            {kpis.inputCost !== null && kpis.outputCost !== null
              ? `${formatCurrency(kpis.inputCost)} in · ${formatCurrency(kpis.outputCost)} out`
              : `vs prior ${presetLabel}`}
          </span>
        </div>
      </article>

      {/* 5. Total Invocations */}
      <article className="kpi-card">
        <div className="kpi-header">
          <span className="kpi-title">Invocations</span>
          <Activity size={15} style={{ color: 'var(--teal)' }} />
        </div>
        <div className="kpi-value tabular">{formatCompactNumber(kpis.totalInvocations)}</div>
        <div className="kpi-footer">
          <DeltaBadge delta={kpis.invocationsDeltaPct} neutralVolume />
          <span className="kpi-subtext tabular">
            {kpis.avgTokensPerRequest !== null
              ? `${formatCompactNumber(kpis.avgTokensPerRequest)} tok/req`
              : 'No invocations'}
          </span>
        </div>
      </article>

      {/* 6. Error & 429 Rate */}
      <article className="kpi-card">
        <div className="kpi-header">
          <span className="kpi-title">Error &amp; 429 Rate</span>
          <AlertTriangle
            size={15}
            style={{
              color:
                (kpis.errorRatePct ?? 0) > 2
                  ? 'var(--danger)'
                  : (kpis.errorRatePct ?? 0) > 0.5
                    ? 'var(--warning)'
                    : 'var(--positive)',
            }}
          />
        </div>
        <div className="kpi-value tabular">{formatPercent(kpis.errorRatePct, 2)}</div>
        <div className="kpi-footer">
          <DeltaBadge delta={kpis.errorRateDeltaPp} suffix="pp" invertGood />
          <span className="kpi-subtext tabular">
            {formatCompactNumber(kpis.throttled429Count)} throttled (429)
          </span>
        </div>
      </article>

      {/* 7. P95 TTFT */}
      <article className="kpi-card">
        <div className="kpi-header">
          <span className="kpi-title-group">
            <span className="kpi-title">P95 First Token</span>
            <InfoTooltip
              label="How P95 First Token is calculated"
              title="P95 Time to First Token (TTFT)"
              align="left"
            >
              <p>
                95% of streaming requests emitted their first token faster than this value (only the
                slowest 5% took longer).
              </p>
              <p>
                <strong>How it&apos;s calculated:</strong> Raw Cloud Monitoring{' '}
                <code className="code-inline">first_token_latencies</code>{' '}
                <code className="code-inline">DISTRIBUTION</code> histograms (
                <code className="code-inline">ALIGN_DELTA</code> +{' '}
                <code className="code-inline">REDUCE_SUM</code>) are merged across your active
                filters, then linearly interpolated at the 95th-percentile sample rank.
              </p>
            </InfoTooltip>
          </span>
          <Clock size={15} style={{ color: 'var(--purple)' }} />
        </div>
        <div className="kpi-value tabular">{formatLatencyMs(kpis.ttftP95)}</div>
        <div className="kpi-footer">
          <DeltaBadge delta={kpis.ttftDeltaPct} invertGood />
          <span className="kpi-subtext tabular">
            p50 {formatLatencyMs(kpis.ttftP50)} · p99 {formatLatencyMs(kpis.ttftP99)}
          </span>
        </div>
      </article>

      {/* 8. P95 End-to-End Latency */}
      <article className="kpi-card">
        <div className="kpi-header">
          <span className="kpi-title-group">
            <span className="kpi-title">P95 End-to-End</span>
            <InfoTooltip
              label="How P95 End-to-End Latency is calculated"
              title="P95 End-to-End Latency"
              align="right"
            >
              <p>
                95% of model invocations finished generating their full response faster than this
                duration (only the slowest 5% took longer).
              </p>
              <p>
                <strong>How it&apos;s calculated:</strong> Raw Cloud Monitoring{' '}
                <code className="code-inline">model_invocation_latencies</code>{' '}
                <code className="code-inline">DISTRIBUTION</code> histograms (
                <code className="code-inline">ALIGN_DELTA</code> +{' '}
                <code className="code-inline">REDUCE_SUM</code>) are merged across your active
                filters, then linearly interpolated at the 95th-percentile sample rank.
              </p>
            </InfoTooltip>
          </span>
          <Clock size={15} style={{ color: 'var(--warning)' }} />
        </div>
        <div className="kpi-value tabular">{formatLatencyMs(kpis.e2eP95)}</div>
        <div className="kpi-footer">
          <DeltaBadge delta={kpis.e2eDeltaPct} invertGood />
          <span className="kpi-subtext tabular">
            p50 {formatLatencyMs(kpis.e2eP50)} · p99 {formatLatencyMs(kpis.e2eP99)}
          </span>
        </div>
      </article>
    </section>
  );
};
