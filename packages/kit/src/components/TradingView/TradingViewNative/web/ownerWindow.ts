/**
 * The window that shows an element: the app's own, or another window of its
 * page that the app renders a chart into, such as a floating one. Frames,
 * sizes and pointer events are that window's: a page in the background gets no
 * frames while its floating window is still on screen.
 */
export function getOwnerWindow(
  node: Node | null | undefined,
): Window & typeof globalThis {
  // In a page, `globalThis` is the page's window.
  return (
    node?.ownerDocument?.defaultView ??
    (globalThis as Window & typeof globalThis)
  );
}
