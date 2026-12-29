/** @jest-environment jsdom */

import EarnPayWithTokenSelectPage from '.';

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

import { swapPopularTokens } from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import type {
  ISwapNetwork,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';

let mockCurrent = true;
let mockAcrossNetworks = false;
// A network the wallet holds a token on, as Pay with's form passes it
const mockHeldTokens = [
  {
    networkId: 'evm--8453',
    contractAddress: '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913',
    symbol: 'USDC',
    decimals: 6,
    payWithAccountId: 'external--wc--test--0',
  },
];
let mockScreenName = 'picker';
let mockNetworkId = 'evm--1';
let mockLpFilterShown = false;
let mockShowLpTokensOnly = false;
let mockPayTokenAddresses: string[] | undefined;
let mockVerifiedBalance: { address: string; amount: string } | undefined;
let mockCurrencyId = 'usd';
let mockCurrencyMap: Record<string, { value: string }> = {};
const mockListeners = new Set<() => void>();
const mockBlurListeners = new Set<() => void>();
const mockScreenNavigation = {
  isFocused: () => mockScreenName === 'picker',
  addListener: (_event: string, listener: () => void) => {
    mockBlurListeners.add(listener);
    return () => {
      mockBlurListeners.delete(listener);
    };
  },
  getState: () => ({ index: 0, routes: [{ name: mockScreenName }] }),
};
const mockOnSelect = jest.fn();
const mockPopStack = jest.fn();
const mockPush = jest.fn();
const mockReadAddress = jest.fn<Promise<string | undefined>, [unknown]>();
const mockReadTokens = jest.fn<Promise<ISwapToken[]>, [unknown]>();
const mockReadNetworks = jest.fn<Promise<ISwapNetwork[]>, []>();
const mockNetworks = [
  {
    networkId: 'evm--1',
    name: 'Ethereum',
    symbol: 'ETH',
    supportCrossChainSwap: true,
  },
  {
    networkId: 'evm--8453',
    name: 'Base',
    symbol: 'ETH',
    supportCrossChainSwap: true,
  },
];
const mockReadHeldDeFiTokens = jest.fn<Promise<ISwapToken[]>, [unknown]>();
const mockCheckRisk = jest.fn<Promise<boolean>, [unknown]>();
const mockVerifyOwner = jest.fn<Promise<boolean>, []>();
const mockOwner = {
  token: 'owner-a',
  revision: '1',
  isCurrent: () => mockCurrent,
  verifyCurrent: () => mockVerifyOwner(),
  subscribe: (listener: () => void) => {
    mockListeners.add(listener);
    return () => {
      mockListeners.delete(listener);
    };
  },
};
const mockToken: ISwapToken = {
  networkId: 'evm--1',
  contractAddress: '0xtoken',
  symbol: 'USDC',
  decimals: 6,
  price: '1',
};

jest.mock('@onekeyhq/components', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const deferred = jest.requireActual<
    typeof import('../../../../../../components/src/hooks/useDeferredPromise')
  >('../../../../../../components/src/hooks/useDeferredPromise');
  const Wrapper = ({ children }: { children?: React.ReactNode }) =>
    React.createElement('div', null, children);
  const Page = Object.assign(Wrapper, { Header: Wrapper, Body: Wrapper });
  return {
    Page,
    Button: ({
      children,
      onPress,
      testID,
    }: {
      children?: React.ReactNode;
      onPress?: () => void;
      testID?: string;
    }) =>
      React.createElement(
        'button',
        { onClick: onPress, 'data-testid': testID },
        children,
      ),
    ActionList: Wrapper,
    Notice: Wrapper,
    Divider: Wrapper,
    Empty: Wrapper,
    Icon: Wrapper,
    ListView: Wrapper,
    SizableText: Wrapper,
    Skeleton: Wrapper,
    Stack: Wrapper,
    XStack: Wrapper,
    YStack: Wrapper,
    Toast: { message: jest.fn(), error: jest.fn() },
    useClipboard: () => ({ getClipboard: async () => '', copyText: jest.fn() }),
    useMedia: () => ({ gtMd: true, md: false }),
    useSafeAreaInsets: () => ({ bottom: 0 }),
    getCurrentVisibilityState: () => true,
    onVisibilityStateChange: () => () => undefined,
    useDeferredPromise: deferred.useDeferredPromise,
    useNetInfo: () => ({ isRawInternetReachable: true }),
  };
});
jest.mock('@react-navigation/core', () => ({ useIsFocused: () => true }));
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual<typeof import('@react-navigation/native')>(
    '@react-navigation/native',
  ),
  useNavigation: () => mockScreenNavigation,
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => {
  const actual = jest.requireActual<
    typeof import('@onekeyhq/shared/src/platformEnv')
  >('@onekeyhq/shared/src/platformEnv');
  return {
    __esModule: true,
    default: { ...actual.default, isNative: false, isRuntimeBrowser: false },
  };
});
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocusedWhenEnabled: () => true,
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSwap: {
      fetchSwapNetworks: () => mockReadNetworks(),
      fetchSwapTokensByHex64Contract: async () => [],
    },
  },
}));
jest.mock('@onekeyhq/kit/src/components/ListItem', () => ({
  ListItem: () => null,
}));
jest.mock('@onekeyhq/kit/src/components/NetworkToggleGroup', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('@onekeyhq/kit/src/components/TokenListItem', () => ({
  TokenListItem: () => null,
}));
jest.mock('@onekeyhq/kit/src/components/TokenSelectorFilter', () => ({
  TokenSelectorLpTokenSwitch: () => null,
}));
jest.mock(
  '@onekeyhq/kit/src/views/Swap/components/SwapPopularTokenGroup',
  () => ({ __esModule: true, default: () => null }),
);
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({
    popStack: mockPopStack,
    push: mockPush,
    isFocused: () => true,
  }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppRoute', () => ({
  useAppRoute: () => ({
    key: 'picker-test',
    params: {
      accountId: 'external--wc--test--0',
      networkId: mockNetworkId,
      acrossNetworks: mockAcrossNetworks,
      heldTokens: mockHeldTokens,
      accountIdByNetwork: { 'evm--8453': 'external--wc--test--0' },
      externalOwner: mockOwner,
      payTokenAddresses: mockPayTokenAddresses,
      verifiedBalance: mockVerifiedBalance,
      onSelect: mockOnSelect,
    },
  }),
}));
jest.mock(
  '@onekeyhq/kit/src/views/ChainSelector/hooks/useChainSelector',
  () => ({ __esModule: true, default: () => jest.fn() }),
);
jest.mock('@onekeyhq/shared/src/modules3rdParty/fuse', () => ({
  useFuse: () => ({ search: () => [] }),
}));
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openUrlExternal: jest.fn(),
}));
jest.mock('@onekeyhq/kit/src/views/Swap/hooks/useSwapTokenRiskCheck', () => ({
  useSwapTokenRiskCheck: () => mockCheckRisk,
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  EJotaiContextStoreNames: { swap: 'swap' },
  // The phone design's phase, read by the picker since P451-P454
  useDevSettingsPersistAtom: () => [{ enabled: false }],
  useSettingsPersistAtom: () => [
    { currencyInfo: { id: mockCurrencyId, symbol: '$' } },
  ],
  useCurrencyPersistAtom: () => [{ currencyMap: mockCurrencyMap }],
  useTokenSelectorFilterPersistAtom: () => [
    { swapShowLpTokensOnly: mockShowLpTokensOnly },
    jest.fn(),
  ],
}));
jest.mock(
  '@onekeyhq/kit/src/views/Swap/components/SwapTokenContractLookupSuggestions',
  () => ({
    SwapTokenContractLookupSuggestions: ({
      suggestions,
    }: {
      suggestions: { networkId: string }[];
    }) => {
      const React = jest.requireActual<typeof import('react')>('react');
      return React.createElement(
        'div',
        { 'data-testid': 'contract-lookup' },
        suggestions.map((suggestion) => suggestion.networkId).join(','),
      );
    },
  }),
);
jest.mock('../../components/desktopHome/earnDesktopHomeCopy', () => ({
  useEarnDesktopHomeCopy: () => ({ payWith: 'Pay with' }),
}));
jest.mock('../../hooks/useEarnLayout', () => ({
  ...jest.requireActual<typeof import('../../hooks/useEarnLayout')>(
    '../../hooks/useEarnLayout',
  ),
  useIsEarnDesktopDesign: () => true,
}));
jest.mock(
  '@onekeyhq/kit/src/views/Swap/components/SwapTokenSelectorDesktop',
  () => ({
    SwapTokenSelectorDesktop: ({
      tokens,
      onSelectToken,
      tokenListEmptyComponent,
      hideNetworkColumn,
      networkListPlaceholder,
      allNetwork,
      networks,
      onSelectNetwork,
      tokenSearchValue,
      onTokenSearchChange,
    }: {
      // A search lists Fuse results, with the token under `item`
      tokens: (ISwapToken | { item: ISwapToken })[];
      onSelectToken: (token: ISwapToken | { item: ISwapToken }) => void;
      tokenListEmptyComponent?: import('react').ReactNode;
      hideNetworkColumn?: boolean;
      networkListPlaceholder?: import('react').ReactNode;
      allNetwork: { networkId: string; isAllNetworks?: boolean };
      networks: { networkId: string }[];
      onSelectNetwork: (network: { networkId: string }) => void;
      tokenSearchValue: string;
      onTokenSearchChange: (text: string) => void;
    }) => {
      const React = jest.requireActual<typeof import('react')>('react');
      return React.createElement(
        'div',
        null,
        React.createElement('input', {
          'data-testid': 'token-search',
          value: tokenSearchValue,
          onChange: (event: { target: { value: string } }) =>
            onTokenSearchChange(event.target.value),
        }),
        !hideNetworkColumn &&
          React.createElement(
            'div',
            { 'data-testid': 'network-column' },
            networkListPlaceholder ??
              (allNetwork.isAllNetworks
                ? [allNetwork, ...networks]
                : networks
              ).map((network) =>
                React.createElement(
                  'button',
                  {
                    key: network.networkId,
                    'data-testid': `network-${network.networkId}`,
                    onClick: () => onSelectNetwork(network),
                  },
                  network.networkId,
                ),
              ),
          ),
        tokens.length
          ? tokens.map((entry) => {
              const token = 'item' in entry ? entry.item : entry;
              return React.createElement(
                'button',
                {
                  key: token.contractAddress,
                  'data-testid': 'picker-token',
                  onClick: () => onSelectToken(token),
                },
                token.symbol,
              );
            })
          : tokenListEmptyComponent,
      );
    },
  }),
);
jest.mock('../EarnRouter/earnPayWithPickerData', () => {
  const network = { networkId: 'evm--1', name: 'Ethereum', symbol: 'ETH' };
  return {
    buildPayWithPickerRequestKey: ({
      networkId,
      accountAddress,
      lpToken,
      keyword,
    }: {
      networkId: string;
      accountAddress: string;
      lpToken?: boolean;
      keyword: string;
    }) => [networkId, accountAddress, String(lpToken), keyword].join('|'),
    buildPayWithPickerHeldDeFiKey: () => 'defi',
    getPayWithPickerAccountAddress: () => undefined,
    getPayWithPickerNetwork: (networkId: string) => ({ ...network, networkId }),
    isPayWithPickerLpFilterShown: () => mockLpFilterShown,
    payWithPickerHeldDeFiLists: new Map(),
    payWithPickerTokenLists: new Map(),
    readPayWithPickerAccountAddress: jest.fn(),
    readVerifiedPayWithPickerAccountAddress: (args: unknown) =>
      mockReadAddress(args),
    readPayWithPickerHeldDeFiTokens: (args: unknown) =>
      mockReadHeldDeFiTokens(args),
    readPayWithPickerNetwork: async (networkId: string) => ({
      ...network,
      networkId,
    }),
    readPayWithPickerTokens: (args: unknown) => mockReadTokens(args),
  };
});

