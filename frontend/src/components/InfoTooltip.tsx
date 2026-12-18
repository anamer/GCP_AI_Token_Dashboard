/**
 * Apple-style frosted interactive info tooltip.
 * Supports hover (with pointer grace delay so users can move into the panel and click links),
 * click toggle for touch/pointer precision, keyboard Escape, and outside-click dismissal.
 */

import React, { useEffect, useId, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Info } from 'lucide-react';
import { APPLE_SPRING_SNAPPY, prefersReducedMotion } from '../utils/spring';

interface InfoTooltipProps {
  label: string;
  title: string;
  children: React.ReactNode;
  align?: 'left' | 'center' | 'right';
}

export const InfoTooltip: React.FC<InfoTooltipProps> = ({
  label,
  title,
  children,
  align = 'center',
}) => {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLSpanElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const tooltipId = useId();
  const reduced = prefersReducedMotion();

  const cancelClose = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const scheduleClose = () => {
    cancelClose();
    closeTimerRef.current = window.setTimeout(() => {
      setOpen(false);
    }, 180);
  };

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  useEffect(() => () => cancelClose(), []);

  const transformOrigin =
    align === 'right' ? 'top right' : align === 'left' ? 'top left' : 'top center';

  return (
    <span
      ref={wrapRef}
      className="info-tooltip-wrap"
      onMouseEnter={() => {
        cancelClose();
        setOpen(true);
      }}
      onMouseLeave={scheduleClose}
    >
      <button
        type="button"
        className={`info-tooltip-trigger pressable ${open ? 'is-open' : ''}`}
        aria-label={label}
        aria-expanded={open}
        aria-describedby={open ? tooltipId : undefined}
        onClick={(e) => {
          e.stopPropagation();
          cancelClose();
          setOpen((v) => !v);
        }}
      >
        <Info size={13} strokeWidth={2.1} />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            id={tooltipId}
            role="tooltip"
            className={`info-tooltip-panel align-${align}`}
            style={{ transformOrigin }}
            initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.95, y: -4 }}
            animate={reduced ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: -3 }}
            transition={reduced ? { duration: 0.12 } : APPLE_SPRING_SNAPPY}
            onMouseEnter={cancelClose}
            onMouseLeave={scheduleClose}
          >
            <div className="info-tooltip-title">{title}</div>
            <div className="info-tooltip-body">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </span>
  );
};
