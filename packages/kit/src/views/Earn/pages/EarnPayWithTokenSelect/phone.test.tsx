/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import EarnPayWithTokenSelectPage from '.';

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';

import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import {
  ArbitrumUSDC,
  ArbitrumUSDai,
} from '@onekeyhq/shared/src/consts/addresses';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type {
  EModalStakingRoutes,
  IModalStakingParamList,
} from '@onekeyhq/shared/src/routes';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

// The phone design's selector states (P451-P454), the desktop design kept,
// and the phone's old picker while the Earn sheet's phase is off

type IPickerParams =
  IModalStakingParamList[EModalStakingRoutes.EarnPayWithTokenSelect];
type IMockTokenRequest = { keyword: string; networkId: string };
type IMockDevSettings = {
  enabled: boolean;
  settings?: { earnPhonePhases?: { earnSheet?: boolean } };
};
type IMockSearchBarOptions = {
  placeholder?: string;
  searchBarInputValue?: string;
  onChangeText?: (event: { nativeEvent: { text: string } }) => void;
  addOns?: { iconName: string; onPress?: () => void }[];
};
type IMockMenuItem = {
  label: string;
  onPress?: (close: () => void) => unknown;
};

let mockIsDesktop = false;
let mockLpOnly = false;
let mockDevSettings: IMockDevSettings = { enabled: false };
let mockClipboardText = '';
let mockRouteParams: IPickerParams;
const mockOnSelect = jest.fn();
const mockPopular = jest.fn<
  void,
  [
    {
      tokens: ISwapToken[];
      onSelectToken: (token: ISwapToken) => Promise<void>;
    },
  ]
>();
const mockRiskCheck = jest.fn<Promise<boolean>, [ISwapToken]>();
const mockCopyText = jest.fn();
const mockOpenTokenDetailsUrl = jest.fn<Promise<void>, [unknown]>();
const mockCloseMenu = jest.fn();
const mockRunAfterClose = jest.fn(
  async (close: () => void, callback: () => unknown, _options?: unknown) => {
    close();
    return callback();
  },
);
const mockReadTokens = jest.fn<Promise<ISwapToken[]>, [IMockTokenRequest]>();
const mockScreenNavigation = {
  isFocused: () => true,
  addListener: () => () => undefined,
  getState: () => ({ index: 0, routes: [{ name: 'picker' }] }),
};

const mockUsdc: ISwapToken = {
  networkId: 'evm--1',
  contractAddress: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
  symbol: 'USDC',
  name: 'USD Coin',
  decimals: 6,
  price: '1',
  balanceParsed: '184.766',
  fiatValue: '184.65',
};
const mockUsdt: ISwapToken = {
  networkId: 'evm--1',
  contractAddress: '0xdac17f958d2ee523a2206206994597c13d831ec7',
  symbol: 'USDT',
  name: 'Tether USD',
  decimals: 6,
  price: '1',
  balanceParsed: '3.5437',
  fiatValue: '3.54',
};
const mockEth: ISwapToken = {
  networkId: 'evm--1',
  contractAddress: '',
  isNative: true,
  symbol: 'ETH',
  name: 'Ethereum',
  decimals: 18,
  price: '3000',
  balanceParsed: '0.1',
  fiatValue: '300',
};
const UNKNOWN_ADDRESS = '0x1234567890abcdef1234567890abcdef12345678';
const SEARCH_RESULTS: Record<string, ISwapToken[]> = {
  us: [mockUsdc, mockUsdt],
};

const pickerParams = (acrossNetworks: boolean): IPickerParams => ({
  accountId: 'hd-1--0',
  networkId: 'evm--1',
  acrossNetworks,
  selectedToken: {
    address: mockUsdc.contractAddress,
    isNative: false,
    networkId: 'evm--1',
  },
  heldTokens: [{ ...mockUsdc, networkId: 'evm--8453' }],
  accountIdByNetwork: { 'evm--8453': 'hd-1--0' },
  onSelect: mockOnSelect,
});

