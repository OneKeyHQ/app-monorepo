// cspell:ignore subgrid
// Layout constants and the stylesheet for what the shared components' props
// can't express (CSS grid, hit areas, the fold). Web only.
import type { CSSProperties } from 'react';

import { DESKTOP_MODE_UI_PAGE_BORDER_WIDTH } from '@onekeyhq/components/src/utils/sidebar';

// Fits the longest English label ("Remove & Claim rewards", 181px) 24 or more
// from the value.
export const ACTION_COLUMN: CSSProperties = {
  width: 205,
  flexShrink: 0,
  display: 'flex',
  justifyContent: 'flex-end',
};

// Raised like the Swap cards beside it: a hairline, and a shadow that only
// falls below. Inside, the protocol's bar and its tables' headers share one
// light background; open, the bar ends on the same hairline (CARD_FOLD_TOP).
export const CARD_STYLE: CSSProperties = {
  backgroundColor: 'var(--bgApp)',
  borderRadius: 12,
  boxShadow: `0 0 0 ${DESKTOP_MODE_UI_PAGE_BORDER_WIDTH}px var(--borderSubdued), 0 1px 1px -0.5px rgba(0, 0, 0, 0.05), 0 3px 4px -3px rgba(0, 0, 0, 0.07)`,
  overflow: 'clip',
};

// The rows' top edge, so it folds away with them and is gone once they are.
export const CARD_FOLD_TOP: CSSProperties = {
  boxShadow: `inset 0 ${DESKTOP_MODE_UI_PAGE_BORDER_WIDTH}px 0 var(--borderSubdued)`,
};

// A card's value column is as wide as its longest value.
export const CARD_VALUE_COLUMN: CSSProperties = {
  paddingLeft: 16,
  display: 'flex',
  justifyContent: 'flex-end',
};

// A table's header: 8 inside the card, so that much less round.
export const TABLE_HEADER_STYLE: CSSProperties = {
  height: 32,
  marginLeft: 8,
  marginRight: 8,
  marginBottom: 4,
  paddingLeft: 8,
  paddingRight: 8,
  boxSizing: 'border-box',
  backgroundColor: 'var(--bgSubdued)',
  borderRadius: 4,
};

export const FOCUS_RING = {
  outlineColor: '$focusRing',
  outlineStyle: 'solid',
  outlineWidth: 2,
} as const;

const STYLE_ID = 'defi-protocol-card-style';

