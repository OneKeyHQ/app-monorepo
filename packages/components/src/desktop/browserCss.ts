// The browser's bar (kit's views/Discovery/desktop): its tabs in a row, and the address under them. A tab is the sidebar's
// row lying in a line: 32 high, the same fill under the pointer. The open one is raised instead of filled: the fill is the
// address field's, right under it.

export const BROWSER_CSS = `
.ws-browser { container: ws-browser / inline-size; }
/* Two rows, each as high as the window's own with its line under it. A tab's icon stands over the page controls under it. */
.st-head { padding-left: 9px; }
.st-address { padding-left: var(--ws-left-tool); }
html[data-ws-collapsed] .st-head { padding-left: var(--ws-left-tool-hidden); }
html[data-ws-collapsed] .st-address { padding-left: var(--ws-left-tool); }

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
/* Site icons are 16, full-bleed; every line icon (globe, the ×) keeps the sidebar's 18, so they share one size and one line
   weight. */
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

.st-strip { display: flex; align-items: center; flex: 0 1 auto; min-width: 0; }
/* Its ends fade as the sidebar's list does, by how far there is to go that way. The room above and below is for a lifted
   tab's shadow. */
.st-scroll {
  position: relative; isolation: isolate; pointer-events: auto; display: flex; align-items: center; gap: 4px; flex: 0 1 auto; min-width: 0;
  overflow-x: auto; scrollbar-width: none; padding: 10px 4px; margin: -10px -4px; scroll-padding: 0 32px;
  animation: ws-up linear both, ws-down linear both; animation-timeline: scroll(self inline); animation-range: 0 32px, calc(100% - 32px) 100%;
  mask:
    linear-gradient(to right, rgb(0 0 0 / calc(1 - var(--ws-up))), rgb(0 0 0 / calc(1 - 0.5 * var(--ws-up))) 17px, #000 32px) intersect,
    linear-gradient(to left, rgb(0 0 0 / calc(1 - var(--ws-down))), rgb(0 0 0 / calc(1 - 0.5 * var(--ws-down))) 17px, #000 32px);
}
.st-scroll[data-fits] { animation: none !important; mask: none; }
.st-strip .st-new { flex-shrink: 0; margin-left: 4px; pointer-events: auto; }

.st-tab { flex: 0 1 auto; width: 200px; min-width: 88px; max-width: var(--st-max, 200px); height: 32px; }
.st-lift { display: flex; position: relative; width: 100%; min-width: 0; border-radius: var(--ws-radius-md); }
.st-tab .ws-row { min-width: 0; }
/* Each catches half of the 4 beside it. */
.st-tab .ws-row::before { inset: -10px -2px; }
.st-tab .ws-tab-close::before { inset: -4px; }
.st-strip .ws-label { text-overflow: clip !important; }
.st-strip [data-cut] .ws-label {
  -webkit-mask-image: linear-gradient(to right, #000 calc(100% - 24px), transparent);
  mask-image: linear-gradient(to right, #000 calc(100% - 24px), transparent);
}
/* Only the open tab's name is at full strength. Under the pointer a tab gets its fill and its ×, not the name's: with both,
   it could not be told from the open one. */
html:not([data-ws-inactive]) .st-tab .ws-row:not([data-active]) :is(.ws-label, .ws-ico) { color: var(--textSubdued); }
/* Closing comes second to the name beside it, until it is pointed at. */
html:not([data-ws-inactive]) .st-tab .ws-tab-close:not(:hover, :focus-visible) { color: var(--iconSubdued); }
/* Names run into each other without something between them; what has a fill needs nothing. */
.st-tab:not([data-pin]) + .st-tab:not([data-pin])::after {
  content: ""; position: absolute; left: -2.5px; top: 9px; width: 1px; height: 14px; background: var(--ws-line); pointer-events: none;
}
.st-tab:is(:hover, [data-active])::after, .st-tab:is(:hover, [data-active]) + .st-tab::after, html[data-ws-dragging] .st-tab::after { opacity: 0; }
/* The last one ends somewhere too, while the row has room to show where. */
.st-scroll[data-fits]:has(> .st-tab:not([data-pin], [data-active], :hover):last-child) + .st-new:not(:hover, :active)::after {
  content: ""; position: absolute; left: -2.5px; top: 7px; width: 1px; height: 14px; background: var(--ws-line); pointer-events: none;
}
/* The open one keeps room for some of its name beside its ×, however many there are; one being renamed, for typing. */
.st-tab:is([data-active], :has([data-renaming])) { min-width: 140px; }
/* Pinned: the icon alone. */
.st-tab[data-pin] { flex-shrink: 0; width: 32px; min-width: 32px; }
.st-tab[data-pin] .ws-row { padding: 0 !important; justify-content: center; }
.st-divider { flex-shrink: 0; width: 1px; height: 14px; margin: 0 4px; background: var(--ws-line); }
/* Open: raised where it sits. On a dark page the shadow is lost: what is raised is lighter there, clearly more than the
   field (--neutral3). */
.st-tab[data-active] .ws-tab-main { background-color: var(--ws-raised); box-shadow: var(--ws-ring), var(--ws-shadow-sm); }
/* Being renamed, the open one stays the open one. */
.st-tab[data-active] .ws-row[data-renaming] { background-color: var(--ws-raised); }
/* The one being dragged is off the row, over the others, with the bigger shadow of that. */
.st-tab[data-lifted] { z-index: 2; }
.st-tab[data-lifted] .ws-tab-main { box-shadow: none; }
.st-tab[data-lifted] .st-lift { background: var(--bg, #fff); box-shadow: var(--ws-ring), var(--ws-shadow-lg); }

/* The address. */
.st-ask-icon { position: relative; display: flex; padding: 0 5px; margin-right: 2px; color: var(--iconSubdued); pointer-events: none; }
.st-nav .ws-tool { color: var(--iconDisabled); pointer-events: none; }
.ws-url:focus-visible, .ws-risk:focus-visible, .ws-seen:focus-visible { outline: 2px solid var(--focusRing); outline-offset: -2px; }
.ws-site-nav { pointer-events: auto; display: flex; flex-shrink: 0; align-items: center; }
.ws-tool[data-on] { color: var(--iconSuccess); }
/* The address: one field from the page controls to the right edge, always there, with the network and the account the site sees at its end. 12 from the button on either side; the domain and what the site is flagged for always show whole. */
.ws-field { pointer-events: auto; position: relative; flex: 1; min-width: 0; display: flex; align-items: center; box-sizing: border-box; height: 32px; margin: 0 4px; padding: 0 2px; border-radius: var(--ws-radius-lg); background: var(--ws-field); }
.ws-url { appearance: none; border: 0; margin: 0; padding: 0; background: transparent; position: absolute; inset: 0; border-radius: inherit; cursor: text; }
/* The app's own bar over the site, which counts up by itself, would be a second one. */
[role="progressbar"]:has(+ * > webview) { display: none !important; }
/* Loading (kit's SiteLight.tsx): a light lying along the field's bottom edge, not a line with a tint. One color, the app's brand green, full at the head and going out behind it, and one falloff, by the distance to the light: straight up from its length, in an arc around its head. What looks like a line is only where it is brightest, and the field's corners cut it like everything else in the field. */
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
   raised buttons, as the open tab above: 24 in the field's 32, 4 from its edges. Pressed and open lie flat, and so does one that cannot be pressed. */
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
@container ws-browser (width < 700px) { .ws-seen-network { display: none !important; } .ws-seen:has(> .ws-seen-network) { min-width: 0; padding: 0 3px; flex-shrink: 0; } .ws-seen-group:has(> .ws-seen:only-child > .ws-seen-network) { min-width: 24px; } }
@media (prefers-reduced-motion: reduce) {
  .st-scroll { scroll-behavior: auto; }
  .ws-loading > i { transition: none; }
}
`;
