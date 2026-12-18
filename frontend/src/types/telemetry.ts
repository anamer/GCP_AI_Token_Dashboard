/** TypeScript interfaces mirroring backend Pydantic v2 telemetry contracts. */

export type TimePreset = '1h' | '24h' | '7d' | '30d' | '90d' | 'custom';
export type Granularity = 'auto' | '5m' | '1h' | '6h' | '1d';
export type WorkspaceTab = 'overview' | 'models' | 'reliability' | 'regions';
export type ThemeMode = 'light' | 'dark';
export type AutoRefreshInterval = 0 | 60 | 300 | 900 | 3600;

export interface ModelPricingRate {
  pattern: string;
  display_name: string;
  family: string;
  input_per_1m: number;
  output_per_1m: number;
  cached_per_1m: number;
  thoughts_per_1m: number | null;
  notes: string;
}

export interface MetricStatus {
  metric: string;
  status: 'ok' | 'empty' | 'error' | 'demo';
  series_count: number;
  message: string | null;
}

export interface TokenPoint {
  ts: string;
  model: string;
  location: string;
  token_type: string;
  raw_type: string;
  count: number;
}

export interface InvocationPoint {
  ts: string;
  model: string;
  location: string;
  response_code: string;
  count: number;
}

export interface CharacterPoint {
  ts: string;
  model: string;
  location: string;
  char_type: string;
  count: number;
}

export interface HistogramPayload {
  count: number;
  mean: number;
  bounds: number[];
  bucket_counts: number[];
}

export interface LatencyPoint {
  ts: string;
  model: string;
  location: string;
  histogram: HistogramPayload;
}

export interface PreviousTokenTotal {
  model: string;
  location: string;
  token_type: string;
  count: number;
}

export interface PreviousInvocationTotal {
  model: string;
  location: string;
  response_code: string;
  count: number;
}

export interface PreviousCharacterTotal {
  model: string;
  location: string;
  char_type: string;
  count: number;
}

export interface PreviousLatencyTotal {
  model: string;
  location: string;
  histogram: HistogramPayload;
}

export interface QueryMetadata {
  project_id: string;
  preset: string;
  start_time: string;
  end_time: string;
  previous_start_time: string;
  previous_end_time: string;
  alignment_seconds: number;
  granularity_label: string;
  is_demo: boolean;
  cached: boolean;
  fetched_at: string;
  cache_age_seconds: number;
  query_duration_ms: number;
}

export interface DashboardResponse {
  meta: QueryMetadata;
  buckets: string[];
  models: string[];
  locations: string[];
  token_types: string[];

  token_points: TokenPoint[];
  invocation_points: InvocationPoint[];
  character_points: CharacterPoint[];
  ttft_points: LatencyPoint[];
  latency_points: LatencyPoint[];

  previous_tokens: PreviousTokenTotal[];
  previous_invocations: PreviousInvocationTotal[];
  previous_characters: PreviousCharacterTotal[];
  previous_ttft: PreviousLatencyTotal[];
  previous_latency: PreviousLatencyTotal[];

  pricing: Record<string, ModelPricingRate | null>;
  metric_statuses: MetricStatus[];
}

export interface HealthResponse {
  status: 'ok';
  auth_mode: string;
  auth_ready: boolean;
  auth_detail: string;
  default_project_id: string | null;
  allowed_projects_configured: boolean;
  allowed_projects: string[];
  cache_ttl_seconds: number;
}

export interface AuthCheckInfo {
  auth_mode: string;
  auth_ready: boolean;
  auth_detail: string;
}

export interface ApiErrorDetail {
  code: string;
  message: string;
  hint?: string;
  auth_check?: AuthCheckInfo;
}

export interface FilterState {
  models: string[];
  locations: string[];
  tokenTypes: string[];
}
