/** @jest-environment jsdom */

import { installShellTextSelection } from './installShellTextSelection';

describe('desktop shell text selection', () => {
  const makeSelectStart = () =>
    new Event('selectstart', { bubbles: true, cancelable: true });

  it('cancels selection starting on the shell body', () => {
    const shell = document.implementation.createHTMLDocument();
    installShellTextSelection(shell);

    expect(shell.body.dispatchEvent(makeSelectStart())).toBe(false);
  });

  it('allows selection starting on text, inputs, and editors', () => {
    const shell = document.implementation.createHTMLDocument();
    installShellTextSelection(shell);
    shell.body.innerHTML =
      '<span>Wallet address</span><input><textarea readonly></textarea><div contenteditable></div>';

    for (const element of shell.body.children) {
      expect(element.dispatchEvent(makeSelectStart())).toBe(true);
    }
  });

  it('allows selection in a separate document', () => {
    installShellTextSelection(document.implementation.createHTMLDocument());
    const otherDocument = document.implementation.createHTMLDocument();

    expect(otherDocument.body.dispatchEvent(makeSelectStart())).toBe(true);
  });
});
