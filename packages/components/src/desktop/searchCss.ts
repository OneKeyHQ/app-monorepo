// The global search (kit's views/UniversalSearch/desktop). It opens a window of its own from inside the app's search route,
// whose window stays out of sight; data-ws-search is "under" while something else is over it.
export const SEARCH_CSS = `
[data-testid="APP-Modal-Screen"]:has([data-ws-search]) { opacity: 0 !important; }
@media (prefers-reduced-motion: reduce) {
  [data-ws-results] [data-slot="skeleton"] { animation: none; }
  [data-slot="dialog-content"] { --tw-enter-scale: 1 !important; --tw-exit-scale: 1 !important; }
}
/* Titles leave with their rows. Going up by keyboard still brings back the title over a first row. */
[data-ws-results] { scroll-padding: 34px 0 8px !important; }
/* A sort button reaches into the edge of its row; that must not make the table scroll sideways. */
[data-ws-results] [data-slot="table-container"] { overflow: visible !important; }
/* The page behind is dimmed but stays sharp: blurred twice, the glass would not show as glass. */
html:has([data-ws-search=""]) [data-slot="dialog-overlay"] { -webkit-backdrop-filter: none !important; backdrop-filter: none !important; }
html:has([data-ws-search=""]) [data-testid="app-modal-stacks-backdrop"] { opacity: 0 !important; }
`;
