/** @jest-environment jsdom */
import { act, renderHook, waitFor } from '@testing-library/react';

import { getFundingTxKey } from '@onekeyhq/kit/src/views/Borrow/pages/BorrowEModeNeedAction/useEModeFundingTx';
import type { ISwapTxHistory } from '@onekeyhq/shared/types/swap/types';

import {
  buildEarnTransferKey,
  buildEarnWayNeedKey,
  forgetEarnSentTransfer,
  isEarnTransferSent,
} from './earnSentTransfers';
import { buildEarnBalanceNeed } from './earnWays.utils';
import { useEarnWays } from './useEarnWays';

import type { IEarnWayNeed, IEarnWaySource } from './earnWays.types';
import type { IUseEarnWaysParams } from './useEarnWays';

type ISwapSupport = { isSupportSwap: boolean; isSupportCrossChain: boolean };

const mockPush = jest.fn<
  void,
  [string, { screen: string; params: Record<string, unknown> }]
>();
const mockBuy = jest.fn<Promise<boolean>, [Record<string, unknown>]>();
const mockEnvelope = jest.fn<Promise<boolean>, [unknown]>();
const mockShowError = jest.fn<void, [unknown, string]>();
const mockReadHistory = jest.fn<Promise<unknown>, [{ txId: string }]>();
const mockSwapSupport = jest.fn<
  Promise<ISwapSupport>,
  [{ networkId: string }]
>();
const mockBuySupport = jest.fn<Promise<boolean>, [unknown]>();
const mockGetNetworksByIds = jest.fn<
  Promise<{ networks: Array<{ id: string; name: string }> }>,
  [unknown]
>();
const mockWorkflowDiagnostic = jest.fn<void, [unknown, unknown?]>();
const mockBuyOnLowBalance = jest.fn<void, [unknown]>();
const mockWalletSources = jest.fn<
  IEarnWaySource[],
  [{ need: IEarnWayNeed | undefined; enabled: boolean }]
>();
// The phone design's row, unless a test says otherwise
let mockIsDesktop = false;
const mockPending: { swapHistoryPendingList: unknown[] } = {
  swapHistoryPendingList: [],
};
let mockFocused = true;

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }, values?: Record<string, string>) =>
      values ? `${id} ${JSON.stringify(values)}` : id,
  }),
}));
jest.mock('../../hooks/useEarnLayout', () => ({
  useIsEarnDesktopDesign: () => mockIsDesktop,
}));
jest.mock('./useEarnWaysWalletSources', () => ({
  useEarnWaysWalletSources: (params: {
    need: IEarnWayNeed | undefined;
    enabled: boolean;
  }) => mockWalletSources(params),
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => () => ({
  pushModal: mockPush,
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => mockFocused,
}));
jest.mock('@onekeyhq/kit/src/hooks/useUserWalletProfile', () => ({
  useUserWalletProfile: () => ({ isSoftwareWalletOnlyUser: false }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useBotWalletDeactivatedStatus', () => ({
  useBotWalletDeactivatedStatus: () => ({
    isBotWallet: false,
    isBotWalletDeactivated: false,
  }),
}));
const mockActiveAccount = {
  activeAccount: {
    ready: true,
    wallet: { id: 'hd-1', type: 'hd' },
    indexedAccount: { id: 'indexed-a' },
  },
};
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => mockActiveAccount,
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  serviceSwap: {
    getSwapHistoryByTxId: (p: { txId: string }) => mockReadHistory(p),
    checkSupportSwap: (params: { networkId: string }) =>
      mockSwapSupport(params),
  },
  serviceFiatCrypto: {
    isTokenSupported: (params: unknown) => mockBuySupport(params),
  },
  serviceNetwork: {
    getNetworksByIds: (params: unknown) => mockGetNetworksByIds(params),
  },
}));
jest.mock(
  '@onekeyhq/kit/src/views/AssetDetails/pages/TokenDetails/ActionBuy',
  () => ({
    openFiatCryptoWidget: (params: Record<string, unknown>) => mockBuy(params),
  }),
);
jest.mock(
  '@onekeyhq/kit/src/components/LocalSecretEnvelopeRecovery/walletLocalSecretEnvelopeGuard',
  () => ({
    blockIfWalletLocalSecretEnvelopeUnavailable: (params: unknown) =>
      mockEnvelope(params),
  }),
);
const mockSettings = { currencyInfo: { id: 'usd', symbol: '$' } };
const mockCurrency = {
  currencyMap: { usd: { value: '1' }, cny: { value: '7' } },
};
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsPersistAtom: () => [mockSettings],
  useCurrencyPersistAtom: () => [mockCurrency],
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/InAppNotification', () => ({
  filterSwapHistoryPendingList: (list: unknown[]) => list,
  useInAppNotificationAtom: () => [mockPending],
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    wallet: {
      walletActions: {
        actionTrade: jest.fn(),
        buyOnLowBalance: (params: unknown) => mockBuyOnLowBalance(params),
      },
    },
    staking: {
      page: {
        workflowDiagnostic: (payload: unknown, error?: unknown) =>
          mockWorkflowDiagnostic(payload, error),
      },
    },
  },
}));
jest.mock('./earnErrorToast', () => ({
  showEarnErrorToast: (error: unknown, title: string) =>
    mockShowError(error, title),
}));

const eth = {
  symbol: 'ETH',
  name: 'Ether',
  decimals: 18,
  address: '',
  isNative: true,
};
const usdc = {
  symbol: 'USDC',
  name: 'USD Coin',
  decimals: 6,
  address: '0xusdc',
  isNative: false,
};
const need: IEarnWayNeed = {
  token: eth,
  networkId: 'evm--42161',
  accountId: 'account-a',
  walletId: 'hd-1',
  indexedAccountId: 'indexed-a',
  amount: '0.001',
  held: '0.0002',
  priceUsd: '3000',
};
const sources: IEarnWaySource[] = [
  {
    key: 'eth-base',
    networkId: 'evm--8453',
    token: eth,
    amount: '0.0123',
    priceUsd: '3000',
  },
  {
    key: 'usdc-base',
    networkId: 'evm--8453',
    token: usdc,
    amount: '184.77',
    priceUsd: '1',
  },
];
const noSources: IEarnWaySource[] = [];
const refresh = jest.fn();

function props(patch: Partial<IUseEarnWaysParams> = {}): IUseEarnWaysParams {
  return { need, purpose: 'fee', sources, refresh, ...patch };
}

function renderWays(params: Partial<IUseEarnWaysParams> = {}) {
  return renderHook((hookProps: IUseEarnWaysParams) => useEarnWays(hookProps), {
    initialProps: props(params),
  });
}

// A bridge of Base ETH to the payer's ETH on Arbitrum, as Swap history lists it
function makeOrder({
  created = Date.now() + 1,
  status = 'pending',
  receiver = 'account-a',
}: { created?: number; status?: string; receiver?: string } = {}) {
  return {
    status,
    baseInfo: {
      fromToken: {
        networkId: 'evm--8453',
        contractAddress: '',
        isNative: true,
        symbol: 'ETH',
        decimals: 18,
      },
      toToken: { networkId: 'evm--42161', contractAddress: '' },
      fromAmount: '0.00102',
      toAmount: '0.001',
    },
    accountInfo: { receiver: { accountId: receiver } },
    txInfo: { txId: `tx-${created}` },
    swapInfo: { estimatedTimeSeconds: 95 },
    date: { created, updated: created },
  };
}

function getSwapParams() {
  const [, { params }] = mockPush.mock.calls[0];
  return params as { onSwapBroadcast: () => void };
}

beforeEach(() => {
  mockSettings.currencyInfo = { id: 'usd', symbol: '$' };
  mockIsDesktop = false;
  mockWalletSources.mockReset().mockReturnValue(noSources);
  mockBuyOnLowBalance.mockReset();
  mockFocused = true;
  mockReadHistory.mockReset();
  mockPending.swapHistoryPendingList = [];
  mockPush.mockReset();
  mockBuy.mockReset().mockResolvedValue(true);
  mockEnvelope.mockReset().mockResolvedValue(false);
  mockShowError.mockReset();
  mockSwapSupport
    .mockReset()
    .mockResolvedValue({ isSupportSwap: true, isSupportCrossChain: true });
  mockBuySupport.mockReset().mockResolvedValue(true);
  mockGetNetworksByIds.mockReset().mockResolvedValue({
    networks: [
      { id: 'evm--8453', name: 'Base' },
      { id: 'evm--42161', name: 'Arbitrum' },
    ],
  });
  mockWorkflowDiagnostic.mockReset();
  refresh.mockReset();
});

