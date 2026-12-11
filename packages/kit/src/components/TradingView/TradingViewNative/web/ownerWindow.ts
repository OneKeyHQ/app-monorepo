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

function getNodeWindow(value: unknown) {
  return (value as Node | null | undefined)?.ownerDocument?.defaultView;
}

// A node of another window of the page, e.g. a floating one, is no instance of
// this window's classes, so these ask its own window.

export function isNode(value: unknown): value is Node {
  const view = getNodeWindow(value);
  return view ? value instanceof view.Node : false;
}

export function isHTMLElement(value: unknown): value is HTMLElement {
  const view = getNodeWindow(value);
  return view ? value instanceof view.HTMLElement : false;
}

export function isHTMLCanvasElement(
  value: unknown,
): value is HTMLCanvasElement {
  const view = getNodeWindow(value);
  return view ? value instanceof view.HTMLCanvasElement : false;
}
