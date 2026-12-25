/** @jest-environment jsdom */
import type { PropsWithChildren } from 'react';
import { useEffect } from 'react';

import { act, cleanup, render } from '@testing-library/react';
import { createStore } from 'jotai';

import { useBackHandler } from '@onekeyhq/components';
import {
  ProviderJotaiContextDiscovery,
  browserDataReadyAtom,
  webTabsAtom,
  webTabsMapAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/discovery/atoms';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import WebContent from './WebContent.native';

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: true, isNativeAndroid: true },
}));
jest.mock('react-native', () => ({
  AppState: { addEventListener: () => ({ remove: () => undefined }) },
}));
jest.mock('@onekeyhq/components', () => ({
  Stack: ({ children }: PropsWithChildren) => <div>{children}</div>,
  useBackHandler: jest.fn(),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: { simpleDb: { browserTabs: { setRawData: jest.fn() } } },
}));
type IWebViewMockProps = {
  nativeInjectedJavaScriptBeforeContentLoaded: string;
  onLoadStart: (event: object) => void;
  onMessage: (event: object) => void;
  onWebViewRef: (ref: object) => void;
};
let mockWebView: IWebViewMockProps;
const runInPage = (script: string) => {
  // eslint-disable-next-line no-new-func, @typescript-eslint/no-implied-eval
  (new Function(script) as () => void)();
};
const mockInjectJavaScript = jest.fn(runInPage);
const mockGoBack = jest.fn();
// Stands for a web view that has not loaded anything yet.
jest.mock(
  '@onekeyhq/kit/src/components/WebView',
  () => (props: IWebViewMockProps) => {
    mockWebView = props;
    useEffect(
      () =>
        props.onWebViewRef({
          innerRef: {
            goBack: mockGoBack,
            injectJavaScript: mockInjectJavaScript,
          },
        }),
      [props],
    );
    return null;
  },
);
jest.mock('@onekeyhq/kit/src/components/WebView/translateBridge', () => ({
  notifyTabNavigation: jest.fn(),
  tryDispatchTranslateMessage: jest.fn(),
}));
jest.mock('@onekeyhq/kit/src/routes/config/deeplink', () => ({}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  devSettingsPersistAtom: { atom: jest.fn() },
  settingsPersistAtom: { atom: jest.fn() },
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/settings', () => ({
  useSettingsFiatPaySiteWhitelistPersistAtom: () => [{}],
}));
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({}));
jest.mock('../../utils/tabBarUtils', () => ({}));
jest.mock('../../utils/webPageTrip', () => ({}));
jest.mock('../BlockAccessView', () => () => null);
jest.mock('../MobileBrowser/browserChrome', () => ({}));
jest.mock('./BrowserLoadingBar', () => () => null);

function openSavedTab() {
  const tab = {
    id: 'tab-1',
    url: 'https://dapp.example',
    title: 'dApp',
    canGoBack: true,
    canGoForward: true,
  };
  const store = createStore();
  store.set(browserDataReadyAtom(), true);
  store.set(webTabsAtom(), { keys: [tab.id], tabs: [tab] });
  store.set(webTabsMapAtom(), { [tab.id]: tab });
  act(() => {
    render(
      <ProviderJotaiContextDiscovery store={store}>
        <WebContent
          {...tab}
          isCurrent
          setBackEnabled={jest.fn()}
          setForwardEnabled={jest.fn()}
        />
      </ProviderJotaiContextDiscovery>,
    );
  });
  return store.get(webTabsAtom()).tabs[0];
}

beforeEach(() => {
  Object.assign(platformEnv, { isNativeAndroid: true, isNativeIOS: false });
  mockInjectJavaScript.mockClear();
});
afterEach(cleanup);

describe('a saved web tab that opens in a new web view', () => {
  it('has no page to go back to on Android', () => {
    expect(openSavedTab()).toEqual(
      expect.objectContaining({ canGoBack: false, canGoForward: false }),
    );
  });

  it('is left as it is on iOS', () => {
    Object.assign(platformEnv, { isNativeAndroid: false, isNativeIOS: true });

    expect(openSavedTab()).toEqual(
      expect.objectContaining({ canGoBack: true, canGoForward: true }),
    );
  });
});