jest.mock('@onekeyhq/components', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const deferred = jest.requireActual<
    typeof import('../../../../../../components/src/hooks/useDeferredPromise')
  >('../../../../../../components/src/hooks/useDeferredPromise');
  const Wrapper = ({
    children,
    testID,
  }: {
    children?: ReactNode;
    testID?: string;
  }) => React.createElement('div', { 'data-testid': testID }, children);
  const Header = ({
    headerSearchBarOptions,
  }: {
    headerSearchBarOptions?: IMockSearchBarOptions;
  }) =>
    headerSearchBarOptions
      ? React.createElement(
          'div',
          null,
          React.createElement('input', {
            'data-testid': 'picker-search',
            placeholder: headerSearchBarOptions.placeholder,
            value: headerSearchBarOptions.searchBarInputValue ?? '',
            onChange: (event: { target: { value: string } }) =>
              headerSearchBarOptions.onChangeText?.({
                nativeEvent: { text: event.target.value },
              }),
          }),
          headerSearchBarOptions.addOns?.map((addOn) =>
            React.createElement('button', {
              key: addOn.iconName,
              'data-testid': `search-addon-${addOn.iconName}`,
              onClick: addOn.onPress,
            }),
          ),
        )
      : null;
  const Page = Object.assign(Wrapper, { Header, Body: Wrapper });
  return {
    Page,
    Button: ({
      children,
      onPress,
      testID,
    }: {
      children?: ReactNode;
      onPress?: () => void;
      testID?: string;
    }) =>
      React.createElement(
        'button',
        { onClick: onPress, 'data-testid': testID },
        children,
      ),
    // The trigger, then the menu's items as buttons that pass the menu's
    // close to their onPress, as the real list does
    ActionList: ({
      renderTrigger,
      items,
      disabled,
    }: {
      renderTrigger?: ReactNode;
      items?: IMockMenuItem[];
      disabled?: boolean;
    }) =>
      React.createElement(
        'div',
        {
          'data-testid': 'token-menu',
          'data-disabled': String(Boolean(disabled)),
        },
        renderTrigger,
        items?.map((item) =>
          React.createElement(
            'button',
            {
              key: item.label,
              onClick: () => void item.onPress?.(mockCloseMenu),
            },
            item.label,
          ),
        ),
      ),
    Notice: Wrapper,
    Divider: () => React.createElement('hr', { 'data-testid': 'divider' }),
    Empty: ({ title }: { title?: string }) =>
      React.createElement('div', { 'data-testid': 'legacy-empty' }, title),
    Icon: ({ name }: { name: string }) =>
      React.createElement('i', { 'data-testid': `icon-${name}` }),
    ListView: ({
      data,
      renderItem,
      ListHeaderComponent,
      ListEmptyComponent,
    }: {
      data: unknown[];
      renderItem: (info: { item: unknown; index: number }) => ReactNode;
      ListHeaderComponent?: ReactNode;
      ListEmptyComponent?: ReactNode;
    }) =>
      React.createElement(
        'div',
        { 'data-testid': 'token-list' },
        ListHeaderComponent ?? null,
        data.length
          ? data.map((item, index) =>
              React.createElement(
                React.Fragment,
                { key: index },
                renderItem({ item, index }),
              ),
            )
          : (ListEmptyComponent ?? null),
      ),
    SizableText: ({ children }: { children?: ReactNode }) =>
      React.createElement('span', null, children),
    Skeleton: Wrapper,
    Stack: ({ children, w }: { children?: ReactNode; w?: string }) =>
      React.createElement('div', { 'data-w': w }, children),
    XStack: Wrapper,
    YStack: Wrapper,
    Toast: { message: jest.fn(), error: jest.fn() },
    runAfterActionListClose: (
      close: () => void,
      callback: () => unknown,
      options?: unknown,
    ) => mockRunAfterClose(close, callback, options),
    useClipboard: () => ({
      getClipboard: async () => mockClipboardText,
      copyText: mockCopyText,
    }),
    useMedia: () => ({ gtMd: false, md: true }),
    useSafeAreaInsets: () => ({ bottom: 0 }),
    useTheme: () => new Proxy({}, { get: () => ({ val: '#777777' }) }),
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
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }, values?: Record<string, string>) =>
      values ? `${id} ${JSON.stringify(values)}` : id,
  }),
}));
// A plain object, so a test can be on native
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
      fetchSwapNetworks: async () => [
        { networkId: 'evm--1', name: 'Ethereum', supportCrossChainSwap: true },
        { networkId: 'evm--8453', name: 'Base', supportCrossChainSwap: true },
      ],
    },
  },
}));
jest.mock('@onekeyhq/kit/src/utils/explorerUtils', () => ({
  openTokenDetailsUrl: (params: unknown) => mockOpenTokenDetailsUrl(params),
}));
jest.mock('@onekeyhq/kit/src/components/ListItem', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    ListItem: Object.assign(() => null, {
      IconButton: ({
        testID,
        p,
        m,
        'aria-label': ariaLabel,
      }: {
        testID?: string;
        p?: string;
        m?: string;
        'aria-label'?: string;
      }) =>
        React.createElement('button', {
          'data-testid': testID ?? 'list-item-icon-button',
          'data-p': p,
          'data-m': m,
          'aria-label': ariaLabel,
        }),
    }),
  };
});
jest.mock('@onekeyhq/kit/src/components/NetworkToggleGroup', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    __esModule: true,
    default: ({
      networks,
      onSelectNetwork,
    }: {
      networks: { networkId: string }[];
      onSelectNetwork: (network: { networkId: string }) => void;
    }) =>
      React.createElement(
        'div',
        null,
        networks.map((network) =>
          React.createElement('button', {
            key: network.networkId,
            'data-testid': `network-${network.networkId}`,
            onClick: () => onSelectNetwork(network),
          }),
        ),
      ),
  };
});
jest.mock('@onekeyhq/kit/src/components/TokenListItem', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    TokenListItem: ({
      tokenSymbol,
      tokenName,
      isSearch,
      tokenContrastAddress,
      moreComponent,
      pr,
    }: {
      tokenSymbol?: string;
      tokenName?: string;
      isSearch?: boolean;
      tokenContrastAddress?: string;
      moreComponent?: ReactNode;
      pr?: string;
    }) =>
      React.createElement(
        'div',
        {
          'data-testid': `token-row-${tokenSymbol ?? ''}`,
          'data-search': String(Boolean(isSearch)),
          'data-contract': tokenContrastAddress ?? '',
          'data-pr': pr ?? '',
        },
        React.createElement('span', null, tokenName),
        moreComponent,
      ),
  };
});
jest.mock('@onekeyhq/kit/src/components/TokenSelectorFilter', () => ({
  TokenSelectorLpTokenSwitch: () => null,
}));
jest.mock(
  '@onekeyhq/kit/src/views/Swap/components/SwapPopularTokenGroup',
  () => ({
    __esModule: true,
    default: (props: Parameters<typeof mockPopular>[0]) => {
      mockPopular(props);
      return null;
    },
  }),
);
// Exercise the real Swap row adapter. Only the platform list and the
// surrounding network column are replaced in this jsdom test.
jest.mock('@onekeyfe/react-native-native-list', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    NativeList: ({
      snapshot,
      listEmpty,
    }: {
      snapshot: import('@onekeyfe/react-native-native-list').NativeListSnapshot;
      listEmpty?: ReactNode;
    }) => {
      const rows = snapshot.rows.flatMap((row) => {
        if (row.type !== 'identity') return [];
        const menu = row.trailing?.find(
          (item) => item.kind === 'icon' && item.actionKey === 'menu',
        );
        return [
          React.createElement(
            'div',
            {
              key: row.key,
              'data-testid': `token-row-${row.title}`,
              'data-contract': row.tertiary ?? '',
              'data-search': String(Boolean(row.tertiary)),
              'data-height': row.height,
            },
            row.subtitle,
            menu?.kind === 'icon'
              ? React.createElement('button', {
                  'data-testid': 'token-menu',
                  'data-disabled': String(Boolean(menu.disabled)),
                })
              : null,
          ),
        ];
      });
      return rows.length ? rows : listEmpty;
    },
  };
});
jest.mock(
  '@onekeyhq/kit/src/views/Swap/components/SwapTokenSelectorDesktop',
  () => {
    const React = jest.requireActual<typeof import('react')>('react');
    const { SwapTokenSelectorNativeList } = jest.requireActual<
      typeof import('../../../Swap/components/SwapTokenSelectorDesktop/SwapTokenSelectorNativeList')
    >(
      '../../../Swap/components/SwapTokenSelectorDesktop/SwapTokenSelectorNativeList',
    );
    return {
      SwapTokenSelectorDesktop: (
        props: React.ComponentProps<
          typeof import('../../../Swap/components/SwapTokenSelectorDesktop').SwapTokenSelectorDesktop
        >,
      ) =>
        React.createElement(
          'div',
          null,
          React.createElement('input', {
            'data-testid': 'picker-search',
            value: props.tokenSearchValue,
            onChange: (event: { target: { value: string } }) =>
              props.onTokenSearchChange(event.target.value),
          }),
          React.createElement(SwapTokenSelectorNativeList, {
            ...props,
            desktop: true,
          }),
        ),
    };
  },
);
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ popStack: jest.fn(), push: jest.fn() }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppRoute', () => ({
  useAppRoute: () => ({ key: 'picker-phone-test', params: mockRouteParams }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useDebounce', () => ({
  useDebounce: (value: string) => value,
}));
jest.mock(
  '@onekeyhq/kit/src/views/ChainSelector/hooks/useChainSelector',
  () => ({ __esModule: true, default: () => jest.fn() }),
);
jest.mock('@onekeyhq/shared/src/modules3rdParty/fuse', () => ({
  useFuse: () => ({ search: () => [] }),
}));
jest.mock('@onekeyhq/kit/src/views/Swap/hooks/useSwapTokenRiskCheck', () => ({
  useSwapTokenRiskCheck: () => mockRiskCheck,
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  EJotaiContextStoreNames: { swap: 'swap' },
  useDevSettingsPersistAtom: () => [mockDevSettings],
  useSettingsPersistAtom: () => [{ currencyInfo: { id: 'usd', symbol: '$' } }],
  useCurrencyPersistAtom: () => [{ currencyMap: {} }],
  useTokenSelectorFilterPersistAtom: () => [
    { swapShowLpTokensOnly: mockLpOnly },
    jest.fn(),
  ],
}));
jest.mock('../../components/desktopHome/earnDesktopHomeCopy', () => ({
  useEarnDesktopHomeCopy: () => ({ payWith: 'Pay with' }),
}));
jest.mock('../../hooks/useEarnLayout', () => ({
  ...jest.requireActual<typeof import('../../hooks/useEarnLayout')>(
    '../../hooks/useEarnLayout',
  ),
  useIsEarnDesktopDesign: () => mockIsDesktop,
}));
jest.mock('../EarnRouter/earnPayWithPickerData', () => {
  const networkOf = (networkId: string) => ({
    networkId,
    name: networkId === 'evm--8453' ? 'Base' : 'Ethereum',
    symbol: 'ETH',
  });
  return {
    buildPayWithPickerRequestKey: ({ networkId, keyword }: IMockTokenRequest) =>
      `${networkId}|${keyword}`,
    buildPayWithPickerHeldDeFiKey: () => 'defi',
    getPayWithPickerAccountAddress: () => '0xaaa',
    getPayWithPickerNetwork: networkOf,
    isPayWithPickerLpFilterShown: () => mockLpOnly,
    payWithPickerHeldDeFiLists: new Map(),
    payWithPickerTokenLists: new Map(),
    readPayWithPickerAccountAddress: async () => '0xaaa',
    readVerifiedPayWithPickerAccountAddress: async () => '0xaaa',
    readPayWithPickerHeldDeFiTokens: async () => [],
    readPayWithPickerNetwork: async (networkId: string) => networkOf(networkId),
    readPayWithPickerTokens: (request: IMockTokenRequest) =>
      mockReadTokens(request),
  };
});

