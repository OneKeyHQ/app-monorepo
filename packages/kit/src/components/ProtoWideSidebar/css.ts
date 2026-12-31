// PROTO(wide-sidebar) — the styles of what lies over the window's frame (components' desktop/frameCss.ts). Dev-only.

export const CSS = `
.ws-blank-anchor { position: relative; width: 0; flex-shrink: 0; z-index: var(--ws-layer-cover); }
/* What lies over the page (index.tsx). It follows the sidebar's edge at its speed. */
.ws-page {
  position: absolute; left: 0; top: 0; z-index: 1; width: calc(100vw - var(--ws-w, 220px)); height: 100vh;
  display: flex; flex-direction: column; pointer-events: none; color: var(--text, #000);
  transition: width var(--ws-ms-sidebar-show) var(--ws-ease-show);
}
html[data-ws-collapsed] .ws-page { width: 100vw; transition-duration: var(--ws-ms-sidebar-hide); transition-timing-function: var(--ws-ease-move); }
.ws-page[data-line] > .ws-bar::after { opacity: 1; }
.ws-page { container: ws-page / inline-size; }
@media (prefers-reduced-motion: reduce) {
  .ws-page { transition: none; }
  html[data-ws-collapsed] .ws-page { transition: width 0s var(--ws-ms-fade); }
}
html[data-ws-instant] .ws-page { transition: none !important; }
`;
