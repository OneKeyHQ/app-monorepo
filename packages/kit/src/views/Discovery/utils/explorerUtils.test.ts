import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { goBackInTab, webviewRefs } from './explorerUtils';

import type { IWebViewWrapperRef } from '@onekeyfe/onekey-cross-webview';

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: true },
}));

const calls: string[] = [];
const goBack = jest.fn(() => calls.push('back'));
const injectJavaScript = jest.fn((_script: string) => calls.push('ask'));

// The script as it runs in a page whose function for messages is `postMessage`.
const runInPage = (postMessage?: (text: string) => void) => {
  const page = { ReactNativeWebView: postMessage && { postMessage } };
  Object.assign(globalThis, page);
  // eslint-disable-next-line no-new-func, @typescript-eslint/no-implied-eval
  (new Function(injectJavaScript.mock.lastCall?.[0] ?? '') as () => void)();
};

beforeEach(() => {
  calls.length = 0;
  jest.clearAllMocks();
  Object.assign(platformEnv, { isNativeAndroid: true, isNativeIOS: false });
  webviewRefs['tab-1'] = {
    innerRef: { goBack, injectJavaScript },
  } as unknown as IWebViewWrapperRef;
});
afterAll(() => {
  delete webviewRefs['tab-1'];
  Reflect.deleteProperty(globalThis, 'ReactNativeWebView');
});

describe('going back in a web tab', () => {
  it('asks on Android for an empty message, once the page went back', () => {
    goBackInTab('tab-1');
    expect(calls).toEqual(['back', 'ask']);

    const postMessage = jest.fn();
    runInPage(postMessage);
    expect(postMessage.mock.calls).toEqual([['']]);
  });

  it('gets along with a page that took the function for messages', () => {
    goBackInTab('tab-1');

    expect(() => runInPage()).not.toThrow();
    expect(() =>
      runInPage(() => {
        throw new TypeError('not here');
      }),
    ).not.toThrow();
  });

  it('only goes back on iOS', () => {
    Object.assign(platformEnv, { isNativeAndroid: false, isNativeIOS: true });

    goBackInTab('tab-1');
    expect(calls).toEqual(['back']);
  });

  it('does nothing in a tab without a web view', () => {
    goBackInTab('tab-2');
    expect(calls).toEqual([]);
  });
});