beforeEach(() => {
  mockCurrent = true;
  mockAcrossNetworks = false;
  mockScreenName = 'picker';
  mockNetworkId = 'evm--1';
  mockLpFilterShown = false;
  mockShowLpTokensOnly = false;
  mockPayTokenAddresses = undefined;
  mockVerifiedBalance = undefined;
  mockCurrencyId = 'usd';
  mockCurrencyMap = {};
  mockListeners.clear();
  mockBlurListeners.clear();
  mockOnSelect.mockReset();
  mockPopStack.mockReset();
  mockPush.mockReset().mockImplementation(() => {
    mockScreenName = 'EarnPayWithTokenRisk';
    mockBlurListeners.forEach((listener) => listener());
  });
  mockReadAddress.mockReset().mockResolvedValue('0xaaa');
  mockReadTokens.mockReset().mockResolvedValue([mockToken]);
  mockReadNetworks.mockReset().mockResolvedValue(mockNetworks);
  mockReadHeldDeFiTokens.mockReset().mockResolvedValue([]);
  mockCheckRisk.mockReset().mockResolvedValue(false);
  mockVerifyOwner.mockReset().mockImplementation(async () => mockCurrent);
});

it('selects a token while the captured owner remains current', async () => {
  render(<EarnPayWithTokenSelectPage />);
  fireEvent.click(await screen.findByTestId('picker-token'));
  await waitFor(() => expect(mockOnSelect).toHaveBeenCalledWith(mockToken));
  expect(mockPopStack).toHaveBeenCalledTimes(1);
});

