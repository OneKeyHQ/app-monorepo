import {
  ARC_ERC20_USDC_CONTRACT_ADDRESS,
  ARC_NETWORK_ID,
  getSwapBridgeDefaultToToken,
  swapDefaultSetTokens,
} from '../../types/swap/SwapProvider.constants';
import { getNetworkIdsMap } from '../config/networkIds';
import { XMR_DECIMALS } from '../config/xmr';

import { generateUUID } from './miscUtils';
import { isXmrSwapNetwork, normalizeXmrSwapToken } from './swapXmrUtils';
import tokenRebaseUtils from './tokenRebaseUtils';
import { equalTokenNoCaseSensitive } from './tokenUtils';

import type {
  ISwapNetwork,
  ISwapTabPrefill,
  ISwapToken,
} from '../../types/swap/types';

const retiredSwapTabPrefills = new WeakSet<ISwapTabPrefill>();

export function buildSwapTabNavigationParams(
  tab: string | undefined,
  swapPrefill?: ISwapTabPrefill,
) {
  return {
    tab,
    swapPrefill,
    swapTabNavigationId: swapPrefill?.requestId ?? generateUUID(),
  };
}

export function markSwapTabPrefillRetired(prefill: ISwapTabPrefill) {
  retiredSwapTabPrefills.add(prefill);
}

export function isSwapTabPrefillRetired(prefill: ISwapTabPrefill) {
  return retiredSwapTabPrefills.has(prefill);
}

type ISwapEntryTokenIdentity = {
  networkId?: string;
  contractAddress?: string;
  isNative?: boolean;
};

// Arc's ERC-20 USDC spends the same balance as its native gas token.
// Keep the ERC-20 identity for quoting, approvals and transaction building.
export function shouldReserveSwapGas(token?: ISwapEntryTokenIdentity) {
  return Boolean(
    token?.isNative ||
    (token?.networkId === ARC_NETWORK_ID &&
      token?.contractAddress?.toLowerCase() ===
        ARC_ERC20_USDC_CONTRACT_ADDRESS),
  );
}

export function isSwapEntryDisabledToken(token: ISwapEntryTokenIdentity) {
  if (token.networkId !== ARC_NETWORK_ID) {
    return false;
  }

  // Arc exposes one USDC balance through native and ERC-20 identities, but
  // Swap providers and transaction builders support only the ERC-20 identity.
  return token.isNative === true || token.contractAddress === '';
}

export type ISwapEntryNetworkSupport = 'supported' | 'unsupported' | 'unknown';

const canNetworkEnterSwap = (network?: ISwapNetwork) =>
  Boolean(network?.supportSingleSwap || network?.supportCrossChainSwap);

// A missing or capability-less catalog cannot establish that a network is
// unsupported.
export function isSwapEntryCatalogUsable(
  swapNetworks?: ISwapNetwork[],
): swapNetworks is ISwapNetwork[] {
  return Boolean(swapNetworks?.some(canNetworkEnterSwap));
}

// Whether a token's network can enter Swap at all, from the network catalog.
// A pair on a supported network can still have no route; only a quote tells.
export function getSwapEntryNetworkSupport({
  networkId,
  swapNetworks,
}: {
  networkId?: string;
  swapNetworks?: ISwapNetwork[];
}): ISwapEntryNetworkSupport {
  if (!networkId || !isSwapEntryCatalogUsable(swapNetworks)) return 'unknown';
  return canNetworkEnterSwap(
    swapNetworks.find((item) => item.networkId === networkId),
  )
    ? 'supported'
    : 'unsupported';
}

export function getSwapConfiguredDefaultToToken(
  fromToken: ISwapToken,
  swapNetworks: ISwapNetwork[] = [],
): ISwapToken | undefined {
  if (fromToken.networkId !== ARC_NETWORK_ID) {
    return undefined;
  }

  const defaultTokens =
    getSwapNetworkDefaultTokenPair(
      swapNetworks.find((network) => network.networkId === fromToken.networkId),
    ) ?? swapDefaultSetTokens[fromToken.networkId];
  if (
    !defaultTokens?.fromToken ||
    !equalTokenNoCaseSensitive({
      token1: fromToken,
      token2: defaultTokens.fromToken,
    })
  ) {
    return undefined;
  }

  return defaultTokens.toToken;
}

