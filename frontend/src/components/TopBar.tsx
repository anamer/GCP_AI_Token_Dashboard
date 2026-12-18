/** Floating translucent top navigation chrome with Project ID switcher, Demo toggle, Auto-Refresh + Countdown, Theme toggle, and Export menu. */

import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  Check,
  ChevronDown,
  Database,
  Download,
  FileJson,
  FileSpreadsheet,
  Moon,
  RefreshCw,
  Search,
  Sparkles,
  Sun,
  Timer,
  X,
} from 'lucide-react';
import type { AutoRefreshInterval, HealthResponse, ThemeMode } from '../types/telemetry';
import { formatCountdown } from '../utils/format';
import { APPLE_SPRING_SNAPPY, prefersReducedMotion } from '../utils/spring';

const AUTO_REFRESH_OPTIONS: { value: AutoRefreshInterval; label: string; shortLabel: string }[] = [
  { value: 0, label: 'Off (Manual)', shortLabel: 'Off' },
  { value: 60, label: 'Every 1 minute', shortLabel: '1m' },
  { value: 300, label: 'Every 5 minutes', shortLabel: '5m' },
  { value: 900, label: 'Every 15 minutes', shortLabel: '15m' },
  { value: 3600, label: 'Every 60 minutes', shortLabel: '60m' },
];

