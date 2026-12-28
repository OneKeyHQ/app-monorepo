// Every shadow of the desktop app, once: Tailwind's as they are. Our own styles (styles.ts) and the components in ui/
// (through tw.ts, generated) both take them from here.
//
// What the thing is decides which one it gets; the numbers are never tuned where they are used:
//   md + ring  what opens from something: a menu, a panel, a tooltip
//   lg + ring  what lies over a whole side of the page, or is being carried
//   sm         what is raised where it sits
//   ring       a dialog over a dimmed page, a card
//   2xl + ring a dialog of glass, whose page behind is dimmed but not blurred: the search
export const SHADOWS = {
  '2xs': '0 1px rgb(0 0 0 / 0.05)',
  xs: '0 1px 2px 0 rgb(0 0 0 / 0.05)',
  sm: '0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1)',
  md: '0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)',
  lg: '0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)',
  xl: '0 20px 25px -5px rgb(0 0 0 / 0.1), 0 8px 10px -6px rgb(0 0 0 / 0.1)',
  '2xl': '0 25px 50px -12px rgb(0 0 0 / 0.25)',
} as const;

// The line around whatever floats. It follows the text color, so it turns light in dark mode.
export const RING_COLOR = 'color-mix(in oklab, var(--text) 10%, transparent)';

// The line around what the keyboard is on, on the lock screen: finer than shadcn's. Small is for a button in a field.
const focus = (color: string, line: string, glow: string, wide: number) =>
  `0 0 0 1px ${line}, 0 0 0 ${wide}px color-mix(in srgb, ${color} ${glow}, transparent)`;
const TEXT_LINE = 'color-mix(in srgb, var(--text) 32%, transparent)';
const FOCUS = {
  focus: focus('var(--text)', TEXT_LINE, '9%', 4),
  'focus-small': focus('var(--text)', TEXT_LINE, '9%', 3),
  'focus-wrong': focus('#e5484d', 'var(--borderCritical, #e5484d)', '16%', 4),
} as const;

export const SHADOW_VARS = [
  `--ws-ring-color: ${RING_COLOR};`,
  '--ws-ring: 0 0 0 1px var(--ws-ring-color);',
  ...Object.entries(FOCUS).map(([k, v]) => `--ws-${k}: ${v};`),
  ...Object.entries(SHADOWS).map(([k, v]) => `--ws-shadow-${k}: ${v};`),
].join(' ');