it('hides the picker and rejects a risk confirmation after owner invalidation', async () => {
  mockCheckRisk.mockResolvedValue(true);
  render(<EarnPayWithTokenSelectPage />);
  fireEvent.click(await screen.findByTestId('picker-token'));
  await waitFor(() => expect(mockPush).toHaveBeenCalledTimes(1));
  const params = mockPush.mock.calls[0]?.[1] as { onConfirm: () => void };
  act(() => {
    mockCurrent = false;
    mockListeners.forEach((listener) => listener());
  });
  expect(screen.getByTestId('earn-pay-with-owner-back')).toBeTruthy();
  await act(async () => {
    params.onConfirm();
    await Promise.resolve();
  });
  expect(mockOnSelect).not.toHaveBeenCalled();
  expect(mockPopStack).not.toHaveBeenCalled();
});

it('does not open the risk reminder when the owner changes during risk checking', async () => {
  const pending = Promise.withResolvers<boolean>();
  mockCheckRisk.mockReturnValueOnce(pending.promise);
  render(<EarnPayWithTokenSelectPage />);
  fireEvent.click(await screen.findByTestId('picker-token'));
  await waitFor(() => expect(mockCheckRisk).toHaveBeenCalledTimes(1));
  act(() => {
    mockCurrent = false;
    mockListeners.forEach((listener) => listener());
  });
  await act(async () => {
    pending.resolve(true);
    await pending.promise;
  });
  expect(mockPush).not.toHaveBeenCalled();
  expect(mockOnSelect).not.toHaveBeenCalled();
});

