/** @jest-environment jsdom */

import type { Ref } from 'react';
import { createRef } from 'react';

import { act, cleanup, render } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import InpageProviderIframe from './InpageProviderIframe';

import type { IInpageProviderWebViewProps, IWebViewRef } from './types';

const CHART_URL = 'https://chart.example/?symbol=BTC';
const CHART_ORIGIN = 'https://chart.example';

const mockLogError = jest.fn<void, [string]>();

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    app: { error: { log: (message: string) => mockLogError(message) } },
  },
}));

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

function postFrom(
  target: EventTarget,
  source: Window,
  data: unknown,
  origin = CHART_ORIGIN,
) {
  act(() => {
    target.dispatchEvent(new MessageEvent('message', { data, origin, source }));
  });
}

function getFrame(container: HTMLElement) {
  const frame = container.querySelector('iframe');
  if (!frame?.contentWindow) {
    throw new TypeError('the frame has no window');
  }
  return { frame, frameWindow: frame.contentWindow };
}

/** The frame in another window of the page, where its messages arrive. */
function renderFrame(props: IInpageProviderWebViewProps) {
  const { otherWindow, container } = createOtherWindow();
  const ref = createRef<IWebViewRef>();
  const renderProps = (nextProps: IInpageProviderWebViewProps) => {
    const frameProps = { ...nextProps, ref: ref as Ref<unknown> };
    return <InpageProviderIframe {...frameProps} />;
  };
  const { rerender, unmount } = render(renderProps(props), { container });
  // jsdom gives the frame another window for another address.
  const getWindow = () => {
    const { frame, frameWindow } = getFrame(container);
    const postMessage = jest
      .spyOn(frameWindow, 'postMessage')
      .mockImplementation(() => undefined);
    return { frame, frameWindow, postMessage };
  };
  return {
    ...getWindow(),
    otherWindow,
    ref,
    unmount,
    update: (nextProps: IInpageProviderWebViewProps) => {
      rerender(renderProps(nextProps));
      return getWindow();
    },
  };
}

