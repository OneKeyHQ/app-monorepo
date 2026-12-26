// PROTO(wide-sidebar) — exploration-space styles, dev-only. The wide sidebar is settled (12-21).
// Colors are the app's own theme variables, so light and dark follow by themselves. Corners, fills, motion and layers are
// --ws-… from tokens.ts; what only stands in for a page or helps build one is in stageCss.ts.
import { HEAD } from './head';
import { SHADOW_VARS } from './shadows';
import { GLASS, ROOT_VARS, fillVars } from './tokens';

export const CSS = `
html[data-ws], html[data-ws] body { background: transparent !important; }
html[data-ws] [data-ws-el="clear"] { background-color: transparent !important; }
html[data-ws] [data-ws-el="band"], html[data-ws] [data-ws-el="gutter"] { background-color: var(--ws-page) !important; }
/* The app's own bars have a height of their own; what they hold starts below ours. */
html[data-ws] [data-ws-el="band"] { height: var(--ws-head) !important; }
html[data-ws] [data-ws-el="card"] { border-radius: 0 !important; border-width: 0 !important; margin: 0 !important; }
/* Search and notifications sit in the sidebar now. */
html[data-ws] *:has(> [data-testid="home-header-search-btn"]) { visibility: hidden; }
html[data-ws] [data-testid="header-right-notification"] { display: none !important; }

/* The page stays covered for now (12-20, again 12-21), so only the sidebar is judged: a blank sheet from the sidebar's
   edge and below the top bar. It sits in the sidebar's row, so it follows the width while the sidebar hides, and it is
   there before a newly opened page paints. Above 10, the browser's own tab column. */
.ws-blank-anchor { position: relative; width: 0; flex-shrink: 0; z-index: var(--ws-layer-cover); }
.ws-blank { position: absolute; left: 0; top: var(--ws-head); width: 100vw; height: calc(100vh - var(--ws-head)); background: var(--ws-page); cursor: default; }

/* The native material shows through; one hairline separates it from the page. */
.ws-sidebar {
  position: relative;
  flex-shrink: 0;
  width: var(--ws-w, 220px);
  overflow: hidden;
  transition: width var(--ws-ms-sidebar-show) var(--ws-ease-move);
}
/* In dark, macOS dyes the glass with the wallpaper's color, strongly (12-22, on a red
   wallpaper). A neutral layer of the glass's own lightness brings it down. It starts clear at the window's edge,
   where glass shows what is behind, and is whole 140 in. A window in the background has no
   see-through, only the dye, so there it is even. */
.t_dark .ws-sidebar {
  background-image: linear-gradient(to right, rgba(${GLASS}, 0) 12px, rgba(${GLASS}, 0.08) 40px, rgba(${GLASS}, 0.3) 76px, rgba(${GLASS}, 0.52) 112px, rgba(${GLASS}, 0.6) 140px);
}
html[data-ws-inactive] .t_dark .ws-sidebar, html[data-ws-inactive].t_dark .ws-sidebar { background-image: none; background-color: rgba(${GLASS}, 0.6); }
/* The edge line sits above the layer and the rows. */
.ws-sidebar::after {
  content: ""; position: absolute; inset: 0; pointer-events: none;
  box-shadow: inset -0.5px 0 0 var(--ws-line); transition: box-shadow var(--ws-ms-fade) ease-out;
}
.ws-inner { position: relative; width: var(--ws-w, 220px); height: 100%; box-sizing: border-box; padding: 0 10px; display: flex; flex-direction: column; }
html[data-ws-collapsed] .ws-sidebar { width: 0; transition-duration: var(--ws-ms-sidebar-hide); }
/* Under the page is macOS 27's Liquid Glass from the native module (app.ts, settled 12-21); the page stays clear over
   the sidebar, but for the layer above in dark. */
/* The content slides out with the edge, as one panel, rather than being cut by it in place. Gone once hidden, not just
   clipped: a clipped row or drag bar would still catch clicks meant for the page. */
.ws-inner { visibility: visible; transition: visibility 0s, transform var(--ws-ms-sidebar-show) var(--ws-ease-move), background-color var(--ws-ms-fade) ease-out, box-shadow var(--ws-ms-fade) ease-out; }
html[data-ws-collapsed] .ws-inner {
  visibility: hidden; transform: translateX(calc(-1 * var(--ws-w, 220px)));
  transition-duration: 0s, var(--ws-ms-sidebar-hide); transition-delay: var(--ws-ms-sidebar-hide), 0s;
}
/* Reduced motion: nothing moves. The content fades, and the width snaps (after the fade, when hiding). */
@media (prefers-reduced-motion: reduce) {
  .ws-sidebar { transition: width 0s; }
  html[data-ws-collapsed] .ws-sidebar { transition-delay: var(--ws-ms-fade); }
  .ws-inner { transition: visibility 0s, opacity var(--ws-ms-fade) ease-out; }
  html[data-ws-collapsed] .ws-inner { transform: none; opacity: 0; transition-duration: 0s, var(--ws-ms-fade); transition-delay: var(--ws-ms-fade), 0s; }
}
/* Pointing at its button while it is hidden floats the sidebar over the page (peek.ts, 12-23): the page's
   own color, as glass only shows under the page, with the floating level's edge and shadow. It fades in over a few px and out faster. */
html[data-ws-peek] .ws-sidebar { overflow: visible; z-index: var(--ws-layer-sidebar); }
html[data-ws-peek] .ws-sidebar::after { opacity: 0; }
html[data-ws-peek] .ws-tools { z-index: var(--ws-layer-tools); }
html[data-ws-peek] .ws-inner { background-color: var(--ws-page); box-shadow: var(--ws-ring), var(--ws-shadow-lg); }
html[data-ws-collapsed][data-ws-peek="out"] .ws-inner {
  visibility: hidden; opacity: 0; transform: translateX(-3px);
  transition: opacity var(--ws-ms-float-hide) ease-out, transform var(--ws-ms-float-hide) ease-out, visibility 0s var(--ws-ms-float-hide); transition-delay: 0s, 0s, var(--ws-ms-float-hide);
}
html[data-ws-collapsed][data-ws-peek="in"] .ws-inner {
  visibility: visible; opacity: 1; transform: none;
  transition: opacity var(--ws-ms-float-show) var(--ws-ease-out), transform var(--ws-ms-float-show) var(--ws-ease-out), visibility 0s; transition-delay: 0s;
}
.ws-peek-top { position: fixed; top: 0; left: 0; width: var(--ws-w, 220px); height: var(--ws-head); pointer-events: none; }
@media (prefers-reduced-motion: reduce) {
  html[data-ws-collapsed][data-ws-peek] .ws-inner { transform: none; }
}
/* Keyboard toggles and keyboard resizing land at once. */
html[data-ws-instant] .ws-sidebar, html[data-ws-instant] .ws-sidebar::after, html[data-ws-instant] .ws-inner { transition: none !important; }

/* Every shadow comes from shadows.ts, which says which one goes on what. */
.t_light, .t_dark { ${SHADOW_VARS} }
/* The values, from tokens.ts. The fills go on the theme's own element, as the app's colors they are made of do. */
:root { ${ROOT_VARS} }
.t_light { ${fillVars('light')} }
.t_dark { ${fillVars('dark')} }
/* The panels and tooltips on the app's own pages, which have lg and a ring of their own today. */
html[data-ws] [data-placement] [data-testid="popover-panel"], html[data-ws] [data-placement][role="tooltip"] > div {
  box-shadow: var(--ws-ring), var(--ws-shadow-md) !important; outline-color: transparent !important;
}
/* The sidebar's header and the page's line up (12-23): the same height, with everything in them, the
   window's own buttons too (app.ts), on its middle. Only the page's has a line, and only over what stops below it. The
   title bar moves the window edge to edge, across the inner padding too. */
:root { --ws-head: ${HEAD}px; --ws-head-tool: calc((var(--ws-head) - 28px) / 2); }
.ws-top { position: relative; height: var(--ws-head); flex-shrink: 0; margin: 0 -10px; }
.ws-space { flex: 1; min-height: 0; }
/* Everything but the top row and the footer scrolls as one: the account, the pages, Browser and its tabs (12-23). Its
   ends fade over a row's height, each by how far there is to scroll that way, so none at rest. No blur, unlike under a
   page's bar: behind the list is glass, not a color, so the sharp text shows through its own blur and turns muddy. The
   fade is a mask for the same reason. No scrollbar, as on the app's pages. 1 below the last row, where its hit area
   ends, so the list never scrolls by that pixel. */
@property --ws-up { syntax: "<number>"; inherits: false; initial-value: 0; }
@property --ws-down { syntax: "<number>"; inherits: false; initial-value: 0; }
.ws-list {
  position: relative; display: flex; flex-direction: column; gap: 2px; min-height: 0; overflow-y: auto; scrollbar-width: none;
  padding-bottom: 1px; scroll-padding: 32px 0;
  animation: ws-up linear both, ws-down linear both; animation-timeline: scroll(self);
  animation-range: 0 32px, calc(100% - 32px) 100%;
  mask:
    linear-gradient(rgb(0 0 0 / calc(1 - var(--ws-up))), rgb(0 0 0 / calc(1 - 0.92 * var(--ws-up))) 6px, rgb(0 0 0 / calc(1 - 0.74 * var(--ws-up))) 12px, rgb(0 0 0 / calc(1 - 0.5 * var(--ws-up))) 17px, rgb(0 0 0 / calc(1 - 0.27 * var(--ws-up))) 23px, rgb(0 0 0 / calc(1 - 0.08 * var(--ws-up))) 28px, #000 32px) intersect,
    linear-gradient(to top, rgb(0 0 0 / calc(1 - var(--ws-down))), rgb(0 0 0 / calc(1 - 0.92 * var(--ws-down))) 6px, rgb(0 0 0 / calc(1 - 0.74 * var(--ws-down))) 12px, rgb(0 0 0 / calc(1 - 0.5 * var(--ws-down))) 17px, rgb(0 0 0 / calc(1 - 0.27 * var(--ws-down))) 23px, rgb(0 0 0 / calc(1 - 0.08 * var(--ws-down))) 28px, #000 32px);
}
.ws-list[data-fits] { animation: none !important; mask: none; }
.ws-list > * { flex-shrink: 0; }
@keyframes ws-up { from { --ws-up: 0; } to { --ws-up: 1; } }
@keyframes ws-down { from { --ws-down: 1; } to { --ws-down: 0; } }
/* The header's mirror at the bottom: as high, with everything on its middle (12-23). Account on the left, then referral
   and the device as icons: the same 28px buttons as at the top. */
.ws-foot { height: var(--ws-head); display: flex; align-items: center; flex-shrink: 0; }
/* Referral and the device sit 4 apart, like every pair of icon buttons, so they line up under search and notifications.
   Each catches half of that 4, so the pointer never crosses a dead strip going from one to the other. */
.ws-foot .ws-row[data-icon-only] + .ws-row[data-icon-only] { margin-left: 4px; }
.ws-foot .ws-row[data-icon-only]:has(+ .ws-row[data-icon-only])::before { inset: -6px -2px -6px 0; }
.ws-foot .ws-row[data-icon-only] + .ws-row[data-icon-only]::before { inset: -6px 0 -6px -2px; }

/* Whose account it is, over the pages (Account.tsx): the window's second row, as high as the first and as the browser's own,
   so the account and the address stand on one line (12-24). The pages start 12 after it: the row's own 4, the list's 2. */
.ws-who-place { height: var(--ws-head); margin-bottom: 6px; display: flex; flex-direction: column; justify-content: center; }
/* While something is being sent the account cannot change, so nothing offers to change it. */
.ws-who-place[inert] .ws-who > .ws-glyph { display: none; }
.ws-who {
  appearance: none; border: 0; margin: 0; background: transparent; font: inherit; text-align: left; box-sizing: border-box;
  position: relative; display: flex; align-items: center; gap: 8px; width: 100%;
  border-radius: var(--ws-radius-md); color: var(--text, #000); cursor: default;
}
/* The account over its wallet's name (12-23): the 24 picture with the wallet's 16 badge, its left edge on the icons'. The
   badge hangs 4 past the right and 2 below; the names start 8 after it. The arrows are centred under the bell. */
.ws-who { height: 44px; gap: 12px; padding: 0 5px 0 8px; }
.ws-who .ws-ico { width: 24px; height: 24px; }
.ws-who .ws-ico > .ws-glyph { padding: 3px; border-radius: var(--ws-radius-picture); background-color: var(--ws-selected); box-sizing: content-box; }
.ws-who-text { display: flex; flex-direction: column; align-items: flex-start; flex: 1; min-width: 0; }
.ws-who-name { max-width: 100%; white-space: nowrap; overflow: hidden; }
.ws-who-name:has(+ .ws-who-wallet) { line-height: 18px !important; }
.ws-who-wallet { line-height: 16px !important; }
.ws-who-name[data-cut] { -webkit-mask-image: linear-gradient(to right, #000 calc(100% - 24px), transparent); mask-image: linear-gradient(to right, #000 calc(100% - 24px), transparent); }
.ws-who > .ws-glyph { margin-left: -4px; color: var(--iconSubdued); }
button.ws-who:active, button.ws-who[aria-expanded="true"] { background-color: var(--ws-selected); }
button.ws-who:focus-visible { outline: 2px solid var(--focusRing); outline-offset: -2px; }
@media (hover: hover) and (pointer: fine) { button.ws-who:not(:active, [aria-expanded="true"]):hover { background-color: var(--ws-hover); } }
html[data-ws-inactive] .ws-who, html[data-ws-inactive] .ws-who .ws-who-name { color: var(--textDisabled); }
/* Icons and labels are $text whether selected or not (decided 12-21); the selected row shows by its fill alone. */
.ws-row {
  appearance: none; border: 0; margin: 0; background: transparent; font: inherit; text-align: left;
  position: relative; display: flex; align-items: center; gap: 8px; flex-shrink: 0;
  width: 100%; min-width: 0; height: 32px; padding: 0 8px; border-radius: var(--ws-radius-md);
  color: var(--text, #000); cursor: default;
}
/* With the window not focused (the main process sets data-ws-inactive), labels and icons go gray: text
   about black 41% and icons 30%; the app's nearest are textDisabled (45%) and iconDisabled (27%). The
   selected fill stays. */
html[data-ws-inactive] .ws-row, html[data-ws-inactive] .ws-tool { color: var(--textDisabled); }
html[data-ws-inactive] .ws-glyph { color: var(--iconDisabled); }
/* The address with them; what a site is flagged for keeps its color. */
html[data-ws-inactive] .ws-field :is(.ws-host, .ws-seen-name, .ws-seen-network) { color: var(--textDisabled); }
html[data-ws-inactive] .ws-risk:is([data-tone="critical"], [data-tone="caution"]) .ws-glyph { color: inherit; }
/* Hover, press and the selected fill switch at once: they follow the pointer, and tabs change tens of times a day. */
.ws-row[data-active] { background-color: var(--ws-selected); }
/* Each row catches 1 into the 2 gap on either side, so moving down the list never passes a pixel where nothing is hovered. */
.ws-row::before { content: ""; position: absolute; inset: -1px 0; }
.ws-row[data-icon-only] { width: 28px; height: 28px; padding: 0; border-radius: var(--ws-radius-md); justify-content: center; }
.ws-row[data-icon-only]::before { content: ""; position: absolute; inset: -6px 0; }
.ws-row[data-icon-only] .ws-label { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
.ws-row:active { background-color: var(--ws-selected); }
.ws-row:focus-visible, .ws-tool:focus-visible { outline: 2px solid var(--focusRing); outline-offset: -2px; }
@media (hover: hover) and (pointer: fine) {
  .ws-row:not([data-active]):hover { background-color: var(--ws-hover); }
}
/* A fixed column, so the labels stay put whatever the icon size. */
.ws-ico { position: relative; display: flex; align-items: center; justify-content: center; width: 20px; flex-shrink: 0; }
.ws-glyph { display: block; flex-shrink: 0; width: var(--sidebar-icon-size); height: var(--sidebar-icon-size); }
/* Decoration: it hangs past the button's corner, so it must not catch the pointer there. */
.ws-badge, .ws-badge * { pointer-events: none; }
.ws-badge { position: absolute; top: -6px; right: -5px; width: 12px; height: 12px; }

/* The account and its menu (Profile.tsx): a row like the pages' when signed in; signed out only the avatar, a button like
   the two beside it, on the icon column. */
.ws-account { display: flex; flex: 1; min-width: 0; margin-right: 4px; }
.ws-account > .ws-row[data-icon-only] { margin-left: 4px; }
.ws-foot .ws-row[aria-expanded="true"] { background-color: var(--ws-selected) !important; }
/* shadcn draws every svg in a menu at 16; the avatar is one too, and fills its own 32. */
.ws-profile-avatar { flex-shrink: 0; }
.ws-profile-avatar svg { width: 100% !important; height: 100% !important; }
/* The unread dot is cut out of the avatar: a ring of a fixed color would show on the row's hover fill. */
.ws-avatar { position: relative; display: block; width: 18px; height: 18px; }
.ws-avatar[data-dot] > * { mask-image: radial-gradient(circle 3.75px at 15.75px 2.25px, transparent 90%, #000 100%); }
.ws-avatar[data-dot]::after { content: ""; position: absolute; top: 0; right: 0; width: 4.5px; height: 4.5px; border-radius: var(--ws-radius-round); background: var(--bgCriticalStrong); }

/* The right edge resizes. Hovering or focusing it, or dragging, turns the edge line brand green, 1px. The
   handle starts below the title bar so the window still moves from there, and sits above the page so both halves catch. */
.ws-resize {
  position: absolute; top: var(--ws-head); bottom: 0; left: calc(var(--ws-w, 220px) - 4px); width: 8px; z-index: var(--ws-layer-sidebar);
  cursor: col-resize; touch-action: none; outline: none;
}
html[data-ws-collapsed] .ws-resize { display: none; }
.ws-sidebar:has(~ .ws-resize:hover)::after { box-shadow: inset -1px 0 0 var(--bgAccent); transition-delay: var(--ws-ms-edge-wait); }
.ws-sidebar:has(~ .ws-resize:focus-visible)::after, html[data-ws-resizing] .ws-sidebar::after { box-shadow: inset -1px 0 0 var(--bgAccent); transition-delay: 0s; }
html[data-ws-resizing], html[data-ws-resizing] * { cursor: col-resize !important; user-select: none !important; }
/* At the narrowest or widest the cursor points the one way the edge can still go, as macOS split views do. */
.ws-resize[data-at="min"] { cursor: e-resize; }
.ws-resize[data-at="max"] { cursor: w-resize; }
html[data-ws-resizing="min"], html[data-ws-resizing="min"] * { cursor: e-resize !important; }
html[data-ws-resizing="max"], html[data-ws-resizing="max"] * { cursor: w-resize !important; }

/* Hide, search and notifications, in the rows' own colors. Hide belongs to the window: it sits by the traffic lights,
   and keeps that spot in both states. Search and notifications are the app's: they end the row
   together (12-23) and go away with the sidebar, as the account does (12-22). */
/* Icon buttons side by side are 4 apart (12-22), so the fill of one never touches the next. Each
   catches half of the 4, so the pointer crosses no dead strip between them. */
.ws-tools, .ws-page-tools, .ws-site-nav { gap: 4px; }
.ws-tools { position: fixed; top: var(--ws-head-tool); left: var(--ws-left-toggle); z-index: var(--ws-layer-sidebar); display: flex; }
.ws-tool {
  position: relative; width: 28px; height: 28px; padding: 0; display: flex; align-items: center; justify-content: center;
  border: 0; border-radius: var(--ws-radius-md); background: transparent; color: var(--text, #000); cursor: default;
}
.ws-tool::before { content: ""; position: absolute; inset: -6px -2px; }
.ws-tool:active { background-color: var(--ws-selected); }
@media (hover: hover) and (pointer: fine) {
  .ws-tool:not(:active):hover { background-color: var(--ws-hover); }
}
/* The bell ends the sidebar's top row, above the device icon (x 196). */
.ws-bell { position: fixed; top: var(--ws-head-tool); left: calc(var(--ws-w, 220px) - 38px); }
.ws-search { position: fixed; top: var(--ws-head-tool); left: calc(var(--ws-w, 220px) - 70px); }
/* Both fade where they are: out before the sidebar's edge reaches them, back in once it has passed. Hidden, not just
   clear, so they take no click or focus. */
.ws-only-open { transition: opacity var(--ws-ms-fade) ease-out var(--ws-ms-tools-hide), visibility 0s; }
html[data-ws-collapsed] .ws-only-open { opacity: 0; visibility: hidden; transition: opacity var(--ws-ms-tools-hide) ease-out, visibility 0s var(--ws-ms-tools-hide); }
/* With the float they come and go as it does. */
html[data-ws-collapsed][data-ws-peek="out"] .ws-only-open { transition: opacity var(--ws-ms-float-hide) ease-out, visibility 0s var(--ws-ms-float-hide); }
html[data-ws-collapsed][data-ws-peek="in"] .ws-only-open { opacity: 1; visibility: visible; transition: opacity var(--ws-ms-float-show) var(--ws-ease-out), visibility 0s; }
html[data-ws-instant] .ws-only-open { transition: none !important; }
.ws-bell[aria-expanded="true"] { background-color: var(--ws-selected); }
/* The badge: 12 round, no ring, set on the button's corner rather than the icon's: 3 past its right edge and
   1 above its top, both buttons 28. Longer counts grow to the left, so the badge never leaves the sidebar. */
.ws-count {
  position: absolute; right: -3px; top: -1px; box-sizing: border-box; min-width: 12px; height: 12px; padding: 0 3px; border-radius: var(--ws-radius-round);
  background: var(--bgCriticalEmphasis, #e5484d); color: var(--textOnColor, #fff); font: 700 9px/12px var(--f-family, system-ui);
  text-align: center; white-space: nowrap; font-variant-numeric: tabular-nums; pointer-events: none;
}
/* Before the notifications guide has been opened: today's bell shows a white dot in the badge instead of a count. */
.ws-count[data-dot] { display: flex; align-items: center; justify-content: center; }
.ws-count[data-dot]::after { content: ""; width: 4px; height: 4px; border-radius: var(--ws-radius-round); background: currentColor; }
/* With the sidebar hidden the page's top bar starts at the window's edge, so its back button moves clear of them,
   40 past the toggle: the step the browser's own bar uses between its buttons. That bar already starts 75 further in. */
html[data-ws] [data-ws-el="band"] { transition: padding-left var(--ws-ms-sidebar-show) var(--ws-ease-move); }
html[data-ws-collapsed] [data-ws-el="band"] { padding-left: 109px !important; transition-duration: var(--ws-ms-sidebar-hide); }
html[data-ws-collapsed] [data-ws-el="band"]:has([data-testid="browser-bar-go-back"]) { padding-left: 34px !important; }
html[data-ws-instant] [data-ws-el="band"] { transition: none !important; }
@media (prefers-reduced-motion: reduce) {
  html[data-ws] [data-ws-el="band"] { transition: none; }
  html[data-ws-collapsed] [data-ws-el="band"] { transition: padding-left 0s var(--ws-ms-fade); }
}

/* The browser's tabs (TabStrip.tsx, tabStripCss.ts): the sidebar's rows lying in a line. */
.ws-tab { position: relative; display: flex; flex-shrink: 0; }
.ws-tab .ws-tab-main { padding-right: 8px; }
/* Room for the × only while it shows, so a long name fades out at the row's edge otherwise. */
.ws-tab:hover .ws-tab-main, .ws-tab[data-active] .ws-tab-main, .ws-tab:focus-within .ws-tab-main { padding-right: 32px; }
/* The row stays lit while the pointer is on its close button: one target for the hover, two for the clicks. */
@media (hover: hover) and (pointer: fine) {
  .ws-tab:hover .ws-tab-main:not([data-active]) { background-color: var(--ws-hover); }
  .ws-tab-close:hover { background-color: var(--ws-selected); }
}
.ws-favicon[hidden] { display: none; }
.ws-favicon:not([hidden]) { display: block; width: 16px; height: 16px; border-radius: var(--ws-radius-favicon); object-fit: contain; }
/* Site icons are 16, full-bleed; every line icon (globe, the ×) keeps the sidebar's 18, as on
   the page rows, so they share one size and one line weight (12-22). */
.ws-tab-close {
  position: absolute; right: 4px; top: 4px; width: 24px; height: 24px; padding: 0; border: 0; border-radius: var(--ws-radius-md);
  display: flex; align-items: center; justify-content: center; background: transparent; color: var(--text, #000);
  cursor: default; opacity: 0;
}
/* Clear rather than hidden while it is not shown: hidden, the keyboard could never reach it. */
.ws-tab:hover .ws-tab-close, .ws-tab[data-active] .ws-tab-close, .ws-tab:has(:focus-visible) .ws-tab-close { opacity: 1; }
.ws-tab-close:active { background-color: var(--bgActive); }
/* Hit area 32 × 32, the row's height, without overlapping the name: the name already leaves 32px while the × shows. */
.ws-tab-close::before { content: ""; position: absolute; inset: -4px; }
.ws-tab-close:focus-visible { outline: 2px solid var(--focusRing); outline-offset: -2px; }
html[data-ws-inactive] .ws-tab-close { color: var(--textDisabled); }


/* Long names fade out at their right edge instead of ending in "…" (12-21). The fade
   sits at the label's own edge, so a name that fits is untouched. */
.ws-sidebar .ws-label {
  text-overflow: clip !important;
  -webkit-mask-image: linear-gradient(to right, #000 calc(100% - 24px), transparent);
  mask-image: linear-gradient(to right, #000 calc(100% - 24px), transparent);
}

/* Renaming in place: the name stays put and gets selected, no field drawn around it; the row keeps a fill. */
.ws-rename {
  flex: 1; min-width: 0; height: 20px; margin: 0; padding: 0; border: 0; background: transparent; color: var(--text);
  font-family: inherit; font-size: 14px; line-height: 20px; font-weight: 400; letter-spacing: inherit; outline: none;
}
.ws-row[data-renaming] { box-sizing: border-box; background-color: var(--ws-field); }
/* No × meanwhile, so its room is the name's. */
.ws-tab .ws-tab-main[data-renaming] { padding-right: 8px !important; }

/* Dragging a tab: nothing else reacts to the pointer meanwhile. */
html[data-ws-dragging] .ws-row:not([data-active]):hover { background-color: transparent; }
html[data-ws-dragging] .ws-tab-close { visibility: hidden !important; }
html[data-ws-dragging], html[data-ws-dragging] * { cursor: default !important; }
/* The top bar, defined 12-22 (TopBar.tsx). The bar and the page under it follow the sidebar's edge at its speed. */
html[data-ws-own-bar] [data-ws-el="band"] * { visibility: hidden !important; }
.ws-page {
  position: absolute; left: 0; top: 0; z-index: 1; width: calc(100vw - var(--ws-w, 220px)); height: 100vh;
  display: flex; flex-direction: column; pointer-events: none; color: var(--text, #000);
  transition: width var(--ws-ms-sidebar-show) var(--ws-ease-move);
}
html[data-ws-collapsed] .ws-page { width: 100vw; transition-duration: var(--ws-ms-sidebar-hide); }
/* The bar itself lets the pointer through, so its empty part still moves the window. */
.ws-bar {
  position: relative; flex-shrink: 0; height: var(--ws-head); box-sizing: border-box; padding: 0 16px 0 var(--ws-left-text);
  display: flex; align-items: center; gap: 8px; background: var(--ws-page);
  transition: padding-left var(--ws-ms-sidebar-show) var(--ws-ease-move);
}
html[data-ws-collapsed] .ws-bar { padding-left: var(--ws-left-text-hidden); transition-duration: var(--ws-ms-sidebar-hide); }
.ws-page:has(.ws-bar > .ws-back) .ws-bar { padding-left: var(--ws-left-tool); }
html[data-ws-collapsed] .ws-page:has(.ws-bar > .ws-back) .ws-bar { padding-left: var(--ws-left-tool-hidden); }
.ws-bar::after {
  content: ""; position: absolute; left: 0; right: 0; bottom: 0; height: 0.5px; background: var(--ws-line);
  opacity: 0; transition: opacity var(--ws-ms-fade) ease-out;
}
.ws-page:is([data-scrolled], [data-line]) > .ws-bar::after { opacity: 1; }
.ws-title { margin: 0; min-width: 0; display: flex; pointer-events: none; }
.ws-page-gap { flex: 1; min-width: 16px; }
.ws-page-tools { display: flex; align-items: center; flex-shrink: 0; pointer-events: auto; }
.ws-back { pointer-events: auto; flex-shrink: 0; }
/* A button whose panel is open keeps the fill, in the pressed color. */
.ws-page-tools .ws-tool:is([aria-expanded="true"], [data-open]) { background-color: var(--ws-selected); }
.ws-page-tools { position: relative; z-index: 2; }
/* No line under the bar once the page moves (12-22): the page runs on up behind it and is lost there, blurred and faded
   into the background. The bar and its buttons stay put. It is half gone 2 below the bar, as the
   bar has names in it and nothing may show through those. The page starts below the bar, so at rest there is nothing to
   fade. Three blurs, the weaker reaching lower: one alone, masked, shows the sharp text through the soft. A page
   that stops below the bar has the line instead (data-line): a website, and one ruled edge to edge, as Perps is. */
.ws-page[data-fade] > .ws-scroll { margin-top: calc(-1 * var(--ws-head)); z-index: -2; }
.ws-page[data-fade] > .ws-bar { background: none; }
.ws-page[data-fade] > .ws-bar::after { content: none; }
.ws-fade, .ws-fade > i { position: absolute; left: 0; right: 0; top: 0; height: calc(var(--ws-head) + 28px); pointer-events: none; }
.ws-fade { z-index: -1; visibility: hidden; transition: visibility 0s var(--ws-ms-fade); }
.ws-fade > i { opacity: 0; transition: opacity var(--ws-ms-fade) ease-out; }
.ws-fade > i:nth-child(1) { backdrop-filter: blur(1px); mask-image: linear-gradient(#000 calc(var(--ws-head) + 10px), transparent calc(var(--ws-head) + 20px)); }
.ws-fade > i:nth-child(2) { backdrop-filter: blur(2px); mask-image: linear-gradient(#000 calc(var(--ws-head) + 2px), transparent calc(var(--ws-head) + 10px)); }
.ws-fade > i:nth-child(3) { backdrop-filter: blur(4px); mask-image: linear-gradient(#000 calc(var(--ws-head) - 6px), transparent calc(var(--ws-head) + 2px)); }
.ws-fade > i:nth-child(4) {
  --at: var(--ws-page);
  background: linear-gradient(
    var(--at) calc(var(--ws-head) - 12px), color-mix(in srgb, var(--at) 92%, transparent) calc(var(--ws-head) - 8px), color-mix(in srgb, var(--at) 74%, transparent) calc(var(--ws-head) - 3px),
    color-mix(in srgb, var(--at) 50%, transparent) calc(var(--ws-head) + 2px), color-mix(in srgb, var(--at) 27%, transparent) calc(var(--ws-head) + 9px), color-mix(in srgb, var(--at) 8%, transparent) calc(var(--ws-head) + 18px), transparent
  );
}
.ws-page[data-scrolled] > .ws-fade { visibility: visible; transition-delay: 0s; }
.ws-page[data-scrolled] > .ws-fade > i { opacity: 1; }
/* The panel beside the page: 360, the form column's width, up to the top of the window, so its title is on the bar's
   line and one line down its side is all that parts them. The page makes room for it; under 900 wide there is none to
   spare, so the panel goes over it. */
.ws-side-clip { position: absolute; top: 0; right: 0; bottom: 0; z-index: 1; width: 400px; overflow: hidden; }
.ws-side {
  box-sizing: border-box; width: 360px; height: 100%; margin-left: 40px; border-left: 0.5px solid var(--ws-line); background: var(--ws-page); pointer-events: auto; cursor: default;
  transform: translateX(100%); visibility: hidden; transition: transform var(--ws-ms-panel-hide) var(--ws-ease-panel), visibility 0s var(--ws-ms-panel-hide);
}
.ws-side-title { user-select: none; margin: 0; height: var(--ws-head); padding: 0 60px 0 var(--ws-left-text); display: flex; align-items: center; }
.ws-page[data-panel] .ws-side { transform: none; visibility: visible; transition: transform var(--ws-ms-panel-show) var(--ws-ease-panel), visibility 0s; }
.ws-page > .ws-scroll { transition: margin-right var(--ws-ms-panel-hide) var(--ws-ease-panel); }
.ws-page[data-panel] > .ws-scroll { margin-right: 360px; transition-duration: var(--ws-ms-panel-show); }
@container ws-page (width < 900px) {
  .ws-page[data-panel] > .ws-scroll { margin-right: 0; }
  .ws-page[data-panel] .ws-side { box-shadow: var(--ws-shadow-lg); }
}
.ws-scroll { position: relative; isolation: isolate; flex: 1; min-height: 0; overflow-y: auto; pointer-events: auto; background: var(--ws-page); cursor: default; }
.ws-page { container: ws-page / inline-size; }
.ws-url:focus-visible, .ws-risk:focus-visible, .ws-seen:focus-visible { outline: 2px solid var(--focusRing); outline-offset: -2px; }
/* A website (SiteBar.tsx): the same bar with the address on the left. Its line always shows; the site is under it. */
.ws-page[data-site] { height: var(--ws-head); }
.ws-page[data-site] .ws-bar { padding-left: var(--ws-left-tool); }
html[data-ws-collapsed] .ws-page[data-site] .ws-bar { padding-left: var(--ws-left-tool-hidden); }
.ws-site-nav { pointer-events: auto; flex-shrink: 0; align-items: center; }
.ws-bar .ws-tool:disabled { color: var(--iconDisabled); background: transparent; }
.ws-tool[data-on] { color: var(--iconSuccess); }
/* The address: one field from the page controls to the right edge, always there, with the network and the account the site sees at its end. 12 from the button on either side; the domain and what the site is flagged for always show whole. */
.ws-field { pointer-events: auto; position: relative; flex: 1; min-width: 0; display: flex; align-items: center; box-sizing: border-box; height: 32px; margin: 0 4px; padding: 0 2px; border-radius: var(--ws-radius-lg); background: var(--ws-field); }
.ws-url { appearance: none; border: 0; margin: 0; padding: 0; background: transparent; position: absolute; inset: 0; border-radius: inherit; cursor: text; }
/* The app's own bar over the site, which counts up by itself, would be a second one. */
[role="progressbar"]:has(+ * > webview) { display: none !important; }
/* Loading (SiteLoading.tsx): a light lying along the field's bottom edge, not a line with a tint. One color, the app's brand green (12-23), full at the head and going out behind it, and one falloff, by the distance to the light: straight up from its length, in an arc around its head. What looks like a line is only where it is brightest, and the field's corners cut it like everything else in the field. */
.ws-loading { position: absolute; inset: 0; border-radius: inherit; overflow: hidden; pointer-events: none; transition: opacity var(--ws-ms-fade) ease-out; }
.ws-loading[data-done] { opacity: 0; transition: opacity var(--ws-ms-load-hide) ease-out var(--ws-ms-load-rest); }
.ws-loading > i {
  --ahead: 160px; --falloff: rgb(0 0 0 / 0.85) 0px, rgb(0 0 0 / 0.68) 1px, rgb(0 0 0 / 0.48) 2px, rgb(0 0 0 / 0.35) 3px, rgb(0 0 0 / 0.27) 4.5px, rgb(0 0 0 / 0.215) 6px, rgb(0 0 0 / 0.18) 8px, rgb(0 0 0 / 0.14) 12px, rgb(0 0 0 / 0.12) 16px, rgb(0 0 0 / 0.105) 20px, rgb(0 0 0 / 0.08) 28px, rgb(0 0 0 / 0.058) 50px, rgb(0 0 0 / 0.035) 90px, rgb(0 0 0 / 0) 160px;
  position: absolute; inset: 0 calc(-1 * var(--ahead)) 0 0;
  background: linear-gradient(to left, var(--bgAccent) var(--ahead), color-mix(in srgb, var(--bgAccent) 55%, transparent) 60%, transparent);
  mask: linear-gradient(to top, var(--falloff)) left / calc(100% - var(--ahead)) 100% no-repeat, radial-gradient(circle at 0 100%, var(--falloff)) right / var(--ahead) 100% no-repeat;
  transform: translateX(round((var(--at) - 1) * (100% - var(--ahead)), 1px)); transition: transform var(--ws-ms-load) var(--ws-ease-out);
}
@starting-style { .ws-loading { opacity: 0; } .ws-loading > i { transform: translateX(calc(var(--ahead) - 100%)); } }
/* What gives way when the field is short of room: the names of what the site sees, down to their pictures (55 each), then the domain. */
.ws-field:has(> .ws-url:active) { background: var(--ws-field-pressed); }
.ws-field .ws-risk:is([data-open], :active) { background: var(--ws-in-field-pressed); }
@media (hover: hover) and (pointer: fine) {
  /* Darker only while a click would edit the address: over anything else in it that lights instead, one thing at a time. */
  .ws-field:has(> .ws-url:hover):not(:has(> .ws-url:active)) { background: var(--ws-field-hover); }
  .ws-field .ws-risk:not([data-open], :active):hover { background: var(--ws-in-field-hover); }
}
.ws-risk { appearance: none; border: 0; margin: 0 2px 0 0; position: relative; background: transparent; flex-shrink: 0; display: flex; align-items: center; gap: 6px; height: 28px; padding: 0 5px; border-radius: var(--ws-radius-md); color: var(--iconSubdued); white-space: nowrap; cursor: default; }
.ws-risk[data-tone="critical"] { color: var(--textCritical); }
.ws-risk[data-tone="success"] { color: var(--iconSuccess); }
.ws-risk[data-tone="caution"] { color: var(--textCaution); }
.ws-host { position: relative; flex-shrink: 0; white-space: nowrap; pointer-events: none; }
.ws-domain { flex-shrink: 1; min-width: 0; overflow: hidden; direction: rtl; margin-right: 12px; }
.ws-field[data-cut] > .ws-domain { mask-image: linear-gradient(to left, #000 calc(100% - 24px), transparent); }
/* What the site sees, at the end of its field: the network and the account side by side, pictures at the icons' size. Small
   raised buttons, as the open tab above (12-24): 24 in the field's 32, 4 from its edges. Pressed and open lie flat, and so does one that cannot be pressed. */
.ws-seen-group { position: relative; pointer-events: auto; display: flex; align-items: center; justify-content: flex-end; gap: 6px; flex-shrink: 10000; min-width: 0; margin: 0 2px 0 auto; box-sizing: border-box; }
/* No less than its buttons at their narrowest: both, or the network alone where the sidebar says the account. */
.ws-seen-group:has(> .ws-seen + .ws-seen) { min-width: 116px; }
.ws-seen-group:has(> .ws-seen:only-child) { min-width: 55px; }
.ws-seen-group:has(> .ws-seen:only-child:disabled) { min-width: 36px; }
.ws-seen-group:has(.ws-seen-stack) { min-width: 79px; }
.ws-seen { appearance: none; border: 0; margin: 0; background: transparent; position: relative; display: flex; align-items: center; gap: 6px; height: 24px; min-width: 55px; padding: 0 8px 0 4px; border-radius: var(--ws-radius-in-field); white-space: nowrap; cursor: default; }
.ws-seen:disabled { min-width: 36px; }
/* Several networks and one account, the sidebar's: the pictures alone. */
.ws-seen:has(> .ws-seen-stack:only-child) { min-width: 0; padding: 0 4px; }
.ws-seen-group:has(.ws-seen-stack:only-child) { min-width: min-content; }
.ws-seen:not(:disabled) { background: var(--ws-raised); box-shadow: var(--ws-ring), var(--ws-shadow-sm); }
@media (hover: hover) and (pointer: fine) {
  .ws-seen:not(:disabled, [data-open], :active):hover { background: var(--ws-raised-hover); }
}
.ws-seen:not(:disabled):is([data-open], :active) { background: var(--ws-raised-pressed); box-shadow: var(--ws-ring); }
/* To the field's edges, and half of the space between them: beside one, a click would edit the address instead. */
:is(.ws-seen, .ws-risk)::before { content: ""; position: absolute; inset: -2px; }
.ws-seen::before { inset: -4px -3px; }
.ws-seen > * { flex-shrink: 0; }
.ws-seen > .ws-seen-name, .ws-seen > .ws-seen-network { flex-shrink: 1; min-width: 0; max-width: 140px !important; }
/* Room for the longest test networks: what tells them apart is their last word. */
.ws-seen > .ws-seen-network { max-width: 180px !important; }
.ws-seen > :is(.ws-seen-name, .ws-seen-network) { text-overflow: clip !important; }
.ws-seen[data-cut] > :is(.ws-seen-name, .ws-seen-network) { mask-image: linear-gradient(to right, #000 calc(100% - 24px), transparent); }
.ws-seen-stack { display: flex; }
/* The gap between overlapping pictures is the button's color. */
.ws-seen-stack > * + * { margin-left: -6px; box-shadow: 0 0 0 1.5px var(--ws-raised), 0 0 0 1.5px var(--ws-page); border-radius: var(--ws-radius-round); }
/* Short of room, the network keeps its picture alone, then the account's name is cut; the domain never is. */
@container ws-page (width < 700px) { .ws-seen-network { display: none !important; } .ws-seen:has(> .ws-seen-network) { min-width: 0; padding: 0 3px; flex-shrink: 0; } .ws-seen-group:has(> .ws-seen:only-child > .ws-seen-network) { min-width: 24px; } }
/* What shadcn's components (shadcn/) take from us besides the colors: the app's font. A menu covers the title bar's drag area too, so a
   click there closes it. */
:root { --ws-font: OneKeySans, ui-sans-serif, system-ui, sans-serif; }
[data-base-ui-inert] { -webkit-app-region: no-drag; }
/* App updates belong to every page, so they sit here; nothing shows until there is one. */
.ws-update { flex-shrink: 0; }
/* As far from the list as from the buttons under it. */
.ws-update:has(button, [role="button"]) { padding-top: var(--ws-head-tool); }
@media (prefers-reduced-motion: reduce) {
  .ws-loading > i { transition: none; }
  .ws-side, .ws-page[data-panel] .ws-side, .ws-page > .ws-scroll { transition: none; }
  .ws-page, .ws-bar { transition: none; }
  html[data-ws-collapsed] .ws-page, html[data-ws-collapsed] .ws-bar { transition: width 0s var(--ws-ms-fade), padding-left 0s var(--ws-ms-fade); }
}
html[data-ws-instant] .ws-page, html[data-ws-instant] .ws-bar { transition: none !important; }
/* Under the title of the app's account window (AccountWindow.tsx). */
.ws-also:not(:empty) { display: block; padding: 0 20px 8px; }
`;
