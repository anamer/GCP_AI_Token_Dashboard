/** Apple WWDC fluid-motion physics helpers & spring parameter presets. */

/**
 * Critically damped UI transition default (Apple damping ~1.0, response ~0.35s).
 * Smooth, zero overshoot — use for tabs, popovers, view transitions, and cards.
 */
export const APPLE_SPRING_SMOOTH = {
  type: 'spring' as const,
  bounce: 0,
  duration: 0.36,
};

/**
 * Snappier critically damped spring for small pills and segmented controls.
 */
export const APPLE_SPRING_SNAPPY = {
  type: 'spring' as const,
  bounce: 0,
  duration: 0.28,
};

/**
 * Momentum-driven spring (Apple damping ~0.8, response ~0.35s).
 * Reserved exclusively for physical gesture releases (e.g., flicking a sheet).
 */
export const APPLE_SPRING_MOMENTUM = {
  type: 'spring' as const,
  bounce: 0.18,
  duration: 0.34,
};

/**
 * Apple's exponential-decay momentum projection function (WWDC 2018 Designing Fluid Interfaces).
 * Projects where a gesture will come to rest from its release velocity (px/s).
 * decelerationRate ≈ 0.998 for scroll feel, 0.992 for crisp sheets.
 */
export function projectMomentum(
  initialVelocityPxPerSec: number,
  decelerationRate = 0.994
): number {
  return ((initialVelocityPxPerSec / 1000) * decelerationRate) / (1 - decelerationRate);
}

/**
 * Progressive rubber-band resistance past a soft boundary (Apple Design §9).
 * Prevents hard "frozen" stops when dragging a sheet past its resting edge.
 */
export function rubberband(
  overshoot: number,
  dimension: number,
  constant = 0.55
): number {
  if (dimension <= 0) return 0;
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));
}

/** Detect user reduced-motion preference safely. */
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
