/** @jest-environment jsdom */
import { renderHook } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { webviewRefs } from '../../utils/explorerUtils';

import { useMobileBrowserBottomBarData } from './useMobileBrowserBottomBarData';

import type { IWebViewWrapperRef } from '@onekeyfe/onekey-cross-webview';

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: true },
}));
jest.mock('react-intl', () => ({ useIntl: () => ({}) }));
jest.mock('@onekeyhq/components', () => ({
  useClipboard: () => ({}),
  useSafeAreaInsets: () => ({ bottom: 0 }),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: () => ({ run: jest.fn() }),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/discovery', () => ({
  useBrowserBookmarkAction: () => ({ current: {} }),
  useBrowserTabActions: () => ({ current: {} }),
}));
jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  EAppEventBusNames: {},
  appEventBus: { on: jest.fn(), off: jest.fn() },
}));
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({}));
jest.mock('../../hooks/useBrowserOptionsAction', () => () => ({}));
jest.mock('../../hooks/usePageTranslation', () => ({
  usePageTranslation: () => ({}),
}));
jest.mock('../../hooks/useWebTabs', () => ({
  useDisplayHomePageFlag: () => ({ displayHomePage: false }),
  useWebTabDataById: () => ({
    tab: { id: 'tab-1', url: 'https://dapp.example/', canGoBack: true },
  }),
}));

describe('the back arrow in the bar of the browser', () => {
  const webView = {
    goBack: jest.fn(),
    goForward: jest.fn(),
    injectJavaScript: jest.fn(),
    reload: jest.fn(),
  };
  const pressArrow = () => {
    webviewRefs['tab-1'] = {
      innerRef: webView,
    } as unknown as IWebViewWrapperRef;
    const { result } = renderHook(() =>
      useMobileBrowserBottomBarData({ id: 'tab-1' }),
    );
    expect(result.current.disabledGoBack).toBe(false);
    result.current.handleGoBack();
  };
  beforeEach(() => jest.clearAllMocks());
  afterAll(() => {
    delete webviewRefs['tab-1'];
  });

  it('goes back and does nothing else on iOS', () => {
    Object.assign(platformEnv, { isNativeAndroid: false, isNativeIOS: true });
    pressArrow();

    expect(webView.goBack.mock.calls).toEqual([[]]);
    expect(webView.injectJavaScript).not.toHaveBeenCalled();
    expect(webView.goForward).not.toHaveBeenCalled();
    expect(webView.reload).not.toHaveBeenCalled();
  });

  it('asks on Android if there is still a page to go back to', () => {
    Object.assign(platformEnv, { isNativeAndroid: true, isNativeIOS: false });
    pressArrow();

    expect(webView.goBack).toHaveBeenCalledTimes(1);
    expect(webView.injectJavaScript).toHaveBeenCalledTimes(1);
  });
});
