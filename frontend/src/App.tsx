/** Main application orchestrating state, Cloud Monitoring fetches, global filters, and workspace views. */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Database, Sparkles } from 'lucide-react';
import { DashboardApiError, fetchDashboard, fetchHealth } from './api/client';
import { FilterBar } from './components/FilterBar';
import { KpiStrip } from './components/KpiStrip';
import { ModelDrawer } from './components/ModelDrawer';
import { ModelsTab } from './components/ModelsTab';
import { OverviewTab } from './components/OverviewTab';
import { RegionsTab } from './components/RegionsTab';
import { ReliabilityTab } from './components/ReliabilityTab';
import { ErrorBanner, PartialMetricBanner } from './components/StatusBanner';
import { TopBar } from './components/TopBar';
import type {
  AutoRefreshInterval,
  DashboardResponse,
  FilterState,
  Granularity,
  HealthResponse,
  ThemeMode,
  TimePreset,
  WorkspaceTab,
} from './types/telemetry';
import { computeDashboardAnalytics } from './utils/analytics';
import { exportSnapshotJson, exportSummaryCsv, exportTimeseriesCsv } from './utils/export';
import { APPLE_SPRING_SMOOTH, prefersReducedMotion } from './utils/spring';

const STORAGE_THEME_KEY = 'vertex_tokens_theme';
const STORAGE_RECENT_KEY = 'vertex_tokens_recent_projects';
const MAX_RECENT_PROJECTS = 8;

function loadStoredTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(STORAGE_THEME_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // ignore storage errors
  }
  return 'light'; // Light default per user preference
}

function loadRecentProjects(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_RECENT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((x): x is string => typeof x === 'string' && x.length > 0).slice(0, MAX_RECENT_PROJECTS);
    }
  } catch {
    // ignore
  }
  return [];
}

