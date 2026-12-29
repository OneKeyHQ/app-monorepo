/** @jest-environment jsdom */

import type { PropsWithChildren } from 'react';

import { act, render, renderHook } from '@testing-library/react';

import type { ISwapInputAmountDraft } from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import {
  EJotaiContextStoreNames,
  settingsAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { jotaiDefaultStore } from '@onekeyhq/kit-bg/src/states/jotai/utils/jotaiDefaultStore';
import { CONTEXT_ATOM_COLD_START_CACHE_KEYS } from '@onekeyhq/shared/src/consts/jotaiConsts';
import { swapDefaultSetTokens } from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import {
  ESwapQuoteKind,
  ESwapSlippageSegmentKey,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';

import {
  swapDefaultConfigStatusAtom,
  swapDeferredQuoteAtom,
  swapFromTokenAmountAtom,
  swapInitialSelectedTokensSyncedAtom,
  swapInputAmountDraftsAtom,
  swapNetworkConfigStatusAtom,
  swapNetworks,
  swapQuoteActionLockAtom,
  swapQuoteFetchingAtom,
  swapSelectFromTokenAtom,
  swapSelectToTokenAtom,
  swapSelectTokenDetailRequestIdAtom,
  swapSelectedFromTokenBalanceAtom,
  swapSelectedTokenBalanceMetaAtom,
  swapSelectedTokensColdStartContextAtom,
  swapStockExecutionTokensAtom,
  swapToAnotherAccountAddressAtom,
  swapToTokenAmountAtom,
  swapTypeSwitchAtom,
  useSwapRecipientAddressSetting,
  useSwapToAnotherAccountSwitch,
} from '../../../states/jotai/contexts/swap/atoms';
import { prepareMarketSwapEntry } from '../../../states/jotai/contexts/swap/prepareSwapProEntry';
import { jotaiContextStore } from '../../../states/jotai/utils/jotaiContextStore';
import { buildMarketEmbeddedSwapInitParams } from '../../Market/MarketDetailV2/layouts/marketEmbeddedSwapUtils';
import { getLatestHomeSelectedAccount } from '../utils/swapHomeSelectedAccountUtils';
import {
  getLastCompleteSwapPair,
  linkSwapStoreToSharedPair,
  resetSwapSharedPair,
} from '../utils/swapSharedPairUtils';
import { resetSwapHistoryRecipient } from '../utils/waitForSwapHistoryRecipientReset';

import { SwapProviderMirror } from './SwapProviderMirror';
import { SwapModalRootProvider } from './SwapRootProvider';

const mockSetSettings = jest.fn();
const mockSettings = {
  swapToAnotherAccountSwitchOn: true,
  swapEnableRecipientAddress: true,
  swapIncognitoMode: false,
};
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  ...jest.requireActual<
    typeof import('@onekeyhq/kit-bg/src/states/jotai/atoms')
  >('@onekeyhq/kit-bg/src/states/jotai/atoms'),
  useSettingsAtom: () => [mockSettings, mockSetSettings],
}));

const mockCancelQuote = jest.fn<void, [string]>();
jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  serviceSwap: { cancelFetchQuoteEvents: (id: string) => mockCancelQuote(id) },
}));

jest.mock('../../../states/jotai/utils/JotaiContextStoreMirrorTracker', () => ({
  JotaiContextStoreMirrorTracker: () => null,
}));

jest.mock('../utils/swapHomeSelectedAccountUtils', () => ({
  getLatestHomeSelectedAccount: jest.fn().mockResolvedValue(undefined),
}));