it('accepts a risk confirmation while that reminder remains focused', async () => {
  mockCheckRisk.mockResolvedValue(true);
  render(<EarnPayWithTokenSelectPage />);
  fireEvent.click(await screen.findByTestId('picker-token'));
  await waitFor(() => expect(mockPush).toHaveBeenCalledTimes(1));
  const params = mockPush.mock.calls[0]?.[1] as { onConfirm: () => void };
  await act(async () => {
    params.onConfirm();
    await Promise.resolve();
  });
  expect(mockOnSelect).toHaveBeenCalledWith(mockToken);
});

it('does not commit a risk confirmation if the reminder closes during verification', async () => {
  mockCheckRisk.mockResolvedValue(true);
  render(<EarnPayWithTokenSelectPage />);
  fireEvent.click(await screen.findByTestId('picker-token'));
  await waitFor(() => expect(mockPush).toHaveBeenCalledTimes(1));
  const params = mockPush.mock.calls[0]?.[1] as { onConfirm: () => void };
  const pending = Promise.withResolvers<boolean>();
  mockVerifyOwner.mockReturnValueOnce(pending.promise);
  act(() => params.onConfirm());
  mockScreenName = 'picker';
  await act(async () => {
    pending.resolve(true);
    await pending.promise;
  });
  expect(mockOnSelect).not.toHaveBeenCalled();
  expect(mockPopStack).not.toHaveBeenCalled();
});

