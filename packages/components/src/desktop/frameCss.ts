// The window's frame: the sidebar, and the bar on top of a page. Its marks on the root (data-ws-…) are set by the sidebar
// (kit/src/components/DesktopFrame) and, for the glass and the window's focus, by the main process (apps/desktop/app).
// Colors are the app's own theme variables, so light and dark follow by themselves. Corners, fills, motion and layers are
// --ws-… from tokens.ts.
import { GLASS } from './tokens';

export const FRAME_CSS = `
/* The window's glass lies under the page, so what the page has over the sidebar is clear. */
html[data-ws-glass], html[data-ws-glass] body { background: transparent !important; }
/* How wide the sidebar is right now. */
:root { --ws-now: var(--ws-w, 220px); }
html[data-ws-collapsed] { --ws-now: 0px; }

/* Where the window has glass it shows through, otherwise the sidebar has a color of its own; one hairline separates it from
   the page. */
.ws-sidebar {
  position: relative;
  flex-shrink: 0;
  background-color: var(--bgSidebar);
  width: var(--ws-w, 220px);
  overflow: hidden;
  transition: width var(--ws-ms-sidebar-show) var(--ws-ease-show);
}
/* In dark, macOS dyes the glass with the wallpaper's color, strongly. A neutral layer of the glass's own lightness brings it down. It starts clear at the window's edge,
   where glass shows what is behind, and is whole 140 in. A window in the background has no
   see-through, only the dye, so there it is even. */
html[data-ws-glass] .t_dark .ws-sidebar, html[data-ws-glass].t_dark .ws-sidebar {
  background-image: linear-gradient(to right, rgba(${GLASS}, 0) 12px, rgba(${GLASS}, 0.08) 40px, rgba(${GLASS}, 0.3) 76px, rgba(${GLASS}, 0.52) 112px, rgba(${GLASS}, 0.6) 140px);
}
html[data-ws-glass][data-ws-inactive] .t_dark .ws-sidebar, html[data-ws-glass][data-ws-inactive].t_dark .ws-sidebar { background-image: none; background-color: rgba(${GLASS}, 0.6); }
/* The edge line sits above the layer and the rows. */
.ws-sidebar::after {
  content: ""; position: absolute; inset: 0; pointer-events: none;
  box-shadow: inset -0.5px 0 0 var(--ws-line); transition: box-shadow var(--ws-ms-fade) ease-out;
}
html[data-ws-glass] .ws-sidebar { background-color: transparent; }
.ws-inner { position: relative; width: var(--ws-w, 220px); height: 100%; box-sizing: border-box; padding: 0 10px; display: flex; flex-direction: column; }
html[data-ws-collapsed] .ws-sidebar { width: 0; transition-duration: var(--ws-ms-sidebar-hide); transition-timing-function: var(--ws-ease-move); }
/* The content slides out with the edge, as one panel, rather than being cut by it in place. Gone once hidden, not just
   clipped: a clipped row or drag bar would still catch clicks meant for the page. */
.ws-inner { visibility: visible; transition: visibility 0s, transform var(--ws-ms-sidebar-show) var(--ws-ease-show), background-color var(--ws-ms-fade) ease-out, box-shadow var(--ws-ms-fade) ease-out; }
html[data-ws-collapsed] .ws-inner {
  visibility: hidden; transform: translateX(calc(-1 * var(--ws-w, 220px)));
  transition-duration: 0s, var(--ws-ms-sidebar-hide); transition-delay: var(--ws-ms-sidebar-hide), 0s; transition-timing-function: var(--ws-ease-move);
}
/* Reduced motion: nothing moves. The content fades, and the width snaps (after the fade, when hiding). */
@media (prefers-reduced-motion: reduce) {
  .ws-sidebar { transition: width 0s; }
  html[data-ws-collapsed] .ws-sidebar { transition: width 0s var(--ws-ms-fade); }
  .ws-inner { transition: visibility 0s, opacity var(--ws-ms-fade) ease-out; }
  html[data-ws-collapsed] .ws-inner { transform: none; opacity: 0; transition-duration: 0s, var(--ws-ms-fade); transition-delay: var(--ws-ms-fade), 0s; transition-timing-function: ease-out; }
}
/* Pointing at its button while it is hidden floats the sidebar over the page (DesktopFrame/peek.ts): the page's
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
/* As tall as the tallest bar it can be over: the browser's, two rows. */
.ws-peek-top { position: fixed; top: 0; left: 0; width: var(--ws-w, 220px); height: calc(2 * var(--ws-head)); pointer-events: none; }
@media (prefers-reduced-motion: reduce) {
  html[data-ws-collapsed][data-ws-peek] .ws-inner { transform: none; }
}
/* Keyboard toggles and keyboard resizing land at once. */
html[data-ws-instant] .ws-sidebar, html[data-ws-instant] .ws-sidebar::after, html[data-ws-instant] .ws-inner { transition: none !important; }
/* The panels and tooltips of the app's own pages, which have a larger shadow and a ring of their own on the web. */
[data-placement] [data-testid="popover-panel"], [data-placement][role="tooltip"] > div {
  box-shadow: var(--ws-ring), var(--ws-shadow-md) !important; outline-color: transparent !important;
}
/* The sidebar's header and the page's line up: the same height, with everything in them, the
   window's own buttons too, on its middle. Only the page's has a line, and only over what stops below it. The
   title bar moves the window edge to edge, across the inner padding too. */
.ws-top { position: relative; height: var(--ws-head); flex-shrink: 0; margin: 0 -10px; }
.ws-space { flex: 1; min-height: 0; }
/* Everything but the top row and the footer scrolls as one: the account, the pages, Browser and its tabs. Its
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
/* The header's mirror at the bottom: as high, with everything on its middle. Account on the left, then referral
   and the device as icons: the same 28px buttons as at the top. */
.ws-foot { height: var(--ws-head); display: flex; align-items: center; flex-shrink: 0; }
/* Referral and the device sit 4 apart, like every pair of icon buttons, so they line up under search and notifications.
   Each catches half of that 4, so the pointer never crosses a dead strip going from one to the other. */
.ws-foot .ws-row[data-icon-only] + .ws-row[data-icon-only] { margin-left: 4px; }
.ws-foot .ws-row[data-icon-only]:has(+ .ws-row[data-icon-only])::before { inset: -6px -2px -6px 0; }
.ws-foot .ws-row[data-icon-only] + .ws-row[data-icon-only]::before { inset: -6px 0 -6px -2px; }

/* Whose account it is, over the pages: the window's second row, as high as the first and as the browser's own,
   so the account and the address stand on one line. The pages start 12 after it: the row's own 4, the list's 2. */
.ws-who-place { height: var(--ws-head); margin-bottom: 6px; display: flex; flex-direction: column; justify-content: center; }
/* While something is being sent the account cannot change, so nothing offers to change it. */
.ws-who-place[inert] .ws-who > .ws-glyph { display: none; }
.ws-who {
  appearance: none; border: 0; margin: 0; background: transparent; font: inherit; text-align: left; box-sizing: border-box;
  position: relative; display: flex; align-items: center; gap: 8px; width: 100%;
  border-radius: var(--ws-radius-md); color: var(--text, #000); cursor: default;
}
/* The account over its wallet's name: the 24 picture with the wallet's 16 badge, its left edge on the icons'. The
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
/* Icons and labels are $text whether selected or not; the selected row shows by its fill alone. */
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
/* Decoration: it hangs past the button's corner, so it must not catch the pointer there. */
.ws-badge, .ws-badge * { pointer-events: none; }
.ws-badge { position: absolute; top: -6px; right: -5px; width: 12px; height: 12px; }

/* The account and its menu: a row like the pages' when signed in; signed out only the avatar, a button like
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
   together and go away with the sidebar, as the account does. */
/* Icon buttons side by side are 4 apart, so the fill of one never touches the next. Each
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
/* Both fade where they are: out as the sidebar's edge comes for them, back in once it has passed. Hidden, not just
   clear, so they take no click or focus. */
.ws-only-open { transition: opacity var(--ws-ms-fade) ease-out var(--ws-ms-tools-show), visibility 0s; }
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
/* Before the notifications guide has been opened there is no count but a dot. Smaller, so it is set on the bell's own
   curve rather than on the button's corner, and stands off it by as much as the bell's line is thick (1.5). */
.ws-count[data-dot] { right: 3.5px; top: 2.5px; min-width: 0; width: 6px; height: 6px; padding: 0; }

/* Long names fade out at their right edge instead of ending in "…". The fade
   sits at the label's own edge, so a name that fits is untouched. */
.ws-sidebar .ws-label {
  text-overflow: clip !important;
  -webkit-mask-image: linear-gradient(to right, #000 calc(100% - 24px), transparent);
  mask-image: linear-gradient(to right, #000 calc(100% - 24px), transparent);
}
/* App updates belong to every page, so they sit here; nothing shows until there is one. */
.ws-update { flex-shrink: 0; }
/* As far from the list as from the buttons under it. */
.ws-update:has(button, [role="button"]) { padding-top: var(--ws-head-tool); }
/* A page's bar, on top of it. What it has on the left is set where a button or a text looks to start on the page's edge. */
/* The bar itself lets the pointer through, so its empty part still moves the window. */
.ws-bar {
  position: relative; flex-shrink: 0; height: var(--ws-head); box-sizing: border-box; padding: 0 16px 0 var(--ws-left-text);
  display: flex; align-items: center; gap: 8px; background: var(--ws-page);
  transition: padding-left var(--ws-ms-sidebar-show) var(--ws-ease-show);
}
html[data-ws-collapsed] .ws-bar { padding-left: var(--ws-left-text-hidden); transition-duration: var(--ws-ms-sidebar-hide); transition-timing-function: var(--ws-ease-move); }
.ws-bar::after {
  content: ""; position: absolute; left: 0; right: 0; bottom: 0; height: 0.5px; background: var(--ws-line);
  opacity: 0; transition: opacity var(--ws-ms-fade) ease-out;
}
.ws-title { margin: 0; min-width: 0; display: flex; pointer-events: none; }
.ws-page-gap { flex: 1; min-width: 16px; }
.ws-page-tools { display: flex; align-items: center; flex-shrink: 0; pointer-events: auto; }
.ws-back { pointer-events: auto; flex-shrink: 0; }
/* A button whose panel is open keeps the fill, in the pressed color. */
.ws-page-tools .ws-tool:is([aria-expanded="true"], [data-open]) { background-color: var(--ws-selected); }
/* A page's own tools, in the bar with the rest (kit's BarSlot.tsx); its star comes before what else it has. */
.ws-bar-slot { display: contents; }
.ws-first { order: -1; }
.ws-bar-search { width: 208px; flex-shrink: 0; margin-right: -12px; }
.ws-bar .ws-tool:disabled { color: var(--iconDisabled); background: transparent; }
.ws-bar:has(> .ws-back), .ws-bar[data-fill] { padding-left: var(--ws-left-tool); }
html[data-ws-collapsed] :is(.ws-bar:has(> .ws-back), .ws-bar[data-fill]) { padding-left: var(--ws-left-tool-hidden); }
/* A line only under what stops below the bar: a website, and a page ruled edge to edge, as Perps is. */
.ws-bar[data-line]::after { opacity: 1; }
.ws-bar-fill { display: flex; align-items: center; flex: 1; min-width: 0; pointer-events: auto; }
/* A tool that says its value beside its icon. */
.ws-tool[data-value] { width: auto; padding: 0 6px; gap: 4px; }
/* The line of the panel beside the page, on through the bar. */
.ws-panel-edge { position: absolute; top: 0; right: 0; height: var(--ws-head); width: 0; border-left: 0.5px solid var(--ws-line); pointer-events: none; }
/* What a page's own row leaves to its bar (SwapHeaderRightActionContainer.desktop.tsx). */
.ws-in-bar :is([data-testid="swap-settings-button"], [data-testid="swap-history-button"], [data-testid="swap-stock-history-button"]) { display: none !important; }
@media (prefers-reduced-motion: reduce) {
  .ws-bar { transition: none; }
  html[data-ws-collapsed] .ws-bar { transition: padding-left 0s var(--ws-ms-fade); }
}
html[data-ws-instant] .ws-bar { transition: none !important; }
/* A website opened over the page starts beside the sidebar; with the sidebar hidden its bar starts past the window's own
   buttons. */
html[data-ws-collapsed] .ws-web-view-bar { padding-left: calc(var(--ws-left-tool-hidden) - 20px); }
/* Windows and Linux have the app's menu where the Mac has its window buttons. */
.ws-window-menu { width: 28px; height: 28px; display: flex; align-items: center; justify-content: center; }
.ws-window-menu:empty { display: none; }
`;
