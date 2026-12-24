import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { SUPPORT_PANEL_ID } from '../client/supportPanel';

const WIDTH = 400;
const MARGIN = 20;
// The web app has a footer below its pages, with an entry to support.
const BOTTOM = platformEnv.isWebDappMode ? 55 : MARGIN;
// Windows and Linux draw the window's buttons, 52 px high, over the corner.
const TOP =
  platformEnv.isDesktopWin || platformEnv.isDesktopLinux ? 60 : MARGIN;

export const FRAME_WIDE_STYLE = {
  top: 'auto',
  left: 'auto',
  right: MARGIN,
  bottom: BOTTOM,
  width: WIDTH,
  height: `calc(100% - ${TOP + BOTTOM}px)`,
  maxHeight: 704,
  borderRadius: '$6',
} as const;

// While the panel waits for a password prompt, and while the app is locked, the
// overlay hides it with `visibility`. The page on top sets one of its own and
// would still show.
export const HIDDEN_STYLES = `[aria-hidden="true"] #${SUPPORT_PANEL_ID} { opacity: 0; }`;

// An open page stays where it is when the panel leaves it free. Otherwise it
// goes to the left, to end beside the panel, and gets narrower only when the
// window has no more room. It moves as the panel comes and goes; a page that
// opens later is in its place at once. Toasts, at the bottom right as well,
// show beside the panel.
const TAKEN = WIDTH + MARGIN + 16;
// The page stays clear of the window buttons of macOS, at the top left.
const PAGE_LEFT = platformEnv.isDesktopMac ? 88 : 16;
// An id outweighs the classes that give the page its width.
const PAGE = '.onekey-modal-screen:not(#any)';
const PAGE_BESIDE_PANEL = `width: min(90%, calc(100vw - ${TAKEN + PAGE_LEFT}px));
translate: min(0px, calc(50vw - ${TAKEN}px - 50%)) 0;`;
// The dialog of a forced update cannot be left, so its button must stay free.
// It makes room like a page and keeps its width. Other dialogs do not move.
const UPDATE = '.onekey-update-dialog';
const UPDATE_BESIDE_PANEL = `translate: min(0px, max(16px - 50vw + 50%, 50vw - ${TAKEN}px - 50%)) 0;`;
const getMotionStyles = (pageFrom: string, updateFrom: string) => `
@keyframes support-panel-page { from { ${pageFrom} } }
@keyframes support-panel-update { from { ${updateFrom} } }
@media (min-width: 768px) and (prefers-reduced-motion: no-preference) {
  ${PAGE} { animation: support-panel-page 150ms ease; }
  ${UPDATE} { animation: support-panel-update 150ms ease; }
}`;

export const BESIDE_PANEL_STYLES = `@media (min-width: 768px) {
  ${PAGE} { ${PAGE_BESIDE_PANEL} }
  ${UPDATE} { ${UPDATE_BESIDE_PANEL} }
  [data-onekey-toast-toaster][data-x-position="right"] {
    right: ${TAKEN}px;
    max-width: calc(100vw - ${TAKEN + 16}px);
  }
}`;
export const ENTER_STYLES = `${BESIDE_PANEL_STYLES}${getMotionStyles('width: 90%; translate: 0;', 'translate: 0;')}`;
export const EXIT_STYLES = getMotionStyles(
  PAGE_BESIDE_PANEL,
  UPDATE_BESIDE_PANEL,
);