it('lists own balances, then Card and Another wallet, with the first picked', async () => {
  const { result } = renderWays();
  await waitFor(() => expect(result.current.visible).toBe(true));
  expect(result.current.ways.map((way) => way.key)).toEqual([
    'bridge:eth-base',
    'swap:usdc-base',
    'card',
    'receive',
  ]);
  expect(result.current.picked?.key).toBe('bridge:eth-base');
  expect(result.current.active).toBe(true);
  expect(result.current.phase).toBe('idle');
  expect(result.current.button).toEqual({
    label: 'defi_emode_get_symbol__action {"symbol":"0.001 ETH"}',
    loading: false,
    disabled: false,
  });
  expect(result.current.funding).toBeUndefined();
  expect(result.current.networkNames['evm--8453']).toBe('Base');
  // Ways from what is held: the row picks, the form has one button
  expect(result.current.secondary).toBeUndefined();
});

it('renames the button after the pick', async () => {
  const { result } = renderWays();
  await waitFor(() => expect(result.current.visible).toBe(true));
  act(() => result.current.pick('swap:usdc-base'));
  // Swap for what is short, never "Swap ETH": ETH is what comes in
  expect(result.current.button?.label).toBe(
    'defi_emode_get_symbol__action {"symbol":"0.001 ETH"}',
  );
  act(() => result.current.pick('card'));
  expect(result.current.button?.label).toBe(
    'dexmarket.buy_token_default {"TokenName":"ETH"}',
  );
  act(() => result.current.pick('receive'));
  expect(result.current.button?.label).toBe(
    'receive_token__title {"token":"0.001 ETH"}',
  );
});

it('bridges in the Swap modal, waits locked, and says the coin landed', async () => {
  const { result, rerender } = renderWays();
  await waitFor(() => expect(result.current.visible).toBe(true));
  await act(async () => {
    await result.current.run();
  });
  expect(mockPush).toHaveBeenCalledTimes(1);
  const [route, { screen, params }] = mockPush.mock.calls[0];
  expect(route).toBe('SwapModal');
  expect(screen).toBe('SwapMainLand');
  expect(params).toMatchObject({
    importFromToken: {
      networkId: 'evm--8453',
      contractAddress: '',
      isNative: true,
      symbol: 'ETH',
    },
    importToToken: {
      networkId: 'evm--42161',
      contractAddress: '',
      symbol: 'ETH',
    },
    importNetworkId: 'evm--8453',
    importAccountKey: 'hd-1|indexed-a|',
    fromAmount: '0.00102',
    swapTabSwitchType: 'bridge',
    swapSource: 'earn',
    closeModalAfterSwapBroadcast: true,
  });
  expect(result.current.phase).toBe('funding');
  expect(result.current.locked).toBe(true);
  expect(result.current.button).toEqual({
    label: 'global.processing',
    loading: true,
    disabled: true,
  });
  act(() => result.current.pick('card'));
  expect(result.current.picked?.key).toBe('bridge:eth-base');

  // Swap broadcasts, closes, and the form comes back into focus
  mockFocused = false;
  rerender({ need, purpose: 'fee', sources, refresh });
  act(() => (params.onSwapBroadcast as () => void)());
  mockFocused = true;
  rerender({ need, purpose: 'fee', sources, refresh });
  expect(result.current.phase).toBe('funding');

  rerender({
    need: { ...need, amount: '0', held: '0.0012' },
    purpose: 'fee',
    sources,
    refresh,
  });
  expect(result.current.phase).toBe('added');
  expect(result.current.visible).toBe(false);
  expect(result.current.button).toEqual({
    label: 'added',
    loading: false,
    disabled: true,
    icon: 'CheckLargeOutline',
  });
  await waitFor(() => expect(result.current.phase).toBe('idle'), {
    timeout: 3000,
  });
  expect(result.current.active).toBe(false);
});

it('unlocks when the user comes back from Swap without a broadcast', async () => {
  const { result, rerender } = renderWays();
  await waitFor(() => expect(result.current.visible).toBe(true));
  await act(async () => {
    await result.current.run();
  });
  expect(result.current.locked).toBe(true);
  mockFocused = false;
  rerender({ need, purpose: 'fee', sources, refresh });
  mockFocused = true;
  rerender({ need, purpose: 'fee', sources, refresh });
  expect(result.current.phase).toBe('idle');
  expect(result.current.funding).toBeUndefined();
  expect(result.current.button?.label).toBe(
    'defi_emode_get_symbol__action {"symbol":"0.001 ETH"}',
  );
});

it('names the balance a bridge spends and the wait Swap history quotes', async () => {
  const { result, rerender } = renderWays();
  await waitFor(() => expect(result.current.visible).toBe(true));
  await act(async () => {
    await result.current.run();
  });
  expect(result.current.funding).toEqual({
    kind: 'bridge',
    source: sources[0],
    estimatedSeconds: undefined,
  });
  mockPending.swapHistoryPendingList = [makeOrder()];
  rerender(props());
  expect(result.current.funding?.estimatedSeconds).toBe(95);
});

it('keeps following a broadcast bridge while the need drops out', async () => {
  const { result, rerender } = renderWays();
  await waitFor(() => expect(result.current.visible).toBe(true));
  await act(async () => {
    await result.current.run();
  });
  mockFocused = false;
  rerender(props());
  act(() => getSwapParams().onSwapBroadcast());
  // Swap closes itself while the fee is being estimated again
  rerender(props({ need: undefined }));
  mockFocused = true;
  rerender(props({ need: undefined }));
  expect(result.current.phase).toBe('funding');
  expect(result.current.locked).toBe(true);
  rerender(props());
  expect(result.current.phase).toBe('funding');
  expect(result.current.picked?.key).toBe('bridge:eth-base');
});

it('settles a bridge whose order ends while the need is gone', async () => {
  jest.useFakeTimers();
  try {
    const { result, rerender } = renderWays();
    await waitFor(() => expect(result.current.visible).toBe(true));
    await act(async () => {
      await result.current.run();
    });
    mockFocused = false;
    rerender(props());
    act(() => getSwapParams().onSwapBroadcast());
    mockFocused = true;
    // The amount was cleared, so no fee is estimated
    rerender(props({ need: undefined }));
    const order = makeOrder();
    mockPending.swapHistoryPendingList = [order];
    rerender(props({ need: undefined }));
    expect(result.current.funding?.estimatedSeconds).toBe(95);
    refresh.mockClear();
    mockPending.swapHistoryPendingList = [{ ...order, status: 'success' }];
    await act(async () => {
      rerender(props({ need: undefined }));
    });
    // Settling: the balance is read again while the row holds
    expect(refresh).toHaveBeenCalled();
    expect(result.current.phase).toBe('funding');
    act(() => {
      jest.advanceTimersByTime(30_000);
    });
    expect(result.current.phase).toBe('idle');
    expect(result.current.locked).toBe(false);
  } finally {
    jest.useRealTimers();
  }
});

it("brings a whole payment from Pay with's pick alone, exactly as typed (12-10)", async () => {
  const transfer = { source: sources[0], fromAmount: '0.01' };
  const { result } = renderWays({
    need: { ...need, amount: '0.01', held: '0.5' },
    purpose: 'balance',
    sources: [sources[0]],
    transfer,
  });
  await waitFor(() => expect(result.current.visible).toBe(true));
  // One way, whatever the need's network holds already: no Card or Receive
  expect(result.current.ways).toEqual([
    {
      key: 'bridge:eth-base',
      kind: 'bridge',
      source: sources[0],
      fromAmount: '0.01',
    },
  ]);
  await act(async () => {
    await result.current.run();
  });
  expect(getSwapParams()).toMatchObject({
    fromAmount: '0.01',
    swapTabSwitchType: 'bridge',
  });
});

// The press goes to the wallet's own confirmation from the form (12-11):
// no Swap page opens over it
it('sends a whole payment from the form itself where the form can, with no Swap modal', async () => {
  // Its record is kept past the form, so this test pays an amount of its own
  const sent = Promise.withResolvers<boolean>();
  let broadcast: (() => void) | undefined;
  const sendTransfer = jest.fn(
    (_way: unknown, options: { onBroadcast: () => void }) => {
      broadcast = options.onBroadcast;
      return sent.promise;
    },
  );
  const base = props({
    need: { ...need, amount: '0.0093', held: '0.5' },
    purpose: 'balance',
    sources: [sources[0]],
    transfer: { source: sources[0], fromAmount: '0.0093' },
    sendTransfer,
  });
  const { result, rerender } = renderHook(
    (hookProps: IUseEarnWaysParams) => useEarnWays(hookProps),
    { initialProps: base },
  );
  await waitFor(() => expect(result.current.visible).toBe(true));
  await act(async () => {
    await result.current.run();
  });
  expect(mockPush).not.toHaveBeenCalled();
  expect(sendTransfer).toHaveBeenCalledWith(
    expect.objectContaining({ key: 'bridge:eth-base', fromAmount: '0.0093' }),
    expect.objectContaining({ onBroadcast: expect.any(Function) }),
  );
  expect(result.current.phase).toBe('funding');
  // The wallet's confirmation takes the focus and gives it back: the run
  // holds, as its answer is still out
  mockFocused = false;
  rerender(base);
  mockFocused = true;
  rerender(base);
  expect(result.current.phase).toBe('funding');
  // Sent: the order is followed as one Swap's own page sent
  act(() => broadcast?.());
  await act(async () => {
    sent.resolve(true);
    await sent.promise;
  });
  expect(result.current.phase).toBe('funding');
  mockPending.swapHistoryPendingList = [makeOrder()];
  rerender(base);
  expect(result.current.funding?.estimatedSeconds).toBe(95);
});

