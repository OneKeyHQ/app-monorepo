const textInputTypes = new Set([
  'email',
  'number',
  'password',
  'search',
  'tel',
  'text',
  'url',
]);

// Blink's Ctrl+A binding uses the virtual A key code, even in non-Latin layouts.
const SELECT_ALL_VIRTUAL_KEY_CODE = 65;

type ISelectAllTarget =
  | { kind: 'field'; element: HTMLInputElement | HTMLTextAreaElement }
  | { kind: 'editor'; element: HTMLElement }
  | { kind: 'webview' | 'iframe'; element: Element };

function getTarget(document: Document): ISelectAllTarget | undefined {
  const view = document.defaultView;
  let element = document.activeElement;
  // Stop at Electron's webview instead of entering its internal iframe.
  while (
    element?.localName !== 'webview' &&
    element?.shadowRoot?.activeElement
  ) {
    element = element.shadowRoot.activeElement;
  }
  if (!view || !element?.isConnected) return undefined;

  if (element instanceof view.HTMLInputElement) {
    return textInputTypes.has(element.type) && !element.matches(':disabled')
      ? { kind: 'field', element }
      : undefined;
  }
  if (element instanceof view.HTMLTextAreaElement) {
    return element.matches(':disabled')
      ? undefined
      : { kind: 'field', element };
  }
  if (element instanceof view.HTMLElement && element.isContentEditable) {
    let editor = element;
    while (editor.parentElement?.isContentEditable) {
      editor = editor.parentElement;
    }
    return { kind: 'editor', element: editor };
  }
  if (
    (element.localName === 'webview' || element.localName === 'iframe') &&
    (element.checkVisibility?.({
      opacityProperty: true,
      visibilityProperty: true,
      contentVisibilityAuto: true,
    }) ??
      true)
  ) {
    return { kind: element.localName, element };
  }
}

export function installShellSelectAll(
  document: Document,
  options: {
    isMac: boolean;
    selectInWebview: () => void;
    selectInChildFrame: () => void;
  },
): (fromContextMenu: boolean) => void {
  const view = document.defaultView;
  view?.addEventListener('keydown', (event) => {
    if (
      event.defaultPrevented ||
      event.isComposing ||
      event.altKey ||
      event.shiftKey ||
      event.metaKey !== options.isMac ||
      event.ctrlKey === options.isMac ||
      (event.key.toLowerCase() !== 'a' &&
        (options.isMac || event.keyCode !== SELECT_ALL_VIRTUAL_KEY_CODE))
    ) {
      return;
    }
    if (!getTarget(document)) event.preventDefault();
  });

  if (!options.isMac && view) {
    document.addEventListener('mousedown', (event) => {
      if (
        event.button === 0 &&
        event.target instanceof view.Element &&
        event.target.closest('.desktop-menu-trigger, .desktop-menu-item') &&
        getTarget(document)
      ) {
        // A pointer click in the desktop menu should keep the editor focused.
        event.preventDefault();
      }
    });
  }

  let contextMenuTarget: WeakRef<Element> | undefined;
  document.addEventListener(
    'contextmenu',
    (event) => {
      const target = getTarget(document);
      contextMenuTarget =
        target && event.composedPath().includes(target.element)
          ? new WeakRef(target.element)
          : undefined;
    },
    { capture: true },
  );

  return (fromContextMenu) => {
    const target = getTarget(document);
    if (fromContextMenu) {
      const originalTarget = contextMenuTarget?.deref();
      contextMenuTarget = undefined;
      if (!originalTarget || target?.element !== originalTarget) return;
    }

    switch (target?.kind) {
      case 'field':
        target.element.select();
        break;
      case 'editor': {
        const selection = document.getSelection();
        const range = document.createRange();
        range.selectNodeContents(target.element);
        selection?.removeAllRanges();
        selection?.addRange(range);
        break;
      }
      case 'webview':
        options.selectInWebview();
        break;
      case 'iframe':
        options.selectInChildFrame();
        break;
      default:
        break;
    }
  };
}

// Electron installs the webview element API in the main world. This function
// is serialized by contextBridge, so it must only use main-world globals.
export function selectAllInFocusedWebview(): void {
  let element = document.activeElement;
  while (
    element?.localName !== 'webview' &&
    element?.shadowRoot?.activeElement
  ) {
    element = element.shadowRoot.activeElement;
  }
  const webview = element as Electron.WebviewTag | null;
  if (
    webview?.localName === 'webview' &&
    webview.isConnected &&
    webview.checkVisibility({
      opacityProperty: true,
      visibilityProperty: true,
      contentVisibilityAuto: true,
    }) &&
    typeof webview.selectAll === 'function'
  ) {
    try {
      webview.selectAll();
    } catch {
      // A webview can receive focus before its guest attaches.
    }
  }
}
