/** Typed API client with AbortController cancellation and structured GCP error parsing. */

import type {
  ApiErrorDetail,
  AuthCheckInfo,
  DashboardResponse,
  Granularity,
  HealthResponse,
  TimePreset,
} from '../types/telemetry';

export class DashboardApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly hint?: string;
  readonly authCheck?: AuthCheckInfo;

  constructor(status: number, detail: ApiErrorDetail) {
    super(detail.message);
    this.name = 'DashboardApiError';
    this.status = status;
    this.code = detail.code;
    this.hint = detail.hint;
    this.authCheck = detail.auth_check;
  }
}

export interface DashboardQueryParams {
  projectId: string;
  preset: TimePreset;
  startTime?: string;
  endTime?: string;
  granularity: Granularity;
  demo: boolean;
  forceRefresh?: boolean;
}

export async function fetchHealth(
  signal?: AbortSignal,
  options?: { verify?: boolean }
): Promise<HealthResponse> {
  const url = options?.verify ? '/api/health?verify=true' : '/api/health';
  const res = await fetch(url, { signal });
  if (!res.ok) {
    throw new Error(`Health check failed with HTTP ${res.status}`);
  }
  return res.json() as Promise<HealthResponse>;
}

export async function fetchDashboard(
  params: DashboardQueryParams,
  signal?: AbortSignal
): Promise<DashboardResponse> {
  const qs = new URLSearchParams({
    project_id: params.projectId,
    preset: params.preset,
    granularity: params.granularity,
    demo: String(params.demo),
  });
  if (params.preset === 'custom' && params.startTime && params.endTime) {
    qs.set('start_time', params.startTime);
    qs.set('end_time', params.endTime);
  }
  if (params.forceRefresh) {
    qs.set('force_refresh', 'true');
  }

  const res = await fetch(`/api/dashboard?${qs.toString()}`, { signal });
  if (!res.ok) {
    let detail: ApiErrorDetail = {
      code: `HTTP_${res.status}`,
      message: `Request failed with HTTP ${res.status}.`,
    };
    try {
      const body = await res.json();
      if (body?.detail && typeof body.detail === 'object') {
        const rawAuth = body.detail.auth_check;
        const authCheck: AuthCheckInfo | undefined =
          rawAuth && typeof rawAuth === 'object'
            ? {
                auth_mode: String(rawAuth.auth_mode ?? 'unknown'),
                auth_ready: Boolean(rawAuth.auth_ready),
                auth_detail: String(rawAuth.auth_detail ?? ''),
              }
            : undefined;
        detail = {
          code: String(body.detail.code ?? detail.code),
          message: String(body.detail.message ?? detail.message),
          hint: body.detail.hint ? String(body.detail.hint) : undefined,
          auth_check: authCheck,
        };
      } else if (typeof body?.detail === 'string') {
        detail.message = body.detail;
      }
    } catch {
      // ignore non-JSON body
    }
    throw new DashboardApiError(res.status, detail);
  }

  return res.json() as Promise<DashboardResponse>;
}
