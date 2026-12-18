/** Segmented workspace tabs (with Apple spring pill), time controls, granularity, and global multi-select filters. */

import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Calendar,
  Check,
  ChevronDown,
  Clock,
  Cpu,
  Gauge,
  Globe,
  Layers,
  LayoutGrid,
  RotateCcw,
} from 'lucide-react';
import type {
  FilterState,
  Granularity,
  QueryMetadata,
  TimePreset,
  WorkspaceTab,
} from '../types/telemetry';
import { getTokenTypeLabel } from '../utils/format';
import { APPLE_SPRING_SNAPPY, prefersReducedMotion } from '../utils/spring';
import { InfoTooltip } from './InfoTooltip';

interface FilterBarProps {
  activeTab: WorkspaceTab;
  onTabChange: (tab: WorkspaceTab) => void;

  preset: TimePreset;
  customStart: string;
  customEnd: string;
  granularity: Granularity;
  onPresetChange: (preset: TimePreset) => void;
  onApplyCustomRange: (startIso: string, endIso: string) => void;
  onGranularityChange: (g: Granularity) => void;

  availableModels: string[];
  availableLocations: string[];
  availableTokenTypes: string[];
  filters: FilterState;
  onFiltersChange: (next: FilterState) => void;
  meta: QueryMetadata | null;
}

const TABS: { id: WorkspaceTab; label: string; icon: React.ReactNode }[] = [
  { id: 'overview', label: 'Overview', icon: <LayoutGrid size={14} /> },
  { id: 'models', label: 'Models', icon: <Cpu size={14} /> },
  { id: 'reliability', label: 'Latency & Reliability', icon: <Gauge size={14} /> },
  { id: 'regions', label: 'Regions & Characters', icon: <Globe size={14} /> },
];

const TIME_PRESETS: { id: Exclude<TimePreset, 'custom'>; label: string }[] = [
  { id: '1h', label: '1h' },
  { id: '24h', label: '24h' },
  { id: '7d', label: '7d' },
  { id: '30d', label: '30d' },
  { id: '90d', label: '90d' },
];

interface MultiSelectDropdownProps {
  id: string;
  label: string;
  options: string[];
  selected: string[];
  formatOption?: (opt: string) => string;
  onChange: (selected: string[]) => void;
}

