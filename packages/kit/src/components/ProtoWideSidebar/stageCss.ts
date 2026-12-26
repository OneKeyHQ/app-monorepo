// PROTO(wide-sidebar) — not the design: what stands in for the pages until they are drawn (Placeholder.tsx, Pages.tsx,
// PerpLines.tsx), and the prototype's own controls (Lines.tsx, ModePicker.tsx). Nothing here is to be copied into a page,
// so its values are its own and check-tokens.mjs leaves it out.

export const STAGE_CSS = `
/* Something to scroll, not content (Placeholder.tsx). 800 wide, being tried (12-22): 1100 was too wide. */
.ws-blocks { box-sizing: border-box; width: min(800px, 100% - 40px); margin: 0 auto; padding: calc(var(--ws-head) + 20px) 0 40px; display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.ws-blocks > div { grid-column: 1 / -1; height: 64px; box-sizing: border-box; padding: 12px 16px; border-radius: 12px; background: color-mix(in srgb, var(--text) 3%, transparent); user-select: none; }
.ws-blocks > button { appearance: none; border: 0; margin: 0; font: inherit; color: var(--text); text-align: left; cursor: default; grid-column: 1 / -1; height: 64px; box-sizing: border-box; padding: 0 16px; border-radius: 12px; display: flex; align-items: center; justify-content: space-between; background: color-mix(in srgb, var(--text) 3%, transparent); }
.ws-blocks > button .ws-glyph { color: var(--iconSubdued); }
.ws-blocks > button:active { background: var(--bgHover); }
.ws-blocks > button:focus-visible { outline: 2px solid var(--focusRing); outline-offset: -2px; }
@media (hover: hover) and (pointer: fine) { .ws-blocks > button:not(:active):hover { background: color-mix(in srgb, var(--text) 5%, transparent); } }
.ws-blocks > [data-size="tall"] { height: 200px; }
.ws-blocks > [data-size="half"] { grid-column: auto; height: 120px; }
.ws-block { display: block; flex-shrink: 0; background: color-mix(in srgb, var(--text) 5%, transparent); }
/* The four kinds of page (Pages.tsx). Everything shares one left edge: 20 in, or the 1100 column's once there is room. */
.ws-page { --ws-col: min(1100px, 100% - 40px); }
.ws-total, .ws-browse, .ws-act { box-sizing: border-box; width: var(--ws-col); margin: 0 auto; }
.ws-total { display: flex; flex-direction: column; gap: 20px; padding: 20px 0 16px; }
/* The network over the total it decides, on the page's left edge; the bar above is empty, so the page starts higher. */
.ws-total[data-scoped] { padding-top: 4px; }
.ws-scope { display: flex; align-items: center; gap: 16px; height: 24px; margin-bottom: -8px; }
.ws-pills, .ws-pair { display: flex; align-items: center; gap: 12px; }
.ws-pair { justify-content: space-between; }
.ws-more { appearance: none; border: 0; margin: 0; padding: 0; width: 36px; height: 36px; border-radius: 18px; display: flex; align-items: center; justify-content: center; color: var(--text); background: color-mix(in srgb, var(--text) 5%, transparent); cursor: default; }
.ws-browse { display: flex; flex-direction: column; gap: 12px; padding: 12px 0 96px; }
.ws-start { padding: 20px 0; }
.ws-rows { display: flex; flex-direction: column; margin: 0 -8px; }
.ws-line { appearance: none; border: 0; margin: 0; background: transparent; font: inherit; color: inherit; text-align: left; box-sizing: border-box; display: flex; align-items: center; gap: 12px; width: 100%; height: 56px; padding: 0 8px; border-radius: 12px; cursor: default; }
button.ws-line:active { background: var(--bgHover); }
@media (hover: hover) and (pointer: fine) {
  button.ws-line:not(:active):hover { background: var(--neutral2); }
  .ws-more:hover { background: var(--bgHover); }
}
/* Tabs: the strip runs the page's full width so what scrolls under it is covered; the tabs sit on the shared edge. */
.ws-tab-strip { position: sticky; top: 0; z-index: 2; background: var(--bgApp, #fff); }
.ws-tab-strip::after { content: ""; position: absolute; left: 0; right: 0; bottom: 0; height: 0.5px; background: var(--borderSubdued); opacity: 0; }
.ws-tab-strip[data-stuck]::after { opacity: 1; }
.ws-tab-strip-in { display: flex; gap: 20px; box-sizing: border-box; width: var(--ws-col); margin: 0 auto; }
.ws-look .ws-tab-strip-in { width: 100%; }
.ws-page-tab { appearance: none; border: 0; margin: 0; padding: 0; background: transparent; height: 44px; position: relative; display: flex; align-items: center; color: var(--textSubdued); cursor: default; }
.ws-page-tab::before { content: ""; position: absolute; inset: 0 -10px; }
.ws-page-tab[aria-selected="true"] { color: var(--text); }
.ws-page-tab[aria-selected="true"]::after { content: ""; position: absolute; left: 0; right: 0; bottom: 0; height: 2px; border-radius: 1px; background: var(--text); }
@media (hover: hover) and (pointer: fine) { .ws-page-tab:hover { color: var(--text); } }
/* Act: what you watch, and the form that stays put beside it. */
.ws-act { display: grid; grid-template-columns: minmax(0, 1fr) 360px; gap: 24px; align-items: start; padding: 12px 0 96px; }
.ws-look { min-width: 0; display: flex; flex-direction: column; }
.ws-thing { display: flex; flex-direction: column; gap: 16px; padding-bottom: 8px; }
.ws-do { position: sticky; top: 12px; }
.ws-tab-strip ~ .ws-act .ws-do { top: 56px; }
.ws-form { display: flex; flex-direction: column; gap: 8px; }
.ws-form .ws-pair { height: 32px; }
.ws-main { height: 48px; border-radius: 24px; background: color-mix(in srgb, var(--text) 14%, transparent); }
.ws-form .ws-main { margin-top: 8px; }
.ws-fill { display: flex; flex-direction: column; gap: 8px; box-sizing: border-box; width: min(544px, 100% - 40px); margin: 0 auto; padding: 20px 0 96px; }
/* The Perps page's parts as lines (PerpLines.tsx), each line the header's own. The order book shows once the chart can
   keep 400; under 900 the right column gives way first, to a bar at the bottom. */
.ws-perp { --line: 0.5px solid var(--borderSubdued); display: grid; grid-template-columns: minmax(0, 1fr) 360px; grid-template-rows: 60px 588px 480px; }
.ws-perp > div { box-sizing: border-box; padding: 12px 20px; border-bottom: var(--line); }
/* A row of tabs across the top of a part. */
.ws-perp > div > div { box-sizing: border-box; height: 38px; margin: -12px -20px 12px; padding: 0 20px; border-bottom: var(--line); display: flex; align-items: center; }
.ws-perp > [data-part="orders"] > div { height: 46px; }
.ws-perp > [data-part="ticker"] { grid-column: 1 / -1; display: flex; align-items: center; }
.ws-perp > :is([data-part="book"], [data-part="trade"], [data-part="account"]) { border-left: var(--line); }
.ws-perp > [data-part="book"] { display: none; }
.ws-perp > [data-part="orders"] { grid-column: 1 / -2; border-bottom: 0; }
/* Their names on the middle of the row of tabs beside them. */
.ws-perp > [data-part="trade"] { padding-top: 11px; }
.ws-perp > [data-part="account"] { padding-top: 15px; border-bottom: 0; }
.ws-perp-end { flex-shrink: 0; box-sizing: border-box; height: 40px; padding: 0 20px; border-top: 0.5px solid var(--borderSubdued); display: flex; align-items: center; background: var(--bgApp, #fff); }
.ws-perp-end[data-part="trade"] { display: none; height: 64px; }
@container ws-page (width >= 1040px) {
  .ws-perp { grid-template-columns: minmax(0, 1fr) 280px 360px; }
  .ws-perp > [data-part="book"] { display: block; }
}
@container ws-page (width < 900px) {
  .ws-perp { grid-template-columns: minmax(0, 1fr); grid-template-rows: 60px 588px 480px auto; }
  .ws-perp > [data-part="trade"] { display: none; }
  .ws-perp > [data-part="orders"] { grid-column: 1; border-bottom: var(--line); }
  .ws-perp > [data-part="account"] { border-left: 0; min-height: 240px; }
  .ws-perp-end[data-part="trade"] { display: flex; }
}
/* Perps runs edge to edge; the order book shows once the chart can keep 400. */
.ws-terminal { display: grid; grid-template-columns: minmax(0, 1fr) 360px; grid-template-rows: 560px 480px; gap: 8px; box-sizing: border-box; padding: 0 8px 8px; }
.ws-terminal .ws-block { border-radius: 8px; }
.ws-terminal .ws-form .ws-main { border-radius: 24px; }
.ws-terminal-book { display: none; }
.ws-terminal .ws-do { grid-column: -2; grid-row: 1 / span 2; align-self: start; top: 8px; padding: 12px; }
.ws-terminal-orders { grid-row: 2; grid-column: 1 / -2; }
@container ws-page (width >= 1040px) {
  .ws-terminal { grid-template-columns: minmax(0, 1fr) 240px 360px; }
  .ws-terminal-book { display: block; }
}
/* Short of room, the form gives way first: a button at the bottom opens it. */
.ws-do-bar { display: none; }
@container ws-page (width < 900px) {
  .ws-act { grid-template-columns: minmax(0, 1fr); padding-bottom: 24px; }
  .ws-terminal { grid-template-columns: minmax(0, 1fr); }
  .ws-terminal-orders { grid-column: 1; }
  .ws-act .ws-do, .ws-terminal .ws-do { display: none; }
  .ws-do-bar { display: block; position: relative; z-index: 1; flex-shrink: 0; padding: 12px 20px; background: var(--bgApp, #fff); pointer-events: auto; box-shadow: 0 -0.5px 0 var(--borderSubdued); }
}
.ws-do-button { appearance: none; border: 0; margin: 0; display: flex; align-items: center; justify-content: center; width: 100%; height: 48px; border-radius: 24px; background: var(--bgPrimary); color: var(--textInverse); cursor: default; }
.ws-do-button:active { background: var(--bgPrimaryActive, var(--bgPrimary)); }
.ws-do-pop { position: absolute; right: 20px; bottom: calc(100% + 8px); box-sizing: border-box; width: min(360px, 100% - 40px); padding: 16px; border-radius: 16px; background: var(--bg, #fff); box-shadow: var(--ws-ring), var(--ws-shadow-md); }
.ws-more:focus-visible, .ws-line:focus-visible, .ws-page-tab:focus-visible, .ws-do-button:focus-visible { outline: 2px solid var(--focusRing); outline-offset: -2px; }
/* The structure lines and their panel (Lines.tsx). */
.ws-lines { --line: #ff2d78; position: absolute; inset: 0; z-index: 20; pointer-events: none; }
.ws-lines[data-group="header"] { position: fixed; }
.ws-lines[data-group="page"] { bottom: auto; height: 100vh; }
.ws-lines > i { position: absolute; background: var(--line); }
.ws-lines > i:is([data-from="left"], [data-from="right"]) { top: 0; bottom: 0; width: 0.5px; }
.ws-lines > i:is([data-from="top"], [data-from="bottom"]) { left: 0; right: 0; height: 0.5px; }
.ws-lines > i:is([data-from="left"], [data-from="right"])[data-mid] { background: repeating-linear-gradient(var(--line) 0 4px, transparent 4px 8px); }
.ws-lines > i:is([data-from="top"], [data-from="bottom"])[data-mid] { background: repeating-linear-gradient(to right, var(--line) 0 4px, transparent 4px 8px); }
/* An edge at the top is the last half pixel inside it, where the header's own line is. */
.ws-lines > i[data-from="top"]:not([data-mid]) { transform: translateY(-0.5px); }
.ws-lines > i[data-from="bottom"]:not([data-mid]) { transform: translateY(0.5px); }
.ws-lines b { position: absolute; padding: 0 2px; border-radius: 2px; background: var(--line); color: #fff; font: 600 9px/12px var(--f-family, system-ui); font-variant-numeric: tabular-nums; }
.ws-lines > i:is([data-from="left"], [data-from="right"]) > b { bottom: 64px; left: 0; transform: translateX(-50%); }
/* Close to each other at the sidebar's right, so stepped. */
.ws-lines > i[data-from="right"][style*="right: 10px"] > b { bottom: 80px; }
.ws-lines > i[data-from="right"][style*="right: 0"] > b { left: auto; right: 0; bottom: 96px; transform: none; }
.ws-lines > i[data-from="top"] > b { left: 60%; top: 0; transform: translateY(-50%); }
.ws-lines > i[data-from="bottom"] > b { left: 60%; top: 0; transform: translateY(-50%); }
.ws-lines > i[data-only] { display: none; }
.ws-page[data-panel] > .ws-lines > i[data-only="panel"], .ws-page[data-browser] > .ws-lines > i[data-only="browser"], .ws-page:has(.ws-back, .ws-site-nav) > .ws-lines > i[data-only="nav"], .ws-page:has(.ws-blocks) > .ws-lines > i[data-only="content"] { display: block; }
/* The content's two edges: the column the blocks are laid out in, in the room the panel leaves. */
.ws-lines { --room: 0px; }
.ws-lines > i[data-content="left"] { left: calc((100% - var(--room)) / 2 - min(800px, 100% - var(--room) - 40px) / 2); }
.ws-lines > i[data-content="right"] { right: calc(var(--room) + (100% - var(--room)) / 2 - min(800px, 100% - var(--room) - 40px) / 2); }
@container ws-page (width >= 900px) { .ws-page[data-panel] > .ws-lines { --room: 360px; } }
.ws-lines-panel {
  position: fixed; right: 16px; bottom: 16px; z-index: 21; display: flex; gap: 2px; padding: 3px; border-radius: 10px;
  background: var(--bg, #fff); box-shadow: var(--ws-ring), var(--ws-shadow-md); user-select: none;
}
/* The two ways accounts go together (ModePicker.tsx): in the middle of the page, over the lines' panel where the
   two would meet. */
.ws-lines-panel.ws-modes { right: auto; left: calc((100vw + var(--ws-w, 220px)) / 2); transform: translateX(-50%); }
.ws-lines-panel.ws-modes > button { height: 32px; padding: 0 12px; font: 500 14px/20px var(--f-family, system-ui); white-space: nowrap; }
/* Between the two ways and the open site's scene. */
.ws-lines-panel.ws-modes > i { width: 1px; margin: 6px 4px; background: var(--borderSubdued); }
@media (width < 1240px) { .ws-lines-panel.ws-modes { bottom: 60px; } }
.ws-lines-panel > button {
  appearance: none; border: 0; margin: 0; height: 26px; padding: 0 8px; border-radius: 7px; display: flex; align-items: center; gap: 6px;
  background: transparent; color: var(--textSubdued); font: 500 12px/16px var(--f-family, system-ui); cursor: default;
}
.ws-lines-panel > button:is([aria-pressed="true"], [aria-checked="true"]) { color: var(--text); }
.ws-lines-panel > button[aria-pressed="true"] { background: var(--bgHover); }
.ws-lines-panel > button:focus-visible { outline: 2px solid var(--focusRing); outline-offset: -2px; }
.ws-lines-panel > button > span { width: 22px; height: 14px; border-radius: 7px; background: var(--neutral6); position: relative; transition: background-color 150ms ease-out; }
.ws-lines-panel > button > span::after { content: ""; position: absolute; left: 2px; top: 2px; width: 10px; height: 10px; border-radius: 5px; background: #fff; transition: transform 150ms ease-out; }
.ws-lines-panel > button[aria-checked="true"] > span { background: #ff2d78; }
.ws-lines-panel > button[aria-checked="true"] > span::after { transform: translateX(8px); }
@media (hover: hover) and (pointer: fine) { .ws-lines-panel > button:hover { color: var(--text); } }
/* A form to see the controls in (SwapSample.tsx). */
.ws-sample { display: flex; flex-direction: column; gap: 12px; font-family: var(--ws-font); color: var(--text); }
.ws-sample button { cursor: default; }
.ws-sample-box { display: flex; flex-direction: column; gap: 8px; padding: 12px 12px 12px 16px; border-radius: 14px; background: var(--neutral3); }
.ws-sample-box > div { display: flex; align-items: center; justify-content: space-between; min-height: 24px; }
.ws-sample-box span { font-size: 14px; line-height: 20px; color: var(--textSubdued); }
.ws-sample-box b { font-size: 24px; line-height: 32px; font-weight: 500; font-variant-numeric: tabular-nums; }
.ws-sample .ws-sample-main { height: 48px; font-size: 16px; }
`;