describe('Market modal initial token selection', () => {
  it('keeps Tab, More and inline token selections in separate scoped caches', () => {
    const tab = jotaiContextStore.prepareStoreForImmediateUse({
      storeName: EJotaiContextStoreNames.swap,
    });
    const more = jotaiContextStore.prepareStoreForImmediateUse({
      storeName: EJotaiContextStoreNames.swapHomeMore,
    });
    const inline = jotaiContextStore.prepareStoreForImmediateUse({
      storeName: EJotaiContextStoreNames.swapHomeToken,
    });
    const token = { networkId: 'evm--1', contractAddress: '', decimals: 18 };
    tab.set(swapSelectFromTokenAtom(), { ...token, symbol: 'TAB' });
    more.set(swapSelectFromTokenAtom(), { ...token, symbol: 'MORE' });
    more.set(swapSelectedTokensColdStartContextAtom(), {
      accountKey: 'wallet-1|account-1|default',
      networkId: 'evm--1',
      swapType: ESwapTabSwitchType.SWAP,
      updatedAt: 1,
      defaultTokenSeed: { fromToken: token },
    });
    inline.set(swapSelectFromTokenAtom(), { ...token, symbol: 'INLINE' });
    const view = render(
      <SwapProviderMirror storeName={EJotaiContextStoreNames.swapHomeMore} />,
    );
    expect(tab.get(swapSelectFromTokenAtom())?.symbol).toBe('TAB');
    expect(more.get(swapSelectFromTokenAtom())?.symbol).toBe('MORE');
    expect(inline.get(swapSelectFromTokenAtom())?.symbol).toBe('INLINE');
    view.unmount();
    const reopened = render(
      <SwapProviderMirror
        storeName={EJotaiContextStoreNames.swapHomeMore}
        homeSelectedAccountOnInit={{
          walletId: 'wallet-1',
          indexedAccountId: 'account-1',
          deriveType: 'default',
          networkId: 'onekeyall--0',
          focusedWallet: 'wallet-1',
          othersWalletAccountId: undefined,
        }}
      />,
    );
    expect(more.get(swapSelectFromTokenAtom())).toBeUndefined();
    expect(tab.get(swapSelectFromTokenAtom())?.symbol).toBe('TAB');
    expect(inline.get(swapSelectFromTokenAtom())?.symbol).toBe('INLINE');
    reopened.unmount();
  });

  it('keeps a manual selection when another Mirror mounts before initialization finishes', () => {
    const storeName = EJotaiContextStoreNames.swapModal;
    const store = jotaiContextStore.getOrCreateStore({ storeName });
    const selectedAccount = {
      walletId: 'wallet-1',
      indexedAccountId: 'account-1',
      networkId: 'evm--1',
      deriveType: 'default',
    };
    const globalCache = globalThis as typeof globalThis & {
      __ONEKEY_CTX_ATOM_SNAPSHOT__?: Record<string, unknown>;
    };
    globalCache.__ONEKEY_CTX_ATOM_SNAPSHOT__ = {
      [`store:accountSelector@home::${CONTEXT_ATOM_COLD_START_CACHE_KEYS.selectedAccountsAtom}`]:
        { 0: selectedAccount },
      [`store:accountSelector@swap::${CONTEXT_ATOM_COLD_START_CACHE_KEYS.selectedAccountsAtom}`]:
        { 0: selectedAccount },
    };
    const manualToken = {
      networkId: 'evm--1',
      contractAddress: '0xmanual',
      symbol: 'MANUAL',
      decimals: 18,
    };
    store.set(swapSelectFromTokenAtom(), manualToken);
    store.set(swapSelectedTokensColdStartContextAtom(), {
      accountKey: 'wallet-1|account-1|default',
      networkId: 'evm--1',
      updatedAt: 1,
    });
    store.set(swapInitialSelectedTokensSyncedAtom(), false);
    const view = render(<SwapProviderMirror storeName={storeName} />);
    expect(store.get(swapSelectFromTokenAtom())).toBe(manualToken);
    expect(store.get(swapSelectToTokenAtom())).toBeUndefined();
    expect(store.get(swapInitialSelectedTokensSyncedAtom())).toBe(false);
    view.unmount();
    delete globalCache.__ONEKEY_CTX_ATOM_SNAPSHOT__;
  });

  afterEach(() => {
    jotaiContextStore.storeCache.clear();
    jotaiContextStore.storeResetRequests.clear();
  });

  const modalStore = EJotaiContextStoreNames.swapModal;
  const payToken = swapDefaultSetTokens['evm--1'].fromToken!;
  const stockToken = {
    networkId: 'evm--1',
    decimals: 18,
    contractAddress: '0xstock',
    symbol: 'AAPLx',
    isStock: true,
  };
  const emptyAmount = { value: '', isInput: false };
  const stockEntry = {
    fromToken: stockToken,
    toToken: payToken,
    swapType: ESwapTabSwitchType.STOCK,
    preserveInputAmounts: true,
  };
  it('opens a network-only Market modal in Swap without replacing the saved pair or amount', () => {
    const store = jotaiContextStore.getOrCreateStore({ storeName: modalStore });
    const { fromToken, toToken } = swapDefaultSetTokens['evm--1'];
    const amount = { value: '0.5', isInput: true };
    store.set(swapTypeSwitchAtom(), ESwapTabSwitchType.LIMIT);
    store.set(swapSelectFromTokenAtom(), fromToken);
    store.set(swapSelectToTokenAtom(), toToken);
    store.set(swapFromTokenAmountAtom(), amount);

    render(<SwapProviderMirror storeName={modalStore} defaultToSwapOnInit />);

    expect(store.get(swapTypeSwitchAtom())).toBe(ESwapTabSwitchType.SWAP);
    expect(store.get(swapSelectFromTokenAtom())).toEqual(fromToken);
    expect(store.get(swapSelectToTokenAtom())).toEqual(toToken);
    expect(store.get(swapFromTokenAmountAtom())).toEqual(amount);
  });

  it('parks the Swap draft separately from the stock sale on a known Market network', () => {
    const store = jotaiContextStore.getOrCreateStore({ storeName: modalStore });
    const sellAmount = { value: '12', isInput: true };
    store.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
    store.set(swapSelectFromTokenAtom(), stockToken);
    store.set(swapSelectToTokenAtom(), swapDefaultSetTokens['evm--1'].toToken);
    store.set(swapFromTokenAmountAtom(), sellAmount);

    const draft = {
      ...swapDefaultSetTokens['evm--1'],
      fromTokenAmount: { value: '3', isInput: true },
      toTokenAmount: emptyAmount,
    };
    store.set(swapInputAmountDraftsAtom(), {
      [ESwapTabSwitchType.SWAP]: draft,
    });
    const pendingSwapDraft = { current: undefined };
    render(
      <SwapProviderMirror
        storeName={modalStore}
        defaultToSwapOnInit
        pendingSwapDraft={pendingSwapDraft}
      />,
    );
    expect(pendingSwapDraft.current).toEqual(draft);
    expect(
      store.get(swapInputAmountDraftsAtom())[ESwapTabSwitchType.SWAP],
    ).toBeUndefined();

    expect(store.get(swapTypeSwitchAtom())).toBe(ESwapTabSwitchType.SWAP);
    expect(store.get(swapSelectFromTokenAtom())).toBeUndefined();
    expect(store.get(swapFromTokenAmountAtom()).value).toBe('');
    expect(
      store.get(swapInputAmountDraftsAtom())[ESwapTabSwitchType.STOCK]
        ?.fromTokenAmount,
    ).toEqual(sellAmount);
  });

  it('opens funding over a stock modal without changing its stock pair or amount', () => {
    const stockStore = jotaiContextStore.getOrCreateStore({
      storeName: modalStore,
    });
    const amount = { value: '12', isInput: true };
    stockStore.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
    stockStore.set(swapSelectFromTokenAtom(), stockToken);
    stockStore.set(swapFromTokenAmountAtom(), amount);
    const storeName = EJotaiContextStoreNames.swapStockFunding;
    render(
      <SwapProviderMirror
        storeName={storeName}
        initialSelectedTokensOnInit={{
          toToken: payToken,
          swapType: ESwapTabSwitchType.SWAP,
          clearInputAmounts: true,
        }}
      />,
    );
    const fundingStore = jotaiContextStore.getOrCreateStore({ storeName });
    expect(fundingStore.get(swapSelectFromTokenAtom())).toBeUndefined();
    expect(fundingStore.get(swapSelectToTokenAtom())).toEqual(payToken);
    expect(stockStore.get(swapTypeSwitchAtom())).toBe(ESwapTabSwitchType.STOCK);
    expect(stockStore.get(swapSelectFromTokenAtom())).toEqual(stockToken);
    expect(stockStore.get(swapFromTokenAmountAtom())).toEqual(amount);
  });

  it('owns the funding recipient switch across editing, clearing and reopening', () => {
    const stockStore = jotaiContextStore.getOrCreateStore({
      storeName: modalStore,
    });
    const recipient = {
      address: 'stock-recipient',
      networkId: payToken.networkId,
      accountInfo: undefined,
    };
    stockStore.set(swapToAnotherAccountAddressAtom(), recipient);
    mockSetSettings.mockClear();
    function Wrapper({ children }: PropsWithChildren) {
      return (
        <SwapProviderMirror
          storeName={EJotaiContextStoreNames.swapStockFunding}
          initialSelectedTokensOnInit={{
            toToken: payToken,
            clearInputAmounts: true,
          }}
        >
          {children}
        </SwapProviderMirror>
      );
    }
    const funding = renderHook(useSwapToAnotherAccountSwitch, {
      wrapper: Wrapper,
    });
    expect(funding.result.current[0]).toBe(false);
    act(() => funding.result.current[1](true));
    expect(funding.result.current[0]).toBe(true);
    act(() => funding.result.current[1](false));
    expect(funding.result.current[0]).toBe(false);
    expect(mockSetSettings).not.toHaveBeenCalled();
    expect(mockSettings.swapToAnotherAccountSwitchOn).toBe(true);
    expect(stockStore.get(swapToAnotherAccountAddressAtom())).toEqual(
      recipient,
    );
    act(() => funding.result.current[1](true));
    funding.unmount();
    const reopened = renderHook(useSwapToAnotherAccountSwitch, {
      wrapper: Wrapper,
    });
    expect(reopened.result.current[0]).toBe(false);
    expect(stockStore.get(swapToAnotherAccountAddressAtom())).toEqual(
      recipient,
    );
  });

  it.each([false, true])(
    'keeps the stock recipient visible and selected when funding changes its setting (privacy mode %s)',
    (swapIncognitoMode) => {
      const globalSettings = settingsAtom.atom();
      const originalSettings = jotaiDefaultStore.get(globalSettings);
      const storeName = EJotaiContextStoreNames.swapStockFunding;
      const stockStore = jotaiContextStore.getOrCreateStore({
        storeName: modalStore,
      });
      const stockRecipient = {
        address: 'stock-recipient',
        networkId: payToken.networkId,
        accountInfo: undefined,
      };
      stockStore.set(swapToAnotherAccountAddressAtom(), stockRecipient);
      jotaiDefaultStore.set(globalSettings, (prev) => ({
        ...prev,
        ...mockSettings,
        swapIncognitoMode,
      }));
      mockSettings.swapIncognitoMode = swapIncognitoMode;
      mockSetSettings.mockClear();
      function useRecipientControls() {
        return {
          setting: useSwapRecipientAddressSetting(),
          recipient: useSwapToAnotherAccountSwitch(),
        };
      }
      function StockWrapper({ children }: PropsWithChildren) {
        return (
          <SwapProviderMirror storeName={modalStore}>
            {children}
          </SwapProviderMirror>
        );
      }
      function FundingWrapper({ children }: PropsWithChildren) {
        return (
          <SwapProviderMirror
            storeName={storeName}
            initialSelectedTokensOnInit={{ toToken: payToken }}
          >
            {children}
          </SwapProviderMirror>
        );
      }
      try {
        const stock = renderHook(useRecipientControls, {
          wrapper: StockWrapper,
        });
        const funding = renderHook(useRecipientControls, {
          wrapper: FundingWrapper,
        });
        expect(funding.result.current.setting[0]).toBe(true);
        act(() => funding.result.current.recipient[1](true));
        act(() => funding.result.current.setting[1](false));
        expect(funding.result.current.setting[0]).toBe(false);
        expect(funding.result.current.recipient[0]).toBe(swapIncognitoMode);
        stock.rerender();
        expect(stock.result.current.setting[0]).toBe(true);
        expect(stock.result.current.recipient[0]).toBe(true);
        expect(stockStore.get(swapToAnotherAccountAddressAtom())).toEqual(
          stockRecipient,
        );
        act(() => funding.result.current.setting[1](true));
        expect(funding.result.current.setting[0]).toBe(true);
        expect(mockSetSettings).not.toHaveBeenCalled();
        expect(
          jotaiDefaultStore.get(globalSettings).swapEnableRecipientAddress,
        ).toBe(true);
      } finally {
        mockSettings.swapIncognitoMode = false;
        jotaiDefaultStore.set(globalSettings, originalSettings);
      }
    },
  );

  it('resets the funding recipient on Trade Again without resetting the stock recipient', async () => {
    const stockStore = jotaiContextStore.getOrCreateStore({
      storeName: modalStore,
    });
    const storeName = EJotaiContextStoreNames.swapStockFunding;
    const fundingStore = jotaiContextStore.getOrCreateStore({ storeName });
    const recipient = {
      address: 'stock-recipient',
      networkId: payToken.networkId,
      accountInfo: undefined,
    };
    stockStore.set(swapToAnotherAccountAddressAtom(), recipient);
    fundingStore.set(swapToAnotherAccountAddressAtom(), {
      ...recipient,
      address: 'funding-recipient',
      enabled: true,
      showCustomRecipient: true,
    });
    const globalReset = jest.spyOn(settingsAtom, 'set');
    try {
      await expect(resetSwapHistoryRecipient(storeName).promise).resolves.toBe(
        true,
      );
      expect(globalReset).not.toHaveBeenCalled();
      expect(fundingStore.get(swapToAnotherAccountAddressAtom())).toMatchObject(
        { enabled: false, address: undefined, showCustomRecipient: true },
      );
      expect(stockStore.get(swapToAnotherAccountAddressAtom())).toEqual(
        recipient,
      );
    } finally {
      globalReset.mockRestore();
    }
  });

  it.each([ESwapTabSwitchType.STOCK, ESwapTabSwitchType.LIMIT])(
    'resets a reused %s modal before an asset entry initializes',
    (previousType) => {
      const storeName = EJotaiContextStoreNames.swapModal;
      const store = jotaiContextStore.getOrCreateStore({ storeName });
      store.set(swapTypeSwitchAtom(), previousType);
      const sol = {
        networkId: 'sol--101',
        contractAddress: '',
        symbol: 'SOL',
        decimals: 9,
        isNative: true,
      };
      const view = render(
        <SwapProviderMirror
          storeName={storeName}
          initialSelectedTokensOnInit={{
            fromToken: sol,
            swapType: ESwapTabSwitchType.SWAP,
          }}
        />,
      );
      expect(store.get(swapTypeSwitchAtom())).toBe(ESwapTabSwitchType.SWAP);
      expect(store.get(swapSelectFromTokenAtom())).toEqual(sol);
      view.unmount();
    },
  );

  it('keeps 0.1 BTC attached to BTC when an embedded bridge draft remounts', () => {
    const storeName = EJotaiContextStoreNames.marketSwap;
    const btc = {
      networkId: 'btc--0',
      contractAddress: '',
      symbol: 'BTC',
      decimals: 8,
      isNative: true,
    };
    const usdc = swapDefaultSetTokens['evm--1'].toToken;
    const first = render(
      <SwapProviderMirror
        storeName={storeName}
        initialSelectedTokensOnInit={{
          fromToken: usdc,
          toToken: btc,
          swapType: ESwapTabSwitchType.BRIDGE,
        }}
      />,
    );
    const store = jotaiContextStore.getOrCreateStore({ storeName });
    act(() => {
      store.set(swapSelectFromTokenAtom(), btc);
      store.set(swapSelectToTokenAtom(), usdc);
      store.set(swapFromTokenAmountAtom(), { value: '0.1', isInput: true });
    });
    const inputDraft: ISwapInputAmountDraft = {
      fromToken: store.get(swapSelectFromTokenAtom()),
      toToken: store.get(swapSelectToTokenAtom()),
      fromTokenAmount: store.get(swapFromTokenAmountAtom()),
      toTokenAmount: store.get(swapToTokenAmountAtom()),
    };
    first.unmount();

    const entry = buildMarketEmbeddedSwapInitParams({
      defaultTokens: [],
      inputDraft,
      swapToken: btc,
    });
    const reopened = render(
      <SwapProviderMirror
        storeName={storeName}
        initialSelectedTokensOnInit={{
          fromToken: entry?.importFromToken,
          toToken: entry?.importToToken,
          swapType: entry?.swapTabSwitchType,
          inputAmountDraft: inputDraft,
        }}
      />,
    );

    expect(store.get(swapSelectFromTokenAtom())).toEqual(btc);
    expect(store.get(swapSelectToTokenAtom())).toEqual(usdc);
    expect(store.get(swapFromTokenAmountAtom())).toEqual({
      value: '0.1',
      isInput: true,
    });
    reopened.unmount();
  });

  it.each([false, true])(
    'preserves amounts only for the same pair (changed=%s)',
    (changed) => {
      const storeName = EJotaiContextStoreNames.swapModal;
      const token = {
        networkId: 'evm--1',
        contractAddress: '0xmarket',
        symbol: 'MARKET',
        decimals: 18,
      };
      prepareMarketSwapEntry({
        defaultTokens: [swapDefaultSetTokens['evm--1'].toToken!],
        direction: 'from',
        storeName,
        token,
      });
      const store = jotaiContextStore.getOrCreateStore({ storeName });
      store.set(swapFromTokenAmountAtom(), { value: '12', isInput: true });
      store.set(swapToTokenAmountAtom(), { value: '24', isInput: false });
      const entry = prepareMarketSwapEntry({
        defaultTokens: [swapDefaultSetTokens['evm--1'].toToken!],
        direction: 'from',
        storeName,
        token: changed ? { ...token, contractAddress: '0xother' } : token,
      });
      const view = render(
        <SwapProviderMirror
          storeName={storeName}
          initialSelectedTokensOnInit={{ ...entry, preserveInputAmounts: true }}
        />,
      );
      expect(store.get(swapFromTokenAmountAtom()).value).toBe(
        changed ? '' : '12',
      );
      expect(store.get(swapToTokenAmountAtom()).value).toBe(
        changed ? '' : '24',
      );
      view.unmount();
    },
  );

  it.each(['from', 'to'] as const)(
    'preserves an entered amount when reopening the same incomplete pair with %s missing',
    (missingSide) => {
      const storeName = EJotaiContextStoreNames.swapModal;
      const token = {
        networkId: 'evm--1',
        contractAddress: '0xmarket',
        symbol: 'MARKET',
        decimals: 18,
      };
      const entry = {
        fromToken: missingSide === 'from' ? undefined : token,
        toToken: missingSide === 'to' ? undefined : token,
        preserveInputAmounts: true,
      };
      const first = render(
        <SwapProviderMirror
          storeName={storeName}
          initialSelectedTokensOnInit={entry}
        />,
      );
      const store = jotaiContextStore.getOrCreateStore({ storeName });
      store.set(swapFromTokenAmountAtom(), { value: '12', isInput: true });
      store.set(swapToTokenAmountAtom(), { value: '24', isInput: false });
      first.unmount();
      const reopened = render(
        <SwapProviderMirror
          storeName={storeName}
          initialSelectedTokensOnInit={entry}
        />,
      );
      expect(store.get(swapFromTokenAmountAtom())).toEqual({
        value: '12',
        isInput: true,
      });
      expect(store.get(swapToTokenAmountAtom())).toEqual({
        value: '24',
        isInput: false,
      });
      reopened.unmount();
    },
  );

  it('opens Sell over a prior Buy pair and clears only the stock draft on a Max reopen', () => {
    const store = jotaiContextStore.getOrCreateStore({ storeName: modalStore });
    const openSell = (clearInputAmounts = false) =>
      render(
        <SwapProviderMirror
          storeName={modalStore}
          initialSelectedTokensOnInit={{ ...stockEntry, clearInputAmounts }}
        />,
      );
    const buyPair = { fromToken: payToken, toToken: stockToken };
    store.set(swapTypeSwitchAtom(), stockEntry.swapType);
    store.set(swapSelectFromTokenAtom(), buyPair.fromToken);
    store.set(swapSelectToTokenAtom(), buyPair.toToken);
    store.set(swapStockExecutionTokensAtom(), { ...buyPair, syncId: 1 });

    const sell = openSell();
    expect(store.get(swapStockExecutionTokensAtom())).toBeUndefined();
    expect(store.get(swapSelectFromTokenAtom())).toEqual(stockToken);
    expect(store.get(swapSelectToTokenAtom())).toEqual(payToken);
    const draft = {
      fromToken: stockToken,
      toToken: payToken,
      fromTokenAmount: { value: '12', isInput: true },
      toTokenAmount: { value: '24', isInput: false },
    };
    store.set(swapFromTokenAmountAtom(), draft.fromTokenAmount);
    store.set(swapToTokenAmountAtom(), draft.toTokenAmount);
    store.set(swapInputAmountDraftsAtom(), {
      [ESwapTabSwitchType.STOCK]: draft,
      [ESwapTabSwitchType.SWAP]: draft,
    });
    sell.unmount();
    openSell(true);
    expect(store.get(swapFromTokenAmountAtom())).toEqual(emptyAmount);
    expect(store.get(swapToTokenAmountAtom())).toEqual(emptyAmount);
    const drafts = store.get(swapInputAmountDraftsAtom());
    expect(drafts[ESwapTabSwitchType.STOCK]).toBeUndefined();
    expect(drafts[ESwapTabSwitchType.SWAP]).toBe(draft);
  });

  it.each(['from', 'to'] as const)(
    'keeps the %s trade pair after the no-wallet cold-start read completes',
    async (direction) => {
      const storeName = EJotaiContextStoreNames.swapModal;
      const entry = prepareMarketSwapEntry({
        defaultTokens: [swapDefaultSetTokens['evm--1'].toToken!],
        direction,
        storeName,
        token: {
          networkId: 'evm--1',
          contractAddress: '0xmarket',
          symbol: 'MARKET',
          decimals: 18,
        },
      });
      const store = jotaiContextStore.getOrCreateStore({ storeName });

      const view = render(
        <>
          <SwapModalRootProvider />
          <SwapProviderMirror
            storeName={storeName}
            initialSelectedTokensOnInit={entry}
          />
        </>,
      );
      await act(async () => {
        await Promise.resolve();
      });

      expect(getLatestHomeSelectedAccount).toHaveBeenCalled();
      expect(store.get(swapSelectFromTokenAtom())).toEqual(entry.fromToken);
      expect(store.get(swapSelectToTokenAtom())).toEqual(entry.toToken);
      expect(store.get(swapInitialSelectedTokensSyncedAtom())).toBe(true);
      view.unmount();
    },
  );
});

