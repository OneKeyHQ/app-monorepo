// The window's first frame where there is no passcode: the app's own frame with what is always the same in it, and an empty
// page. The window's preload paints it (apps/desktop/app/libs/startFrame.ts) before the app's code is there; the sidebar takes
// it away in the frame it is there itself (kit/src/components/DesktopFrame/startFrame.ts). Whose account it is and any count
// come with the app. With a passcode the first frame is the lock's door instead (lock/firstFrame.ts). Strings only: it is in
// the preload. startFrame.test.tsx in kit holds it and the sidebar's own parts together.
import { FRAME_CSS } from './frameCss';
import { GLYPHS } from './glyphs';
import { HEAD } from './head';
import { SHADOW_VARS } from './shadows';
import { MENU_VARS, ROOT_VARS, fillVars } from './tokens';

import type { IGlyph } from './glyphs';

export const START_FRAME_ID = 'ws-start';
export const START_FRAME_CSS_ID = `${START_FRAME_ID}-css`;

// What it can't know by itself, left in localStorage by the start before: the pages as they are called in the app's language,
// its colors in both themes, as it may start in the other, and its font. Nothing of the wallet.
export const START_FRAME_KEY = 'ONEKEY_START_FRAME';
export type IStartFrame = {
  pages: { glyph: IGlyph; label: string; active?: boolean }[];
  corner: IGlyph[];
  loadingLabel: string;
  // The app's own at this size, which is the font's.
  letterSpacing: string;
  // Whether the window has glass, which the page is only told later.
  glass: boolean;
  colors: Record<'light' | 'dark', Record<string, string>>;
  fonts: string;
};

const ON = `#${START_FRAME_ID}`;
export const START_FRAME_CSS = `
.onekey-index-html-preload-image { display: none; }
${ON} { ${ROOT_VARS} --ws-head: ${HEAD}px; --ws-head-tool: calc((var(--ws-head) - 28px) / 2); --ws-font: OneKeySans, ui-sans-serif, system-ui, sans-serif; ${SHADOW_VARS} position: fixed; inset: 0; z-index: var(--ws-layer-first-frame); display: flex; cursor: default; user-select: none; -webkit-app-region: drag; }
html[data-ws-menu] ${ON} { ${MENU_VARS} }
${ON}.t_light { ${fillVars('light')} }
${ON}.t_dark { ${fillVars('dark')} }
${ON}[data-over] { opacity: 0; pointer-events: none; transition: opacity var(--ws-ms-fade) ease-out; }
${ON} .ws-glyph { display: block; flex-shrink: 0; width: var(--ws-icon); height: var(--ws-icon); }
${ON} .ws-label { flex: 1; overflow: hidden; white-space: nowrap; font: 400 14px/20px var(--ws-font); letter-spacing: var(--ws-start-tracking, normal); }
${ON} main { flex: 1; display: grid; place-items: center; background: var(--ws-page); }
/* A quick start says nothing; a slow one shows that the page is coming, as the lock does for its field. */
${ON} main svg { width: 24px; height: 24px; color: var(--iconSubdued); animation: ws-start-come var(--ws-ms-lock-slow-in) ease-out var(--ws-ms-lock-slow) backwards, ws-start-turn var(--ws-ms-lock-turn) linear infinite; }
@keyframes ws-start-come { from { opacity: 0; } }
@keyframes ws-start-turn { to { transform: rotate(1turn); } }
@media (prefers-reduced-motion: reduce) { ${ON} main svg { animation-duration: var(--ws-ms-lock-slow-in), var(--ws-ms-lock-turn-still); } }
${FRAME_CSS}`;

const ENTITY: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
};
const plain = (text: string) =>
  text.replace(/[&<>"]/g, (char) => ENTITY[char] ?? char);

const glyph = (name: IGlyph) =>
  `<svg class="ws-glyph" viewBox="0 0 24 24" fill="none" aria-hidden="true">${GLYPHS[name]}</svg>`;
const tool = (name: IGlyph, className: string) =>
  `<button type="button" class="ws-tool ${className}">${glyph(name)}</button>`;
const row = (name: IGlyph, inside: string, marks = '') =>
  `<button type="button" class="ws-row"${marks}><span class="ws-ico">${glyph(name)}</span>${inside}</button>`;

export const startFrameHtml = (
  {
    pages,
    corner,
    loadingLabel,
  }: Pick<IStartFrame, 'pages' | 'corner' | 'loadingLabel'>,
  hasMenu: boolean,
) =>
  [
    // Only to be looked at: nothing in it can be pressed or focused.
    '<div class="ws-tools" inert>',
    hasMenu ? '<span class="ws-window-menu"><i></i></span>' : '',
    tool('sidebar', 'ws-toggle'),
    tool('search', 'ws-search ws-only-open'),
    tool('bell', 'ws-bell ws-only-open'),
    '</div>',
    '<nav class="ws-sidebar" inert><div class="ws-inner"><div class="ws-top"></div>',
    '<div class="ws-list" data-fits><div class="ws-who-place"></div>',
    ...pages.map(({ glyph: name, label, active }) =>
      row(
        name,
        `<span class="ws-label">${plain(label)}</span>`,
        active ? ' data-active=""' : '',
      ),
    ),
    '</div><div class="ws-space"></div><div class="ws-foot"><div class="ws-account"></div>',
    ...corner.map((name) => row(name, '', ' data-icon-only=""')),
    '</div></div></nav>',
    `<main><svg role="progressbar" aria-label="${plain(loadingLabel)}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-6.219-8.56"></path></svg></main>`,
  ].join('');
