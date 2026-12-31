// The app's update at the foot of the sidebar, and what opens beside it (kit's DesktopFrame/update).
export const UPDATE_CSS = `
.ws-up-heard { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
@keyframes ws-up-in { from { opacity: 0; transform: translateY(4px); } }
@keyframes ws-up-say { from { opacity: 0; } }
@keyframes ws-up-draw { from { stroke-dashoffset: 1.1; } }

/* One card from the first state to the last, with the raised fills of the address field's buttons. They are the card's
   own, never a layer on it. Open, it takes the lighter one and keeps its shadow: the pressed one is the sidebar's gray. */
.ws-up-row {
  position: relative; border-radius: var(--ws-radius-lg); background: var(--ws-raised); box-shadow: var(--ws-ring), var(--ws-shadow-sm);
  animation: ws-up-in var(--ws-ms-slide) var(--ws-ease-out); transition: opacity var(--ws-ms-fade) ease-out;
}
.ws-up-row:has(.ws-up-line[aria-expanded="true"]) { background: var(--ws-raised-hover); }
@media (hover: hover) and (pointer: fine) { .ws-up-row:has(.ws-up-line:hover:not([aria-disabled])) { background: var(--ws-raised-hover); } }
.ws-up-row:has(.ws-up-line:active:not([aria-disabled])) { background: var(--ws-raised-pressed); box-shadow: var(--ws-ring); }
.ws-up-row[data-leaving] { opacity: 0; }
/* Longer languages take a second line; nothing is cut off. */
.ws-up-line.ws-up-line { height: auto; min-height: 32px; padding: 6px 8px; border-radius: inherit; font: 400 14px/20px var(--f-family, system-ui); }
.ws-up-row:has(.ws-up-more) .ws-up-line { padding-right: 32px; }
.ws-up-line.ws-up-line:is(*, :hover, :active) { background: transparent; }
.ws-up-line.ws-up-line[aria-disabled] { color: var(--textDisabled); }
.ws-up-words { flex: 1; min-width: 0; overflow-wrap: anywhere; text-wrap: pretty; }
/* One state gives way to the next as one: its icon, its words and its number. Not as the row itself comes in. */
.ws-up-line[data-moved] > * { animation: ws-up-say var(--ws-ms-fade) ease-out; }
.ws-up-aside { flex-shrink: 0; color: var(--textSubdued); }
/* A number that counts keeps its width. */
.ws-up-line:has(.ws-up-ring) .ws-up-aside { font-variant-numeric: tabular-nums; }
html[data-ws-inactive] .ws-up-aside { color: inherit; }

/* The card's own end: 2 inside it all around, so its corners run with the card's, and in the middle over the device's icon. */
.ws-up-more {
  appearance: none; position: absolute; inset: 2px 2px 2px auto; width: 24px; padding: 0; border: 0; display: flex; align-items: center;
  justify-content: center; border-radius: var(--ws-radius-md); background: transparent; color: var(--iconSubdued); cursor: default;
}
.ws-up-more::before { content: ""; position: absolute; inset: -2px -2px -2px -4px; }
.ws-up-more:is(:active, [aria-expanded="true"]) { background: var(--ws-selected); color: var(--text); }
.ws-up-more:focus-visible { outline: 2px solid var(--focusRing); outline-offset: -2px; }
@media (hover: hover) and (pointer: fine) { .ws-up-more:hover { background: var(--ws-selected); color: var(--text); } }

.ws-up-spin.ws-up-spin { width: var(--ws-icon); height: var(--ws-icon); }
.ws-up-ring circle { fill: none; stroke: var(--neutral6); stroke-width: 1.5; }
.ws-up-ring circle + circle { stroke: currentColor; stroke-linecap: round; transform: rotate(-90deg); transform-origin: center; transition: stroke-dashoffset var(--ws-ms-fade) linear; }
/* Once the card is there: the one moment of it all that says it worked. */
.ws-up-drawn path { stroke-dasharray: 1 2; animation: ws-up-draw var(--ws-ms-draw) var(--ws-ease-out) var(--ws-ms-slide) backwards; }
.ws-up-good { color: var(--iconSuccess); }
.ws-up-bad { color: var(--iconCritical); }
.ws-up-quiet { color: var(--iconSubdued); }

/* A refused restart, over the row it is about. It goes as it came. */
.ws-up-refused {
  position: absolute; left: 0; right: 0; bottom: calc(100% + 8px); margin: 0; padding: 8px 10px; border-radius: var(--ws-radius-lg); background: var(--bg);
  box-shadow: var(--ws-ring), var(--ws-shadow-md); color: var(--text); font: 400 12px/16px var(--f-family, system-ui); text-wrap: pretty;
  opacity: 0; visibility: hidden; transition: opacity var(--ws-ms-fade) ease-out, visibility var(--ws-ms-fade), transform 0s var(--ws-ms-fade); transform: translateY(4px);
}
.ws-up-refused[data-on] { opacity: 1; visibility: visible; transform: none; transition: opacity var(--ws-ms-slide) var(--ws-ease-out), transform var(--ws-ms-slide) var(--ws-ease-out); }

/* The details. What is new ends where the checks end, and stays quieter than the version it is about. */
.ws-up-details.ws-up-details { width: 288px; padding: 12px; gap: 8px; cursor: default; user-select: none; font-variant-numeric: normal; }
.ws-up-details button { font-family: var(--f-family, system-ui); }
.ws-up-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: -2px -10px 0 0; }
.ws-up-head button { position: relative; }
.ws-up-head button::before { content: ""; position: absolute; inset: -4px; }
.ws-up-head button:not(:hover) { color: var(--textSubdued); }
/* What changes while it is open arrives as on the card; what was there when it opened does not. */
.ws-up-details [data-moved] { animation: ws-up-say var(--ws-ms-fade) ease-out; }
/* Only the step it is at is dark, and only what went wrong has a color. */
.ws-up-checks { list-style: none; margin: 0; padding: 0; font: 400 14px/20px var(--f-family, system-ui); }
.ws-up-checks > li { display: flex; align-items: center; gap: 8px; min-height: 32px; color: var(--textSubdued); }
.ws-up-checks > li + li { border-top: 0.5px solid var(--ws-line); }
.ws-up-checks > li > span { flex: 1; min-width: 0; }
.ws-up-checks > li > b { font-weight: 400; color: var(--text); }
.ws-up-checks > li[data-state="now"] > b { font-variant-numeric: tabular-nums; }
.ws-up-checks > li:is([data-state="now"], [data-state="bad"]) { color: var(--text); }
.ws-up-checks > li[data-state="bad"] > b { color: var(--textCritical); }
.ws-up-checks > li > i { display: flex; }
.ws-up-checks svg { width: 16px; height: 16px; }
.ws-up-note { margin: 0; color: var(--textSubdued); font: 400 12px/16px var(--f-family, system-ui); text-wrap: pretty; }
.ws-up-act.ws-up-act { height: auto; min-height: 28px; padding-block: 4px; line-height: 18px; white-space: normal; }

@media (prefers-reduced-motion: reduce) {
  .ws-up-row { animation-name: ws-up-say; }
  .ws-up-refused { transform: none; }
  .ws-up-spin.ws-up-spin { animation: none; }
  .ws-up-ring circle + circle { transition: none; }
  .ws-up-drawn path { animation: none; }
}

`;
