/** @jest-environment jsdom */

import { installShellDragSelection } from './shellDragSelection';

describe('wallet shell drag selection', () => {
  let shell: Document;

  beforeEach(() => {
    const frame = document.createElement('iframe');
    document.body.append(frame);
    shell = frame.contentDocument!;
    installShellDragSelection(shell);
  });

  afterEach(() => {
    document.body.replaceChildren();
  });

  function startSelection(node: Node) {
    return node.dispatchEvent(
      new Event('selectstart', { bubbles: true, cancelable: true }),
    );
  }

  function press(element: Element, button = 0) {
    element.dispatchEvent(
      new MouseEvent('pointerdown', { bubbles: true, button }),
    );
  }

  it('blocks selection from padding and clears the previous selection', () => {
    shell.body.innerHTML = '<span>Wallet</span>';
    const label = shell.querySelector('span')!;
    const selection = shell.getSelection()!;
    selection.selectAllChildren(label);
    press(label);
    expect(startSelection(label)).toBe(false);
    expect(selection.rangeCount).toBe(0);
    expect(startSelection(label.firstChild!)).toBe(true);
  });

  it('preserves the selection for Shift-click extension into padding', () => {
    shell.body.innerHTML = '<span>Wallet</span>';
    const label = shell.querySelector('span')!;
    const selection = shell.getSelection()!;
    selection.selectAllChildren(label);
    label.dispatchEvent(
      new MouseEvent('pointerdown', { bubbles: true, shiftKey: true }),
    );
    expect(startSelection(label)).toBe(true);
    expect(selection.toString()).toBe('Wallet');
  });

  it('leaves selection alone without a pointer press and inside editors', () => {
    shell.body.innerHTML = '<div></div><input><textarea></textarea><b></b>';
    const idle = shell.querySelector('div')!;
    expect(startSelection(idle)).toBe(true);
    const editable = shell.querySelector('b')!;
    Object.defineProperty(editable, 'isContentEditable', { value: true });
    for (const field of [
      shell.querySelector('input')!,
      shell.querySelector('textarea')!,
      editable,
    ]) {
      press(field);
      expect(startSelection(field)).toBe(true);
    }
  });

  it('only guards the pressed element during a primary press', () => {
    const { body } = shell;
    press(body, 2);
    expect(startSelection(body)).toBe(true);
    for (const type of ['pointerup', 'pointercancel', 'blur']) {
      press(body);
      expect(startSelection(shell.documentElement)).toBe(true);
      const target = type === 'blur' ? shell.defaultView! : body;
      target.dispatchEvent(new Event(type));
      expect(startSelection(body)).toBe(true);
    }
  });
});
