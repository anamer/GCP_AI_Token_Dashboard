/** Responsive, theme-aware ECharts container with Apple-style glassmorphic tooltips. */

import React, { useEffect, useRef } from 'react';
import * as echarts from 'echarts';
import type { ECharts, EChartsCoreOption } from 'echarts';
import type { ThemeMode } from '../types/telemetry';

interface ChartCardProps {
  title: string;
  subtitle?: string;
  headerRight?: React.ReactNode;
  option: EChartsCoreOption;
  height?: number;
  theme: ThemeMode;
  emptyMessage?: string;
  isEmpty?: boolean;
  onPointClick?: (params: unknown) => void;
}

export function buildTooltipStyle(theme: ThemeMode) {
  const isDark = theme === 'dark';
  return {
    backgroundColor: isDark ? 'rgba(26, 29, 38, 0.92)' : 'rgba(255, 255, 255, 0.94)',
    borderColor: isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(0, 0, 0, 0.08)',
    borderWidth: 1,
    padding: [10, 14],
    textStyle: {
      color: isDark ? '#F5F5F7' : '#1D1D1F',
      fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif',
      fontSize: 12,
    },
    extraCssText:
      'backdrop-filter: blur(18px) saturate(180%); -webkit-backdrop-filter: blur(18px) saturate(180%); border-radius: 12px; box-shadow: 0 12px 32px rgba(0, 0, 0, 0.16);',
  };
}

export function buildAxisColors(theme: ThemeMode) {
  const isDark = theme === 'dark';
  return {
    axisLabel: isDark ? '#9598A3' : '#6E6E73',
    splitLine: isDark ? 'rgba(255, 255, 255, 0.07)' : 'rgba(0, 0, 0, 0.055)',
    axisLine: isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(0, 0, 0, 0.1)',
    legendText: isDark ? '#C4C6CE' : '#515154',
  };
}

export const ChartCard: React.FC<ChartCardProps> = ({
  title,
  subtitle,
  headerRight,
  option,
  height = 300,
  theme,
  emptyMessage = 'No data available for current filters.',
  isEmpty = false,
  onPointClick,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const instanceRef = useRef<ECharts | null>(null);
  const onClickRef = useRef(onPointClick);
  onClickRef.current = onPointClick;

  useEffect(() => {
    if (isEmpty || !containerRef.current) return;

    const chart = echarts.init(containerRef.current, undefined, { renderer: 'svg' });
    instanceRef.current = chart;

    const handleClick = (params: unknown) => {
      onClickRef.current?.(params);
    };
    chart.on('click', handleClick);

    const observer = new ResizeObserver(() => {
      chart.resize();
    });
    observer.observe(containerRef.current);

    return () => {
      observer.disconnect();
      chart.off('click', handleClick);
      chart.dispose();
      instanceRef.current = null;
    };
  }, [isEmpty]);

  useEffect(() => {
    if (isEmpty || !instanceRef.current) return;
    instanceRef.current.setOption(option, { notMerge: true, lazyUpdate: true });
  }, [option, theme, isEmpty]);

  return (
    <section className="surface-card">
      <div className="card-header">
        <div>
          <h3 className="card-title">{title}</h3>
          {subtitle && <p className="card-subtitle">{subtitle}</p>}
        </div>
        {headerRight && <div>{headerRight}</div>}
      </div>
      <div className="card-body">
        {isEmpty ? (
          <div
            style={{
              height,
              display: 'grid',
              placeItems: 'center',
              color: 'var(--text-tertiary)',
              fontSize: '0.84rem',
              textAlign: 'center',
              padding: '1rem',
            }}
          >
            {emptyMessage}
          </div>
        ) : (
          <div ref={containerRef} style={{ width: '100%', height }} />
        )}
      </div>
    </section>
  );
};