export const App: React.FC = () => {
  const [theme, setTheme] = useState<ThemeMode>(loadStoredTheme);
  const [health, setHealth] = useState<HealthResponse | null>(null);

  const [recentProjects, setRecentProjects] = useState<string[]>(loadRecentProjects);
  const [projectInput, setProjectInput] = useState<string>('');
  const [activeProjectId, setActiveProjectId] = useState<string>('');
  const [demoMode, setDemoMode] = useState<boolean>(false);

  const [preset, setPreset] = useState<TimePreset>('7d');
  const [customStart, setCustomStart] = useState<string>('');
  const [customEnd, setCustomEnd] = useState<string>('');
  const [granularity, setGranularity] = useState<Granularity>('auto');

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('overview');
  const [filters, setFilters] = useState<FilterState>({
    models: [],
    locations: [],
    tokenTypes: [],
  });
  const [inspectedModel, setInspectedModel] = useState<string | null>(null);

  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<DashboardApiError | Error | null>(null);
  const [authChecking, setAuthChecking] = useState<boolean>(false);
  const [authCheckError, setAuthCheckError] = useState<string | null>(null);
  const [refreshNonce, setRefreshNonce] = useState<number>(0);

  // Default: manual refresh only (0 = Off). User can select 1, 5, 15, or 60 minutes.
  const [autoRefreshInterval, setAutoRefreshInterval] = useState<AutoRefreshInterval>(0);
  const [nextRefreshAt, setNextRefreshAt] = useState<number | null>(null);
  const [secondsUntilRefresh, setSecondsUntilRefresh] = useState<number | null>(null);
  const [lastFetchCompletedAt, setLastFetchCompletedAt] = useState<number>(0);

  const abortRef = useRef<AbortController | null>(null);
  const forceRefreshRef = useRef<boolean>(false);
  const reduced = prefersReducedMotion();

  // Apply theme attribute to document root
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem(STORAGE_THEME_KEY, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  // Persist recent projects
  const recordRecentProject = useCallback((projectId: string) => {
    const cleaned = projectId.trim().toLowerCase();
    if (!cleaned || cleaned === 'demo-project') return;
    setRecentProjects((prev) => {
      const next = [cleaned, ...prev.filter((p) => p !== cleaned)].slice(0, MAX_RECENT_PROJECTS);
      try {
        localStorage.setItem(STORAGE_RECENT_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const removeRecentProject = useCallback((projectId: string) => {
    setRecentProjects((prev) => {
      const next = prev.filter((p) => p !== projectId);
      try {
        localStorage.setItem(STORAGE_RECENT_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  // Probe /api/health on mount to discover default project, auth readiness, and allowlist
  useEffect(() => {
    const ctrl = new AbortController();
    fetchHealth(ctrl.signal)
      .then((h) => {
        setHealth(h);
        const initialProject =
          h.default_project_id ||
          (h.allowed_projects.length > 0 ? h.allowed_projects[0] : '') ||
          loadRecentProjects()[0] ||
          '';
        if (initialProject) {
          setProjectInput(initialProject);
          if (h.auth_ready) {
            setActiveProjectId(initialProject);
          }
        }
      })
      .catch(() => {
        // Backend health unavailable; keep UI responsive
      });
    return () => ctrl.abort();
  }, []);

  // Fetch telemetry whenever active project, time window, granularity, demo mode, or refresh changes
  useEffect(() => {
    const targetProject = demoMode ? activeProjectId || 'demo-project' : activeProjectId;
    if (!targetProject) return;

    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    const shouldForce = forceRefreshRef.current;
    forceRefreshRef.current = false;

    setLoading(true);
    setError(null);
    setAuthChecking(false);
    setAuthCheckError(null);

    fetchDashboard(
      {
        projectId: targetProject,
        preset,
        startTime: preset === 'custom' ? customStart : undefined,
        endTime: preset === 'custom' ? customEnd : undefined,
        granularity,
        demo: demoMode,
        forceRefresh: shouldForce,
      },
      ctrl.signal
    )
      .then((res) => {
        setData(res);
        // Prune any active filter selections that no longer exist in the new response
        setFilters((prev) => ({
          models: prev.models.filter((m) => res.models.includes(m)),
          locations: prev.locations.filter((l) => res.locations.includes(l)),
          tokenTypes: prev.tokenTypes.filter((t) => res.token_types.includes(t)),
        }));
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        const normalizedErr =
          err instanceof Error ? err : new Error('Failed to load Cloud Monitoring data.');
        setError(normalizedErr);

        const apiErr = normalizedErr instanceof DashboardApiError ? normalizedErr : null;
        if (apiErr?.authCheck) {
          const check = apiErr.authCheck;
          setHealth((prev) =>
            prev
              ? {
                  ...prev,
                  auth_mode: check.auth_mode,
                  auth_ready: check.auth_ready,
                  auth_detail: check.auth_detail,
                }
              : prev
          );
        }

        const shouldVerifyAuth =
          !apiErr?.authCheck &&
          (apiErr?.status === 500 ||
            apiErr?.status === 401 ||
            apiErr?.status === 403 ||
            normalizedErr.message.includes('HTTP 500'));

        if (shouldVerifyAuth) {
          setAuthChecking(true);
          fetchHealth(ctrl.signal, { verify: true })
            .then((verifiedHealth) => {
              if (!ctrl.signal.aborted) {
                setHealth(verifiedHealth);
              }
            })
            .catch((healthErr: unknown) => {
              if (healthErr instanceof DOMException && healthErr.name === 'AbortError') return;
              if (!ctrl.signal.aborted) {
                setAuthCheckError(
                  healthErr instanceof Error ? healthErr.message : 'Unable to reach /api/health'
                );
              }
            })
            .finally(() => {
              if (!ctrl.signal.aborted) {
                setAuthChecking(false);
              }
            });
        }
      })
      .finally(() => {
        if (!ctrl.signal.aborted) {
          setLoading(false);
          setLastFetchCompletedAt(Date.now());
        }
      });

    return () => ctrl.abort();
  }, [activeProjectId, customEnd, customStart, demoMode, granularity, preset, refreshNonce]);

  const handleForceRefresh = useCallback(() => {
    forceRefreshRef.current = true;
    setNextRefreshAt(null);
    setSecondsUntilRefresh(null);
    setRefreshNonce((n) => n + 1);
  }, []);

  const hasRefreshTarget = Boolean(demoMode ? activeProjectId || 'demo-project' : activeProjectId);

  // Schedule next auto-refresh whenever autoRefreshInterval is active and a fetch settles
  useEffect(() => {
    if (autoRefreshInterval === 0 || !hasRefreshTarget || loading) {
      setNextRefreshAt(null);
      setSecondsUntilRefresh(null);
      return;
    }
    const targetMs = Date.now() + autoRefreshInterval * 1000;
    setNextRefreshAt(targetMs);
    setSecondsUntilRefresh(autoRefreshInterval);
  }, [autoRefreshInterval, hasRefreshTarget, loading, lastFetchCompletedAt]);

  // Tick countdown every second and fire force refresh when countdown reaches 0
  useEffect(() => {
    if (!nextRefreshAt || autoRefreshInterval === 0 || !hasRefreshTarget) {
      return;
    }

    const tick = () => {
      const remaining = Math.max(0, Math.ceil((nextRefreshAt - Date.now()) / 1000));
      setSecondsUntilRefresh(remaining);
      if (remaining <= 0) {
        handleForceRefresh();
      }
    };

    const intervalId = window.setInterval(tick, 1000);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        tick();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [nextRefreshAt, autoRefreshInterval, hasRefreshTarget, handleForceRefresh]);

  const analytics = useMemo(() => {
    if (!data) return null;
    return computeDashboardAnalytics(data, filters);
  }, [data, filters]);

  const handleSubmitProject = useCallback(
    (rawProject: string) => {
      const cleaned = rawProject.trim().toLowerCase();
      if (!cleaned) return;
      setDemoMode(false);
      setActiveProjectId(cleaned);
      setProjectInput(cleaned);
      setInspectedModel(null);
      recordRecentProject(cleaned);
      setRefreshNonce((n) => n + 1);
    },
    [recordRecentProject]
  );

  const handleToggleDemo = useCallback(() => {
    setDemoMode((prev) => {
      const next = !prev;
      if (next && !activeProjectId) {
        setProjectInput('demo-project');
        setActiveProjectId('demo-project');
      }
      return next;
    });
    setInspectedModel(null);
  }, [activeProjectId]);

  const handleEnableDemo = useCallback(() => {
    setDemoMode(true);
    if (!activeProjectId) {
      setProjectInput('demo-project');
      setActiveProjectId('demo-project');
    }
  }, [activeProjectId]);

  const showWelcome = !activeProjectId && !demoMode && !data && !loading && !error;

  return (
    <div className="app-shell">
      <TopBar
        projectInput={projectInput}
        activeProjectId={activeProjectId}
        recentProjects={recentProjects}
        allowedProjects={health?.allowed_projects ?? []}
        demoMode={demoMode}
        theme={theme}
        loading={loading}
        canExport={Boolean(data && analytics)}
        health={health}
        autoRefreshInterval={autoRefreshInterval}
        secondsUntilRefresh={secondsUntilRefresh}
        onAutoRefreshChange={setAutoRefreshInterval}
        onProjectInputChange={setProjectInput}
        onSubmitProject={handleSubmitProject}
        onRemoveRecentProject={removeRecentProject}
        onToggleDemo={handleToggleDemo}
        onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
        onRefresh={handleForceRefresh}
        onExportSummaryCsv={() => data && analytics && exportSummaryCsv(data, analytics)}
        onExportTimeseriesCsv={() => data && analytics && exportTimeseriesCsv(data, analytics)}
        onExportJson={() => data && analytics && exportSnapshotJson(data, filters, analytics)}
      />

      <main className="workspace-main">
        <FilterBar
          activeTab={activeTab}
          onTabChange={setActiveTab}
          preset={preset}
          customStart={customStart}
          customEnd={customEnd}
          granularity={granularity}
          onPresetChange={(p) => setPreset(p)}
          onApplyCustomRange={(startIso, endIso) => {
            setCustomStart(startIso);
            setCustomEnd(endIso);
            setPreset('custom');
          }}
          onGranularityChange={setGranularity}
          availableModels={data?.models ?? []}
          availableLocations={data?.locations ?? []}
          availableTokenTypes={data?.token_types ?? []}
          filters={filters}
          onFiltersChange={setFilters}
          meta={data?.meta ?? null}
        />

        {error && (
          <ErrorBanner
            error={error}
            health={health}
            authChecking={authChecking}
            authCheckError={authCheckError}
            projectId={activeProjectId || projectInput}
            onEnableDemo={handleEnableDemo}
            onRetry={handleForceRefresh}
          />
        )}

        {data && !error && (
          <PartialMetricBanner statuses={data.metric_statuses} isDemo={data.meta.is_demo} />
        )}

        {/* Initial Onboarding State before a Project ID is entered */}
        {showWelcome && (
          <section className="surface-card empty-state">
            <div className="empty-state-icon">
              <Database size={24} />
            </div>
            <h3>Inspect Vertex AI Token Consumption</h3>
            <p>
              Enter any Google Cloud <strong>Project ID</strong> in the top bar to query live
              Vertex AI PublisherModel telemetry (<code className="code-inline">token_count</code>,{' '}
              <code className="code-inline">model_invocation_count</code>, TTFT &amp; end-to-end
              latencies, and <code className="code-inline">character_count</code>) via Cloud
              Monitoring v3.
            </p>
            <div style={{ display: 'flex', gap: '0.6rem', marginTop: '0.4rem', flexWrap: 'wrap', justifyContent: 'center' }}>
              <button
                id="welcome-demo-btn"
                type="button"
                className="btn-primary pressable"
                onClick={handleEnableDemo}
              >
                <Sparkles size={14} />
                <span>Launch Interactive Demo Dataset</span>
              </button>
              {health?.default_project_id && (
                <button
                  type="button"
                  className="btn-surface pressable mono"
                  onClick={() => handleSubmitProject(health.default_project_id!)}
                >
                  Load {health.default_project_id}
                </button>
              )}
            </div>
          </section>
        )}

        {/* Skeleton Loading State (first load without cached payload) */}
        {loading && !data && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.05rem' }}>
            <div className="kpi-grid">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="kpi-card" style={{ gap: '0.7rem' }}>
                  <div className="skeleton" style={{ width: '55%', height: '0.75rem' }} />
                  <div className="skeleton" style={{ width: '72%', height: '1.7rem' }} />
                  <div className="skeleton" style={{ width: '85%', height: '0.8rem' }} />
                </div>
              ))}
            </div>
            <div className="surface-card" style={{ padding: '1.25rem' }}>
              <div className="skeleton" style={{ width: '100%', height: '18rem' }} />
            </div>
          </div>
        )}

        {/* Populated Workspace */}
        {data && analytics && (
          <>
            <KpiStrip kpis={analytics.kpis} presetLabel={data.meta.preset} />

            {/* Zero-traffic helpful state for live projects with no Vertex AI usage */}
            {!data.meta.is_demo &&
            analytics.kpis.totalTokens === 0 &&
            analytics.kpis.totalInvocations === 0 &&
            analytics.kpis.totalCharacters === 0 ? (
              <section className="surface-card empty-state">
                <div className="empty-state-icon">
                  <Database size={22} />
                </div>
                <h3>No Vertex AI PublisherModel Traffic Found</h3>
                <p>
                  Project <code className="code-inline">{data.meta.project_id}</code> returned zero
                  token or invocation time series in this <strong>{data.meta.preset}</strong>{' '}
                  window. Try expanding the time range to <strong>30d / 90d</strong>, clearing
                  filters, or exploring Demo Data.
                </p>
                <div style={{ display: 'flex', gap: '0.55rem', marginTop: '0.35rem' }}>
                  <button
                    type="button"
                    className="btn-surface pressable"
                    onClick={() => setPreset('30d')}
                  >
                    Try Last 30d
                  </button>
                  <button
                    type="button"
                    className="btn-primary pressable"
                    onClick={handleEnableDemo}
                  >
                    <Sparkles size={14} />
                    <span>Explore Demo Data</span>
                  </button>
                </div>
              </section>
            ) : (
              <AnimatePresence mode="wait">
                <motion.div
                  key={activeTab}
                  initial={reduced ? { opacity: 0 } : { opacity: 0, y: 6 }}
                  animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0 }}
                  exit={reduced ? { opacity: 0 } : { opacity: 0, y: -4 }}
                  transition={reduced ? { duration: 0.14 } : APPLE_SPRING_SMOOTH}
                  style={{ opacity: loading ? 0.65 : 1, transition: 'opacity 180ms ease' }}
                >
                  {activeTab === 'overview' && (
                    <OverviewTab
                      data={data}
                      analytics={analytics}
                      theme={theme}
                      onSelectModel={setInspectedModel}
                      onJumpToModels={() => setActiveTab('models')}
                    />
                  )}
                  {activeTab === 'models' && (
                    <ModelsTab
                      analytics={analytics}
                      theme={theme}
                      onSelectModel={setInspectedModel}
                    />
                  )}
                  {activeTab === 'reliability' && (
                    <ReliabilityTab data={data} analytics={analytics} theme={theme} />
                  )}
                  {activeTab === 'regions' && (
                    <RegionsTab data={data} analytics={analytics} theme={theme} />
                  )}
                </motion.div>
              </AnimatePresence>
            )}
          </>
        )}
      </main>

      <ModelDrawer
        modelName={inspectedModel}
        data={data}
        analytics={analytics}
        theme={theme}
        onClose={() => setInspectedModel(null)}
      />
    </div>
  );
};