beforeEach(() => {
  mockIsDesktop = false;
  mockLpOnly = false;
  mockDevSettings = { enabled: false };
  mockClipboardText = '';
  mockRouteParams = pickerParams(false);
  mockOnSelect.mockReset();
  mockPopular.mockReset();
  mockRiskCheck.mockReset().mockResolvedValue(false);
  platformEnv.isNative = false;
  mockCopyText.mockReset();
  mockOpenTokenDetailsUrl.mockReset().mockResolvedValue(undefined);
  mockCloseMenu.mockReset();
  mockRunAfterClose.mockClear();
  mockReadTokens
    .mockReset()
    .mockImplementation(async ({ keyword }) =>
      keyword ? (SEARCH_RESULTS[keyword] ?? []) : [mockUsdc, mockEth],
    );
});

afterAll(() => {
  platformEnv.isNative = false;
});

const search = (text: string) => {
  fireEvent.change(screen.getByTestId('picker-search'), {
    target: { value: text },
  });
};

describe('phone design (P451-P454)', () => {
  beforeEach(() => {
    mockDevSettings = {
      enabled: true,
      settings: { earnPhonePhases: { earnSheet: true } },
    };
  });

  it('opens the token menu from a 44 pt dots button on a token with one contract (P451)', async () => {
    render(<EarnPayWithTokenSelectPage />);
    const row = await screen.findByTestId('token-row-USDC');
    const trigger = within(row).getByTestId('earn-pay-with-token-menu');
    // 10 px around the 24 px icon, with no negative margin: a real 44 pt
    // square that stays inside the row
    expect(trigger.getAttribute('data-p')).toBe('$2.5');
    expect(trigger.getAttribute('data-m')).toBe('$0');
    expect(trigger.getAttribute('aria-label')).toBe(ETranslations.more_options);
    expect(row.getAttribute('data-pr')).toBe('$0.5');

    fireEvent.click(
      within(row).getByText(ETranslations.global_copy_token_contract),
    );
    expect(mockCopyText).toHaveBeenCalledWith(mockUsdc.contractAddress);

    fireEvent.click(
      within(row).getByText(ETranslations.swap_token_selector_contract_info),
    );
    await waitFor(() =>
      expect(mockOpenTokenDetailsUrl).toHaveBeenCalledWith({
        networkId: 'evm--1',
        tokenAddress: mockUsdc.contractAddress,
        openInExternal: true,
      }),
    );
    // Off native the link opens at once
    expect(mockRunAfterClose).not.toHaveBeenCalled();
  });

  it('gives a token with no contract no menu, its place kept so the figures line up (P451)', async () => {
    render(<EarnPayWithTokenSelectPage />);
    const row = await screen.findByTestId('token-row-ETH');
    expect(within(row).queryByTestId('token-menu')).toBeNull();
    expect(within(row).queryByTestId('earn-pay-with-token-menu')).toBeNull();
    expect(row.querySelector('[data-w="$11"]')).not.toBeNull();
  });

  it('checks the picked row only, with no room kept for the check on the others', async () => {
    render(<EarnPayWithTokenSelectPage />);
    const picked = await screen.findByTestId('token-row-USDC');
    const other = screen.getByTestId('token-row-ETH');
    expect(within(picked).getByTestId('icon-CheckLargeOutline')).toBeTruthy();
    expect(within(other).queryByTestId('icon-CheckLargeOutline')).toBeNull();
    expect(other.querySelector('[data-w="$5"]')).toBeNull();
  });

  it('opens the explorer on native once the menu has closed (P451)', async () => {
    platformEnv.isNative = true;
    const order: string[] = [];
    mockCloseMenu.mockImplementation(() => order.push('close'));
    mockOpenTokenDetailsUrl.mockImplementation(async () => {
      order.push('open');
    });
    render(<EarnPayWithTokenSelectPage />);
    const row = await screen.findByTestId('token-row-USDC');
    fireEvent.click(
      within(row).getByText(ETranslations.swap_token_selector_contract_info),
    );
    await waitFor(() => expect(order).toEqual(['close', 'open']));
    expect(mockRunAfterClose).toHaveBeenCalledWith(
      mockCloseMenu,
      expect.any(Function),
      { waitForAnimation: false },
    );
  });

  it("shows search results in the list's own rows (P452)", async () => {
    render(<EarnPayWithTokenSelectPage />);
    await screen.findByTestId('token-row-USDC');
    search('us');
    const row = await screen.findByTestId('token-row-USDT');
    expect(row.getAttribute('data-search')).toBe('false');
    expect(row.getAttribute('data-contract')).toBe('');
    expect(within(row).getByText('Tether USD')).toBeTruthy();
    expect(within(row).getByTestId('earn-pay-with-token-menu')).toBeTruthy();
    // The frame stays as drawn: the line under the network row, and the
    // word every selector's search shows
    expect(screen.getByTestId('divider')).toBeTruthy();
    expect(
      screen.getByTestId('picker-search').getAttribute('placeholder'),
    ).toBe(ETranslations.global_search);
  });

  it('says no tokens were found, in one line under a search icon (P453)', async () => {
    render(<EarnPayWithTokenSelectPage />);
    await screen.findByTestId('token-row-USDC');
    search('zzq');
    const empty = await screen.findByTestId('earn-pay-with-search-empty');
    expect(within(empty).getByTestId('icon-SearchOutline')).toBeTruthy();
    expect(empty.textContent).toBe(ETranslations.empty_no_tokens_found);
    expect(screen.queryByTestId('legacy-empty')).toBeNull();
    expect(screen.getByTestId('divider')).toBeTruthy();
  });

  it('names the network a pasted unknown address was looked for on (P454)', async () => {
    mockClipboardText = `  ${UNKNOWN_ADDRESS}  `;
    render(<EarnPayWithTokenSelectPage />);
    await screen.findByTestId('token-row-USDC');
    await act(async () => {
      fireEvent.click(screen.getByTestId('search-addon-ClipboardOutline'));
    });
    await waitFor(() =>
      expect(
        (screen.getByTestId('picker-search') as HTMLInputElement).value,
      ).toBe(UNKNOWN_ADDRESS),
    );
    const empty = await screen.findByTestId('earn-pay-with-search-empty');
    expect(within(empty).getByTestId('icon-SearchOutline')).toBeTruthy();
    expect(empty.textContent).toBe(
      `${ETranslations.token_selector_no_match_on_network__desc} ${JSON.stringify(
        { network: 'Ethereum' },
      )}`,
    );
    expect(mockReadTokens).toHaveBeenLastCalledWith(
      expect.objectContaining({ keyword: UNKNOWN_ADDRESS }),
    );
  });

  it('names no network for an unknown address under All Networks (P454)', async () => {
    mockRouteParams = pickerParams(true);
    render(<EarnPayWithTokenSelectPage />);
    fireEvent.click(
      await screen.findByTestId(`network-${getNetworkIdsMap().onekeyall}`),
    );
    search(UNKNOWN_ADDRESS);
    const empty = await screen.findByTestId('earn-pay-with-search-empty');
    expect(empty.textContent).toBe(ETranslations.empty_no_tokens_found);
  });
});