const MultiSelectDropdown: React.FC<MultiSelectDropdownProps> = ({
  id,
  label,
  options,
  selected,
  formatOption = (v) => v,
  onChange,
}) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);
  const reduced = prefersReducedMotion();

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const toggle = (item: string) => {
    if (selected.includes(item)) {
      onChange(selected.filter((x) => x !== item));
    } else {
      onChange([...selected, item]);
    }
  };

  return (
    <div ref={ref} className="filter-dropdown-wrap">
      <button
        id={id}
        type="button"
        className={`filter-trigger pressable ${selected.length > 0 ? 'has-selection' : ''}`}
        onClick={() => setOpen((v) => !v)}
        disabled={options.length === 0}
        aria-expanded={open}
      >
        <span>{label}</span>
        {selected.length > 0 ? (
          <span className="filter-count-badge tabular">{selected.length}</span>
        ) : (
          <span style={{ color: 'var(--text-tertiary)', fontWeight: 450 }}>All</span>
        )}
        <ChevronDown size={13} />
      </button>

      <AnimatePresence>
        {open && options.length > 0 && (
          <motion.div
            className="popover-menu align-left"
            style={{ width: '16.5rem', maxHeight: '19rem', overflowY: 'auto', transformOrigin: 'top left' }}
            initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.95, y: -5 }}
            animate={reduced ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.95, y: -4 }}
            transition={reduced ? { duration: 0.12 } : APPLE_SPRING_SNAPPY}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '0.25rem 0.5rem 0.35rem',
              }}
            >
              <span className="popover-section-label" style={{ padding: 0 }}>
                Filter by {label}
              </span>
              {selected.length > 0 && (
                <button
                  type="button"
                  onClick={() => onChange([])}
                  style={{ fontSize: '0.72rem', color: 'var(--accent)', fontWeight: 600 }}
                >
                  Clear
                </button>
              )}
            </div>
            {options.map((opt) => {
              const checked = selected.includes(opt);
              return (
                <button
                  key={opt}
                  type="button"
                  className={`popover-item ${checked ? 'is-selected' : ''}`}
                  onClick={() => toggle(opt)}
                >
                  <span
                    style={{
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {formatOption(opt)}
                  </span>
                  {checked && <Check size={14} />}
                </button>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

function toLocalDatetimeValue(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const FilterBar: React.FC<FilterBarProps> = ({
  activeTab,
  onTabChange,
  preset,
  customStart,
  customEnd,
  granularity,
  onPresetChange,
  onApplyCustomRange,
  onGranularityChange,
  availableModels,
  availableLocations,
  availableTokenTypes,
  filters,
  onFiltersChange,
  meta,
}) => {
  const [customOpen, setCustomOpen] = useState(false);
  const [draftStart, setDraftStart] = useState(() =>
    customStart
      ? toLocalDatetimeValue(customStart)
      : toLocalDatetimeValue(new Date(Date.now() - 7 * 86400_000).toISOString())
  );
  const [draftEnd, setDraftEnd] = useState(() =>
    customEnd ? toLocalDatetimeValue(customEnd) : toLocalDatetimeValue(new Date().toISOString())
  );
  const customRef = useRef<HTMLDivElement | null>(null);
  const reduced = prefersReducedMotion();

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (customRef.current && !customRef.current.contains(e.target as Node)) {
        setCustomOpen(false);
      }
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const hasActiveFilters =
    filters.models.length > 0 || filters.locations.length > 0 || filters.tokenTypes.length > 0;

  return (
    <div className="controls-stack">
      <div className="controls-row">
        {/* Workspace Segmented Tab Control */}
        <nav className="segmented-control" role="tablist" aria-label="Observability views">
          {TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                id={`tab-${tab.id}`}
                role="tab"
                type="button"
                aria-selected={active}
                className={`segmented-item pressable ${active ? 'is-active' : ''}`}
                onClick={() => onTabChange(tab.id)}
              >
                {active && (
                  <motion.span
                    layoutId="active-workspace-tab-pill"
                    className="segmented-pill-bg"
                    transition={reduced ? { duration: 0.12 } : APPLE_SPRING_SNAPPY}
                  />
                )}
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Time Window & Granularity Controls */}
        <div className="time-control-group">
          <div className="segmented-control" role="group" aria-label="Time window presets">
            {TIME_PRESETS.map((tp) => {
              const active = preset === tp.id;
              return (
                <button
                  key={tp.id}
                  id={`preset-${tp.id}`}
                  type="button"
                  className={`segmented-item pressable tabular ${active ? 'is-active' : ''}`}
                  style={{ padding: '0.35rem 0.65rem', fontSize: '0.78rem' }}
                  onClick={() => onPresetChange(tp.id)}
                >
                  {active && (
                    <motion.span
                      layoutId="active-time-preset-pill"
                      className="segmented-pill-bg"
                      transition={reduced ? { duration: 0.12 } : APPLE_SPRING_SNAPPY}
                    />
                  )}
                  {tp.label}
                </button>
              );
            })}

            <div ref={customRef} style={{ position: 'relative' }}>
              <button
                id="preset-custom"
                type="button"
                className={`segmented-item pressable ${preset === 'custom' ? 'is-active' : ''}`}
                style={{ padding: '0.35rem 0.65rem', fontSize: '0.78rem' }}
                onClick={() => setCustomOpen((v) => !v)}
              >
                {preset === 'custom' && (
                  <motion.span
                    layoutId="active-time-preset-pill"
                    className="segmented-pill-bg"
                    transition={reduced ? { duration: 0.12 } : APPLE_SPRING_SNAPPY}
                  />
                )}
                <Calendar size={13} />
                <span>Custom</span>
              </button>

              <AnimatePresence>
                {customOpen && (
                  <motion.div
                    className="popover-menu custom-range-popover"
                    style={{ transformOrigin: 'top right' }}
                    initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.95, y: -5 }}
                    animate={reduced ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
                    exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.95, y: -4 }}
                    transition={reduced ? { duration: 0.12 } : APPLE_SPRING_SNAPPY}
                  >
                    <div className="popover-section-label" style={{ padding: 0 }}>
                      Custom UTC / Local Window
                    </div>
                    <label className="field-label">
                      Start Time
                      <input
                        type="datetime-local"
                        className="field-input"
                        value={draftStart}
                        onChange={(e) => setDraftStart(e.target.value)}
                      />
                    </label>
                    <label className="field-label">
                      End Time
                      <input
                        type="datetime-local"
                        className="field-input"
                        value={draftEnd}
                        onChange={(e) => setDraftEnd(e.target.value)}
                      />
                    </label>
                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.45rem', marginTop: '0.2rem' }}>
                      <button
                        type="button"
                        className="btn-surface pressable"
                        style={{ height: '2rem' }}
                        onClick={() => setCustomOpen(false)}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        className="btn-primary pressable"
                        style={{ height: '2rem' }}
                        onClick={() => {
                          if (!draftStart || !draftEnd) return;
                          const s = new Date(draftStart);
                          const e = new Date(draftEnd);
                          if (e > s) {
                            setCustomOpen(false);
                            onApplyCustomRange(s.toISOString(), e.toISOString());
                          }
                        }}
                      >
                        Apply Range
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>

          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
            <Clock size={14} style={{ color: 'var(--text-tertiary)' }} />
            <select
              id="granularity-select"
              className="granularity-select"
              value={granularity}
              onChange={(e) => onGranularityChange(e.target.value as Granularity)}
              aria-label="Bucket granularity"
            >
              <option value="auto">
                Bucket: Auto{meta ? ` (${meta.granularity_label})` : ''}
              </option>
              <option value="5m">Bucket: 5m</option>
              <option value="1h">Bucket: 1h</option>
              <option value="6h">Bucket: 6h</option>
              <option value="1d">Bucket: 1d</option>
            </select>
            <InfoTooltip label="About Bucket alignment period" title="Bucket (Alignment Period)" align="right">
              <p>
                Controls the Cloud Monitoring <code className="code-inline">alignment_period</code>{' '}
                — how much time each chart point or bar aggregates along the X-axis.
              </p>
              <p>
                <strong>Auto</strong> picks <strong>5m</strong> (1h), <strong>1h</strong> (24h),{' '}
                <strong>6h</strong> (7d), or <strong>1d</strong> (30d–90d). Changing bucket size
                only adjusts chart granularity; overall KPI totals remain identical.
              </p>
            </InfoTooltip>
          </div>
        </div>
      </div>

      {/* Persistent Global Multi-Facet Filter Bar */}
      <div className="filter-bar" role="region" aria-label="Global metric filters">
        <Layers size={14} style={{ color: 'var(--text-tertiary)' }} />
        <span className="filter-label">Filters</span>

        <MultiSelectDropdown
          id="filter-models"
          label="Models"
          options={availableModels}
          selected={filters.models}
          onChange={(models) => onFiltersChange({ ...filters, models })}
        />
        <MultiSelectDropdown
          id="filter-regions"
          label="Regions"
          options={availableLocations}
          selected={filters.locations}
          onChange={(locations) => onFiltersChange({ ...filters, locations })}
        />
        <MultiSelectDropdown
          id="filter-token-types"
          label="Token Types"
          options={availableTokenTypes}
          selected={filters.tokenTypes}
          formatOption={getTokenTypeLabel}
          onChange={(tokenTypes) => onFiltersChange({ ...filters, tokenTypes })}
        />

        {hasActiveFilters && (
          <button
            id="reset-filters-btn"
            type="button"
            className="filter-trigger pressable"
            onClick={() => onFiltersChange({ models: [], locations: [], tokenTypes: [] })}
            style={{ color: 'var(--danger)' }}
          >
            <RotateCcw size={12} />
            <span>Reset</span>
          </button>
        )}

        {meta && (
          <div className="filter-meta-right tabular">
            <span>
              Project: <strong className="mono" style={{ color: 'var(--text-primary)' }}>{meta.project_id}</strong>
            </span>
            <span>·</span>
            <span>
              {meta.cached
                ? `Cached ${Math.round(meta.cache_age_seconds)}s ago`
                : `Fetched in ${meta.query_duration_ms}ms`}
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
