// The values of the desktop app's look, each written once. With them: head.ts (the height of the window's rows) and
// shadows.ts. Styles have them as --ws-…, set in styles.ts; the components in ui/ take theirs through tw.ts, which is
// generated from this file, so it has to be generated again after a change here.
// Desktop only, as everything in this folder: import it from desktop files alone, by its path, never from the package's
// index. No imports, so that tools can read it as it is.

// Corners. shadcn's components keep shadcn's own steps (its 0.625rem and what it works out from it).
export const SHADCN_RADIUS = {
  sm: 6,
  md: 8,
  lg: 10,
  xl: 14,
  '2xl': 18,
  '3xl': 22,
  '4xl': 26,
} as const;

// Our own controls take what shadcn gives the same thing (its defaults everywhere).
//   md        a button of 24 or 28, a row of the sidebar or of a menu, a tab of the browser
//   lg        a button of 32 or more, a page's main one too; a field
//   in-field  a button of 24 in a field
// What shadcn has no counterpart of:
//   picture   an account's or a wallet's picture
//   favicon   a site's icon
//   round     a count, a dot, a picture that is a circle
//   dialog    a dialog: around fully round buttons of 32 with 16 beside them
export const RADIUS = {
  md: SHADCN_RADIUS.md,
  lg: SHADCN_RADIUS.lg,
  'in-field': SHADCN_RADIUS.lg - 3,
  picture: 4,
  favicon: 3,
  round: 999,
  dialog: 30,
} as const;

// Text is the app's own SizableText: these sizes, by these names. Nothing sets a size by hand but a name being typed in its
// row (14), the count on the bell (9), what is said under the passcode (13), and a dialog's title (16) and what is under it (14).
export const TEXT = {
  $bodySm: 12,
  $bodyMd: 14,
  $bodyMdMedium: 14,
  $bodyLgMedium: 16,
  $headingMd: 16,
} as const;
export const TEXT_BY_HAND = [14, 9, 13, 16] as const;

// Every icon's size, and the avatar's at the sidebar's foot.
export const ICON = 18;

// Space inside and between things. Anything else lines something up with something: it is one of LEFT below, or the check
// has its reason.
export const SPACE = [0, 1, 2, 4, 6, 8, 10, 12, 16, 20, 24] as const;

// Where a page's bar starts, from its left edge. A button starts 7 before a text would, so its icon stands about where the
// text does. With the sidebar hidden both go past the window's own buttons and the toggle.
export const LEFT = {
  text: 20,
  tool: 13,
  'text-hidden': 141,
  'tool-hidden': 127,
  toggle: 87,
} as const;
// Windows and Linux have no window buttons there but the app's menu, on the sidebar's icons; what follows it moves with it.
export const LEFT_WITH_MENU = {
  'text-hidden': 100,
  'tool-hidden': 86,
  toggle: 14,
} as const;

// Motion. What answers the pointer or the keyboard has none; only what comes, goes or moves does.
//   out    comes in or slides by itself
//   show   the sidebar coming, and what follows its edge: most of the way at once, then it settles
//   move   the same going
//   lock   the lock's door: it starts at once and glides
// A fade is the plain ease-out.
export const EASE = {
  out: 'cubic-bezier(0.23, 1, 0.32, 1)',
  show: 'cubic-bezier(0.32, 0.72, 0, 1)',
  move: 'cubic-bezier(0.645, 0.045, 0.355, 1)',
  lock: 'cubic-bezier(0.36, 0.03, 0.12, 1)',
} as const;
export const MS = {
  fade: 150,
  slide: 150,
  // A dialog leaving.
  'dialog-hide': 100,
  // A dialog getting taller for what has come into it, and shorter again.
  'dialog-grow': 200,
  'dialog-shrink': 150,
  // A tab going to or from the pinned ones, which may be the whole row.
  'slide-far': 200,
  'sidebar-show': 240,
  'sidebar-hide': 190,
  // The sidebar's buttons: back once its edge has passed them, and gone as it comes for them.
  'tools-show': 120,
  'tools-hide': 90,
  // The sidebar floating over the page.
  'float-show': 120,
  'float-hide': 80,
  // The light along the address: one step of it, and its leaving once the page is there.
  load: 400,
  'load-hide': 250,
  'load-rest': 200,
  // Before the sidebar's edge lights up under the pointer.
  'edge-wait': 100,
  // A tick being drawn: what was waited for is done.
  draw: 240,
  // The lock's door opening, and fading instead where motion is to be spared.
  'lock-open': 960,
  'lock-open-still': 200,
  // Touch ID's button while the finger is waited for.
  'lock-finger': 900,
  // A start that is slower than this shows that the field is coming, by a ring that turns; and what comes with the field.
  'lock-slow': 600,
  'lock-slow-in': 200,
  'lock-turn': 1000,
  'lock-turn-still': 2400,
  'lock-ready': 180,
} as const;

// How small a button gets while it is pressed: felt more than seen.
export const PRESS = 0.97;

// What lies over what.
export const LAYER = {
  cover: 11,
  sidebar: 12,
  tools: 13,
  // The lock's door before the app is there: over everything the page may bring.
  'first-frame': 2_147_483_000,
} as const;