it('does not commit a token after focus leaves and returns during verification', async () => {
  const pending = Promise.withResolvers<boolean>();
  render(<EarnPayWithTokenSelectPage />);
  const token = await screen.findByTestId('picker-token');
  mockVerifyOwner.mockClear().mockReturnValueOnce(pending.promise);
  fireEvent.click(token);
  act(() => {
    mockScreenName = 'other';
    mockBlurListeners.forEach((listener) => listener());
    mockScreenName = 'picker';
  });
  await act(async () => {
    pending.resolve(true);
    await pending.promise;
  });
  expect(mockOnSelect).not.toHaveBeenCalled();
});

it('commits only once when a token is pressed twice during owner verification', async () => {
  const pending = Promise.withResolvers<boolean>();
  render(<EarnPayWithTokenSelectPage />);
  const token = await screen.findByTestId('picker-token');
  mockVerifyOwner.mockClear().mockReturnValueOnce(pending.promise);
  fireEvent.click(token);
  fireEvent.click(token);
  expect(mockVerifyOwner).toHaveBeenCalledTimes(1);
  await act(async () => {
    pending.resolve(true);
    await pending.promise;
  });
  await waitFor(() => expect(mockOnSelect).toHaveBeenCalledTimes(1));
  expect(mockPopStack).toHaveBeenCalledTimes(1);
});

it('does not commit after the picker unmounts during owner verification', async () => {
  const pending = Promise.withResolvers<boolean>();
  const view = render(<EarnPayWithTokenSelectPage />);
  const token = await screen.findByTestId('picker-token');
  mockVerifyOwner.mockClear().mockReturnValueOnce(pending.promise);
  fireEvent.click(token);
  view.unmount();
  await act(async () => {
    pending.resolve(true);
    await pending.promise;
  });
  expect(mockOnSelect).not.toHaveBeenCalled();
  expect(mockPopStack).not.toHaveBeenCalled();
});

it('retries an unavailable network address', async () => {
  mockReadAddress
    .mockResolvedValueOnce(undefined)
    .mockResolvedValueOnce('0xaaa');
  render(<EarnPayWithTokenSelectPage />);
  fireEvent.click(await screen.findByTestId('earn-pay-with-address-retry'));
  await waitFor(() => expect(mockReadAddress).toHaveBeenCalledTimes(2));
  expect(await screen.findByTestId('picker-token')).toBeTruthy();
});

it('reserves the network column before the directory arrives without replacing the search input', async () => {
  mockAcrossNetworks = true;
  const directory = Promise.withResolvers<ISwapNetwork[]>();
  mockReadNetworks.mockReturnValueOnce(directory.promise);
  render(<EarnPayWithTokenSelectPage />);
  const input = screen.getByTestId('token-search');
  const column = screen.getByTestId('network-column');
  expect(screen.queryByTestId('network-evm--8453')).toBeNull();
  expect(await screen.findByTestId('picker-token')).toBeTruthy();
  await act(async () => {
    directory.resolve(mockNetworks);
    await directory.promise;
  });
  expect(await screen.findByTestId('network-evm--8453')).toBeTruthy();
  expect(screen.getByTestId('network-column')).toBe(column);
  expect(screen.getByTestId('token-search')).toBe(input);
});