describe('outside the phone design', () => {
  it("keeps the phone's old picker while the Earn sheet's phase is off", async () => {
    render(<EarnPayWithTokenSelectPage />);
    const eth = await screen.findByTestId('token-row-ETH');
    // Every row keeps the menu, a token with no contract's disabled
    expect(
      within(eth).getByTestId('token-menu').getAttribute('data-disabled'),
    ).toBe('true');
    expect(
      screen.getByTestId('picker-search').getAttribute('placeholder'),
    ).toBe(ETranslations.token_selector_search_placeholder);
    search('us');
    const usdt = await screen.findByTestId('token-row-USDT');
    expect(usdt.getAttribute('data-search')).toBe('true');
    expect(usdt.getAttribute('data-contract')).not.toBe('');
    expect(screen.queryByTestId('divider')).toBeNull();
    search('zzq');
    expect((await screen.findByTestId('legacy-empty')).textContent).toBe(
      ETranslations.global_no_results,
    );
    expect(screen.queryByTestId('earn-pay-with-search-empty')).toBeNull();
  });

  it('uses Swap desktop rows, search rows and empty state', async () => {
    mockIsDesktop = true;
    render(<EarnPayWithTokenSelectPage />);
    const eth = await screen.findByTestId('token-row-ETH');
    expect(
      within(eth).getByTestId('token-menu').getAttribute('data-disabled'),
    ).toBe('true');
    expect(within(eth).queryByTestId('earn-pay-with-token-menu')).toBeNull();
    expect(eth.getAttribute('data-height')).toBe('60');
    search('us');
    const usdt = await screen.findByTestId('token-row-USDT');
    expect(usdt.getAttribute('data-search')).toBe('true');
    expect(usdt.getAttribute('data-height')).toBe('76');
    expect(usdt.textContent).toContain('Tether USD');
    expect(usdt.getAttribute('data-contract')).not.toBe('');
    search(UNKNOWN_ADDRESS);
    expect((await screen.findByTestId('legacy-empty')).textContent).toBe(
      ETranslations.global_no_results,
    );
  });
});

