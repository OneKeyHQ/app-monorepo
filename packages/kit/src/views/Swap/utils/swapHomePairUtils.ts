import type { IAccountSelectorSelectedAccount } from '@onekeyhq/kit-bg/src/dbs/simple/entity/SimpleDbEntityAccountSelector';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import { isSwapColdStartAllNetworkContextNetworkId } from '@onekeyhq/shared/src/utils/swapColdStartCacheSnapshotUtils';
import { getSwapEntryNetworkSupport } from '@onekeyhq/shared/src/utils/swapEntryUtils';
import {
  ESwapTabSwitchType,
  type ISwapNetwork,
} from '@onekeyhq/shared/types/swap/types';

import {
  type ISwapDefaultConfigStatus,
  buildSwapDefaultSelectedTokensForAccountKey,
  buildSwapDefaultSelectedTokensForNetwork,
} from './swapColdStartTokenCacheUtils';
import { getLastCompleteSwapPair } from './swapSharedPairUtils';
import { getSwapExecutionType } from './swapTypeUtils';

import type backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import type { ISwapTokenPair } from '../../../states/jotai/contexts/swap/atoms';

export function isUnsupportedHomeSwapNetwork(
  networkId: string | undefined,
  swapNetworks: ISwapNetwork[],
) {
  return Boolean(
    networkId &&
    !isSwapColdStartAllNetworkContextNetworkId(networkId) &&
    getSwapEntryNetworkSupport({ networkId, swapNetworks }) === 'unsupported',
  );
}

function homePairForOwner(
  { fromToken, toToken }: ISwapTokenPair,
  accountKey: string,
) {
  // Keep the execution network when Home cannot supply its own default.
  const swapType = getSwapExecutionType({
    fromNetworkId: fromToken.networkId,
    toNetworkId: toToken.networkId,
  });
  return {
    fromToken,
    toToken,
    swapType,
    context: {
      accountKey,
      networkId: fromToken.networkId,
      swapType,
      updatedAt: Date.now(),
    },
  };
}

function supportsPair(
  { fromToken, toToken }: ISwapTokenPair,
  networks: Map<string, ISwapNetwork>,
) {
  const from = networks.get(fromToken.networkId);
  return fromToken.networkId === toToken.networkId
    ? from?.supportSingleSwap
    : from?.supportCrossChainSwap &&
        networks.get(toToken.networkId)?.supportCrossChainSwap;
}

export function isHomeSwapPairSupported(
  pair: ISwapTokenPair,
  swapNetworks: ISwapNetwork[],
) {
  return supportsPair(pair, new Map(swapNetworks.map((n) => [n.networkId, n])));
}

// The initial default deadline may already have elapsed. A new network
// selection can use a catalog that arrived after that deadline.
export function getHomeSwapDraftPair({
  accountKey,
  homeNetworkId,
  swapNetworks,
  defaultConfigStatus,
  networkConfigStatus,
}: {
  accountKey: string;
  homeNetworkId: string;
  swapNetworks: ISwapNetwork[];
  defaultConfigStatus: ISwapDefaultConfigStatus;
  networkConfigStatus: ISwapDefaultConfigStatus;
}) {
  const status =
    networkConfigStatus === 'success' ? 'success' : defaultConfigStatus;
  if (!isUnsupportedHomeSwapNetwork(homeNetworkId, swapNetworks)) {
    return buildSwapDefaultSelectedTokensForAccountKey({
      accountKey,
      homeNetworkId,
      swapNetworks,
      swapType: ESwapTabSwitchType.SWAP,
      defaultConfigStatus: status,
    });
  }
  const previous = getLastCompleteSwapPair();
  if (previous?.accountKey !== accountKey) return undefined;
  return isHomeSwapPairSupported(previous, swapNetworks)
    ? homePairForOwner(previous, accountKey)
    : undefined;
}

function getHomeSwapFallbackCandidates(
  swapNetworks: ISwapNetwork[],
  networkConfigStatus: ISwapDefaultConfigStatus,
) {
  const networks = new Map(swapNetworks.map((n) => [n.networkId, n]));
  const previous = getLastCompleteSwapPair();
  if (previous && supportsPair(previous, networks)) return [previous];

  // A cached catalog can confirm support, but a miss must wait for a fresh
  // catalog before rejecting a retained pair or seeding first-use defaults.
  if (networkConfigStatus !== 'success') return null;
  if (previous) return [];

  // On first use prefer the All Networks default, then catalog order.
  const candidates: ISwapTokenPair[] = [];
  for (const networkId of [getNetworkIdsMap().onekeyall, ...networks.keys()]) {
    const defaults = buildSwapDefaultSelectedTokensForNetwork({
      networkId,
      swapNetworks,
      swapType: ESwapTabSwitchType.SWAP,
    });
    if (defaults?.fromToken && defaults.toToken) {
      const pair = { fromToken: defaults.fromToken, toToken: defaults.toToken };
      if (supportsPair(pair, networks)) candidates.push(pair);
    }
  }
  return candidates;
}

export async function resolveHomeSwapFallback(
  serviceNetwork: Pick<
    typeof backgroundApiProxy.serviceNetwork,
    'getChainSelectorNetworksCompatibleWithAccountId'
  >,
  home: IAccountSelectorSelectedAccount,
  accountKey: string,
  swapNetworks: ISwapNetwork[],
  networkConfigStatus: ISwapDefaultConfigStatus = 'success',
) {
  const candidates = getHomeSwapFallbackCandidates(
    swapNetworks,
    networkConfigStatus,
  );
  if (!candidates) return null;
  if (!candidates.length) return undefined;

  // An indexed account may still need to create its address. Check wallet
  // capabilities and, for a standalone account, its own chain restrictions.
  const networkIds = new Set<string>();
  for (const { fromToken, toToken } of candidates) {
    networkIds.add(fromToken.networkId);
    networkIds.add(toToken.networkId);
  }
  const { mainnetItems, testnetItems } =
    await serviceNetwork.getChainSelectorNetworksCompatibleWithAccountId({
      walletId: home.walletId,
      accountId: home.othersWalletAccountId,
      networkIds: [...networkIds],
    });
  const available = new Set(
    [...mainnetItems, ...testnetItems].map(({ id }) => id),
  );
  const pair = candidates.find(
    ({ fromToken, toToken }) =>
      available.has(fromToken.networkId) && available.has(toToken.networkId),
  );
  return pair ? homePairForOwner(pair, accountKey) : undefined;
}
