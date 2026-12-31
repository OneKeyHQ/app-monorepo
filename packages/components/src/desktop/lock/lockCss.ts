// What is asked on the lock screen: the passcode's field as it stands there (the field itself is in ../passcodeCss.ts), and the
// way out when the passcode is forgotten. The door it is asked at is in art.ts.
import { ART_CSS, MARK_SIZE } from './art';

// While there is no field yet: the door painted before the app is there, or the field's own code still on its way.
const WAITS =
  '.unl:is([data-booting], :has(.unl-asked > :not(.unl-waiting) [role="progressbar"]):not(:has(.unl-asked .unl-field input)))';

export const LOCK_CSS = `
.unl { position: absolute; inset: 0; overflow: hidden; pointer-events: auto; font: 400 14px/20px var(--ws-font); color: var(--text); -webkit-font-smoothing: antialiased; user-select: none; cursor: default; }
/* The app is usable the moment the passcode is right; what is still leaving does not hold it up. */
.unl[data-opening] { pointer-events: none; }
.unl-top { position: absolute; top: 0; left: 0; right: 0; height: var(--ws-head); }
.unl :is(button, input) { -webkit-app-region: no-drag; cursor: default; }
.unl input { cursor: text; }
.unl-asked { position: absolute; left: 50%; top: ${MARK_SIZE / 2 + 32}px; width: 300px; translate: -50% 0; }
${ART_CSS}
.unl-field { width: 300px; }
/* Raised: as a line on the page's own white it weighed nothing beside the mark. */
.unl-field [data-slot="input-group"] { border-color: transparent !important; background: var(--ws-lock-field) !important; box-shadow: var(--ws-ring), var(--ws-shadow-sm) !important; }
.unl-field [data-slot="input-group"]:has(input:focus-visible) { box-shadow: var(--ws-focus), var(--ws-shadow-sm) !important; }
.unl-field [data-slot="input-group"]:has(input[aria-invalid="true"]) { box-shadow: var(--ws-focus-wrong), var(--ws-shadow-sm) !important; }
/* Its words are out of the flow, so what it says moves nothing. */
.unl-field .ws-pass-said { position: absolute; top: calc(100% + 8px); left: 0; right: 0; min-height: 0; margin: 0; }
/* The field's own ring, not shadcn's heavier one. */
.unl [data-slot="button"]:focus-visible { border-color: transparent; box-shadow: var(--ws-focus); }
/* shadcn's is all but gone on the dark. */
.t_dark .unl [data-slot="button"]:hover { background-color: color-mix(in srgb, var(--text) 8%, transparent); }
.unl .unl-forgot { position: absolute; bottom: 20px; left: 50%; translate: -50%; color: var(--textSubdued); }

/* The field's own box, at its own place, ready to be typed into: what comes, comes into it. */
.unl-waiting { position: absolute; inset: 0 0 auto; display: none; height: 40px; border-radius: var(--ws-radius-lg); background: var(--ws-lock-field); box-shadow: var(--ws-ring), var(--ws-shadow-sm); -webkit-app-region: no-drag; }
.unl-waiting:has(input:focus-visible) { box-shadow: var(--ws-focus), var(--ws-shadow-sm); }
.unl-waiting input { position: absolute; inset: 0; box-sizing: border-box; width: 100%; height: 100%; margin: 0; padding: 0 45px 0 12px; border: 1px solid transparent; outline: 0; background: none; color: inherit; font: inherit; font-size: 15px; }
.unl-waiting input::placeholder { color: var(--textSubdued); opacity: 1; }
${WAITS} .unl-waiting { display: block; }
${WAITS} .unl-asked:has(> .unl-waiting) > :not(.unl-waiting) { visibility: hidden; }
${WAITS} .unl-forgot { visibility: hidden; }
/* A quick start says nothing. Where the field shows that it is checking, a slow one shows that it is coming. */
.unl-waiting svg { position: absolute; right: 8.2px; top: 12px; width: 16px; height: 16px; color: var(--iconSubdued); pointer-events: none; animation: unl-come var(--ws-ms-lock-slow-in) ease-out var(--ws-ms-lock-slow) backwards, unl-turn var(--ws-ms-lock-turn) linear infinite; will-change: transform; }
@keyframes unl-come { from { opacity: 0; } }
@keyframes unl-turn { to { transform: rotate(1turn); } }
/* What else can be used arrives at once, and only where it was waited for: locking by hand covers at once. */
.unl[data-waited]:has(.unl-asked .unl-field input) :is(.unl-field [data-slot="input-group-addon"], .unl-forgot) { animation: unl-come var(--ws-ms-lock-ready) ease-out; }
/* And only then the pen. */
.unl:not(:has(.unl-asked .unl-field input)) .unl-words { animation-play-state: paused; }
@media (prefers-reduced-motion: reduce) { .unl-waiting svg { animation: unl-come var(--ws-ms-lock-slow-in) ease-out var(--ws-ms-lock-slow) backwards, unl-turn var(--ws-ms-lock-turn-still) linear infinite; } }
`;
