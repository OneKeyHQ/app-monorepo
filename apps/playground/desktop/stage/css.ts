// Where things stand in a story. It has no look of its own: whatever looks wrong there is wrong in the component.
export const STAGE_CSS = `
.sk-stage { container: sk-stage / inline-size; box-sizing: border-box; background: var(--ws-page); color: var(--text); }
.sk-stage[data-alone] { min-height: 100vh; }
.sk-story { box-sizing: border-box; max-width: 1100px; padding: 24px; }
.sk-page { box-sizing: border-box; width: min(1100px, 100% - 40px); margin: 0 auto; padding: 24px 0 72px; color: var(--text); }
.sk-page :is(h2, h3) { margin: 0; }
.sk-scroll { height: 100vh; overflow-y: auto; }
.sk-nav { position: sticky; top: 0; z-index: 1; box-sizing: border-box; height: var(--ws-head); padding: 0 20px; display: flex; align-items: center; gap: 4px; background: var(--ws-page); border-bottom: 0.5px solid var(--ws-line); }
.sk-part { scroll-margin-top: calc(var(--ws-head) + 24px); }
.sk-part + .sk-part { padding-top: 24px; }
.sk-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); margin-top: 16px; border-top: 0.5px solid var(--ws-line); }
.sk-cell { min-width: 0; box-sizing: border-box; padding: 12px 20px 24px 0; border-bottom: 0.5px solid var(--ws-line); display: flex; flex-direction: column; gap: 16px; }
.sk-cell[data-wide] { grid-column: 1 / -1; padding-right: 0; }
.sk-in { min-width: 0; display: flex; flex-direction: column; gap: 16px; }
.sk-line { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }
.sk-states { display: grid; gap: 12px 20px; align-items: center; justify-items: start; }
.sk-states > * { min-width: 0; max-width: 100%; }
/* Text on fills. */
.sk-colors { display: grid; border-top: 0.5px solid var(--ws-line); }
.sk-colors > div { min-width: 0; box-sizing: border-box; padding: 8px 12px; display: flex; flex-direction: column; gap: 2px; }
.sk-fills { display: grid; grid-template-columns: repeat(auto-fill, minmax(128px, 1fr)); gap: 16px 12px; }
.sk-fills > div { min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.sk-box { box-sizing: border-box; width: 100%; height: 64px; display: flex; align-items: center; justify-content: center; }
.sk-play { width: 24px; height: 24px; border-radius: var(--ws-radius-md); background: var(--text); }
.sk-track { appearance: none; border: 0; margin: 0; padding: 0 12px; background: var(--ws-field); font: inherit; border-radius: var(--ws-radius-lg); width: 100%; height: 48px; display: flex; align-items: center; cursor: default; }
.sk-track:focus-visible { outline: 2px solid var(--focusRing); outline-offset: -2px; }
.sk-icons { display: grid; grid-template-columns: repeat(auto-fill, minmax(96px, 1fr)); gap: 20px 8px; }
.sk-icons > div { min-width: 0; display: flex; flex-direction: column; align-items: center; gap: 6px; }
.sk-type { display: flex; flex-direction: column; gap: 4px; }
/* Our own stand in the room they have in the window. */
.sk-side { width: 200px; display: flex; flex-direction: column; gap: 2px; }
.sk-field { display: flex; }
.sk-field .ws-field { width: 100%; }
/* The search's results stand in its window, which a story has not. */
.sk-results { width: 768px; max-width: 100%; box-shadow: var(--ws-ring); border-radius: var(--ws-radius-lg); overflow: hidden; }
/* The lock screen fills its window. */
.sk-window { position: relative; height: 100vh; min-height: 560px; }
/* A screen of them together. */
.sk-screen { display: grid; grid-template-columns: minmax(0, 1fr) 360px; gap: 24px; margin-top: 16px; padding-top: 16px; border-top: 0.5px solid var(--ws-line); align-items: start; }
.sk-screen > div { min-width: 0; display: flex; flex-direction: column; gap: 12px; }
.sk-ends { justify-content: space-between; }
@container sk-stage (width < 900px) { .sk-grid, .sk-screen { grid-template-columns: minmax(0, 1fr); } }
`;
