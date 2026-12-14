/** @jest-environment jsdom */

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import { getOwnerWindow, isHTMLElement, isNode } from './ownerWindow';

// Another window of the page, e.g. a floating chart's, with DOM classes of
// its own, as an iframe has them.
function openFrame() {
  const frame = document.createElement('iframe');
  document.body.append(frame);
  const frameWindow = frame.contentWindow as
    | (Window & typeof globalThis)
    | null;
  if (!frameWindow) throw new OneKeyLocalError('Missing frame window');
  return { frame, frameWindow };
}

describe('the window of a node', () => {
  it('answers for the nodes of another window of the page', () => {
    const { frame, frameWindow } = openFrame();
    const element = frameWindow.document.createElement('div');
    const text = frameWindow.document.createTextNode('text');
    // What a plain instanceof gets wrong there.
    expect(element instanceof HTMLElement).toBe(false);
    expect(isHTMLElement(element)).toBe(true);
    expect(isNode(element)).toBe(true);
    expect(isNode(text)).toBe(true);
    expect(isHTMLElement(text)).toBe(false);
    expect(getOwnerWindow(element)).toBe(frameWindow);
    frame.remove();
  });

  it('answers for the nodes of the page and anything else', () => {
    const element = document.createElement('div');
    expect(isHTMLElement(element)).toBe(true);
    expect(isNode(element)).toBe(true);
    expect(getOwnerWindow(element)).toBe(globalThis);
    expect(getOwnerWindow(null)).toBe(globalThis);
    for (const value of [null, undefined, {}, 'div', globalThis]) {
      expect(isNode(value)).toBe(false);
      expect(isHTMLElement(value)).toBe(false);
    }
  });
});