it('keeps the column in place when the directory fails and retries in that column', async () => {
  mockAcrossNetworks = true;
  mockReadNetworks.mockResolvedValueOnce([]);
  render(<EarnPayWithTokenSelectPage />);
  const column = screen.getByTestId('network-column');
  fireEvent.click(await screen.findByTestId('earn-pay-with-networks-retry'));
  expect(await screen.findByTestId('network-evm--8453')).toBeTruthy();
  expect(screen.getByTestId('network-column')).toBe(column);
  expect(mockReadNetworks).toHaveBeenCalledTimes(2);
});

it('keeps the across-networks width for the risk reminder of the wide picker', async () => {
  mockAcrossNetworks = true;
  mockCheckRisk.mockResolvedValue(true);
  render(<EarnPayWithTokenSelectPage />);
  fireEvent.click(await screen.findByTestId('network-evm--8453'));
  fireEvent.click(await screen.findByTestId('picker-token'));
  await waitFor(() => expect(mockPush).toHaveBeenCalledTimes(1));
  expect(mockPush.mock.calls[0]?.[1]).toEqual(
    expect.objectContaining({ wideDesktopPicker: true }),
  );
});

it('keeps network selection available when one network address fails', async () => {
  mockAcrossNetworks = true;
  mockReadAddress.mockImplementation(async (args: unknown) => {
    const { networkId } = args as { networkId: string };
    return networkId === 'evm--1' ? undefined : '0xbbb';
  });
  render(<EarnPayWithTokenSelectPage />);
  expect(await screen.findByTestId('earn-pay-with-address-retry')).toBeTruthy();
  fireEvent.click(await screen.findByTestId('network-evm--8453'));
  expect(await screen.findByTestId('picker-token')).toBeTruthy();
});

it('clears old rows during debounce and waits for the new search before allowing selection', async () => {
  mockReadTokens.mockImplementation(async (params) => {
    const { keyword } = params as { keyword: string };
    return [{ ...mockToken, symbol: keyword || 'USDC' }];
  });
  render(<EarnPayWithTokenSelectPage />);
  const input = await screen.findByTestId('token-search');
  fireEvent.change(input, { target: { value: 'AAVE' } });
  expect(await screen.findByText('AAVE')).toBeTruthy();
  fireEvent.change(input, { target: { value: 'LINK' } });
  expect(screen.queryByTestId('picker-token')).toBeNull();
  expect(mockReadTokens).not.toHaveBeenCalledWith(
    expect.objectContaining({ keyword: 'LINK' }),
  );
  expect(await screen.findByText('LINK')).toBeTruthy();
  expect(screen.queryByText('AAVE')).toBeNull();
});

it('searches all payable networks without sending an account and binds the result to its payer', async () => {
  mockAcrossNetworks = true;
  const link = { ...mockToken, networkId: 'evm--8453', symbol: 'LINK' };
  mockReadTokens.mockImplementation(async (params) =>
    (params as { keyword: string }).keyword === 'LINK'
      ? [link, { ...link, networkId: 'evm--56' }]
      : [],
  );
  render(<EarnPayWithTokenSelectPage />);
  fireEvent.click(await screen.findByTestId('network-onekeyall--0'));
  fireEvent.change(screen.getByTestId('token-search'), {
    target: { value: 'LINK' },
  });
  const row = await screen.findByText('LINK');
  expect(mockReadTokens).toHaveBeenCalledWith(
    expect.objectContaining({
      networkId: 'onekeyall--0',
      keyword: 'LINK',
      accountAddress: '',
      accountId: '',
    }),
  );
  fireEvent.click(row);
  await waitFor(() =>
    expect(mockOnSelect).toHaveBeenCalledWith(
      expect.objectContaining({
        ...link,
        payWithAccountId: 'external--wc--test--0',
      }),
    ),
  );
});

