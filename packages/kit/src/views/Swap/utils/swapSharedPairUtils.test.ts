import { createStore } from 'jotai';

import { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import {
  ESwapTabSwitchType,
  type ISwapToken,
} from '@onekeyhq/shared/types/swap/types';

import {
  swapFromTokenAmountAtom,
  swapLastNonLimitSelectedTokensAtom,
  swapSelectFromTokenAtom,
  swapSelectToTokenAtom,
  swapSelectedFromTokenBalanceAtom,
  swapSelectedToTokenBalanceAtom,
  swapSelectedTokenBalanceMetaAtom,
  swapSelectedTokensColdStartContextAtom,
  swapTypeSwitchAtom,
} from '../../../states/jotai/contexts/swap/atoms';

import {
  adoptSwapSharedPairBeforeLink,
  getLastCompleteSwapPair,
  getSwapSharedPair,
  linkSwapStoreToSharedPair,
  resetSwapSharedPair,
  startSwapStoreFromOwnPair,
} from './swapSharedPairUtils';

jest.mock('../../../background/instance/backgroundApiProxy', () => ({}));

const arbitrum = 'evm--42161';
const bsc = 'evm--56';
const token = (symbol: string, contractAddress: string): ISwapToken => ({
  networkId: arbitrum,
  contractAddress,
  symbol,
  decimals: 18,
  name: symbol,
});
const eth = { ...token('ETH', ''), isNative: true };
const usdt = token('USDT', '0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9');
const usdc = token('USDC', '0xaf88d065e77c8cc2239327c5edb3a432268e5831');
const arb = token('ARB', '0x912ce59144191c1204e64559fe8253a0e49e6548');
const wbtc = token('WBTC', '0x2f2a2543b76a4166549f7aab2e75bef0aefc5b0f');
const tsla = { ...token('TSLA', '0x00000000000000000000000000000000000000aa') };

const ownerKey = 'wallet-1|account-1|default';
const chosenContext = {
  accountKey: ownerKey,
  networkId: arbitrum,
  swapType: ESwapTabSwitchType.SWAP,
  updatedAt: 1,
};
const defaultContext = {
  ...chosenContext,
  defaultTokenSeed: {
    fromToken: { networkId: arbitrum, contractAddress: '' },
    toToken: { networkId: arbitrum, contractAddress: usdc.contractAddress },
  },
};

type IStore = ReturnType<typeof createStore>;

function createSwapStore({
  fromToken,
  toToken,
  context,
  swapType = ESwapTabSwitchType.SWAP,
}: {
  fromToken?: ISwapToken;
  toToken?: ISwapToken;
  context?: typeof chosenContext;
  swapType?: ESwapTabSwitchType;
} = {}) {
  const store = createStore();
  store.set(swapTypeSwitchAtom(), swapType);
  store.set(swapSelectFromTokenAtom(), fromToken);
  store.set(swapSelectToTokenAtom(), toToken);
  store.set(swapSelectedTokensColdStartContextAtom(), context);
  return store;
}

const readPair = (store: IStore) => [
  store.get(swapSelectFromTokenAtom())?.symbol,
  store.get(swapSelectToTokenAtom())?.symbol,
];

// A pair change is handed over in a microtask.
const settle = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

describe('one Swap & Bridge pair for the Trade tab and the Home column', () => {
  const unlinks: (() => void)[] = [];
  const linkTrade = (store: IStore) =>
    unlinks.push(
      linkSwapStoreToSharedPair({
        store,
        storeName: EJotaiContextStoreNames.swap,
      }),
    );
  const linkPanel = (store: IStore) =>
    unlinks.push(
      linkSwapStoreToSharedPair({
        store,
        storeName: EJotaiContextStoreNames.swapHomeTradePanel,
      }),
    );

  beforeEach(() => {
    resetSwapSharedPair();
  });
  afterEach(() => {
    unlinks.splice(0).forEach((unlink) => unlink());
  });

  function linkBothOn(pair: { fromToken: ISwapToken; toToken: ISwapToken }) {
    const trade = createSwapStore({ ...pair, context: chosenContext });
    const panel = createSwapStore({ ...pair, context: chosenContext });
    linkTrade(trade);
    linkPanel(panel);
    return { trade, panel };
  }

  it('gives the Home column the pair the Trade tab already has', () => {
    const trade = createSwapStore({
      fromToken: arb,
      toToken: usdt,
      context: chosenContext,
    });
    const panel = createSwapStore({
      fromToken: eth,
      toToken: usdc,
      context: defaultContext,
    });
    linkTrade(trade);
    linkPanel(panel);
    expect(readPair(panel)).toEqual(['ARB', 'USDT']);
    expect(panel.get(swapSelectedTokensColdStartContextAtom())).toEqual(
      chosenContext,
    );
    expect(readPair(trade)).toEqual(['ARB', 'USDT']);
  });

  it('hands a pair chosen in the Trade tab to the Home column', async () => {
    const { trade, panel } = linkBothOn({ fromToken: eth, toToken: usdt });
    trade.set(swapSelectFromTokenAtom(), arb);
    await settle();
    expect(readPair(panel)).toEqual(['ARB', 'USDT']);
  });

  it('updates only the retained pair owner when Home changes accounts', async () => {
    const { trade, panel } = linkBothOn({ fromToken: eth, toToken: usdt });
    const original = getSwapSharedPair();
    const accountKey = 'wallet-1|account-2|default';
    panel.set(swapSelectedTokensColdStartContextAtom(), {
      ...chosenContext,
      accountKey,
    });
    await settle();
    expect(getLastCompleteSwapPair()?.accountKey).toBe(accountKey);
    expect(getSwapSharedPair()).toBe(original);
    expect(trade.get(swapSelectedTokensColdStartContextAtom())).toEqual(
      chosenContext,
    );

    trade.set(swapSelectedTokensColdStartContextAtom(), {
      ...chosenContext,
      updatedAt: 2,
    });
    panel.set(swapSelectToTokenAtom(), undefined);
    panel.set(swapSelectedTokensColdStartContextAtom(), chosenContext);
    await settle();
    expect(getLastCompleteSwapPair()?.accountKey).toBe(accountKey);
  });

  it('hands a pair chosen in the Home column to the Trade tab', async () => {
    const { trade, panel } = linkBothOn({ fromToken: eth, toToken: usdt });
    panel.set(swapSelectToTokenAtom(), wbtc);
    await settle();
    expect(readPair(trade)).toEqual(['ETH', 'WBTC']);
  });

  it('hands over both tokens and the context of one change together', async () => {
    const { trade, panel } = linkBothOn({ fromToken: eth, toToken: usdt });
    const seenPairs: (string | undefined)[][] = [];
    panel.sub(swapSelectFromTokenAtom(), () => seenPairs.push(readPair(panel)));
    panel.sub(swapSelectToTokenAtom(), () => seenPairs.push(readPair(panel)));
    trade.set(swapSelectFromTokenAtom(), eth);
    trade.set(swapSelectToTokenAtom(), usdc);
    trade.set(swapSelectedTokensColdStartContextAtom(), defaultContext);
    await settle();
    expect(seenPairs).toEqual([['ETH', 'USDC']]);
    expect(panel.get(swapSelectedTokensColdStartContextAtom())).toEqual(
      defaultContext,
    );
  });

  it('hands a flipped cross-chain pair over with the network of its new pay token', async () => {
    const bnb = { ...eth, networkId: bsc, symbol: 'BNB' };
    const { trade, panel } = linkBothOn({ fromToken: eth, toToken: bnb });
    // Flipping sets the two tokens; the form brings the context in line with
    // the new pay token afterwards, when the pair has been handed on already.
    panel.set(swapSelectFromTokenAtom(), bnb);
    panel.set(swapSelectToTokenAtom(), eth);
    await settle();
    expect(readPair(trade)).toEqual(['BNB', 'ETH']);
    expect(trade.get(swapSelectedTokensColdStartContextAtom())).toEqual({
      ...chosenContext,
      networkId: bsc,
    });
  });

  it('leaves the all-networks context of a handed-over pair as it is', async () => {
    const allNetworksContext = {
      ...chosenContext,
      networkId: 'onekeyall--0',
    };
    const trade = createSwapStore({
      fromToken: eth,
      toToken: usdt,
      context: allNetworksContext,
    });
    const panel = createSwapStore({
      fromToken: eth,
      toToken: usdt,
      context: allNetworksContext,
    });
    linkTrade(trade);
    linkPanel(panel);
    panel.set(swapSelectFromTokenAtom(), { ...eth, networkId: bsc });
    await settle();
    expect(trade.get(swapSelectFromTokenAtom())?.networkId).toBe(bsc);
    expect(trade.get(swapSelectedTokensColdStartContextAtom())).toEqual(
      allNetworksContext,
    );
  });

  it('keeps what was typed and drops the balance of a replaced token', async () => {
    const { trade, panel } = linkBothOn({ fromToken: eth, toToken: usdt });
    panel.set(swapFromTokenAmountAtom(), { value: '0.5', isInput: true });
    panel.set(swapSelectedFromTokenBalanceAtom(), '2');
    panel.set(swapSelectedToTokenBalanceAtom(), '30');
    const fromBalanceOwner = { tokenKey: 'eth', unverified: false };
    panel.set(swapSelectedTokenBalanceMetaAtom(), {
      from: fromBalanceOwner,
      to: { tokenKey: 'usdt', unverified: false },
    });
    trade.set(swapSelectToTokenAtom(), wbtc);
    await settle();
    expect(readPair(panel)).toEqual(['ETH', 'WBTC']);
    expect(panel.get(swapFromTokenAmountAtom()).value).toBe('0.5');
    expect(panel.get(swapSelectedFromTokenBalanceAtom())).toBe('2');
    expect(panel.get(swapSelectedToTokenBalanceAtom())).toBe('');
    // The record of whose balance it was goes with the balance, or a later
    // return to USDT would read the emptied figure as a verified one.
    expect(panel.get(swapSelectedTokenBalanceMetaAtom())).toEqual({
      from: fromBalanceOwner,
      to: { unverified: false },
    });
  });

  it('does not hand over a form emptied to wait for its default pair', async () => {
    const { trade, panel } = linkBothOn({ fromToken: eth, toToken: usdt });
    panel.set(swapSelectFromTokenAtom(), undefined);
    panel.set(swapSelectToTokenAtom(), undefined);
    await settle();
    expect(readPair(trade)).toEqual(['ETH', 'USDT']);
    panel.set(swapSelectFromTokenAtom(), eth);
    panel.set(swapSelectToTokenAtom(), usdc);
    await settle();
    expect(readPair(trade)).toEqual(['ETH', 'USDC']);
  });

  it('leaves the Limit pair on screen and keeps the shared pair for Swap', async () => {
    const { trade, panel } = linkBothOn({ fromToken: eth, toToken: usdt });
    trade.set(swapTypeSwitchAtom(), ESwapTabSwitchType.LIMIT);
    trade.set(swapSelectFromTokenAtom(), usdc);
    trade.set(swapSelectToTokenAtom(), arb);
    await settle();
    // The Limit pair is not the Home column's.
    expect(readPair(panel)).toEqual(['ETH', 'USDT']);

    panel.set(swapSelectToTokenAtom(), wbtc);
    await settle();
    expect(readPair(trade)).toEqual(['USDC', 'ARB']);
    const waitingPair = trade.get(swapLastNonLimitSelectedTokensAtom());
    expect([
      waitingPair?.fromToken?.symbol,
      waitingPair?.toToken?.symbol,
    ]).toEqual(['ETH', 'WBTC']);
  });

  it('does not share a stock pair', async () => {
    const { trade, panel } = linkBothOn({ fromToken: eth, toToken: usdt });
    trade.set(swapSelectToTokenAtom(), { ...tsla, isStock: true });
    await settle();
    expect(readPair(panel)).toEqual(['ETH', 'USDT']);
  });

  it('lets a Trade tab that opens with a chosen pair replace the shared one', () => {
    const panel = createSwapStore({
      fromToken: eth,
      toToken: usdc,
      context: defaultContext,
    });
    linkPanel(panel);
    const trade = createSwapStore({
      fromToken: arb,
      toToken: usdt,
      context: chosenContext,
    });
    linkTrade(trade);
    expect(readPair(trade)).toEqual(['ARB', 'USDT']);
    expect(readPair(panel)).toEqual(['ARB', 'USDT']);
  });

  it('gives a Trade tab that opens on a default pair the shared one', () => {
    const panel = createSwapStore({
      fromToken: arb,
      toToken: usdt,
      context: chosenContext,
    });
    linkPanel(panel);
    const trade = createSwapStore({
      fromToken: eth,
      toToken: usdc,
      context: defaultContext,
    });
    linkTrade(trade);
    expect(readPair(trade)).toEqual(['ARB', 'USDT']);
    expect(readPair(panel)).toEqual(['ARB', 'USDT']);
  });

  it('stops handing pairs over once a form is gone', async () => {
    const trade = createSwapStore({
      fromToken: eth,
      toToken: usdt,
      context: chosenContext,
    });
    const panel = createSwapStore();
    linkTrade(trade);
    const unlinkPanel = linkSwapStoreToSharedPair({
      store: panel,
      storeName: EJotaiContextStoreNames.swapHomeTradePanel,
    });
    unlinkPanel();
    trade.set(swapSelectFromTokenAtom(), arb);
    await settle();
    expect(readPair(panel)).toEqual(['ETH', 'USDT']);
    expect(getSwapSharedPair()?.fromToken?.symbol).toBe('ARB');
  });

  it('starts a form that renders before its store is linked from the shared pair', () => {
    const trade = createSwapStore({
      fromToken: arb,
      toToken: usdt,
      context: chosenContext,
    });
    linkTrade(trade);
    const panel = createSwapStore();
    adoptSwapSharedPairBeforeLink({
      store: panel,
      storeName: EJotaiContextStoreNames.swapHomeTradePanel,
      ownerKey,
    });
    expect(readPair(panel)).toEqual(['ARB', 'USDT']);

    // Once linked, a pair the form loads for itself is not overwritten by a
    // later render: it is handed over instead.
    linkPanel(panel);
    panel.set(swapSelectFromTokenAtom(), eth);
    adoptSwapSharedPairBeforeLink({
      store: panel,
      storeName: EJotaiContextStoreNames.swapHomeTradePanel,
      ownerKey,
    });
    expect(readPair(panel)).toEqual(['ETH', 'USDT']);
  });

  it('lets a form that starts over from its own pair replace the shared one', async () => {
    const trade = createSwapStore({
      fromToken: arb,
      toToken: usdt,
      context: chosenContext,
    });
    linkTrade(trade);
    // The Home column comes back on a new store after Home moved to another
    // network, and the default pair of that network is still loading.
    const panel = createSwapStore();
    const storeName = EJotaiContextStoreNames.swapHomeTradePanel;
    startSwapStoreFromOwnPair({ store: panel, storeName });
    adoptSwapSharedPairBeforeLink({ store: panel, storeName, ownerKey });
    expect(readPair(panel)).toEqual([undefined, undefined]);
    linkPanel(panel);
    expect(readPair(panel)).toEqual([undefined, undefined]);
    expect(readPair(trade)).toEqual(['ARB', 'USDT']);

    panel.set(swapSelectedTokensColdStartContextAtom(), defaultContext);
    panel.set(swapSelectFromTokenAtom(), eth);
    panel.set(swapSelectToTokenAtom(), usdc);
    await settle();
    expect(readPair(trade)).toEqual(['ETH', 'USDC']);
  });

  it('takes the shared pair again the next time a form starts without a pair of its own', () => {
    const trade = createSwapStore({
      fromToken: arb,
      toToken: usdt,
      context: chosenContext,
    });
    linkTrade(trade);
    const panel = createSwapStore();
    const storeName = EJotaiContextStoreNames.swapHomeTradePanel;
    startSwapStoreFromOwnPair({ store: panel, storeName });
    const unlinkPanel = linkSwapStoreToSharedPair({ store: panel, storeName });
    expect(readPair(panel)).toEqual([undefined, undefined]);
    unlinkPanel();
    linkPanel(panel);
    expect(readPair(panel)).toEqual(['ARB', 'USDT']);
  });

  it('records the form account for a shared pair that came without one', () => {
    const trade = createSwapStore({ fromToken: arb, toToken: usdt });
    linkTrade(trade);
    const panel = createSwapStore();
    adoptSwapSharedPairBeforeLink({
      store: panel,
      storeName: EJotaiContextStoreNames.swapHomeTradePanel,
      ownerKey,
    });
    expect(panel.get(swapSelectedTokensColdStartContextAtom())).toEqual(
      expect.objectContaining({ accountKey: ownerKey, networkId: arbitrum }),
    );
    expect(
      panel.get(swapSelectedTokensColdStartContextAtom())?.defaultTokenSeed,
    ).toBeUndefined();
  });

  it('leaves forms that do not share the pair alone', () => {
    const trade = createSwapStore({
      fromToken: arb,
      toToken: usdt,
      context: chosenContext,
    });
    linkTrade(trade);
    const modal = createSwapStore({ fromToken: eth, toToken: usdc });
    adoptSwapSharedPairBeforeLink({
      store: modal,
      storeName: EJotaiContextStoreNames.swapModal,
      ownerKey,
    });
    expect(readPair(modal)).toEqual(['ETH', 'USDC']);
  });

  it('does not give the Trade tab its own earlier pair back', () => {
    const earlier = createSwapStore({
      fromToken: arb,
      toToken: usdt,
      context: chosenContext,
    });
    linkTrade(earlier);
    unlinks.splice(0).forEach((unlink) => unlink());

    const later = createSwapStore({
      fromToken: eth,
      toToken: usdc,
      context: defaultContext,
    });
    adoptSwapSharedPairBeforeLink({
      store: later,
      storeName: EJotaiContextStoreNames.swap,
    });
    expect(readPair(later)).toEqual(['ETH', 'USDC']);
    linkTrade(later);
    expect(readPair(later)).toEqual(['ETH', 'USDC']);
    expect(getSwapSharedPair()?.fromToken?.symbol).toBe('ETH');
  });

  it('gives a Home column that comes back the pair it last shared', () => {
    const trade = createSwapStore({
      fromToken: eth,
      toToken: usdt,
      context: chosenContext,
    });
    linkTrade(trade);
    const column = createSwapStore();
    const unlinkColumn = linkSwapStoreToSharedPair({
      store: column,
      storeName: EJotaiContextStoreNames.swapHomeTradePanel,
    });
    column.set(swapSelectToTokenAtom(), wbtc);
    return settle().then(() => {
      unlinkColumn();
      const columnAgain = createSwapStore();
      adoptSwapSharedPairBeforeLink({
        store: columnAgain,
        storeName: EJotaiContextStoreNames.swapHomeTradePanel,
        ownerKey,
      });
      expect(readPair(columnAgain)).toEqual(['ETH', 'WBTC']);
    });
  });

  it('forgets a shared pair once the form that shared it is emptied', async () => {
    const column = createSwapStore({
      fromToken: arb,
      toToken: usdt,
      context: chosenContext,
    });
    linkPanel(column);
    column.set(swapSelectFromTokenAtom(), undefined);
    column.set(swapSelectToTokenAtom(), undefined);
    await settle();
    expect(getSwapSharedPair()).toBeUndefined();
  });
});
