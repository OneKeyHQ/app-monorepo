import platformEnv from '@onekeyhq/shared/src/platformEnv';

// Desktop Swap surfaces float every panel — Swap, Limit, the provider list and
// the Stocks market / trade / positions cards — on one shared halo, so switching
// the Swap / Stocks / Limit tabs never changes how a card sits on the page.
// Keep all of them on these values instead of copying the shadow inline.
export const SWAP_DESKTOP_CARD_SHADOW_WEB_STYLE = {
  boxShadow: '0px 0px 24px 0px rgba(0, 0, 0, 0.06)',
} as const;

export const SWAP_DESKTOP_CARD_SHADOW_NATIVE_STYLE = {
  shadowColor: 'rgba(0, 0, 0, 0.08)',
  shadowOffset: { width: 0, height: 0 },
  shadowOpacity: 1,
  shadowRadius: 24,
} as const;

// Phones and tablets show these order and schedule cards only as the pane
// beside a form, bordered on the page's own background. An iOS shadow on a
// view with no background is drawn under each child instead (a gray halo
// around every icon and line of text), so there the cards go without it.
export const SWAP_PANE_CARD_SHADOW_NATIVE_STYLE = platformEnv.isNative
  ? undefined
  : SWAP_DESKTOP_CARD_SHADOW_NATIVE_STYLE;
