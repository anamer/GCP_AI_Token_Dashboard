/** CSV and JSON export utilities for filtered dashboard telemetry snapshots. */

import type { DashboardResponse, FilterState } from '../types/telemetry';
import type { ComputedAnalytics } from './analytics';

function triggerDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function escapeCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportSummaryCsv(
  data: DashboardResponse,
  analytics: ComputedAnalytics
): void {
  const headers = [
    'project_id',
    'window_start',
    'window_end',
    'model',
    'family',
    'input_tokens',
    'output_tokens',
    'cached_tokens',
    'thoughts_tokens',
    'other_tokens',
    'total_tokens',
    'previous_period_tokens',
    'estimated_cost_usd',
    'invocations',
    'error_count',
    'throttled_429_count',
    'error_rate_pct',
    'avg_tokens_per_request',
    'ttft_p50_ms',
    'ttft_p95_ms',
    'ttft_p99_ms',
    'e2e_p50_ms',
    'e2e_p95_ms',
    'e2e_p99_ms',
    'character_count',
    'regions',
  ];

  const rows = analytics.modelRows.map((r) => [
    data.meta.project_id,
    data.meta.start_time,
    data.meta.end_time,
    r.model,
    r.family,
    r.inputTokens,
    r.outputTokens,
    r.cachedTokens,
    r.thoughtsTokens,
    r.otherTokens,
    r.totalTokens,
    r.prevTokens,
    r.estimatedCost !== null ? r.estimatedCost.toFixed(4) : '',
    r.invocations,
    r.errorCount,
    r.throttled429Count,
    r.errorRatePct !== null ? r.errorRatePct.toFixed(3) : '',
    r.avgTokensPerReq !== null ? r.avgTokensPerReq.toFixed(1) : '',
    r.ttftP50 !== null ? r.ttftP50.toFixed(1) : '',
    r.ttftP95 !== null ? r.ttftP95.toFixed(1) : '',
    r.ttftP99 !== null ? r.ttftP99.toFixed(1) : '',
    r.e2eP50 !== null ? r.e2eP50.toFixed(1) : '',
    r.e2eP95 !== null ? r.e2eP95.toFixed(1) : '',
    r.e2eP99 !== null ? r.e2eP99.toFixed(1) : '',
    r.totalCharacters,
    r.locations.join(';'),
  ]);

  const csv = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ].join('\n');

  const safeProj = data.meta.project_id.replace(/[^a-z0-9-_]/gi, '_');
  triggerDownload(
    `vertex_ai_tokens_${safeProj}_${data.meta.preset}.csv`,
    csv,
    'text/csv;charset=utf-8;'
  );
}

export function exportTimeseriesCsv(
  data: DashboardResponse,
  analytics: ComputedAnalytics
): void {
  const headers = ['timestamp_utc', 'project_id', 'model', 'location', 'token_type', 'raw_type', 'token_count'];
  const rows = analytics.tokenPoints.map((p) => [
    p.ts,
    data.meta.project_id,
    p.model,
    p.location,
    p.token_type,
    p.raw_type,
    p.count,
  ]);
  const csv = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ].join('\n');
  const safeProj = data.meta.project_id.replace(/[^a-z0-9-_]/gi, '_');
  triggerDownload(
    `vertex_ai_timeseries_${safeProj}_${data.meta.preset}.csv`,
    csv,
    'text/csv;charset=utf-8;'
  );
}

export function exportSnapshotJson(
  data: DashboardResponse,
  filters: FilterState,
  analytics: ComputedAnalytics
): void {
  const payload = {
    exported_at: new Date().toISOString(),
    meta: data.meta,
    active_filters: filters,
    kpis: analytics.kpis,
    models: analytics.modelRows,
    regions: analytics.regionRows,
    metric_statuses: data.metric_statuses,
  };
  const safeProj = data.meta.project_id.replace(/[^a-z0-9-_]/gi, '_');
  triggerDownload(
    `vertex_ai_snapshot_${safeProj}_${data.meta.preset}.json`,
    JSON.stringify(payload, null, 2),
    'application/json;charset=utf-8;'
  );
}