it('lets the form go again when its own send sent nothing', async () => {
  const sendTransfer = jest.fn().mockResolvedValue(false);
  const { result } = renderHook(
    (hookProps: IUseEarnWaysParams) => useEarnWays(hookProps),
    {
      initialProps: props({
        need: { ...need, amount: '0.0094', held: '0.5' },
        purpose: 'balance',
        sources: [sources[0]],
        transfer: { source: sources[0], fromAmount: '0.0094' },
        sendTransfer,
      }),
    },
  );
  await waitFor(() => expect(result.current.visible).toBe(true));
  await act(async () => {
    await result.current.run();
  });
  await waitFor(() => expect(result.current.phase).toBe('idle'));
  expect(mockPush).not.toHaveBeenCalled();
  expect(result.current.button?.disabled).toBe(false);
});

// A way picked from the row for a shortfall is not the whole payment: it
// still opens Swap on its pair
it('keeps a shortfall way in the Swap modal even where the form can send', async () => {
  const sendTransfer = jest.fn().mockResolvedValue(true);
  const { result } = renderWays({ sendTransfer });
  await waitFor(() => expect(result.current.visible).toBe(true));
  await act(async () => {
    await result.current.run();
  });
  expect(sendTransfer).not.toHaveBeenCalled();
  expect(mockPush).toHaveBeenCalledTimes(1);
});

it('lands a whole payment once its order is over and the balance grew, saying by how much', async () => {
  jest.useFakeTimers();
  try {
    const base = props({
      need: { ...need, amount: '0.01', held: '0.5' },
      purpose: 'balance',
      sources: [sources[0]],
      transfer: { source: sources[0], fromAmount: '0.01' },
    });
    const grown = {
      ...base,
      need: { ...need, amount: '0.01', held: '0.5098' },
    };
    const { result, rerender } = renderHook(
      (hookProps: IUseEarnWaysParams) => useEarnWays(hookProps),
      { initialProps: base },
    );
    await waitFor(() => expect(result.current.visible).toBe(true));
    await act(async () => {
      await result.current.run();
    });
    mockFocused = false;
    rerender(base);
    act(() => getSwapParams().onSwapBroadcast());
    mockFocused = true;
    const order = makeOrder();
    mockPending.swapHistoryPendingList = [order];
    rerender(base);
    // Something came in while the order is on its way: not landed yet
    rerender(grown);
    expect(result.current.phase).toBe('funding');
    expect(result.current.landed).toBeUndefined();
    // Swap's status writes what the order received over the quote
    mockPending.swapHistoryPendingList = [
      {
        ...order,
        status: 'success',
        baseInfo: { ...order.baseInfo, toAmount: '0.0099' },
      },
    ];
    await act(async () => {
      rerender(grown);
    });
    expect(result.current.phase).toBe('added');
    expect(result.current.landed).toBe('0.0098');
    expect(result.current.button).toMatchObject({
      label: 'added',
      icon: 'CheckLargeOutline',
    });
    act(() => {
      jest.advanceTimersByTime(2000);
    });
    expect(result.current.phase).toBe('idle');
    expect(result.current.landed).toBe('0.0098');
  } finally {
    jest.useRealTimers();
  }
});

it.each([{ isLanding: true }, { isLanding: false }])(
  'lands a whole payment its order says arrived within the settle wait, no more than it received, and otherwise lets it go (landing: $isLanding)',
  async ({ isLanding }) => {
    jest.useFakeTimers();
    try {
      const base = props({
        need: { ...need, amount: '0.01', held: '0.5' },
        purpose: 'balance',
        sources: [sources[0]],
        transfer: { source: sources[0], fromAmount: '0.01' },
      });
      const { result, rerender } = renderHook(
        (hookProps: IUseEarnWaysParams) => useEarnWays(hookProps),
        { initialProps: base },
      );
      await waitFor(() => expect(result.current.visible).toBe(true));
      await act(async () => {
        await result.current.run();
      });
      mockFocused = false;
      rerender(base);
      act(() => getSwapParams().onSwapBroadcast());
      mockFocused = true;
      const order = makeOrder();
      mockPending.swapHistoryPendingList = [order];
      rerender(base);
      // Arrived by its order, with what it received; the balance is late
      mockPending.swapHistoryPendingList = [
        {
          ...order,
          status: 'success',
          baseInfo: { ...order.baseInfo, toAmount: '0.0097' },
        },
      ];
      await act(async () => {
        rerender(base);
      });
      act(() => {
        jest.advanceTimersByTime(20_000);
      });
      expect(result.current.phase).toBe('funding');
      if (!isLanding) {
        act(() => {
          jest.advanceTimersByTime(10_000);
        });
        // Not in the balance once the settle wait is over: let go with
        // nothing landed, as a failed order is
        expect(result.current.phase).toBe('idle');
        expect(result.current.landed).toBeUndefined();
        return;
      }
      // It shows, with other money beside it: what the order received lands
      await act(async () => {
        rerender({ ...base, need: { ...need, amount: '0.01', held: '0.52' } });
      });
      expect(result.current.phase).toBe('added');
      expect(result.current.landed).toBe('0.0097');
    } finally {
      jest.useRealTimers();
    }
  },
);

it('ignores unrelated balance growth after the whole payment fails', async () => {
  jest.useFakeTimers();
  try {
    const base = props({
      need: { ...need, amount: '0.01', held: '0.5' },
      purpose: 'balance',
      sources: [sources[0]],
      transfer: { source: sources[0], fromAmount: '0.01' },
    });
    const { result, rerender } = renderHook(
      (hookProps: IUseEarnWaysParams) => useEarnWays(hookProps),
      { initialProps: base },
    );
    await waitFor(() => expect(result.current.visible).toBe(true));
    await act(async () => {
      await result.current.run();
    });
    mockFocused = false;
    rerender(base);
    act(() => getSwapParams().onSwapBroadcast());
    mockFocused = true;
    const order = makeOrder();
    mockPending.swapHistoryPendingList = [{ ...order, status: 'failed' }];
    await act(async () => {
      rerender(base);
    });
    expect(result.current.phase).toBe('idle');
    rerender({ ...base, need: { ...need, amount: '0.01', held: '0.508' } });
    expect(result.current.landed).toBeUndefined();
    act(() => {
      jest.advanceTimersByTime(30_000);
    });
    expect(result.current.phase).toBe('idle');
    expect(result.current.landed).toBeUndefined();
  } finally {
    jest.useRealTimers();
  }
});

it('does not hand an unrelated pending order to a new transfer draft', async () => {
  const order = makeOrder({ created: Date.now() - 5 * 60_000 });
  mockPending.swapHistoryPendingList = [order];
  const base = props({
    need: { ...need, amount: '0.01', held: '0.5' },
    purpose: 'balance',
    sources: [sources[0]],
    transfer: { source: sources[0], fromAmount: '0.02' },
  });
  const { result, rerender } = renderHook(
    (hookProps: IUseEarnWaysParams) => useEarnWays(hookProps),
    { initialProps: base },
  );
  await waitFor(() => expect(result.current.phase).toBe('funding'));
  mockPending.swapHistoryPendingList = [{ ...order, status: 'success' }];
  rerender({ ...base, need: { ...need, amount: '0.01', held: '0.5098' } });
  expect(result.current.landed).toBeUndefined();
});

// A whole payment sent from one form, which then closes (12-10)
async function sendAndClose(base: IUseEarnWaysParams) {
  const first = renderHook(
    (hookProps: IUseEarnWaysParams) => useEarnWays(hookProps),
    { initialProps: base },
  );
  await waitFor(() => expect(first.result.current.visible).toBe(true));
  await act(async () => {
    await first.result.current.run();
  });
  mockFocused = false;
  first.rerender(base);
  act(() => getSwapParams().onSwapBroadcast());
  mockFocused = true;
  first.unmount();
}

function wholePayment(fromAmount: string, held = '0.5') {
  return props({
    need: { ...need, amount: fromAmount, held },
    purpose: 'balance',
    sources: [sources[0]],
    transfer: { source: sources[0], fromAmount },
  });
}

