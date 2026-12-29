import type { IAccountSelectorSelectedAccount } from '@onekeyhq/kit-bg/src/dbs/simple/entity/SimpleDbEntityAccountSelector';
import { presetNetworksMap } from '@onekeyhq/shared/src/config/presetNetworks';
import {
  ESwapTabSwitchType,
  type ISwapNetwork,
} from '@onekeyhq/shared/types/swap/types';

import {
  getHomeSwapDraftPair,
  resolveHomeSwapFallback,
} from './swapHomePairUtils';
import { getLastCompleteSwapPair } from './swapSharedPairUtils';

jest.mock('./swapSharedPairUtils', () => ({
  getLastCompleteSwapPair: jest.fn(),
}));

const home = {
  walletId: 'watching',
  indexedAccountId: undefined,
  othersWalletAccountId: 'watching-account',
  focusedWallet: undefined,
  deriveType: 'default',
  networkId: 'algo--4160',
} satisfies IAccountSelectorSelectedAccount;
const ethereum: ISwapNetwork = {
  networkId: 'evm--1',
  name: 'Ethereum',
  symbol: 'ETH',
  supportSingleSwap: true,
  supportCrossChainSwap: true,
  supportLimit: false,
  supportStock: false,
  backendIndex: true,
  isDeFiEnabled: true,
};
const solana = {
  ...ethereum,
  networkId: 'sol--101',
  name: 'Solana',
  symbol: 'SOL',
};
const eth = {
  networkId: ethereum.networkId,
  contractAddress: '',
  symbol: 'ETH',
  decimals: 18,
};
const sol = {
  networkId: solana.networkId,
  contractAddress: '',
  symbol: 'SOL',
  decimals: 9,
};
const previous = { accountKey: 'alice', fromToken: eth, toToken: sol };
const catalog = [solana, ethereum];
const lastPair = jest.mocked(getLastCompleteSwapPair);

function lookup(mainnetItems = [presetNetworksMap.eth, presetNetworksMap.sol]) {
  const getChainSelectorNetworksCompatibleWithAccountId = jest.fn(async () => ({
    mainnetItems,
    testnetItems: [],
    unavailableItems: [],
    frequentlyUsedItems: [],
  }));
  return { getChainSelectorNetworksCompatibleWithAccountId };
}

beforeEach(() => {
  lastPair.mockReset();
});

it('only renders a known pair synchronously for the same owner on an unsupported network', () => {
  lastPair.mockReturnValue(previous);
  const draft = (accountKey: string) =>
    getHomeSwapDraftPair({
      accountKey,
      homeNetworkId: home.networkId,
      swapNetworks: catalog,
      defaultConfigStatus: 'failed',
      networkConfigStatus: 'success',
    });
  expect(draft('alice')).toMatchObject({
    fromToken: eth,
    toToken: sol,
    swapType: ESwapTabSwitchType.BRIDGE,
    context: { accountKey: 'alice', networkId: ethereum.networkId },
  });
  expect(draft('bob')).toBeUndefined();
});

it('requires single-chain support even when bridging is enabled', async () => {
  lastPair.mockReturnValue({
    ...previous,
    toToken: { ...eth, contractAddress: '0xabc', symbol: 'ABC' },
  });
  const service = lookup();
  await expect(
    resolveHomeSwapFallback(service, home, 'bob', [
      { ...ethereum, supportSingleSwap: false },
    ]),
  ).resolves.toBeUndefined();
  expect(
    service.getChainSelectorNetworksCompatibleWithAccountId,
  ).not.toHaveBeenCalled();
  await expect(
    resolveHomeSwapFallback(service, home, 'bob', [
      { ...ethereum, supportCrossChainSwap: false },
    ]),
  ).resolves.toMatchObject({
    swapType: ESwapTabSwitchType.SWAP,
    context: { accountKey: 'bob' },
  });
  expect(
    service.getChainSelectorNetworksCompatibleWithAccountId,
  ).toHaveBeenCalledWith({
    walletId: home.walletId,
    accountId: home.othersWalletAccountId,
    networkIds: [ethereum.networkId],
  });
});

it.each([ethereum.networkId, solana.networkId])(
  'rejects a bridge when %s lacks cross-chain support',
  async (id) => {
    lastPair.mockReturnValue(previous);
    const service = lookup();
    const networks = catalog.map((n) =>
      n.networkId === id ? { ...n, supportCrossChainSwap: false } : n,
    );
    await expect(
      resolveHomeSwapFallback(service, home, 'bob', networks),
    ).resolves.toBeUndefined();
    expect(
      service.getChainSelectorNetworksCompatibleWithAccountId,
    ).not.toHaveBeenCalled();
  },
);

it('checks both bridge networks before assigning the previous pair to another owner', async () => {
  lastPair.mockReturnValue(previous);
  const service = lookup([presetNetworksMap.eth]);
  await expect(
    resolveHomeSwapFallback(service, home, 'bob', catalog),
  ).resolves.toBeUndefined();
  expect(
    service.getChainSelectorNetworksCompatibleWithAccountId,
  ).toHaveBeenCalledWith({
    walletId: home.walletId,
    accountId: home.othersWalletAccountId,
    networkIds: [ethereum.networkId, solana.networkId],
  });
  await expect(
    resolveHomeSwapFallback(lookup(), home, 'bob', catalog),
  ).resolves.toMatchObject({
    fromToken: eth,
    toToken: sol,
    context: { accountKey: 'bob', networkId: ethereum.networkId },
  });
});

it('prefers the All Networks default on first use, then falls back to an available catalog pair', async () => {
  const service = lookup();
  await expect(
    resolveHomeSwapFallback(service, home, 'bob', catalog),
  ).resolves.toMatchObject({ fromToken: eth });
  expect(
    service.getChainSelectorNetworksCompatibleWithAccountId,
  ).toHaveBeenCalledWith(
    expect.objectContaining({
      networkIds: [ethereum.networkId, solana.networkId],
    }),
  );
  await expect(
    resolveHomeSwapFallback(
      lookup([presetNetworksMap.sol]),
      home,
      'bob',
      catalog,
    ),
  ).resolves.toMatchObject({ fromToken: sol });
});
