// PROTO(unlock) — styles, dev-only. The app's own colors, sizes and shadows (components/src/desktop).
import { SIZE } from './Mark';
import { GLIDE, OPENS, OPENS_STILL } from './opening';

export const CSS = `
/* The tools of the other prototype have nothing to do over the lock. */
body:has(.unl) .ws-lines-panel { display: none; }

.unl { position: absolute; inset: 0; overflow: hidden; pointer-events: auto; font: 400 14px/20px var(--ws-font, system-ui, sans-serif); color: var(--text); -webkit-font-smoothing: antialiased; user-select: none; cursor: default; }
/* The app is usable the moment the passcode is right; what is still leaving does not hold it up. */
.unl[data-opening] { pointer-events: none; }
.unl-top { position: absolute; top: 0; left: 0; right: 0; height: var(--ws-head); }
.unl :is(button, input) { -webkit-app-region: no-drag; cursor: default; }
.unl input { cursor: text; }

.unl-field { position: relative; width: 300px; }
/* shadcn's, 40 high and raised (12-25): as a line on the page's own white it weighed nothing beside the lock. */
.unl-field [data-slot="input-group"] { height: 40px; border-radius: 10px; border-color: transparent !important; background: var(--unl-in) !important; box-shadow: var(--ws-ring), var(--ws-shadow-sm) !important; transition: none; }
.unl-field [data-slot="input-group"]:has(input:focus-visible) { box-shadow: 0 0 0 1px color-mix(in srgb, var(--text) 32%, transparent), 0 0 0 4px color-mix(in srgb, var(--text) 9%, transparent), var(--ws-shadow-sm) !important; }
.unl-field [data-slot="input-group"]:has(input[aria-invalid="true"]) { box-shadow: 0 0 0 1px var(--borderCritical, #e5484d), 0 0 0 4px color-mix(in srgb, #e5484d 16%, transparent), var(--ws-shadow-sm) !important; }
.unl-field input { font-size: 15px; padding-left: 12px; }
.unl-field [data-slot="input-group-addon"] { gap: 2px; min-width: 34px; justify-content: flex-end; }
/* The finger, the arrow, the ring and the check are all on one point. */
.unl-field [data-slot="input-group-addon"] > svg { margin-right: -0.8px; }
.unl-field [data-slot="spinner"] { color: var(--iconSubdued); }
.unl-field .unl-touch { color: var(--iconSubdued); }
/* It is the finger's turn: said by the button that asks for it, not by a spinner, as nothing is being worked out. */
.unl-field[data-asking] .unl-touch { color: var(--icon); animation: unl-finger 900ms ease-in-out infinite alternate; }
@keyframes unl-finger { to { opacity: 0.35; } }
@media (prefers-reduced-motion: reduce) { .unl-field[data-asking] .unl-touch { animation: none; } }
/* The passcode is wiped the moment it is right; its dots stay until the door has taken them along. */
.unl-field[data-dots] input { caret-color: transparent; }
.unl-field[data-dots] input::placeholder { color: var(--text) !important; opacity: 1; }
.unl-field [data-slot="input-group-addon"] > .unl-done { width: 22px; height: 22px; margin-right: -3.8px; color: var(--text); }
/* As tall as the field to press, and out to its end; to look at, as small as before. Counted from inside the button's own border; one over at the top, as it drops by one when pressed. */
.unl-field [data-slot="button"][data-size="icon-xs"] { position: relative; }
.unl-field [data-slot="button"][data-size="icon-xs"]::before { content: ''; position: absolute; inset: -10px -2px -9px; }
.unl-field [data-slot="button"][data-size="icon-xs"]:last-child::before { right: -6px; }
.unl-field [data-slot="button"][data-size="icon-xs"]:first-child::before { left: -9px; }
/* The field's own ring, not shadcn's heavier one; a pixel less in the field, to stay clear of its edge. */
.unl [data-slot="button"]:focus-visible { border-color: transparent; box-shadow: 0 0 0 1px color-mix(in srgb, var(--text) 32%, transparent), 0 0 0 var(--unl-ring, 4px) color-mix(in srgb, var(--text) 9%, transparent); }
.unl-field { --unl-ring: 3px; }
/* shadcn's is all but gone on the dark. */
.t_dark .unl [data-slot="button"]:hover { background-color: color-mix(in srgb, var(--text) 8%, transparent); }
/* Under the field and out of the flow, so what it says moves nothing. From the field's own left edge, as under every other field (12-26). */
.unl-said { position: absolute; top: calc(100% + 8px); left: 0; right: 0; font-size: 13px; line-height: 18px; color: var(--textSubdued); text-wrap: pretty; }
.unl-said[data-error] { color: var(--textCritical); }
/* Only sending waits; the field can be typed into, so it stays as clear as ever. */
.unl-field [data-slot="input-group"]:has(:disabled) { opacity: 1 !important; }
.unl-until { display: block; color: var(--textSubdued); }
.unl .unl-forgot { position: absolute; bottom: 20px; left: 50%; translate: -50%; color: var(--textSubdued); }

/* The wall: two greys a step apart, and what is typed into raised off it. */
.unl { --unl-hint: var(--textSubdued); --unl-wall: #f8f8f8; --unl-wall-2: #f1f1f1; --unl-in: #fff; }
.t_dark .unl { --unl-wall: #1a1a1a; --unl-wall-2: #242424; --unl-in: #2b2b2b; }

/* The leaves. */
.unl-leaf { position: absolute; left: 0; right: 0; will-change: transform; transition: transform ${OPENS}ms ${GLIDE}; }
.unl-upper { top: 0; height: 40%; background: var(--unl-wall-2); }
.unl-lower { top: 40%; bottom: 0; background: var(--unl-wall); }
.unl-asked { position: absolute; left: 50%; top: ${SIZE / 2 + 32}px; width: 300px; translate: -50% 0; }
/* Where they meet: not a line between two flat colors. The one with the mark is
   in front, its edge is clean, and its shade falls on the other: 1px of it close, and gone in seven. */
.unl-upper::after { content: ''; position: absolute; left: 0; right: 0; bottom: 0; height: 9px; pointer-events: none; background: linear-gradient(to top, rgb(0 0 0 / 0.086), rgb(0 0 0 / 0.07) 1px, rgb(0 0 0 / 0.028) 1px, rgb(0 0 0 / 0.02) 2px, rgb(0 0 0 / 0.009) 3px, rgb(0 0 0 / 0.004) 5px, transparent 7px); }
.t_dark .unl-upper::after { background: linear-gradient(to top, rgb(0 0 0 / 0.62), rgb(0 0 0 / 0.54) 1px, rgb(0 0 0 / 0.26) 1px, rgb(0 0 0 / 0.19) 2px, rgb(0 0 0 / 0.1) 3.5px, rgb(0 0 0 / 0.04) 6px, transparent 9px); }
.t_dark .unl-lower { box-shadow: inset 0 0.5px rgb(255 255 255 / 0.07); }
/* It is the other one's: as that leaves, so does it. */
.unl[data-opening] .unl-upper::after { opacity: 0; transition: opacity 160ms ease-out; }
.unl[data-opening] .unl-upper { transform: translateY(-101%); }
.unl[data-opening] .unl-lower { transform: translateY(calc(100% + 80px)); }
/* They are nearer than the page, and it is in their shade until they have gone. */
.unl[data-opening] .unl-leaf { box-shadow: 0 0 70px rgb(0 0 0 / 0.07); }

@media (prefers-reduced-motion: reduce) {
  .unl-leaf { transition: opacity ${OPENS_STILL}ms ease-out; }
  .unl[data-opening] .unl-leaf { transform: none; opacity: 0; }
}
`;