it('takes a whole payment still on its way up again when its form opens again, from the balance it left (12-10)', async () => {
  jest.useFakeTimers();
  try {
    const base = wholePayment('0.011');
    await sendAndClose(base);
    const order = makeOrder();
    mockPending.swapHistoryPendingList = [order];
    // The same payment, Pay with's token short by it now
    const spent = { ...sources[0], amount: '0.0013' };
    const again = {
      ...base,
      sources: [spent],
      transfer: { source: spent, fromAmount: '0.011' },
    };
    const { result, rerender } = renderHook(
      (hookProps: IUseEarnWaysParams) => useEarnWays(hookProps),
      { initialProps: again },
    );
    expect(result.current.phase).toBe('funding');
    expect(result.current.locked).toBe(true);
    expect(result.current.picked?.key).toBe('bridge:eth-base');
    expect(mockPush).toHaveBeenCalledTimes(1);
    // Arrived with what it received, and the balance shows it
    mockPending.swapHistoryPendingList = [
      {
        ...order,
        status: 'success',
        baseInfo: { ...order.baseInfo, toAmount: '0.0108' },
      },
    ];
    await act(async () => {
      rerender({
        ...again,
        need: { ...need, amount: '0.011', held: '0.5108' },
      });
    });
    expect(result.current.phase).toBe('added');
    expect(result.current.landed).toBe('0.0108');
    expect(
      isEarnTransferSent({ need, source: sources[0], fromAmount: '0.011' }),
    ).toBe(false);
  } finally {
    jest.useRealTimers();
  }
});

it('lands a whole payment that arrived while its form was closed, no more than it received, for that payment alone (12-10)', async () => {
  jest.useFakeTimers();
  try {
    await sendAndClose(wholePayment('0.012'));
    expect(
      isEarnTransferSent({ need, source: sources[0], fromAmount: '0.012' }),
    ).toBe(true);
    const order = makeOrder();
    mockPending.swapHistoryPendingList = [
      {
        ...order,
        status: 'success',
        baseInfo: { ...order.baseInfo, toAmount: '0.0118' },
      },
    ];
    // Another amount is another payment: nothing to take up
    const other = renderHook(
      (hookProps: IUseEarnWaysParams) => useEarnWays(hookProps),
      { initialProps: wholePayment('0.004', '0.513') },
    );
    await waitFor(() => expect(other.result.current.visible).toBe(true));
    expect(other.result.current.phase).toBe('idle');
    other.unmount();
    // The same one lands what came, other money beside it left out
    const { result } = renderHook(
      (hookProps: IUseEarnWaysParams) => useEarnWays(hookProps),
      { initialProps: wholePayment('0.012', '0.513') },
    );
    await waitFor(() => expect(result.current.phase).toBe('added'));
    expect(result.current.landed).toBe('0.0118');
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(
      isEarnTransferSent({ need, source: sources[0], fromAmount: '0.012' }),
    ).toBe(false);
  } finally {
    jest.useRealTimers();
  }
});

it('lets a whole payment that failed while its form was closed go (12-10)', async () => {
  jest.useFakeTimers();
  try {
    const base = wholePayment('0.0115');
    await sendAndClose(base);
    mockPending.swapHistoryPendingList = [{ ...makeOrder(), status: 'failed' }];
    const { result } = renderHook(
      (hookProps: IUseEarnWaysParams) => useEarnWays(hookProps),
      { initialProps: base },
    );
    await waitFor(() => expect(result.current.visible).toBe(true));
    expect(result.current.phase).toBe('idle');
    expect(
      isEarnTransferSent({ need, source: sources[0], fromAmount: '0.0115' }),
    ).toBe(false);
  } finally {
    jest.useRealTimers();
  }
});

it('lets go of a bridge once Swap calls it long pending', async () => {
  jest.useFakeTimers();
  try {
    const { result, rerender } = renderWays();
    await waitFor(() => expect(result.current.visible).toBe(true));
    await act(async () => {
      await result.current.run();
    });
    mockFocused = false;
    rerender(props());
    act(() => getSwapParams().onSwapBroadcast());
    mockFocused = true;
    mockPending.swapHistoryPendingList = [makeOrder()];
    rerender(props());
    expect(result.current.phase).toBe('funding');
    act(() => {
      jest.advanceTimersByTime(89 * 60_000);
    });
    expect(result.current.locked).toBe(true);
    // Still pending at 90 min: the row is free again, and the order is not
    // taken up as if the form had just opened
    act(() => {
      jest.advanceTimersByTime(60_000 + 1000);
    });
    expect(result.current.phase).toBe('idle');
    expect(result.current.locked).toBe(false);
    expect(result.current.button?.label).toBe(
      'defi_emode_get_symbol__action {"symbol":"0.001 ETH"}',
    );
  } finally {
    jest.useRealTimers();
  }
});

it('takes up a bridge still on its way when the form opens again', async () => {
  const order = makeOrder({ created: Date.now() - 5 * 60_000 });
  mockPending.swapHistoryPendingList = [order];
  const { result, rerender } = renderWays();
  await waitFor(() => expect(result.current.phase).toBe('funding'));
  expect(result.current.locked).toBe(true);
  expect(result.current.picked?.key).toBe('bridge:eth-base');
  expect(result.current.funding).toEqual({
    kind: 'bridge',
    source: sources[0],
    estimatedSeconds: 95,
  });
  expect(result.current.button).toEqual({
    label: 'global.processing',
    loading: true,
    disabled: true,
  });
  // No intent was armed for it, so coming back to the form is no cancel
  mockFocused = false;
  rerender(props());
  mockFocused = true;
  rerender(props());
  expect(result.current.phase).toBe('funding');
  mockPending.swapHistoryPendingList = [{ ...order, status: 'success' }];
  rerender(props({ need: { ...need, amount: '0', held: '0.0012' } }));
  expect(result.current.phase).toBe('added');
});

// One key for a funding order (WAYS-FUNDING-KEY): the row follows a resumed
// order by the key useEModeFundingTx gives it, whatever the order carries
it("follows a resumed order by the funding hook's key", async () => {
  const order = {
    ...makeOrder({ created: Date.now() - 5 * 60_000 }),
    txInfo: { sender: '0xa', receiver: '0xa' },
    swapInfo: { orderId: 'o-2', estimatedTimeSeconds: 95 },
  };
  expect(getFundingTxKey(order as unknown as ISwapTxHistory)).toBe('o-2');
  mockPending.swapHistoryPendingList = [order];
  const { result, rerender } = renderWays();
  await waitFor(() => expect(result.current.phase).toBe('funding'));
  expect(result.current.funding?.estimatedSeconds).toBe(95);
  // Final under the same key: the run ends and the landed balance shows
  mockPending.swapHistoryPendingList = [{ ...order, status: 'success' }];
  rerender(props({ need: { ...need, amount: '0', held: '0.0012' } }));
  expect(result.current.phase).toBe('added');
});

it("leaves old, final and other accounts' orders alone", async () => {
  mockPending.swapHistoryPendingList = [
    makeOrder({ created: Date.now() - 2 * 60 * 60_000 }),
    makeOrder({ status: 'success' }),
    makeOrder({ receiver: 'account-b' }),
  ];
  const { result } = renderWays();
  await waitFor(() => expect(result.current.visible).toBe(true));
  expect(result.current.phase).toBe('idle');
  expect(result.current.locked).toBe(false);
});

it('holds the row still while the bridge runs, even as balances and the need move', async () => {
  const { result, rerender } = renderWays();
  await waitFor(() => expect(result.current.visible).toBe(true));
  await act(async () => {
    await result.current.run();
  });
  // The bridge spent most of the Base ETH: it no longer covers the need
  const spent = [{ ...sources[0], amount: '0.0001' }, sources[1]];
  rerender({ need, purpose: 'fee', sources: spent, refresh });
  expect(result.current.ways.map((way) => way.key)).toEqual([
    'bridge:eth-base',
    'swap:usdc-base',
    'card',
    'receive',
  ]);
  expect(result.current.picked?.key).toBe('bridge:eth-base');
  // A fee estimate being redone drops the need for a moment
  rerender({ need: undefined, purpose: 'fee', sources: spent, refresh });
  expect(result.current.phase).toBe('funding');
  rerender({ need, purpose: 'fee', sources: spent, refresh });
  expect(result.current.phase).toBe('funding');
  // Another payer is another need: the wait is over
  rerender({
    need: { ...need, accountId: 'account-b' },
    purpose: 'fee',
    sources: spent,
    refresh,
  });
  expect(result.current.phase).toBe('idle');
  expect(result.current.locked).toBe(false);
});

it('opens Card and keeps the row free while it watches the balance', async () => {
  const { result } = renderWays();
  await waitFor(() => expect(result.current.visible).toBe(true));
  act(() => result.current.pick('card'));
  await act(async () => {
    await result.current.run();
  });
  expect(mockBuy).toHaveBeenCalledWith(
    expect.objectContaining({
      type: 'buy',
      networkId: 'evm--42161',
      tokenAddress: '',
      tokenSymbol: 'ETH',
      accountId: 'account-a',
      walletId: 'hd-1',
      source: 'earn',
    }),
  );
  expect(result.current.phase).toBe('watching');
  expect(result.current.locked).toBe(false);
  expect(result.current.funding).toBeUndefined();
  expect(result.current.picked?.key).toBe('card');
  // The user can still move to another way and run it
  act(() => result.current.pick('bridge:eth-base'));
  expect(result.current.picked?.key).toBe('bridge:eth-base');
  expect(result.current.button?.label).toBe(
    'defi_emode_get_symbol__action {"symbol":"0.001 ETH"}',
  );
  await act(async () => {
    await result.current.run();
  });
  expect(mockPush).toHaveBeenCalledWith(
    'SwapModal',
    expect.objectContaining({ screen: 'SwapMainLand' }),
  );
  expect(result.current.phase).toBe('funding');
});

