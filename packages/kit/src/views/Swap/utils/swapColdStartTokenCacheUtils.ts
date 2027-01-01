import type { IAccountSelectorSelectedAccount } from '@onekeyhq/kit-bg/src/dbs/simple/entity/SimpleDbEntityAccountSelector';
import { presetNetworksMap } from '@onekeyhq/shared/src/config/presetNetworks';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import {
  buildSwapSelectedTokensColdStartAccountKey,
  buildSwapSelectedTokensColdStartContext,
  isSwapColdStartAllNetworkContextNetworkId,
  isSwapSelectedTokensColdStartContextMatched,
} from '@onekeyhq/shared/src/utils/swapColdStartCacheSnapshotUtils';
import type { ISwapSelectedTokensColdStartContext } from '@onekeyhq/shared/src/utils/swapColdStartCacheSnapshotUtils';
import { getSwapNetworkDefaultTokenPair } from '@onekeyhq/shared/src/utils/swapEntryUtils';
import {
  isSwapProModeActive,
  isSwapTwapSupportedNetwork,
} from '@onekeyhq/shared/src/utils/swapTypeUtils';
import {
  isXmrSwapNetwork,
  isXmrUnavailableOnWeb,
} from '@onekeyhq/shared/src/utils/swapXmrUtils';
import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';
import type { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import {
  getSwapBridgeDefaultToToken,
  swapBridgeDefaultTokenConfigs,
  swapBridgeDefaultTokenExtraConfigs,
  swapDefaultSetTokens,
} from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import type {
  ISwapInitParams,
  ISwapNetwork,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';
import {
  ESwapSource,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';

export {
  buildSwapSelectedTokensColdStartAccountKey,
  buildSwapSelectedTokensColdStartContext,
  isSwapColdStartAllNetworkContextNetworkId,
  isSwapSelectedTokensColdStartContextMatched,
};

// How long Swap waits for its network config before it falls back to the
// default pair.
export const SWAP_DEFAULT_CONFIG_WAIT_MS = 2000;

export const SWAP_COLD_START_HOME_SCENE_NAME =
  'home' as EAccountSelectorSceneName;

export type ISwapDefaultConfigStatus = 'pending' | 'success' | 'failed';

export function shouldWaitForSwapDefaultConfig({
  networkId,
  swapType,
  defaultConfigStatus = 'success',
}: {
  networkId?: string;
  swapType?: ESwapTabSwitchType;
  defaultConfigStatus?: ISwapDefaultConfigStatus;
}) {
  return Boolean(
    defaultConfigStatus === 'pending' &&
    networkId &&
    (!swapType || swapType === ESwapTabSwitchType.SWAP),
  );
}

export function resolveSwapTokenNetworkLogoURI({
  swapNetworks,
  token,
}: {
  swapNetworks: ISwapNetwork[];
  token?: ISwapToken;
}) {
  return (
    swapNetworks.find((network) => network.networkId === token?.networkId)
      ?.logoURI ?? token?.networkLogoURI
  );
}

type ISwapSelectedAccountKeySource = {
  walletId?: string;
  indexedAccountId?: string;
  othersWalletAccountId?: string;
  deriveType?: string;
};

type ISwapHomeSelectedAccountForDefaults = ISwapSelectedAccountKeySource & {
  networkId?: string;
};

type ISwapAmountInputState = {
  value?: string;
  isInput?: boolean;
};

function hasSwapUserInputAmount({
  fromTokenAmount,
  toTokenAmount,
}: {
  fromTokenAmount?: ISwapAmountInputState;
  toTokenAmount?: ISwapAmountInputState;
}) {
  return Boolean(
    (fromTokenAmount?.isInput && fromTokenAmount.value) ||
    (toTokenAmount?.isInput && toTokenAmount.value),
  );
}

export function shouldPreserveSwapUserInputAmountOnAccountSwitch({
  fromTokenAmount,
  hasImportParams,
  toTokenAmount,
}: {
  fromTokenAmount?: ISwapAmountInputState;
  hasImportParams?: boolean;
  toTokenAmount?: ISwapAmountInputState;
}) {
  return Boolean(
    !hasImportParams &&
    hasSwapUserInputAmount({
      fromTokenAmount,
      toTokenAmount,
    }),
  );
}

export function shouldDeferSwapAutomaticDefaultTokens({
  cachedContext,
  defaultConfigStatus,
  fromTokenAmount,
  swapType,
  toTokenAmount,
}: {
  cachedContext?: ISwapSelectedTokensColdStartContext | null;
  defaultConfigStatus: ISwapDefaultConfigStatus;
  fromTokenAmount?: ISwapAmountInputState;
  swapType?: ESwapTabSwitchType;
  toTokenAmount?: ISwapAmountInputState;
}) {
  return Boolean(
    cachedContext?.defaultTokenSeed &&
    shouldWaitForSwapDefaultConfig({
      defaultConfigStatus,
      networkId: cachedContext.networkId,
      swapType: cachedContext.swapType ?? swapType,
    }) &&
    !shouldPreserveSwapUserInputAmountOnAccountSwitch({
      fromTokenAmount,
      toTokenAmount,
    }),
  );
}

export function shouldPreserveSwapUserInputOnAccountSwitch({
  fromTokenAmount,
  hasImportParams,
  hasSelectedTokens,
  toTokenAmount,
}: {
  fromTokenAmount?: ISwapAmountInputState;
  hasImportParams?: boolean;
  hasSelectedTokens: boolean;
  toTokenAmount?: ISwapAmountInputState;
}) {
  return Boolean(
    hasSelectedTokens &&
    shouldPreserveSwapUserInputAmountOnAccountSwitch({
      fromTokenAmount,
      hasImportParams,
      toTokenAmount,
    }),
  );
}

export function buildSwapSelectedTokensColdStartAccountKeyFromSelectedAccount(
  selectedAccount?: ISwapSelectedAccountKeySource,
) {
  // Delegate to the single shared key builder so the persisted selected-account
  // key always matches the runtime active-account key. othersWalletAccountId is a
  // DB account id, so it maps to dbAccount.id (which the shared builder resolves
  // before account.id).
  return buildSwapSelectedTokensColdStartAccountKey({
    wallet: selectedAccount?.walletId
      ? { id: selectedAccount.walletId }
      : undefined,
    indexedAccount: selectedAccount?.indexedAccountId
      ? { id: selectedAccount.indexedAccountId }
      : undefined,
    dbAccount: selectedAccount?.othersWalletAccountId
      ? { id: selectedAccount.othersWalletAccountId }
      : undefined,
    deriveType: selectedAccount?.deriveType,
  });
}

export function isSwapSelectedTokensColdStartContextMatchedWithSelectedAccount({
  cachedContext,
  selectedAccount,
}: {
  cachedContext?: ISwapSelectedTokensColdStartContext;
  selectedAccount?: IAccountSelectorSelectedAccount;
}) {
  if (!cachedContext || !selectedAccount?.networkId) {
    return undefined;
  }

  const accountKey =
    buildSwapSelectedTokensColdStartAccountKeyFromSelectedAccount(
      selectedAccount,
    );
  if (!accountKey) {
    return undefined;
  }

  return (
    cachedContext.accountKey === accountKey &&
    cachedContext.networkId === selectedAccount.networkId
  );
}

function buildSwapSelectedTokensColdStartOwnerKeyFromSelectedAccount(
  selectedAccount?: ISwapSelectedAccountKeySource,
) {
  const walletId = selectedAccount?.walletId ?? '';
  const accountId =
    selectedAccount?.indexedAccountId ??
    selectedAccount?.othersWalletAccountId ??
    '';

  if (!walletId && !accountId) {
    return undefined;
  }

  return [walletId, accountId].join('|');
}

function buildSwapSelectedTokensColdStartOwnerKeyFromContext(
  cachedContext?: ISwapSelectedTokensColdStartContext,
) {
  const [walletId = '', accountId = ''] =
    cachedContext?.accountKey.split('|') ?? [];

  if (!walletId && !accountId) {
    return undefined;
  }

  return [walletId, accountId].join('|');
}

export function isSelectedAccountOwnerMatchedIgnoringDeriveType(
  accountA?: IAccountSelectorSelectedAccount,
  accountB?: IAccountSelectorSelectedAccount,
) {
  const accountKeyA =
    buildSwapSelectedTokensColdStartOwnerKeyFromSelectedAccount(accountA);
  const accountKeyB =
    buildSwapSelectedTokensColdStartOwnerKeyFromSelectedAccount(accountB);
  return Boolean(accountKeyA && accountKeyA === accountKeyB);
}

export function isSwapSelectedTokensColdStartOwnerMatchedWithSelectedAccountIgnoringDeriveType({
  cachedContext,
  selectedAccount,
}: {
  cachedContext?: ISwapSelectedTokensColdStartContext;
  selectedAccount?: IAccountSelectorSelectedAccount;
}) {
  const cachedOwnerKey =
    buildSwapSelectedTokensColdStartOwnerKeyFromContext(cachedContext);
  const selectedOwnerKey =
    buildSwapSelectedTokensColdStartOwnerKeyFromSelectedAccount(
      selectedAccount,
    );
  return Boolean(
    cachedOwnerKey && selectedOwnerKey && cachedOwnerKey === selectedOwnerKey,
  );
}

// The selected pair was last owned by an account other than this one. Unknown
// owners on either side are not "another account".
export function isSwapSelectedTokensColdStartOwnedByAnotherAccount({
  cachedContext,
  selectedAccount,
}: {
  cachedContext?: ISwapSelectedTokensColdStartContext;
  selectedAccount?: IAccountSelectorSelectedAccount;
}) {
  const cachedOwnerKey =
    buildSwapSelectedTokensColdStartOwnerKeyFromContext(cachedContext);
  const selectedOwnerKey =
    buildSwapSelectedTokensColdStartOwnerKeyFromSelectedAccount(
      selectedAccount,
    );
  return Boolean(
    cachedOwnerKey && selectedOwnerKey && cachedOwnerKey !== selectedOwnerKey,
  );
}

// A pair kept across a Home account change belongs to that account from then
// on, so later ownership checks do not read it as another account's leftover.
export function getSwapSelectedTokensContextForAnotherHomeOwner({
  cachedContext,
  selectedAccount,
}: {
  cachedContext?: ISwapSelectedTokensColdStartContext;
  selectedAccount?: IAccountSelectorSelectedAccount;
}): ISwapSelectedTokensColdStartContext | undefined {
  if (
    !cachedContext ||
    !isSwapSelectedTokensColdStartOwnedByAnotherAccount({
      cachedContext,
      selectedAccount,
    })
  ) {
    return undefined;
  }
  const accountKey =
    buildSwapSelectedTokensColdStartAccountKeyFromSelectedAccount(
      selectedAccount,
    );
  if (!accountKey) {
    return undefined;
  }
  return { ...cachedContext, accountKey };
}

function isHomeMainAccountUpdate({
  eventPayload,
}: {
  eventPayload: {
    sceneName: EAccountSelectorSceneName;
    num: number;
  };
}) {
  return (
    eventPayload.sceneName === SWAP_COLD_START_HOME_SCENE_NAME &&
    eventPayload.num === 0
  );
}

export function shouldResetSelectedTokensForAllNetworkHome({
  cachedContext,
  selectedAccount,
}: {
  cachedContext?: ISwapSelectedTokensColdStartContext;
  selectedAccount?: IAccountSelectorSelectedAccount;
}) {
  if (!isSwapColdStartAllNetworkContextNetworkId(selectedAccount?.networkId)) {
    return false;
  }

  if (!cachedContext) {
    // Only an account has an All Networks default to put in the pair's place.
    // Without one, as before the first wallet, a reset would just empty it.
    return Boolean(
      buildSwapSelectedTokensColdStartAccountKeyFromSelectedAccount(
        selectedAccount,
      ),
    );
  }

  return !isSwapColdStartAllNetworkContextNetworkId(cachedContext.networkId);
}

export function shouldClearSwapSelectedTokensOnHomeAccountUpdate({
  cachedContext,
  eventPayload,
}: {
  cachedContext?: ISwapSelectedTokensColdStartContext;
  eventPayload: {
    selectedAccount?: IAccountSelectorSelectedAccount;
    sceneName: EAccountSelectorSceneName;
    num: number;
  };
}) {
  if (!isHomeMainAccountUpdate({ eventPayload })) {
    return false;
  }

  // No cached context means there are no restored cold-start tokens to protect.
  if (!cachedContext) {
    return false;
  }

  // Home account was cleared/reset (disconnect, wallet removed, back to a default
  // empty account): the new selected account has no network or no resolvable
  // account key, so the restored tokens no longer belong to any active account
  // and must be dropped. Treat this as an explicit mismatch rather than letting
  // the matcher return undefined (which would leave stale tokens behind).
  const { selectedAccount } = eventPayload;
  const accountKey =
    buildSwapSelectedTokensColdStartAccountKeyFromSelectedAccount(
      selectedAccount,
    );
  if (!selectedAccount?.networkId || !accountKey) {
    return true;
  }

  return (
    isSwapSelectedTokensColdStartContextMatchedWithSelectedAccount({
      cachedContext,
      selectedAccount,
    }) === false
  );
}

// An automatic default pair sits on a network other than Home's, whoever owns
// it. A pair the user chose is never "automatic".
export function isSwapAutomaticDefaultFromAnotherNetwork({
  cachedContext,
  selectedAccount,
  swapType,
}: {
  cachedContext?: ISwapSelectedTokensColdStartContext;
  selectedAccount?: IAccountSelectorSelectedAccount;
  swapType?: ESwapTabSwitchType;
}) {
  return Boolean(
    cachedContext?.defaultTokenSeed &&
    (swapType ?? cachedContext.swapType) === ESwapTabSwitchType.SWAP &&
    cachedContext.networkId &&
    selectedAccount?.networkId &&
    cachedContext.networkId !== selectedAccount.networkId,
  );
}

export function shouldSyncSwapAutomaticDefaultNetwork({
  cachedContext,
  selectedAccount,
  swapType,
}: {
  cachedContext?: ISwapSelectedTokensColdStartContext;
  selectedAccount?: IAccountSelectorSelectedAccount;
  swapType?: ESwapTabSwitchType;
}) {
  return (
    isSwapAutomaticDefaultFromAnotherNetwork({
      cachedContext,
      selectedAccount,
      swapType,
    }) &&
    isSwapSelectedTokensColdStartOwnerMatchedWithSelectedAccountIgnoringDeriveType(
      {
        cachedContext,
        selectedAccount,
      },
    )
  );
}

export function shouldHandleSwapColdStartHomeAccountUpdate({
  cachedContext,
  swapType,
  eventPayload,
  hasSelectedTokens,
  initialSelectedTokensSynced,
  preserveSelectedTokens,
}: {
  cachedContext?: ISwapSelectedTokensColdStartContext;
  swapType?: ESwapTabSwitchType;
  eventPayload: {
    selectedAccount?: IAccountSelectorSelectedAccount;
    sceneName: EAccountSelectorSceneName;
    num: number;
  };
  hasSelectedTokens?: boolean;
  initialSelectedTokensSynced: boolean;
  preserveSelectedTokens?: boolean;
}) {
  if (preserveSelectedTokens) {
    return false;
  }

  if (
    shouldSyncSwapAutomaticEmptyDefaults({
      cachedContext,
      hasSelectedTokens,
      selectedAccount: eventPayload.selectedAccount,
      swapType,
    }) ||
    shouldSyncSwapAutomaticDefaultNetwork({
      cachedContext,
      selectedAccount: eventPayload.selectedAccount,
      swapType,
    })
  ) {
    return true;
  }

  if (initialSelectedTokensSynced) {
    return false;
  }

  if (
    hasSelectedTokens &&
    isSwapSelectedTokensColdStartOwnerMatchedWithSelectedAccountIgnoringDeriveType(
      {
        cachedContext,
        selectedAccount: eventPayload.selectedAccount,
      },
    )
  ) {
    return false;
  }

  // Another Home account keeps the pair; only an automatic default follows it
  // to another network.
  if (
    hasSelectedTokens &&
    isSwapSelectedTokensColdStartOwnedByAnotherAccount({
      cachedContext,
      selectedAccount: eventPayload.selectedAccount,
    })
  ) {
    return isSwapAutomaticDefaultFromAnotherNetwork({
      cachedContext,
      selectedAccount: eventPayload.selectedAccount,
      swapType,
    });
  }

  if (
    hasSelectedTokens &&
    shouldResetSelectedTokensForAllNetworkHome({
      cachedContext,
      selectedAccount: eventPayload.selectedAccount,
    })
  ) {
    return true;
  }

  return shouldClearSwapSelectedTokensOnHomeAccountUpdate({
    cachedContext,
    eventPayload,
  });
}

export function shouldSyncSwapAutomaticEmptyDefaults({
  cachedContext,
  hasSelectedTokens,
  selectedAccount,
  swapType,
}: {
  cachedContext?: ISwapSelectedTokensColdStartContext;
  hasSelectedTokens?: boolean;
  selectedAccount?: IAccountSelectorSelectedAccount;
  swapType?: ESwapTabSwitchType;
}) {
  return Boolean(
    !hasSelectedTokens &&
    cachedContext?.defaultTokenSeed &&
    (swapType ?? cachedContext.swapType) === ESwapTabSwitchType.SWAP &&
    shouldClearSwapSelectedTokensOnHomeAccountUpdate({
      cachedContext,
      eventPayload: {
        selectedAccount,
        sceneName: SWAP_COLD_START_HOME_SCENE_NAME,
        num: 0,
      },
    }),
  );
}

function getDefaultSelectedTokensSwapType({
  fromToken,
  toToken,
}: {
  fromToken?: ISwapToken;
  toToken?: ISwapToken;
}) {
  if (
    fromToken?.networkId &&
    toToken?.networkId &&
    fromToken.networkId !== toToken.networkId
  ) {
    return ESwapTabSwitchType.BRIDGE;
  }

  return ESwapTabSwitchType.SWAP;
}

function getBridgeDefaultToTokenForFromToken(fromToken?: ISwapToken) {
  if (!fromToken) {
    return undefined;
  }

  let defaultToToken: ISwapToken | undefined;
  swapBridgeDefaultTokenConfigs.some((config) => {
    const matchedToken = config.fromTokens.find((token) =>
      equalTokenNoCaseSensitive({
        token1: {
          networkId: token.networkId,
          contractAddress: token.contractAddress,
        },
        token2: {
          networkId: fromToken.networkId,
          contractAddress: fromToken.contractAddress,
        },
      }),
    );
    if (matchedToken) {
      defaultToToken = config.toTokenDefaultMatch;
    }
    return Boolean(matchedToken);
  });

  if (defaultToToken) {
    return defaultToToken;
  }

  return fromToken.networkId ===
    swapBridgeDefaultTokenExtraConfigs.mainNetDefaultToTokenConfig.networkId
    ? swapBridgeDefaultTokenExtraConfigs.mainNetDefaultToTokenConfig
        .defaultToToken
    : swapBridgeDefaultTokenExtraConfigs.defaultToToken;
}

function shouldUseBridgeDefaultToToken({
  homeNetworkId,
  preferredSwapType,
}: {
  homeNetworkId?: string;
  preferredSwapType?: ESwapTabSwitchType;
}) {
  return (
    preferredSwapType === ESwapTabSwitchType.BRIDGE &&
    !isSwapColdStartAllNetworkContextNetworkId(homeNetworkId)
  );
}

export function getSwapDefaultToTokenForSwapType({
  fromToken,
  homeNetworkId,
  preferredSwapType,
  toToken,
}: {
  fromToken?: ISwapToken;
  homeNetworkId?: string;
  preferredSwapType?: ESwapTabSwitchType;
  toToken?: ISwapToken;
}) {
  if (
    preferredSwapType === ESwapTabSwitchType.LIMIT ||
    preferredSwapType === ESwapTabSwitchType.TWAP ||
    preferredSwapType === ESwapTabSwitchType.STOCK
  ) {
    return toToken;
  }

  if (
    !(isXmrSwapNetwork(fromToken?.networkId) && toToken) &&
    shouldUseBridgeDefaultToToken({
      homeNetworkId,
      preferredSwapType,
    })
  ) {
    return getBridgeDefaultToTokenForFromToken(fromToken);
  }

  return toToken ?? getBridgeDefaultToTokenForFromToken(fromToken);
}

export function getSwapDefaultTokenConfigNetworkId({
  networkId,
  swapType,
}: {
  networkId?: string;
  swapType?: ESwapTabSwitchType;
}) {
  if (
    networkId &&
    (!swapType || swapType === ESwapTabSwitchType.SWAP) &&
    isSwapColdStartAllNetworkContextNetworkId(networkId)
  ) {
    return swapDefaultSetTokens[networkId]?.fromToken?.networkId;
  }
  return networkId;
}

type ISwapDefaultSelectedTokensOptions = {
  networkId?: string;
  swapType?: ESwapTabSwitchType;
  swapNetworks?: ISwapNetwork[];
  defaultConfigStatus?: ISwapDefaultConfigStatus;
};

type ISwapDefaultTokensState =
  | { status: 'loading' }
  | { status: 'empty' }
  | {
      status: 'ready';
      tokens: {
        fromToken?: ISwapToken;
        toToken?: ISwapToken;
        swapType: ESwapTabSwitchType;
      };
    };

function getXmrFallbackPair(
  network: ISwapNetwork | undefined,
  swapNetworks: ISwapNetwork[],
) {
  if (network?.supportCrossChainSwap !== true) return undefined;

  const { id, name, symbol, decimals, logoURI } = presetNetworksMap.xmr;
  const fromToken: ISwapToken = {
    networkId: id,
    contractAddress: '',
    name,
    symbol,
    decimals,
    logoURI,
    isNative: true,
  };
  const toToken = getSwapBridgeDefaultToToken(fromToken);
  return swapNetworks.some(
    (target) =>
      target.networkId === toToken.networkId &&
      target.supportCrossChainSwap === true,
  )
    ? { fromToken, toToken }
    : undefined;
}

export function resolveSwapDefaultTokensState({
  networkId,
  swapType: preferredSwapType,
  swapNetworks = [],
  defaultConfigStatus = 'success',
}: ISwapDefaultSelectedTokensOptions): ISwapDefaultTokensState {
  if (!networkId || preferredSwapType === ESwapTabSwitchType.STOCK) {
    return { status: 'empty' };
  }
  if (
    shouldWaitForSwapDefaultConfig({
      networkId,
      swapType: preferredSwapType,
      defaultConfigStatus,
    })
  ) {
    return { status: 'loading' };
  }

  if (preferredSwapType === ESwapTabSwitchType.TWAP) {
    const twapSupportedNetworks = swapNetworks.filter((network) =>
      isSwapTwapSupportedNetwork(network),
    );
    if (
      !twapSupportedNetworks.length &&
      defaultConfigStatus === 'pending' &&
      (!swapNetworks.length ||
        swapNetworks.every(
          (network) => typeof network.supportTwap !== 'boolean',
        ))
    ) {
      return { status: 'loading' };
    }
    const hasLimitPair = (targetNetworkId?: string) => {
      const pair = targetNetworkId
        ? swapDefaultSetTokens[targetNetworkId]
        : undefined;
      return Boolean(pair?.limitFromToken && pair?.limitToToken);
    };
    let twapTargetNetworkId: string | undefined;
    if (
      !isSwapColdStartAllNetworkContextNetworkId(networkId) &&
      hasLimitPair(networkId) &&
      (!swapNetworks.length ||
        twapSupportedNetworks.some((net) => net.networkId === networkId))
    ) {
      twapTargetNetworkId = networkId;
    } else if (twapSupportedNetworks.length > 0) {
      twapTargetNetworkId =
        twapSupportedNetworks.find((net) => hasLimitPair(net.networkId))
          ?.networkId ?? twapSupportedNetworks[0]?.networkId;
    } else if (!swapNetworks.length) {
      const candidateNetworkId = isSwapColdStartAllNetworkContextNetworkId(
        networkId,
      )
        ? swapDefaultSetTokens[networkId]?.fromToken?.networkId
        : networkId;
      if (hasLimitPair(candidateNetworkId)) {
        twapTargetNetworkId = candidateNetworkId;
      }
    }
    if (!twapTargetNetworkId) {
      return { status: 'empty' };
    }
    const twapPresetPair = swapDefaultSetTokens[twapTargetNetworkId];
    const twapNetwork = swapNetworks.find(
      (net) => net.networkId === twapTargetNetworkId,
    );
    const twapBackendPair =
      defaultConfigStatus === 'failed'
        ? undefined
        : getSwapNetworkDefaultTokenPair(twapNetwork, swapNetworks);
    const twapFromToken =
      twapPresetPair?.limitFromToken ??
      (twapBackendPair?.fromToken && !twapBackendPair.fromToken.isNative
        ? twapBackendPair.fromToken
        : undefined);
    const twapToToken =
      twapPresetPair?.limitToToken ??
      twapBackendPair?.toToken ??
      twapPresetPair?.toToken;
    if (!twapFromToken && !twapToToken) {
      return { status: 'empty' };
    }
    return {
      status: 'ready',
      tokens: {
        fromToken: twapFromToken,
        toToken: twapToToken,
        swapType: ESwapTabSwitchType.TWAP,
      },
    };
  }

  const defaultTokens = swapDefaultSetTokens[networkId];
  const useLimitDefaults = preferredSwapType === ESwapTabSwitchType.LIMIT;
  const configNetworkId = getSwapDefaultTokenConfigNetworkId({
    networkId,
    swapType: preferredSwapType,
  });
  const configNetwork = swapNetworks.find(
    (network) => network.networkId === configNetworkId,
  );
  if (isXmrSwapNetwork(networkId)) {
    if (isXmrUnavailableOnWeb(networkId) || useLimitDefaults) {
      return { status: 'empty' };
    }
    if (defaultConfigStatus === 'pending') return { status: 'loading' };
    if (defaultConfigStatus !== 'success') return { status: 'empty' };

    const pair =
      getSwapNetworkDefaultTokenPair(configNetwork, swapNetworks) ??
      getXmrFallbackPair(configNetwork, swapNetworks);
    return pair
      ? {
          status: 'ready',
          tokens: { ...pair, swapType: ESwapTabSwitchType.BRIDGE },
        }
      : { status: 'empty' };
  }
  const backendDefaultTokens =
    defaultConfigStatus === 'failed'
      ? undefined
      : getSwapNetworkDefaultTokenPair(configNetwork, swapNetworks);
  const fromToken = useLimitDefaults
    ? defaultTokens?.limitFromToken
    : (backendDefaultTokens?.fromToken ?? defaultTokens?.fromToken);
  const toToken = getSwapDefaultToTokenForSwapType({
    fromToken,
    homeNetworkId: networkId,
    preferredSwapType,
    toToken: useLimitDefaults
      ? defaultTokens?.limitToToken
      : (backendDefaultTokens?.toToken ?? defaultTokens?.toToken),
  });
  if (!fromToken && !toToken) {
    return { status: 'empty' };
  }

  return {
    status: 'ready',
    tokens: {
      fromToken,
      toToken,
      swapType: useLimitDefaults
        ? (preferredSwapType ?? ESwapTabSwitchType.LIMIT)
        : getDefaultSelectedTokensSwapType({ fromToken, toToken }),
    },
  };
}

export function buildSwapDefaultSelectedTokensForNetwork(
  options: ISwapDefaultSelectedTokensOptions,
) {
  const state = resolveSwapDefaultTokensState(options);
  return state.status === 'ready' ? state.tokens : undefined;
}

export function buildSwapDefaultTokenSeed({
  fromToken,
  toToken,
}: {
  fromToken?: ISwapToken;
  toToken?: ISwapToken;
}): NonNullable<ISwapSelectedTokensColdStartContext['defaultTokenSeed']> {
  return {
    fromToken: fromToken
      ? {
          networkId: fromToken.networkId,
          contractAddress: fromToken.contractAddress,
        }
      : undefined,
    toToken: toToken
      ? {
          networkId: toToken.networkId,
          contractAddress: toToken.contractAddress,
        }
      : undefined,
  };
}

export function buildSwapDefaultLimitSelectedTokens() {
  const defaultLimitNetworkId = Object.keys(swapDefaultSetTokens).find(
    (networkId) => {
      const defaultTokenSet = swapDefaultSetTokens[networkId];
      return Boolean(
        defaultTokenSet?.limitFromToken && defaultTokenSet?.limitToToken,
      );
    },
  );

  return buildSwapDefaultSelectedTokensForNetwork({
    networkId: defaultLimitNetworkId,
    swapType: ESwapTabSwitchType.LIMIT,
  });
}

export function getSwapSelectedTokensColdStartContextNetworkId({
  accountNetworkId,
  fromTokenNetworkId,
}: {
  accountNetworkId?: string;
  fromTokenNetworkId?: string;
}) {
  if (
    accountNetworkId &&
    isSwapColdStartAllNetworkContextNetworkId(accountNetworkId)
  ) {
    return accountNetworkId;
  }

  return fromTokenNetworkId ?? accountNetworkId;
}

function buildSwapAutomaticDefaultTokenContextForAccountKey({
  accountKey,
  homeNetworkId,
  fromToken,
  toToken,
  swapType,
  now = Date.now(),
}: {
  accountKey?: string;
  homeNetworkId?: string;
  fromToken?: ISwapToken;
  toToken?: ISwapToken;
  swapType: ESwapTabSwitchType;
  now?: number;
}): ISwapSelectedTokensColdStartContext | undefined {
  const networkId = getSwapSelectedTokensColdStartContextNetworkId({
    accountNetworkId: homeNetworkId,
    fromTokenNetworkId: fromToken?.networkId,
  });
  if (!accountKey || !networkId || !homeNetworkId) {
    return undefined;
  }
  return {
    accountKey,
    networkId,
    swapType,
    updatedAt: now,
    defaultTokenSeed: buildSwapDefaultTokenSeed({ fromToken, toToken }),
  };
}

export function buildSwapAutomaticDefaultTokenContext({
  homeSelectedAccount,
  fromToken,
  toToken,
  swapType,
  now = Date.now(),
}: {
  homeSelectedAccount?: ISwapHomeSelectedAccountForDefaults;
  fromToken?: ISwapToken;
  toToken?: ISwapToken;
  swapType: ESwapTabSwitchType;
  now?: number;
}): ISwapSelectedTokensColdStartContext | undefined {
  return buildSwapAutomaticDefaultTokenContextForAccountKey({
    accountKey:
      buildSwapSelectedTokensColdStartAccountKeyFromSelectedAccount(
        homeSelectedAccount,
      ),
    homeNetworkId: homeSelectedAccount?.networkId,
    fromToken,
    toToken,
    swapType,
    now,
  });
}

// The default pair of a Home network for a form that knows its account only by
// key. Undefined while the default config is still loading, or when the
// network has no default pair.
export function buildSwapDefaultSelectedTokensForAccountKey({
  accountKey,
  homeNetworkId,
  swapType: preferredSwapType,
  swapNetworks,
  defaultConfigStatus = 'success',
  now = Date.now(),
}: {
  accountKey?: string;
  homeNetworkId?: string;
  swapType?: ESwapTabSwitchType;
  swapNetworks?: ISwapNetwork[];
  defaultConfigStatus?: ISwapDefaultConfigStatus;
  now?: number;
}) {
  const selectedTokens = buildSwapDefaultSelectedTokensForNetwork({
    networkId: homeNetworkId,
    swapType: preferredSwapType,
    swapNetworks,
    defaultConfigStatus,
  });
  if (!selectedTokens) {
    return undefined;
  }
  const { fromToken, toToken, swapType } = selectedTokens;
  const context = buildSwapAutomaticDefaultTokenContextForAccountKey({
    accountKey,
    homeNetworkId,
    fromToken,
    toToken,
    swapType,
    now,
  });
  if (!context) {
    return undefined;
  }
  return { fromToken, toToken, context, swapType };
}

export function buildSwapDefaultSelectedTokensFromHomeAccount({
  homeSelectedAccount,
  swapType: preferredSwapType,
  swapNetworks,
  defaultConfigStatus = 'success',
  now = Date.now(),
}: {
  homeSelectedAccount?: ISwapHomeSelectedAccountForDefaults;
  swapType?: ESwapTabSwitchType;
  swapNetworks?: ISwapNetwork[];
  defaultConfigStatus?: ISwapDefaultConfigStatus;
  now?: number;
}) {
  const homeNetworkId = homeSelectedAccount?.networkId;
  if (!homeNetworkId) {
    return undefined;
  }

  if (preferredSwapType === ESwapTabSwitchType.STOCK) {
    return undefined;
  }
  return buildSwapDefaultSelectedTokensForAccountKey({
    accountKey:
      buildSwapSelectedTokensColdStartAccountKeyFromSelectedAccount(
        homeSelectedAccount,
      ),
    homeNetworkId,
    swapType: preferredSwapType,
    swapNetworks,
    defaultConfigStatus,
    now,
  });
}

export function getSelectedTokensColdStartChannelSupport({
  swapType,
  fromToken,
  toToken,
  swapNetworks,
  networkConfigStatus,
}: {
  swapType: ESwapTabSwitchType;
  fromToken?: ISwapToken;
  toToken?: ISwapToken;
  swapNetworks: ISwapNetwork[];
  networkConfigStatus?: ISwapDefaultConfigStatus;
}) {
  if (
    swapType !== ESwapTabSwitchType.LIMIT &&
    swapType !== ESwapTabSwitchType.STOCK &&
    swapType !== ESwapTabSwitchType.TWAP
  ) {
    return true;
  }

  const selectedTokenNetworkId = fromToken?.networkId ?? toToken?.networkId;
  if (!selectedTokenNetworkId) {
    return true;
  }

  if (!swapNetworks.length) {
    return undefined;
  }

  const selectedTokenNetwork = swapNetworks.find(
    (net) => net.networkId === selectedTokenNetworkId,
  );
  if (!selectedTokenNetwork) {
    return true;
  }

  if (swapType === ESwapTabSwitchType.LIMIT) {
    return Boolean(selectedTokenNetwork?.supportLimit);
  }
  if (swapType === ESwapTabSwitchType.TWAP) {
    if (
      typeof selectedTokenNetwork.supportTwap !== 'boolean' &&
      networkConfigStatus === 'pending'
    ) {
      return undefined;
    }
    return isSwapTwapSupportedNetwork(selectedTokenNetwork);
  }
  return Boolean(selectedTokenNetwork?.supportStock);
}

export function getSwapTokenSupportTypes({
  token,
  swapNetworks,
}: {
  token?: ISwapToken;
  swapNetworks: ISwapNetwork[];
}) {
  const supportNet = swapNetworks.find(
    (net) => net.networkId === token?.networkId,
  );
  const supportTypes: ESwapTabSwitchType[] = [];
  if (!supportNet) {
    return supportTypes;
  }

  if (supportNet.supportSingleSwap) {
    supportTypes.push(ESwapTabSwitchType.SWAP);
  }
  if (supportNet.supportCrossChainSwap) {
    supportTypes.push(ESwapTabSwitchType.BRIDGE);
  }
  if (supportNet.supportLimit) {
    supportTypes.push(ESwapTabSwitchType.LIMIT);
  }
  if (isSwapTwapSupportedNetwork(supportNet)) {
    supportTypes.push(ESwapTabSwitchType.TWAP);
  }
  if (supportNet.supportStock) {
    supportTypes.push(ESwapTabSwitchType.STOCK);
  }

  return supportTypes;
}

export function isSwapTokenSupportedBySwapType({
  token,
  swapNetworks,
  swapType,
}: {
  token?: ISwapToken;
  swapNetworks: ISwapNetwork[];
  swapType?: ESwapTabSwitchType;
}) {
  return Boolean(
    swapType &&
    getSwapTokenSupportTypes({ token, swapNetworks }).includes(swapType),
  );
}

export function isSelectedAccountMatched(
  accountA?: IAccountSelectorSelectedAccount,
  accountB?: IAccountSelectorSelectedAccount,
) {
  return (
    accountA?.walletId === accountB?.walletId &&
    accountA?.indexedAccountId === accountB?.indexedAccountId &&
    accountA?.othersWalletAccountId === accountB?.othersWalletAccountId &&
    accountA?.networkId === accountB?.networkId &&
    accountA?.deriveType === accountB?.deriveType
  );
}

export function isSelectedAccountOwnerMatched(
  accountA?: IAccountSelectorSelectedAccount,
  accountB?: IAccountSelectorSelectedAccount,
) {
  const accountKeyA =
    buildSwapSelectedTokensColdStartAccountKeyFromSelectedAccount(accountA);
  const accountKeyB =
    buildSwapSelectedTokensColdStartAccountKeyFromSelectedAccount(accountB);
  return Boolean(accountKeyA && accountKeyA === accountKeyB);
}

export function isSwapAccountSelectionSyncAccepted(outcome: string) {
  return outcome === 'commit' || outcome === 'noop';
}

export function shouldSkipSwapDefaultSelectedTokenSync({
  hasImportParams,
  hasSelectedTokens,
  initialSelectedTokensSynced,
}: {
  hasImportParams: boolean;
  hasSelectedTokens: boolean;
  initialSelectedTokensSynced: boolean;
}) {
  return initialSelectedTokensSynced && !hasImportParams && hasSelectedTokens;
}

export function shouldDeferSwapDefaultSelectedTokenSyncForNativePro({
  isNative,
  swapType,
}: {
  isNative: boolean;
  swapType: ESwapTabSwitchType;
}) {
  return isSwapProModeActive(swapType, isNative);
}

function buildSwapInitTokenConsumptionKey(token?: ISwapToken) {
  if (!token) {
    return '';
  }

  return [
    token.networkId ?? '',
    token.contractAddress ?? '',
    token.isNative ? 'native' : 'token',
    token.symbol ?? '',
  ].join(':');
}

export function buildSwapInitParamsConsumptionKey(params?: ISwapInitParams) {
  if (params?.swapTabPrefill) {
    return `swapTabPrefill:${params.swapTabPrefill.requestId}`;
  }
  if (
    !params?.fromAmount &&
    !params?.importFromToken &&
    !params?.importToToken &&
    !params?.importNetworkId
  ) {
    return undefined;
  }

  const isAutomaticMarketPair =
    params.swapSource === ESwapSource.MARKET &&
    (!params.swapTabSwitchType ||
      params.swapTabSwitchType === ESwapTabSwitchType.SWAP ||
      params.swapTabSwitchType === ESwapTabSwitchType.BRIDGE);
  const marketToken = isAutomaticMarketPair ? params.importToToken : undefined;
  const fixedMarketToken =
    isAutomaticMarketPair && params.marketSwapDirection === 'from'
      ? params.importFromToken
      : marketToken;
  if (
    params.marketSwapDirection &&
    fixedMarketToken &&
    !fixedMarketToken.isStock
  ) {
    // A default counterpart refresh is not a new Market navigation intent.
    return [
      params.fromAmount ?? '',
      params.swapSource,
      params.marketSwapDirection,
      buildSwapInitTokenConsumptionKey(fixedMarketToken),
    ].join('|');
  }

  return [
    params.fromAmount ?? '',
    buildSwapInitTokenConsumptionKey(params.importFromToken),
    buildSwapInitTokenConsumptionKey(params.importToToken),
    params.importNetworkId ?? '',
    params.swapTabSwitchType ?? '',
    params.swapSource ?? '',
    params.marketSwapDirection ?? '',
  ].join('|');
}

export function shouldMarkSwapInitialSelectedTokensSynced({
  hasSelectedTokens,
  hasSyncedSwapSelectedAccountFromHomeStorage,
  selectedTokensColdStartContextValid,
}: {
  hasSelectedTokens: boolean;
  hasSyncedSwapSelectedAccountFromHomeStorage: boolean;
  selectedTokensColdStartContextValid: boolean | undefined;
}) {
  return Boolean(
    hasSelectedTokens &&
    hasSyncedSwapSelectedAccountFromHomeStorage &&
    selectedTokensColdStartContextValid === true,
  );
}

export function isSwapSelectedTokensColdStartContextValidForAccountNetworkSync({
  activeAccount,
  fromToken,
  preserveSelectedTokens,
  selectedTokensColdStartContext,
  toToken,
}: {
  activeAccount?: Parameters<
    typeof buildSwapSelectedTokensColdStartContext
  >[0]['activeAccount'];
  fromToken?: ISwapToken;
  preserveSelectedTokens?: boolean;
  selectedTokensColdStartContext?: ISwapSelectedTokensColdStartContext;
  toToken?: ISwapToken;
}) {
  if (!fromToken && !toToken) {
    return true;
  }
  if (preserveSelectedTokens) {
    return true;
  }
  if (!selectedTokensColdStartContext) {
    return true;
  }

  const currentContext = buildSwapSelectedTokensColdStartContext({
    activeAccount,
    networkId: getSwapSelectedTokensColdStartContextNetworkId({
      accountNetworkId: activeAccount?.network?.id,
      fromTokenNetworkId: fromToken?.networkId,
    }),
  });
  if (!currentContext) {
    return false;
  }

  return isSwapSelectedTokensColdStartContextMatched({
    cachedContext: selectedTokensColdStartContext,
    currentContext,
  });
}

export function shouldSyncSwapSelectedAccountOnHomeAccountUpdate({
  cachedContext,
  swapType,
  eventPayload,
  hasSelectedTokens,
  importNetworkId,
  initialSelectedTokensSynced,
  swapActiveNetworkId,
  swapSelectedAccount,
}: {
  cachedContext?: ISwapSelectedTokensColdStartContext;
  swapType?: ESwapTabSwitchType;
  eventPayload: {
    selectedAccount?: IAccountSelectorSelectedAccount;
    sceneName: EAccountSelectorSceneName;
    num: number;
  };
  hasSelectedTokens: boolean;
  importNetworkId?: string;
  initialSelectedTokensSynced?: boolean;
  swapActiveNetworkId?: string;
  swapSelectedAccount?: IAccountSelectorSelectedAccount;
}) {
  if (!isHomeMainAccountUpdate({ eventPayload })) {
    return false;
  }

  if (!eventPayload.selectedAccount?.networkId) {
    return false;
  }

  // An explicit asset entry already on its owner's member network must not
  // replay Home's older All Networks selection and cancel token initialization.
  if (
    importNetworkId &&
    swapSelectedAccount?.networkId === importNetworkId &&
    networkUtils.isAllNetwork({
      networkId: eventPayload.selectedAccount.networkId,
    }) &&
    isSelectedAccountOwnerMatchedIgnoringDeriveType(
      eventPayload.selectedAccount,
      swapSelectedAccount,
    )
  ) {
    return false;
  }

  if (
    shouldSyncSwapAutomaticDefaultNetwork({
      cachedContext,
      selectedAccount: eventPayload.selectedAccount,
      swapType,
    })
  ) {
    return true;
  }

  if (hasSelectedTokens) {
    if (
      cachedContext?.defaultTokenSeed &&
      isSwapSelectedTokensColdStartContextMatchedWithSelectedAccount({
        cachedContext,
        selectedAccount: eventPayload.selectedAccount,
      }) === true &&
      swapSelectedAccount?.networkId !== eventPayload.selectedAccount.networkId
    ) {
      return true;
    }
    if (
      isSwapSelectedTokensColdStartOwnerMatchedWithSelectedAccountIgnoringDeriveType(
        {
          cachedContext,
          selectedAccount: eventPayload.selectedAccount,
        },
      )
    ) {
      return !isSelectedAccountOwnerMatchedIgnoringDeriveType(
        eventPayload.selectedAccount,
        swapSelectedAccount,
      );
    }

    if (
      initialSelectedTokensSynced &&
      isSelectedAccountOwnerMatchedIgnoringDeriveType(
        eventPayload.selectedAccount,
        swapSelectedAccount,
      )
    ) {
      return false;
    }

    return (
      isSwapSelectedTokensColdStartContextMatchedWithSelectedAccount({
        cachedContext,
        selectedAccount: eventPayload.selectedAccount,
      }) !== true
    );
  }

  if (
    swapActiveNetworkId &&
    swapActiveNetworkId !== eventPayload.selectedAccount.networkId
  ) {
    return true;
  }

  return !isSelectedAccountMatched(
    eventPayload.selectedAccount,
    swapSelectedAccount,
  );
}

export function buildSwapSelectedAccountSyncedFromHome({
  homeSelectedAccount,
  swapSelectedAccount,
}: {
  homeSelectedAccount: IAccountSelectorSelectedAccount;
  swapSelectedAccount: IAccountSelectorSelectedAccount;
}): IAccountSelectorSelectedAccount {
  return {
    ...swapSelectedAccount,
    walletId: homeSelectedAccount.walletId,
    indexedAccountId: homeSelectedAccount.indexedAccountId,
    othersWalletAccountId: homeSelectedAccount.othersWalletAccountId,
    focusedWallet: homeSelectedAccount.focusedWallet,
    networkId: homeSelectedAccount.networkId,
    deriveType:
      homeSelectedAccount.deriveType ?? swapSelectedAccount.deriveType,
  };
}

/**
 * Prepares the swap selection a home change should commit, running the same
 * others-wallet account/network pair fix as the Effects-path delivery of that
 * change (`syncHomeAndSwapSelectedAccount`, previously the only fixing path).
 * Both deliveries carry one event revision, so producing an equal value here
 * lets the compare-if-newer gate settle the later write on noop instead of
 * SkipEqualEventConflict pinning an unfixed pair.
 */
export async function prepareSwapSelectedAccountSyncedFromHome({
  fixOthersWalletAccountNetworkPair,
  homeSelectedAccount,
  swapSelectedAccount,
}: {
  /**
   * Bridge to `serviceAccountSelector.fixOthersWalletAccountNetworkPair`,
   * injected so this module stays free of runtime background imports.
   */
  fixOthersWalletAccountNetworkPair: (params: {
    selectedAccount: IAccountSelectorSelectedAccount;
    source: string;
  }) => Promise<IAccountSelectorSelectedAccount>;
  homeSelectedAccount: IAccountSelectorSelectedAccount;
  swapSelectedAccount: IAccountSelectorSelectedAccount;
}): Promise<IAccountSelectorSelectedAccount> {
  const candidate = buildSwapSelectedAccountSyncedFromHome({
    homeSelectedAccount,
    swapSelectedAccount,
  });
  const { walletId, networkId, othersWalletAccountId } = candidate;
  if (
    // Local mirror of fixOthersWalletAccountNetworkPair's own early exits:
    // the dominant inputs (HD wallets, incomplete pairs, all-network) resolve
    // to "no fix" here without paying the RPC round-trip.
    !walletId ||
    !networkId ||
    !othersWalletAccountId ||
    !accountUtils.isOthersWallet({ walletId }) ||
    networkUtils.isAllNetwork({ networkId })
  ) {
    return candidate;
  }
  try {
    return await fixOthersWalletAccountNetworkPair({
      selectedAccount: candidate,
      source: 'syncSwapSelectedAccountFromHome',
    });
  } catch {
    // The fix already returns its input on internal lookup failures; this
    // catch covers the RPC layer itself (background unreachable), keeping the
    // sync non-blocking with the unfixed candidate.
    return candidate;
  }
}
