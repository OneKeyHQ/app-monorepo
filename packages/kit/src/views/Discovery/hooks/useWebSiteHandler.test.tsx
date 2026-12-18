/** @jest-environment jsdom */

import { renderHook, waitFor } from '@testing-library/react';

import { isWalletSecretSearchInput } from '@onekeyhq/kit-bg/src/utils/walletSecretSearchUtils';
import { EEnterMethod } from '@onekeyhq/shared/src/logger/scopes/discovery/scenes/dapp';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';

import { useWebSiteHandler } from './useWebSiteHandler';

/*
yarn jest packages/kit/src/views/Discovery/hooks/useWebSiteHandler.test.tsx
*/

// Public test vectors: the BIP39 phrase of all-zero entropy, and private key 1.
const TEST_MNEMONIC =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const TEST_HEX_KEY = `${'0'.repeat(63)}1`;

const mockHandleOpenWebSite = jest.fn();
const mockEnterDapp = jest.fn();
// The background check, run in place.
const mockIsWalletSecretSearchInput = jest.fn(async (input: string) =>
  isWalletSecretSearchInput(input),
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
  // As in the browser with the developer setting for local URLs off.
  shouldCheckBrowserInput: (input: string) => {
    const uriUtils = jest.requireActual<
      typeof import('@onekeyhq/shared/src/utils/uriUtils')
    >('@onekeyhq/shared/src/utils/uriUtils');
    return uriUtils.isLocalhostUrl(input) || uriUtils.isWebSearchInput(input);
  },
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

const submit = (text: string, options?: { useSystemBrowser?: boolean }) => {
  const { result } = renderHook(() => useWebSiteHandler());
  result.current({
    webSite: { url: text, title: text, logo: undefined, sortIndex: undefined },
    enterMethod: EEnterMethod.addressBar,
    useSystemBrowser: options?.useSystemBrowser,
  });
};

// The exact URL row of the browser search list.
const pressExactUrlRow = (url: string) => {
  const { result } = renderHook(() => useWebSiteHandler());
  result.current({
    dApp: {
      dappId: `exact-url:${url}`,
      name: url,
      url,
      logo: '',
      description: '',
      networkIds: [],
      tags: [],
    },
    enterMethod: EEnterMethod.search,
  });
};

// Lets the answer of the check be handled.
const settleCheck = () =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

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

  it.each([
    ['a submit', `localhost/${TEST_MNEMONIC}`, submit],
    ['a submit', `http://localhost/${TEST_HEX_KEY}`, submit],
    ['the exact URL row', `http://localhost/${TEST_HEX_KEY}`, pressExactUrlRow],
    [
      'the exact URL row',
      `http://localhost:3000/tx/0x${TEST_HEX_KEY}`,
      pressExactUrlRow,
    ],
  ])(
    'opens nothing for %s of localhost input that holds a wallet credential: %s',
    async (_, url, open) => {
      open(url);

      await waitFor(() => {
        expect(mockIsWalletSecretSearchInput).toHaveBeenCalledWith(url);
      });
      await settleCheck();
      expect(mockHandleOpenWebSite).not.toHaveBeenCalled();
      expect(mockEnterDapp).not.toHaveBeenCalled();
    },
  );

  it('opens no system browser for localhost input that holds a wallet credential', async () => {
    const url = `http://localhost/${TEST_HEX_KEY}`;
    submit(url, { useSystemBrowser: true });

    await waitFor(() => {
      expect(mockIsWalletSecretSearchInput).toHaveBeenCalledWith(url);
    });
    await settleCheck();
    expect(openUrlExternal).not.toHaveBeenCalled();
    expect(mockEnterDapp).not.toHaveBeenCalled();
  });

  it.each(['localhost:3000', 'localhost: how to stake eth'])(
    'opens localhost input without a credential once it is checked: %s',
    async (url) => {
      submit(url);

      await waitFor(() => {
        expect(mockHandleOpenWebSite).toHaveBeenCalledWith(
          expect.objectContaining({
            webSite: expect.objectContaining({ url }),
            tabId: 'tab-1',
          }),
        );
      });
      expect(mockIsWalletSecretSearchInput).toHaveBeenCalledWith(url);
      expect(mockEnterDapp).toHaveBeenCalledTimes(1);
    },
  );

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
