// PROTO(wide-sidebar) — the height of the window's top: the sidebar's header, the page's, and the sidebar's footer, their
// mirror. Change it here only. The styles have it as --ws-head, the Structure lines and the window's own buttons
// (app.ts) work theirs out from it.
export const HEAD = 52;
// The browser's bar is two of them, a line under each (BrowserPage.tsx).
export const BROWSER_BAR = HEAD * 2;