export function getSwapNetworkDefaultTokenPair(
  network?: ISwapNetwork,
  swapNetworks?: ISwapNetwork[],
) {
  const fromToken = network?.defaultSelectTokenDetail?.from;
  const toToken = network?.defaultSelectTokenDetail?.to;
  if (swapNetworks && network && isXmrSwapNetwork(network.networkId)) {
    if (
      fromToken?.isNative !== true ||
      fromToken.networkId !== network.networkId ||
      fromToken.contractAddress !== '' ||
      !fromToken.symbol ||
      fromToken.decimals !== XMR_DECIMALS
    ) {
      return undefined;
    }
    const counterpart = getConfiguredNativeCrossChainCounterpart({
      fromToken,
      swapNetworks,
    });
    if (!counterpart) {
      return undefined;
    }
    // Only seed multiplier metadata for tokens Swap can revalidate.
    const toTokenCanScale =
      counterpart.isNative !== true &&
      tokenRebaseUtils.supportsBalanceMultiplierLookup(counterpart);
    return {
      fromToken: normalizeXmrSwapToken(fromToken),
      toToken:
        counterpart.balanceMultiplier !== undefined && !toTokenCanScale
          ? { ...counterpart, balanceMultiplier: undefined }
          : counterpart,
    };
  }
  if (
    !network ||
    !fromToken ||
    !toToken ||
    fromToken.networkId !== network.networkId ||
    toToken.networkId !== network.networkId ||
    !fromToken.symbol ||
    !toToken.symbol ||
    typeof fromToken.contractAddress !== 'string' ||
    typeof toToken.contractAddress !== 'string' ||
    !Number.isFinite(fromToken.decimals) ||
    !Number.isFinite(toToken.decimals) ||
    equalTokenNoCaseSensitive({ token1: fromToken, token2: toToken })
  ) {
    return undefined;
  }
  return { fromToken, toToken };
}

export function getSwapDefaultCounterpartToken({
  fromToken,
  swapNetworks = [],
}: {
  fromToken: ISwapToken;
  swapNetworks?: ISwapNetwork[];
}) {
  const backend = getSwapNetworkDefaultTokenPair(
    swapNetworks.find((network) => network.networkId === fromToken.networkId),
  );
  const local = swapDefaultSetTokens[fromToken.networkId];
  // Changing the default source must preserve ordinary token-to-native behavior.
  const candidates = fromToken.isNative
    ? [backend?.toToken, backend?.fromToken, local?.toToken]
    : [backend?.fromToken, backend?.toToken, local?.fromToken];
  return candidates.find(
    (candidate) =>
      candidate &&
      Boolean(candidate.isNative) !== Boolean(fromToken.isNative) &&
      !equalTokenNoCaseSensitive({ token1: candidate, token2: fromToken }),
  );
}

function getConfiguredNativeCrossChainCounterpart({
  fromToken,
  swapNetworks,
}: {
  fromToken: ISwapToken;
  swapNetworks: ISwapNetwork[];
}): ISwapToken | undefined {
  const sourceNetwork = swapNetworks.find(
    (network) => network.networkId === fromToken.networkId,
  );
  const configuredFrom = sourceNetwork?.defaultSelectTokenDetail?.from;
  const configuredTo = sourceNetwork?.defaultSelectTokenDetail?.to;

  if (
    !sourceNetwork?.supportCrossChainSwap ||
    configuredFrom?.isNative !== true ||
    typeof configuredFrom.contractAddress !== 'string' ||
    !equalTokenNoCaseSensitive({ token1: fromToken, token2: configuredFrom }) ||
    !configuredTo
  ) {
    return undefined;
  }

  if (
    typeof configuredTo.networkId !== 'string' ||
    !configuredTo.networkId.trim() ||
    configuredTo.networkId === fromToken.networkId
  ) {
    return undefined;
  }

  if (
    typeof configuredTo.symbol !== 'string' ||
    !configuredTo.symbol.trim() ||
    typeof configuredTo.contractAddress !== 'string' ||
    (configuredTo.isNative !== true && !configuredTo.contractAddress.trim()) ||
    !Number.isInteger(configuredTo.decimals) ||
    configuredTo.decimals < 0 ||
    configuredTo.decimals > 255
  ) {
    return undefined;
  }

  if (
    configuredTo.balanceMultiplier !== undefined &&
    typeof configuredTo.balanceMultiplier !== 'string'
  ) {
    return undefined;
  }

  const targetNetwork = swapNetworks.find(
    (network) => network.networkId === configuredTo.networkId,
  );
  return targetNetwork?.supportCrossChainSwap ||
    (targetNetwork?.supportSingleSwap && !isXmrSwapNetwork(fromToken.networkId))
    ? normalizeXmrSwapToken(configuredTo)
    : undefined;
}

export function getSwapEntryDefaultToToken({
  fromToken,
  swapNetworks = [],
  isSupportSwap,
  isSupportCrossChain,
}: {
  fromToken: ISwapToken;
  swapNetworks?: ISwapNetwork[];
  isSupportSwap?: boolean;
  isSupportCrossChain?: boolean;
}) {
  const configuredToken = getSwapConfiguredDefaultToToken(
    fromToken,
    swapNetworks,
  );
  if (configuredToken) {
    return configuredToken;
  }
  const isNativeBtc =
    fromToken.networkId === getNetworkIdsMap().btc && fromToken.isNative;
  if (isNativeBtc || (!isSupportSwap && isSupportCrossChain)) {
    const configuredCrossChainToken = isNativeBtc
      ? getConfiguredNativeCrossChainCounterpart({ fromToken, swapNetworks })
      : undefined;
    return configuredCrossChainToken ?? getSwapBridgeDefaultToToken(fromToken);
  }
  // Unknown capabilities can preview a default; execution still validates support.
  return isSupportSwap !== false
    ? getSwapDefaultCounterpartToken({ fromToken, swapNetworks })
    : undefined;
}
