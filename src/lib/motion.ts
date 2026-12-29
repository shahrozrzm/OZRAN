/**
 * Motion tokens shared by JS (motion/react) and CSS (globals.css `--motion-*` variables).
 * Keep both in step: one easing family and four durations, so every animation feels alike.
 * Only transform and opacity are animated (cheap on phones); everything respects the
 * Animations setting (full / subtle / off) and the OS "reduce motion" flag.
 */
export const EASE_OUT = [0.22, 1, 0.36, 1] as const;
export const EASE_STANDARD = [0.2, 0.8, 0.2, 1] as const;

export const DURATION = {
  /** Press feedback, hover colour changes. */
  fast: 0.15,
  /** Page transitions, small pops. */
  base: 0.25,
  /** Cards rising in. */
  enter: 0.42,
  /** Sections revealed on scroll. */
  slow: 0.5,
} as const;

/** Distance (px) things travel when they enter. Small on purpose. */
export const RISE_PX = 12;