describe('a draft that belongs to one account', () => {
  const storeName = EJotaiContextStoreNames.swapHomeTradePanel;
  const ownerA = 'wallet-1|account-1|default';
  const ownerB = 'wallet-1|account-2|default';
  const eth = {
    networkId: 'evm--1',
    contractAddress: '',
    symbol: 'ETH',
    decimals: 18,
    isNative: true,
  };

  function leaveDraftFor(owner: string) {
    const view = render(
      <SwapProviderMirror storeName={storeName} draftOwnerKey={owner} />,
    );
    const store = jotaiContextStore.prepareStoreForImmediateUse({ storeName });
    act(() => {
      store.set(swapSelectFromTokenAtom(), eth);
      store.set(swapFromTokenAmountAtom(), { value: '1.5', isInput: true });
      store.set(swapInitialSelectedTokensSyncedAtom(), true);
    });
    view.unmount();
    return store;
  }

  it('keeps the draft when the same account mounts the form again', () => {
    const store = leaveDraftFor(ownerA);
    const view = render(
      <SwapProviderMirror storeName={storeName} draftOwnerKey={ownerA} />,
    );
    expect(store.get(swapSelectFromTokenAtom())).toEqual(eth);
    expect(store.get(swapFromTokenAmountAtom()).value).toBe('1.5');
    view.unmount();
  });

  it('starts the draft over for another account and keeps its pair', () => {
    const store = leaveDraftFor(ownerA);
    const context = {
      accountKey: ownerA,
      networkId: eth.networkId,
      swapType: ESwapTabSwitchType.SWAP,
      updatedAt: 1,
    };
    act(() => {
      store.set(swapSelectedTokensColdStartContextAtom(), context);
      store.set(swapSelectedFromTokenBalanceAtom(), '2');
    });
    const view = render(
      <SwapProviderMirror storeName={storeName} draftOwnerKey={ownerB} />,
    );
    expect(store.get(swapSelectFromTokenAtom())).toEqual(eth);
    expect(store.get(swapFromTokenAmountAtom()).value).toBe('');
    expect(store.get(swapSelectedFromTokenBalanceAtom())).toBe('');
    // The pair is the new account's, and nothing waits on defaults.
    expect(store.get(swapSelectedTokensColdStartContextAtom())).toEqual({
      ...context,
      accountKey: ownerB,
    });
    expect(store.get(swapInitialSelectedTokensSyncedAtom())).toBe(true);
    view.unmount();
  });

  it('loads the default pair for another account when none was selected', () => {
    const store = leaveDraftFor(ownerA);
    act(() => {
      store.set(swapSelectFromTokenAtom(), undefined);
    });
    const view = render(
      <SwapProviderMirror storeName={storeName} draftOwnerKey={ownerB} />,
    );
    expect(store.get(swapSelectFromTokenAtom())).toBeUndefined();
    expect(store.get(swapFromTokenAmountAtom()).value).toBe('');
    expect(store.get(swapInitialSelectedTokensSyncedAtom())).toBe(false);
    view.unmount();
  });

  it('leaves forms without an owner as they were', () => {
    const store = leaveDraftFor(ownerA);
    const view = render(<SwapProviderMirror storeName={storeName} />);
    expect(store.get(swapSelectFromTokenAtom())).toEqual(eth);
    view.unmount();
  });
});