it('starts no watch when the card page opened nothing', async () => {
  mockBuy.mockResolvedValue(false);
  const { result } = renderWays();
  await waitFor(() => expect(result.current.visible).toBe(true));
  act(() => result.current.pick('card'));
  await act(async () => {
    await result.current.run();
  });
  expect(mockBuy).toHaveBeenCalledTimes(1);
  expect(result.current.phase).toBe('idle');
});

it('opens nothing over a screen the user moved to while a guard waited', async () => {
  let release: (blocked: boolean) => void = () => undefined;
  mockEnvelope.mockImplementation(
    () =>
      new Promise<boolean>((resolve) => {
        release = resolve;
      }),
  );
  const { result, rerender } = renderWays();
  await waitFor(() => expect(result.current.visible).toBe(true));
  act(() => result.current.pick('receive'));
  let running: Promise<void> | undefined;
  act(() => {
    running = result.current.run();
  });
  mockFocused = false;
  rerender(props());
  await act(async () => {
    release(false);
    await running;
  });
  expect(mockPush).not.toHaveBeenCalled();
  expect(result.current.phase).toBe('idle');
});

it('lets the card page open only while the form is on screen', async () => {
  const { result, rerender } = renderWays();
  await waitFor(() => expect(result.current.visible).toBe(true));
  act(() => result.current.pick('card'));
  await act(async () => {
    await result.current.run();
  });
  const { actionGuard } = mockBuy.mock.calls[0][0] as {
    actionGuard: { isCurrent: () => boolean };
  };
  expect(actionGuard.isCurrent()).toBe(true);
  mockFocused = false;
  rerender(props());
  expect(actionGuard.isCurrent()).toBe(false);
});

it('starts each new shortfall from the best way', async () => {
  const { result, rerender } = renderWays();
  await waitFor(() => expect(result.current.visible).toBe(true));
  act(() => result.current.pick('card'));
  // A need gone for a moment keeps the pick
  rerender(props({ need: undefined }));
  rerender(props());
  expect(result.current.picked?.key).toBe('card');
  // Covered, then short again: the first own way
  rerender(props({ need: { ...need, amount: '0' } }));
  rerender(props());
  expect(result.current.picked?.key).toBe('bridge:eth-base');
  // Nor does another payer's shortfall inherit a pick
  act(() => result.current.pick('receive'));
  rerender(props({ need: { ...need, accountId: 'account-b' } }));
  await waitFor(() => expect(result.current.visible).toBe(true));
  expect(result.current.picked?.key).toBe('bridge:eth-base');
});

it('opens Receive for the short coin on its network, naming the shortfall (D122)', async () => {
  const { result } = renderWays({ purpose: 'balance' });
  await waitFor(() => expect(result.current.visible).toBe(true));
  act(() => result.current.pick('receive'));
  await act(async () => {
    await result.current.run();
  });
  expect(mockPush).toHaveBeenCalledWith('ReceiveModal', {
    screen: 'ReceiveToken',
    params: {
      networkId: 'evm--42161',
      accountId: 'account-a',
      walletId: 'hd-1',
      indexedAccountId: 'indexed-a',
      token: eth,
      amount: '0.001',
      disableSelector: true,
      source: 'earn',
    },
  });
});

// A coin the wallet holds none of, which only Buy or Receive brings in
const heldNoneNeed: IEarnWayNeed = {
  ...need,
  token: usdc,
  networkId: 'evm--8453',
  amount: '0',
  held: '0',
  open: true,
};

it('opens Receive naming no amount for a coin the wallet holds none of (D124)', async () => {
  const { result } = renderWays({
    need: heldNoneNeed,
    purpose: 'balance',
    sources: undefined,
    pairOutsideWays: true,
  });
  await waitFor(() => expect(result.current.visible).toBe(true));
  // Receive is the form's second button, beside Buy
  expect(result.current.secondary?.key).toBe('receive');
  await act(async () => {
    await result.current.runWay?.('receive');
  });
  expect(mockPush).toHaveBeenCalledWith('ReceiveModal', {
    screen: 'ReceiveToken',
    params: expect.not.objectContaining({ amount: expect.anything() }),
  });
  expect(mockBuy).not.toHaveBeenCalled();
});

it('runs Buy from the main button where Buy and Receive are the only ways (12-10)', async () => {
  const { result } = renderWays({
    need: heldNoneNeed,
    purpose: 'balance',
    sources: undefined,
    pairOutsideWays: true,
  });
  await waitFor(() => expect(result.current.visible).toBe(true));
  await act(async () => {
    await result.current.run();
  });
  expect(mockBuy).toHaveBeenCalledTimes(1);
  expect(mockBuy.mock.calls[0][0]).toMatchObject({
    type: 'buy',
    networkId: 'evm--8453',
    tokenSymbol: 'USDC',
  });
  expect(mockPush).not.toHaveBeenCalled();
});

it('keeps Receive beside Buy while what Buy opened is watched', async () => {
  const { result } = renderWays({
    need: heldNoneNeed,
    purpose: 'balance',
    sources: undefined,
    pairOutsideWays: true,
  });
  await waitFor(() => expect(result.current.visible).toBe(true));
  await act(async () => {
    await result.current.run();
  });
  expect(result.current.phase).toBe('watching');
  // The row stays hidden: its pick would not move the main button
  expect(result.current.secondary).toEqual({
    key: 'receive',
    label: 'receive_token__title {"token":"USDC"}',
  });
  expect(result.current.button?.label).toBe(
    'dexmarket.buy_token_default {"TokenName":"USDC"}',
  );
  await act(async () => {
    await result.current.runWay?.('receive');
  });
  expect(mockPush).toHaveBeenCalledWith(
    'ReceiveModal',
    expect.objectContaining({ screen: 'ReceiveToken' }),
  );
});

it('opens nothing when the wallet cannot be used or the form moved on', async () => {
  mockEnvelope.mockResolvedValue(true);
  const { result } = renderWays({ isCurrent: () => false });
  await waitFor(() => expect(result.current.visible).toBe(true));
  await act(async () => {
    await result.current.run();
  });
  expect(mockPush).not.toHaveBeenCalled();
  const { result: receive } = renderWays();
  await waitFor(() => expect(receive.current.visible).toBe(true));
  act(() => receive.current.pick('receive'));
  await act(async () => {
    await receive.current.run();
  });
  expect(mockPush).not.toHaveBeenCalled();
});

it('shows the failure of a way through the error toast', async () => {
  const error = new Error('widget');
  mockBuy.mockRejectedValue(error);
  const { result } = renderWays();
  await waitFor(() => expect(result.current.visible).toBe(true));
  act(() => result.current.pick('card'));
  await act(async () => {
    await result.current.run();
  });
  expect(mockShowError).toHaveBeenCalledWith(error, 'global.failed');
  expect(result.current.phase).toBe('idle');
});

it('offers only what the networks and the wallet support', async () => {
  mockSwapSupport.mockResolvedValue({
    isSupportSwap: false,
    isSupportCrossChain: false,
  });
  mockBuySupport.mockResolvedValue(false);
  const { result } = renderWays();
  await waitFor(() => expect(result.current.visible).toBe(true));
  expect(result.current.ways.map((way) => way.key)).toEqual(['receive']);
  expect(result.current.secondary).toBeUndefined();
  const { result: watching } = renderWays({
    need: { ...need, walletId: 'watching' },
  });
  await act(async () => {});
  expect(watching.current.ways).toEqual([]);
  expect(watching.current.active).toBe(false);
});

it('brings in a coin the wallet holds none of from outside, named by its symbol (D124, P460)', async () => {
  const { result, rerender } = renderWays({
    need: heldNoneNeed,
    purpose: 'balance',
    sources: undefined,
    pairOutsideWays: true,
  });
  await waitFor(() => expect(result.current.visible).toBe(true));
  expect(result.current.ways.map((way) => way.key)).toEqual([
    'card',
    'receive',
  ]);
  expect(result.current.active).toBe(true);
  // Buy has the main button, Receive the second (12-10)
  expect(result.current.button?.label).toBe(
    'dexmarket.buy_token_default {"TokenName":"USDC"}',
  );
  expect(result.current.secondary).toEqual({
    key: 'receive',
    label: 'receive_token__title {"token":"USDC"}',
  });
  // No row to pick in: a pick moves neither button
  act(() => result.current.pick('receive'));
  expect(result.current.button?.label).toBe(
    'dexmarket.buy_token_default {"TokenName":"USDC"}',
  );
  expect(result.current.secondary?.key).toBe('receive');
  // Any of the coin held covers it
  rerender(
    props({
      need: { ...heldNoneNeed, held: '5' },
      purpose: 'balance',
      sources: undefined,
      pairOutsideWays: true,
    }),
  );
  await act(async () => {});
  expect(result.current.visible).toBe(false);
  expect(result.current.button).toBeUndefined();
  expect(result.current.secondary).toBeUndefined();
});