// The columns' minimums: balances start after 36% of the card, or after 28.5%
// beside rewards, which start 16% later. The name takes the rest and wraps
// first; the buttons' column ends with the card's 16.
const CSS = `
/* 40px targets around the 30px pills and the 36px chips. */
[data-defi-card-action] button::before {
  content: "";
  position: absolute;
  inset: -6px -1px;
}
[data-defi-chip]::before {
  content: "";
  position: absolute;
  inset: -3px 0;
}

/* A card's tables share its columns, each as wide as its widest content in
   any of them. */
[data-defi-card-grid] {
  container-type: inline-size;
  display: grid;
  grid-template-columns:
    minmax(148px, 1fr)
    minmax(min-content, max-content)
    max-content
    221px;
}
[data-defi-card-grid="rewards"] {
  grid-template-columns:
    minmax(calc(16px + clamp(124px, 17%, 148px)), 1fr)
    minmax(16%, max-content)
    minmax(min-content, max-content)
    max-content
    221px;
}
[data-defi-card-grid]::before {
  content: "";
  grid-column: 2 / -2;
  width: calc(64cqw - 221px);
}
[data-defi-card-grid="rewards"]::before {
  width: calc(71.5cqw - 221px);
}
[data-defi-card-part],
[data-defi-card-line] {
  display: grid;
  grid-template-columns: subgrid;
}
[data-defi-card-line] {
  align-items: center;
}
[data-defi-card-grid] > *,
[data-defi-card-part] > * {
  grid-column: 1 / -1;
}
/* Without subgrid (Chrome before 117) each line keeps the same fixed shares,
   so the columns still line up. */
@supports not (grid-template-columns: subgrid) {
  [data-defi-card-grid],
  [data-defi-card-part] {
    display: block;
  }
  [data-defi-card-grid]::before {
    display: none;
  }
  [data-defi-card-line] {
    grid-template-columns: minmax(0, 1fr) 24% 16% 221px;
  }
  [data-defi-card-grid="rewards"] [data-defi-card-line] {
    grid-template-columns: minmax(0, 1fr) 17% 17% 14% 221px;
  }
}

/* Two even lines rather than a date cut in two. */
[data-defi-card-row] > :first-child span {
  text-wrap: balance;
}
[data-defi-card-action] button {
  max-width: 100%;
  height: auto !important;
}
[data-defi-card-action] button span {
  white-space: normal !important;
  text-align: center !important;
  text-wrap: balance !important;
}
[data-defi-card-link] {
  position: relative;
}
[data-defi-card-link]::before {
  content: "";
  position: absolute;
  inset: -8px -12px -8px -4px;
}

/* The link sits over the bar's button, so the bar as a whole keeps the button's
   hover look; only pressing the button itself looks pressed. The weight beats
   the accordion's own focus color, which would otherwise keep a clicked bar
   from reacting until the focus moves on. */
@media (hover: hover) {
  :root:root:root:root [data-defi-card-bar]:hover > button {
    background-color: var(--bgHover) !important;
  }
}
:root:root:root:root [data-defi-card-bar]:hover > button:active {
  background-color: var(--bgActive) !important;
}
/* The card cuts off what is outside of it: the ring is drawn inside. */
[data-defi-card-bar] > button:focus-visible {
  outline: none !important;
}
[data-defi-card-bar] > button:focus-visible::before {
  content: "";
  position: absolute;
  inset: 4px;
  border-radius: 8px;
  outline: 2px solid var(--focusRing);
}

/* Text buttons: the health factor's explanation and a position's other assets.
   The latter's target grows upward: below it is the next row. */
[data-defi-card-hf],
[data-defi-card-more-assets] {
  position: relative;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: none;
  font: inherit;
  cursor: default;
  display: flex;
}
/* The underline takes no room, or the label would sit half a pixel high. */
[data-defi-card-hf] > span {
  border-bottom: 1px dashed var(--borderStrong);
  margin-bottom: -1px;
}
[data-defi-card-hf]::before {
  content: "";
  position: absolute;
  inset: -10px -4px;
}
[data-defi-card-more-assets]::before {
  content: "";
  position: absolute;
  inset: -16px -8px -8px;
}
[data-defi-card-hf]:hover > span,
[data-defi-card-more-assets]:hover > span {
  color: var(--text) !important;
}
[data-defi-card-hf]:active > span,
[data-defi-card-more-assets]:active > span {
  color: var(--textSubdued) !important;
}
[data-defi-card-hf]:focus-visible,
[data-defi-card-more-assets]:focus-visible {
  outline: 2px solid var(--focusRing);
  outline-offset: 2px;
}

/* The glyph has 6.6px of air on each side of its 24px box: this puts its tip
   on the right edge the pills end on. */
[data-defi-card-chevron] {
  display: flex;
  margin-right: -6.6px;
}
[data-defi-card-chevron="open"] {
  transform: rotate(180deg);
}

/* Rows fold into their bar. They stay mounted, so closed ones are hidden from
   the keyboard and screen readers too. Clip, not hidden: a hidden box scrolls,
   and tabbing into a row before the fold is open would scroll it. The fold
   does the clipping, not its row: while it moves, the row is a fraction of a
   height that is that fraction already, and would leave a gap below. */
[data-defi-card-fold] {
  display: grid;
  grid-template-rows: 1fr;
  grid-template-columns: minmax(0, 1fr);
  overflow: hidden;
  overflow: clip;
}
[data-defi-card-fold="closed"] {
  grid-template-rows: 0fr;
}
[data-defi-card-fold] > div {
  min-height: 0;
}
[data-defi-card-fold="closed"] > div {
  visibility: hidden;
}

/* The health factor shows on the bar while the rows are folded away. */
[data-defi-card-count="hidden"] {
  opacity: 0;
  visibility: hidden;
}
[data-defi-card][data-animate] [data-defi-card-count] {
  transition: opacity 120ms ease;
}
[data-defi-card][data-animate] [data-defi-card-count="hidden"] {
  transition:
    opacity 120ms ease,
    visibility 0s linear 120ms;
}

/* Only a click moves: keyboard toggles and jumps from a chip land at once, or
   the page would still be moving under what they scroll to. --fold-ms grows
   with the rows' height. */
@media (prefers-reduced-motion: no-preference) {
  [data-defi-card][data-animate] {
    --fold: var(--fold-ms) cubic-bezier(0.25, 1, 0.5, 1);
  }
  [data-defi-card][data-animate] [data-defi-card-chevron] {
    transition: transform var(--fold);
  }
  [data-defi-card][data-animate] [data-defi-card-fold] {
    transition: grid-template-rows var(--fold);
  }
  /* Closing, the rows stay visible until the fold is done. */
  [data-defi-card][data-animate] [data-defi-card-fold="closed"] > div {
    transition: visibility 0s linear var(--fold-ms);
  }
}

/* Gentler, not zero: opening rows fade in place, nothing moves. */
@media (prefers-reduced-motion: reduce) {
  [data-defi-card-fold="closed"] > div {
    opacity: 0;
  }
  [data-defi-card][data-animate="open"] [data-defi-card-fold] > div {
    transition: opacity 120ms ease;
  }
}

/* Keyboard focus scrolls clear of the sticky tabs (52) and chips (49). */
[data-defi-chip],
[data-defi-card-header] > button,
[data-defi-card-link],
[data-defi-card-hf],
[data-defi-card-action] button {
  scroll-margin: 113px 0 24px;
}
`;

export function ensureProtocolCardStyle() {
  if (typeof document === 'undefined') return;
  const existing = document.getElementById(STYLE_ID);
  if (existing) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = CSS;
  document.head.appendChild(style);
}

// A cut-off name shows in full on hover; a name that fits stays quiet.
export function titleIfTruncated(event: { currentTarget: unknown }) {
  const element = event.currentTarget as HTMLElement;
  element.title =
    element.scrollWidth > element.clientWidth ||
    element.scrollHeight > element.clientHeight
      ? (element.textContent ?? '')
      : '';
}