describe('a draft that was made on one Home network', () => {
  const storeName = EJotaiContextStoreNames.swapHomeTradePanel;
  const ownerA = 'wallet-1|account-1|default';
  const ownerB = 'wallet-1|account-2|default';
  const arbitrum = 'evm--42161';
  const bsc = 'evm--56';
  const arb = {
    networkId: arbitrum,
    contractAddress: '0x912ce59144191c1204e64559fe8253a0e49e6548',
    symbol: 'ARB',
    decimals: 18,
  };
  const chosenContext = {
    accountKey: ownerA,
    networkId: arbitrum,
    swapType: ESwapTabSwitchType.SWAP,
    updatedAt: 1,
  };

  function leaveChosenPairOn(
    networkId: string | undefined,
    defaultConfigStatus: 'pending' | 'success' = 'success',
  ) {
    const view = render(
      <SwapProviderMirror
        storeName={storeName}
        draftOwnerKey={ownerA}
        draftNetworkId={networkId}
      />,
    );
    const store = jotaiContextStore.prepareStoreForImmediateUse({ storeName });
    act(() => {
      store.set(swapDefaultConfigStatusAtom(), defaultConfigStatus);
      store.set(swapSelectFromTokenAtom(), arb);
      store.set(swapSelectToTokenAtom(), undefined);
      store.set(swapSelectedTokensColdStartContextAtom(), chosenContext);
      store.set(swapFromTokenAmountAtom(), { value: '1.5', isInput: true });
      store.set(swapSelectedFromTokenBalanceAtom(), '2');
      store.set(swapInitialSelectedTokensSyncedAtom(), true);
    });
    view.unmount();
    return store;
  }

  function mountOn(owner: string, networkId: string | undefined) {
    return render(
      <SwapProviderMirror
        storeName={storeName}
        draftOwnerKey={owner}
        draftNetworkId={networkId}
      />,
    );
  }

  it('keeps a chosen pair when the form mounts again on the same network', () => {
    const store = leaveChosenPairOn(arbitrum);
    const view = mountOn(ownerA, arbitrum);
    expect(store.get(swapSelectFromTokenAtom())).toEqual(arb);
    expect(store.get(swapFromTokenAmountAtom()).value).toBe('1.5');
    expect(store.get(swapSelectedTokensColdStartContextAtom())).toEqual(
      chosenContext,
    );
    view.unmount();
  });

  function leaveCompletePairOn(networkId: string) {
    resetSwapSharedPair();
    const store = leaveChosenPairOn(networkId);
    store.set(swapNetworkConfigStatusAtom(), 'success');
    store.set(swapNetworks(), [
      {
        networkId: arbitrum,
        name: 'Arbitrum',
        symbol: 'ETH',
        supportSingleSwap: true,
      },
    ]);
    const usdc = { ...arb, contractAddress: '0x02', symbol: 'USDC' };
    store.set(swapSelectToTokenAtom(), usdc);
    return { store, usdc };
  }

  it.each([
    { owner: ownerA, status: 'success' },
    { owner: ownerB, status: 'success' },
    { owner: ownerA, status: 'failed' },
  ] as const)(
    'only paints the last complete pair for its owner on unsupported Home ($owner, initial defaults $status)',
    async ({ owner, status }) => {
      const { store, usdc } = leaveCompletePairOn(arbitrum);
      store.set(swapDefaultConfigStatusAtom(), status);
      const unlink = linkSwapStoreToSharedPair({ store, storeName });
      const refreshed = { ...usdc, logoURI: 'https://example.com/usdc.png' };
      store.set(swapSelectToTokenAtom(), { ...refreshed, balanceParsed: '1' });
      await Promise.resolve();
      unlink();
      const view = mountOn(owner, 'algo--4160');
      expect(store.get(swapSelectFromTokenAtom())).toEqual(
        owner === ownerA ? arb : undefined,
      );
      expect(store.get(swapSelectToTokenAtom())).toEqual(
        owner === ownerA ? refreshed : undefined,
      );
      expect(store.get(swapFromTokenAmountAtom()).value).toBe('');
      view.unmount();
      store.set(swapNetworks(), []);
      resetSwapSharedPair();
      store.set(swapNetworkConfigStatusAtom(), 'pending');
    },
  );

  it.each([true, false])(
    'keeps the pair for the new owner on the next network without waiting for token details (linked=%s)',
    async (linked) => {
      const { store, usdc } = leaveCompletePairOn(arbitrum);
      let unlink = linkSwapStoreToSharedPair({ store, storeName });
      if (!linked) unlink();
      const next = mountOn(ownerB, arbitrum);
      if (!linked) unlink = linkSwapStoreToSharedPair({ store, storeName });
      await Promise.resolve();
      next.unmount();
      unlink();
      const view = mountOn(ownerB, 'algo--4160');
      expect(store.get(swapSelectFromTokenAtom())).toEqual(arb);
      expect(store.get(swapSelectToTokenAtom())).toEqual(usdc);
      expect(
        store.get(swapSelectedTokensColdStartContextAtom())?.accountKey,
      ).toBe(ownerB);
      view.unmount();
      store.set(swapNetworks(), []);
      store.set(swapNetworkConfigStatusAtom(), 'pending');
      resetSwapSharedPair();
    },
  );

  it.each(['success', 'pending', 'failed'] as const)(
    'isolates the previous account on the same unsupported network before linking the shared pair (%s)',
    (status) => {
      const networkId = 'algo--4160';
      const { store } = leaveCompletePairOn(networkId);
      const detach = linkSwapStoreToSharedPair({ store, storeName });
      detach();
      store.set(swapNetworkConfigStatusAtom(), status);
      const view = mountOn(ownerB, networkId);
      const expectIsolated = () => {
        expect(getLastCompleteSwapPair()?.accountKey).toBe(ownerA);
        expect(store.get(swapSelectFromTokenAtom())).toBeUndefined();
        expect(store.get(swapSelectToTokenAtom())).toBeUndefined();
        expect(
          store.get(swapSelectedTokensColdStartContextAtom()),
        ).toBeUndefined();
        expect(store.get(swapInitialSelectedTokensSyncedAtom())).toBe(false);
        expect(store.get(swapFromTokenAmountAtom()).value).toBe('');
      };
      expectIsolated();
      const unlink = linkSwapStoreToSharedPair({ store, storeName });
      expectIsolated();
      unlink();
      view.unmount();
      store.set(swapNetworks(), []);
      store.set(swapNetworkConfigStatusAtom(), 'pending');
      resetSwapSharedPair();
    },
  );

  it('keeps both tokens across two unsupported networks during refresh', () => {
    const { store, usdc } = leaveCompletePairOn(arbitrum);
    linkSwapStoreToSharedPair({ store, storeName })();
    mountOn(ownerA, 'evm--1313161554').unmount();
    store.set(swapNetworkConfigStatusAtom(), 'pending');
    store.set(swapDefaultConfigStatusAtom(), 'pending');
    const view = mountOn(ownerA, 'algo--4160');
    expect(store.get(swapSelectFromTokenAtom())).toEqual(arb);
    expect(store.get(swapSelectToTokenAtom())).toEqual(usdc);
    expect(
      store.get(swapSelectedTokensColdStartContextAtom())?.accountKey,
    ).toBe(ownerA);
    view.unmount();
    store.set(swapNetworks(), []);
    resetSwapSharedPair();
  });

  it('invalidates the old request, recipient and balance on a network change', () => {
    const store = leaveChosenPairOn(arbitrum);
    store.set(swapQuoteActionLockAtom(), {
      actionLock: true,
      quoteRequestId: 'previous',
    });
    store.set(swapDeferredQuoteAtom(), {
      args: [{ key: ESwapSlippageSegmentKey.AUTO, value: 0.5 }],
      type: ESwapTabSwitchType.SWAP,
      fromToken: arb,
      toToken: { ...arb, symbol: 'USDC', contractAddress: '0x02' },
      amount: '1.5',
      kind: ESwapQuoteKind.SELL,
      usesQuoteSnapshot: false,
    });
    store.set(swapQuoteFetchingAtom(), true);
    store.set(swapToAnotherAccountAddressAtom(), {
      networkId: arbitrum,
      address: 'custom',
      accountInfo: undefined,
    });
    store.set(swapSelectedTokenBalanceMetaAtom(), {
      from: { unverified: true },
      to: { unverified: true },
    });
    const previousRequests = store.get(swapSelectTokenDetailRequestIdAtom());
    const view = mountOn(ownerA, 'algo--4160');
    expect(
      store.get(swapSelectTokenDetailRequestIdAtom()).from,
    ).toBeGreaterThan(previousRequests.from);
    expect(mockCancelQuote).toHaveBeenCalledWith('previous');
    expect(store.get(swapDeferredQuoteAtom())).toBeUndefined();
    expect(store.get(swapQuoteActionLockAtom()).quoteRequestId).toBeUndefined();
    expect(store.get(swapQuoteFetchingAtom())).toBe(false);
    expect(
      store.get(swapToAnotherAccountAddressAtom()).address,
    ).toBeUndefined();
    expect(store.get(swapSelectedTokenBalanceMetaAtom()).from.unverified).toBe(
      false,
    );
    expect(store.get(swapFromTokenAmountAtom()).value).toBe('');
    view.unmount();
  });

  it('replaces a chosen pair with the default pair of another network', () => {
    const store = leaveChosenPairOn(arbitrum);
    const view = mountOn(ownerA, bsc);
    expect(store.get(swapSelectFromTokenAtom())).toEqual(
      swapDefaultSetTokens[bsc].fromToken,
    );
    expect(store.get(swapSelectToTokenAtom())).toEqual(
      swapDefaultSetTokens[bsc].toToken,
    );
    expect(store.get(swapFromTokenAmountAtom()).value).toBe('');
    expect(store.get(swapSelectedFromTokenBalanceAtom())).toBe('');
    // The new pair is an automatic default of this account on this network,
    // and nothing waits on defaults.
    expect(store.get(swapSelectedTokensColdStartContextAtom())).toEqual(
      expect.objectContaining({
        accountKey: ownerA,
        networkId: bsc,
        defaultTokenSeed: expect.objectContaining({
          fromToken: expect.objectContaining({ networkId: bsc }),
        }),
      }),
    );
    expect(store.get(swapInitialSelectedTokensSyncedAtom())).toBe(true);
    view.unmount();
  });

  it('gives the default pair to the new account when both change at once', () => {
    const store = leaveChosenPairOn(arbitrum);
    const view = mountOn(ownerB, bsc);
    expect(store.get(swapSelectFromTokenAtom())).toEqual(
      swapDefaultSetTokens[bsc].fromToken,
    );
    expect(
      store.get(swapSelectedTokensColdStartContextAtom())?.accountKey,
    ).toBe(ownerB);
    view.unmount();
  });

  it('keeps the pair for another account on the same network', () => {
    const store = leaveChosenPairOn(arbitrum);
    const view = mountOn(ownerB, arbitrum);
    expect(store.get(swapSelectFromTokenAtom())).toEqual(arb);
    expect(store.get(swapFromTokenAmountAtom()).value).toBe('');
    expect(store.get(swapSelectedTokensColdStartContextAtom())).toEqual({
      ...chosenContext,
      accountKey: ownerB,
    });
    view.unmount();
  });

  it('empties the pair for another network while the default config loads', () => {
    const store = leaveChosenPairOn(arbitrum, 'pending');
    const view = mountOn(ownerA, bsc);
    expect(store.get(swapSelectFromTokenAtom())).toBeUndefined();
    expect(store.get(swapSelectedTokensColdStartContextAtom())).toBeUndefined();
    expect(store.get(swapFromTokenAmountAtom()).value).toBe('');
    expect(store.get(swapInitialSelectedTokensSyncedAtom())).toBe(false);
    view.unmount();
  });

  // The column can be hidden while Home moves on (a narrow window, a wallet
  // without the column) and come back on another network, while the Trade tab
  // still shares the pair that was chosen before.
  describe('while the Trade tab shares the pair chosen before', () => {
    let unlinks: (() => void)[] = [];
    let trade: ReturnType<typeof jotaiContextStore.prepareStoreForImmediateUse>;
    beforeEach(() => {
      resetSwapSharedPair();
      trade = jotaiContextStore.prepareStoreForImmediateUse({
        storeName: EJotaiContextStoreNames.swap,
      });
      trade.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
      trade.set(swapSelectFromTokenAtom(), arb);
      trade.set(swapSelectToTokenAtom(), undefined);
      trade.set(swapSelectedTokensColdStartContextAtom(), chosenContext);
      unlinks = [
        linkSwapStoreToSharedPair({
          store: trade,
          storeName: EJotaiContextStoreNames.swap,
        }),
      ];
    });
    afterEach(() => {
      unlinks.forEach((unlink) => unlink());
      resetSwapSharedPair();
    });

    it('loads the default pair of another network and hands it to the Trade tab', async () => {
      const store = leaveChosenPairOn(arbitrum);
      const view = mountOn(ownerA, bsc);
      expect(store.get(swapSelectFromTokenAtom())).toEqual(
        swapDefaultSetTokens[bsc].fromToken,
      );
      unlinks.push(linkSwapStoreToSharedPair({ store, storeName }));
      expect(store.get(swapSelectFromTokenAtom())).toEqual(
        swapDefaultSetTokens[bsc].fromToken,
      );
      expect(trade.get(swapSelectFromTokenAtom())).toEqual(
        swapDefaultSetTokens[bsc].fromToken,
      );
      view.unmount();
    });

    it('waits for the default pair of another network instead of taking the shared pair', async () => {
      const store = leaveChosenPairOn(arbitrum, 'pending');
      const view = mountOn(ownerA, bsc);
      expect(store.get(swapSelectFromTokenAtom())).toBeUndefined();
      unlinks.push(linkSwapStoreToSharedPair({ store, storeName }));
      expect(store.get(swapSelectFromTokenAtom())).toBeUndefined();
      expect(trade.get(swapSelectFromTokenAtom())).toEqual(arb);
      // The default pair arrives and is handed on.
      act(() => {
        store.set(
          swapSelectFromTokenAtom(),
          swapDefaultSetTokens[bsc].fromToken,
        );
        store.set(swapSelectToTokenAtom(), swapDefaultSetTokens[bsc].toToken);
      });
      await act(async () => {});
      expect(trade.get(swapSelectFromTokenAtom())).toEqual(
        swapDefaultSetTokens[bsc].fromToken,
      );
      view.unmount();
    });

    it('still starts from the shared pair on the same network', () => {
      const store = leaveChosenPairOn(arbitrum);
      // The column was linked while it showed, then hidden.
      linkSwapStoreToSharedPair({ store, storeName })();
      act(() => {
        store.set(swapSelectFromTokenAtom(), undefined);
        store.set(swapSelectedTokensColdStartContextAtom(), undefined);
      });
      const view = mountOn(ownerA, arbitrum);
      expect(store.get(swapSelectFromTokenAtom())).toEqual(arb);
      view.unmount();
    });
  });

  it('does not read an unknown network as another network', () => {
    const store = leaveChosenPairOn(arbitrum);
    const unknown = mountOn(ownerA, undefined);
    expect(store.get(swapSelectFromTokenAtom())).toEqual(arb);
    unknown.unmount();
    const known = mountOn(ownerA, arbitrum);
    expect(store.get(swapSelectFromTokenAtom())).toEqual(arb);
    expect(store.get(swapFromTokenAmountAtom()).value).toBe('1.5');
    known.unmount();
  });
});
