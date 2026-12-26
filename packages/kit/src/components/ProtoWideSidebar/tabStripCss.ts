// PROTO(wide-sidebar) — the styles of the browser's own bar (BrowserPage.tsx, TabStrip.tsx). A tab is the sidebar's row
// lying in a line: 32 high, 8 round, the same fill under the pointer. The open one is raised instead of filled
// (12-24): the fill is the address field's, right under it.

export const STRIP_CSS = `
html[data-ws][data-ws-browser] [data-ws-el="band"] { height: var(--st-bar) !important; }
.ws-page[data-browser][data-site] { height: var(--st-bar); }
/* Two rows, each the window's own height (52) with its line under it (12-24). */
/* A tab's icon stands over the page controls under it (27 in, Lines.tsx). */
.ws-page[data-browser] .st-head { padding-left: 9px; }
html[data-ws-collapsed] .ws-page[data-browser] .st-head { padding-left: var(--ws-left-tool-hidden); }
.ws-page[data-browser] > .st-address, html[data-ws-collapsed] .ws-page[data-browser] > .st-address { padding-left: var(--ws-left-tool); }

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
.st-ask-icon { position: relative; display: flex; padding: 0 5px; margin-right: 2px; color: var(--iconSubdued); pointer-events: none; }
.st-nav { display: flex; }
.st-nav .ws-tool { color: var(--iconDisabled); pointer-events: none; }
@media (prefers-reduced-motion: reduce) { .st-scroll { scroll-behavior: auto; } }
`;
