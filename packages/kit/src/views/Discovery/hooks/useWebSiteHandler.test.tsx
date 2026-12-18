/** @jest-environment jsdom */

import { renderHook, waitFor } from '@testing-library/react';

import { EEnterMethod } from '@onekeyhq/shared/src/logger/scopes/discovery/scenes/dapp';

import { useWebSiteHandler } from './useWebSiteHandler';

/*
yarn jest packages/kit/src/views/Discovery/hooks/useWebSiteHandler.test.tsx
*/

// The public BIP39 test vector.
const TEST_MNEMONIC =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';

const mockHandleOpenWebSite = jest.fn();
const mockEnterDapp = jest.fn();
const mockIsWalletSecretSearchInput = jest.fn(
  async (input: string) => input === TEST_MNEMONIC,
);

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceDiscovery: {
      isWalletSecretSearchInput: (input: string) =>
        mockIsWalletSecretSearchInput(input),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => () => ({}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/discovery', () => ({
  useBrowserAction: () => ({
    current: {
      handleOpenWebSite: (params: unknown) => {
        mockHandleOpenWebSite(params);
      },
    },
  }),
  isBrowserWebSearchInput: (input: string) =>
    jest
      .requireActual<typeof import('@onekeyhq/shared/src/utils/uriUtils')>(
        '@onekeyhq/shared/src/utils/uriUtils',
      )
      .isWebSearchInput(input),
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
  openUrlExternal: jest.fn(),
}));

const submit = (text: string) => {
  const { result } = renderHook(() => useWebSiteHandler());
  result.current({
    webSite: { url: text, title: text, logo: undefined, sortIndex: undefined },
    enterMethod: EEnterMethod.addressBar,
  });
};

describe('useWebSiteHandler', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('drops a submit whose text is a wallet credential', async () => {
    submit(TEST_MNEMONIC);

    await waitFor(() => {
      expect(mockIsWalletSecretSearchInput).toHaveBeenCalledWith(TEST_MNEMONIC);
    });
    // Let the answer of the check be handled.
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
    expect(mockHandleOpenWebSite).not.toHaveBeenCalled();
    expect(mockEnterDapp).not.toHaveBeenCalled();
  });

  it('opens a web search for ordinary text once it is checked', async () => {
    submit('how to stake eth');

    expect(mockHandleOpenWebSite).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(mockHandleOpenWebSite).toHaveBeenCalledWith(
        expect.objectContaining({
          webSite: expect.objectContaining({ url: 'how to stake eth' }),
          tabId: 'tab-1',
        }),
      );
    });
    expect(mockEnterDapp).toHaveBeenCalledTimes(1);
  });

  it('drops a web search whose check answers after a newer open', async () => {
    let answerCheck: (isWalletSecret: boolean) => void = () => {};
    mockIsWalletSecretSearchInput.mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          answerCheck = resolve;
        }),
    );
    submit('how to stake eth');
    const url = 'https://example.com/';
    submit(url);
    expect(mockHandleOpenWebSite).toHaveBeenCalledTimes(1);

    answerCheck(false);
    // Let the answer of the check be handled.
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
    expect(mockHandleOpenWebSite).toHaveBeenCalledTimes(1);
    expect(mockHandleOpenWebSite).toHaveBeenCalledWith(
      expect.objectContaining({
        webSite: expect.objectContaining({ url }),
      }),
    );
    expect(mockEnterDapp).toHaveBeenCalledTimes(1);
  });

  it('opens a URL at once, without the check', () => {
    // A transaction hash in a URL has the shape of a private key.
    const url = `https://example.com/tx?hash=0x${'0'.repeat(63)}1`;
    submit(url);

    expect(mockIsWalletSecretSearchInput).not.toHaveBeenCalled();
    expect(mockHandleOpenWebSite).toHaveBeenCalledWith(
      expect.objectContaining({
        webSite: expect.objectContaining({ url }),
      }),
    );
    expect(mockEnterDapp).toHaveBeenCalledTimes(1);
  });
});