describe('web frame of a page in another window of the app', () => {
  beforeEach(() => {
    mockLogError.mockClear();
  });
  afterEach(() => {
    cleanup();
    document.body.innerHTML = '';
  });

  it('hears its frame in the window the frame is in', () => {
    const receiveHandler = jest.fn();
    const { frameWindow, otherWindow, unmount } = renderFrame({
      src: CHART_URL,
      receiveHandler,
    });

    postFrom(otherWindow, frameWindow, '{"method":"ready"}');
    expect(receiveHandler).toHaveBeenCalledWith(
      { data: { method: 'ready' } },
      undefined,
    );

    // Nothing else posting there is the frame.
    postFrom(otherWindow, otherWindow, { method: 'other' });
    expect(receiveHandler).toHaveBeenCalledTimes(1);

    unmount();
    postFrom(otherWindow, frameWindow, { method: 'late' });
    expect(receiveHandler).toHaveBeenCalledTimes(1);
  });

  it("hears its frame in the page's own window", () => {
    // jest-setup stubs the page window's listener; use the window's own.
    delete (globalThis as { addEventListener?: unknown }).addEventListener;
    const receiveHandler = jest.fn();
    const { container } = render(
      <InpageProviderIframe src={CHART_URL} receiveHandler={receiveHandler} />,
    );
    postFrom(globalThis, getFrame(container).frameWindow, { method: 'ready' });
    expect(receiveHandler).toHaveBeenCalledWith(
      { data: { method: 'ready' } },
      undefined,
    );
  });

  it('exchanges messages only with the origin of its address', () => {
    const receiveHandler = jest.fn();
    const { frameWindow, otherWindow, postMessage, ref } = renderFrame({
      src: CHART_URL,
      receiveHandler,
    });

    // The frame went to another site, in the same window.
    postFrom(
      otherWindow,
      frameWindow,
      { method: 'ready' },
      'https://other.example',
    );
    expect(receiveHandler).not.toHaveBeenCalled();

    ref.current?.sendMessageViaInjectedScript({ type: 'SYMBOL_CHANGE' });
    expect(postMessage.mock.calls).toEqual([
      [{ type: 'SYMBOL_CHANGE' }, CHART_ORIGIN],
    ]);
  });

  it('follows its address to another origin', () => {
    const receiveHandler = jest.fn();
    const { otherWindow, ref, update } = renderFrame({
      src: CHART_URL,
      receiveHandler,
    });
    const { frameWindow, postMessage } = update({
      src: 'https://chart-test.example/',
      receiveHandler,
    });

    postFrom(otherWindow, frameWindow, { method: 'old' });
    expect(receiveHandler).not.toHaveBeenCalled();
    postFrom(
      otherWindow,
      frameWindow,
      { method: 'new' },
      'https://chart-test.example',
    );
    expect(receiveHandler).toHaveBeenCalledTimes(1);

    ref.current?.sendMessageViaInjectedScript('hello');
    expect(postMessage.mock.calls).toEqual([
      ['hello', 'https://chart-test.example'],
    ]);
  });

  it("reads a relative address as one of the app's page", () => {
    const receiveHandler = jest.fn();
    const { frameWindow, otherWindow, postMessage, ref } = renderFrame({
      src: '/chart.html',
      receiveHandler,
    });
    const pageOrigin = globalThis.location.origin;
    postFrom(otherWindow, frameWindow, { method: 'ready' }, pageOrigin);
    expect(receiveHandler).toHaveBeenCalledTimes(1);
    ref.current?.sendMessageViaInjectedScript('hello');
    expect(postMessage.mock.calls).toEqual([['hello', pageOrigin]]);
  });

  it.each(['data:text/html,chart', 'https://'])(
    'exchanges no messages with an address without an origin: %s',
    (src) => {
      const receiveHandler = jest.fn();
      const { frameWindow, otherWindow, postMessage, ref } = renderFrame({
        src,
        receiveHandler,
      });
      postFrom(otherWindow, frameWindow, { method: 'ready' }, 'null');
      postFrom(otherWindow, frameWindow, { method: 'ready' }, '');
      ref.current?.sendMessageViaInjectedScript('hello');
      expect(receiveHandler).not.toHaveBeenCalled();
      expect(postMessage).not.toHaveBeenCalled();
    },
  );

  it('reloads the address it has now', () => {
    jest.useFakeTimers();
    try {
      const { frame, ref, update } = renderFrame({ src: CHART_URL });
      update({ src: 'https://chart.example/?symbol=BTC&locale=ja' });
      ref.current?.reload();
      expect(frame.getAttribute('src')).toBe('about:blank');
      jest.advanceTimersByTime(150);
      expect(frame.getAttribute('src')).toBe(
        'https://chart.example/?symbol=BTC&locale=ja',
      );
    } finally {
      jest.useRealTimers();
    }
  });

  it.each([
    {
      how: 'throws',
      receiveHandler: () => {
        throw new OneKeyLocalError('secret received');
      },
    },
    {
      how: 'rejects',
      receiveHandler: () =>
        Promise.reject(new OneKeyLocalError('secret received')),
    },
  ])(
    'logs the kind of a failure without its text when the handler $how',
    async ({ receiveHandler }) => {
      const { frameWindow, otherWindow, postMessage, ref } = renderFrame({
        src: CHART_URL,
        receiveHandler,
      });
      postMessage.mockImplementation(() => {
        throw new OneKeyLocalError('secret sent');
      });
      ref.current?.sendMessageViaInjectedScript('hello');
      postFrom(otherWindow, frameWindow, { method: 'ready' });
      await act(async () => {});

      const kind =
        '{"className":"OneKeyLocalError","code":-99999,"name":"OneKeyLocalError"}';
      expect(mockLogError.mock.calls).toEqual([
        [`Web frame message send failed: ${kind}`],
        [`Web frame message receive failed: ${kind}`],
      ]);
    },
  );
});
