import platformEnv from '@onekeyhq/shared/src/platformEnv';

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
const getPageMotionStyles = (from: string) => `
@keyframes support-panel-page { from { ${from} } }
@media (min-width: 768px) and (prefers-reduced-motion: no-preference) {
  ${PAGE} { animation: support-panel-page 150ms ease; }
}`;

export const BESIDE_PANEL_STYLES = `@media (min-width: 768px) {
  ${PAGE} { ${PAGE_BESIDE_PANEL} }
  [data-onekey-toast-toaster][data-x-position="right"] {
    right: ${TAKEN}px;
    max-width: calc(100vw - ${TAKEN + 16}px);
  }
}`;
export const ENTER_STYLES = `${BESIDE_PANEL_STYLES}${getPageMotionStyles('width: 90%; translate: 0;')}`;
export const EXIT_STYLES = getPageMotionStyles(PAGE_BESIDE_PANEL);
