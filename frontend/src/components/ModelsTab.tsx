/** Models Drill-Down Tab: Full searchable, sortable per-model observability table opening ModelDrawer. */

import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronRight, Search } from 'lucide-react';
import type { ThemeMode } from '../types/telemetry';
import type { ComputedAnalytics, ModelSummaryRow } from '../utils/analytics';
import {
  formatCompactNumber,
  formatCurrency,
  formatLatencyMs,
  formatPercent,
  getSeriesColor,
} from '../utils/format';

type SortKey =
  | 'model'
  | 'inputTokens'
  | 'outputTokens'
  | 'cachedTokens'
  | 'thoughtsTokens'
  | 'totalTokens'
  | 'estimatedCost'
  | 'invocations'
  | 'avgTokensPerReq'
  | 'errorRatePct'
  | 'ttftP95'
  | 'e2eP95';

interface ModelsTabProps {
  analytics: ComputedAnalytics;
  theme: ThemeMode;
  onSelectModel: (model: string) => void;
}

export const ModelsTab: React.FC<ModelsTabProps> = ({ analytics, theme, onSelectModel }) => {
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('totalTokens');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'model' ? 'asc' : 'desc');
    }
  };

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = q
      ? analytics.modelRows.filter(
          (r) => r.model.toLowerCase().includes(q) || r.family.toLowerCase().includes(q)
        )
      : analytics.modelRows;

    return [...filtered].sort((a, b) => {
      if (sortKey === 'model') {
        return sortDir === 'asc'
          ? a.model.localeCompare(b.model)
          : b.model.localeCompare(a.model);
      }
      const av = (a[sortKey] as number | null) ?? -1;
      const bv = (b[sortKey] as number | null) ?? -1;
      return sortDir === 'asc' ? av - bv : bv - av;
    });
  }, [analytics.modelRows, search, sortDir, sortKey]);

  const SortIndicator = ({ col }: { col: SortKey }) => {
    if (sortKey !== col) return null;
    return sortDir === 'desc' ? (
      <ArrowDown size={11} style={{ marginLeft: '0.2rem', verticalAlign: '-1px' }} />
    ) : (
      <ArrowUp size={11} style={{ marginLeft: '0.2rem', verticalAlign: '-1px' }} />
    );
  };

  const renderDelta = (row: ModelSummaryRow) => {
    if (row.tokensDeltaPct === null) return null;
    const up = row.tokensDeltaPct > 0;
    return (
      <span
        className="tabular"
        style={{
          fontSize: '0.7rem',
          marginLeft: '0.35rem',
          color: Math.abs(row.tokensDeltaPct) < 0.1 ? 'var(--text-tertiary)' : 'var(--accent)',
          fontWeight: 600,
        }}
      >
        {up ? '+' : ''}
        {row.tokensDeltaPct.toFixed(0)}%
      </span>
    );
  };

  return (
    <section className="surface-card">
      <div className="card-header">
        <div>
          <h3 className="card-title">Publisher Models Breakdown</h3>
          <p className="card-subtitle">
            Complete token, cost, invocation, error, and latency metrics per model — click any row to inspect
          </p>
        </div>
        <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
          <Search
            size={14}
            style={{ position: 'absolute', left: '0.68rem', color: 'var(--text-tertiary)', pointerEvents: 'none' }}
          />
          <input
            id="models-search-input"
            type="search"
            className="search-input"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter models by name or family…"
            aria-label="Search models"
          />
        </div>
      </div>

      <div className="table-scroll">
        <table className="data-table">
          <thead>
            <tr>
              <th className="sortable" onClick={() => handleSort('model')}>
                Model <SortIndicator col="model" />
              </th>
              <th className="num sortable" onClick={() => handleSort('inputTokens')}>
                Input <SortIndicator col="inputTokens" />
              </th>
              <th className="num sortable" onClick={() => handleSort('outputTokens')}>
                Output <SortIndicator col="outputTokens" />
              </th>
              <th className="num sortable" onClick={() => handleSort('cachedTokens')}>
                Cached <SortIndicator col="cachedTokens" />
              </th>
              <th className="num sortable" onClick={() => handleSort('thoughtsTokens')}>
                Thoughts <SortIndicator col="thoughtsTokens" />
              </th>
              <th className="num sortable" onClick={() => handleSort('totalTokens')}>
                Total <SortIndicator col="totalTokens" />
              </th>
              <th className="num sortable" onClick={() => handleSort('estimatedCost')}>
                Est. Spend <SortIndicator col="estimatedCost" />
              </th>
              <th className="num sortable" onClick={() => handleSort('invocations')}>
                Requests <SortIndicator col="invocations" />
              </th>
              <th className="num sortable" onClick={() => handleSort('avgTokensPerReq')}>
                Tok/Req <SortIndicator col="avgTokensPerReq" />
              </th>
              <th className="num sortable" onClick={() => handleSort('errorRatePct')}>
                Err / 429 <SortIndicator col="errorRatePct" />
              </th>
              <th className="num sortable" onClick={() => handleSort('ttftP95')}>
                P95 TTFT <SortIndicator col="ttftP95" />
              </th>
              <th className="num sortable" onClick={() => handleSort('e2eP95')}>
                P95 E2E <SortIndicator col="e2eP95" />
              </th>
              <th aria-label="Inspect" />
            </tr>
          </thead>
          <tbody>
            {rows.map((row, idx) => (
              <tr
                key={row.model}
                className="clickable-row"
                onClick={() => onSelectModel(row.model)}
              >
                <td>
                  <div className="model-cell">
                    <span className="model-dot" style={{ background: getSeriesColor(idx, theme) }} />
                    <div>
                      <div className="model-name-primary mono">{row.model}</div>
                      <div style={{ fontSize: '0.7rem', color: 'var(--text-tertiary)' }}>
                        {row.family} · {row.locations.length} region{row.locations.length === 1 ? '' : 's'}
                      </div>
                    </div>
                  </div>
                </td>
                <td className="num tabular">{formatCompactNumber(row.inputTokens)}</td>
                <td className="num tabular">{formatCompactNumber(row.outputTokens)}</td>
                <td className="num tabular" style={{ color: row.cachedTokens > 0 ? 'var(--teal)' : 'var(--text-tertiary)' }}>
                  {row.cachedTokens > 0 ? formatCompactNumber(row.cachedTokens) : '—'}
                </td>
                <td className="num tabular" style={{ color: row.thoughtsTokens > 0 ? 'var(--purple)' : 'var(--text-tertiary)' }}>
                  {row.thoughtsTokens > 0 ? formatCompactNumber(row.thoughtsTokens) : '—'}
                </td>
                <td className="num tabular" style={{ fontWeight: 650 }}>
                  {formatCompactNumber(row.totalTokens)}
                  {renderDelta(row)}
                </td>
                <td className="num tabular" style={{ color: row.estimatedCost === null ? 'var(--text-tertiary)' : 'var(--text-primary)' }}>
                  {formatCurrency(row.estimatedCost)}
                </td>
                <td className="num tabular">{formatCompactNumber(row.invocations)}</td>
                <td className="num tabular">
                  {row.avgTokensPerReq !== null ? formatCompactNumber(row.avgTokensPerReq) : '—'}
                </td>
                <td
                  className="num tabular"
                  style={{
                    color:
                      (row.errorRatePct ?? 0) > 2
                        ? 'var(--danger)'
                        : (row.errorRatePct ?? 0) > 0.5
                          ? 'var(--warning)'
                          : 'var(--text-secondary)',
                  }}
                >
                  {formatPercent(row.errorRatePct, 2)}
                </td>
                <td className="num tabular">{formatLatencyMs(row.ttftP95)}</td>
                <td className="num tabular">{formatLatencyMs(row.e2eP95)}</td>
                <td style={{ textAlign: 'right', color: 'var(--text-tertiary)' }}>
                  <ChevronRight size={15} />
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={13} style={{ textAlign: 'center', padding: '2.5rem', color: 'var(--text-tertiary)' }}>
                  No models match "{search}".
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
};
