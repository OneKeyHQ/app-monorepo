/** @jest-environment jsdom */
import type { PropsWithChildren } from 'react';
import { useEffect } from 'react';

import { act, render } from '@testing-library/react';
import { createStore } from 'jotai';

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
// Stands for a web view that has not loaded anything yet.
jest.mock(
  '@onekeyhq/kit/src/components/WebView',
  () => (props: { onWebViewRef: (ref: object) => void }) => {
    useEffect(() => props.onWebViewRef({ innerRef: {} }), [props]);
    return null;
  },
);
jest.mock('@onekeyhq/kit/src/components/WebView/translateBridge', () => ({}));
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
