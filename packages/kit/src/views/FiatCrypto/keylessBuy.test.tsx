/** @jest-environment jsdom */
import type { PropsWithChildren } from 'react';

import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
} from '@testing-library/react';

import { EKeylessSunsetPhase } from '@onekeyhq/shared/types/setting';

import {
  useLazyMarketTradeActions,
  useMarketTradeActions,
} from '../Market/components/tradeHook';

import { SellOrBuyContent } from './components/SellOrBuy';

const { Active, RecoveryOnly, Retired } = EKeylessSunsetPhase;
const networkId = 'evm--1';
const keyless = 'hd-keyless-1--evm';
const ordinary = 'hd-1--evm';
let mockPhase = Active;
let mockAccountId = keyless;
const mockToast = jest.fn<void, unknown[]>();
const mockCreateAccount = jest.fn(async () => ({ id: mockAccountId }));
const mockSupport = jest.fn(async () => true);
const mockWidget = jest.fn(async () => ({
  url: 'https://example.com/widget',
  build: true,
}));
const mockOpenUrl = jest.fn<void, [string]>();
const mockMarketDetail = jest.fn<void, []>();
const mockBuyStarted = jest.fn<void, []>();
const mockUnsupported = jest.fn<void, []>();

jest.mock('react-intl', () => ({ useIntl: () => ({}) }));
jest.mock('@onekeyhq/components', () => ({ Dialog: { show: jest.fn() } }));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => () => ({}));
jest.mock('@onekeyhq/kit/src/hooks/useAccountData', () => ({
  useAccountData: () => ({}),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({
    activeAccount: { account: { id: mockAccountId } },
  }),
}));
jest.mock('../Earn/earnUtils', () => ({}));
jest.mock('../Market/utils/legacyMarketNetwork', () => ({
  getLegacyMarketPrimaryNetwork: () => ({ onekeyNetworkId: 'evm--1' }),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSetting: {
      getEffectiveKeylessSunsetConfig: async () => ({ phase: mockPhase }),
    },
    serviceAccount: { createAddressIfNotExists: () => mockCreateAccount() },
    serviceMarket: { fetchMarketTokenDetail: () => mockMarketDetail() },
    serviceFiatCrypto: {
      isTokenSupported: () => mockSupport(),
      generateWidgetUrl: () => mockWidget(),
    },
  },
}));
jest.mock(
  '@onekeyhq/shared/src/modules3rdParty/onramper/canUseHeadless',
  () => ({
    canUseHeadless: () => false,
  }),
);
jest.mock('@onekeyhq/kit/src/utils/botWalletDisabledToast', () => ({
  showBotWalletDisabledToast: (...args: unknown[]) => mockToast(...args),
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    market: { token: { unsupportedToken: () => mockUnsupported() } },
    wallet: { walletActions: { buyStarted: () => mockBuyStarted() } },
  },
}));
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openFiatCryptoUrl: (url: string) => mockOpenUrl(url),
  openUrlExternal: (url: string) => mockOpenUrl(url),
}));
jest.mock('./hooks', () => ({
  useGetTokensListWithNetworks: () => ({ result: { tokens: [] } }),
}));
jest.mock('./components/TokenDataContainer', () => ({
  useTokenDataContext: () => ({}),
}));
jest.mock('./components/TokenListMeta', () => ({
  TokenListMetaContainer: ({ children }: PropsWithChildren) => children,
}));
jest.mock('./components/TokenList', () => ({
  TokenList: ({ onPress }: { onPress: (item: unknown) => void }) => (
    <button
      type="button"
      onClick={() =>
        onPress({
          token: { networkId: 'evm--1', address: '', symbol: 'ETH' },
          realAccountId: mockAccountId,
        })
      }
    >
      ETH
    </button>
  ),
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockPhase = Active;
  mockAccountId = keyless;
});

async function pressRow() {
  await act(async () => {
    fireEvent.click(screen.getByText('ETH'));
  });
}

it.each([RecoveryOnly, Retired])(
  'blocks Buy before account or token requests but preserves Sell in %s',
  async (phase) => {
    mockPhase = phase;
    const market = renderHook(() => useMarketTradeActions(null));
    const lazy = renderHook(() => useLazyMarketTradeActions('ethereum'));
    await act(async () => {
      market.result.current.onBuy();
      lazy.result.current.onBuy();
    });
    const row = render(
      <SellOrBuyContent type="buy" networkId={networkId} accountId={keyless} />,
    );
    await pressRow();
    expect(mockToast).toHaveBeenCalledTimes(3);
    expect(mockToast).toHaveBeenCalledWith('addMoney', 'keylessSunset');
    expect(mockMarketDetail).not.toHaveBeenCalled();
    expect(mockCreateAccount).not.toHaveBeenCalled();
    expect(mockSupport).not.toHaveBeenCalled();
    expect(mockBuyStarted).not.toHaveBeenCalled();
    expect(mockWidget).not.toHaveBeenCalled();
    expect(mockOpenUrl).not.toHaveBeenCalled();

    await act(async () => {
      market.result.current.onSell();
    });
    row.rerender(
      <SellOrBuyContent
        type="sell"
        networkId={networkId}
        accountId={keyless}
      />,
    );
    await pressRow();
    expect(mockWidget).toHaveBeenCalledTimes(2);
    expect(mockOpenUrl).toHaveBeenCalledTimes(2);
    expect(mockToast).toHaveBeenCalledTimes(3);
  },
);

it.each([
  [Active, keyless],
  [Retired, ordinary],
] as const)(
  'allows both Buy entries in %s for %s',
  async (phase, accountId) => {
    mockPhase = phase;
    mockAccountId = accountId;
    const { result } = renderHook(() => useMarketTradeActions(null));
    await act(async () => {
      result.current.onBuy();
    });
    render(
      <SellOrBuyContent
        type="buy"
        networkId={networkId}
        accountId={accountId}
      />,
    );
    await pressRow();
    expect(mockOpenUrl).toHaveBeenCalledTimes(2);
    expect(mockToast).not.toHaveBeenCalled();
  },
);

it('checks the real list account and the resolved Market account before asking about support', async () => {
  mockPhase = Retired;
  render(<SellOrBuyContent type="buy" networkId={networkId} />);
  await pressRow();
  mockAccountId = ordinary;
  mockCreateAccount.mockResolvedValueOnce({ id: keyless });
  const { result } = renderHook(() => useMarketTradeActions(null));
  await act(async () => {
    result.current.onBuy();
  });
  expect(mockToast).toHaveBeenCalledTimes(2);
  expect(mockSupport).not.toHaveBeenCalled();
  expect(mockWidget).not.toHaveBeenCalled();
});

it('shows the Keyless reason instead of an unsupported token dialog after a stale market probe', async () => {
  mockSupport.mockImplementationOnce(async () => {
    mockPhase = RecoveryOnly;
    return false;
  });
  const { result } = renderHook(() => useMarketTradeActions(null));
  await act(async () => {
    result.current.onBuy();
  });
  expect(mockToast).toHaveBeenCalledWith('addMoney', 'keylessSunset');
  expect(mockUnsupported).not.toHaveBeenCalled();
  expect(mockWidget).not.toHaveBeenCalled();
});
