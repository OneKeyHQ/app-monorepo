// PROTO(wide-sidebar) — not the design: the prototype's own controls (Lines.tsx, ModePicker.tsx). Nothing here is to be
// copied into a page, so its values are its own and check-tokens.mjs leaves it out.

export const STAGE_CSS = `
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
.ws-page[data-browser] > .ws-lines > i[data-only] { display: block; }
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
/* A form to see the controls in (sink/SwapForm.tsx). */
.ws-sample { display: flex; flex-direction: column; gap: 12px; font-family: var(--ws-font); color: var(--text); }
.ws-sample button { cursor: default; }
.ws-sample-box { display: flex; flex-direction: column; gap: 8px; padding: 12px 12px 12px 16px; border-radius: 14px; background: var(--neutral3); }
.ws-sample-box > div { display: flex; align-items: center; justify-content: space-between; min-height: 24px; }
.ws-sample-box span { font-size: 14px; line-height: 20px; color: var(--textSubdued); }
.ws-sample-box b { font-size: 24px; line-height: 32px; font-weight: 500; font-variant-numeric: tabular-nums; }
.ws-sample .ws-sample-main { height: 48px; font-size: 16px; }
`;