it('keeps Buy and Receive in the row where the form draws one button (12-10)', async () => {
  const { result } = renderWays({
    need: heldNoneNeed,
    purpose: 'balance',
    sources: undefined,
  });
  await waitFor(() => expect(result.current.visible).toBe(true));
  expect(result.current.secondary).toBeUndefined();
  expect(result.current.buttonsOnly).toBe(false);
  // The row's pick moves the button
  act(() => result.current.pick('receive'));
  expect(result.current.button?.label).toBe(
    'receive_token__title {"token":"USDC"}',
  );
});

it('makes a lone Receive the button alone where the form draws two (12-10)', async () => {
  mockSwapSupport.mockResolvedValue({
    isSupportSwap: false,
    isSupportCrossChain: false,
  });
  mockBuySupport.mockResolvedValue(false);
  const { result } = renderWays({ pairOutsideWays: true });
  await waitFor(() => expect(result.current.visible).toBe(true));
  expect(result.current.ways.map((way) => way.key)).toEqual(['receive']);
  // No row: the button already names it
  expect(result.current.buttonsOnly).toBe(true);
  expect(result.current.secondary).toBeUndefined();
  expect(result.current.button?.label).toMatch(/^receive_token__title/);
});

it('stays out of the way while nothing is short', async () => {
  const { result } = renderWays({ need: { ...need, amount: '0' } });
  await act(async () => {});
  expect(result.current.visible).toBe(false);
  expect(result.current.active).toBe(false);
  expect(result.current.button).toBeUndefined();
});

it('degrades to Receive and logs sanitized workflowDiagnostic warnings when capability probes or refresh fail', async () => {
  mockSwapSupport.mockRejectedValue(new Error('swap probe failed'));
  mockBuySupport.mockRejectedValue(new Error('fiat probe failed'));
  mockGetNetworksByIds.mockRejectedValue(new Error('network meta failed'));
  refresh.mockRejectedValue(new Error('balance refresh failed'));

  const { result } = renderWays();
  await waitFor(() => expect(result.current.visible).toBe(true));
  expect(result.current.ways.map((way) => way.key)).toEqual(['receive']);

  expect(mockWorkflowDiagnostic).toHaveBeenCalledWith(
    {
      flow: 'earn',
      step: 'probeEarnWays',
      reason: 'swapSupportFailed',
      networkId: 'evm--42161',
    },
    expect.any(Error),
  );
  expect(mockWorkflowDiagnostic).toHaveBeenCalledWith(
    {
      flow: 'earn',
      step: 'probeEarnWays',
      reason: 'buySupportFailed',
      networkId: 'evm--42161',
    },
    expect.any(Error),
  );
  expect(mockWorkflowDiagnostic).toHaveBeenCalledWith(
    {
      flow: 'earn',
      step: 'probeEarnWays',
      reason: 'networkMetaFailed',
      networkId: 'evm--42161',
    },
    expect.any(Error),
  );

  // Starting the Receive way begins watching and polling balance refresh
  jest.useFakeTimers();
  try {
    const { result: watchingResult, unmount } = renderWays();
    await act(async () => {
      await Promise.resolve();
    });
    expect(watchingResult.current.visible).toBe(true);
    await act(async () => {
      await watchingResult.current.run();
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(15_000);
    });
    expect(mockWorkflowDiagnostic).toHaveBeenCalledWith(
      {
        flow: 'earn',
        step: 'refreshEarnWays',
        reason: 'refreshFailed',
      },
      expect.any(Error),
    );
    unmount();
  } finally {
    jest.useRealTimers();
  }

  const loggedPayloads = JSON.stringify(
    mockWorkflowDiagnostic.mock.calls.map(([payload]) => payload),
  );
  expect(loggedPayloads).not.toContain('account-a');
  expect(loggedPayloads).not.toContain('0xusdc');
  expect(loggedPayloads).not.toContain('184.77');
});

it.each([
  ['Swap', 'swapSupportTimedOut'],
  ['Buy', 'buySupportTimedOut'],
  ['network', 'networkMetaTimedOut'],
] as const)(
  'offers Receive, and every way whose check answered, when the %s check never answers (OK-69147)',
  async (probe, reason) => {
    const never = <T,>() => new Promise<T>(() => {});
    if (probe === 'Swap') mockSwapSupport.mockImplementation(never);
    if (probe === 'Buy') mockBuySupport.mockImplementation(never);
    if (probe === 'network') mockGetNetworksByIds.mockImplementation(never);
    jest.useFakeTimers();
    try {
      const { result, unmount } = renderWays({ pairOutsideWays: true });
      await act(async () => {
        await jest.advanceTimersByTimeAsync(4999);
      });
      // Still waiting on it: nothing blinks in yet
      expect(result.current.visible).toBe(false);
      await act(async () => {
        await jest.advanceTimersByTimeAsync(1);
      });
      expect(result.current.visible).toBe(true);
      const keys = result.current.ways.map((way) => way.key);
      expect(keys).toContain('receive');
      expect(keys.includes('card')).toBe(probe !== 'Buy');
      expect(result.current.button).toBeDefined();
      expect(mockWorkflowDiagnostic).toHaveBeenCalledWith(
        {
          flow: 'earn',
          step: 'probeEarnWays',
          reason,
          networkId: 'evm--42161',
        },
        undefined,
      );
      unmount();
    } finally {
      jest.useRealTimers();
    }
  },
);

