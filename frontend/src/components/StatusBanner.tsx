/** Actionable inline status, warning, and error banners (Apple Design §16 feedback taxonomy). */

import React, { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Info,
  Loader2,
  ShieldAlert,
  Sparkles,
  Terminal,
} from 'lucide-react';
import type { DashboardApiError } from '../api/client';
import type { AuthCheckInfo, HealthResponse, MetricStatus } from '../types/telemetry';

interface ErrorBannerProps {
  error: DashboardApiError | Error;
  health?: HealthResponse | null;
  authChecking?: boolean;
  authCheckError?: string | null;
  projectId?: string;
  onEnableDemo: () => void;
  onRetry: () => void;
}

const VALID_PROJECT_RE = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;

export const ErrorBanner: React.FC<ErrorBannerProps> = ({
  error,
  health = null,
  authChecking = false,
  authCheckError = null,
  projectId = '',
  onEnableDemo,
  onRetry,
}) => {
  const [copied, setCopied] = useState(false);

  const apiErr = 'code' in error ? (error as DashboardApiError) : null;
  const resolvedAuth: AuthCheckInfo | null =
    apiErr?.authCheck ??
    (health
      ? {
          auth_mode: health.auth_mode,
          auth_ready: health.auth_ready,
          auth_detail: health.auth_detail,
        }
      : null);

  const isHttp500 =
    apiErr?.status === 500 ||
    apiErr?.code === 'HTTP_500' ||
    apiErr?.code === 'INTERNAL_SERVER_ERROR' ||
    error.message.includes('HTTP 500');

  const isAuthOrPermissionError =
    apiErr?.status === 401 ||
    apiErr?.code === 'ADC_NOT_FOUND' ||
    apiErr?.code === 'UNAUTHENTICATED' ||
    apiErr?.code === 'PERMISSION_DENIED';

  const showAuthGuidance =
    isHttp500 ||
    isAuthOrPermissionError ||
    Boolean(resolvedAuth && !resolvedAuth.auth_ready) ||
    authChecking;

  const cleanedProject = projectId.trim().toLowerCase();
  const targetProject =
    cleanedProject && cleanedProject !== 'demo-project' && VALID_PROJECT_RE.test(cleanedProject)
      ? cleanedProject
      : 'YOUR_PROJECT_ID';

  const cliCommands = [
    '# 1. Authenticate gcloud & Application Default Credentials',
    '#    Note: --no-launch-browser is for interactive login commands only',
    '#    (excludes non-interactive subcommands like print-access-token, list, revoke, and set-quota-project).',
    'gcloud auth login --no-launch-browser',
    'gcloud auth application-default login --no-launch-browser',
    '',
    '# 2. Verify active identity, set quota project, and enable Cloud Monitoring API',
    'gcloud auth list',
    `gcloud auth application-default set-quota-project ${targetProject}`,
    `gcloud services enable monitoring.googleapis.com --project=${targetProject}`,
  ].join('\n');

  const handleCopyCommands = async () => {
    try {
      await navigator.clipboard.writeText(cliCommands);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback if clipboard API is unavailable
    }
  };

  return (
    <div className="status-banner is-error" role="alert">
      <div className="status-banner-main">
        <AlertCircle size={18} style={{ color: 'var(--danger)', flexShrink: 0, marginTop: '0.12rem' }} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="status-banner-header">
            <div>
              <p className="status-banner-title">
                {apiErr ? `${apiErr.code}: ${apiErr.message}` : error.message}
              </p>
              {apiErr?.hint && <p className="status-banner-body">{apiErr.hint}</p>}
              {isHttp500 && !apiErr?.hint && (
                <p className="status-banner-body">
                  An unexpected server error occurred while querying Cloud Monitoring. This is
                  commonly caused by expired or missing Google Cloud credentials, insufficient IAM
                  permissions, or an unenabled API.
                </p>
              )}
            </div>
            <div style={{ display: 'flex', gap: '0.45rem', flexShrink: 0, flexWrap: 'wrap' }}>
              <button type="button" className="btn-surface pressable" onClick={onRetry}>
                Retry
              </button>
              <button type="button" className="btn-primary pressable" onClick={onEnableDemo}>
                <Sparkles size={13} />
                <span>Explore Demo Data</span>
              </button>
            </div>
          </div>

          {showAuthGuidance && (
            <div className="error-auth-panel" aria-label="Authentication diagnostics and setup commands">
              <div className="error-auth-status">
                {authChecking ? (
                  <>
                    <Loader2 size={14} className="spin" style={{ color: 'var(--accent)', flexShrink: 0 }} />
                    <span>
                      <strong>Authentication check:</strong> Verifying Google Cloud credentials…
                    </span>
                  </>
                ) : resolvedAuth && !resolvedAuth.auth_ready ? (
                  <>
                    <ShieldAlert size={15} style={{ color: 'var(--danger)', flexShrink: 0, marginTop: '0.1rem' }} />
                    <span>
                      <strong>
                        Authentication check failed ({resolvedAuth.auth_mode}):
                      </strong>{' '}
                      {resolvedAuth.auth_detail}
                    </span>
                  </>
                ) : authCheckError ? (
                  <>
                    <AlertTriangle size={15} style={{ color: 'var(--warning)', flexShrink: 0, marginTop: '0.1rem' }} />
                    <span>
                      <strong>Authentication check unavailable:</strong> {authCheckError}. Confirm
                      the local backend server is running and your Google Cloud credentials are valid.
                    </span>
                  </>
                ) : resolvedAuth ? (
                  <>
                    <CheckCircle2 size={15} style={{ color: 'var(--positive)', flexShrink: 0, marginTop: '0.1rem' }} />
                    <span>
                      <strong>Credentials detected ({resolvedAuth.auth_mode}):</strong>{' '}
                      {resolvedAuth.auth_detail} If requests still fail with HTTP 500, re-authenticate
                      your ADC session or verify IAM permissions and API enablement below.
                    </span>
                  </>
                ) : null}
              </div>

              <div className="error-req-section">
                <p className="error-section-heading">Authentication &amp; GCP Requirements</p>
                <ul className="error-req-list">
                  <li>
                    <strong>Active GCP Credentials:</strong> Valid local <code className="code-inline">gcloud</code>{' '}
                    session and Application Default Credentials (ADC), or an attached Service Account
                    on Cloud Run.
                  </li>
                  <li>
                    <strong>IAM Role:</strong> Your identity (or Service Account) needs{' '}
                    <code className="code-inline">roles/monitoring.viewer</code> on project{' '}
                    <code className="code-inline">{targetProject}</code>.
                  </li>
                  <li>
                    <strong>Enabled API:</strong> Cloud Monitoring API (
                    <code className="code-inline">monitoring.googleapis.com</code>) must be enabled on{' '}
                    <code className="code-inline">{targetProject}</code>.
                  </li>
                </ul>
              </div>

              <div className="error-cli-box">
                <div className="error-cli-header">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                    <Terminal size={13} />
                    <span>Commands to authenticate &amp; verify setup</span>
                  </span>
                  <button
                    type="button"
                    className="btn-ghost pressable error-copy-btn"
                    onClick={handleCopyCommands}
                    aria-label="Copy authentication commands"
                  >
                    {copied ? <Check size={13} style={{ color: 'var(--positive)' }} /> : <Copy size={13} />}
                    <span>{copied ? 'Copied' : 'Copy commands'}</span>
                  </button>
                </div>
                <pre className="error-cli-pre">
                  <code>{cliCommands}</code>
                </pre>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

interface PartialMetricBannerProps {
  statuses: MetricStatus[];
  isDemo: boolean;
}

export const PartialMetricBanner: React.FC<PartialMetricBannerProps> = ({ statuses, isDemo }) => {
  if (isDemo) {
    return (
      <div className="status-banner is-info" role="status">
        <div style={{ display: 'flex', gap: '0.65rem', alignItems: 'center' }}>
          <Info size={16} style={{ color: 'var(--accent)', flexShrink: 0 }} />
          <p className="status-banner-body">
            Viewing deterministic <strong>Demo Telemetry</strong> across 6 Vertex AI models and 5
            GCP regions. Enter your GCP Project ID above and toggle <strong>Demo Data</strong> off
            to query live Cloud Monitoring metrics.
          </p>
        </div>
      </div>
    );
  }

  const errored = statuses.filter((s) => s.status === 'error');
  if (errored.length === 0) return null;

  return (
    <div className="status-banner is-warning" role="status">
      <div style={{ display: 'flex', gap: '0.65rem', alignItems: 'flex-start' }}>
        <AlertTriangle size={16} style={{ color: 'var(--warning)', flexShrink: 0, marginTop: '0.1rem' }} />
        <div>
          <p className="status-banner-title">Partial telemetry returned</p>
          <p className="status-banner-body">
            {errored.map((m) => `${m.metric} (${m.message ?? 'unavailable'})`).join(' · ')}
          </p>
        </div>
      </div>
    </div>
  );
};
