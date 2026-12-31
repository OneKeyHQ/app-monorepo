// The desktop's dialog that asks one thing (AppDialog.tsx): as narrow as that thing, and all of it one column.
// Its corner runs along those of its buttons, which are fully round: their 16 and the 16 beside them, a little less. What is
// read stands 6 further in than the buttons, whose ends are round.
// It hangs from one height and only its middle changes, so the title stays where it is and the buttons go down with its end.
// What comes into the middle belongs at its end: what is under it there would still jump.
export const DIALOG_CSS = `
.ws-dialog { position: absolute; top: clamp(32px, 20vh, 200px); left: 50%; width: min(300px, calc(100% - 40px)); translate: -50% 0; padding: 16px; border-radius: var(--ws-radius-dialog); background: var(--ws-dialog); color: var(--text); font: 400 14px/20px var(--ws-font); -webkit-font-smoothing: antialiased; cursor: default; user-select: none; outline: none; box-shadow: var(--ws-ring), var(--ws-shadow-2xl); pointer-events: auto; transition: opacity var(--ws-ms-fade) ease-out, transform var(--ws-ms-fade) var(--ws-ease-out); }
.ws-dialog, .ws-dialog * { box-sizing: border-box; }
.ws-dialog[data-leaving] { opacity: 0; transition-duration: var(--ws-ms-dialog-hide); }
.ws-dialog[data-waiting] { visibility: hidden; opacity: 0; transform: scale(0.97); transition: none; }
@starting-style { .ws-dialog { opacity: 0; transform: scale(0.97); } }
@media (prefers-reduced-motion: reduce) { .ws-dialog { transition-property: opacity; } .ws-dialog[data-waiting] { transform: none; } @starting-style { .ws-dialog { transform: none; } } }

.ws-dialog-head { display: flex; align-items: flex-start; gap: 8px; margin-bottom: 12px; }
.ws-dialog-head h2 { flex: 1; min-width: 0; margin: 0; padding: 2px 0 2px 6px; font-weight: 600; font-size: 16px; line-height: 22px; letter-spacing: -0.01em; overflow-wrap: anywhere; text-wrap: balance; }
/* The way out: a disc whose edge is in line with the button below, light enough to stand beside the title. */
.ws-dialog-close[data-slot="button"] { position: relative; width: 26px; height: 26px; background: var(--ws-disc); color: color-mix(in srgb, var(--text) 65%, transparent); }
.ws-dialog-close[data-slot="button"]:hover { background: var(--ws-disc-hover); color: var(--text); }
.ws-dialog-close[data-slot="button"] svg { width: 22px; height: 22px; }
.ws-dialog-close::before { content: ""; position: absolute; inset: -7px; }

/* As high as what is in it (AppDialog.tsx says how high), and it gets there without a jump. Cut off below while it does, but not
   at the sides, where a field shakes. */
.ws-dialog-body { clip-path: inset(-8px -16px); transition: height var(--ws-ms-dialog-grow) var(--ws-ease-out); }
.ws-dialog-body[data-shrinks] { transition-duration: var(--ws-ms-dialog-shrink); }
.ws-dialog-body > div { display: flow-root; }
.ws-dialog[data-waiting] .ws-dialog-body { transition: none; }
@media (prefers-reduced-motion: reduce) { .ws-dialog-body { transition: none; } }

/* A field is a white box on the grey: it needs no heavy line to be seen, only a finer one when it is typed into. The line is its
   own edge, not one around it, which would be wider than the button. */
.ws-dialog [data-slot="input-group"] { border-color: var(--ws-ring-color) !important; background: var(--ws-lock-field) !important; box-shadow: var(--ws-shadow-xs) !important; }
.ws-dialog [data-slot="input-group"]:has(input:focus-visible) { border-color: color-mix(in srgb, var(--text) 55%, transparent) !important; }
.ws-dialog [data-slot="input-group"]:has(input[aria-invalid="true"]) { border-color: var(--borderCritical) !important; }
.ws-dialog [data-slot="input-group"] input { cursor: text; }
/* No line is kept empty for what the field says: it fades in as the dialog makes room. It takes no room then, but it is not
   hidden, or a screen reader would not know of it in time to read out what comes. */
.ws-dialog .ws-pass-said { min-height: 0; padding: 0 6px; }
.ws-dialog .ws-pass-said:empty { margin: 0; }
.ws-dialog .ws-pass-said > * { transition: opacity var(--ws-ms-fade) ease-out; }
@starting-style { .ws-dialog .ws-pass-said > * { opacity: 0; } }
/* One button is as wide as what is above it, and while it can't be pressed it is not the first thing seen. */
.ws-dialog-foot { display: flex; gap: 8px; margin-top: 12px; }
.ws-dialog-foot [data-slot="button"] { flex: 1; min-width: 0; }
.ws-dialog-foot [data-slot="button"]:disabled { opacity: 1; background: var(--ws-off); color: var(--ws-off-text); }
`;
