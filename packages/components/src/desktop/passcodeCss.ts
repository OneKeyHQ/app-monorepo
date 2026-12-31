// The field a passcode is typed into (PasscodeField.tsx). What it stands on and where its words go can be the place's own, as
// on the lock screen (lock/lockCss.ts); left alone it is shadcn's hairline, with a line kept for its words so nothing moves.
export const PASSCODE_CSS = `
.ws-pass { position: relative; }
.ws-pass [data-slot="input-group"] { height: 40px; border-radius: var(--ws-radius-lg); transition: none; }
.ws-pass input { font-size: 15px; padding-left: 12px; }
.ws-pass [data-slot="input-group-addon"] { gap: 2px; min-width: 34px; justify-content: flex-end; }
/* The finger, the arrow, the ring and the check are all on one point. */
.ws-pass [data-slot="input-group-addon"] > svg { margin-right: -0.8px; }
.ws-pass [data-slot="input-group-addon"] > .ws-pass-done { width: 22px; height: 22px; margin-right: -3.8px; color: var(--text); }
.ws-pass [data-slot="spinner"], .ws-pass .ws-pass-finger { color: var(--iconSubdued); }
/* It is the finger's turn: said by the button that asks for it, not by a spinner, as nothing is being worked out. */
.ws-pass[data-asking] .ws-pass-finger { color: var(--icon); animation: ws-pass-finger var(--ws-ms-lock-finger) ease-in-out infinite alternate; }
@keyframes ws-pass-finger { to { opacity: 0.35; } }
@media (prefers-reduced-motion: reduce) { .ws-pass[data-asking] .ws-pass-finger { animation: none; } }
/* The passcode is wiped the moment it is right; its dots stay until the field is gone. */
.ws-pass[data-dots] input { caret-color: transparent; }
.ws-pass[data-dots] input::placeholder { color: var(--text) !important; opacity: 1; }
/* As tall as the field to press, and out to its end; to look at, as small as before. Counted from inside the button's own border; one over at the top, as it drops by one when pressed. */
.ws-pass [data-slot="button"][data-size="icon-xs"] { position: relative; }
.ws-pass [data-slot="button"][data-size="icon-xs"]::before { content: ''; position: absolute; inset: -10px -2px -9px; }
.ws-pass [data-slot="button"][data-size="icon-xs"]:last-child::before { right: -6px; }
.ws-pass [data-slot="button"][data-size="icon-xs"]:first-child::before { left: -9px; }
/* The field's own ring, not shadcn's heavier one, and a pixel less, to stay clear of its edge. */
.ws-pass [data-slot="button"][data-size="icon-xs"]:focus-visible { border-color: transparent; box-shadow: var(--ws-focus-small); }
/* shadcn's is all but gone on the dark. */
.t_dark .ws-pass [data-slot="button"]:hover { background-color: color-mix(in srgb, var(--text) 8%, transparent); }
/* Only sending waits; the field can be typed into, so it stays as clear as ever. */
.ws-pass [data-slot="input-group"]:has(:disabled) { opacity: 1 !important; }
/* From the field's own left edge, as under every other field. */
.ws-pass-said { min-height: 18px; margin: 8px 0 0; font-size: 13px; line-height: 18px; color: var(--textSubdued); text-wrap: pretty; }
.ws-pass-said[data-error] { color: var(--textCritical); }
.ws-pass-until { display: block; color: var(--textSubdued); }
`;