// A back can change only a frame of the page. Android's web view does not
// report that, but it says with every message if there is a page to go back to.
describe('a message of the page after a back', () => {
  const message = (data: string, canGoBack: boolean) =>
    act(() =>
      mockWebView.onMessage({
        nativeEvent: { data, canGoBack, url: 'https://dapp.example/' },
      }),
    );

  it('tells the tab on Android what the web view says', () => {
    const tab = openSavedTab();
    message('', true);
    expect(tab.canGoBack).toBe(true);

    message('', false);
    expect(tab.canGoBack).toBe(false);
  });

  it('does not count with a text of its own', () => {
    const tab = openSavedTab();
    message('{"canGoBack":true}', true);
    message('true', true);
    expect(tab.canGoBack).toBe(false);
  });

  it('changes nothing on iOS', () => {
    Object.assign(platformEnv, { isNativeAndroid: false, isNativeIOS: true });
    const tab = openSavedTab();
    message('', false);
    expect(tab.canGoBack).toBe(true);
  });

  it('is asked for by the back handler of the page', () => {
    openSavedTab();
    mockGoBack.mockClear();
    const onBack = jest.mocked(useBackHandler).mock.lastCall?.[0];

    expect(onBack?.()).toBe(true);
    expect(mockGoBack).toHaveBeenCalledTimes(1);
    expect(mockInjectJavaScript).toHaveBeenCalledTimes(1);
  });
});

// Android sends a form again when the user goes back to its answer. A page
// that has replaced its own history entry is asked for without the form.
describe('a page that the web view opens', () => {
  const replaceState = jest.spyOn(History.prototype, 'replaceState');
  const pageWrapper = jest.fn();
  const openDocument = (type?: string) => {
    Reflect.deleteProperty(globalThis, '__onekeyFormSentOnce');
    Object.assign(globalThis.performance, {
      getEntriesByType: () => (type ? [{ type }] : []),
    });
    globalThis.history.pushState({ step: 2 }, '', '/order#pay');
    globalThis.history.replaceState = pageWrapper;
    replaceState.mockClear();
  };
  const runAtPageStart = () =>
    runInPage(mockWebView.nativeInjectedJavaScriptBeforeContentLoaded);
  const reportStart = () =>
    mockWebView.onLoadStart({
      nativeEvent: { url: 'https://dapp.example/order', loading: true },
    });

  beforeEach(() => {
    pageWrapper.mockClear();
    openDocument('navigate');
  });
  afterAll(() => {
    Reflect.deleteProperty(globalThis.history, 'replaceState');
    Reflect.deleteProperty(globalThis.performance, 'getEntriesByType');
    replaceState.mockRestore();
  });

  it('replaces its own history entry once on Android', () => {
    openSavedTab();
    reportStart();
    // The replaced entry is reported like a page that starts.
    reportStart();

    expect(replaceState.mock.calls).toEqual([[{ step: 2 }, '']]);
    expect(replaceState.mock.contexts).toEqual([globalThis.history]);
    expect(globalThis.history.state).toEqual({ step: 2 });
    expect(globalThis.location.href).toBe('http://localhost/order#pay');
    expect(pageWrapper).not.toHaveBeenCalled();
  });

  it('does so at its start, without waiting for the app', () => {
    openSavedTab();
    runAtPageStart();
    expect(replaceState).toHaveBeenCalledTimes(1);

    reportStart();
    expect(replaceState).toHaveBeenCalledTimes(1);

    openDocument();
    runAtPageStart();
    expect(replaceState).toHaveBeenCalledTimes(1);
  });

  it.each(['back_forward', 'reload'])('is left alone on a %s', (type) => {
    openSavedTab();
    openDocument(type);
    runAtPageStart();
    reportStart();

    expect(mockInjectJavaScript).toHaveBeenCalledTimes(1);
    expect(replaceState).not.toHaveBeenCalled();
  });

  it('is left alone on iOS', () => {
    Object.assign(platformEnv, { isNativeAndroid: false, isNativeIOS: true });
    openSavedTab();
    runAtPageStart();
    reportStart();

    expect(replaceState).not.toHaveBeenCalled();
    expect(mockInjectJavaScript).not.toHaveBeenCalled();
  });
});