describe('a network the wallet has no account on', () => {
  it("still lists Swap's tokens there, without balances", async () => {
    mockRouteParams = { ...pickerParams(false), accountId: '' };
    render(<EarnPayWithTokenSelectPage />);
    expect(await screen.findByTestId('token-row-ETH')).toBeTruthy();
    expect(mockReadTokens).toHaveBeenCalledWith(
      expect.objectContaining({ accountId: '', accountAddress: '' }),
    );
  });
});

describe('USD.AI payments', () => {
  const networkId = getNetworkIdsMap().arbitrum;
  const usdc = { ...mockUsdc, networkId, contractAddress: ArbitrumUSDC };
  const usdAi = {
    ...usdc,
    contractAddress: ArbitrumUSDai.toLowerCase(),
    symbol: 'USDai',
    name: 'USDai',
    decimals: 18,
  };
  const unsupported = [
    { ...mockUsdt, networkId },
    { ...usdc, contractAddress: UNKNOWN_ADDRESS },
    { ...usdc, networkId: 'evm--1' },
    { ...usdAi, isNative: true },
  ];
  beforeEach(() => {
    mockRouteParams = { ...pickerParams(false), networkId, usdAiOnly: true };
    mockReadTokens.mockImplementation(async ({ keyword }) =>
      keyword ? [...unsupported, usdAi] : [usdc, ...unsupported, usdAi],
    );
  });

  it.each([true, false])(
    'limits wallet rows and search results to the two contracts (desktop %s)',
    async (desktop) => {
      mockIsDesktop = desktop;
      render(<EarnPayWithTokenSelectPage />);
      await screen.findByTestId('token-row-USDai');
      expect(screen.getAllByTestId('token-row-USDC')).toHaveLength(1);
      expect(screen.getAllByTestId('token-row-USDai')).toHaveLength(1);
      expect(screen.queryByTestId('token-row-USDT')).toBeNull();
      search('usdai');
      await waitFor(() =>
        expect(screen.queryByTestId('token-row-USDC')).toBeNull(),
      );
      expect(await screen.findByTestId('token-row-USDai')).toBeTruthy();
      expect(screen.getAllByTestId('token-row-USDai')).toHaveLength(1);
      expect(screen.queryByTestId('token-row-USDT')).toBeNull();
    },
  );

  it('keeps the deposit network and both tokens available despite a saved LP-only preference', async () => {
    mockLpOnly = true;
    mockRouteParams.acrossNetworks = true;
    render(<EarnPayWithTokenSelectPage />);
    await screen.findByTestId('token-row-USDai');
    expect(screen.getByTestId('token-row-USDC')).toBeTruthy();
    expect(mockReadTokens).toHaveBeenCalledWith(
      expect.objectContaining({ networkId, lpToken: false }),
    );
    expect(screen.queryByTestId('network-evm--8453')).toBeNull();
  });

  it('revalidates the contract after an asynchronous risk check', async () => {
    const risk = Promise.withResolvers<boolean>();
    mockRiskCheck.mockReturnValueOnce(risk.promise);
    render(<EarnPayWithTokenSelectPage />);
    await screen.findByTestId('token-row-USDai');
    const offered = { ...usdAi };
    const selection = mockPopular.mock.lastCall?.[0].onSelectToken(offered);
    expect(mockRiskCheck).toHaveBeenCalledWith(offered);
    offered.contractAddress = UNKNOWN_ADDRESS;
    risk.resolve(false);
    await selection;
    expect(mockOnSelect).not.toHaveBeenCalled();
  });

  it('filters popular tokens and rejects unsupported callback values before risk checks', async () => {
    render(<EarnPayWithTokenSelectPage />);
    await screen.findByTestId('token-row-USDai');
    const popular = mockPopular.mock.lastCall?.[0];
    expect(popular?.tokens.map((token) => token.contractAddress)).toEqual([
      ArbitrumUSDC,
    ]);
    for (const token of unsupported) await popular?.onSelectToken(token);
    expect(mockRiskCheck).not.toHaveBeenCalled();
    expect(mockOnSelect).not.toHaveBeenCalled();
    await popular?.onSelectToken(usdc);
    expect(mockRiskCheck).toHaveBeenCalledWith(usdc);
    expect(mockOnSelect).toHaveBeenCalledWith(usdc);
  });
});