// Fills by what they are for, each made of the app's own colors; text and icons use the app's names as they are.
//   page      the page, and what floats in its color
//   line      a hairline
//   hover     under the pointer
//   selected  the open one of a list; also anything pressed or whose menu is open, and a button under the pointer in
//             something already lit
//   field     what is typed in; in-field, a button in it that has no fill of its own
//   lock-field  the passcode's field, on the lock's own wall, and any field in a dialog
//   dialog    a dialog: a little off the page's color, so that a field stands out on it
//   disc      behind a dialog's ×
//   off       a dialog's button that can't be pressed yet; off-text what is on it
//   raised    what stands up from where it sits; on a dark page a shadow is lost, so it is lighter there instead
//   behind    what stands a step behind what is chosen from; inner-line, what only parts two sides of one thing
//   solid-text  the app's text color lets what is under it through; as a background (shadcn's tooltip) it has to be solid
// Selected and pressed are the app's 6%. Hover is halfway between --neutral2 and that (4.2%): --neutral2 alone (2.4%)
// is hard to see on the glass.
type IThemed = string | { light: string; dark: string };
export const FILL: Record<string, IThemed> = {
  page: 'var(--bgApp)',
  line: 'var(--borderSubdued)',
  hover: 'color-mix(in srgb, var(--neutral2), var(--neutral3))',
  selected: 'var(--bgHover)',
  field: 'var(--neutral3)',
  'field-hover': 'color-mix(in srgb, var(--neutral3), var(--neutral4))',
  'field-pressed': 'var(--neutral4)',
  'lock-field': { light: '#fff', dark: '#2b2b2b' },
  dialog: {
    light: 'color-mix(in srgb, var(--text) 2.5%, var(--bg))',
    dark: 'color-mix(in srgb, var(--text) 5%, var(--bg))',
  },
  disc: {
    light: 'color-mix(in srgb, var(--text) 5%, transparent)',
    dark: 'color-mix(in srgb, var(--text) 8%, transparent)',
  },
  'disc-hover': {
    light: 'color-mix(in srgb, var(--text) 10%, transparent)',
    dark: 'color-mix(in srgb, var(--text) 14%, transparent)',
  },
  off: 'color-mix(in srgb, var(--text) 7%, transparent)',
  'off-text': 'color-mix(in srgb, var(--text) 42%, transparent)',
  'in-field-hover': 'var(--neutral3)',
  'in-field-pressed': 'var(--neutral4)',
  raised: { light: 'var(--bg)', dark: 'var(--neutral5)' },
  // Two layers in light, so these go on background, not on background-color.
  'raised-hover': {
    light: 'linear-gradient(var(--neutral2), var(--neutral2)), var(--bg)',
    dark: 'var(--neutral6)',
  },
  'raised-pressed': {
    light: 'linear-gradient(var(--neutral3), var(--neutral3)), var(--bg)',
    dark: 'var(--neutral7)',
  },
  behind: {
    light: 'color-mix(in srgb, var(--neutral2), var(--neutral3))',
    dark: 'color-mix(in srgb, var(--bgApp) 60%, transparent)',
  },
  'inner-line': 'var(--neutral3)',
  'solid-text': { light: '#202020', dark: '#eee' },
};
// The layer over the sidebar's glass in dark: r, g, b.
export const GLASS = '37, 37, 37';

// shadcn's names for its colors, each with the app's.
export const SHADCN_COLOR = {
  background: 'var(--bgApp)',
  foreground: 'var(--ws-solid-text)',
  card: 'var(--bg)',
  'card-foreground': 'var(--text)',
  popover: 'var(--bg)',
  'popover-foreground': 'var(--text)',
  primary: 'var(--bgPrimary)',
  'primary-foreground': 'var(--textInverse)',
  secondary: 'var(--bgStrong)',
  'secondary-foreground': 'var(--text)',
  muted: 'var(--bgStrong)',
  'muted-foreground': 'var(--textSubdued)',
  accent: 'var(--bgHover)',
  'accent-foreground': 'var(--text)',
  destructive: 'var(--textCritical)',
  success: 'var(--textSuccess)',
  border: 'var(--borderSubdued)',
  input: 'var(--border)',
  ring: 'var(--iconSubdued)',
} as const;

const list = (prefix: string, values: object, unit = '') =>
  Object.entries(values)
    .map(([name, value]) => `--ws-${prefix}-${name}: ${value}${unit};`)
    .join(' ');

export const ROOT_VARS = [
  list('radius', RADIUS, 'px'),
  list('left', LEFT, 'px'),
  list('ease', EASE),
  list('ms', MS, 'ms'),
  list('layer', LAYER),
  `--ws-press: ${PRESS};`,
  `--ws-icon: ${ICON}px;`,
].join(' ');

export const MENU_VARS = list('left', LEFT_WITH_MENU, 'px');

// On the theme's own element, as the app's colors are.
export const fillVars = (theme: 'light' | 'dark') =>
  Object.entries(FILL)
    .map(
      ([name, value]) =>
        `--ws-${name}: ${typeof value === 'string' ? value : value[theme]};`,
    )
    .join(' ');
