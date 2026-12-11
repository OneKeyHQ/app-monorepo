/** @jest-environment jsdom */

import { act, cleanup, render } from '@testing-library/react';

import InpageProviderWebView from './InpageProviderWebView';

/** Another window of the page, such as a floating one the app renders into. */
function createOtherWindow() {
  const frame = document.createElement('iframe');
  document.body.append(frame);
  const otherWindow = frame.contentWindow;
  const otherDocument = frame.contentDocument;
  if (!otherWindow || !otherDocument) {
    throw new TypeError('jsdom gave the frame no window');
  }
  const container = otherDocument.createElement('div');
  otherDocument.body.append(container);
  return { otherWindow, container };
}

function postFrom(target: EventTarget, source: Window | null, data: unknown) {
  act(() => {
    target.dispatchEvent(
      new MessageEvent('message', { data, source: source as Window }),
    );
  });
}

describe('web frame of a page in another window of the app', () => {
  afterEach(() => {
    cleanup();
    document.body.innerHTML = '';
  });

  it('hears its frame in the window the frame is in', () => {
    const receiveHandler = jest.fn();
    const { otherWindow, container } = createOtherWindow();
    const { unmount } = render(
      <InpageProviderWebView
        src="about:blank"
        receiveHandler={receiveHandler}
      />,
      { container },
    );
    const frameWindow = container.querySelector('iframe')?.contentWindow;
    expect(frameWindow).toBeTruthy();

    postFrom(otherWindow, frameWindow ?? null, '{"method":"ready"}');
    expect(receiveHandler).toHaveBeenCalledWith(
      { data: { method: 'ready' } },
      undefined,
    );

    // Nothing else posting there is the frame.
    postFrom(otherWindow, otherWindow, { method: 'other' });
    expect(receiveHandler).toHaveBeenCalledTimes(1);

    unmount();
    postFrom(otherWindow, frameWindow ?? null, { method: 'late' });
    expect(receiveHandler).toHaveBeenCalledTimes(1);
  });

  it("hears its frame in the page's own window", () => {
    // jest-setup stubs the page window's listener; use the window's own.
    delete (globalThis as { addEventListener?: unknown }).addEventListener;
    const receiveHandler = jest.fn();
    const { container } = render(
      <InpageProviderWebView
        src="about:blank"
        receiveHandler={receiveHandler}
      />,
    );
    const frameWindow = container.querySelector('iframe')?.contentWindow;
    postFrom(globalThis, frameWindow ?? null, { method: 'ready' });
    expect(receiveHandler).toHaveBeenCalledWith(
      { data: { method: 'ready' } },
      undefined,
    );
  });
});