interface TopBarProps {
  projectInput: string;
  activeProjectId: string;
  recentProjects: string[];
  allowedProjects: string[];
  demoMode: boolean;
  theme: ThemeMode;
  loading: boolean;
  canExport: boolean;
  health: HealthResponse | null;
  autoRefreshInterval: AutoRefreshInterval;
  secondsUntilRefresh: number | null;
  onAutoRefreshChange: (interval: AutoRefreshInterval) => void;
  onProjectInputChange: (val: string) => void;
  onSubmitProject: (projectId: string) => void;
  onRemoveRecentProject: (projectId: string) => void;
  onToggleDemo: () => void;
  onToggleTheme: () => void;
  onRefresh: () => void;
  onExportSummaryCsv: () => void;
  onExportTimeseriesCsv: () => void;
  onExportJson: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  projectInput,
  activeProjectId,
  recentProjects,
  allowedProjects,
  demoMode,
  theme,
  loading,
  canExport,
  health,
  autoRefreshInterval,
  secondsUntilRefresh,
  onAutoRefreshChange,
  onProjectInputChange,
  onSubmitProject,
  onRemoveRecentProject,
  onToggleDemo,
  onToggleTheme,
  onRefresh,
  onExportSummaryCsv,
  onExportTimeseriesCsv,
  onExportJson,
}) => {
  const [recentOpen, setRecentOpen] = useState(false);
  const [autoRefreshOpen, setAutoRefreshOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const recentRef = useRef<HTMLFormElement | null>(null);
  const autoRefreshRef = useRef<HTMLDivElement | null>(null);
  const exportRef = useRef<HTMLDivElement | null>(null);
  const reduced = prefersReducedMotion();

  useEffect(() => {
    const onOutsideClick = (e: MouseEvent) => {
      if (recentRef.current && !recentRef.current.contains(e.target as Node)) {
        setRecentOpen(false);
      }
      if (autoRefreshRef.current && !autoRefreshRef.current.contains(e.target as Node)) {
        setAutoRefreshOpen(false);
      }
      if (exportRef.current && !exportRef.current.contains(e.target as Node)) {
        setExportOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutsideClick);
    return () => document.removeEventListener('mousedown', onOutsideClick);
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = projectInput.trim();
    if (!trimmed) return;
    setRecentOpen(false);
    onSubmitProject(trimmed);
  };

  const quickProjects = allowedProjects.length > 0 ? allowedProjects : recentProjects;
  const activeRefreshOption =
    AUTO_REFRESH_OPTIONS.find((opt) => opt.value === autoRefreshInterval) ?? AUTO_REFRESH_OPTIONS[0];
  const isAutoActive = autoRefreshInterval > 0;

  return (
    <header className="topbar-wrapper">
      <div className="topbar-inner">
        <div className="brand-group">
          <div className="brand-mark" aria-hidden="true">
            <Activity size={18} strokeWidth={2.4} />
          </div>
          <div>
            <h1 className="brand-title">Vertex AI Token Telemetry</h1>
            <p className="brand-subtitle">
              GCP PublisherModel Observability
              {health && !demoMode && (
                <>
                  {' · '}
                  <span
                    style={{
                      color: health.auth_ready
                        ? 'var(--positive)'
                        : health.auth_mode === 'expired' || health.auth_mode === 'auth_error'
                          ? 'var(--danger)'
                          : 'var(--warning)',
                    }}
                    title={health.auth_detail}
                  >
                    {health.auth_ready
                      ? health.auth_mode === 'cloud_run_service_account'
                        ? 'Cloud Run SA Ready'
                        : 'ADC Ready'
                      : health.auth_mode === 'expired'
                        ? 'Auth Expired'
                        : health.auth_mode === 'auth_error' || health.auth_mode === 'error'
                          ? 'Auth Error'
                          : 'ADC Unconfigured'}
                  </span>
                </>
              )}
              {demoMode && (
                <>
                  {' · '}
                  <span style={{ color: 'var(--indigo)', fontWeight: 600 }}>Demo Dataset</span>
                </>
              )}
            </p>
          </div>
        </div>

        <form ref={recentRef} className="project-form" onSubmit={handleSubmit}>
          <div className="project-input-wrap">
            <span className="project-input-icon" aria-hidden="true">
              <Search size={14} />
            </span>
            <input
              id="gcp-project-id-input"
              type="text"
              className="project-input"
              value={projectInput}
              onChange={(e) => onProjectInputChange(e.target.value)}
              onFocus={() => quickProjects.length > 0 && setRecentOpen(true)}
              placeholder="Enter GCP Project ID (e.g. my-ai-prod)"
              aria-label="GCP Project ID"
              spellCheck={false}
              autoComplete="off"
            />
            {quickProjects.length > 0 && (
              <button
                type="button"
                className="project-chevron-btn pressable"
                onClick={() => setRecentOpen((v) => !v)}
                aria-label="Toggle saved projects"
                aria-expanded={recentOpen}
              >
                <ChevronDown size={14} />
              </button>
            )}
          </div>
          <button
            id="load-project-btn"
            type="submit"
            className="btn-primary pressable"
            disabled={loading || !projectInput.trim()}
          >
            {loading ? <RefreshCw size={14} className="spin" /> : null}
            <span>Inspect</span>
          </button>

          <AnimatePresence>
            {recentOpen && quickProjects.length > 0 && (
              <motion.div
                className="popover-menu align-left"
                style={{ transformOrigin: 'top center' }}
                initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: -6 }}
                animate={reduced ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
                exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: -4 }}
                transition={reduced ? { duration: 0.14 } : APPLE_SPRING_SNAPPY}
              >
                <div className="popover-section-label">
                  {allowedProjects.length > 0 ? 'Allowed Projects' : 'Recent Projects'}
                </div>
                {quickProjects.map((proj) => (
                  <div
                    key={proj}
                    className={`popover-item ${proj === activeProjectId ? 'is-selected' : ''}`}
                  >
                    <button
                      type="button"
                      className="mono"
                      style={{
                        flex: 1,
                        textAlign: 'left',
                        fontSize: '0.8rem',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.45rem',
                      }}
                      onClick={() => {
                        onProjectInputChange(proj);
                        setRecentOpen(false);
                        onSubmitProject(proj);
                      }}
                    >
                      <Database size={13} />
                      <span>{proj}</span>
                    </button>
                    {allowedProjects.length === 0 && (
                      <button
                        type="button"
                        aria-label={`Remove ${proj}`}
                        onClick={(ev) => {
                          ev.stopPropagation();
                          onRemoveRecentProject(proj);
                        }}
                        style={{
                          color: 'var(--text-tertiary)',
                          padding: '0.15rem',
                          display: 'grid',
                          placeItems: 'center',
                        }}
                      >
                        <X size={12} />
                      </button>
                    )}
                  </div>
                ))}
              </motion.div>
            )}
          </AnimatePresence>
        </form>

        <div className="topbar-actions">
          <button
            id="demo-mode-toggle"
            type="button"
            className={`btn-surface pressable ${demoMode ? 'is-active' : ''}`}
            onClick={onToggleDemo}
            aria-pressed={demoMode}
            title="Switch between live GCP Cloud Monitoring and deterministic synthetic telemetry"
          >
            <Sparkles size={14} />
            <span>Demo Data</span>
          </button>

          {/* Split Manual Refresh + Auto-Refresh Interval & Live Countdown */}
          <div
            ref={autoRefreshRef}
            className={`refresh-split-group ${isAutoActive ? 'is-active' : ''}`}
          >
            <button
              id="refresh-telemetry-btn"
              type="button"
              className="refresh-split-btn pressable"
              onClick={onRefresh}
              disabled={loading || (!activeProjectId && !demoMode)}
              aria-label="Refresh telemetry now"
              title="Refresh now (bypasses backend TTL cache)"
            >
              <RefreshCw size={14} className={loading ? 'spin' : undefined} />
            </button>

            <span className="refresh-split-divider" aria-hidden="true" />

            <button
              id="auto-refresh-menu-btn"
              type="button"
              className="refresh-split-menu-btn pressable tabular"
              onClick={() => setAutoRefreshOpen((v) => !v)}
              aria-expanded={autoRefreshOpen}
              aria-label="Configure auto-refresh interval"
              title={
                isAutoActive
                  ? `Auto-refresh active (${activeRefreshOption.label})`
                  : 'Manual refresh only — click to enable auto-refresh'
              }
            >
              {isAutoActive ? (
                <>
                  <span className="live-pulse-dot" aria-hidden="true" />
                  <span style={{ fontWeight: 650 }}>{activeRefreshOption.shortLabel}</span>
                  <span style={{ color: 'var(--text-secondary)', fontWeight: 500 }}>
                    {loading
                      ? '· Refreshing…'
                      : secondsUntilRefresh !== null
                        ? `· Next in ${formatCountdown(secondsUntilRefresh)}`
                        : '· Ready'}
                  </span>
                </>
              ) : (
                <>
                  <Timer size={14} />
                  <span>Auto</span>
                </>
              )}
              <ChevronDown size={13} />
            </button>

            <AnimatePresence>
              {autoRefreshOpen && (
                <motion.div
                  className="popover-menu"
                  style={{ transformOrigin: 'top right', minWidth: '13.5rem' }}
                  initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: -6 }}
                  animate={reduced ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
                  exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.95, y: -4 }}
                  transition={reduced ? { duration: 0.14 } : APPLE_SPRING_SNAPPY}
                >
                  <div className="popover-section-label">Auto-Refresh Schedule</div>
                  {AUTO_REFRESH_OPTIONS.map((opt) => {
                    const selected = opt.value === autoRefreshInterval;
                    return (
                      <button
                        key={opt.value}
                        id={`auto-refresh-opt-${opt.value}`}
                        type="button"
                        className={`popover-item ${selected ? 'is-selected' : ''}`}
                        onClick={() => {
                          onAutoRefreshChange(opt.value);
                          setAutoRefreshOpen(false);
                        }}
                      >
                        <span>{opt.label}</span>
                        {selected && <Check size={14} />}
                      </button>
                    );
                  })}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <div ref={exportRef} style={{ position: 'relative' }}>
            <button
              id="export-menu-btn"
              type="button"
              className="btn-surface pressable"
              onClick={() => setExportOpen((v) => !v)}
              disabled={!canExport}
              aria-expanded={exportOpen}
            >
              <Download size={14} />
              <span>Export</span>
            </button>

            <AnimatePresence>
              {exportOpen && canExport && (
                <motion.div
                  className="popover-menu"
                  style={{ transformOrigin: 'top right' }}
                  initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: -6 }}
                  animate={reduced ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
                  exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.95, y: -4 }}
                  transition={reduced ? { duration: 0.14 } : APPLE_SPRING_SNAPPY}
                >
                  <div className="popover-section-label">Export Filtered View</div>
                  <button
                    type="button"
                    className="popover-item"
                    onClick={() => {
                      setExportOpen(false);
                      onExportSummaryCsv();
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
                      <FileSpreadsheet size={14} />
                      Model Summary (.csv)
                    </span>
                  </button>
                  <button
                    type="button"
                    className="popover-item"
                    onClick={() => {
                      setExportOpen(false);
                      onExportTimeseriesCsv();
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
                      <FileSpreadsheet size={14} />
                      Token Time-Series (.csv)
                    </span>
                  </button>
                  <button
                    type="button"
                    className="popover-item"
                    onClick={() => {
                      setExportOpen(false);
                      onExportJson();
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
                      <FileJson size={14} />
                      Full Snapshot (.json)
                    </span>
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <button
            id="theme-toggle-btn"
            type="button"
            className="btn-surface btn-icon pressable"
            onClick={onToggleTheme}
            aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`}
            title={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
          >
            {theme === 'light' ? <Moon size={15} /> : <Sun size={15} />}
          </button>
        </div>
      </div>
    </header>
  );
};
