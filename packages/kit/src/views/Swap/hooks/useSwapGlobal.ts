import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useIntl } from 'react-intl';

import { useIsOverlayPage } from '@onekeyhq/components';
import { useRouteIsFocused as useIsFocused } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import type { IAccountSelectorSelectedAccount } from '@onekeyhq/kit-bg/src/dbs/simple/entity/SimpleDbEntityAccountSelector';
import {
  EJotaiContextStoreNames,
  useInAppNotificationAtom,
  useSwapFromMarketJumpTokenAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { writeContextAtomColdStartCacheValues } from '@onekeyhq/kit-bg/src/states/jotai/utils';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import { CONTEXT_ATOM_COLD_START_CACHE_KEYS } from '@onekeyhq/shared/src/consts/jotaiConsts';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import type { IAppEventBusPayload } from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ETabRoutes } from '@onekeyhq/shared/src/routes';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import {
  getSwapEntryDefaultToToken,
  isSwapTabPrefillRetired,
  shouldReserveSwapGas,
} from '@onekeyhq/shared/src/utils/swapEntryUtils';
import {
  buildUnifiedSwapProviderManagers,
  canUseUnifiedSwapProviderManagers,
} from '@onekeyhq/shared/src/utils/swapProviderManagerUtils';
import { isXmrSwapNetwork } from '@onekeyhq/shared/src/utils/swapXmrUtils';
import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';
import { swapDefaultSetTokens } from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import type {
  IMarketPresetTokenContext,
  ISwapInitParams,
  ISwapTabPrefill,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';
import {
  ESwapDirectionType,
  ESwapLimitOrderExpiryStep,
  ESwapSource,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import useListenTabFocusState from '../../../hooks/useListenTabFocusState';
import {
  useActiveAccount,
  useSelectedAccount,
} from '../../../states/jotai/contexts/accountSelector';
import {
  isSwapPayNetworkSync,
  useAccountSelectorActions,
} from '../../../states/jotai/contexts/accountSelector/actions';
import { hasSelectedAccountIdentity } from '../../../states/jotai/contexts/accountSelector/activeAccountInitGuard';
import { ESelectionUpdateOutcome } from '../../../states/jotai/contexts/accountSelector/outcomes';
import {
  type ISwapInputAmountDraft,
  type ISwapTokenPair,
  useGetSwapTabPrefillEditRevision,
  useSwapActions,
  useSwapColdStartScopeKey,
  useSwapFromTokenAmountAtom,
  useSwapInitialSelectedTokensSyncedAtom,
  useSwapMevConfigAtom,
  useSwapNativeTokenReserveGasAtom,
  useSwapPendingMarketPairAtom,
  useSwapSelectFromTokenAtom,
  useSwapSelectToTokenAtom,
  useSwapSelectedTokensColdStartContextAtom,
  useSwapStockSelectedTokenAtom,
  useSwapTabPrefillEditRevisionAtom,
  useSwapTipsAtom,
  useSwapToTokenAmountAtom,
  useSwapTypeSwitchAtom,
} from '../../../states/jotai/contexts/swap';
import {
  isSwapInputAmountDraftForTokenPair,
  useRevalidateRestoredMarketPair,
} from '../../../states/jotai/contexts/swap/actions';
import { getMarketSwapDefaultPair } from '../utils/marketSwapDefaultPair';
import {
  SWAP_COLD_START_HOME_SCENE_NAME,
  buildSwapAutomaticDefaultTokenContext,
  buildSwapDefaultSelectedTokensForNetwork,
  buildSwapDefaultTokenSeed,
  buildSwapInitParamsConsumptionKey,
  buildSwapSelectedTokensColdStartAccountKeyFromSelectedAccount,
  buildSwapSelectedTokensColdStartContext,
  getSelectedTokensColdStartChannelSupport,
  getSwapSelectedTokensColdStartContextNetworkId,
  getSwapSelectedTokensContextForAnotherHomeOwner,
  getSwapTokenSupportTypes,
  isSelectedAccountMatched,
  isSelectedAccountOwnerMatched,
  isSwapAccountSelectionSyncAccepted,
  isSwapColdStartAllNetworkContextNetworkId,
  isSwapSelectedTokensColdStartContextMatched,
  isSwapTokenSupportedBySwapType,
  prepareSwapSelectedAccountSyncedFromHome,
  resolveSwapTokenNetworkLogoURI,
  shouldDeferSwapDefaultSelectedTokenSyncForNativePro,
  shouldMarkSwapInitialSelectedTokensSynced,
  shouldPreserveSwapUserInputAmountOnAccountSwitch,
  shouldPreserveSwapUserInputOnAccountSwitch,
  shouldSkipSwapDefaultSelectedTokenSync,
  shouldSyncSwapSelectedAccountOnHomeAccountUpdate,
} from '../utils/swapColdStartTokenCacheUtils';
import {
  getSwapBackendDefaultTokensForSeed,
  getSwapDefaultTokenSeedContextForSyncedHomeAccount,
  getSwapSelectedTokensHomeAccountSyncAction,
  isSwapHomeAccountSyncSelectionCurrent,
  shouldDeferSwapDefaultTokenSeedContextUpdate,
} from '../utils/swapDefaultTokenSeedUtils';
import {
  isHomeSwapPairSupported,
  isUnsupportedHomeSwapNetwork,
  resolveHomeSwapFallback,
} from '../utils/swapHomePairUtils';
import {
  getHomeSelectedAccountInfoFromContextStore,
  getLatestHomeSelectedAccountInfo,
} from '../utils/swapHomeSelectedAccountUtils';
import { isSwapNetworkCacheCompatible } from '../utils/swapNetworkCacheUtils';
import { isSameSwapPair } from '../utils/swapSharedPairUtils';
import {
  getSwapExecutionType,
  getSwapNetworkSupportTabSwitchTypes,
  getSwapSupportCheckType,
  getVisibleSwapTabSwitchType,
  getVisibleSwapTabSwitchUpdate,
  isSwapProModeActive,
  isSwapTwapSupportedNetwork,
} from '../utils/swapTypeUtils';

import { resolveMarketJumpIntentAfterHandoff } from './swapMarketJumpIntent';
import { useSwapAddressInfo } from './useSwapAccount';
import { useSwapDefaultConfigDecision } from './useSwapDefaultConfigDecision';
import { useSwapNetworks } from './useSwapNetworks';
import { useSwapProInputToken } from './useSwapPro';
import { useSwapTokenRiskCheck } from './useSwapTokenRiskCheck';

type ISwapDefaultTokenOwner = {
  key: string | undefined;
  account: IAccountSelectorSelectedAccount | undefined;
  swapType: ESwapTabSwitchType;
};

type ISwapTabPrefillOwner = {
  requestId: string;
  editRevision: number;
  account: IAccountSelectorSelectedAccount | undefined;
  settled: boolean;
  pendingHomeSync?: Promise<boolean>;
};

// Tablet rotation hands the same request to a newly mounted Trade form.
const swapTabPrefillOwners = new WeakMap<
  ISwapTabPrefill,
  ISwapTabPrefillOwner
>();

function claimSwapSelectionAccount(
  owner: Pick<ISwapDefaultTokenOwner, 'account'>,
  currentAccount: IAccountSelectorSelectedAccount | undefined,
  restoredPayNetworkId?: string,
) {
  const account = owner.account;
  if (isSelectedAccountMatched(account, currentAccount)) return true;
  // An initialized account may follow only this restored pair's pay network.
  // Initial hydration must preserve any concrete network or derivation.
  const canClaim = hasSelectedAccountIdentity(account)
    ? account &&
      restoredPayNetworkId &&
      currentAccount?.networkId === restoredPayNetworkId &&
      isSelectedAccountOwnerMatched(account, currentAccount) &&
      isSwapPayNetworkSync(account, currentAccount)
    : (!account?.networkId ||
        account.networkId === currentAccount?.networkId) &&
      (!account?.deriveType ||
        account.deriveType === currentAccount?.deriveType);
  if (!canClaim) return false;
  owner.account = currentAccount;
  return true;
}

async function resolveSwapTabPrefillToken(
  identity: IMarketPresetTokenContext,
  checkRiskToken: ReturnType<typeof useSwapTokenRiskCheck>,
) {
  const { networkId } = identity;
  const contractAddress =
    identity.isNative && identity.contractAddress === ''
      ? await backgroundApiProxy.serviceToken.getNativeTokenAddress({
          networkId,
        })
      : identity.contractAddress;
  const tokens = await backgroundApiProxy.serviceSwap.fetchSwapTokenDetails({
    networkId,
    contractAddress,
  });
  const token = tokens?.find(
    (candidate) =>
      !candidate.isStock &&
      Boolean(candidate.isNative) === Boolean(identity.isNative) &&
      equalTokenNoCaseSensitive({
        token1: candidate,
        token2: { networkId, contractAddress },
      }),
  );
  // Leave confirmation to the interactive token picker.
  return token && !(await checkRiskToken(token)) ? token : undefined;
}

function getSelectedTokensColdStartSwapType({
  currentSwapType,
  fromToken,
  toToken,
}: {
  currentSwapType: ESwapTabSwitchType;
  fromToken?: ISwapToken;
  toToken?: ISwapToken;
}) {
  if (
    currentSwapType === ESwapTabSwitchType.STOCK ||
    fromToken?.isStock ||
    toToken?.isStock
  ) {
    return ESwapTabSwitchType.STOCK;
  }

  if (
    fromToken?.networkId &&
    toToken?.networkId &&
    fromToken.networkId !== toToken.networkId
  ) {
    return ESwapTabSwitchType.BRIDGE;
  }

  return currentSwapType;
}

/**
 * Initializes and manages state and side effects for the token swap feature, including networks, tokens, providers, and related UI state.
 *
 * This hook synchronizes swap networks, selected tokens, provider managers, MEV configuration, and swap tips by integrating with background APIs, local storage, and global state atoms. It handles data fetching, caching, and updates in response to parameter changes and app lifecycle events.
 *
 * @param params - Optional parameters for initializing swap state, such as imported tokens or network IDs
 * @returns An object containing `fetchLoading`, indicating whether the swap network list is currently loading
 */
export function useSwapInit(
  params?: ISwapInitParams,
  pendingSwapDraft?: React.RefObject<ISwapInputAmountDraft | undefined>,
  homeNetworkId?: string,
) {
  const isFocused = useIsFocused();
  const checkRiskTokenForPrefill = useSwapTokenRiskCheck();
  const {
    defaultConfigStatusRef: initialDefaultConfigStatusRef,
    fetchSwapNetworks,
    hasRefreshedSwapNetworksRef,
    networkListFetching,
    networkConfigStatus,
    networkConfigStatusRef,
    swapNetworks,
    swapNetworksRef,
  } = useSwapNetworks();
  const revalidateRestoredMarketPair = useRevalidateRestoredMarketPair();
  const [pendingMarketPair, setPendingMarketPair] =
    useSwapPendingMarketPairAtom();
  const [swapFromToken, setSwapFromToken] = useSwapSelectFromTokenAtom();
  const swapProFromToken = useSwapProInputToken();
  const [toToken, setToToken] = useSwapSelectToTokenAtom();
  const { activeAccount: swapActiveAccount } = useActiveAccount({ num: 0 });
  const { selectedAccount: swapSelectedAccount } = useSelectedAccount({
    num: 0,
  });
  const [, setSwapMevConfig] = useSwapMevConfigAtom();
  const {
    applySwapTabPrefill,
    syncNetworksSort,
    needChangeToken,
    selectToToken,
    selectFromToken,
    resetSwapTokenData,
    swapTypeSwitchAction,
  } = useSwapActions().current;
  const swapAddressInfo = useSwapAddressInfo(ESwapDirectionType.FROM);
  const {
    getSelectedAccount,
    updateSelectedAccountNetwork,
    updateSelectedAccount,
  } = useAccountSelectorActions().current;
  const [skipSyncDefaultSelectedToken, setSkipSyncDefaultSelectedToken] =
    useState<boolean>(false);
  const [defaultTokenRetry, setDefaultTokenRetry] = useState(0);
  const emptyAccountRetryOwnerRef = useRef<
    | {
        key: string | undefined;
        account: ReturnType<typeof getSelectedAccount> | undefined;
      }
    | undefined
  >(undefined);
  const emptyAccountRetryUsedOwnerRef = useRef<
    | {
        key: string | undefined;
        account: ReturnType<typeof getSelectedAccount> | undefined;
      }
    | undefined
  >(undefined);
  const emptyAccountRetryTimerRef = useRef<
    ReturnType<typeof setTimeout> | undefined
  >(undefined);
  useEffect(
    () => () => {
      clearTimeout(emptyAccountRetryTimerRef.current);
      emptyAccountRetryTimerRef.current = undefined;
      emptyAccountRetryOwnerRef.current = undefined;
    },
    [],
  );
  const normalizedSwapTabSwitchType = getVisibleSwapTabSwitchType(
    params?.swapTabSwitchType,
  );
  const supportCheckSwapTabSwitchType = getSwapSupportCheckType(
    params?.swapTabSwitchType,
  );
  const baseSwapInitParamsConsumptionKey =
    buildSwapInitParamsConsumptionKey(params);
  const swapTabPrefill = params?.swapTabPrefill;
  const onSwapTabPrefillHandled = params?.onSwapTabPrefillHandled;
  const prefillSelectedAccount = swapTabPrefill
    ? swapSelectedAccount
    : undefined;
  const swapInitParamsConsumptionKey =
    params?.tradeAgainFromHistory && baseSwapInitParamsConsumptionKey
      ? `${baseSwapInitParamsConsumptionKey}|tradeAgainFromHistory|${params.tradeAgainRequestId ?? ''}`
      : baseSwapInitParamsConsumptionKey;
  const [swapTypeSwitch] = useSwapTypeSwitchAtom();
  const swapColdStartScopeKey = useSwapColdStartScopeKey();
  const rootSwapInitType =
    swapColdStartScopeKey === `store:${EJotaiContextStoreNames.swap}`
      ? swapTypeSwitch
      : undefined;
  const { defaultConfigStatus, getDefaultConfigStatus } =
    useSwapDefaultConfigDecision({
      intentKey: swapInitParamsConsumptionKey ?? rootSwapInitType,
      initialStatusRef: initialDefaultConfigStatusRef,
      networkConfigStatus,
    });
  const getAutomaticDefaultConfigStatus = useCallback(
    (networkId?: string) =>
      // XMR defaults need confirmed support from the current network response.
      isXmrSwapNetwork(networkId)
        ? networkConfigStatusRef.current
        : getDefaultConfigStatus(),
    [getDefaultConfigStatus, networkConfigStatusRef],
  );
  const swapInitParamsSnapshot = {
    key: swapInitParamsConsumptionKey,
    // An amount alone is a new input on the same pair. Default writes still
    // use the full consumption key, including the amount.
    marketPairKey:
      params?.fromAmount &&
      !params.importFromToken &&
      !params.importToToken &&
      !params.importNetworkId &&
      !params.tradeAgainFromHistory &&
      !swapTabPrefill
        ? undefined
        : swapInitParamsConsumptionKey,
    swapTabPrefillRequestId: swapTabPrefill?.requestId,
    fromToken: params?.importFromToken,
    toToken: params?.importToToken,
    tradeAgainFromHistory: Boolean(params?.tradeAgainFromHistory),
    isFocused,
  };
  const latestSwapInitParamsRef = useRef(swapInitParamsSnapshot);
  latestSwapInitParamsRef.current = swapInitParamsSnapshot;
  useEffect(() => {
    latestSwapInitParamsRef.current.isFocused = isFocused;
    return () => {
      latestSwapInitParamsRef.current.isFocused = false;
    };
  }, [isFocused]);
  const swapAddressInfoRef =
    useRef<ReturnType<typeof useSwapAddressInfo>>(undefined);
  const [, setInAppNotification] = useInAppNotificationAtom();
  const [fromTokenAmount, setFromTokenAmount] = useSwapFromTokenAmountAtom();
  const [toTokenAmount, setToTokenAmount] = useSwapToTokenAmountAtom();
  const [, setSwapNativeTokenReserveGas] = useSwapNativeTokenReserveGasAtom();
  const [, setSwapTips] = useSwapTipsAtom();
  const [selectedTokensColdStartContext, setSelectedTokensColdStartContext] =
    useSwapSelectedTokensColdStartContextAtom();
  const [swapStockSelectedToken, setSwapStockSelectedToken] =
    useSwapStockSelectedTokenAtom();
  const [initialSelectedTokensSynced, setInitialSelectedTokensSynced] =
    useSwapInitialSelectedTokensSyncedAtom();
  const fromToken = useMemo(() => {
    if (isSwapProModeActive(swapTypeSwitch, platformEnv.isNative)) {
      return swapProFromToken;
    }
    return swapFromToken;
  }, [swapProFromToken, swapTypeSwitch, swapFromToken]);
  const swapTypeSwitchRef = useRef(swapTypeSwitch);
  if (swapTypeSwitchRef.current !== swapTypeSwitch) {
    swapTypeSwitchRef.current = swapTypeSwitch;
  }
  const focusSwapPro = useMemo(() => {
    return isSwapProModeActive(swapTypeSwitch, platformEnv.isNative);
  }, [swapTypeSwitch]);
  if (swapAddressInfoRef.current !== swapAddressInfo) {
    swapAddressInfoRef.current = swapAddressInfo;
  }
  const swapActiveAccountRef =
    useRef<typeof swapActiveAccount>(swapActiveAccount);
  if (swapActiveAccountRef.current !== swapActiveAccount) {
    swapActiveAccountRef.current = swapActiveAccount;
  }
  const swapSelectedAccountRef = useRef(swapSelectedAccount);
  if (swapSelectedAccountRef.current !== swapSelectedAccount) {
    swapSelectedAccountRef.current = swapSelectedAccount;
  }
  const selectedTokensColdStartContextRef = useRef(
    selectedTokensColdStartContext,
  );
  if (
    selectedTokensColdStartContextRef.current !== selectedTokensColdStartContext
  ) {
    selectedTokensColdStartContextRef.current = selectedTokensColdStartContext;
  }
  const swapStockSelectedTokenRef = useRef(swapStockSelectedToken);
  if (swapStockSelectedTokenRef.current !== swapStockSelectedToken) {
    swapStockSelectedTokenRef.current = swapStockSelectedToken;
  }
  const initialSelectedTokensSyncedRef = useRef(initialSelectedTokensSynced);
  if (initialSelectedTokensSyncedRef.current !== initialSelectedTokensSynced) {
    initialSelectedTokensSyncedRef.current = initialSelectedTokensSynced;
  }
  const applySwapMarketJumpTokenRef = useRef<() => Promise<void>>(
    async () => undefined,
  );
  const swapFromMarketJumpTokenRef = useRef<{
    token: ISwapToken | undefined;
    type: ESwapTabSwitchType;
    amount?: string;
    otherToken?: ISwapToken | undefined;
    direction: 'from' | 'to';
  }>(undefined);
  const [swapFromMarketJumpToken, setSwapFromMarketJumpToken] =
    useSwapFromMarketJumpTokenAtom();
  if (swapFromMarketJumpTokenRef.current !== swapFromMarketJumpToken) {
    swapFromMarketJumpTokenRef.current = swapFromMarketJumpToken;
  }
  const fromTokenRef = useRef<ISwapToken>(undefined);
  if (fromTokenRef.current !== swapFromToken) {
    fromTokenRef.current = swapFromToken;
  }
  const toTokenRef = useRef<ISwapToken>(undefined);
  if (toTokenRef.current !== toToken) {
    toTokenRef.current = toToken;
  }
  const selectedTokensRuntimeChannelSupport = useMemo(
    () =>
      getSelectedTokensColdStartChannelSupport({
        swapType: swapTypeSwitch,
        fromToken: swapFromToken,
        toToken,
        swapNetworks,
        networkConfigStatus,
      }),
    [networkConfigStatus, swapFromToken, swapTypeSwitch, swapNetworks, toToken],
  );
  const isNativeProTokenOwner =
    shouldDeferSwapDefaultSelectedTokenSyncForNativePro({
      isNative: Boolean(platformEnv.isNative),
      swapType: swapTypeSwitch,
    });
  const fromTokenAmountRef = useRef<{ value: string; isInput: boolean }>(
    fromTokenAmount,
  );
  if (
    fromTokenAmountRef.current?.value !== fromTokenAmount?.value ||
    fromTokenAmountRef.current?.isInput !== fromTokenAmount?.isInput
  ) {
    fromTokenAmountRef.current = fromTokenAmount;
  }
  const toTokenAmountRef = useRef<{ value: string; isInput: boolean }>(
    toTokenAmount,
  );
  if (
    toTokenAmountRef.current?.value !== toTokenAmount?.value ||
    toTokenAmountRef.current?.isInput !== toTokenAmount?.isInput
  ) {
    toTokenAmountRef.current = toTokenAmount;
  }
  const hasSyncedSwapSelectedAccountFromHomeStorageRef = useRef(false);
  const appliedImportNetworkIdRef = useRef<string | undefined>(undefined);
  const consumedSwapInitParamsKeyRef = useRef<string | undefined>(undefined);
  const getSwapTabPrefillEditRevision = useGetSwapTabPrefillEditRevision();
  const [swapTabPrefillEditRevision] = useSwapTabPrefillEditRevisionAtom();
  const rejectedMarketPairRef = useRef<
    ISwapDefaultTokenOwner &
      NonNullable<ReturnType<typeof revalidateRestoredMarketPair>>
  >(undefined);
  const activeSwapTabPrefillEditRevision = swapTabPrefill
    ? swapTabPrefillEditRevision
    : undefined;
  const swapTabPrefillOwnerRef = useRef<ISwapTabPrefillOwner>(undefined);
  const resolvingSwapTabPrefillRef = useRef<string | undefined>(undefined);
  const tradeAgainResetKeyRef = useRef<string | undefined>(undefined);
  // The route selects Stock only until that tab has actually become active.
  // Later user switches must not be undone by the original entry parameters.
  const stockRouteIntentRef = useRef({
    key: swapInitParamsConsumptionKey,
    type: params?.swapTabSwitchType,
    activated: false,
  });
  if (
    stockRouteIntentRef.current.key !== swapInitParamsConsumptionKey ||
    stockRouteIntentRef.current.type !== params?.swapTabSwitchType
  ) {
    stockRouteIntentRef.current = {
      key: swapInitParamsConsumptionKey,
      type: params?.swapTabSwitchType,
      activated: false,
    };
  }
  if (swapTypeSwitch === ESwapTabSwitchType.STOCK) {
    stockRouteIntentRef.current.activated = true;
  }
  const getCurrentRouteSwapType = useCallback(
    (fallback: ESwapTabSwitchType) =>
      params?.swapTabSwitchType === ESwapTabSwitchType.STOCK &&
      stockRouteIntentRef.current.activated &&
      swapTypeSwitchRef.current !== ESwapTabSwitchType.STOCK
        ? swapTypeSwitchRef.current
        : (params?.swapTabSwitchType ?? fallback),
    [params?.swapTabSwitchType],
  );
  const deferredImportedTokensRef = useRef<
    | {
        key: string | undefined;
        editRevision?: number;
        swapType: ESwapTabSwitchType;
        fromToken: ISwapToken | undefined;
        toToken: ISwapToken | undefined;
      }
    | undefined
  >(undefined);
  // A Market pair set while the Home copy was refused as older. Its params stay
  // unconsumed: no account is stored with such a pair, so the first Home account
  // that is accepted replaces it, and the next run has to import it again.
  const marketPairWithoutHomeRef = useRef<
    | {
        key: string | undefined;
        hasRefreshedNetworks: boolean;
        fromToken: ISwapToken | undefined;
        toToken: ISwapToken | undefined;
      }
    | undefined
  >(undefined);
  if (marketPairWithoutHomeRef.current?.key !== swapInitParamsConsumptionKey) {
    marketPairWithoutHomeRef.current = undefined;
  }
  const markSwapInitParamsConsumed = useCallback(() => {
    if (swapInitParamsConsumptionKey) {
      consumedSwapInitParamsKeyRef.current = swapInitParamsConsumptionKey;
      deferredImportedTokensRef.current = undefined;
      if (params?.importFromToken || params?.importToToken) {
        setPendingMarketPair((current) =>
          current === pendingMarketPair ? undefined : current,
        );
      }
    }
  }, [
    swapInitParamsConsumptionKey,
    params?.importFromToken,
    params?.importToToken,
    pendingMarketPair,
    setPendingMarketPair,
  ]);
  const shouldPreserveUserInputAmount = useCallback(() => {
    const hasImportParams = Boolean(
      params?.importFromToken ||
      params?.importToToken ||
      params?.importNetworkId,
    );
    return shouldPreserveSwapUserInputAmountOnAccountSwitch({
      fromTokenAmount: fromTokenAmountRef.current,
      hasImportParams,
      toTokenAmount: toTokenAmountRef.current,
    });
  }, [params?.importFromToken, params?.importNetworkId, params?.importToToken]);

  const shouldPreserveUserInputSelectedTokens = useCallback(() => {
    const hasImportParams = Boolean(
      params?.importFromToken ||
      params?.importToToken ||
      params?.importNetworkId,
    );
    const hasSelectedTokens = Boolean(
      fromTokenRef.current || toTokenRef.current,
    );
    return shouldPreserveSwapUserInputOnAccountSwitch({
      fromTokenAmount: fromTokenAmountRef.current,
      hasImportParams,
      hasSelectedTokens,
      toTokenAmount: toTokenAmountRef.current,
    });
  }, [params?.importFromToken, params?.importNetworkId, params?.importToToken]);

  const getCurrentSelectedTokensColdStartContext = useCallback(
    () =>
      buildSwapSelectedTokensColdStartContext({
        activeAccount: swapActiveAccountRef.current,
        networkId: getSwapSelectedTokensColdStartContextNetworkId({
          accountNetworkId: swapActiveAccountRef.current?.network?.id,
          fromTokenNetworkId: fromTokenRef.current?.networkId,
        }),
        swapType: getSelectedTokensColdStartSwapType({
          currentSwapType: swapTypeSwitchRef.current,
          fromToken: fromTokenRef.current,
          toToken: toTokenRef.current,
        }),
      }),
    [],
  );

  const syncSelectedTokensColdStartSwapType = useCallback(() => {
    const nextSwapType = getSelectedTokensColdStartSwapType({
      currentSwapType: swapTypeSwitchRef.current,
      fromToken: fromTokenRef.current,
      toToken: toTokenRef.current,
    });
    const { nextVisibleSwapType, shouldUpdate } = getVisibleSwapTabSwitchUpdate(
      {
        currentSwapType: swapTypeSwitchRef.current,
        nextSwapType,
      },
    );
    if (!shouldUpdate) {
      return;
    }
    swapTypeSwitchRef.current = nextVisibleSwapType;
    void swapTypeSwitchAction(
      nextVisibleSwapType,
      fromTokenRef.current?.networkId,
    );
  }, [swapTypeSwitchAction]);

  const switchSwapTypeIfNeeded = useCallback(
    (nextSwapType: ESwapTabSwitchType, networkId?: string) => {
      const { nextVisibleSwapType, shouldUpdate } =
        getVisibleSwapTabSwitchUpdate({
          currentSwapType: swapTypeSwitchRef.current,
          nextSwapType,
        });
      if (!shouldUpdate) {
        return;
      }
      swapTypeSwitchRef.current = nextVisibleSwapType;
      void swapTypeSwitchAction(nextVisibleSwapType, networkId);
    },
    [swapTypeSwitchAction],
  );

  const lastRouteSwapTabSwitchTypeRef = useRef(params?.swapTabSwitchType);
  useEffect(() => {
    // Cold mount is owned by SwapHeaderContainer's mount-time switch (which
    // delays to avoid racing default-token init). This effect only serves warm
    // navigation: the tab route param changing while the Swap page is already
    // mounted, e.g. a stocks universal link arriving with the app alive.
    if (lastRouteSwapTabSwitchTypeRef.current === params?.swapTabSwitchType) {
      return;
    }
    lastRouteSwapTabSwitchTypeRef.current = params?.swapTabSwitchType;
    if (
      params?.swapSource === ESwapSource.MARKET &&
      params.marketSwapDirection &&
      consumedSwapInitParamsKeyRef.current === swapInitParamsConsumptionKey
    ) {
      return;
    }
    if (!params?.swapTabSwitchType) {
      return;
    }
    switchSwapTypeIfNeeded(
      params.swapTabSwitchType,
      swapAddressInfoRef.current?.networkId ?? fromTokenRef.current?.networkId,
    );
  }, [
    params?.swapTabSwitchType,
    params?.swapSource,
    params?.marketSwapDirection,
    swapInitParamsConsumptionKey,
    switchSwapTypeIfNeeded,
  ]);

  const validateSelectedTokensColdStartContext = useCallback(() => {
    if (!fromTokenRef.current && !toTokenRef.current) {
      return true;
    }

    const currentContext = getCurrentSelectedTokensColdStartContext();
    if (!currentContext) {
      return undefined;
    }

    return isSwapSelectedTokensColdStartContextMatched({
      cachedContext: selectedTokensColdStartContextRef.current,
      currentContext,
    });
  }, [getCurrentSelectedTokensColdStartContext]);

  const writeStockSelectedTokensColdStartCache = useCallback(
    (
      currentContext: NonNullable<
        ReturnType<typeof getCurrentSelectedTokensColdStartContext>
      >,
    ) => {
      let stockSelectedToken: ISwapToken | undefined;
      if (swapStockSelectedTokenRef.current?.isStock === true) {
        stockSelectedToken = swapStockSelectedTokenRef.current;
      } else if (fromTokenRef.current?.isStock === true) {
        stockSelectedToken = fromTokenRef.current;
      } else if (toTokenRef.current?.isStock === true) {
        stockSelectedToken = toTokenRef.current;
      }
      if (!stockSelectedToken || !swapColdStartScopeKey) {
        return;
      }
      void writeContextAtomColdStartCacheValues({
        flushImmediately: true,
        entries: [
          {
            coldStartScopeKey: swapColdStartScopeKey,
            coldStartCacheKey:
              CONTEXT_ATOM_COLD_START_CACHE_KEYS.swapSelectFromTokenAtom,
            value: fromTokenRef.current,
          },
          {
            coldStartScopeKey: swapColdStartScopeKey,
            coldStartCacheKey:
              CONTEXT_ATOM_COLD_START_CACHE_KEYS.swapSelectToTokenAtom,
            value: toTokenRef.current,
          },
          {
            coldStartScopeKey: swapColdStartScopeKey,
            coldStartCacheKey:
              CONTEXT_ATOM_COLD_START_CACHE_KEYS.swapSelectedTokensColdStartContextAtom,
            value: currentContext,
          },
          {
            coldStartScopeKey: swapColdStartScopeKey,
            coldStartCacheKey:
              CONTEXT_ATOM_COLD_START_CACHE_KEYS.swapStockSelectedTokenAtom,
            value: stockSelectedToken,
          },
          {
            coldStartScopeKey: swapColdStartScopeKey,
            coldStartCacheKey:
              CONTEXT_ATOM_COLD_START_CACHE_KEYS.swapTypeSwitchAtom,
            value: ESwapTabSwitchType.STOCK,
          },
        ],
      });
    },
    [swapColdStartScopeKey],
  );

  const updateSelectedTokensColdStartContext = useCallback(() => {
    let cachedContext = selectedTokensColdStartContextRef.current;
    if (
      cachedContext?.defaultTokenSeed &&
      shouldPreserveSwapUserInputAmountOnAccountSwitch({
        fromTokenAmount: fromTokenAmountRef.current,
        toTokenAmount: toTokenAmountRef.current,
      })
    ) {
      cachedContext = { ...cachedContext, defaultTokenSeed: undefined };
      selectedTokensColdStartContextRef.current = cachedContext;
      setSelectedTokensColdStartContext(cachedContext);
    }
    const currentContext = getCurrentSelectedTokensColdStartContext();
    if (!currentContext) {
      return;
    }
    // In all-network mode the context network is the `onekeyall--*` sentinel while
    // the from-token carries a concrete chain id, so they never match exactly.
    // Skipping the equality guard here lets the context persist; otherwise the
    // all-network cold-start cache would be dropped on the next launch. Same rule
    // is mirrored in normalizeSwapColdStartCacheSnapshot.
    if (
      !isSwapColdStartAllNetworkContextNetworkId(currentContext.networkId) &&
      fromTokenRef.current?.networkId !== currentContext.networkId
    ) {
      return;
    }

    // Home can publish defaults before the Swap account finishes resolving.
    if (
      shouldDeferSwapDefaultTokenSeedContextUpdate({
        cachedContext,
        currentContext,
      })
    ) {
      return;
    }
    if (
      cachedContext?.accountKey === currentContext.accountKey &&
      cachedContext?.networkId === currentContext.networkId &&
      cachedContext?.swapType === currentContext.swapType
    ) {
      if (currentContext.swapType === ESwapTabSwitchType.STOCK) {
        writeStockSelectedTokensColdStartCache(currentContext);
      }
      return;
    }

    selectedTokensColdStartContextRef.current = currentContext;
    setSelectedTokensColdStartContext(currentContext);
    if (currentContext.swapType === ESwapTabSwitchType.STOCK) {
      writeStockSelectedTokensColdStartCache(currentContext);
    }
  }, [
    getCurrentSelectedTokensColdStartContext,
    setSelectedTokensColdStartContext,
    writeStockSelectedTokensColdStartCache,
  ]);

  const clearSelectedTokensColdStartCache = useCallback(
    ({
      automaticHomeAccount,
      resetSwapType = false,
    }: {
      automaticHomeAccount?: Parameters<
        typeof buildSwapAutomaticDefaultTokenContext
      >[0]['homeSelectedAccount'];
      resetSwapType?: boolean;
    } = {}) => {
      const context = automaticHomeAccount
        ? buildSwapAutomaticDefaultTokenContext({
            homeSelectedAccount: automaticHomeAccount,
            swapType: ESwapTabSwitchType.SWAP,
          })
        : undefined;
      fromTokenRef.current = undefined;
      toTokenRef.current = undefined;
      selectedTokensColdStartContextRef.current = context;
      void resetSwapTokenData(ESwapDirectionType.FROM);
      void resetSwapTokenData(ESwapDirectionType.TO);
      setSelectedTokensColdStartContext(context);
      if (resetSwapType) {
        switchSwapTypeIfNeeded(
          getCurrentRouteSwapType(ESwapTabSwitchType.SWAP),
        );
      }
    },
    [
      getCurrentRouteSwapType,
      resetSwapTokenData,
      setSelectedTokensColdStartContext,
      switchSwapTypeIfNeeded,
    ],
  );

  const markInitialSelectedTokensSynced = useCallback(() => {
    if (initialSelectedTokensSyncedRef.current) {
      return;
    }
    initialSelectedTokensSyncedRef.current = true;
    setInitialSelectedTokensSynced(true);
  }, [setInitialSelectedTokensSynced]);

  const rememberImportedPair = useCallback(() => {
    deferredImportedTokensRef.current = {
      key: swapInitParamsConsumptionKey,
      editRevision: getSwapTabPrefillEditRevision(),
      swapType: swapTypeSwitchRef.current,
      fromToken: fromTokenRef.current,
      toToken: toTokenRef.current,
    };
  }, [getSwapTabPrefillEditRevision, swapInitParamsConsumptionKey]);

  const finishSwapInitParamsSync = useCallback(() => {
    if (
      pendingSwapDraft?.current &&
      (!latestSwapInitParamsRef.current.isFocused ||
        latestSwapInitParamsRef.current.key !== swapInitParamsConsumptionKey)
    ) {
      return;
    }
    markInitialSelectedTokensSynced();
    if (pendingSwapDraft?.current) {
      if (networkConfigStatusRef.current === 'pending') {
        // Defaults can be shown at their deadline. The live network result still owns draft validation.
        rememberImportedPair();
        return;
      }
      const draft = pendingSwapDraft.current;
      pendingSwapDraft.current = undefined;
      if (
        networkConfigStatusRef.current === 'success' &&
        swapTypeSwitchRef.current === ESwapTabSwitchType.SWAP &&
        !fromTokenAmountRef.current.isInput &&
        !toTokenAmountRef.current.isInput &&
        isSwapInputAmountDraftForTokenPair({
          draft,
          fromToken: fromTokenRef.current,
          toToken: toTokenRef.current,
        })
      ) {
        setFromTokenAmount(draft.fromTokenAmount);
        setToTokenAmount(draft.toTokenAmount);
      }
    }
    markSwapInitParamsConsumed();
  }, [
    markInitialSelectedTokensSynced,
    markSwapInitParamsConsumed,
    rememberImportedPair,
    networkConfigStatusRef,
    pendingSwapDraft,
    setFromTokenAmount,
    setToTokenAmount,
    swapInitParamsConsumptionKey,
  ]);

  const isHomeFallbackEntry =
    params?.swapSource === ESwapSource.WALLET_HOME_TRADE_PANEL &&
    !params.tradeAgainFromHistory &&
    !params.importFromToken &&
    !params.importToToken &&
    !params.importNetworkId;

  const syncSwapSelectedAccountFromHome = useCallback(
    async ({
      homeSelectedAccount,
      homeSelectedAccountUpdatedAt,
      importNetworkId,
      sourceRuntimeId,
      shouldCommit,
    }: {
      homeSelectedAccount?: Parameters<
        typeof shouldSyncSwapSelectedAccountOnHomeAccountUpdate
      >[0]['eventPayload']['selectedAccount'];
      /**
       * Ordering source of `homeSelectedAccount`, forwarded untouched to
       * `updateSelectedAccount` (same contract as its `eventUpdatedAt`):
       * a number is the home commit revision the selection was produced
       * with, null marks a source without a revision (may only fill an
       * unversioned slot), undefined marks a local non-event apply that
       * commits unconditionally and mints a fresh revision. Never
       * substitute Date.now() for a missing revision here: a self-minted
       * value outranks the event's real revision, so the Effects-path sync
       * of the same home change (the one that runs
       * fixOthersWalletAccountNetworkPair) would be dropped as older, and
       * later legitimate events would keep losing to the inflated value.
       */
      homeSelectedAccountUpdatedAt: number | null | undefined;
      importNetworkId?: string;
      sourceRuntimeId?: string;
      shouldCommit?: () => boolean;
    }) => {
      if (!homeSelectedAccount) {
        return { synced: false as const, cancelled: false as const };
      }

      const eventPayload = {
        sceneName: SWAP_COLD_START_HOME_SCENE_NAME,
        num: 0,
        selectedAccount: homeSelectedAccount,
      };
      const hasSelectedTokens = Boolean(
        fromTokenRef.current || toTokenRef.current,
      );
      if (
        !shouldSyncSwapSelectedAccountOnHomeAccountUpdate({
          cachedContext: selectedTokensColdStartContextRef.current,
          eventPayload,
          hasSelectedTokens,
          importNetworkId,
          initialSelectedTokensSynced: initialSelectedTokensSyncedRef.current,
          swapActiveNetworkId: swapActiveAccountRef.current?.network?.id,
          swapSelectedAccount: swapSelectedAccountRef.current,
          swapType: swapTypeSwitchRef.current,
        })
      ) {
        return { synced: false as const, cancelled: false as const };
      }

      let clearedSelectedTokens = false;
      const selectedTokenStateAtRequest = {
        context: selectedTokensColdStartContextRef.current,
        fromToken: fromTokenRef.current,
        swapType: swapTypeSwitchRef.current,
        toToken: toTokenRef.current,
      };
      const swapSelectedAccountAtRequest = swapSelectedAccountRef.current;
      // Merge base and others-wallet pair fix are computed before the update
      // mutex and handed to the builder precomputed. Versioned event writes are
      // ordered by revision; storage snapshots have no revision, so they also
      // compare the captured selection before committing after the RPC.
      const preparedSelectedAccount =
        await prepareSwapSelectedAccountSyncedFromHome({
          fixOthersWalletAccountNetworkPair: (fixParams) =>
            backgroundApiProxy.serviceAccountSelector.fixOthersWalletAccountNetworkPair(
              fixParams,
            ),
          homeSelectedAccount,
          swapSelectedAccount: swapSelectedAccountAtRequest,
        });
      const selectionResult = await updateSelectedAccount({
        shouldCommit,
        eventUpdatedAt: homeSelectedAccountUpdatedAt,
        expectedPartialSelection:
          homeSelectedAccountUpdatedAt === undefined
            ? {
                deriveType: swapSelectedAccountAtRequest.deriveType,
                indexedAccountId: swapSelectedAccountAtRequest.indexedAccountId,
                networkId: swapSelectedAccountAtRequest.networkId,
                othersWalletAccountId:
                  swapSelectedAccountAtRequest.othersWalletAccountId,
                walletId: swapSelectedAccountAtRequest.walletId,
              }
            : undefined,
        updateMeta: {
          eventEmitDisabled: true,
          homeToSwapSyncMode: 'account-and-network',
          sourceRuntimeId,
          // The source revision, not the receive time (see the parameter
          // doc): committing the revision the home change was emitted with
          // keeps this write comparable with every other delivery of the
          // same change, and an unversioned source stays unversioned.
          updatedAt: homeSelectedAccountUpdatedAt ?? undefined,
        },
        num: 0,
        builder: () => preparedSelectedAccount,
      });
      if (!isSwapAccountSelectionSyncAccepted(selectionResult.outcome)) {
        return {
          synced: false as const,
          cancelled: true as const,
          selectionOutcome: selectionResult.outcome,
        };
      }
      const selectedAccount = getSelectedAccount({ num: 0 });
      swapSelectedAccountRef.current = selectedAccount;
      if (
        !isSwapHomeAccountSyncSelectionCurrent({
          homeSelectedAccount,
          selectedAccount,
        })
      ) {
        const context = selectedTokensColdStartContextRef.current;
        if (context?.defaultTokenSeed) {
          const nextContext = { ...context, defaultTokenSeed: undefined };
          selectedTokensColdStartContextRef.current = nextContext;
          setSelectedTokensColdStartContext(nextContext);
        }
        markInitialSelectedTokensSynced();
        return { synced: false as const, cancelled: true as const };
      }

      // Keep the outgoing pair visible. In the incoming Home column only the
      // compatibility lookup can replace it, even if account sync finishes late.
      const deferHomePairSync =
        homeNetworkId &&
        (homeNetworkId !== homeSelectedAccount.networkId ||
          isHomeFallbackEntry) &&
        isUnsupportedHomeSwapNetwork(
          homeSelectedAccount.networkId,
          swapNetworksRef.current,
        );
      // Account preparation may have yielded to a user edit.
      const selectedTokenStateIsCurrent =
        fromTokenRef.current === selectedTokenStateAtRequest.fromToken &&
        toTokenRef.current === selectedTokenStateAtRequest.toToken &&
        selectedTokensColdStartContextRef.current ===
          selectedTokenStateAtRequest.context &&
        swapTypeSwitchRef.current === selectedTokenStateAtRequest.swapType;
      if (selectedTokenStateIsCurrent && !deferHomePairSync) {
        const selectedTokensSyncAction =
          getSwapSelectedTokensHomeAccountSyncAction({
            cachedContext: selectedTokensColdStartContextRef.current,
            // The Home read may finish after Native Pro takes ownership.
            deferSelectedTokenSync:
              shouldDeferSwapDefaultSelectedTokenSyncForNativePro({
                isNative: Boolean(platformEnv.isNative),
                swapType: swapTypeSwitchRef.current,
              }),
            hasSelectedTokens,
            homeSelectedAccount,
            initialSelectedTokensSynced: initialSelectedTokensSyncedRef.current,
            preserveSelectedTokens: shouldPreserveUserInputAmount(),
            swapSelectedAccount: swapSelectedAccountAtRequest,
            swapType: swapTypeSwitchRef.current,
            swapNetworks: swapNetworksRef.current,
            defaultConfigStatus:
              initialSelectedTokensSyncedRef.current &&
              networkConfigStatusRef.current === 'success'
                ? 'success'
                : getAutomaticDefaultConfigStatus(
                    homeSelectedAccount.networkId,
                  ),
          });
        if (selectedTokensSyncAction.type === 'replace-with-defaults') {
          const { defaultTokens } = selectedTokensSyncAction;
          fromTokenRef.current = defaultTokens.fromToken;
          toTokenRef.current = defaultTokens.toToken;
          selectedTokensColdStartContextRef.current = defaultTokens.context;
          setSwapFromToken(defaultTokens.fromToken);
          setToToken(defaultTokens.toToken);
          setSelectedTokensColdStartContext(defaultTokens.context);
          switchSwapTypeIfNeeded(
            defaultTokens.swapType,
            defaultTokens.fromToken?.networkId ??
              defaultTokens.toToken?.networkId,
          );
        } else if (selectedTokensSyncAction.type === 'clear') {
          clearedSelectedTokens = true;
          const homeNetworkDefaultTokens = homeSelectedAccount.networkId
            ? swapDefaultSetTokens[homeSelectedAccount.networkId]
            : undefined;
          const shouldPreserveLimitTabWithoutDefaultTokens =
            (swapTypeSwitchRef.current === ESwapTabSwitchType.LIMIT ||
              swapTypeSwitchRef.current === ESwapTabSwitchType.TWAP) &&
            !homeNetworkDefaultTokens?.limitFromToken &&
            !homeNetworkDefaultTokens?.limitToToken;
          clearSelectedTokensColdStartCache({
            automaticHomeAccount:
              swapTypeSwitchRef.current === ESwapTabSwitchType.SWAP
                ? homeSelectedAccount
                : undefined,
            resetSwapType: !shouldPreserveLimitTabWithoutDefaultTokens,
          });
        } else if (hasSelectedTokens) {
          // The pair stays through another Home account and is that account's
          // from here on.
          const cachedContext = selectedTokensColdStartContextRef.current;
          const nextOwnerContext =
            getSwapSelectedTokensContextForAnotherHomeOwner({
              cachedContext,
              selectedAccount,
            });
          if (nextOwnerContext) {
            selectedTokensColdStartContextRef.current = nextOwnerContext;
            // Only the context this sync read changes hands. The form may
            // have been replaced while the account update was pending (the
            // Home trade column starts over for another Home network), and
            // the pair its successor loaded keeps its own context.
            setSelectedTokensColdStartContext((current) =>
              current === cachedContext ? nextOwnerContext : current,
            );
          }
        }
        const syncedSeedContext =
          getSwapDefaultTokenSeedContextForSyncedHomeAccount({
            cachedContext: selectedTokensColdStartContextRef.current,
            homeSelectedAccount,
            selectedAccount,
            fromToken: fromTokenRef.current,
            toToken: toTokenRef.current,
          });
        if (syncedSeedContext) {
          selectedTokensColdStartContextRef.current = syncedSeedContext;
          setSelectedTokensColdStartContext(syncedSeedContext);
        }
      }
      return {
        synced: true as const,
        cancelled: false as const,
        clearedSelectedTokens,
        homeSelectedAccount,
        selectedAccount,
      };
    },
    [
      clearSelectedTokensColdStartCache,
      getSelectedAccount,
      homeNetworkId,
      isHomeFallbackEntry,
      markInitialSelectedTokensSynced,
      shouldPreserveUserInputAmount,
      setSelectedTokensColdStartContext,
      setSwapFromToken,
      setToToken,
      switchSwapTypeIfNeeded,
      updateSelectedAccount,
      swapNetworksRef,
      getAutomaticDefaultConfigStatus,
      networkConfigStatusRef,
    ],
  );

  const syncSwapSelectedAccountFromLatestHome = useCallback(
    async (canCommit?: () => boolean) => {
      if (latestSwapInitParamsRef.current.tradeAgainFromHistory) {
        return { synced: false as const, cancelled: false as const };
      }
      const canCommitHomeSync = () => {
        const current = latestSwapInitParamsRef.current;
        return (
          !current.tradeAgainFromHistory &&
          (canCommit
            ? canCommit()
            : !current.swapTabPrefillRequestId ||
              consumedSwapInitParamsKeyRef.current === current.key)
        );
      };
      const canBootstrapEmptyDefaults = () =>
        latestSwapInitParamsRef.current.key === swapInitParamsConsumptionKey &&
        swapTypeSwitchRef.current === ESwapTabSwitchType.SWAP &&
        !initialSelectedTokensSyncedRef.current &&
        !fromTokenRef.current &&
        !toTokenRef.current &&
        !selectedTokensColdStartContextRef.current &&
        !params?.importFromToken &&
        !params?.importToToken &&
        // Empty entries that start from the home account: its Swap action and
        // the desktop home's trade column.
        (!params?.swapSource ||
          params.swapSource === ESwapSource.WALLET_HOME ||
          params.swapSource === ESwapSource.WALLET_HOME_TRADE_PANEL);
      const emptyDefaultsAtRead = canBootstrapEmptyDefaults();
      const swapSelectionAtRead = swapSelectedAccountRef.current;
      const { selectedAccount, selectedAccountUpdatedAt, sourceRuntimeId } =
        await getLatestHomeSelectedAccountInfo();
      if (!canCommitHomeSync()) {
        return { synced: false as const, cancelled: true as const };
      }
      const bootstrapEmptyDefaults =
        emptyDefaultsAtRead && selectedAccountUpdatedAt !== undefined;
      return syncSwapSelectedAccountFromHome({
        homeSelectedAccount: selectedAccount,
        // An empty entry reads Home as a new initialization intent, not a replay
        // of its older revision. Keep ordinary event ordering and guard this
        // local commit against both Home changes and user takeover during await.
        homeSelectedAccountUpdatedAt: bootstrapEmptyDefaults
          ? undefined
          : selectedAccountUpdatedAt,
        shouldCommit: () => {
          if (!canCommitHomeSync()) {
            return false;
          }
          if (bootstrapEmptyDefaults) {
            const currentHome = getHomeSelectedAccountInfoFromContextStore();
            return (
              latestSwapInitParamsRef.current.isFocused &&
              canBootstrapEmptyDefaults() &&
              isSelectedAccountMatched(
                swapSelectionAtRead,
                getSelectedAccount({ num: 0 }),
              ) &&
              currentHome?.selectedAccountUpdatedAt ===
                selectedAccountUpdatedAt &&
              isSelectedAccountMatched(
                currentHome?.selectedAccount,
                selectedAccount,
              )
            );
          }
          return true;
        },
        importNetworkId:
          params?.swapSource === ESwapSource.TOKEN_DETAIL &&
          (params.importFromToken || params.importToToken)
            ? params.importNetworkId
            : undefined,
        sourceRuntimeId,
      });
    },
    [
      params?.importFromToken,
      params?.importNetworkId,
      params?.importToToken,
      params?.swapSource,
      swapInitParamsConsumptionKey,
      getSelectedAccount,
      syncSwapSelectedAccountFromHome,
    ],
  );

  const homeStorageSyncRef = useRef<{
    owner: ISwapDefaultTokenOwner;
    promise: ReturnType<typeof syncSwapSelectedAccountFromLatestHome>;
  }>(undefined);
  const getTokenOwner = useCallback(
    (source: 'default' | 'restored'): ISwapDefaultTokenOwner => {
      const account = getSelectedAccount({ num: 0 });
      const { key, marketPairKey } = latestSwapInitParamsRef.current;
      return {
        account: !account || source === 'restored' ? account : { ...account },
        key: source === 'restored' ? marketPairKey : key,
        swapType: swapTypeSwitchRef.current,
      };
    },
    [getSelectedAccount],
  );
  const restoredMarketOwner = useMemo(
    () => pendingMarketPair && getTokenOwner('restored'),
    [pendingMarketPair, getTokenOwner],
  );

  const syncSwapSelectedAccountFromLatestHomeStorage = useCallback(
    async (canCommit?: () => boolean, owner?: ISwapDefaultTokenOwner) => {
      if (latestSwapInitParamsRef.current.tradeAgainFromHistory) {
        return { synced: false as const, cancelled: false as const };
      }
      if (homeStorageSyncRef.current) {
        return homeStorageSyncRef.current.promise;
      }

      const syncOwner = owner ?? getTokenOwner('default');
      const promise = syncSwapSelectedAccountFromLatestHome(canCommit)
        .then((result) => {
          if (!result.cancelled) {
            hasSyncedSwapSelectedAccountFromHomeStorageRef.current = true;
          }
          return result;
        })
        .finally(() => {
          if (homeStorageSyncRef.current?.promise === promise) {
            homeStorageSyncRef.current = undefined;
          }
        });
      homeStorageSyncRef.current = { owner: syncOwner, promise };
      return promise;
    },
    [getTokenOwner, syncSwapSelectedAccountFromLatestHome],
  );

  useEffect(() => {
    const handleAccountSelectorSelectedAccountUpdate = (
      eventPayload: IAppEventBusPayload[EAppEventBusNames.AccountSelectorSelectedAccountUpdate],
    ) => {
      if (
        eventPayload.sceneName !== SWAP_COLD_START_HOME_SCENE_NAME ||
        eventPayload.num !== 0
      ) {
        return;
      }
      void syncSwapSelectedAccountFromHome({
        homeSelectedAccount: eventPayload.selectedAccount,
        // The event's own revision; an event without one maps to null
        // (fill-only), never to a locally minted timestamp.
        homeSelectedAccountUpdatedAt:
          eventPayload.selectedAccountUpdatedAt ?? null,
        sourceRuntimeId: eventPayload.sourceRuntimeId,
      }).then((result) => {
        if (!result.synced) {
          return;
        }
        const homeNetworkDefaultTokens = result.homeSelectedAccount.networkId
          ? swapDefaultSetTokens[result.homeSelectedAccount.networkId]
          : undefined;
        if (
          result.clearedSelectedTokens &&
          swapTypeSwitchRef.current === ESwapTabSwitchType.LIMIT &&
          !homeNetworkDefaultTokens?.limitFromToken &&
          !homeNetworkDefaultTokens?.limitToToken
        ) {
          markInitialSelectedTokensSynced();
        }
      });
    };

    appEventBus.on(
      EAppEventBusNames.AccountSelectorSelectedAccountUpdate,
      handleAccountSelectorSelectedAccountUpdate,
    );
    return () => {
      appEventBus.off(
        EAppEventBusNames.AccountSelectorSelectedAccountUpdate,
        handleAccountSelectorSelectedAccountUpdate,
      );
    };
  }, [markInitialSelectedTokensSynced, syncSwapSelectedAccountFromHome]);

  useEffect(() => {
    if (
      swapTabPrefill ||
      hasSyncedSwapSelectedAccountFromHomeStorageRef.current
    ) {
      return;
    }
    void syncSwapSelectedAccountFromLatestHomeStorage();
  }, [swapTabPrefill, syncSwapSelectedAccountFromLatestHomeStorage]);

  const fetchSyncSwapProviderManager = useCallback(
    async (noFetch?: boolean) => {
      const swapProviderManagerSimpleDb =
        await backgroundApiProxy.simpleDb.swapConfigs.getSwapProviderManager();
      const bridgeProviderManagerSimpleDb =
        await backgroundApiProxy.simpleDb.swapConfigs.getBridgeProviderManager();
      const setProviderManagersFromCache = () => {
        setInAppNotification((pre) => ({
          ...pre,
          swapProviderManager: swapProviderManagerSimpleDb,
          bridgeProviderManager: bridgeProviderManagerSimpleDb,
        }));
      };
      setProviderManagersFromCache();
      if (noFetch) {
        return;
      }

      try {
        const swapProviderManagerFromServer =
          await backgroundApiProxy.serviceSwap.getSwapProviderManager();

        if (swapProviderManagerFromServer.length) {
          const unifiedProviderManager = buildUnifiedSwapProviderManagers({
            serverProviders: swapProviderManagerFromServer,
            swapProviderManagers: swapProviderManagerSimpleDb,
            bridgeProviderManagers: bridgeProviderManagerSimpleDb,
          });
          if (
            !canUseUnifiedSwapProviderManagers({
              serverProviders: swapProviderManagerFromServer,
              unifiedProviderManagers: unifiedProviderManager,
              bridgeProviderManagers: bridgeProviderManagerSimpleDb,
            })
          ) {
            return;
          }
          await backgroundApiProxy.simpleDb.swapConfigs.setSwapProviderManager(
            unifiedProviderManager,
          );
          await backgroundApiProxy.simpleDb.swapConfigs.setBridgeProviderManager(
            [],
          );
          setInAppNotification((pre) => ({
            ...pre,
            swapProviderManager: unifiedProviderManager,
            bridgeProviderManager: [],
          }));
        }
      } catch {
        // Keep cached provider settings usable when the provider list refresh fails.
      }
    },
    [setInAppNotification],
  );

  const checkSupportTokenSwapType = useCallback(
    (token: ISwapToken, enableSwitchAction?: boolean) => {
      const supportNet = swapNetworksRef.current.find(
        (net) => net.networkId === token.networkId,
      );
      const supportTypes = supportNet
        ? getSwapNetworkSupportTabSwitchTypes({
            supportSingleSwap: supportNet.supportSingleSwap,
            supportCrossChainSwap: supportNet.supportCrossChainSwap,
            supportLimit: supportNet.supportLimit,
            supportTwap: isSwapTwapSupportedNetwork(supportNet),
            supportStock: supportNet.supportStock,
          })
        : [];
      if (!normalizedSwapTabSwitchType && enableSwitchAction) {
        if (
          supportTypes.length > 0 &&
          !supportTypes.includes(swapTypeSwitch) &&
          !focusSwapPro
        ) {
          const needSwitchType = supportTypes.find((t) => t !== swapTypeSwitch);
          if (needSwitchType) {
            void swapTypeSwitchAction(
              needSwitchType,
              swapAddressInfoRef.current?.networkId ??
                fromTokenRef.current?.networkId,
            );
          }
        }
      }
      return supportTypes;
    },
    [
      normalizedSwapTabSwitchType,
      swapTypeSwitch,
      swapTypeSwitchAction,
      focusSwapPro,
      swapNetworksRef,
    ],
  );

  const scheduleEmptyAccountRetry = useCallback(() => {
    const intentKey = latestSwapInitParamsRef.current.key;
    const selectedAccount = getSelectedAccount({ num: 0 });
    const accountAtSchedule = selectedAccount
      ? { ...selectedAccount }
      : undefined;
    const matchesOwner = (owner: typeof emptyAccountRetryOwnerRef.current) =>
      Boolean(owner) &&
      owner?.key === intentKey &&
      isSelectedAccountMatched(owner?.account, accountAtSchedule);
    if (
      emptyAccountRetryUsedOwnerRef.current &&
      matchesOwner(emptyAccountRetryUsedOwnerRef.current)
    ) {
      return;
    }
    if (emptyAccountRetryTimerRef.current) {
      if (matchesOwner(emptyAccountRetryOwnerRef.current)) return;
      clearTimeout(emptyAccountRetryTimerRef.current);
    }
    emptyAccountRetryOwnerRef.current = {
      key: intentKey,
      account: accountAtSchedule,
    };
    emptyAccountRetryTimerRef.current = setTimeout(() => {
      emptyAccountRetryTimerRef.current = undefined;
      emptyAccountRetryOwnerRef.current = undefined;
      if (
        !latestSwapInitParamsRef.current.isFocused ||
        latestSwapInitParamsRef.current.key !== intentKey ||
        !isSelectedAccountMatched(
          accountAtSchedule,
          getSelectedAccount({ num: 0 }),
        ) ||
        swapTypeSwitchRef.current !== ESwapTabSwitchType.SWAP ||
        initialSelectedTokensSyncedRef.current ||
        fromTokenRef.current ||
        toTokenRef.current ||
        fromTokenAmountRef.current.value ||
        toTokenAmountRef.current.value
      ) {
        return;
      }
      emptyAccountRetryUsedOwnerRef.current = {
        key: intentKey,
        account: accountAtSchedule,
      };
      setDefaultTokenRetry((value) => value + 1);
    }, 2000);
  }, [getSelectedAccount]);

  // A refresh keeps the last usable catalog. Keep ordinary defaults out
  // of the Home draft while the new catalog is pending.
  const unsupportedHomeNetwork =
    isHomeFallbackEntry &&
    isUnsupportedHomeSwapNetwork(homeNetworkId, swapNetworks);
  // The mirror restores same-entry drafts before the hook captures its
  // edit revision. Protect them even while the catalog is still loading.
  const hasPartialHomeDraft =
    isHomeFallbackEntry &&
    Boolean(homeNetworkId && params.importAccountKey) &&
    Boolean(swapFromToken) !== Boolean(toToken) &&
    !selectedTokensColdStartContext?.defaultTokenSeed &&
    (!selectedTokensColdStartContext ||
      selectedTokensColdStartContext.accountKey === params.importAccountKey);
  const deferHomeDefaults =
    unsupportedHomeNetwork ||
    (hasPartialHomeDraft && networkConfigStatus !== 'success');
  // Each Home entry owns one fallback, valid only until its first edit.
  const [pendingHomeFallback, setPendingHomeFallback] = useState<
    { revision: number; cachedPair?: ISwapTokenPair } | undefined
  >(() => ({ revision: swapTabPrefillEditRevision }));
  useEffect(() => {
    const accountKey = params?.importAccountKey;
    if (
      !deferHomeDefaults ||
      networkConfigStatus === 'pending' ||
      !accountKey ||
      !isFocused ||
      pendingHomeFallback === undefined
    ) {
      return;
    }
    const readOwner = () => {
      const home =
        getHomeSelectedAccountInfoFromContextStore()?.selectedAccount;
      return home?.walletId &&
        home.networkId === homeNetworkId &&
        buildSwapSelectedTokensColdStartAccountKeyFromSelectedAccount(home) ===
          accountKey
        ? home
        : undefined;
    };
    const home = readOwner();
    if (!home) return;
    if (hasPartialHomeDraft) {
      markInitialSelectedTokensSynced();
      return;
    }
    const readPair = () => ({
      fromToken: fromTokenRef.current,
      toToken: toTokenRef.current,
    });
    const previous = readPair();
    const { revision, cachedPair } = pendingHomeFallback;
    const hasEdits = () =>
      revision !== getSwapTabPrefillEditRevision() ||
      fromTokenAmountRef.current.value ||
      toTokenAmountRef.current.value;
    if (cachedPair) {
      // Account compatibility is known. Only the catalog was provisional.
      if (
        networkConfigStatus === 'success' &&
        isSameSwapPair(cachedPair, previous) &&
        !hasEdits()
      ) {
        if (!isHomeSwapPairSupported(cachedPair, swapNetworks)) {
          clearSelectedTokensColdStartCache();
        }
        setPendingHomeFallback(undefined);
      }
      return;
    }
    let cancelled = false;
    // The Home form is keyed by owner and network. A later entry, user
    // selection or Trade tab handoff wins over the eligibility lookup.
    void (async () => {
      const pair = await resolveHomeSwapFallback(
        backgroundApiProxy.serviceNetwork,
        home,
        accountKey,
        swapNetworks,
        networkConfigStatus,
      ).catch(() => null);
      if (cancelled || !readOwner() || !isSameSwapPair(previous, readPair())) {
        return;
      }
      // A failed lookup cannot establish incompatibility. Let the next
      // focus or network refresh retry it without replacing user input.
      if (pair === null || hasEdits()) {
        // Show a confirmed rejection without clearing a newly typed amount.
        if (pair === undefined && !previous.fromToken && !previous.toToken) {
          setPendingHomeFallback(undefined);
        }
        markInitialSelectedTokensSynced();
        return;
      }
      if (pair) {
        const { context } = pair;
        // An identity-preserving details refresh should neither cancel
        // eligibility nor be overwritten by the earlier token snapshot.
        if (!isSameSwapPair(previous, pair)) {
          fromTokenRef.current = pair.fromToken;
          toTokenRef.current = pair.toToken;
          setSwapFromToken(pair.fromToken);
          setToToken(pair.toToken);
        }
        selectedTokensColdStartContextRef.current = context;
        setSelectedTokensColdStartContext(context);
      } else {
        clearSelectedTokensColdStartCache();
      }
      markInitialSelectedTokensSynced();
      setPendingHomeFallback(
        pair && networkConfigStatus === 'failed'
          ? { revision, cachedPair: pair }
          : undefined,
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [
    deferHomeDefaults,
    hasPartialHomeDraft,
    networkConfigStatus,
    homeNetworkId,
    params?.importAccountKey,
    pendingHomeFallback,
    isFocused,
    swapNetworks,
    getSwapTabPrefillEditRevision,
    setSwapFromToken,
    setToToken,
    setSelectedTokensColdStartContext,
    clearSelectedTokensColdStartCache,
    markInitialSelectedTokensSynced,
  ]);

  const syncDefaultSelectedToken = useCallback(async () => {
    if (deferHomeDefaults) return;
    if (params?.stockFunding) {
      // This entry deliberately starts with an empty From. Its asynchronous
      // funding selection must not compete with regular counterpart defaults.
      finishSwapInitParamsSync();
      return;
    }
    const commitSwapPair = (
      pair: Parameters<typeof applySwapTabPrefill>[0],
    ) => {
      fromTokenRef.current = pair.fromToken;
      toTokenRef.current = pair.toToken;
      applySwapTabPrefill(pair);
      const context = getCurrentSelectedTokensColdStartContext();
      selectedTokensColdStartContextRef.current = context;
      setSelectedTokensColdStartContext(context);
    };
    if (
      swapTabPrefill &&
      consumedSwapInitParamsKeyRef.current !== swapInitParamsConsumptionKey
    ) {
      const {
        requestId,
        fromToken: fromIdentity,
        toToken: toIdentity,
      } = swapTabPrefill;
      const localOwner = swapTabPrefillOwnerRef.current;
      const owner =
        swapTabPrefillOwners.get(swapTabPrefill) ??
        (localOwner?.requestId === requestId
          ? localOwner
          : {
              requestId,
              editRevision: getSwapTabPrefillEditRevision(),
              account: getSelectedAccount({ num: 0 }),
              settled: false,
            });
      swapTabPrefillOwners.set(swapTabPrefill, owner);
      swapTabPrefillOwnerRef.current = owner;
      const ownsEdit = () =>
        getSwapTabPrefillEditRevision() === owner.editRevision;
      const ownsSelection = () =>
        ownsEdit() &&
        claimSwapSelectionAccount(owner, getSelectedAccount({ num: 0 }));
      const ownsRoute = () =>
        latestSwapInitParamsRef.current.isFocused &&
        latestSwapInitParamsRef.current.key === swapInitParamsConsumptionKey &&
        consumedSwapInitParamsKeyRef.current !== swapInitParamsConsumptionKey;
      const isRetired = () => isSwapTabPrefillRetired(swapTabPrefill);
      const isCurrent = () => !owner.settled && !isRetired() && ownsRoute();
      const settlePrefill = () => {
        if (
          consumedSwapInitParamsKeyRef.current === swapInitParamsConsumptionKey
        ) {
          return;
        }
        owner.settled = true;
        markSwapInitParamsConsumed();
        onSwapTabPrefillHandled?.(requestId);
      };
      if (isRetired()) {
        settlePrefill();
        return;
      }
      if (!owner.settled && owner.pendingHomeSync && ownsEdit()) {
        // The outgoing pane can commit Home before the update returns.
        const homeSynced = await owner.pendingHomeSync;
        if (!ownsRoute()) return;
        if (homeSynced) {
          hasSyncedSwapSelectedAccountFromHomeStorageRef.current = true;
        }
      }
      if (owner.settled || isRetired() || !ownsSelection()) {
        settlePrefill();
        return;
      }
      if (resolvingSwapTabPrefillRef.current === requestId) {
        return;
      }
      if (
        getVisibleSwapTabSwitchType(swapTypeSwitch) !== ESwapTabSwitchType.SWAP
      ) {
        // Stock and Limit can restore a pair when exiting. Read the selection
        // snapshot from the next Swap render after those writes have landed.
        switchSwapTypeIfNeeded(ESwapTabSwitchType.SWAP, fromIdentity.networkId);
        return;
      }
      const isCrossChain = fromIdentity.networkId !== toIdentity.networkId;
      const isNetworkSupported = ({ networkId }: IMarketPresetTokenContext) =>
        swapNetworksRef.current.some(
          (network) =>
            network.networkId === networkId &&
            (isCrossChain
              ? network.supportCrossChainSwap
              : network.supportSingleSwap),
        );
      const supportsPair =
        isNetworkSupported(fromIdentity) && isNetworkSupported(toIdentity);
      const getNetworkConfigStatus = () => networkConfigStatusRef.current;
      const initialNetworkConfigStatus = getNetworkConfigStatus();
      // Cached capabilities can render the form before the service confirms
      // support. Only the fresh response can authorize clearing its draft.
      if (initialNetworkConfigStatus === 'pending') return;
      if (
        initialNetworkConfigStatus === 'success' &&
        supportsPair &&
        !equalTokenNoCaseSensitive({ token1: fromIdentity, token2: toIdentity })
      ) {
        resolvingSwapTabPrefillRef.current = requestId;
        try {
          if (!hasSyncedSwapSelectedAccountFromHomeStorageRef.current) {
            const syncHomeForPrefill = async () => {
              const canCommit = () => isCurrent() && ownsSelection();
              const syncHome = () =>
                syncSwapSelectedAccountFromLatestHomeStorage(canCommit);
              let result = await syncHome();
              // A new tap can join the older tap's guarded read. Retry after it
              // releases the shared slot, except when Home lost on revision.
              if (
                result.cancelled &&
                result.selectionOutcome !==
                  ESelectionUpdateOutcome.SkipOlderEvent &&
                canCommit()
              ) {
                result = await syncHome();
              }
              if (result.synced) {
                owner.account = result.selectedAccount;
              }
              return (
                !result.cancelled ||
                (result.selectionOutcome ===
                  ESelectionUpdateOutcome.SkipOlderEvent &&
                  canCommit())
              );
            };
            const syncHome = syncHomeForPrefill();
            owner.pendingHomeSync = syncHome.catch(() => false);
            try {
              const homeSynced = await syncHome;
              if (!isCurrent()) return;
              if (!homeSynced) {
                settlePrefill();
                return;
              }
              hasSyncedSwapSelectedAccountFromHomeStorageRef.current = true;
            } finally {
              owner.pendingHomeSync = undefined;
            }
          }
          if (!isCurrent()) return;
          if (!ownsSelection()) {
            settlePrefill();
            return;
          }
          const [fromTokenResult, toTokenResult] = await Promise.all([
            resolveSwapTabPrefillToken(fromIdentity, checkRiskTokenForPrefill),
            resolveSwapTabPrefillToken(toIdentity, checkRiskTokenForPrefill),
          ]);
          if (!isCurrent()) return;
          if (!ownsSelection()) {
            settlePrefill();
            return;
          }
          const latestNetworkConfigStatus = getNetworkConfigStatus();
          if (latestNetworkConfigStatus === 'pending') return;
          if (
            latestNetworkConfigStatus === 'success' &&
            fromTokenResult &&
            toTokenResult &&
            !equalTokenNoCaseSensitive({
              token1: fromTokenResult,
              token2: toTokenResult,
            }) &&
            isNetworkSupported(fromIdentity) &&
            isNetworkSupported(toIdentity)
          ) {
            commitSwapPair({
              fromToken: fromTokenResult,
              toToken: toTokenResult,
            });
            owner.settled = true;
            finishSwapInitParamsSync();
            onSwapTabPrefillHandled?.(requestId);
            return;
          }
        } catch {
          if (!isCurrent()) return;
          console.warn('Swap tab prefill could not resolve the requested pair');
          if (!ownsSelection()) {
            settlePrefill();
            return;
          }
        } finally {
          if (resolvingSwapTabPrefillRef.current === requestId) {
            resolvingSwapTabPrefillRef.current = undefined;
          }
        }
      }
      settlePrefill();
    }
    if (
      params?.tradeAgainFromHistory &&
      swapInitParamsConsumptionKey &&
      consumedSwapInitParamsKeyRef.current !== swapInitParamsConsumptionKey &&
      normalizedSwapTabSwitchType &&
      swapTypeSwitchRef.current !== normalizedSwapTabSwitchType
    ) {
      // The tab switch can restore a previous pair and clear amounts. Complete
      // it before applying the history's pair and amount.
      swapTypeSwitchRef.current = normalizedSwapTabSwitchType;
      await swapTypeSwitchAction(
        normalizedSwapTabSwitchType,
        params.importFromToken?.networkId,
      );
      if (
        !latestSwapInitParamsRef.current.isFocused ||
        latestSwapInitParamsRef.current.key !== swapInitParamsConsumptionKey
      ) {
        return;
      }
    }
    if (
      params?.tradeAgainFromHistory &&
      normalizedSwapTabSwitchType === ESwapTabSwitchType.STOCK
    ) {
      // The Stock channel owns its local side and token state.
      finishSwapInitParamsSync();
      return;
    }
    const shouldDeferForNativePro = () =>
      shouldDeferSwapDefaultSelectedTokenSyncForNativePro({
        isNative: Boolean(platformEnv.isNative),
        swapType: swapTypeSwitchRef.current,
      });
    const deferredImport = deferredImportedTokensRef.current;
    if (
      deferredImport &&
      deferredImport.key === swapInitParamsConsumptionKey &&
      deferredImport.swapType !== swapTypeSwitchRef.current
    ) {
      if (pendingSwapDraft) pendingSwapDraft.current = undefined;
      finishSwapInitParamsSync();
      return;
    }
    if (
      params?.swapSource === ESwapSource.TOKEN_DETAIL &&
      params.importFromToken &&
      consumedSwapInitParamsKeyRef.current !== swapInitParamsConsumptionKey &&
      deferredImport?.key !== swapInitParamsConsumptionKey
    ) {
      const entrySwapType = params.swapTabSwitchType ?? ESwapTabSwitchType.SWAP;
      const changedMode = swapTypeSwitchRef.current !== entrySwapType;
      switchSwapTypeIfNeeded(entrySwapType, params.importFromToken.networkId);
      if (changedMode) {
        // A restored draft belongs to the previous pair, not this asset entry.
        setFromTokenAmount({ value: '', isInput: false });
        setToTokenAmount({ value: '', isInput: false });
      }
    }
    // Native Pro owns separate token atoms. Keep the parked Swap pair intact
    // until Swap becomes the active owner again.
    if (shouldDeferForNativePro()) {
      if (params?.tradeAgainFromHistory) {
        finishSwapInitParamsSync();
      }
      return;
    }
    // A market detail handoff is applied after this sync. Leave the pair alone
    // until that write lands, or this pass clears the token the user just chose.
    if (swapFromMarketJumpTokenRef.current?.token) {
      return;
    }
    const hasUnconsumedSwapInitParams = Boolean(
      swapInitParamsConsumptionKey &&
      consumedSwapInitParamsKeyRef.current !== swapInitParamsConsumptionKey,
    );
    if (
      params?.tradeAgainFromHistory &&
      !hasUnconsumedSwapInitParams &&
      !fromTokenRef.current &&
      !toTokenRef.current
    ) {
      return;
    }
    const historyPair =
      params?.tradeAgainFromHistory &&
      normalizedSwapTabSwitchType === ESwapTabSwitchType.SWAP &&
      params.importFromToken &&
      params.importToToken
        ? { fromToken: params.importFromToken, toToken: params.importToToken }
        : undefined;
    if (
      params?.tradeAgainFromHistory &&
      hasUnconsumedSwapInitParams &&
      tradeAgainResetKeyRef.current !== swapInitParamsConsumptionKey
    ) {
      tradeAgainResetKeyRef.current = swapInitParamsConsumptionKey;
      // A full Swap & Bridge pair is replaced together after the capability
      // checks below. Clearing it before the Home sync flashes both pickers.
      if (!historyPair) {
        clearSelectedTokensColdStartCache();
      }
      setFromTokenAmount({ value: '', isInput: false });
      setToTokenAmount({ value: '', isInput: false });
    }
    const isAssetCounterpartEntry = Boolean(
      hasUnconsumedSwapInitParams &&
      params?.importFromToken &&
      !params.importToToken &&
      !params.importFromToken.isStock &&
      (params.swapSource === ESwapSource.WALLET_HOME_TOKEN_LIST ||
        params.swapSource === ESwapSource.TOKEN_DETAIL) &&
      (!params.swapTabSwitchType ||
        params.swapTabSwitchType === ESwapTabSwitchType.SWAP),
    );
    if (
      pendingSwapDraft?.current &&
      hasUnconsumedSwapInitParams &&
      (!deferredImport || deferredImport.key !== swapInitParamsConsumptionKey)
    ) {
      rememberImportedPair();
    }
    const preserveDeferredImportedSelection = () => {
      const deferred = deferredImportedTokensRef.current;
      if (
        hasUnconsumedSwapInitParams &&
        deferred &&
        deferred.key === swapInitParamsConsumptionKey
      ) {
        const matchesToken = (
          current: ISwapToken | undefined,
          provisional:
            | Pick<ISwapToken, 'networkId' | 'contractAddress'>
            | undefined,
        ) =>
          current === provisional ||
          equalTokenNoCaseSensitive({ token1: current, token2: provisional });
        const hasUserInput = [
          fromTokenAmountRef.current,
          toTokenAmountRef.current,
        ].some((amount) => amount.isInput && amount.value !== '');
        const matchesPair = (
          pair: ReturnType<typeof buildSwapDefaultTokenSeed>,
        ) =>
          matchesToken(fromTokenRef.current, pair.fromToken) &&
          matchesToken(toTokenRef.current, pair.toToken);
        const seed =
          selectedTokensColdStartContextRef.current?.defaultTokenSeed;
        const isMarketDraft = Boolean(pendingSwapDraft?.current);
        if (
          deferred.swapType !== swapTypeSwitchRef.current ||
          // Choosing the visible pair again also cancels a pending Trade Again.
          (historyPair &&
            deferred.editRevision !== getSwapTabPrefillEditRevision()) ||
          (!matchesPair(deferred) &&
            !(isMarketDraft && seed && matchesPair(seed))) ||
          (hasUserInput && !isAssetCounterpartEntry && !isMarketDraft)
        ) {
          // A manual selection supersedes the opening import, including its pending draft.
          if (pendingSwapDraft) pendingSwapDraft.current = undefined;
          finishSwapInitParamsSync();
          return true;
        }
        // Asset and history entries can resolve as soon as their networks arrive.
        return (
          !isMarketDraft &&
          !isAssetCounterpartEntry &&
          !historyPair &&
          !hasRefreshedSwapNetworksRef.current
        );
      }
      return false;
    };
    if (preserveDeferredImportedSelection()) {
      return;
    }
    if (isAssetCounterpartEntry && params?.importFromToken) {
      // Establish the import owner before any account/network await can yield.
      const cachedNetwork = swapNetworksRef.current.find(
        (network) => network.networkId === params.importFromToken?.networkId,
      );
      const cachedToToken =
        params.swapSource === ESwapSource.WALLET_HOME_TOKEN_LIST &&
        toTokenRef.current?.networkId === params.importFromToken.networkId &&
        !equalTokenNoCaseSensitive({
          token1: toTokenRef.current,
          token2: params.importFromToken,
        })
          ? toTokenRef.current
          : undefined;
      const provisionalToToken =
        cachedToToken ??
        (getDefaultConfigStatus() === 'pending'
          ? undefined
          : getSwapEntryDefaultToToken({
              fromToken: params.importFromToken,
              swapNetworks:
                getDefaultConfigStatus() === 'failed'
                  ? []
                  : swapNetworksRef.current,
              isSupportSwap: cachedNetwork?.supportSingleSwap,
              isSupportCrossChain: cachedNetwork?.supportCrossChainSwap,
            }));
      fromTokenRef.current = params.importFromToken;
      toTokenRef.current = provisionalToToken;
      setSwapFromToken(params.importFromToken);
      setToToken(provisionalToToken);
      deferredImportedTokensRef.current = {
        key: swapInitParamsConsumptionKey,
        swapType: swapTypeSwitchRef.current,
        fromToken: params.importFromToken,
        toToken: provisionalToToken,
      };
      if (getDefaultConfigStatus() === 'pending') {
        return;
      }
    }
    const isStockDefaultTokenFlow =
      swapTypeSwitchRef.current === ESwapTabSwitchType.STOCK ||
      (params?.swapTabSwitchType === ESwapTabSwitchType.STOCK &&
        !stockRouteIntentRef.current.activated);
    const hasStockExecutionSelectedTokens =
      fromTokenRef.current?.isStock === true ||
      toTokenRef.current?.isStock === true;
    const initFromAmount =
      hasUnconsumedSwapInitParams && !params?.tradeAgainFromHistory
        ? params?.fromAmount
        : undefined;
    const hasInitFromAmount = Boolean(initFromAmount);
    if (
      initFromAmount &&
      (!fromTokenAmount.isInput || fromTokenAmount.value !== initFromAmount)
    ) {
      void setFromTokenAmount({
        value: initFromAmount,
        isInput: true,
      });
    }
    if (isStockDefaultTokenFlow) {
      if (
        !hasStockExecutionSelectedTokens &&
        selectedTokensColdStartContextRef.current?.swapType !==
          ESwapTabSwitchType.STOCK
      ) {
        if (fromTokenRef.current) {
          setSwapFromToken(undefined);
        }
        if (toTokenRef.current) {
          setToToken(undefined);
        }
        if (selectedTokensColdStartContextRef.current) {
          setSelectedTokensColdStartContext(undefined);
        }
        if (
          fromTokenAmountRef.current.value ||
          fromTokenAmountRef.current.isInput
        ) {
          setFromTokenAmount({ value: '', isInput: false });
        }
        if (
          toTokenAmountRef.current.value ||
          toTokenAmountRef.current.isInput
        ) {
          setToTokenAmount({ value: '', isInput: false });
        }
      }
      finishSwapInitParamsSync();
      return;
    }
    const hasImportTokenParams =
      hasUnconsumedSwapInitParams &&
      Boolean(params?.importFromToken || params?.importToToken);
    const hasImportParams =
      Boolean(hasImportTokenParams || params?.importNetworkId) &&
      hasUnconsumedSwapInitParams;
    const ownsRoute = (
      owner: ISwapDefaultTokenOwner,
      key: string | undefined,
    ) =>
      latestSwapInitParamsRef.current.isFocused &&
      owner.key === key &&
      owner.swapType === swapTypeSwitchRef.current;
    const ownsEmptyPair = (owner: ISwapDefaultTokenOwner) =>
      ownsRoute(owner, latestSwapInitParamsRef.current.key) &&
      isSelectedAccountMatched(owner.account, getSelectedAccount({ num: 0 })) &&
      !fromTokenRef.current &&
      !toTokenRef.current;
    const canSeedDefaults = (owner: ISwapDefaultTokenOwner) =>
      ownsEmptyPair(owner) &&
      !fromTokenAmountRef.current.value &&
      !toTokenAmountRef.current.value;
    const rejection =
      !hasImportParams &&
      restoredMarketOwner &&
      revalidateRestoredMarketPair({
        sameOwner:
          ownsRoute(
            restoredMarketOwner,
            latestSwapInitParamsRef.current.marketPairKey,
          ) &&
          claimSwapSelectionAccount(
            restoredMarketOwner,
            getSelectedAccount({ num: 0 }),
            toTokenRef.current && fromTokenRef.current?.networkId,
          ),
        hasNewAmount: hasInitFromAmount,
      });
    if (rejection) {
      rejectedMarketPairRef.current = {
        ...getTokenOwner('default'),
        ...rejection,
      };
      // Retry once the cleared atoms are visible to the usual default selection.
      if (rejection.bothRejected) setDefaultTokenRetry((value) => value + 1);
      return;
    }
    if (
      rejectedMarketPairRef.current &&
      (hasImportParams || !ownsEmptyPair(rejectedMarketPairRef.current))
    ) {
      // A new import must not join a Home read whose rejection guard just expired.
      if (homeStorageSyncRef.current?.owner === rejectedMarketPairRef.current) {
        homeStorageSyncRef.current = undefined;
      }
      rejectedMarketPairRef.current = undefined;
    }
    const rejected = rejectedMarketPairRef.current;
    const canCommitMarketDefaults = rejected
      ? () =>
          rejected.bothRejected &&
          rejectedMarketPairRef.current === rejected &&
          networkConfigStatusRef.current === 'success' &&
          rejected.editRevision === getSwapTabPrefillEditRevision() &&
          canSeedDefaults(rejected)
      : undefined;
    if (canCommitMarketDefaults?.() === false) return;
    // A network-only entry still owns an automatic pair that can refresh.
    if (
      (hasImportTokenParams || hasInitFromAmount) &&
      selectedTokensColdStartContextRef.current?.defaultTokenSeed
    ) {
      const nextContext = {
        ...selectedTokensColdStartContextRef.current,
        defaultTokenSeed: undefined,
      };
      selectedTokensColdStartContextRef.current = nextContext;
      setSelectedTokensColdStartContext(nextContext);
    }
    const backendSeedDefaults = getSwapBackendDefaultTokensForSeed({
      cachedContext: selectedTokensColdStartContextRef.current,
      currentContext: getCurrentSelectedTokensColdStartContext(),
      fromToken: fromTokenRef.current,
      toToken: toTokenRef.current,
      swapNetworks: swapNetworksRef.current,
      defaultConfigStatus: getAutomaticDefaultConfigStatus(
        selectedTokensColdStartContextRef.current?.networkId,
      ),
      selectedAccount: swapSelectedAccountRef.current,
      preserveSelectedTokens:
        hasImportTokenParams ||
        hasInitFromAmount ||
        shouldPreserveSwapUserInputAmountOnAccountSwitch({
          fromTokenAmount: fromTokenAmountRef.current,
          toTokenAmount: toTokenAmountRef.current,
        }),
    });
    if (backendSeedDefaults) {
      const { fromToken: nextFromToken, toToken: nextToToken } =
        backendSeedDefaults;
      if (
        !equalTokenNoCaseSensitive({
          token1: fromTokenRef.current,
          token2: nextFromToken,
        }) ||
        !equalTokenNoCaseSensitive({
          token1: toTokenRef.current,
          token2: nextToToken,
        })
      ) {
        fromTokenRef.current = nextFromToken;
        toTokenRef.current = nextToToken;
        setSwapFromToken(nextFromToken);
        setToToken(nextToToken);
        const currentContext = getCurrentSelectedTokensColdStartContext();
        if (currentContext) {
          const nextContext = {
            ...currentContext,
            defaultTokenSeed: buildSwapDefaultTokenSeed(backendSeedDefaults),
          };
          selectedTokensColdStartContextRef.current = nextContext;
          setSelectedTokensColdStartContext(nextContext);
        }
      }
    }
    let hasSelectedTokens = Boolean(fromTokenRef.current || toTokenRef.current);
    if (
      shouldSkipSwapDefaultSelectedTokenSync({
        hasImportParams,
        hasSelectedTokens,
        initialSelectedTokensSynced: initialSelectedTokensSyncedRef.current,
      }) ||
      // An empty Market result is intentional; do not seed the Trade defaults.
      (params?.marketSwapDirection &&
        initialSelectedTokensSyncedRef.current &&
        !hasImportParams)
    ) {
      if (
        hasSelectedTokens &&
        getSelectedTokensColdStartChannelSupport({
          swapType: swapTypeSwitchRef.current,
          fromToken: fromTokenRef.current,
          toToken: toTokenRef.current,
          swapNetworks: swapNetworksRef.current,
          networkConfigStatus: networkConfigStatusRef.current,
        }) === false
      ) {
        clearSelectedTokensColdStartCache();
      }
      if (hasInitFromAmount) {
        markSwapInitParamsConsumed();
      }
      return;
    }
    const homeSyncPromise = syncSwapSelectedAccountFromLatestHomeStorage(
      canCommitMarketDefaults,
      rejected,
    );
    const homeSyncOwner = homeStorageSyncRef.current?.owner;
    let homeAccountSyncResult = await homeSyncPromise;
    // A rejected Home sync may leave no state change to restart initialization.
    // Retry only for the same untouched entry and account.
    if (
      homeAccountSyncResult.cancelled &&
      homeSyncOwner &&
      !hasImportParams &&
      !hasSelectedTokens &&
      homeSyncOwner.key === swapInitParamsConsumptionKey &&
      canSeedDefaults(homeSyncOwner)
    ) {
      homeAccountSyncResult =
        await syncSwapSelectedAccountFromLatestHomeStorage(
          canCommitMarketDefaults,
          rejected,
        );
      const owner = homeAccountSyncResult.synced
        ? { ...homeSyncOwner, account: homeAccountSyncResult.selectedAccount }
        : homeSyncOwner;
      if (!canSeedDefaults(owner)) {
        return;
      }
    }
    const marketToken =
      params?.marketSwapDirection === 'from'
        ? params.importFromToken
        : params?.importToToken;
    // The Home copy is refused as older when the form saved its own selection
    // later, which it also does without a wallet. Nothing was written then, so
    // the form keeps its account. A Market page names its token itself, and the
    // pair follows it below. Every other refusal still ends the run.
    const isMarketPairWithoutHome =
      homeAccountSyncResult.cancelled &&
      homeAccountSyncResult.selectionOutcome ===
        ESelectionUpdateOutcome.SkipOlderEvent &&
      params?.swapSource === ESwapSource.MARKET &&
      Boolean(params.marketSwapDirection) &&
      Boolean(marketToken) &&
      !marketToken?.isStock &&
      latestSwapInitParamsRef.current.isFocused;
    if (
      rejected !== rejectedMarketPairRef.current ||
      canCommitMarketDefaults?.() === false ||
      (homeAccountSyncResult.cancelled && !isMarketPairWithoutHome) ||
      (pendingSwapDraft?.current &&
        !latestSwapInitParamsRef.current.isFocused) ||
      latestSwapInitParamsRef.current.key !== swapInitParamsConsumptionKey ||
      (params?.marketSwapDirection &&
        (latestSwapInitParamsRef.current.fromToken !== params.importFromToken ||
          latestSwapInitParamsRef.current.toToken !== params.importToToken))
    ) {
      return;
    }
    if (
      hasUnconsumedSwapInitParams &&
      consumedSwapInitParamsKeyRef.current === swapInitParamsConsumptionKey
    ) {
      return;
    }
    const marketPairWithoutHome = marketPairWithoutHomeRef.current;
    if (isMarketPairWithoutHome && marketPairWithoutHome) {
      // Later runs keep what the user picked since. Only a fresh network list
      // may correct a pair that nobody changed.
      const isUnchanged = [
        [fromTokenRef.current, marketPairWithoutHome.fromToken],
        [toTokenRef.current, marketPairWithoutHome.toToken],
      ].every(
        ([token1, token2]) =>
          token1 === token2 || equalTokenNoCaseSensitive({ token1, token2 }),
      );
      if (
        marketPairWithoutHome.hasRefreshedNetworks ||
        !hasRefreshedSwapNetworksRef.current ||
        !isUnchanged
      ) {
        return;
      }
    }
    if (shouldDeferForNativePro()) {
      return;
    }
    // Home synchronization can yield while the user selects a token.
    if (preserveDeferredImportedSelection()) {
      return;
    }
    hasSelectedTokens = Boolean(fromTokenRef.current || toTokenRef.current);
    if (hasImportParams && params?.importNetworkId && !hasImportTokenParams) {
      // A cached network can still lose Swap support on refresh.
      const isXmrImport = isXmrSwapNetwork(params.importNetworkId);
      const importConfigStatus = getAutomaticDefaultConfigStatus(
        params.importNetworkId,
      );
      if (
        (isXmrImport || pendingSwapDraft?.current) &&
        importConfigStatus === 'pending'
      ) {
        return;
      }
      if (isXmrImport && importConfigStatus === 'failed') {
        // Release the pickers while keeping the import available for a retry.
        markInitialSelectedTokensSynced();
        return;
      }
      const importNetwork = swapNetworksRef.current.find(
        (net) => net.networkId === params.importNetworkId,
      );
      const importSupportCheckType =
        supportCheckSwapTabSwitchType ?? ESwapTabSwitchType.SWAP;
      const draftNetworkStatus =
        pendingSwapDraft?.current && networkConfigStatusRef.current;
      const canUseLocalSwapDefaults =
        importConfigStatus === 'failed' &&
        draftNetworkStatus !== 'success' &&
        importSupportCheckType === ESwapTabSwitchType.SWAP &&
        !importNetwork;
      if (!swapNetworksRef.current.length && !canUseLocalSwapDefaults) {
        return;
      }
      const isImportNetworkSupported =
        importNetwork &&
        getSwapNetworkSupportTabSwitchTypes(importNetwork).includes(
          importSupportCheckType,
        );
      if (
        !isImportNetworkSupported &&
        !canUseLocalSwapDefaults &&
        draftNetworkStatus !== 'pending'
      ) {
        if (pendingSwapDraft?.current) {
          const tokens = [fromTokenRef.current, toTokenRef.current].filter(
            (token) => !!token,
          );
          const executionType = getSwapExecutionType({
            fromNetworkId: fromTokenRef.current?.networkId,
            toNetworkId: toTokenRef.current?.networkId,
          });
          if (
            draftNetworkStatus === 'success' &&
            shouldPreserveSwapUserInputOnAccountSwitch({
              hasSelectedTokens,
              fromTokenAmount: fromTokenAmountRef.current,
              toTokenAmount: toTokenAmountRef.current,
            }) &&
            tokens.every((token) => {
              const supported = getSwapTokenSupportTypes({
                token,
                swapNetworks: swapNetworksRef.current,
              });
              return (
                supported.includes(executionType) ||
                (tokens.length === 1 &&
                  supported.includes(ESwapTabSwitchType.BRIDGE))
              );
            })
          ) {
            // Keep the user's edit when the displayed pair still supports trading.
            finishSwapInitParamsSync();
            return;
          }
          setFromTokenAmount({ value: '', isInput: false });
          setToTokenAmount({ value: '', isInput: false });
        }
        clearSelectedTokensColdStartCache();
        finishSwapInitParamsSync();
        return;
      }
    }
    if (hasImportTokenParams) {
      const finishOrDeferUnsupportedHistory = () => {
        // A cache miss is provisional. Keep the current pair until the
        // network request settles, unless the user takes over the form.
        if (!historyPair || networkConfigStatusRef.current !== 'pending') {
          clearSelectedTokensColdStartCache();
        }
        if (hasRefreshedSwapNetworksRef.current) {
          finishSwapInitParamsSync();
          return;
        }
        rememberImportedPair();
        markInitialSelectedTokensSynced();
      };
      if (!swapNetworksRef.current.length) {
        if (historyPair) {
          if (networkConfigStatusRef.current === 'pending') {
            rememberImportedPair();
          } else {
            finishOrDeferUnsupportedHistory();
          }
          return;
        }
        if (isAssetCounterpartEntry && getDefaultConfigStatus() === 'failed') {
          finishSwapInitParamsSync();
        }
        return;
      }
      if (
        params?.swapSource === ESwapSource.MARKET &&
        params.marketSwapDirection &&
        marketToken &&
        !marketToken.isStock
      ) {
        // Resolve after Swap's existing network load, without entry-time probes.
        const pair = getMarketSwapDefaultPair({
          token: marketToken,
          direction: params.marketSwapDirection,
          defaultTokens: [
            params.marketSwapDirection === 'from'
              ? params.importToToken
              : params.importFromToken,
          ].flatMap((candidate) => (candidate ? [candidate] : [])),
          isSupported: (token, swapType) =>
            isSwapTokenSupportedBySwapType({
              token,
              swapType,
              swapNetworks: swapNetworksRef.current,
            }),
        });
        if (!pair.fromToken && !pair.toToken) {
          setFromTokenAmount({ value: '', isInput: false });
          setToTokenAmount({ value: '', isInput: false });
          clearSelectedTokensColdStartCache();
        } else {
          if (
            !equalTokenNoCaseSensitive({
              token1: fromTokenRef.current,
              token2: pair.fromToken,
            }) ||
            !equalTokenNoCaseSensitive({
              token1: toTokenRef.current,
              token2: pair.toToken,
            })
          ) {
            setFromTokenAmount({ value: '', isInput: false });
            setToTokenAmount({ value: '', isInput: false });
          }
          fromTokenRef.current = pair.fromToken;
          toTokenRef.current = pair.toToken;
          setSwapFromToken(pair.fromToken);
          setToToken(pair.toToken);
          switchSwapTypeIfNeeded(pair.swapType, pair.fromToken?.networkId);
          void syncNetworksSort(marketToken.networkId);
        }
        if (isMarketPairWithoutHome) {
          // The form has left the pair of any earlier import, done or provisional.
          // Forget that one, or the way back to its token would skip the import.
          consumedSwapInitParamsKeyRef.current = undefined;
          deferredImportedTokensRef.current = undefined;
          marketPairWithoutHomeRef.current = {
            key: swapInitParamsConsumptionKey,
            hasRefreshedNetworks: hasRefreshedSwapNetworksRef.current,
            fromToken: pair.fromToken,
            toToken: pair.toToken,
          };
          return;
        }
        // Every cached result is provisional, including a complete bridge pair.
        if (hasRefreshedSwapNetworksRef.current) {
          finishSwapInitParamsSync();
        } else {
          deferredImportedTokensRef.current = {
            key: swapInitParamsConsumptionKey,
            swapType: swapTypeSwitchRef.current,
            fromToken: pair.fromToken,
            toToken: pair.toToken,
          };
          markInitialSelectedTokensSynced();
        }
        return;
      }
      const assetNetwork = swapNetworksRef.current.find(
        (network) => network.networkId === params?.importFromToken?.networkId,
      );
      const importToToken: ISwapToken | undefined =
        isAssetCounterpartEntry && params?.importFromToken
          ? (deferredImportedTokensRef.current?.toToken ??
            getSwapEntryDefaultToToken({
              fromToken: params.importFromToken,
              swapNetworks:
                getDefaultConfigStatus() === 'failed'
                  ? []
                  : swapNetworksRef.current,
              isSupportSwap: assetNetwork?.supportSingleSwap,
              isSupportCrossChain: assetNetwork?.supportCrossChainSwap,
            }))
          : params?.importToToken;
      const hasImportTokenNetwork =
        Boolean(
          params?.importFromToken &&
          swapNetworksRef.current.find(
            (net) => net.networkId === params?.importFromToken?.networkId,
          ),
        ) ||
        Boolean(
          importToToken &&
          swapNetworksRef.current.find(
            (net) => net.networkId === importToToken?.networkId,
          ),
        );
      if (!hasImportTokenNetwork) {
        if (params?.tradeAgainFromHistory) {
          finishOrDeferUnsupportedHistory();
          return;
        }
        clearSelectedTokensColdStartCache();
        hasSelectedTokens = false;
      } else {
        const importTokenSupportCheckType =
          supportCheckSwapTabSwitchType ?? ESwapTabSwitchType.SWAP;
        const isImportFromTokenSupported = Boolean(
          params?.importFromToken &&
          importTokenSupportCheckType &&
          checkSupportTokenSwapType(params.importFromToken).includes(
            importTokenSupportCheckType,
          ),
        );
        const isImportToTokenSupported = Boolean(
          importToToken &&
          importTokenSupportCheckType &&
          checkSupportTokenSwapType(importToToken).includes(
            importTokenSupportCheckType,
          ),
        );
        const hasUnsupportedImportToken =
          (Boolean(params?.importFromToken) && !isImportFromTokenSupported) ||
          (Boolean(importToToken) && !isImportToTokenSupported);
        if (hasUnsupportedImportToken) {
          if (params?.tradeAgainFromHistory) {
            finishOrDeferUnsupportedHistory();
            return;
          }
          clearSelectedTokensColdStartCache();
        }
        if (historyPair) {
          commitSwapPair({ ...historyPair, tradeAgainFromHistory: true });
          finishSwapInitParamsSync();
          return;
        }
        let didSetImportFromToken = false;
        if (isAssetCounterpartEntry) {
          setToToken(undefined);
        }
        if (params?.importFromToken) {
          if (isImportFromTokenSupported) {
            setSwapFromToken(params?.importFromToken);
            didSetImportFromToken = true;
          }
        }
        if (importToToken) {
          if (isImportToTokenSupported) {
            setToToken(importToToken);
          }
        }
        if (
          params?.swapSource === ESwapSource.MARKET &&
          importToToken &&
          !params.importFromToken &&
          isImportToTokenSupported
        ) {
          const accountDefaultTokens =
            swapDefaultSetTokens[swapAddressInfoRef.current?.networkId ?? ''];
          const importNetworkDefaultTokens =
            swapDefaultSetTokens[importToToken.networkId];
          const importToFallbackToken = needChangeToken({
            swapNetworks: swapNetworksRef.current,
            token: importToToken,
            swapTypeSwitchValue: importTokenSupportCheckType,
          });
          const counterpartToken = [
            fromTokenRef.current,
            toTokenRef.current,
            accountDefaultTokens?.fromToken,
            accountDefaultTokens?.toToken,
            importNetworkDefaultTokens?.fromToken,
            importNetworkDefaultTokens?.toToken,
            importToFallbackToken || undefined,
          ].find(
            (token) =>
              token &&
              !equalTokenNoCaseSensitive({
                token1: token,
                token2: importToToken,
              }) &&
              checkSupportTokenSwapType(token).includes(
                importTokenSupportCheckType,
              ),
          );
          if (counterpartToken) {
            fromTokenRef.current = counterpartToken;
            setSwapFromToken(counterpartToken);
          }
        }
        if (
          params?.importFromToken &&
          !importToToken &&
          didSetImportFromToken &&
          !isAssetCounterpartEntry
        ) {
          const defaultTokenSwapType = importTokenSupportCheckType;
          const needSetToToken = needChangeToken({
            swapNetworks:
              getDefaultConfigStatus() === 'failed'
                ? []
                : swapNetworksRef.current,
            token: params.importFromToken,
            swapTypeSwitchValue: defaultTokenSwapType,
          });
          if (needSetToToken) {
            const defaultTokenSupportTypes =
              checkSupportTokenSwapType(needSetToToken);
            if (defaultTokenSupportTypes.includes(defaultTokenSwapType)) {
              setToToken(needSetToToken);
            }
          }
        }
        void syncNetworksSort(
          params?.importFromToken?.networkId ??
            importToToken?.networkId ??
            getNetworkIdsMap().onekeyall,
        );
        finishSwapInitParamsSync();
        return;
      }
    }
    if (
      hasSelectedTokens &&
      shouldPreserveUserInputSelectedTokens() &&
      getSelectedTokensColdStartChannelSupport({
        swapType: swapTypeSwitchRef.current,
        fromToken: fromTokenRef.current,
        toToken: toTokenRef.current,
        swapNetworks: swapNetworksRef.current,
        networkConfigStatus: networkConfigStatusRef.current,
      }) !== false
    ) {
      syncSelectedTokensColdStartSwapType();
      finishSwapInitParamsSync();
      return;
    }

    let shouldResetInvalidColdStartSwapType = false;
    if (hasSelectedTokens) {
      const isSelectedTokensColdStartContextValid =
        validateSelectedTokensColdStartContext();
      if (isSelectedTokensColdStartContextValid === undefined) {
        return;
      }
      if (isSelectedTokensColdStartContextValid) {
        const selectedTokensColdStartChannelSupport =
          getSelectedTokensColdStartChannelSupport({
            swapType: swapTypeSwitchRef.current,
            fromToken: fromTokenRef.current,
            toToken: toTokenRef.current,
            swapNetworks: swapNetworksRef.current,
            networkConfigStatus: networkConfigStatusRef.current,
          });
        if (selectedTokensColdStartChannelSupport === undefined) {
          return;
        }
        if (!selectedTokensColdStartChannelSupport) {
          clearSelectedTokensColdStartCache();
          finishSwapInitParamsSync();
          return;
        }
        syncSelectedTokensColdStartSwapType();
        finishSwapInitParamsSync();
        return;
      }

      shouldResetInvalidColdStartSwapType = true;
      clearSelectedTokensColdStartCache();
    }
    const defaultTokenNetworkId = homeAccountSyncResult.synced
      ? homeAccountSyncResult.homeSelectedAccount.networkId
      : swapAddressInfoRef.current?.networkId;
    const hasAccountReadyForDefaultToken =
      swapAddressInfoRef.current?.accountInfo?.ready ||
      Boolean(homeAccountSyncResult.synced);
    if (
      !defaultTokenNetworkId ||
      (hasImportParams &&
        params?.importNetworkId &&
        defaultTokenNetworkId &&
        params?.importNetworkId !== defaultTokenNetworkId) ||
      skipSyncDefaultSelectedToken
    ) {
      if (
        !defaultTokenNetworkId &&
        !hasImportParams &&
        !params?.tradeAgainFromHistory &&
        swapTypeSwitchRef.current === ESwapTabSwitchType.SWAP
      ) {
        scheduleEmptyAccountRetry();
      }
      return;
    }
    const preferredDefaultSwapType = getCurrentRouteSwapType(
      swapTypeSwitchRef.current,
    );
    const automaticDefaultConfigStatus = getAutomaticDefaultConfigStatus(
      defaultTokenNetworkId,
    );
    const defaultSelectedTokens = buildSwapDefaultSelectedTokensForNetwork({
      networkId: defaultTokenNetworkId,
      swapType: preferredDefaultSwapType,
      swapNetworks: swapNetworksRef.current,
      defaultConfigStatus: automaticDefaultConfigStatus,
    });
    if (!defaultSelectedTokens) {
      if (automaticDefaultConfigStatus === 'pending') {
        return;
      }
      clearSelectedTokensColdStartCache({
        automaticHomeAccount:
          preferredDefaultSwapType === ESwapTabSwitchType.SWAP
            ? {
                ...(homeAccountSyncResult.synced
                  ? homeAccountSyncResult.homeSelectedAccount
                  : swapSelectedAccountRef.current),
                networkId: defaultTokenNetworkId,
              }
            : undefined,
      });
      finishSwapInitParamsSync();
      return;
    }
    if (!hasAccountReadyForDefaultToken) {
      if (
        !hasImportParams &&
        !params?.tradeAgainFromHistory &&
        swapTypeSwitchRef.current === ESwapTabSwitchType.SWAP
      ) {
        scheduleEmptyAccountRetry();
      }
      return;
    }
    const defaultFromToken = defaultSelectedTokens.fromToken;
    const defaultToToken = defaultSelectedTokens.toToken;
    if (rejected) {
      if (
        getVisibleSwapTabSwitchType(preferredDefaultSwapType) !==
          ESwapTabSwitchType.SWAP ||
        !defaultFromToken ||
        !defaultToToken ||
        !isHomeSwapPairSupported(
          { fromToken: defaultFromToken, toToken: defaultToToken },
          swapNetworksRef.current,
        )
      ) {
        return;
      }
      rejectedMarketPairRef.current = undefined;
    }
    const isAllNet = networkUtils.isAllNetwork({
      networkId: defaultTokenNetworkId,
    });
    const resolvedTwapDefaultNetworkId =
      preferredDefaultSwapType === ESwapTabSwitchType.TWAP
        ? (defaultSelectedTokens.fromToken?.networkId ??
          defaultSelectedTokens.toToken?.networkId)
        : undefined;
    const accountNetwork = swapNetworksRef.current.find(
      (net) =>
        net.networkId ===
        (resolvedTwapDefaultNetworkId ?? defaultTokenNetworkId),
    );
    let netInfo = accountNetwork;
    let netId =
      accountNetwork?.networkId ??
      resolvedTwapDefaultNetworkId ??
      defaultTokenNetworkId;
    if (isAllNet && !resolvedTwapDefaultNetworkId) {
      netId = getNetworkIdsMap().onekeyall;
      const allNetDefaultToken = swapDefaultSetTokens[netId]?.fromToken;
      netInfo = swapNetworksRef.current.find(
        (net) => net.networkId === allNetDefaultToken?.networkId,
      );
    }

    if (netId) {
      const shouldUseLimitDefaults =
        preferredDefaultSwapType === ESwapTabSwitchType.LIMIT ||
        preferredDefaultSwapType === ESwapTabSwitchType.TWAP;
      if (
        shouldUseLimitDefaults &&
        (!netInfo ||
          (preferredDefaultSwapType === ESwapTabSwitchType.TWAP &&
            typeof netInfo.supportTwap !== 'boolean')) &&
        getDefaultConfigStatus() === 'pending'
      ) {
        return;
      }
      if (
        shouldUseLimitDefaults &&
        (preferredDefaultSwapType === ESwapTabSwitchType.TWAP
          ? !isSwapTwapSupportedNetwork(netInfo)
          : !netInfo?.supportLimit)
      ) {
        clearSelectedTokensColdStartCache();
        finishSwapInitParamsSync();
        return;
      }
      let didSetDefaultSelectedTokens = false;
      const defaultFromTokenWithLogo = defaultFromToken
        ? {
            ...defaultFromToken,
            networkLogoURI: resolveSwapTokenNetworkLogoURI({
              swapNetworks: swapNetworksRef.current,
              token: defaultFromToken,
            }),
          }
        : undefined;
      if (defaultFromToken) {
        fromTokenRef.current = defaultFromTokenWithLogo;
        setSwapFromToken(defaultFromTokenWithLogo);
        didSetDefaultSelectedTokens = true;
        void syncNetworksSort(defaultFromToken.networkId);
      }
      if (defaultToToken) {
        toTokenRef.current = defaultToToken;
        setToToken({
          ...defaultToToken,
          networkLogoURI: resolveSwapTokenNetworkLogoURI({
            swapNetworks: swapNetworksRef.current,
            token: defaultToToken,
          }),
        });
        didSetDefaultSelectedTokens = true;
        void syncNetworksSort(defaultToToken.networkId);
        if (shouldResetInvalidColdStartSwapType) {
          switchSwapTypeIfNeeded(
            getCurrentRouteSwapType(ESwapTabSwitchType.SWAP),
            defaultFromTokenWithLogo?.networkId ?? defaultToToken.networkId,
          );
        }
      } else if (defaultFromTokenWithLogo) {
        const defaultFromTokenSupportTypes = checkSupportTokenSwapType(
          defaultFromTokenWithLogo,
        );
        const defaultSwapTypes = [
          supportCheckSwapTabSwitchType,
          normalizedSwapTabSwitchType,
          swapTypeSwitch,
          ESwapTabSwitchType.SWAP,
          ESwapTabSwitchType.LIMIT,
          ESwapTabSwitchType.STOCK,
        ].filter(
          (type, index, list): type is ESwapTabSwitchType =>
            !!type &&
            list.indexOf(type) === index &&
            defaultFromTokenSupportTypes.includes(type),
        );
        let matchedDefaultSwapType: ESwapTabSwitchType | undefined;
        let needChangeToToken: ISwapToken | null | undefined;
        defaultSwapTypes.some((type) => {
          const nextToToken = needChangeToken({
            swapNetworks:
              getDefaultConfigStatus() === 'failed'
                ? []
                : swapNetworksRef.current,
            token: defaultFromTokenWithLogo,
            swapTypeSwitchValue: type,
          });
          if (nextToToken) {
            matchedDefaultSwapType = type;
            needChangeToToken = nextToToken;
            return true;
          }
          return false;
        });
        if (needChangeToToken) {
          toTokenRef.current = needChangeToToken;
          setToToken(needChangeToToken);
          didSetDefaultSelectedTokens = true;
          void syncNetworksSort(needChangeToToken.networkId);
          if (
            !params?.swapTabSwitchType &&
            matchedDefaultSwapType &&
            matchedDefaultSwapType !== swapTypeSwitchRef.current
          ) {
            switchSwapTypeIfNeeded(
              matchedDefaultSwapType,
              defaultFromTokenWithLogo.networkId,
            );
          }
        }
      }
      if (defaultFromToken) {
        checkSupportTokenSwapType(defaultFromToken, true);
      }
      if (didSetDefaultSelectedTokens) {
        const selectedTokens = {
          fromToken: fromTokenRef.current,
          toToken: toTokenRef.current,
        };
        const nextContext = homeAccountSyncResult.synced
          ? buildSwapAutomaticDefaultTokenContext({
              homeSelectedAccount: {
                ...homeAccountSyncResult.selectedAccount,
                networkId: defaultTokenNetworkId,
              },
              ...selectedTokens,
              swapType: defaultSelectedTokens.swapType,
            })
          : getCurrentSelectedTokensColdStartContext();
        if (nextContext) {
          nextContext.defaultTokenSeed ??=
            buildSwapDefaultTokenSeed(selectedTokens);
          selectedTokensColdStartContextRef.current = nextContext;
          setSelectedTokensColdStartContext(nextContext);
        }
        finishSwapInitParamsSync();
      }
    } else if (shouldResetInvalidColdStartSwapType) {
      switchSwapTypeIfNeeded(getCurrentRouteSwapType(ESwapTabSwitchType.SWAP));
    }
  }, [
    deferHomeDefaults,
    params?.fromAmount,
    params?.stockFunding,
    params?.tradeAgainFromHistory,
    params?.importFromToken,
    params?.importToToken,
    params?.importNetworkId,
    params?.swapSource,
    params?.marketSwapDirection,
    params?.swapTabSwitchType,
    swapTabPrefill,
    onSwapTabPrefillHandled,
    networkConfigStatusRef,
    getSwapTabPrefillEditRevision,
    checkRiskTokenForPrefill,
    applySwapTabPrefill,
    getCurrentRouteSwapType,
    normalizedSwapTabSwitchType,
    supportCheckSwapTabSwitchType,
    swapInitParamsConsumptionKey,
    skipSyncDefaultSelectedToken,
    fromTokenAmount.isInput,
    fromTokenAmount.value,
    setFromTokenAmount,
    setSelectedTokensColdStartContext,
    setToTokenAmount,
    syncNetworksSort,
    checkSupportTokenSwapType,
    swapTypeSwitch,
    setSwapFromToken,
    setToToken,
    needChangeToken,
    validateSelectedTokensColdStartContext,
    syncSelectedTokensColdStartSwapType,
    clearSelectedTokensColdStartCache,
    markSwapInitParamsConsumed,
    finishSwapInitParamsSync,
    rememberImportedPair,
    revalidateRestoredMarketPair,
    restoredMarketOwner,
    pendingSwapDraft,
    markInitialSelectedTokensSynced,
    hasRefreshedSwapNetworksRef,
    getCurrentSelectedTokensColdStartContext,
    getSelectedAccount,
    getTokenOwner,
    switchSwapTypeIfNeeded,
    swapTypeSwitchAction,
    syncSwapSelectedAccountFromLatestHomeStorage,
    scheduleEmptyAccountRetry,
    shouldPreserveUserInputSelectedTokens,
    swapNetworksRef,
    getAutomaticDefaultConfigStatus,
    getDefaultConfigStatus,
  ]);

  useEffect(() => {
    if (initialSelectedTokensSyncedRef.current) {
      return;
    }
    const deferredImport = deferredImportedTokensRef.current;
    if (
      deferredImport &&
      deferredImport.key === swapInitParamsConsumptionKey &&
      consumedSwapInitParamsKeyRef.current !== swapInitParamsConsumptionKey
    ) {
      // The entry owns completion until its counterpart is applied or resolved empty.
      return;
    }
    const hasSelectedTokens = Boolean(
      fromTokenRef.current || toTokenRef.current,
    );
    if (!hasSelectedTokens) {
      return;
    }
    if (
      shouldMarkSwapInitialSelectedTokensSynced({
        hasSelectedTokens,
        hasSyncedSwapSelectedAccountFromHomeStorage:
          hasSyncedSwapSelectedAccountFromHomeStorageRef.current,
        selectedTokensColdStartContextValid:
          validateSelectedTokensColdStartContext(),
      })
    ) {
      markInitialSelectedTokensSynced();
    }
  }, [
    fromToken?.networkId,
    fromToken?.contractAddress,
    toToken?.networkId,
    toToken?.contractAddress,
    selectedTokensColdStartContext,
    swapActiveAccount.ready,
    swapActiveAccount.wallet?.id,
    swapActiveAccount.indexedAccount?.id,
    swapActiveAccount.account?.id,
    swapActiveAccount.dbAccount?.id,
    swapActiveAccount.deriveType,
    swapActiveAccount.network?.id,
    validateSelectedTokensColdStartContext,
    markInitialSelectedTokensSynced,
    swapInitParamsConsumptionKey,
  ]);

  useEffect(() => {
    if (!fromTokenRef.current && !toTokenRef.current) {
      return;
    }
    updateSelectedTokensColdStartContext();
  }, [
    fromTokenAmount.value,
    fromTokenAmount.isInput,
    toTokenAmount.value,
    toTokenAmount.isInput,
    fromToken?.networkId,
    fromToken?.contractAddress,
    toToken?.networkId,
    toToken?.contractAddress,
    swapStockSelectedToken?.networkId,
    swapStockSelectedToken?.contractAddress,
    swapStockSelectedToken?.isStock,
    swapTypeSwitch,
    swapActiveAccount.ready,
    swapActiveAccount.wallet?.id,
    swapActiveAccount.indexedAccount?.id,
    swapActiveAccount.account?.id,
    swapActiveAccount.dbAccount?.id,
    swapActiveAccount.deriveType,
    swapActiveAccount.network?.id,
    updateSelectedTokensColdStartContext,
  ]);

  useEffect(() => {
    void (async () => {
      const swapConfigs =
        await backgroundApiProxy.serviceSwap.fetchSwapConfigs();
      if (swapConfigs?.swapMevNetConfig) {
        setSwapMevConfig({
          swapMevNetConfig: swapConfigs.swapMevNetConfig,
        });
      }
    })();
  }, [setSwapMevConfig]);

  useEffect(() => {
    void (async () => {
      try {
        const tips = await backgroundApiProxy.serviceSwap.fetchSwapTips();
        const simpleDbTips =
          await backgroundApiProxy.simpleDb.swapConfigs.getSwapUserCloseTips();
        if (tips && !simpleDbTips.includes(tips.tipsId)) {
          setSwapTips({
            tips,
            status: 'ready',
            updatedAt: Date.now(),
          });
          return;
        }
        setSwapTips({
          status: 'empty',
          updatedAt: Date.now(),
        });
      } catch (_error) {
        // Keep the last settled presentation when remote config or local
        // dismissal state cannot be loaded.
      }
    })();
  }, [setSwapTips]);

  useEffect(() => {
    void (async () => {
      await backgroundApiProxy.serviceSwap.swapRecentTokenSync();
    })();
  }, []);

  useEffect(() => {
    void (async () => {
      await fetchSyncSwapProviderManager();
    })();
  }, [fetchSyncSwapProviderManager]);

  useEffect(() => {
    let isActive = true;
    void (async () => {
      const importNetworkId = params?.importNetworkId;
      const currentNetworkId = swapAddressInfoRef.current?.networkId;
      if (
        !isFocused ||
        (params?.swapSource === ESwapSource.MARKET &&
          params.marketSwapDirection &&
          consumedSwapInitParamsKeyRef.current ===
            swapInitParamsConsumptionKey) ||
        !importNetworkId ||
        !currentNetworkId ||
        appliedImportNetworkIdRef.current === importNetworkId
      ) {
        return;
      }
      if (
        params?.swapSource === ESwapSource.WALLET_HOME &&
        !params.importFromToken &&
        !params.importToToken
      ) {
        // Establish the automatic pair's owner before announcing its network.
        const homeSync = await syncSwapSelectedAccountFromLatestHomeStorage();
        if (!isActive || homeSync.cancelled) {
          return;
        }
      }
      if (importNetworkId !== currentNetworkId) {
        await updateSelectedAccountNetwork({
          num: 0,
          networkId: importNetworkId,
          reason: 'swapImportNetworkSync',
          shouldCommit: () => isActive,
        });
      }
      if (isActive) {
        appliedImportNetworkIdRef.current = importNetworkId;
      }
    })();
    return () => {
      isActive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isFocused,
    params?.importNetworkId,
    swapAddressInfo.networkId,
    updateSelectedAccountNetwork,
  ]);

  const marketDraftNetworkStatus = pendingSwapDraft && networkConfigStatus;
  useEffect(() => {
    void (async () => {
      if (!isFocused) {
        return;
      }
      await syncDefaultSelectedToken();
      await applySwapMarketJumpTokenRef.current();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    swapAddressInfo.accountInfo?.ready,
    rootSwapInitType,
    pendingMarketPair,
    swapNetworks,
    marketDraftNetworkStatus,
    defaultConfigStatus,
    networkConfigStatus,
    swapAddressInfo.networkId,
    swapInitParamsConsumptionKey,
    params?.swapTabNavigationId,
    activeSwapTabPrefillEditRevision,
    prefillSelectedAccount,
    params?.importFromToken,
    params?.importToToken,
    params?.importNetworkId,
    // The initial home->swap account write-back can keep the same networkId while
    // changing account identity, so import/default token init must also watch the
    // resolved account fields.
    swapActiveAccount.wallet?.id,
    swapActiveAccount.indexedAccount?.id,
    swapActiveAccount.account?.id,
    swapActiveAccount.dbAccount?.id,
    swapActiveAccount.deriveType,
    selectedTokensRuntimeChannelSupport,
    isNativeProTokenOwner,
    isFocused,
    swapFromMarketJumpToken,
    defaultTokenRetry,
  ]);
  const isApplyingSwapMarketJumpTokenRef = useRef(false);
  applySwapMarketJumpTokenRef.current = async () => {
    if (isApplyingSwapMarketJumpTokenRef.current) {
      return;
    }
    isApplyingSwapMarketJumpTokenRef.current = true;
    try {
      // A later Market trade can arrive while this handoff is awaiting.
      // Another call returns early, so this pass must apply that newer intent
      // after the one it already started, and must not clear it.
      while (swapNetworksRef.current.length) {
        const jumpToken = swapFromMarketJumpTokenRef.current;
        if (!jumpToken?.token) {
          break;
        }
        await swapTypeSwitchAction(jumpToken.type);
        if (jumpToken.direction === 'from') {
          if (
            equalTokenNoCaseSensitive({
              token1: jumpToken.token,
              token2: toTokenRef.current,
            })
          ) {
            void setToToken(undefined);
          }
          if (jumpToken.otherToken) {
            void setToToken(jumpToken.otherToken);
          }
          await selectFromToken(jumpToken.token);
          if (jumpToken.amount) {
            void setFromTokenAmount({
              value: jumpToken.amount,
              isInput: true,
            });
          }
        } else {
          if (
            equalTokenNoCaseSensitive({
              token1: jumpToken.token,
              token2: fromTokenRef.current,
            })
          ) {
            void setSwapFromToken(undefined);
            fromTokenRef.current = undefined;
          }
          if (jumpToken.otherToken) {
            void setSwapFromToken(jumpToken.otherToken);
            fromTokenRef.current = jumpToken.otherToken;
          }
          await selectToToken(jumpToken.token);
          if (jumpToken.amount) {
            void setFromTokenAmount({
              value: jumpToken.amount,
              isInput: true,
            });
          }
        }
        if (jumpToken.type === ESwapTabSwitchType.STOCK) {
          setSwapStockSelectedToken(
            jumpToken.token.isStock
              ? jumpToken.token
              : { ...jumpToken.token, isStock: true },
          );
        }
        initialSelectedTokensSyncedRef.current = true;
        setInitialSelectedTokensSynced(true);
        const handoff = resolveMarketJumpIntentAfterHandoff(
          jumpToken,
          swapFromMarketJumpTokenRef.current,
        );
        if (handoff.clearCapturedIntent) {
          const clearedIntent = {
            token: undefined,
            type: ESwapTabSwitchType.SWAP,
            direction: 'from' as const,
          };
          swapFromMarketJumpTokenRef.current = clearedIntent;
          setSwapFromMarketJumpToken(clearedIntent);
          break;
        }
        if (!handoff.nextIntent) {
          break;
        }
      }
    } finally {
      isApplyingSwapMarketJumpTokenRef.current = false;
    }
  };
  const isModalPage = useIsOverlayPage();
  useListenTabFocusState(
    ETabRoutes.Swap,
    (isFocus: boolean, isHiddenModel: boolean) => {
      if (!isModalPage) {
        if (isFocus) {
          if (isHiddenModel) {
            setSkipSyncDefaultSelectedToken(true);
          } else {
            setSkipSyncDefaultSelectedToken(false);
          }
        }
      }
      if (isFocus) {
        if (
          !swapNetworksRef.current.length ||
          !isSwapNetworkCacheCompatible(swapNetworksRef.current)
        ) {
          void fetchSwapNetworks();
        }
        void applySwapMarketJumpTokenRef.current();
      }
    },
  );

  const shouldReserveFromTokenGas = shouldReserveSwapGas(fromToken);
  useEffect(() => {
    if (fromToken?.networkId && shouldReserveFromTokenGas) {
      void (async () => {
        const nativeTokenConfig =
          await backgroundApiProxy.serviceSwap.fetchSwapNativeTokenConfig({
            networkId: fromToken.networkId,
          });
        setSwapNativeTokenReserveGas((pre) => {
          const find = pre.find(
            (item) => item.networkId === fromToken.networkId,
          );
          if (find) {
            return [
              ...pre.filter((item) => item.networkId !== fromToken.networkId),
              {
                networkId: fromToken.networkId,
                reserveGas: nativeTokenConfig.reserveGas,
              },
            ];
          }
          return [...pre, nativeTokenConfig];
        });
      })();
    }
  }, [
    fromToken?.networkId,
    shouldReserveFromTokenGas,
    setSwapNativeTokenReserveGas,
  ]);

  return {
    fetchLoading: networkListFetching,
    showUnsupportedHomeNetwork: Boolean(
      unsupportedHomeNetwork &&
      pendingHomeFallback === undefined &&
      !fromToken &&
      !toToken,
    ),
  };
}

export const useSwapLimitConfigMaps = () => {
  const intl = useIntl();
  const limitOrderExpiryStepMap = useMemo(
    () => [
      {
        label: `5 ${intl.formatMessage({
          id: ETranslations.Limit_expire_minutes,
        })}`,
        value: ESwapLimitOrderExpiryStep.FIVE_MINUTES.toString(),
      },
      {
        label: `30 ${intl.formatMessage({
          id: ETranslations.Limit_expire_minutes,
        })}`,
        value: ESwapLimitOrderExpiryStep.THIRTY_MINUTES.toString(),
      },
      {
        label: `1 ${intl.formatMessage({
          id: ETranslations.Limit_expire_hour,
        })}`,
        value: ESwapLimitOrderExpiryStep.ONE_HOUR.toString(),
      },
      {
        label: `1 ${intl.formatMessage({
          id: ETranslations.Limit_expire_day,
        })}`,
        value: ESwapLimitOrderExpiryStep.ONE_DAY.toString(),
      },
      {
        label: `3 ${intl.formatMessage({
          id: ETranslations.Limit_expire_days,
        })}`,
        value: ESwapLimitOrderExpiryStep.THREE_DAYS.toString(),
      },
      {
        label: `7 ${intl.formatMessage({
          id: ETranslations.Limit_expire_days,
        })}`,
        value: ESwapLimitOrderExpiryStep.ONE_WEEK.toString(),
      },
      {
        label: `1 ${intl.formatMessage({
          id: ETranslations.Limit_expire_month,
        })}`,
        value: ESwapLimitOrderExpiryStep.ONE_MONTH.toString(),
      },
    ],
    [intl],
  );
  const limitOrderPartiallyFillStepMap = useMemo(
    () => [
      {
        label: intl.formatMessage({
          id: ETranslations.Limit_info_partial_fill_enable,
        }),
        value: true,
      },
      {
        label: intl.formatMessage({
          id: ETranslations.Limit_info_partial_fill_disable,
        }),
        value: false,
      },
    ],
    [intl],
  );
  return {
    limitOrderExpiryStepMap,
    limitOrderPartiallyFillStepMap,
  };
};
