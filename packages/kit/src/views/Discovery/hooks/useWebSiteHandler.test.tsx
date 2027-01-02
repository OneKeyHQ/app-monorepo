/** @jest-environment jsdom */

import { renderHook } from '@testing-library/react';

import { EEnterMethod } from '@onekeyhq/shared/src/logger/scopes/discovery/scenes/dapp';
import uriUtils from '@onekeyhq/shared/src/utils/uriUtils';

import { useWebSiteHandler } from './useWebSiteHandler';

/*
yarn jest packages/kit/src/views/Discovery/hooks/useWebSiteHandler.test.tsx
*/

const mockHandleOpenWebSite = jest.fn();
const mockEnterDapp = jest.fn();
const mockOpenUrlExternal = jest.fn();

jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => () => ({}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/discovery', () => ({
  useBrowserAction: () => ({
    current: {
      handleOpenWebSite: (params: unknown) => {
        mockHandleOpenWebSite(params);
      },
    },
  }),
}));
jest.mock('./useWebTabs', () => ({
  useActiveTabId: () => ({ activeTabId: 'tab-1' }),
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    discovery: {
      dapp: {
        enterDapp: (params: unknown) => {
          mockEnterDapp(params);
        },
      },
    },
  },
}));
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openUrlExternal: (...args: unknown[]) => {
    mockOpenUrlExternal(...args);
  },
}));

// Public test vectors: a BIP39 reference phrase and private key 1.
const WORD_LIST_TEXT = `${'abandon '.repeat(11)}about`;
const HEX_32 = `0x${'0'.repeat(63)}1`;
// 64 bytes, like a transaction signature.
const BASE58_64_BYTES = '4'.repeat(87);

const open = (params: Parameters<ReturnType<typeof useWebSiteHandler>>[0]) =>
  renderHook(() => useWebSiteHandler()).result.current(params);

const openTyped = (url: string, title = url, useSystemBrowser = false) =>
  open({
    webSite: { url, title, logo: undefined, sortIndex: undefined },
    enterMethod: EEnterMethod.addressBar,
    useSystemBrowser,
  });

const openDapp = (dApp: { dappId: string; name: string; url: string }) =>
  open({
    dApp: {
      ...dApp,
      isExactUrl: !dApp.dappId,
      logo: '',
      description: '',
      networkIds: [],
      tags: [],
    },
    enterMethod: EEnterMethod.search,
  });