describe("the desktop's one button, which opens the Receive window (OK-70234)", () => {
  const topUpEth = {
    label: 'swap_top_up_token__action {"token":"ETH"}',
    loading: false,
    disabled: false,
  };
  const checksIn = (result: { current: ReturnType<typeof useEarnWays> }) =>
    waitFor(() =>
      expect(result.current.networkNames['evm--8453']).toBe('Base'),
    );
  const getReceiveParams = () => {
    const [, { params }] = mockPush.mock.calls[0];
    return params as {
      openSwap?: (options: { onSwapBroadcast: () => void }) => void;
      onClose: () => void;
    };
  };
  const pressSwap = (onSwapBroadcast = jest.fn()) =>
    act(async () => getReceiveParams().openSwap?.({ onSwapBroadcast }));
  const getSwapPair = () => {
    const [route, options] = mockPush.mock.lastCall ?? [];
    expect(route).toBe('SwapModal');
    const params = options?.params;
    return {
      from: (params?.importFromToken as { symbol: string } | undefined)?.symbol,
      importNetworkId: params?.importNetworkId,
      fromAmount: params?.fromAmount,
      swapTabSwitchType: params?.swapTabSwitchType,
    };
  };

  beforeEach(() => {
    mockIsDesktop = true;
  });

  it('names the short coin at once, with no row and no second button', async () => {
    const { result } = renderWays({ pairOutsideWays: true });
    // Before any capability check is in
    expect(result.current.button).toEqual(topUpEth);
    expect(result.current.active).toBe(true);
    expect(result.current.visible).toBe(false);
    await checksIn(result);
    expect(result.current.button).toEqual(topUpEth);
    expect(result.current.visible).toBe(false);
    expect(result.current.secondary).toBeUndefined();
  });

  it("tops up a coin the wallet holds none of, by the wallet's other balances", async () => {
    const { result } = renderWays({
      need: heldNoneNeed,
      purpose: 'balance',
      pairOutsideWays: true,
    });
    await checksIn(result);
    expect(result.current.button?.label).toBe(
      'swap_top_up_token__action {"token":"USDC"}',
    );
    await act(async () => {
      await result.current.run();
    });
    expect(getReceiveParams()).toMatchObject({ amount: undefined });
    await pressSwap();
    // How much is the user's to say: no amount goes along
    expect(getSwapPair().fromAmount).toBeUndefined();
  });

  it('opens the Receive window for the coin on its network, and watches the balance', async () => {
    const { result, rerender } = renderWays();
    await checksIn(result);
    await act(async () => {
      await result.current.run();
    });
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith('ReceiveModal', {
      screen: 'ReceiveSelector',
      params: {
        networkId: 'evm--42161',
        accountId: 'account-a',
        walletId: 'hd-1',
        indexedAccountId: 'indexed-a',
        token: eth,
        // The QR page names it
        amount: '0.001',
        preserveAccountForNetwork: true,
        openSwap: expect.any(Function),
        onClose: expect.any(Function),
        showDoneButton: true,
      },
    });
    expect(mockBuyOnLowBalance).toHaveBeenCalledWith({
      source: 'earn',
      networkId: 'evm--42161',
      tokenSymbol: 'ETH',
      tokenAddress: '',
      walletType: 'hd',
    });
    expect(result.current.phase).toBe('watching');
    // The button opens it again
    expect(result.current.button).toEqual(topUpEth);
    // Closed: the balance is read at once
    refresh.mockClear();
    await act(async () => getReceiveParams().onClose());
    expect(refresh).toHaveBeenCalledTimes(1);
    rerender(props({ need: { ...need, amount: '0', held: '0.0012' } }));
    expect(result.current.phase).toBe('added');
  });

  // The amount, else the coin to pay with, is the user's to say
  it.each([
    {
      held: 'none that covers it',
      sources: [
        { ...sources[0], amount: '0.0001' },
        { ...sources[1], amount: '2' },
      ],
      pair: {
        from: 'USDC',
        importNetworkId: 'evm--8453',
        swapTabSwitchType: 'bridge',
      },
    },
    {
      held: 'nothing else',
      sources: noSources,
      pair: {
        from: undefined,
        importNetworkId: 'evm--42161',
        swapTabSwitchType: 'swap',
      },
    },
  ])(
    'opens Swap with no amount from a wallet holding $held',
    async ({ sources: held, pair }) => {
      const { result } = renderWays({ sources: held });
      await checksIn(result);
      await act(async () => {
        await result.current.run();
      });
      // A form's own list is all it goes by
      expect(mockWalletSources).toHaveBeenLastCalledWith(
        expect.objectContaining({ enabled: false }),
      );
      await pressSwap();
      expect(getSwapPair()).toEqual({ ...pair, fromAmount: undefined });
      expect(result.current.phase).toBe('funding');
    },
  );

  it('offers the swap before its checks are in, and pays with what is known as it is pressed', async () => {
    let answer: (support: ISwapSupport) => void = () => undefined;
    mockSwapSupport.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const { result } = renderWays();
    await act(async () => {
      await result.current.run();
    });
    await act(async () =>
      answer({ isSupportSwap: true, isSupportCrossChain: true }),
    );
    await checksIn(result);
    await pressSwap();
    expect(getSwapPair()).toEqual({
      from: 'ETH',
      importNetworkId: 'evm--8453',
      fromAmount: '0.00102',
      swapTabSwitchType: 'bridge',
    });
  });

  it('offers no swap into a network Swap does not trade', async () => {
    mockSwapSupport.mockResolvedValue({
      isSupportSwap: false,
      isSupportCrossChain: false,
    });
    const { result } = renderWays();
    await checksIn(result);
    await act(async () => {
      await result.current.run();
    });
    expect(getReceiveParams().openSwap).toBeUndefined();
  });

  it("weighs a balance against the form's price in the user's currency", async () => {
    mockSettings.currencyInfo = { id: 'cny', symbol: '¥' };
    const { result } = renderWays({
      need: { ...need, priceUsd: undefined, price: '21000' },
      sources: [sources[1]],
    });
    await checksIn(result);
    await act(async () => {
      await result.current.run();
    });
    await pressSwap();
    expect(getSwapPair()).toMatchObject({ from: 'USDC', fromAmount: '3.06' });
  });

  it("opens no swap once an external wallet's account changed under the window", async () => {
    const verifyCurrent = jest.fn(async () => true);
    const { result } = renderWays({ verifyCurrent });
    await checksIn(result);
    await act(async () => {
      await result.current.run();
    });
    expect(mockPush).toHaveBeenCalledTimes(1);
    verifyCurrent.mockResolvedValueOnce(false);
    await pressSwap();
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(result.current.phase).toBe('watching');
    // One the wallet didn't answer says so
    const error = new Error('no answer');
    verifyCurrent.mockRejectedValueOnce(error);
    await pressSwap();
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockShowError).toHaveBeenCalledWith(error, 'global.failed');
    await pressSwap();
    expect(getSwapPair().from).toBe('ETH');
  });

  it("swaps from the window's row, closes it once Swap sends, and lands the coin", async () => {
    const { result, rerender } = renderWays();
    await checksIn(result);
    await act(async () => {
      await result.current.run();
    });
    const onSwapBroadcast = jest.fn();
    await pressSwap(onSwapBroadcast);
    expect(mockPush).toHaveBeenCalledTimes(2);
    const [route, { params }] = mockPush.mock.calls[1];
    expect(route).toBe('SwapModal');
    expect(params).toMatchObject({
      importFromToken: { networkId: 'evm--8453', symbol: 'ETH' },
      importToToken: { networkId: 'evm--42161', symbol: 'ETH' },
      fromAmount: '0.00102',
      swapTabSwitchType: 'bridge',
      closeModalAfterSwapBroadcast: true,
    });
    expect(result.current.phase).toBe('funding');
    mockFocused = false;
    rerender(props());
    act(() => (params.onSwapBroadcast as () => void)());
    expect(onSwapBroadcast).toHaveBeenCalledTimes(1);
    mockFocused = true;
    rerender(props());
    expect(result.current.phase).toBe('funding');
    expect(result.current.button).toEqual({
      label: 'global.processing',
      loading: true,
      disabled: true,
    });
    rerender(props({ need: { ...need, amount: '0', held: '0.0012' } }));
    expect(result.current.phase).toBe('added');
  });

  it('goes on watching when Swap closes with nothing sent, and opens it again', async () => {
    const { result, rerender } = renderWays();
    await checksIn(result);
    await act(async () => {
      await result.current.run();
    });
    await pressSwap();
    mockFocused = false;
    rerender(props());
    mockFocused = true;
    rerender(props());
    expect(result.current.phase).toBe('watching');
    expect(result.current.button).toEqual(topUpEth);
    await pressSwap();
    expect(mockPush).toHaveBeenCalledTimes(3);
    expect(result.current.phase).toBe('funding');
  });

  it("reads the wallet's balances itself where the form lists none, while the coin is short", async () => {
    mockWalletSources.mockReturnValue(sources);
    const { result, rerender } = renderWays({
      need: { ...need, amount: '0' },
      sources: undefined,
    });
    await act(async () => {});
    expect(mockWalletSources).toHaveBeenLastCalledWith(
      expect.objectContaining({ enabled: false }),
    );
    expect(result.current.button).toBeUndefined();
    rerender(props({ sources: undefined }));
    expect(mockWalletSources).toHaveBeenLastCalledWith({ need, enabled: true });
    await checksIn(result);
    await act(async () => {
      await result.current.run();
    });
    await pressSwap();
    expect(getSwapPair().from).toBe('ETH');
  });

  // The lending form and the Loans window ask with an empty amount box
  it('says a coin topped up from none is added before an amount is typed', async () => {
    const emptyBox = (balance: string) => ({
      need: buildEarnBalanceNeed({
        token: usdc,
        networkId: 'evm--42161',
        accountId: 'account-a',
        walletId: 'hd-1',
        amount: '',
        balance,
        opensAtZero: true,
      }),
      purpose: 'balance' as const,
    });
    const { result, rerender } = renderWays(emptyBox('0'));
    await checksIn(result);
    await act(async () => {
      await result.current.run();
    });
    expect(result.current.phase).toBe('watching');
    rerender(props(emptyBox('5')));
    expect(result.current.phase).toBe('added');
  });

  it("opens Swap from the window's row, though the form pays whole by then", async () => {
    const sendTransfer = jest.fn(async () => true);
    const { result, rerender } = renderWays({ sendTransfer });
    await checksIn(result);
    await act(async () => {
      await result.current.run();
    });
    // The coin came in from elsewhere while the window was open
    rerender(
      props({
        need: { ...need, networkId: 'evm--1', amount: '0.0081', held: '0.5' },
        purpose: 'balance',
        sources: [sources[0]],
        transfer: { source: sources[0], fromAmount: '0.0081' },
        sendTransfer,
      }),
    );
    await pressSwap();
    expect(sendTransfer).not.toHaveBeenCalled();
    expect(mockPush).toHaveBeenLastCalledWith(
      'SwapModal',
      expect.objectContaining({
        params: expect.objectContaining({
          importToToken: expect.objectContaining({ networkId: 'evm--42161' }),
          fromAmount: '0.00102',
        }),
      }),
    );
  });

  it("leaves a whole payment to Pay with's own way", async () => {
    const { result } = renderWays({
      need: { ...need, amount: '0.0081', held: '0.5' },
      purpose: 'balance',
      sources: [sources[0]],
      transfer: { source: sources[0], fromAmount: '0.0081' },
    });
    await waitFor(() => expect(result.current.active).toBe(true));
    expect(result.current.ways.map((way) => way.key)).toEqual([
      'bridge:eth-base',
    ]);
    expect(result.current.button?.label).toBe(
      'defi_emode_get_symbol__action {"symbol":"0.0081 ETH"}',
    );
  });

  it('offers a watch-only wallet nothing', async () => {
    const { result } = renderWays({ need: { ...need, walletId: 'watching' } });
    await act(async () => {});
    expect(result.current.active).toBe(false);
    expect(result.current.button).toBeUndefined();
  });
});

