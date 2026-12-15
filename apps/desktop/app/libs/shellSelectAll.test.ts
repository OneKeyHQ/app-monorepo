/** @jest-environment jsdom */

import { installShellSelectAll } from './shellSelectAll';

const russianSelectAllKey = { key: 'ф', code: 'KeyA', keyCode: 65 };

describe('wallet shell Select All', () => {
  let shell: Document;
  let selectAll: ReturnType<typeof installShellSelectAll>;
  let selectInWebview: jest.Mock;
  let selectInChildFrame: jest.Mock;

  function mount(isMac = false) {
    const frame = document.createElement('iframe');
    document.body.append(frame);
    shell = frame.contentDocument!;
    selectInWebview = jest.fn();
    selectInChildFrame = jest.fn();
    selectAll = installShellSelectAll(shell, {
      isMac,
      selectInWebview,
      selectInChildFrame,
    });
  }

  function dispatchKey(element: Element, init: KeyboardEventInit = {}) {
    return element.dispatchEvent(
      new KeyboardEvent('keydown', {
        bubbles: true,
        cancelable: true,
        composed: true,
        key: 'a',
        ctrlKey: true,
        ...init,
      }),
    );
  }

  afterEach(() => {
    document.body.replaceChildren();
  });

  it('cancels only the platform Select All shortcut on wallet chrome', () => {
    mount();
    const { body } = shell;
    body.innerHTML = '<button>Wallet control</button><input type="checkbox">';
    expect(dispatchKey(body)).toBe(false);
    expect(dispatchKey(body, { key: 'A' })).toBe(false);
    expect(dispatchKey(body, { key: 'b' })).toBe(true);
    expect(dispatchKey(body, { altKey: true })).toBe(true);
    expect(dispatchKey(body, { shiftKey: true })).toBe(true);
    expect(dispatchKey(body, { isComposing: true })).toBe(true);
    expect(dispatchKey(body, { ctrlKey: false, metaKey: true })).toBe(true);
    expect(dispatchKey(body, { metaKey: true })).toBe(true);
    const button = body.querySelector('button')!;
    button.focus();
    expect(dispatchKey(button)).toBe(false);
    const checkbox = body.querySelector('input')!;
    checkbox.focus();
    expect(dispatchKey(checkbox)).toBe(false);
  });

  it('uses Command on macOS', () => {
    mount(true);
    expect(dispatchKey(shell.body)).toBe(true);
    expect(dispatchKey(shell.body, { ctrlKey: false, metaKey: true })).toBe(
      false,
    );
  });

  it('matches the layout-aware Select All key instead of the physical key', () => {
    mount();
    const { body } = shell;
    expect(dispatchKey(body, russianSelectAllKey)).toBe(false);
    expect(dispatchKey(body, { key: 'a', code: 'KeyQ', keyCode: 65 })).toBe(
      false,
    );
    expect(dispatchKey(body, { key: 'q', code: 'KeyA', keyCode: 81 })).toBe(
      true,
    );
    expect(dispatchKey(body, { key: 'ы', code: 'KeyS', keyCode: 83 })).toBe(
      true,
    );
    expect(
      dispatchKey(body, { ...russianSelectAllKey, isComposing: true }),
    ).toBe(true);
  });

  it('lets a page handler claim the shortcut before the shell guard', () => {
    mount();
    const customEditor = shell.createElement('div');
    customEditor.tabIndex = 0;
    shell.body.append(customEditor);
    customEditor.focus();
    const editSelection = jest.fn();
    shell.addEventListener('keydown', (event) => {
      if (event.defaultPrevented) return;
      editSelection();
      event.preventDefault();
    });

    expect(dispatchKey(customEditor, russianSelectAllKey)).toBe(false);
    expect(editSelection).toHaveBeenCalledTimes(1);
  });

  it('keeps native keyboard behavior and scopes the command to deep active fields', () => {
    mount();
    const host = shell.createElement('div');
    shell.body.append(host);
    const shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML =
      '<textarea readonly>Wallet address</textarea><input type="number">';
    const textarea = shadow.querySelector('textarea')!;
    textarea.focus();
    expect(dispatchKey(textarea)).toBe(true);
    expect(dispatchKey(textarea, russianSelectAllKey)).toBe(true);
    selectAll(false);
    expect(textarea.selectionStart).toBe(0);
    expect(textarea.selectionEnd).toBe(textarea.value.length);

    const input = shadow.querySelector('input')!;
    const select = jest.spyOn(input, 'select');
    input.focus();
    expect(dispatchKey(input)).toBe(true);
    selectAll(false);
    expect(select).toHaveBeenCalledTimes(1);
    input.blur();
    selectAll(false);
    expect(select).toHaveBeenCalledTimes(1);
  });

  it('selects only within the active editing host', () => {
    mount();
    shell.body.innerHTML =
      '<span>Wallet toolbar</span><div tabindex="0" contenteditable>Editable <b>text</b></div>';
    const editor = shell.querySelector('div')!;
    Object.defineProperty(editor, 'isContentEditable', { value: true });
    editor.focus();
    expect(dispatchKey(editor)).toBe(true);
    expect(dispatchKey(editor, russianSelectAllKey)).toBe(true);
    selectAll(false);
    expect(shell.getSelection()?.toString()).toBe('Editable text');
  });

  it('preserves focus only for primary-pointer interaction in the desktop menu', () => {
    mount();
    shell.body.innerHTML =
      '<input><button class="desktop-menu-trigger">Menu</button><div class="desktop-menu-item"><span>Edit</span></div><button>Other</button>';
    const input = shell.querySelector('input')!;
    const trigger = shell.querySelector('.desktop-menu-trigger')!;
    const item = shell.querySelector('.desktop-menu-item span')!;
    const other = shell.querySelector('button:last-child')!;
    const mouseDown = (element: Element, button = 0) =>
      element.dispatchEvent(
        new MouseEvent('mousedown', {
          bubbles: true,
          cancelable: true,
          button,
        }),
      );

    expect(mouseDown(trigger)).toBe(true);
    input.focus();
    expect(mouseDown(trigger)).toBe(false);
    expect(mouseDown(item)).toBe(false);
    expect(mouseDown(item, 2)).toBe(true);
    expect(mouseDown(other)).toBe(true);
  });

  it('requires the live context-menu target and consumes it once', () => {
    mount();
    shell.body.innerHTML =
      '<input value="original"><input value="replacement">';
    const [original, replacement] = shell.querySelectorAll('input');
    const selectOriginal = jest.spyOn(original, 'select');
    const selectReplacement = jest.spyOn(replacement, 'select');
    const openContextMenu = () =>
      original.dispatchEvent(
        new MouseEvent('contextmenu', { bubbles: true, composed: true }),
      );

    original.focus();
    openContextMenu();
    selectAll(true);
    selectAll(true);
    expect(selectOriginal).toHaveBeenCalledTimes(1);

    openContextMenu();
    original.remove();
    replacement.focus();
    selectAll(true);
    expect(selectOriginal).toHaveBeenCalledTimes(1);
    expect(selectReplacement).not.toHaveBeenCalled();
  });

  it('hands off only to the currently focused embedded target', () => {
    mount();
    shell.body.innerHTML =
      '<webview tabindex="0"></webview><iframe></iframe><input>';
    const guest = shell.querySelector<HTMLElement>('webview')!;
    const iframe = shell.querySelector('iframe')!;
    Object.defineProperty(guest, 'shadowRoot', {
      value: { activeElement: shell.createElement('iframe') },
    });
    guest.focus();
    expect(dispatchKey(guest)).toBe(true);
    selectAll(false);
    expect(selectInWebview).toHaveBeenCalledTimes(1);
    expect(selectInChildFrame).not.toHaveBeenCalled();

    iframe.focus();
    expect(dispatchKey(iframe)).toBe(true);
    selectAll(false);
    expect(selectInChildFrame).toHaveBeenCalledTimes(1);

    shell.querySelector('input')!.focus();
    selectAll(false);
    expect(selectInWebview).toHaveBeenCalledTimes(1);
    expect(selectInChildFrame).toHaveBeenCalledTimes(1);
  });
});