describe('useWebSiteHandler', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it.each([
    WORD_LIST_TEXT,
    `privateKey:${HEX_32}`,
    `private key ${BASE58_64_BYTES}`,
  ])('opens and logs nothing for the typed text %s', (text) => {
    openTyped(text);
    openTyped(text, text, true);
    openTyped(uriUtils.buildGoogleSearchUrl(text), text);
    expect(mockHandleOpenWebSite).not.toHaveBeenCalled();
    expect(mockOpenUrlExternal).not.toHaveBeenCalled();
    expect(mockEnterDapp).not.toHaveBeenCalled();
  });

  it.each([HEX_32, HEX_32.slice(2), ` ${BASE58_64_BYTES} `])(
    'opens a web search for %s in the system browser and logs its host',
    (text) => {
      const searchUrl = uriUtils.buildGoogleSearchUrl(text);
      openTyped(text);
      openTyped(searchUrl, text);
      openTyped(searchUrl, 'Google');
      // No tab, so nothing in the tab list or the history.
      expect(mockHandleOpenWebSite).not.toHaveBeenCalled();
      expect(mockOpenUrlExternal.mock.calls).toEqual(
        Array.from({ length: 3 }, () => [
          uriUtils.buildGoogleSearchUrl(text.trim()),
          { useSystemBrowser: true },
        ]),
      );
      expect(mockEnterDapp).toHaveBeenCalledTimes(3);
      expect(JSON.stringify(mockEnterDapp.mock.calls)).not.toContain(
        text.trim(),
      );
    },
  );

  it.each([
    [EEnterMethod.bookmark, uriUtils.buildGoogleSearchUrl(HEX_32)],
    [EEnterMethod.bookmarkInSearch, uriUtils.buildGoogleSearchUrl(HEX_32)],
    [EEnterMethod.history, uriUtils.buildGoogleSearchUrl(HEX_32)],
    [
      EEnterMethod.historyInSearch,
      uriUtils.buildGoogleSearchUrl(BASE58_64_BYTES),
    ],
  ])(
    'keeps saved %s entry %s in the app while logging only its host',
    (enterMethod, url) => {
      open({
        webSite: {
          url,
          title: 'Saved search',
          logo: undefined,
          sortIndex: undefined,
        },
        enterMethod,
      });
      expect(mockOpenUrlExternal).not.toHaveBeenCalled();
      expect(mockHandleOpenWebSite).toHaveBeenCalledWith(
        expect.objectContaining({
          webSite: expect.objectContaining({ url }),
        }),
      );
      expect(mockEnterDapp).toHaveBeenCalledWith({
        dappDomain: 'www.google.com',
        dappName: 'www.google.com',
        enterMethod,
      });
    },
  );

  it('redirects newly entered search-bar query with a 32-byte hex to the system browser and logs only its host', () => {
    const url = uriUtils.buildGoogleSearchUrl(HEX_32);
    open({
      webSite: {
        url,
        title: HEX_32,
        logo: undefined,
        sortIndex: undefined,
      },
      enterMethod: EEnterMethod.search,
    });
    expect(mockHandleOpenWebSite).not.toHaveBeenCalled();
    expect(mockOpenUrlExternal).toHaveBeenCalledWith(url, {
      useSystemBrowser: true,
    });
    expect(mockEnterDapp).toHaveBeenCalledWith({
      dappDomain: 'www.google.com',
      dappName: 'www.google.com',
      enterMethod: EEnterMethod.search,
    });
  });

  it.each([
    `${uriUtils.buildGoogleSearchUrl(HEX_32)}&hl=en`,
    `${uriUtils.buildGoogleSearchUrl(BASE58_64_BYTES)}&hl=en`,
    `${uriUtils.buildGoogleSearchUrl('')}%E0%A4%A&hl=en`,
  ])('opens the saved page %s in the app and logs its host', (url) => {
    openTyped(url, 'Transaction');
    expect(mockOpenUrlExternal).not.toHaveBeenCalled();
    expect(mockHandleOpenWebSite).toHaveBeenCalledWith(
      expect.objectContaining({
        webSite: expect.objectContaining({ url }),
      }),
    );
    expect(mockEnterDapp).toHaveBeenCalledWith(
      expect.objectContaining({
        dappDomain: 'www.google.com',
        dappName: 'www.google.com',
      }),
    );
  });

  it.each([
    ['how to stake eth', 'www.google.com'],
    ['如何质押', 'www.google.com'],
    ['app.uniswap.org/swap', 'app.uniswap.org'],
    [`https://etherscan.io/tx/${HEX_32}`, 'etherscan.io'],
    ['https://example.com:8443/reset?token=test', 'example.com'],
  ])('opens the typed text %s and logs its host', (text, host) => {
    openTyped(text);
    expect(mockHandleOpenWebSite).toHaveBeenCalledWith(
      expect.objectContaining({
        webSite: expect.objectContaining({ url: text }),
      }),
    );
    expect(mockEnterDapp.mock.calls).toEqual([
      [
        {
          dappDomain: host,
          dappName: host,
          enterMethod: EEnterMethod.addressBar,
        },
      ],
    ]);
  });

  it('logs only the host of the row of a typed address', () => {
    const url = 'https://example.com/reset/test';
    openDapp({ dappId: '', name: `Visit ${url}`, url });
    expect(mockEnterDapp.mock.calls).toEqual([
      [
        {
          dappDomain: 'example.com',
          dappName: 'example.com',
          enterMethod: EEnterMethod.search,
        },
      ],
    ]);
  });

  it('logs a listed dApp as it is', () => {
    const url = 'https://app.uniswap.org/swap';
    openDapp({ dappId: 'uniswap', name: 'Uniswap', url });
    expect(mockEnterDapp.mock.calls).toEqual([
      [
        {
          dappDomain: url,
          dappName: 'Uniswap',
          enterMethod: EEnterMethod.search,
        },
      ],
    ]);
  });
});
