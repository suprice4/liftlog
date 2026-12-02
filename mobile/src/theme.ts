/**
 * Design tokens. Every colour, gap and font size in the app comes from here,
 * so there are no magic numbers in the screens and a restyle is one file.
 *
 * Dark by default and not switchable: this app is used in a gym, where the
 * lighting is dim and the phone is often the brightest thing in the room.
 * app.json sets `userInterfaceStyle: "dark"` so the OS status bar and native
 * controls match.
 */

export const colors = {
  /** App background. Near-black but not pure, so elevated surfaces can read. */
  bg: '#0B0C0E',
  /** Cards, inputs, list rows. */
  surface: '#15171B',
  /** A surface sitting on top of another surface. */
  surfaceRaised: '#1D2025',
  /** Hairlines and input outlines. */
  border: '#2A2E35',
  borderStrong: '#3A3F48',

  text: '#F2F4F7',
  textMuted: '#9BA3AF',
  textFaint: '#6B7280',

  /** The one brand colour: primary buttons, active tab, focus rings. */
  accent: '#FF5A36',
  /** Text and icons drawn on top of `accent`. */
  onAccent: '#0B0C0E',

  danger: '#FF4D4F',
  success: '#32D583',
  warning: '#FDB022',
} as const;

/**
 * A 4pt scale. `md` is the default gap between related things, `lg` the
 * default screen padding.
 */
export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
  xxxl: 48,
} as const;

export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  pill: 999,
} as const;

export const typography = {
  /** Screen titles. */
  title: { fontSize: 28, fontWeight: '700', letterSpacing: -0.5 },
  /** Section headers. */
  heading: { fontSize: 18, fontWeight: '600' },
  body: { fontSize: 16, fontWeight: '400' },
  bodyStrong: { fontSize: 16, fontWeight: '600' },
  label: { fontSize: 14, fontWeight: '600' },
  caption: { fontSize: 13, fontWeight: '400' },
  /** Small uppercase group headers. */
  overline: { fontSize: 12, fontWeight: '700', letterSpacing: 1 },
} as const;

/**
 * Apple's Human Interface Guidelines put the minimum tap target at 44pt, and a
 * sweaty thumb mid-set is worse than the average thumb. Every Pressable in the
 * app is at least this tall.
 */
export const MIN_TOUCH_SIZE = 44;

export const theme = {
  colors,
  spacing,
  radius,
  typography,
  MIN_TOUCH_SIZE,
} as const;