it('rejects the stale payment after the amount changes during verification (OK-69814)', async () => {
  const pending = Promise.withResolvers<boolean>();
  const sendTransfer = jest.fn().mockResolvedValue(false);
  const base = props({
    need: { ...need, amount: '0.0098', held: '0.5' },
    purpose: 'balance',
    sources: [sources[0]],
    transfer: { source: sources[0], fromAmount: '0.0098', scope: 'loan-A' },
    sendTransfer,
    verifyCurrent: () => pending.promise,
  });
  const { result, rerender } = renderWays(base);
  await waitFor(() => expect(result.current.visible).toBe(true));
  const press = result.current.run();
  rerender({
    ...base,
    transfer: { source: sources[0], fromAmount: '0.002', scope: 'loan-A' },
  });
  await act(async () => {
    pending.resolve(true);
    await press;
  });
  expect(sendTransfer).not.toHaveBeenCalled();
});
it.each([true, false])(
  'tracks only the broadcast loan order with newer deposits present (reopened %s)',
  async (reopen) => {
    const created = Date.now() + 10_000;
    const own = makeOrder({ created });
    const other = makeOrder({ created: created + 1, status: 'failed' });
    const base = props({
      need: { ...need, amount: '0.0078', held: '0.5' },
      purpose: 'balance',
      sources: [sources[0]],
      transfer: {
        source: sources[0],
        fromAmount: '0.0078',
        scope: `loan-${String(reopen)}`,
      },
      sendTransfer: async (_, options) => {
        options.onBroadcast(own.txInfo.txId);
        return true;
      },
    });
    const first = renderWays(base);
    await waitFor(() => expect(first.result.current.visible).toBe(true));
    await act(async () => {
      await first.result.current.run();
    });
    if (reopen) first.unmount();
    mockPending.swapHistoryPendingList = [other, own];
    const active = reopen ? renderWays(base) : first;
    active.rerender(base);
    await waitFor(() => expect(active.result.current.phase).toBe('funding'));
    expect(active.result.current.landed).toBeUndefined();
    mockPending.swapHistoryPendingList = [other, { ...own, status: 'success' }];
    active.rerender(base);
    // A second form can consume the transient record while balance sync is pending.
    if (reopen) {
      forgetEarnSentTransfer(
        buildEarnTransferKey({
          needKey: buildEarnWayNeedKey('balance', need),
          source: sources[0],
          fromAmount: '0.0078',
          scope: 'loan-true',
        }),
      );
    }
    active.rerender({
      ...base,
      need: { ...need, amount: '0.0078', held: '0.508' },
    });
    await waitFor(() => expect(active.result.current.landed).toBe('0.001'));
    expect(active.result.current.landedOrderAmount).toBe('0.001');
  },
);

it.each(['success', 'failed', 'unknown'])(
  'verifies an evicted loan order before using balance growth (%s)',
  async (status) => {
    const order = makeOrder({ created: Date.now() + 1000, status });
    const base = props({
      need: { ...need, amount: '0.0087', held: '0.5' },
      purpose: 'balance',
      sources: [sources[0]],
      transfer: {
        source: sources[0],
        fromAmount: '0.0087',
        scope: `lost-${status}`,
      },
      sendTransfer: async (_, options) => {
        options.onBroadcast(order.txInfo.txId);
        return true;
      },
    });
    const first = renderWays(base);
    await waitFor(() => expect(first.result.current.visible).toBe(true));
    await act(async () => {
      await first.result.current.run();
    });
    first.unmount();
    mockReadHistory.mockResolvedValue(status === 'unknown' ? undefined : order);
    const reopened = renderWays({
      ...base,
      need: { ...need, amount: '0.0087', held: '0.8' },
    });
    await waitFor(() =>
      expect(mockReadHistory).toHaveBeenCalledWith(
        expect.objectContaining({ txId: order.txInfo.txId }),
      ),
    );
    if (status === 'success') {
      await waitFor(() => expect(reopened.result.current.landed).toBe('0.001'));
      expect(reopened.result.current.landedOrderAmount).toBe('0.001');
    } else {
      expect(reopened.result.current.landedOrderAmount).toBeUndefined();
      expect(reopened.result.current.landed).toBeUndefined();
      expect(reopened.result.current.phase).not.toBe('added');
    }
  },
);

it.each([
  { reopen: false, status: 'success' },
  { reopen: true, status: 'success' },
  { reopen: true, status: 'canceled' },
  { reopen: false, status: 'canceled' },
])(
  'follows a replaced bridge, reopened $reopen, outcome $status (OK-69814)',
  async ({ reopen, status }) => {
    const original = makeOrder({ created: Date.now() + 10_000 });
    const txId = original.txInfo.txId;
    const base = props({
      need: { ...need, amount: '0.0071', held: '0.5' },
      purpose: 'balance',
      sources: [sources[0]],
      transfer: {
        source: sources[0],
        fromAmount: '0.0071',
        scope: `replace-${String(reopen)}-${status}`,
      },
      sendTransfer: async (_, options) => {
        options.onBroadcast(txId);
        return true;
      },
    });
    mockReadHistory.mockResolvedValue(undefined);
    const first = renderWays(base);
    await waitFor(() => expect(first.result.current.visible).toBe(true));
    await act(async () => {
      await first.result.current.run();
    });
    mockPending.swapHistoryPendingList = [original];
    first.rerender(base);
    if (reopen) first.unmount();
    const active = reopen ? renderWays(base) : first;
    const replacement = {
      ...original,
      txInfo: { txId: 'replacement-b', replacedOriginalTxId: txId },
    };
    const unrelated = {
      ...replacement,
      status: 'success',
      baseInfo: {
        ...original.baseInfo,
        fromToken: { ...original.baseInfo.fromToken, networkId: 'evm--10' },
      },
    };
    mockPending.swapHistoryPendingList = [unrelated, replacement];
    const grown = {
      ...base,
      need: { ...need, amount: '0.0071', held: '0.52' },
    };
    active.rerender(grown);
    expect(active.result.current.phase).toBe('funding');
    expect(active.result.current.landed).toBeUndefined();
    mockPending.swapHistoryPendingList = [
      unrelated,
      {
        ...replacement,
        status,
        txInfo: { ...replacement.txInfo, txId: 'replacement-c' },
      },
    ];
    active.rerender(grown);
    await waitFor(() =>
      expect(active.result.current.phase).toBe(
        status === 'success' ? 'added' : 'idle',
      ),
    );
    expect(active.result.current.landed).toBe(
      status === 'success' ? '0.001' : undefined,
    );
  },
);

it.each(['recovered', 'expired'])(
  'diagnoses history retry and waits for verified payment: %s (OK-69814)',
  async (outcome) => {
    jest.useFakeTimers();
    try {
      const order = makeOrder({ created: Date.now() + 1, status: 'success' });
      const base = props({
        need: { ...need, amount: '0.0091', held: '0.5' },
        purpose: 'balance',
        sources: [sources[0]],
        transfer: {
          source: sources[0],
          fromAmount: '0.0091',
          scope: `retry-read-${outcome}`,
        },
        sendTransfer: async (_, options) => {
          options.onBroadcast(order.txInfo.txId);
          return true;
        },
      });
      const first = renderWays(base);
      await waitFor(() => expect(first.result.current.visible).toBe(true));
      await act(async () => {
        await first.result.current.run();
      });
      first.unmount();
      const failure = new Error('synthetic storage failure');
      if (outcome === 'expired') mockReadHistory.mockResolvedValue(undefined);
      else
        mockReadHistory
          .mockRejectedValueOnce(failure)
          .mockRejectedValueOnce(failure)
          .mockResolvedValue(order);
      const reopened = renderWays({
        ...base,
        need: { ...need, amount: '0.0091', held: '0.8' },
      });
      await waitFor(() => expect(mockReadHistory).toHaveBeenCalled());
      await act(async () => {
        await jest.advanceTimersByTimeAsync(8000);
      });
      expect(mockReadHistory).toHaveBeenCalledTimes(2);
      expect(reopened.result.current.landed).toBeUndefined();
      if (outcome === 'expired') {
        expect(mockWorkflowDiagnostic).not.toHaveBeenCalled();
        await act(async () => {
          jest.advanceTimersByTime(90 * 60_000);
        });
        expect(reopened.result.current.landed).toBeUndefined();
        expect(reopened.result.current.locked).toBe(false);
        expect(mockWorkflowDiagnostic).toHaveBeenCalledTimes(1);
        expect(mockWorkflowDiagnostic).toHaveBeenCalledWith(
          {
            flow: 'funding',
            step: 'waitForPayment',
            reason: 'paymentWaitExpired',
            networkId: 'evm--8453',
          },
          undefined,
        );
        reopened.unmount();
        return;
      }
      expect(mockWorkflowDiagnostic).toHaveBeenCalledTimes(1);
      expect(mockWorkflowDiagnostic).toHaveBeenCalledWith(
        {
          flow: 'funding',
          step: 'restoreSwapHistory',
          reason: 'historyReadFailed',
          networkId: 'evm--8453',
        },
        failure,
      );
      await act(async () => {
        await jest.advanceTimersByTimeAsync(8000);
      });
      await waitFor(() => expect(reopened.result.current.landed).toBe('0.001'));
      reopened.unmount();
    } finally {
      jest.useRealTimers();
    }
  },
);