describe('search text that is 32-byte hex', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });
  // secp256k1 private key 1: as text it has the form of an Aptos token contract.
  const contract = `0x${'0'.repeat(63)}1`;
  const popular = swapPopularTokens['aptos--1'].find(
    (item) => !item.isNative && /^0x[0-9a-f]{64}$/.test(item.contractAddress),
  );

  async function search(text: string) {
    mockNetworkId = 'aptos--1';
    mockReadTokens.mockResolvedValue([]);
    render(<EarnPayWithTokenSelectPage />);
    fireEvent.change(await screen.findByTestId('token-search'), {
      target: { value: text },
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(500);
    });
  }

  it('suggests a lookup on the network for a contract no token has', async () => {
    await search(contract);
    expect((await screen.findByTestId('contract-lookup')).textContent).toBe(
      'aptos--1',
    );
  });

  it('shows a popular token with that contract', async () => {
    await search(popular?.contractAddress ?? '');
    expect(popular).toBeDefined();
    expect(await screen.findByTestId('picker-token')).toBeTruthy();
    expect(screen.queryByTestId('contract-lookup')).toBeNull();
  });

  describe('with the DeFi tokens switch on', () => {
    beforeEach(() => {
      mockLpFilterShown = true;
      mockShowLpTokensOnly = true;
    });

    it('suggests no lookup', async () => {
      await search(contract);
      expect(screen.queryByTestId('contract-lookup')).toBeNull();
      expect(screen.queryByTestId('picker-token')).toBeNull();
    });

    it('shows no popular token', async () => {
      await search(popular?.contractAddress ?? '');
      expect(screen.queryByTestId('picker-token')).toBeNull();
      expect(screen.queryByTestId('contract-lookup')).toBeNull();
    });
  });

  describe('with the DeFi tokens switch off', () => {
    const otherContract = `0x${'0'.repeat(63)}2`;
    const heldDeFi: ISwapToken = {
      networkId: 'aptos--1',
      contractAddress: contract,
      symbol: 'DEFI',
      decimals: 8,
      price: '1',
      balanceParsed: '3',
    };

    beforeEach(() => {
      mockLpFilterShown = true;
      mockReadHeldDeFiTokens.mockResolvedValue([heldDeFi]);
    });

    it('shows a DeFi token the wallet holds that Pay with offers', async () => {
      mockPayTokenAddresses = [contract];
      await search(contract);
      expect((await screen.findByTestId('picker-token')).textContent).toBe(
        'DEFI',
      );
      expect(screen.queryByTestId('contract-lookup')).toBeNull();
    });

    it('shows no DeFi token the wallet holds that Pay with does not offer', async () => {
      mockPayTokenAddresses = [otherContract];
      await search(contract);
      expect((await screen.findByTestId('contract-lookup')).textContent).toBe(
        'aptos--1',
      );
      expect(mockReadHeldDeFiTokens).toHaveBeenCalled();
      expect(screen.queryByTestId('picker-token')).toBeNull();
    });
  });

  describe('when the DeFi tokens switch changes during the search', () => {
    const held: ISwapToken = {
      networkId: 'aptos--1',
      contractAddress: contract,
      symbol: 'HELD',
      decimals: 8,
      price: '1',
      balanceParsed: '3',
    };
    const askedKeywords = () =>
      mockReadTokens.mock.calls.map(
        ([request]) => (request as { keyword: string }).keyword,
      );

    async function searchWithList(
      listFor: (lpToken?: boolean) => Promise<ISwapToken[]>,
    ) {
      mockNetworkId = 'aptos--1';
      mockLpFilterShown = true;
      mockReadTokens.mockImplementation(async (request) => {
        const { keyword, lpToken } = request as {
          keyword: string;
          lpToken?: boolean;
        };
        // The background answers search text that is 32-byte hex with nothing
        return keyword ? [] : listFor(lpToken);
      });
      const view = render(<EarnPayWithTokenSelectPage />);
      fireEvent.change(await screen.findByTestId('token-search'), {
        target: { value: contract },
      });
      await act(async () => {
        await jest.advanceTimersByTimeAsync(500);
      });
      return view;
    }

    it('shows a DeFi token the wallet holds once the switch is on', async () => {
      const view = await searchWithList(async (lpToken) =>
        lpToken ? [held] : [],
      );
      expect((await screen.findByTestId('contract-lookup')).textContent).toBe(
        'aptos--1',
      );

      mockShowLpTokensOnly = true;
      view.rerender(<EarnPayWithTokenSelectPage />);

      expect((await screen.findByTestId('picker-token')).textContent).toBe(
        'HELD',
      );
      expect(screen.queryByTestId('contract-lookup')).toBeNull();
      expect(askedKeywords()).not.toContain(contract);
    });

    it('waits for the list without the text before it suggests a lookup', async () => {
      mockShowLpTokensOnly = true;
      const list = Promise.withResolvers<ISwapToken[]>();
      const view = await searchWithList(async (lpToken) =>
        lpToken ? [] : list.promise,
      );
      expect(screen.queryByTestId('picker-token')).toBeNull();

      mockShowLpTokensOnly = false;
      view.rerender(<EarnPayWithTokenSelectPage />);
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(screen.queryByTestId('contract-lookup')).toBeNull();

      await act(async () => {
        list.resolve([held]);
        await list.promise;
      });
      expect((await screen.findByTestId('picker-token')).textContent).toBe(
        'HELD',
      );
      expect(screen.queryByTestId('contract-lookup')).toBeNull();
      expect(askedKeywords()).not.toContain(contract);
    });
  });

  it('applies verifiedBalance with empty address only to the native token on the deposit network', async () => {
    mockVerifiedBalance = { address: '', amount: '0.75' };
    const nativeEth: ISwapToken = {
      networkId: 'evm--1',
      contractAddress: '',
      isNative: true,
      symbol: 'ETH',
      decimals: 18,
      price: '2000',
      balanceParsed: '0.1',
      fiatValue: '200',
    };
    const emptyContractErc20: ISwapToken = {
      networkId: 'evm--1',
      contractAddress: '',
      isNative: false,
      symbol: 'BAD',
      decimals: 18,
      price: '10',
      balanceParsed: '5',
      fiatValue: '50',
    };
    mockReadTokens.mockResolvedValue([
      nativeEth,
      mockToken,
      emptyContractErc20,
    ]);
    mockVerifyOwner.mockResolvedValue(true);

    render(<EarnPayWithTokenSelectPage />);
    const buttons = await screen.findAllByTestId('picker-token');
    expect(buttons.map((item) => item.textContent)).toEqual([
      'ETH',
      'USDC',
      'BAD',
    ]);

    fireEvent.click(buttons[0]);
    await waitFor(() =>
      expect(mockOnSelect).toHaveBeenCalledWith(
        expect.objectContaining({
          symbol: 'ETH',
          balanceParsed: '0.75',
          fiatValue: '1500',
        }),
      ),
    );

    mockOnSelect.mockClear();
    fireEvent.click(buttons[2]);
    await waitFor(() =>
      expect(mockOnSelect).toHaveBeenCalledWith(
        expect.objectContaining({
          symbol: 'BAD',
          balanceParsed: '5',
          fiatValue: '50',
        }),
      ),
    );
  });

  it('preserves non-USD converted fiatValue when re-applying verifiedBalance on already-converted rows', async () => {
    mockVerifiedBalance = { address: '', amount: '0.75' };
    mockCurrencyId = 'cny';
    mockCurrencyMap = { usd: { value: '1' }, cny: { value: '7' } };
    const convertedNativeEth: ISwapToken = {
      networkId: 'evm--1',
      contractAddress: '',
      isNative: true,
      symbol: 'ETH',
      decimals: 18,
      price: '2000',
      balanceParsed: '0.1',
      fiatValue: '1400',
      currency: 'cny',
    };
    mockReadTokens.mockResolvedValue([convertedNativeEth]);
    mockVerifyOwner.mockResolvedValue(true);

    render(<EarnPayWithTokenSelectPage />);
    const button = await screen.findByTestId('picker-token');
    fireEvent.click(button);
    await waitFor(() =>
      expect(mockOnSelect).toHaveBeenCalledWith(
        expect.objectContaining({
          symbol: 'ETH',
          balanceParsed: '0.75',
          fiatValue: '10500',
          currency: 'cny',
        }),
      ),
    );
  });
});
