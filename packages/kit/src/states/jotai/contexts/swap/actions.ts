import { useRef } from 'react';

import BigNumber from 'bignumber.js';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { ESwapDirection } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/hooks/useTradeType';
import { getTokenIdentityKey } from '@onekeyhq/kit/src/views/Swap/hooks/swapStockChannelUtils';
import { buildSwapTokenFetchParams } from '@onekeyhq/kit/src/views/Swap/hooks/swapTokenFetchParamsUtils';
import type { useSwapAddressInfo } from '@onekeyhq/kit/src/views/Swap/hooks/useSwapAccount';
import { getSwapAccountNetworkWarningAccountId } from '@onekeyhq/kit/src/views/Swap/hooks/useSwapAccount.utils';
import { getTwapTokenKey } from '@onekeyhq/kit/src/views/Swap/twap/utils/twapTokenKey';
import {
  getScaledSwapLimitAmounts,
  getScaledSwapLimitPrice,
  getSwapDisplayAmount,
  getSwapDisplayRate,
  getSwapLimitPriceKey,
  getSwapLimitRateFromRawAmounts,
  getSwapRawInputAmount,
  isSwapMaxAmountCurrent,
  isSwapQuoteMultiplierCompatible,
  isSwapReviewMultiplierCurrent,
} from '@onekeyhq/kit/src/views/Swap/utils/swapAmountUtils';
import { updateSwapBalanceDisplayCache } from '@onekeyhq/kit/src/views/Swap/utils/swapBalanceDisplayCacheUtils';
import {
  buildSwapBalanceAccountIdentity,
  buildSwapBalanceOwner,
  isSameSwapBalanceOwner,
  stripSwapTokenAccountFields,
} from '@onekeyhq/kit/src/views/Swap/utils/swapBalanceOwnerUtils';
import { getSwapTokenBalanceContractAddress } from '@onekeyhq/kit/src/views/Swap/utils/swapBalanceUtils';
import {
  buildSwapDefaultSelectedTokensForNetwork,
  isSwapTokenSupportedBySwapType,
  resolveSwapTokenNetworkLogoURI,
} from '@onekeyhq/kit/src/views/Swap/utils/swapColdStartTokenCacheUtils';
import { getSwapMissingAddressSides } from '@onekeyhq/kit/src/views/Swap/utils/swapCreateAddressActionUtils';
import { buildSwapNetworkReadyKey } from '@onekeyhq/kit/src/views/Swap/utils/swapNetworkCacheUtils';
import {
  isCurrentSwapAccountNetworkUnsupportedAlert,
  removeSwapNoConnectWalletAlerts,
  shouldShowSwapAccountUnsupportedAlert,
} from '@onekeyhq/kit/src/views/Swap/utils/swapNoWalletWarningGuard';
import {
  getValidSwapProPositionsCache,
  upsertSwapProPositionsCacheEntry,
  upsertSwapProPositionsRuntimeEntry,
} from '@onekeyhq/kit/src/views/Swap/utils/swapProPositionsCacheUtils';
import type {
  ISwapProPositionsLoadOptions,
  ISwapProPositionsLoader,
} from '@onekeyhq/kit/src/views/Swap/utils/swapProPositionsLoader';
import type { ISwapProTokenCarryUtils } from '@onekeyhq/kit/src/views/Swap/utils/swapProTokenCarryUtils';
import { buildSwapRateDifference } from '@onekeyhq/kit/src/views/Swap/utils/swapRateDifferenceUtils';
import {
  type ISwapTokenSelectorLoadOptions,
  SWAP_TOKEN_SELECTOR_DESKTOP_CACHE_SIZE,
  buildSwapTokenListCacheKey,
  createSwapTokenSearchSubscriptions,
  getSwapTokenSelectorCacheEpoch,
  isSwapTokenSelectorAccountRemoved,
  isSwapTokenSelectorSnapshotCurrent,
  isSwapTokenSelectorSnapshotFreshForPreload,
} from '@onekeyhq/kit/src/views/Swap/utils/swapTokenSelectorCacheUtils';
import { getSwapQuoteTokenTaxPercentages } from '@onekeyhq/kit/src/views/Swap/utils/swapTokenTaxUtils';
import { moveNetworkToFirst } from '@onekeyhq/kit/src/views/Swap/utils/utils';
import {
  currencyPersistAtom,
  settingsAtom,
  settingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { USD_CURRENCY_ID } from '@onekeyhq/shared/src/consts/currencyConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type { IEventSourceMessageEvent } from '@onekeyhq/shared/src/eventSource';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { memoFn } from '@onekeyhq/shared/src/utils/cacheUtils';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { numberFormat } from '@onekeyhq/shared/src/utils/numberUtils';
import { equalsIgnoreCase } from '@onekeyhq/shared/src/utils/stringUtils';
import { buildSwapSelectedTokensColdStartAccountKey } from '@onekeyhq/shared/src/utils/swapColdStartCacheSnapshotUtils';
import {
  getSwapDefaultCounterpartToken,
  isSwapEntryCatalogUsable,
} from '@onekeyhq/shared/src/utils/swapEntryUtils';
import {
  canNetworkEnterSwap,
  canSelectTwapNetwork,
  getVisibleSwapTabSwitchType,
  isSwapProModeActive,
  isSwapTwapSupportedNetwork,
} from '@onekeyhq/shared/src/utils/swapTypeUtils';
import { isXmrSwapNetwork } from '@onekeyhq/shared/src/utils/swapXmrUtils';
import tokenRebaseUtils from '@onekeyhq/shared/src/utils/tokenRebaseUtils';
import {
  buildSwapAllNetworkTokenListCacheKey,
  dedupeTokenSelectorNetworkAccounts,
  isTokenSelectorDappTokenFilterSupportedNetworkBase,
} from '@onekeyhq/shared/src/utils/tokenSelectorFilterUtils';
import {
  checkWrappedTokenPair,
  equalTokenNoCaseSensitive,
} from '@onekeyhq/shared/src/utils/tokenUtils';
import {
  getSwapBridgeDefaultToToken,
  swapDefaultSetTokens,
  swapQuoteIntervalMaxCount,
  swapRefreshInterval,
  swapStockTokenListMaxCount,
  swapTokenCatchMapMaxCount,
} from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import type {
  IFetchQuoteResult,
  IFetchQuotesParams,
  IFetchTokensParams,
  ISwapAlertActionData,
  ISwapAlertState,
  ISwapLimitPriceInfo,
  ISwapNetwork,
  ISwapPreSwapData,
  ISwapQuoteEventAutoSlippage,
  ISwapQuoteEventData,
  ISwapQuoteEventError,
  ISwapQuoteEventInfo,
  ISwapQuoteEventPayload,
  ISwapQuoteEventQuoteResult,
  ISwapToken,
  ISwapTokenBase,
} from '@onekeyhq/shared/types/swap/types';
import {
  EProtocolOfExchange,
  ESwapAlertActionType,
  ESwapAlertLevel,
  ESwapDirectionType,
  ESwapFetchCancelCause,
  ESwapLimitOrderMarketPriceUpdateInterval,
  ESwapProTradeType,
  ESwapQuoteKind,
  ESwapQuoteSource,
  ESwapSlippageSegmentKey,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';

import { ContextJotaiActionsBase } from '../../utils/ContextJotaiActionsBase';

import {
  EMPTY_SWAP_SELECTED_TOKEN_BALANCE_META,
  type ISwapInputAmountDraft,
  type ISwapQuoteActionArgs,
  type ISwapQuoteEventErrorState,
  type ISwapSelectedTokenBalanceMeta,
  type ISwapTokenAmountState,
  type ISwapTokenPair,
  contextAtomMethod,
  limitOrderMarketPriceAtom,
  rateDifferenceAtom,
  sanitizeSwapProSelectTokenSnapshot,
  swapAlertsAtom,
  swapAllNetworkActionLockAtom,
  swapAllNetworkTokenListMapAtom,
  swapAllNetworkTokenListStatusAtom,
  swapAutoSlippageSuggestedValueAtom,
  swapBalanceDisplayCacheAtom,
  swapBuildTxFetchingAtom,
  swapDeferredQuoteAtom,
  swapFromTokenAmountAtom,
  swapInitialSelectedTokensSyncedAtom,
  swapInputAmountDraftsAtom,
  swapLastNonLimitSelectedTokensAtom,
  swapLimitExpirationTimeAtom,
  swapLimitPartiallyFillAtom,
  swapLimitPriceUseRateAtom,
  swapManualSelectQuoteProvidersAtom,
  swapMarketPairBlockedAtom,
  swapNetworkConfigStatusAtom,
  swapNetworks,
  swapNetworksIncludeAllNetworkAtom,
  swapPendingMarketPairAtom,
  swapProDirectionAtom,
  swapProInputAmountStateAtom,
  swapProPositionsCacheAtom,
  swapProPositionsRuntimeDataAtom,
  swapProReceiveDetailRequestsAtom,
  swapProReceiveMultiplierLookupFailedAtom,
  swapProSelectTokenAtom,
  swapProSellToTokenAtom,
  swapProTokenBalanceLoadingAtom,
  swapProTokenBalanceRequestIdAtom,
  swapProTokenDetailWebsocketAtom,
  swapProTokenMarketDetailInfoAtom,
  swapProTokenMarketDetailInfoLoadingAtom,
  swapProTradeTypeAtom,
  swapProUseSelectBuyTokenAtom,
  swapProUserSelectedTokenAtom,
  swapProviderSupportReceiveAddressAtom,
  swapQuoteActionLockAtom,
  swapQuoteAutoRefreshTimerAtom,
  swapQuoteCurrentEventProviderKeysAtom,
  swapQuoteCurrentEventReceivedCountAtom,
  swapQuoteCurrentSelectAtom,
  swapQuoteEventCompletedAtom,
  swapQuoteEventErrorAtom,
  swapQuoteEventTotalCountAtom,
  swapQuoteFetchingAtom,
  swapQuoteIntervalCountAtom,
  swapQuoteListAtom,
  swapRecentTokenPairPickGenerationAtom,
  swapRecentTokenPairSelectionAtom,
  swapSelectFromTokenAtom,
  swapSelectToTokenAtom,
  swapSelectTokenDetailFetchingAtom,
  swapSelectTokenDetailRequestIdAtom,
  swapSelectTokenMultiplierRevisionAtom,
  swapSelectTokenPriceRevisionAtom,
  swapSelectedFromTokenBalanceAtom,
  swapSelectedToTokenBalanceAtom,
  swapSelectedTokenBalanceMetaAtom,
  swapSelectedTokenBalanceRefreshRequestedAtom,
  swapSelectedTokenMultiplierStatusAtom,
  swapSelectedTokensColdStartContextAtom,
  swapShouldRefreshQuoteAtom,
  swapSilenceQuoteLoading,
  swapStockExecutionTokenSyncIdAtom,
  swapStockExecutionTokensAtom,
  swapStockSelectedFromTokenBalanceAtom,
  swapStockSelectedTokenAtom,
  swapTabPrefillEditRevisionAtom,
  swapToTokenAmountAtom,
  swapTokenFetchingAtom,
  swapTokenListRequestsAtom,
  swapTokenMapAtom,
  swapTokenMultiplierLookupFailureAtom,
  swapTwapPriceProtectionConfirmedAtom,
  swapTwapPriceProtectionEditedAtom,
  swapTwapPriceProtectionPercentAtom,
  swapTwapProtectionDraftAtom,
  swapTwapProtectionRateAtom,
  swapTwapSettledTokenKeysAtom,
  swapTypeSwitchAtom,
  swapWarningRequestIdAtom,
} from './atoms';
import {
  ESwapQuoteRefreshAction,
  type ISwapQuoteSelectionIntent,
  SWAP_INCOGNITO_QUOTE_PROVIDER_COUNT_CAP,
  buildSwapQuoteProviderKey,
  getSwapQuoteEventProgressTotalCount,
  getSwapQuoteProgressState,
  hasRequiredXmrQuoteAddresses,
  hasSwapCurrentEventProvider,
  hasSwapZeroProviderQuoteEvent,
  isSameSwapQuoteAmountValue,
  isSwapOrBridgeQuoteType,
  isSwapQuoteActionable,
  isSwapQuoteEventFetching,
  isSwapQuoteProvenForCurrentRequest,
  isSwapQuoteRequestForCurrentInput,
  resolveSwapQuoteRefreshAction,
  shouldShowSwapQuoteLimitWarning,
} from './quoteProgress';
import { getSwapTokenSelectorStore } from './tokenSelectorData';

function getSwapProMarketTokenAtoms(direction: ESwapDirection) {
  return direction === ESwapDirection.BUY
    ? ([swapProUseSelectBuyTokenAtom(), swapProSelectTokenAtom()] as const)
    : ([swapProSelectTokenAtom(), swapProSellToTokenAtom()] as const);
}

type IIndependentSwapInputAmountType =
  | ESwapTabSwitchType.SWAP
  | ESwapTabSwitchType.STOCK
  | ESwapTabSwitchType.LIMIT
  | ESwapTabSwitchType.TWAP;

const EMPTY_SWAP_TOKEN_KEYS = new Set<string>();

function isIndependentSwapInputAmountType(
  type: ESwapTabSwitchType,
): type is IIndependentSwapInputAmountType {
  return (
    type === ESwapTabSwitchType.SWAP ||
    type === ESwapTabSwitchType.STOCK ||
    type === ESwapTabSwitchType.LIMIT ||
    type === ESwapTabSwitchType.TWAP
  );
}

export function buildSwapInputAmountDraft({
  fromTokenAmount,
  toTokenAmount,
  fromToken,
  toToken,
}: {
  fromTokenAmount: ISwapTokenAmountState;
  toTokenAmount: ISwapTokenAmountState;
  fromToken?: ISwapToken;
  toToken?: ISwapToken;
}): ISwapInputAmountDraft | undefined {
  const emptyAmount = { value: '', isInput: false };
  if (fromTokenAmount.isInput && fromTokenAmount.value) {
    return {
      fromTokenAmount,
      toTokenAmount: emptyAmount,
      fromToken,
      toToken,
    };
  }
  if (toTokenAmount.isInput && toTokenAmount.value) {
    return {
      fromTokenAmount: emptyAmount,
      toTokenAmount,
      fromToken,
      toToken,
    };
  }
  return undefined;
}

// Keep live details for an unchanged side. A saved pair owns the selection,
// but its account balances may predate a trade in another tab.
function restoreSwapToken(saved?: ISwapToken, current?: ISwapToken) {
  if (!saved) return undefined;
  return current && getTokenIdentityKey(current) === getTokenIdentityKey(saved)
    ? current
    : stripSwapTokenAccountFields(saved);
}

function supportsSwapToken(networks: ISwapNetwork[], token?: ISwapToken) {
  return !token || networks.some((net) => net.networkId === token.networkId);
}

function isSameOptionalSwapToken({
  token1,
  token2,
}: {
  token1?: ISwapToken;
  token2?: ISwapToken;
}) {
  return (
    (!token1 && !token2) ||
    equalTokenNoCaseSensitive({
      token1,
      token2,
    })
  );
}

export function isSwapInputAmountDraftForTokenPair({
  draft,
  fromToken,
  toToken,
}: {
  draft: ISwapInputAmountDraft;
  fromToken?: ISwapToken;
  toToken?: ISwapToken;
}) {
  const hasInputToken =
    (draft.fromTokenAmount.isInput && draft.fromToken) ||
    (draft.toTokenAmount.isInput && draft.toToken);
  return Boolean(
    hasInputToken &&
    isSameOptionalSwapToken({
      token1: draft.fromToken,
      token2: fromToken,
    }) &&
    isSameOptionalSwapToken({
      token1: draft.toToken,
      token2: toToken,
    }),
  );
}

function getSelectedPairLimitPriceRate({
  protocol,
  limitPriceUseRate,
  fromToken,
  toToken,
}: {
  protocol: ESwapTabSwitchType;
  limitPriceUseRate: ISwapLimitPriceInfo;
  fromToken?: ISwapToken;
  toToken?: ISwapToken;
}) {
  if (protocol !== ESwapTabSwitchType.LIMIT || !limitPriceUseRate.rate) {
    return undefined;
  }

  const isSelectedPair =
    equalTokenNoCaseSensitive({
      token1: limitPriceUseRate.fromToken,
      token2: fromToken,
    }) &&
    equalTokenNoCaseSensitive({
      token1: limitPriceUseRate.toToken,
      token2: toToken,
    });

  return isSelectedPair
    ? getSwapDisplayRate(
        limitPriceUseRate.rate,
        toToken?.balanceMultiplier,
        fromToken?.balanceMultiplier,
      )
    : undefined;
}

function isQuoteResultSelectedTokenPair({
  quoteResult,
  fromToken,
  toToken,
}: {
  quoteResult?: IFetchQuoteResult;
  fromToken?: ISwapToken;
  toToken?: ISwapToken;
}) {
  return Boolean(
    quoteResult &&
    fromToken &&
    toToken &&
    equalTokenNoCaseSensitive({
      token1: quoteResult.fromTokenInfo,
      token2: fromToken,
    }) &&
    equalTokenNoCaseSensitive({
      token1: quoteResult.toTokenInfo,
      token2: toToken,
    }),
  );
}

function isStockProtocol(protocol?: string) {
  return (
    protocol === ESwapTabSwitchType.STOCK ||
    protocol === EProtocolOfExchange.STOCK
  );
}

function buildSwapAccountTokenListParams({
  network,
  accountNetworkId,
  protocol,
  accountAddress,
  accountId,
  lpToken,
  currency,
}: {
  network?: ISwapNetwork;
  accountNetworkId: string;
  protocol: ESwapTabSwitchType;
  accountAddress?: string;
  accountId?: string;
  lpToken?: boolean;
  currency?: string;
}) {
  return buildSwapTokenFetchParams({
    currentSelectNetworkId: accountNetworkId,
    keywords: '',
    swapType: protocol,
    lpToken:
      network && isTokenSelectorDappTokenFilterSupportedNetworkBase(network)
        ? lpToken
        : undefined,
    requestCurrency: currency,
    shouldUseCurrentAccountAddress: true,
    currentAccountAddress: accountAddress,
    currentAccountNetworkId: accountNetworkId,
    currentAccountId: accountId,
  });
}

function isQuoteEventProtocolForCurrentSwapType({
  currentSwapType,
  protocol,
}: {
  currentSwapType: ESwapTabSwitchType;
  protocol?: string;
}) {
  switch (currentSwapType) {
    case ESwapTabSwitchType.LIMIT:
      return (
        protocol === ESwapTabSwitchType.LIMIT ||
        protocol === EProtocolOfExchange.LIMIT
      );
    case ESwapTabSwitchType.TWAP:
      return (
        protocol === ESwapTabSwitchType.TWAP ||
        protocol === EProtocolOfExchange.TWAP
      );
    case ESwapTabSwitchType.PRIVATE_SEND:
      return (
        protocol === ESwapTabSwitchType.PRIVATE_SEND ||
        protocol === EProtocolOfExchange.PRIVATE_SEND
      );
    case ESwapTabSwitchType.STOCK:
      return isStockProtocol(protocol);
    case ESwapTabSwitchType.BRIDGE:
    case ESwapTabSwitchType.SWAP:
      return (
        protocol === ESwapTabSwitchType.BRIDGE ||
        protocol === ESwapTabSwitchType.SWAP ||
        protocol === EProtocolOfExchange.SWAP
      );
    default:
      return false;
  }
}

function isQuoteEventErrorSelectedTokenPair({
  fromTokenAmount,
  quoteEventError,
  fromToken,
  toToken,
}: {
  fromTokenAmount?: string;
  quoteEventError?: ISwapQuoteEventErrorState;
  fromToken?: ISwapToken;
  toToken?: ISwapToken;
}) {
  return Boolean(
    quoteEventError &&
    fromToken &&
    toToken &&
    equalTokenNoCaseSensitive({
      token1: quoteEventError.fromToken,
      token2: fromToken,
    }) &&
    equalTokenNoCaseSensitive({
      token1: quoteEventError.toToken,
      token2: toToken,
    }) &&
    (!quoteEventError.isStock ||
      isSameSwapQuoteAmountValue({
        currentAmount: fromTokenAmount,
        requestAmount: quoteEventError.fromTokenAmount,
      })),
  );
}

function isCurrentQuoteEventParams({
  currentQuoteRequestId,
  currentSwapType,
  fromToken,
  fromTokenAmount,
  params,
  quoteRequestActive,
  quoteRequestId,
  toToken,
  toTokenAmount,
  tokenPairs,
}: {
  currentQuoteRequestId?: string;
  currentSwapType: ESwapTabSwitchType;
  fromToken?: ISwapToken;
  fromTokenAmount?: string;
  params: IFetchQuotesParams;
  quoteRequestActive: boolean;
  quoteRequestId: string;
  toToken?: ISwapToken;
  toTokenAmount?: string;
  tokenPairs: { fromToken: ISwapToken; toToken: ISwapToken };
}) {
  const isExpectedProtocol = isQuoteEventProtocolForCurrentSwapType({
    currentSwapType,
    protocol: params.protocol,
  });
  const isSameTokenPair =
    equalTokenNoCaseSensitive({
      token1: tokenPairs.fromToken,
      token2: fromToken,
    }) &&
    equalTokenNoCaseSensitive({
      token1: tokenPairs.toToken,
      token2: toToken,
    }) &&
    isSwapReviewMultiplierCurrent(tokenPairs.fromToken, fromToken) &&
    isSwapReviewMultiplierCurrent(tokenPairs.toToken, toToken);
  const quoteKind = params.kind ?? ESwapQuoteKind.SELL;
  const requestAmount =
    quoteKind === ESwapQuoteKind.BUY
      ? params.toTokenAmount
      : params.fromTokenAmount;
  const isSameInputAmount =
    requestAmount !== undefined &&
    isSameSwapQuoteAmountValue({
      currentAmount:
        quoteKind === ESwapQuoteKind.BUY ? toTokenAmount : fromTokenAmount,
      requestAmount,
    });
  return Boolean(
    quoteRequestActive &&
    currentQuoteRequestId === quoteRequestId &&
    isExpectedProtocol &&
    isSameTokenPair &&
    isSameInputAmount,
  );
}

function isStockExecutionTokensReady({
  currentSyncId,
  executionTokens,
  fromToken,
  toToken,
}: {
  currentSyncId: number;
  executionTokens?: {
    syncId: number;
    fromToken: ISwapToken;
    toToken: ISwapToken;
  };
  fromToken?: ISwapToken;
  toToken?: ISwapToken;
}) {
  return Boolean(
    executionTokens &&
    executionTokens.syncId === currentSyncId &&
    equalTokenNoCaseSensitive({
      token1: executionTokens.fromToken,
      token2: fromToken,
    }) &&
    equalTokenNoCaseSensitive({
      token1: executionTokens.toToken,
      token2: toToken,
    }) &&
    executionTokens.fromToken.decimals === fromToken?.decimals &&
    executionTokens.toToken.decimals === toToken?.decimals &&
    isSwapReviewMultiplierCurrent(executionTokens.fromToken, fromToken) &&
    isSwapReviewMultiplierCurrent(executionTokens.toToken, toToken),
  );
}

function hasLimitDefaultTokenPair(networkId?: string) {
  const defaultTokenSet = networkId
    ? swapDefaultSetTokens[networkId]
    : undefined;

  return Boolean(
    defaultTokenSet?.limitFromToken && defaultTokenSet?.limitToToken,
  );
}

function getLimitDefaultNetworkId({
  allowStaticFallback,
  preferredNetworkId,
  swapSupportNetworks,
}: {
  allowStaticFallback?: boolean;
  preferredNetworkId?: string;
  swapSupportNetworks: ISwapNetwork[];
}) {
  if (
    preferredNetworkId &&
    hasLimitDefaultTokenPair(preferredNetworkId) &&
    (allowStaticFallback ||
      swapSupportNetworks.some((net) => net.networkId === preferredNetworkId))
  ) {
    return preferredNetworkId;
  }

  const runtimeLimitDefaultNetworkId = swapSupportNetworks.find((net) =>
    hasLimitDefaultTokenPair(net.networkId),
  )?.networkId;
  if (runtimeLimitDefaultNetworkId) {
    return runtimeLimitDefaultNetworkId;
  }

  if (allowStaticFallback) {
    return Object.keys(swapDefaultSetTokens).find(hasLimitDefaultTokenPair);
  }

  return undefined;
}

type IRecentTokenPairOrder = {
  fromToken?: ISwapTokenBase;
  toToken?: ISwapTokenBase;
};

function matchesTokenPair(
  pair: ISwapTokenPair | undefined,
  { fromToken, toToken }: IRecentTokenPairOrder,
) {
  return (
    !!pair &&
    equalTokenNoCaseSensitive({ token1: pair.fromToken, token2: fromToken }) &&
    equalTokenNoCaseSensitive({ token1: pair.toToken, token2: toToken })
  );
}

class ContentJotaiActionsSwap extends ContextJotaiActionsBase {
  private limitOrderMarketPriceInterval:
    | ReturnType<typeof setTimeout>
    | undefined;

  private limitOrderMarketPriceRequestId = 0;

  scheduleQuoteAutoRefresh = contextAtomMethod(
    (
      get,
      set,
      event: Pick<
        ISwapQuoteEventPayload,
        'accountId' | 'params' | 'quoteRequestId' | 'tokenPairs'
      >,
    ) => {
      this.cleanQuoteInterval.call(set);
      const currentSwapType =
        get(swapQuoteActionLockAtom()).type ?? get(swapTypeSwitchAtom());
      const supportsAutoRefresh =
        isSwapOrBridgeQuoteType(currentSwapType) ||
        currentSwapType === ESwapTabSwitchType.STOCK;
      if (!supportsAutoRefresh || get(swapShouldRefreshQuoteAtom())) {
        return;
      }

      const quoteAutoRefreshTimer = setTimeout(() => {
        set(swapQuoteAutoRefreshTimerAtom(), undefined);
        const currentQuoteRequest = get(swapQuoteActionLockAtom());
        const activeSwapType =
          currentQuoteRequest.type ?? get(swapTypeSwitchAtom());
        const currentFromToken =
          currentQuoteRequest.fromToken ?? get(swapSelectFromTokenAtom());
        const currentToToken =
          currentQuoteRequest.toToken ?? get(swapSelectToTokenAtom());
        const isProMarketRequest =
          currentQuoteRequest.source === ESwapQuoteSource.MARKET &&
          get(swapTypeSwitchAtom()) === ESwapTabSwitchType.LIMIT &&
          get(swapProTradeTypeAtom()) === ESwapProTradeType.MARKET;
        const isProBuy = get(swapProDirectionAtom()) === ESwapDirection.BUY;
        const liveFromToken = isProMarketRequest
          ? get(
              isProBuy
                ? swapProUseSelectBuyTokenAtom()
                : swapProSelectTokenAtom(),
            )
          : get(swapSelectFromTokenAtom());
        const liveToToken = isProMarketRequest
          ? get(isProBuy ? swapProSelectTokenAtom() : swapProSellToTokenAtom())
          : get(swapSelectToTokenAtom());
        const maxSnapshot = currentQuoteRequest.maxAmountSnapshot;
        if (maxSnapshot) {
          const liveInput = get(
            isProMarketRequest
              ? swapProInputAmountStateAtom()
              : swapFromTokenAmountAtom(),
          );
          if (
            liveInput.maxAmountSnapshot !== maxSnapshot ||
            !isSwapMaxAmountCurrent({
              snapshot: maxSnapshot,
              displayAmount: liveInput.value,
              token: liveFromToken,
              accountId: event.accountId,
              accountAddress: event.params.userAddress,
            })
          ) {
            return;
          }
        }
        const quoteKind = event.params.kind ?? ESwapQuoteKind.SELL;
        const currentInputAmount =
          quoteKind === ESwapQuoteKind.BUY
            ? (currentQuoteRequest.rawToTokenAmount ??
              currentQuoteRequest.toTokenAmount ??
              get(swapToTokenAmountAtom()).value)
            : (currentQuoteRequest.rawFromTokenAmount ??
              currentQuoteRequest.fromTokenAmount ??
              get(swapFromTokenAmountAtom()).value);
        const requestInputAmount =
          quoteKind === ESwapQuoteKind.BUY
            ? event.params.toTokenAmount
            : event.params.fromTokenAmount;
        const isCurrentRefreshScope =
          currentQuoteRequest.quoteRequestId === event.quoteRequestId &&
          (isSwapOrBridgeQuoteType(activeSwapType) ||
            activeSwapType === ESwapTabSwitchType.STOCK) &&
          isQuoteEventProtocolForCurrentSwapType({
            currentSwapType: activeSwapType,
            protocol: event.params.protocol,
          }) &&
          (!liveFromToken ||
            (equalTokenNoCaseSensitive({
              token1: currentFromToken,
              token2: liveFromToken,
            }) &&
              isSwapReviewMultiplierCurrent(
                currentFromToken,
                liveFromToken,
              ))) &&
          (!liveToToken ||
            (equalTokenNoCaseSensitive({
              token1: currentToToken,
              token2: liveToToken,
            }) &&
              isSwapReviewMultiplierCurrent(currentToToken, liveToToken))) &&
          equalTokenNoCaseSensitive({
            token1: currentFromToken,
            token2: event.tokenPairs.fromToken,
          }) &&
          equalTokenNoCaseSensitive({
            token1: currentToToken,
            token2: event.tokenPairs.toToken,
          }) &&
          requestInputAmount !== undefined &&
          isSameSwapQuoteAmountValue({
            currentAmount: currentInputAmount,
            requestAmount: requestInputAmount,
          });
        if (!isCurrentRefreshScope || get(swapShouldRefreshQuoteAtom())) {
          return;
        }

        void this.quoteAction.call(
          set,
          {
            key: event.params.autoSlippage
              ? ESwapSlippageSegmentKey.AUTO
              : ESwapSlippageSegmentKey.CUSTOM,
            value: event.params.slippagePercentage,
          },
          event.params.userAddress,
          event.accountId,
          undefined, // Approval block only applies to the first post-approval quote.
          true,
          quoteKind,
          undefined,
          event.params.receivingAddress,
          event.params.incognito,
          {
            fromToken: event.tokenPairs.fromToken,
            toToken: event.tokenPairs.toToken,
            fromTokenAmount: currentQuoteRequest.fromTokenAmount ?? '',
            toTokenAmount: currentQuoteRequest.toTokenAmount,
            maxAmountSnapshot: maxSnapshot,
            rawAmounts: {
              fromTokenAmount: event.params.fromTokenAmount ?? '',
              toTokenAmount: event.params.toTokenAmount,
            },
            type: activeSwapType,
            source: event.params.source,
          },
        );
      }, swapRefreshInterval);
      set(swapQuoteAutoRefreshTimerAtom(), quoteAutoRefreshTimer);
    },
  );

  private settleQuoteRefresh = contextAtomMethod(
    (
      get,
      set,
      event: ISwapQuoteEventPayload,
      shouldScheduleAutoRefresh: boolean,
    ) => {
      if (get(swapShouldRefreshQuoteAtom())) {
        return;
      }

      const refreshTransition = resolveSwapQuoteRefreshAction({
        automaticRefreshCount: get(swapQuoteIntervalCountAtom()),
        maxAutomaticRefreshCount: swapQuoteIntervalMaxCount,
      });
      if (
        refreshTransition.action ===
        ESwapQuoteRefreshAction.RequireManualRefresh
      ) {
        this.cleanQuoteInterval.call(set);
        set(swapShouldRefreshQuoteAtom(), true);
        return;
      }

      if (shouldScheduleAutoRefresh) {
        this.scheduleQuoteAutoRefresh.call(set, event);
      }
    },
  );

  beginSwapProTokenBalanceRequest = contextAtomMethod((get, set) => {
    const requestId = get(swapProTokenBalanceRequestIdAtom()) + 1;
    set(swapProTokenBalanceRequestIdAtom(), requestId);
    set(swapProTokenBalanceLoadingAtom(), true);
    return requestId;
  });

  isSwapProTokenBalanceRequestLatest = contextAtomMethod(
    (get, _set, requestId: number) =>
      get(swapProTokenBalanceRequestIdAtom()) === requestId,
  );

  invalidateSwapProTokenBalanceRequest = contextAtomMethod(
    (get, set, requestId: number) => {
      if (get(swapProTokenBalanceRequestIdAtom()) === requestId) {
        set(swapProTokenBalanceRequestIdAtom(), requestId + 1);
        set(swapProTokenBalanceLoadingAtom(), false);
        return true;
      }
      return false;
    },
  );

  finishSwapProTokenBalanceRequest = contextAtomMethod(
    (get, set, requestId: number) => {
      if (get(swapProTokenBalanceRequestIdAtom()) === requestId) {
        set(swapProTokenBalanceLoadingAtom(), false);
        return true;
      }
      return false;
    },
  );

  syncSwapProReceiveTokenDetail = contextAtomMethod(
    async (get, set, direction: ESwapDirection) => {
      const [, tokenAtom] = getSwapProMarketTokenAtoms(direction);
      const token = get(tokenAtom);
      if (!token?.networkId) return;
      const revision =
        get(swapProReceiveDetailRequestsAtom())[direction].revision + 1;
      set(swapProReceiveDetailRequestsAtom(), (previous) => ({
        ...previous,
        [direction]: { revision },
      }));

      const details = await backgroundApiProxy.serviceSwap
        .fetchSwapTokenDetails({
          networkId: token.networkId,
          contractAddress: token.contractAddress,
          currency: USD_CURRENCY_ID,
        })
        .catch(() => {
          // Transport failures also need to reach the metadata retry state.
          return undefined;
        });
      const current = get(tokenAtom);
      if (
        !current ||
        get(swapProReceiveDetailRequestsAtom())[direction].revision !==
          revision ||
        current.decimals !== token.decimals ||
        current.balanceMultiplier !== token.balanceMultiplier ||
        !equalTokenNoCaseSensitive({ token1: current, token2: token })
      ) {
        return;
      }
      const detail = details?.find((item) =>
        equalTokenNoCaseSensitive({ token1: item, token2: token }),
      );
      const balanceMultiplier =
        detail?.decimals === token.decimals
          ? tokenRebaseUtils.pickBalanceMultiplier(detail)
          : undefined;
      if (
        balanceMultiplier === undefined &&
        tokenRebaseUtils.needsBalanceMultiplierLookup(current)
      ) {
        set(swapProReceiveDetailRequestsAtom(), (previous) => ({
          ...previous,
          [direction]: { revision, failedToken: current },
        }));
        return;
      }
      if (detail) {
        const metadata = {
          isNative: detail.isNative ?? false,
          balanceMultiplier: balanceMultiplier ?? current.balanceMultiplier,
        };
        if (direction === ESwapDirection.BUY) {
          set(swapProSelectTokenAtom(), (previous) =>
            previous ? { ...previous, ...metadata } : previous,
          );
        } else {
          set(swapProSellToTokenAtom(), (previous) =>
            previous
              ? {
                  ...previous,
                  ...metadata,
                  price: detail.price ?? previous.price,
                }
              : previous,
          );
        }
      }
    },
  );

  private invalidateSwapProReceiveDetails = contextAtomMethod((_get, set) => {
    set(swapProReceiveDetailRequestsAtom(), (previous) => ({
      [ESwapDirection.BUY]: {
        ...previous[ESwapDirection.BUY],
        revision: previous[ESwapDirection.BUY].revision + 1,
      },
      [ESwapDirection.SELL]: {
        ...previous[ESwapDirection.SELL],
        revision: previous[ESwapDirection.SELL].revision + 1,
      },
    }));
  });

  /**
   * Execute promises in batches with concurrency control to prevent overwhelming the system
   * This fixes iOS app hangs when fetching token lists for multiple networks simultaneously
   * @param tasks - Array of promise-returning functions to execute
   * @param concurrency - Maximum number of concurrent promises (default: 3)
   * @returns Array of settled results
   */
  private async executeBatched<T>(
    tasks: Array<() => Promise<T>>,
    concurrency = 3,
  ): Promise<Array<PromiseSettledResult<T>>> {
    const results: Array<PromiseSettledResult<T>> = [];

    for (let i = 0; i < tasks.length; i += concurrency) {
      const batch = tasks.slice(i, i + concurrency);
      const batchResults = await Promise.allSettled(
        batch.map((task) => task()),
      );
      results.push(...batchResults);
    }

    return results;
  }

  // Set swap pro select token with persistence
  // If token is provided: set to atom and save to db
  // If token is not provided: load from db, if db is empty, use defaultToken
  persistSwapProSelectToken = contextAtomMethod(
    async (get, set, token?: ISwapToken, defaultToken?: ISwapToken) => {
      const setSelectedToken = (nextToken: ISwapToken) => {
        const currentToken = get(swapProSelectTokenAtom());
        const isSameToken =
          currentToken &&
          equalTokenNoCaseSensitive({
            token1: currentToken,
            token2: nextToken,
          });
        if (!isSameToken) {
          // These atoms belong to the previous selected token. Clear them in
          // the same state transition so its detail and websocket config
          // cannot render under the next token.
          set(swapProTokenMarketDetailInfoAtom(), undefined);
          set(swapProTokenDetailWebsocketAtom(), undefined);
          set(swapProTokenMarketDetailInfoLoadingAtom(), false);
        }
        set(swapProSelectTokenAtom(), nextToken);
      };

      if (token) {
        setSelectedToken(token);
        await backgroundApiProxy.simpleDb.swapProSelectToken.setSwapProSelectToken(
          sanitizeSwapProSelectTokenSnapshot(token),
        );
      } else {
        const selectedTokenBeforeLoad = get(swapProSelectTokenAtom());
        const savedToken =
          await backgroundApiProxy.simpleDb.swapProSelectToken.getSwapProSelectToken();
        if (get(swapProSelectTokenAtom()) !== selectedTokenBeforeLoad) {
          return;
        }
        if (savedToken) {
          setSelectedToken(savedToken);
        } else if (defaultToken) {
          setSelectedToken(defaultToken);
          await backgroundApiProxy.simpleDb.swapProSelectToken.setSwapProSelectToken(
            sanitizeSwapProSelectTokenSnapshot(defaultToken),
          );
        }
      }
    },
  );

  selectSwapProToken = contextAtomMethod((get, set, token: ISwapToken) => {
    const persistPromise = this.persistSwapProSelectToken.call(set, token);
    set(swapProUserSelectedTokenAtom(), token);
    return persistPromise;
  });

  initializeSwapProSelectToken = contextAtomMethod(
    (get, set, token?: ISwapToken, defaultToken?: ISwapToken) => {
      set(swapProUserSelectedTokenAtom(), undefined);
      return this.persistSwapProSelectToken.call(set, token, defaultToken);
    },
  );

  updateSwapProSelectTokenMetadata = contextAtomMethod(
    (get, set, token: ISwapToken) => {
      if (
        !equalTokenNoCaseSensitive({
          token1: get(swapProSelectTokenAtom()),
          token2: token,
        })
      ) {
        return;
      }
      return this.persistSwapProSelectToken.call(set, token);
    },
  );

  clearSwapTokenCarryIntent = contextAtomMethod((get, set) => {
    set(swapProUserSelectedTokenAtom(), undefined);
  });

  syncNetworksSort = contextAtomMethod(async (get, set, netWorkId: string) => {
    if (!netWorkId) return;
    const networks = get(swapNetworks());
    const sortNetworks = moveNetworkToFirst(networks, netWorkId);
    set(swapNetworks(), sortNetworks);
    await backgroundApiProxy.simpleDb.swapNetworksSort.setRawData({
      data: sortNetworks,
    });
  });

  cleanManualSelectQuoteProviders = contextAtomMethod((get, set) => {
    set(swapManualSelectQuoteProvidersAtom(), undefined);
  });

  reconcileManualSelectQuoteProviders = contextAtomMethod((get, set) => {
    const selectionIntent = get(swapManualSelectQuoteProvidersAtom());
    if (selectionIntent?.type !== 'manual-provider') {
      return;
    }

    const currentEventProviderKeys = get(
      swapQuoteCurrentEventProviderKeysAtom(),
    );
    const quoteEventTotalCount = get(swapQuoteEventTotalCountAtom());
    if (
      quoteEventTotalCount.count === 0 ||
      !currentEventProviderKeys.includes(
        buildSwapQuoteProviderKey(selectionIntent),
      )
    ) {
      set(swapManualSelectQuoteProvidersAtom(), undefined);
    }
  });

  catchSwapTokensMap = contextAtomMethod(
    (get, set, key: string, tokens: ISwapToken[]) => {
      const cacheStore = getSwapTokenSelectorStore();
      const previous = cacheStore.get(swapTokenMapAtom());
      const networks = get(swapNetworks());
      const updatedAt = Date.now();
      const epoch = getSwapTokenSelectorCacheEpoch();
      const data = tokens.map((token) => {
        const network = networks.find((n) => n.networkId === token.networkId);
        return network && token.networkLogoURI !== network.logoURI
          ? { ...token, networkLogoURI: network.logoURI }
          : token;
      });
      const tokenCatch = {
        ...previous.tokenCatch,
        [key]: {
          data,
          updatedAt,
          refreshVersion: epoch.refresh,
          identityVersion: epoch.identity,
        },
      };
      const maxCount =
        platformEnv.isDesktop || platformEnv.isWeb
          ? SWAP_TOKEN_SELECTOR_DESKTOP_CACHE_SIZE
          : swapTokenCatchMapMaxCount;
      const oldestKeys = Object.keys(tokenCatch)
        .filter((cacheKey) => cacheKey !== key)
        .toSorted(
          (left, right) =>
            tokenCatch[left].updatedAt - tokenCatch[right].updatedAt,
        );
      for (const oldKey of oldestKeys.slice(
        0,
        Math.max(0, Object.keys(tokenCatch).length - maxCount),
      )) {
        delete tokenCatch[oldKey];
      }
      // Record every successful snapshot, even when its contents are unchanged.
      cacheStore.set(swapTokenMapAtom(), { version: 1, tokenCatch, updatedAt });
      return data;
    },
  );

  needChangeToken = ({
    token,
    toToken,
    swapNetworks: configuredNetworks,
    swapTypeSwitchValue,
  }: {
    token: ISwapToken;
    swapTypeSwitchValue: ESwapTabSwitchType;
    toToken?: ISwapToken;
    swapNetworks?: ISwapNetwork[];
  }) => {
    if (
      token.networkId !== toToken?.networkId &&
      (swapTypeSwitchValue === ESwapTabSwitchType.LIMIT ||
        swapTypeSwitchValue === ESwapTabSwitchType.TWAP)
    ) {
      const defaultTokenSet = swapDefaultSetTokens[token.networkId];
      if (defaultTokenSet?.limitToToken && defaultTokenSet?.limitFromToken) {
        if (
          equalTokenNoCaseSensitive({
            token1: defaultTokenSet?.limitToToken,
            token2: token,
          }) &&
          !equalTokenNoCaseSensitive({
            token1: defaultTokenSet?.limitFromToken,
            token2: token,
          })
        ) {
          return defaultTokenSet?.limitFromToken;
        }
        return defaultTokenSet?.limitToToken;
      }
      return undefined;
    }
    if (
      token.networkId !== toToken?.networkId &&
      swapTypeSwitchValue === ESwapTabSwitchType.SWAP
    ) {
      if (!toToken) {
        return getSwapDefaultCounterpartToken({
          fromToken: token,
          swapNetworks: configuredNetworks,
        });
      }
      return null;
    }
    if (
      swapTypeSwitchValue === ESwapTabSwitchType.BRIDGE &&
      (token.networkId === toToken?.networkId || !toToken)
    ) {
      return getSwapBridgeDefaultToToken(token);
    }

    return null;
  };

  resetSwapTokenData = contextAtomMethod(
    async (get, set, type: ESwapDirectionType) => {
      set(swapPendingMarketPairAtom(), undefined);
      if (type === ESwapDirectionType.FROM) {
        set(swapSelectFromTokenAtom(), undefined);
        set(swapSelectedFromTokenBalanceAtom(), '');
      } else {
        set(swapSelectToTokenAtom(), undefined);
        set(swapSelectedToTokenBalanceAtom(), '');
      }
      set(swapSelectedTokenBalanceMetaAtom(), (previous) => ({
        ...previous,
        [type]: EMPTY_SWAP_SELECTED_TOKEN_BALANCE_META,
      }));
      set(swapStockExecutionTokensAtom(), undefined);
      set(swapQuoteListAtom(), []);
      set(rateDifferenceAtom(), undefined);
    },
  );

  selectFromToken = contextAtomMethod(
    async (
      get,
      set,
      token: ISwapToken,
      disableCheckToToken?: boolean,
      skipCleanManualSelectQuoteProviders?: boolean,
      skipCheckEqualToken?: boolean,
    ) => {
      const swapTypeSwitchValue = get(swapTypeSwitchAtom());
      if (
        swapTypeSwitchValue === ESwapTabSwitchType.TWAP &&
        !canSelectTwapNetwork(get(swapNetworks()), token.networkId)
      ) {
        return;
      }
      this.advanceSwapTabPrefillEditRevision.call(set);
      // Any token pick ends a "Recent trades" attribution; selectRecentTokenPair
      // records a new one after its own picks.
      this.endRecentTokenPairAttribution.call(set);
      if (isSwapOrBridgeQuoteType(swapTypeSwitchValue)) {
        set(swapProUserSelectedTokenAtom(), undefined);
      }
      const toToken = get(swapSelectToTokenAtom());
      if (
        !skipCheckEqualToken &&
        equalTokenNoCaseSensitive({
          token1: toToken,
          token2: token,
        })
      ) {
        return;
      }
      if (!skipCleanManualSelectQuoteProviders) {
        this.cleanManualSelectQuoteProviders.call(set);
      }
      const syncNetworksSortPromise = this.syncNetworksSort.call(
        set,
        token.networkId,
      );
      set(swapSelectedTokensColdStartContextAtom(), (context) =>
        context?.defaultTokenSeed
          ? { ...context, defaultTokenSeed: undefined }
          : context,
      );
      const needChangeToToken = this.needChangeToken({
        swapNetworks:
          get(swapNetworkConfigStatusAtom()) === 'failed'
            ? []
            : get(swapNetworks()),
        token,
        swapTypeSwitchValue,
        toToken,
      });
      if (needChangeToToken !== null && !disableCheckToToken) {
        set(swapSelectFromTokenAtom(), token);
        set(swapSelectToTokenAtom(), needChangeToToken);
      } else {
        set(swapSelectFromTokenAtom(), token);
      }
      await syncNetworksSortPromise;
    },
  );

  selectToToken = contextAtomMethod(
    async (
      get,
      set,
      token: ISwapToken,
      skipCleanManualSelectQuoteProviders?: boolean,
      skipCheckEqualToken?: boolean,
    ) => {
      this.advanceSwapTabPrefillEditRevision.call(set);
      this.endRecentTokenPairAttribution.call(set);
      const swapTypeSwitchValue = get(swapTypeSwitchAtom());
      if (isSwapOrBridgeQuoteType(swapTypeSwitchValue)) {
        set(swapProUserSelectedTokenAtom(), undefined);
      }
      if (!skipCleanManualSelectQuoteProviders) {
        this.cleanManualSelectQuoteProviders.call(set);
      }
      const fromToken = get(swapSelectFromTokenAtom());
      if (
        !skipCheckEqualToken &&
        equalTokenNoCaseSensitive({
          token1: fromToken,
          token2: token,
        })
      ) {
        return;
      }
      const syncNetworksSortPromise = this.syncNetworksSort.call(
        set,
        token.networkId,
      );
      set(swapSelectedTokensColdStartContextAtom(), (context) =>
        context?.defaultTokenSeed
          ? { ...context, defaultTokenSeed: undefined }
          : context,
      );
      set(swapSelectToTokenAtom(), token);
      await syncNetworksSortPromise;
    },
  );

  selectRecentTokenPair = contextAtomMethod(
    async (get, set, { fromToken, toToken }: ISwapTokenPair) => {
      const skipCheckEqualToken = !equalTokenNoCaseSensitive({
        token1: fromToken,
        token2: toToken,
      });
      // Both picks clear the attribution synchronously, so it is recorded last.
      const picks = Promise.all([
        this.selectFromToken.call(
          set,
          fromToken,
          true,
          undefined,
          skipCheckEqualToken,
        ),
        this.selectToToken.call(set, toToken, undefined, skipCheckEqualToken),
      ]);
      set(swapRecentTokenPairSelectionAtom(), { fromToken, toToken });
      await picks;
    },
  );

  applySwapTabPrefill = contextAtomMethod(
    (
      get,
      set,
      {
        fromToken,
        toToken,
        tradeAgainFromHistory,
      }: ISwapTokenPair & { tradeAgainFromHistory?: boolean },
    ) => {
      // A committed prefill supersedes an older, still-pending draft restore.
      this.advanceSwapTabPrefillEditRevision.call(set);
      this.endRecentTokenPairAttribution.call(set);
      set(swapProUserSelectedTokenAtom(), undefined);
      set(swapDeferredQuoteAtom(), undefined);
      const applyToken = (side: ESwapDirectionType, token: ISwapToken) => {
        const selected =
          side === ESwapDirectionType.FROM
            ? swapSelectFromTokenAtom()
            : swapSelectToTokenAtom();
        if (tradeAgainFromHistory) {
          // History only carries token identity. An unchanged side may never
          // reload its live price and balance, so keep its current token.
          if (
            equalTokenNoCaseSensitive({ token1: get(selected), token2: token })
          ) {
            return;
          }
          // Reset and replace within this write so neither picker flashes empty.
          void this.resetSwapTokenData.call(set, side);
        }
        set(selected, token);
      };
      applyToken(ESwapDirectionType.FROM, fromToken);
      applyToken(ESwapDirectionType.TO, toToken);
      set(swapFromTokenAmountAtom(), { value: '', isInput: false });
      set(swapToTokenAmountAtom(), { value: '', isInput: false });
      set(swapInputAmountDraftsAtom(), (drafts) => ({
        ...drafts,
        [ESwapTabSwitchType.SWAP]: undefined,
      }));
      void this.resetQuoteAction.call(set);
      void this.syncNetworksSort.call(set, fromToken.networkId);
    },
  );

  advanceSwapTabPrefillEditRevision = contextAtomMethod(
    (get, set, edit?: 'amount') => {
      if (edit !== 'amount') set(swapPendingMarketPairAtom(), undefined);
      const revision = get(swapTabPrefillEditRevisionAtom()) + 1;
      set(swapTabPrefillEditRevisionAtom(), revision);
      return revision;
    },
  );

  restoreApprovedSwapDraft = contextAtomMethod(
    (
      get,
      set,
      {
        editRevision,
        providerIntent,
        fromToken,
        toToken,
        direction,
        amount,
      }: ISwapTokenPair & {
        editRevision: number;
        providerIntent: ISwapQuoteSelectionIntent | undefined;
        direction: ESwapDirectionType;
        amount: string;
      },
    ) => {
      if (get(swapTabPrefillEditRevisionAtom()) !== editRevision) {
        return;
      }
      const input = { value: amount, isInput: true };
      const emptyAmount = { value: '', isInput: false };
      const isFromInput = direction === ESwapDirectionType.FROM;
      set(swapSelectFromTokenAtom(), fromToken);
      set(swapSelectToTokenAtom(), toToken);
      set(swapFromTokenAmountAtom(), isFromInput ? input : emptyAmount);
      set(swapToTokenAmountAtom(), isFromInput ? emptyAmount : input);
      set(swapManualSelectQuoteProvidersAtom(), providerIntent);
      void this.syncNetworksSort.call(set, fromToken.networkId);
    },
  );

  applyTwapProtectionPrefill = contextAtomMethod(
    (
      _get,
      set,
      prefill: {
        priceProtectionEdited: boolean;
        priceProtectionPercent: number;
      },
    ) => {
      set(swapTwapProtectionDraftAtom(), undefined);
      set(swapTwapProtectionRateAtom(), undefined);
      set(swapTwapPriceProtectionConfirmedAtom(), undefined);
      set(swapTwapPriceProtectionEditedAtom(), prefill.priceProtectionEdited);
      set(swapTwapPriceProtectionPercentAtom(), prefill.priceProtectionPercent);
    },
  );

  setSwapUserInputAmount = contextAtomMethod(
    (
      get,
      set,
      direction: ESwapDirectionType,
      amount: ISwapTokenAmountState,
    ) => {
      this.advanceSwapTabPrefillEditRevision.call(set, 'amount');
      set(
        direction === ESwapDirectionType.FROM
          ? swapFromTokenAmountAtom()
          : swapToTokenAmountAtom(),
        amount,
      );
      const quoteRequest = get(swapQuoteActionLockAtom());
      const requestAmount =
        direction === ESwapDirectionType.FROM
          ? quoteRequest.fromTokenAmount
          : quoteRequest.toTokenAmount;
      if (
        requestAmount === undefined ||
        !isSameSwapQuoteAmountValue({
          currentAmount: amount.value,
          requestAmount,
        })
      ) {
        const currentAlerts = get(swapAlertsAtom());
        if (currentAlerts.states.some((item) => item.inputShowError)) {
          set(swapAlertsAtom(), {
            ...currentAlerts,
            states: currentAlerts.states.filter((item) => !item.inputShowError),
          });
        }
      }
    },
  );

  // A Stock "Recent trades" pick claims a generation before it syncs, and
  // records the synced execution pair afterwards (Stock normalizes the picked
  // tokens) only if no user pick has claimed a newer generation meanwhile.
  beginStockRecentTokenPairPick = contextAtomMethod((get, set) => {
    // The previous pick ends now, not when this one finishes syncing.
    this.endRecentTokenPairAttribution.call(set);
    return get(swapRecentTokenPairPickGenerationAtom());
  });

  markRecentTokenPairSelection = contextAtomMethod(
    (get, set, { generation }: { generation: number }) => {
      const fromToken = get(swapSelectFromTokenAtom());
      const toToken = get(swapSelectToTokenAtom());
      if (
        get(swapRecentTokenPairPickGenerationAtom()) === generation &&
        fromToken &&
        toToken
      ) {
        set(swapRecentTokenPairSelectionAtom(), { fromToken, toToken });
      }
    },
  );

  // Ends the attribution on any user change of intent (a token pick, reversal,
  // tab change or manual Stock pick), and supersedes a Stock pick still
  // waiting on its sync. Automatic syncs never call it.
  endRecentTokenPairAttribution = contextAtomMethod((get, set) => {
    set(
      swapRecentTokenPairPickGenerationAtom(),
      get(swapRecentTokenPairPickGenerationAtom()) + 1,
    );
    set(swapRecentTokenPairSelectionAtom(), undefined);
  });

  getRecentTokenPairSelectionFor = contextAtomMethod(
    (get, set, order: IRecentTokenPairOrder) => {
      const selection = get(swapRecentTokenPairSelectionAtom());
      return matchesTokenPair(selection, order) ? selection : undefined;
    },
  );

  // Clears only the pick an order was attributed to, so a finishing order
  // cannot drop a newer "Recent trades" pick, even of the same pair.
  clearRecentTokenPairSelection = contextAtomMethod(
    (get, set, selection: ISwapTokenPair) => {
      if (get(swapRecentTokenPairSelectionAtom()) === selection) {
        set(swapRecentTokenPairSelectionAtom(), undefined);
      }
    },
  );

  selectStockExecutionTokens = contextAtomMethod(
    async (
      get,
      set,
      {
        fromToken,
        toToken,
        clearFromToken = false,
        clearToToken = false,
        metadataReady = true,
        syncId,
      }: {
        fromToken?: ISwapToken;
        toToken?: ISwapToken;
        clearFromToken?: boolean;
        clearToToken?: boolean;
        metadataReady?: boolean;
        syncId: number;
      },
    ) => {
      set(swapStockExecutionTokenSyncIdAtom(), syncId);
      if (clearFromToken) {
        set(swapSelectFromTokenAtom(), undefined);
      } else if (fromToken) {
        set(swapSelectFromTokenAtom(), fromToken);
      }
      if (clearToToken) {
        set(swapSelectToTokenAtom(), undefined);
      } else if (toToken) {
        set(swapSelectToTokenAtom(), toToken);
      }
      let stockSelectedToken: ISwapToken | undefined;
      if (fromToken?.isStock) {
        stockSelectedToken = fromToken;
      } else if (toToken?.isStock) {
        stockSelectedToken = toToken;
      }
      if (stockSelectedToken) {
        set(swapStockSelectedTokenAtom(), stockSelectedToken);
      }
      if (fromToken && toToken && metadataReady) {
        set(swapStockExecutionTokensAtom(), {
          syncId,
          fromToken,
          toToken,
        });
      } else {
        set(swapStockExecutionTokensAtom(), undefined);
      }
      const quote = get(swapQuoteActionLockAtom());
      if (
        quote.type === ESwapTabSwitchType.STOCK &&
        (quote.quoteRequestId || quote.actionLock) &&
        !isStockExecutionTokensReady({
          currentSyncId: syncId,
          executionTokens: get(swapStockExecutionTokensAtom()),
          fromToken: quote.fromToken,
          toToken: quote.toToken,
        })
      ) {
        void this.resetQuoteAction.call(set);
      }
      const stockInputAmountDraft = get(swapInputAmountDraftsAtom())[
        ESwapTabSwitchType.STOCK
      ];
      if (
        getVisibleSwapTabSwitchType(get(swapTypeSwitchAtom())) ===
          ESwapTabSwitchType.STOCK &&
        stockInputAmountDraft &&
        fromToken &&
        toToken
      ) {
        const fromTokenAmount = get(swapFromTokenAmountAtom());
        const toTokenAmount = get(swapToTokenAmountAtom());
        const inputIsEmpty =
          !fromTokenAmount.value &&
          !fromTokenAmount.isInput &&
          !toTokenAmount.value &&
          !toTokenAmount.isInput;
        if (
          inputIsEmpty &&
          isSwapInputAmountDraftForTokenPair({
            draft: stockInputAmountDraft,
            fromToken,
            toToken,
          })
        ) {
          set(swapFromTokenAmountAtom(), stockInputAmountDraft.fromTokenAmount);
          set(swapToTokenAmountAtom(), stockInputAmountDraft.toTokenAmount);
        }
        set(swapInputAmountDraftsAtom(), (drafts) => ({
          ...drafts,
          [ESwapTabSwitchType.STOCK]: undefined,
        }));
      }

      const networkIds = Array.from(
        new Set(
          [fromToken?.networkId, toToken?.networkId].filter(
            (networkId): networkId is string => !!networkId,
          ),
        ),
      );
      for (const networkId of networkIds) {
        await this.syncNetworksSort.call(set, networkId);
        if (get(swapStockExecutionTokenSyncIdAtom()) !== syncId) {
          return;
        }
      }
    },
  );

  alternationToken = contextAtomMethod((get, set) => {
    const fromToken = get(swapSelectFromTokenAtom());
    const toToken = get(swapSelectToTokenAtom());
    if (!fromToken && !toToken) {
      return;
    }
    this.advanceSwapTabPrefillEditRevision.call(set);
    set(swapSelectedTokensColdStartContextAtom(), (context) =>
      context?.defaultTokenSeed
        ? { ...context, defaultTokenSeed: undefined }
        : context,
    );
    set(swapSelectFromTokenAtom(), toToken);
    set(swapSelectToTokenAtom(), fromToken);
    this.endRecentTokenPairAttribution.call(set);
    // Carry the balances (and their bookkeeping) across with the tokens. The
    // To balance is fetched for the same wallet, so it is exactly the From
    // balance now; without this the From row, Top up chip and action button
    // keep the old token's verdict until the debounced detail reload lands.
    const fromBalance = get(swapSelectedFromTokenBalanceAtom());
    const toBalance = get(swapSelectedToTokenBalanceAtom());
    set(swapSelectedFromTokenBalanceAtom(), toBalance);
    set(swapSelectedToTokenBalanceAtom(), fromBalance);
    const balanceMeta = get(swapSelectedTokenBalanceMetaAtom());
    set(swapSelectedTokenBalanceMetaAtom(), {
      from: balanceMeta.to,
      to: balanceMeta.from,
    });
    if (get(swapTypeSwitchAtom()) === ESwapTabSwitchType.TWAP) {
      // A side may still hold the previous token's key during the debounced reload.
      set(swapTwapSettledTokenKeysAtom(), ({ visit, from, to }) => ({
        visit,
        from: to === getTwapTokenKey(toToken) ? to : undefined,
        to: from === getTwapTokenKey(fromToken) ? from : undefined,
      }));
    }
    this.cleanManualSelectQuoteProviders.call(set);
  });

  tokenListFetchAction = contextAtomMethod(
    async (
      get,
      set,
      params: IFetchTokensParams,
      options?: ISwapTokenSelectorLoadOptions,
    ): Promise<ISwapToken[] | undefined> => {
      const cacheStore = getSwapTokenSelectorStore();
      if (
        !params.networkId ||
        options?.subscriberSignal?.aborted ||
        isSwapTokenSelectorAccountRemoved({ accountId: params.accountId })
      )
        return undefined;
      const requestParams = {
        ...params,
        protocol: params.protocol ?? get(swapTypeSwitchAtom()),
      };
      const key = buildSwapTokenListCacheKey(requestParams);
      const epoch = getSwapTokenSelectorCacheEpoch();
      const active = cacheStore.get(swapTokenListRequestsAtom())[key];
      try {
        if (active && active.identityVersion === epoch.identity) {
          if (active.refreshVersion !== epoch.refresh) {
            cacheStore.set(swapTokenListRequestsAtom(), (value) => ({
              ...value,
              [key]: { ...active, pendingRefresh: true },
            }));
          }
          return await (active.searchSubscriptions
            ? active.searchSubscriptions.wait(
                active.promise,
                options?.subscriberSignal,
              )
            : active.promise);
        }
        const cached = cacheStore.get(swapTokenMapAtom()).tokenCatch?.[key];
        if (
          !requestParams.keywords &&
          options?.policy !== 'revalidate' &&
          isSwapTokenSelectorSnapshotCurrent(cached)
        ) {
          return cached?.data;
        }
        const releaseRequest = (promise: Promise<ISwapToken[]>) => {
          cacheStore.set(swapTokenListRequestsAtom(), (value) => {
            if (value[key]?.promise !== promise) return value;
            const next = { ...value };
            delete next[key];
            return next;
          });
          cacheStore.set(
            swapTokenFetchingAtom(),
            Object.keys(cacheStore.get(swapTokenListRequestsAtom())).length > 0,
          );
        };
        const searchRequestId = requestParams.keywords
          ? generateUUID()
          : undefined;
        const searchSubscriptions = searchRequestId
          ? createSwapTokenSearchSubscriptions(() => {
              const current = cacheStore.get(swapTokenListRequestsAtom())[key];
              if (current?.searchSubscriptions === searchSubscriptions)
                releaseRequest(current.promise);
              void backgroundApiProxy.serviceSwap
                .cancelSwapTokenSearch({ requestId: searchRequestId })
                .catch(() => undefined);
            })
          : undefined;
        const requestPromise: Promise<ISwapToken[]> = Promise.resolve()
          .then(async () => {
            for (;;) {
              const requestEpoch = getSwapTokenSelectorCacheEpoch();
              if (
                searchSubscriptions?.cancelled ||
                requestEpoch.identity !== epoch.identity
              ) {
                throw new OneKeyLocalError(
                  'Token selector account identity changed',
                );
              }
              cacheStore.set(swapTokenListRequestsAtom(), (value) => ({
                ...value,
                [key]: {
                  ...value[key],
                  pendingRefresh: false,
                  refreshVersion: requestEpoch.refresh,
                },
              }));
              let result: ISwapToken[] | undefined;
              let requestError: unknown;
              try {
                result = await backgroundApiProxy.serviceSwap.fetchSwapTokens({
                  ...requestParams,
                  ...(searchRequestId ? { searchRequestId } : {}),
                  ...(options?.priority
                    ? { tokenListPriority: options.priority }
                    : {}),
                  ...(options?.background ? { isTokenListPrefetch: true } : {}),
                  throwOnError: true,
                });
              } catch (error) {
                requestError = error;
              }
              const latest = cacheStore.get(swapTokenListRequestsAtom())[key];
              const latestEpoch = getSwapTokenSelectorCacheEpoch();
              if (
                latest?.promise !== requestPromise ||
                latestEpoch.identity !== epoch.identity
              ) {
                throw new OneKeyLocalError(
                  'Token selector account identity changed',
                );
              }
              // A transaction may settle during the HTTP call. Publish only the
              // subsequent snapshot, and coalesce every waiter into that one run.
              if (
                !latest.pendingRefresh &&
                latestEpoch.refresh === requestEpoch.refresh
              ) {
                if (result === undefined) {
                  throw requestError instanceof Error
                    ? requestError
                    : new OneKeyLocalError(String(requestError));
                }
                const tokensWithNetworkLogos = !requestParams.keywords
                  ? this.catchSwapTokensMap.call(set, key, result)
                  : result.map((token) => {
                      const network = get(swapNetworks()).find(
                        (item) => item.networkId === token.networkId,
                      );
                      return network && token.networkLogoURI !== network.logoURI
                        ? { ...token, networkLogoURI: network.logoURI }
                        : token;
                    });
                // Publishing can synchronously notify transaction subscribers.
                // Drain their refresh before completing the shared operation.
                const publishedEpoch = getSwapTokenSelectorCacheEpoch();
                if (publishedEpoch.identity !== epoch.identity) {
                  throw new OneKeyLocalError(
                    'Token selector account identity changed',
                  );
                }
                if (
                  !cacheStore.get(swapTokenListRequestsAtom())[key]
                    ?.pendingRefresh &&
                  publishedEpoch.refresh === requestEpoch.refresh
                ) {
                  // Stop accepting joiners before resolving the promise; a new
                  // event must not join a completed request awaiting finally.
                  releaseRequest(requestPromise);
                  return tokensWithNetworkLogos;
                }
              }
            }
          })
          .finally(() => {
            searchSubscriptions?.complete();
            releaseRequest(requestPromise);
          });
        cacheStore.set(swapTokenListRequestsAtom(), (value) => ({
          ...value,
          [key]: {
            promise: requestPromise,
            identityVersion: epoch.identity,
            refreshVersion: epoch.refresh,
            pendingRefresh: false,
            searchSubscriptions,
          },
        }));
        cacheStore.set(swapTokenFetchingAtom(), true);
        return await (searchSubscriptions
          ? searchSubscriptions.wait(requestPromise, options?.subscriberSignal)
          : requestPromise);
      } catch (error) {
        if (options?.throwOnError) throw error;
        return undefined;
      }
    },
  );

  private refreshQuotedTokenPrices = contextAtomMethod(
    async (get, set, event: ISwapQuoteEventPayload) => {
      const swapType = get(swapTypeSwitchAtom());
      if (
        !isSwapOrBridgeQuoteType(swapType) ||
        event.params.source === ESwapQuoteSource.MARKET
      ) {
        return;
      }
      const isCurrentPriceRequest = () =>
        get(swapQuoteActionLockAtom()).quoteRequestId ===
          event.quoteRequestId &&
        get(swapQuoteEventCompletedAtom()) &&
        get(swapTypeSwitchAtom()) === swapType &&
        equalTokenNoCaseSensitive({
          token1: get(swapSelectFromTokenAtom()),
          token2: event.tokenPairs.fromToken,
        }) &&
        equalTokenNoCaseSensitive({
          token1: get(swapSelectToTokenAtom()),
          token2: event.tokenPairs.toToken,
        });
      if (!isCurrentPriceRequest()) {
        return;
      }

      await Promise.allSettled(
        (
          [
            [
              swapSelectFromTokenAtom(),
              event.tokenPairs.fromToken,
              ESwapDirectionType.FROM,
            ],
            [
              swapSelectToTokenAtom(),
              event.tokenPairs.toToken,
              ESwapDirectionType.TO,
            ],
          ] as const
        ).map(async ([selectedTokenAtom, token, direction]) => {
          const contractAddress =
            await getSwapTokenBalanceContractAddress(token);
          if (!isCurrentPriceRequest()) {
            return;
          }
          // Price-only requests must not cancel account-scoped balance requests.
          const details =
            await backgroundApiProxy.serviceSwap.fetchSwapTokenDetails({
              networkId: token.networkId,
              contractAddress,
              currency: USD_CURRENCY_ID,
            });
          const detail = details?.find(
            (item) =>
              equalTokenNoCaseSensitive({ token1: item, token2: token }) ||
              equalTokenNoCaseSensitive({
                token1: item,
                token2: { networkId: token.networkId, contractAddress },
              }),
          );
          const price = detail?.price;
          const priceBN = new BigNumber(price ?? '');
          const hasValidPrice = price && priceBN.isFinite() && priceBN.gt(0);
          const balanceMultiplier =
            direction === ESwapDirectionType.TO &&
            token.isNative &&
            isXmrSwapNetwork(event.tokenPairs.fromToken.networkId)
              ? undefined
              : tokenRebaseUtils.pickBalanceMultiplier(detail);
          const selectedToken = get(selectedTokenAtom);
          if (
            (!hasValidPrice && balanceMultiplier === undefined) ||
            !isCurrentPriceRequest() ||
            !selectedToken ||
            !isSwapReviewMultiplierCurrent(token, selectedToken)
          ) {
            return;
          }
          if (hasValidPrice) {
            // A same-value response still supersedes older balance prices.
            set(swapSelectTokenPriceRevisionAtom(), (previous) => ({
              ...previous,
              [direction]: previous[direction] + 1,
            }));
          }
          if (balanceMultiplier !== undefined) {
            set(swapSelectTokenMultiplierRevisionAtom(), (previous) => ({
              ...previous,
              [direction]: previous[direction] + 1,
            }));
          }
          const priceChanged =
            hasValidPrice &&
            (selectedToken.price !== price ||
              selectedToken.currency !== USD_CURRENCY_ID);
          const multiplierChanged =
            balanceMultiplier !== undefined &&
            !tokenRebaseUtils.equalBalanceMultipliers(
              balanceMultiplier,
              selectedToken.balanceMultiplier,
            );
          if (priceChanged || multiplierChanged) {
            set(selectedTokenAtom, {
              ...selectedToken,
              ...(priceChanged ? { price, currency: USD_CURRENCY_ID } : {}),
              ...(multiplierChanged ? { balanceMultiplier } : {}),
            });
          }
        }),
      );
    },
  );

  // Before the first provider response the list may still contain the
  // previous request's quotes. A failed refresh cannot confirm any of them.
  private clearUnconfirmedQuotes = contextAtomMethod((get, set) => {
    if (
      !get(swapQuoteCurrentEventProviderKeysAtom()).length &&
      get(swapQuoteListAtom()).length
    ) {
      set(swapQuoteListAtom(), []);
    }
  });

  quoteEventHandler = contextAtomMethod(
    (get, set, event: ISwapQuoteEventPayload) => {
      const quoteActionLock = get(swapQuoteActionLockAtom());
      const canHandlePostDoneError =
        event.type === 'error' &&
        !quoteActionLock.actionLock &&
        get(swapQuoteEventCompletedAtom()) &&
        !get(swapQuoteEventTotalCountAtom()).paused;
      if (
        !isCurrentQuoteEventParams({
          currentQuoteRequestId: quoteActionLock.quoteRequestId,
          currentSwapType: quoteActionLock.type ?? get(swapTypeSwitchAtom()),
          fromToken:
            quoteActionLock.fromToken ?? get(swapSelectFromTokenAtom()),
          fromTokenAmount:
            quoteActionLock.rawFromTokenAmount ??
            quoteActionLock.fromTokenAmount ??
            get(swapFromTokenAmountAtom()).value,
          params: event.params,
          quoteRequestActive:
            quoteActionLock.actionLock || canHandlePostDoneError,
          quoteRequestId: event.quoteRequestId,
          toToken: quoteActionLock.toToken ?? get(swapSelectToTokenAtom()),
          toTokenAmount:
            quoteActionLock.rawToTokenAmount ??
            quoteActionLock.toTokenAmount ??
            get(swapToTokenAmountAtom()).value,
          tokenPairs: event.tokenPairs,
        })
      ) {
        return;
      }
      if (canHandlePostDoneError) {
        set(swapQuoteEventTotalCountAtom(), (current) =>
          current.interrupted ? current : { ...current, interrupted: true },
        );
        return;
      }
      if (
        event.type === 'error' ||
        event.type === 'close' ||
        event.type === 'done'
      ) {
        this.clearUnconfirmedQuotes.call(set);
      }
      switch (event.type) {
        case 'open': {
          break;
        }
        case 'message': {
          const { data } = event.event as IEventSourceMessageEvent;
          if (data) {
            const dataJson = JSON.parse(data) as ISwapQuoteEventData;
            const errorData = dataJson as ISwapQuoteEventError;
            if (errorData?.errorMessage) {
              const isStockQuoteEventError =
                Boolean(errorData.isStock) ||
                isStockProtocol(event.params.protocol);
              const isStockMarketClosed =
                isStockQuoteEventError && errorData.isMarketOpen === false;
              const currentSwapType =
                quoteActionLock.type ?? get(swapTypeSwitchAtom());
              const shouldRequireManualRefresh =
                isSwapOrBridgeQuoteType(currentSwapType) ||
                currentSwapType === ESwapTabSwitchType.STOCK;
              const errorAlert: ISwapAlertState = {
                message: errorData.errorMessage,
                alertLevel: ESwapAlertLevel.ERROR,
              };
              set(swapQuoteListAtom(), []);
              set(swapQuoteCurrentEventProviderKeysAtom(), []);
              set(swapQuoteCurrentEventReceivedCountAtom(), 0);
              set(swapQuoteEventCompletedAtom(), true);
              set(swapQuoteEventTotalCountAtom(), {
                eventId: errorData.eventId,
                count: 0,
              });
              set(swapQuoteFetchingAtom(), false);
              set(swapQuoteEventErrorAtom(), {
                message: errorData.errorMessage,
                fromToken: event.tokenPairs.fromToken,
                toToken: event.tokenPairs.toToken,
                fromTokenAmount: event.params.fromTokenAmount,
                isStock: isStockQuoteEventError,
                isMarketOpen: errorData.isMarketOpen,
                eventId: errorData.eventId,
              });
              set(swapAlertsAtom(), {
                states: isStockQuoteEventError
                  ? get(swapAlertsAtom()).states.filter(
                      (item) => item.isAccountNetworkUnsupported,
                    )
                  : [errorAlert],
                quoteId: '',
              });
              this.reconcileManualSelectQuoteProviders.call(set);
              if (isStockMarketClosed || !shouldRequireManualRefresh) {
                this.cleanQuoteInterval.call(set);
                set(swapShouldRefreshQuoteAtom(), false);
                set(swapQuoteActionLockAtom(), (v) => ({
                  ...v,
                  actionLock: false,
                }));
                this.closeQuoteEvent(event.quoteRequestId);
              } else {
                this.requireManualQuoteRefresh.call(set);
              }
              void this.refreshQuotedTokenPrices.call(set, event);
              break;
            }
            const autoSlippageData = dataJson as ISwapQuoteEventAutoSlippage;
            if (autoSlippageData?.autoSuggestedSlippage) {
              const {
                autoSuggestedSlippage,
                eventId,
                fromNetworkId,
                fromTokenAddress,
                toNetworkId,
                toTokenAddress,
              } = autoSlippageData;
              const quoteResult = get(swapQuoteListAtom());
              const quoteUpdateSlippage = quoteResult.map((quotRes) => {
                if (
                  equalTokenNoCaseSensitive({
                    token1: quotRes.fromTokenInfo,
                    token2: {
                      networkId: fromNetworkId,
                      contractAddress: fromTokenAddress,
                    },
                  }) &&
                  equalTokenNoCaseSensitive({
                    token1: quotRes.toTokenInfo,
                    token2: {
                      networkId: toNetworkId,
                      contractAddress: toTokenAddress,
                    },
                  }) &&
                  quotRes.eventId === eventId &&
                  !quotRes.autoSuggestedSlippage
                ) {
                  return {
                    ...quotRes,
                    autoSuggestedSlippage,
                  };
                }
                return quotRes;
              });
              set(swapQuoteListAtom(), [...quoteUpdateSlippage]);
              set(swapAutoSlippageSuggestedValueAtom(), {
                value: autoSuggestedSlippage,
                from: `${fromNetworkId}-${fromTokenAddress}`,
                to: `${toNetworkId}-${toTokenAddress}`,
                eventId,
              });
            } else if (
              (dataJson as ISwapQuoteEventInfo).totalQuoteCount ||
              (dataJson as ISwapQuoteEventInfo).totalQuoteCount === 0
            ) {
              const { totalQuoteCount, eventId } =
                dataJson as ISwapQuoteEventInfo;
              const quoteEventError = get(swapQuoteEventErrorAtom());
              const quoteEventTotalCount = get(swapQuoteEventTotalCountAtom());
              const shouldResetCurrentEventProgress =
                quoteEventTotalCount.eventId !== eventId;
              if (shouldResetCurrentEventProgress) {
                set(swapQuoteCurrentEventProviderKeysAtom(), []);
                set(swapQuoteCurrentEventReceivedCountAtom(), 0);
              }
              set(swapQuoteEventTotalCountAtom(), {
                eventId,
                count: totalQuoteCount,
                totalQuoteCountReceived: true,
                userMarketPriceRate: event.params.userMarketPriceRate,
              });
              const currentEventProviderKeys = get(
                swapQuoteCurrentEventProviderKeysAtom(),
              );
              set(
                swapQuoteCurrentEventReceivedCountAtom(),
                Math.min(totalQuoteCount, currentEventProviderKeys.length),
              );
              const isZeroProviderQuoteEvent = hasSwapZeroProviderQuoteEvent({
                quoteEventTotalCount: {
                  eventId,
                  count: totalQuoteCount,
                },
              });
              if (totalQuoteCount === 0) {
                set(swapQuoteListAtom(), []);
              }
              if (quoteEventError || isZeroProviderQuoteEvent) {
                const shouldScheduleAutoRefresh = get(swapQuoteFetchingAtom());
                this.reconcileManualSelectQuoteProviders.call(set);
                set(swapQuoteEventCompletedAtom(), true);
                set(swapQuoteFetchingAtom(), false);
                set(swapQuoteActionLockAtom(), (v) => ({
                  ...v,
                  actionLock: false,
                }));
                this.closeQuoteEvent(event.quoteRequestId);
                this.settleQuoteRefresh.call(
                  set,
                  event,
                  shouldScheduleAutoRefresh,
                );
                void this.refreshQuotedTokenPrices.call(set, event);
                break;
              }
              set(swapQuoteEventCompletedAtom(), false);
            } else {
              const quoteResultData = dataJson as ISwapQuoteEventQuoteResult;
              const swapAutoSlippageSuggestedValue = get(
                swapAutoSlippageSuggestedValueAtom(),
              );
              const quoteEventTotalCount = get(swapQuoteEventTotalCountAtom());
              const quoteResultEventId = quoteResultData.data?.[0]?.eventId;
              const shouldSeedQuoteEventFromResult =
                (isStockProtocol(event.params.protocol) ||
                  quoteActionLock.type === ESwapTabSwitchType.SWAP) &&
                Boolean(quoteResultEventId) &&
                !quoteEventTotalCount.eventId;
              const activeQuoteEventTotalCount =
                shouldSeedQuoteEventFromResult && quoteResultEventId
                  ? {
                      eventId: quoteResultEventId,
                      count: quoteResultData.data.length,
                      totalQuoteCountReceived: false,
                    }
                  : quoteEventTotalCount;
              if (shouldSeedQuoteEventFromResult && quoteResultEventId) {
                set(swapQuoteEventTotalCountAtom(), activeQuoteEventTotalCount);
              }
              if (
                quoteResultData.data?.length &&
                activeQuoteEventTotalCount.eventId === quoteResultEventId
              ) {
                const shouldNormalizeQuoteInputAmount = isStockProtocol(
                  event.params.protocol,
                );
                const { fromToken, toToken } = event.tokenPairs;
                const withRequestMetadata = (
                  token: ISwapTokenBase,
                  requestedToken: ISwapToken,
                ) => ({
                  ...token,
                  balanceMultiplier: requestedToken.balanceMultiplier,
                  ...(shouldNormalizeQuoteInputAmount &&
                  token.price &&
                  !token.currency &&
                  event.quoteCurrency
                    ? { currency: event.quoteCurrency }
                    : {}),
                });
                const incompatibleProviderKeys = new Set<string>();
                const multiplierMismatch = {
                  from: quoteActionLock.multiplierMismatch?.from ?? false,
                  to: quoteActionLock.multiplierMismatch?.to ?? false,
                };
                const quoteResults = quoteResultData.data
                  .filter((quote) => {
                    const fromCompatible = isSwapQuoteMultiplierCompatible(
                      quote.fromTokenInfo.balanceMultiplier,
                      fromToken.balanceMultiplier,
                    );
                    const toCompatible = isSwapQuoteMultiplierCompatible(
                      quote.toTokenInfo.balanceMultiplier,
                      toToken.balanceMultiplier,
                    );
                    const isCompatible = fromCompatible && toCompatible;
                    if (!isCompatible) {
                      multiplierMismatch.from ||= !fromCompatible;
                      multiplierMismatch.to ||= !toCompatible;
                      incompatibleProviderKeys.add(
                        buildSwapQuoteProviderKey(quote),
                      );
                    }
                    return isCompatible;
                  })
                  .map((quote) => ({
                    ...quote,
                    ...(shouldNormalizeQuoteInputAmount &&
                    !quote.fromAmount &&
                    event.params.fromTokenAmount
                      ? { fromAmount: event.params.fromTokenAmount }
                      : {}),
                    fromTokenInfo: withRequestMetadata(
                      quote.fromTokenInfo,
                      fromToken,
                    ),
                    toTokenInfo: withRequestMetadata(
                      quote.toTokenInfo,
                      toToken,
                    ),
                  }));
                const quoteResultsUpdateSlippage = quoteResults.map((quote) => {
                  if (
                    `${quote.fromTokenInfo.networkId}-${quote.fromTokenInfo.contractAddress}` ===
                      swapAutoSlippageSuggestedValue?.from &&
                    `${quote.toTokenInfo.networkId}-${quote.toTokenInfo.contractAddress}` ===
                      swapAutoSlippageSuggestedValue?.to &&
                    quote.eventId === swapAutoSlippageSuggestedValue?.eventId &&
                    swapAutoSlippageSuggestedValue.value &&
                    !quote.autoSuggestedSlippage
                  ) {
                    return {
                      ...quote,
                      autoSuggestedSlippage:
                        swapAutoSlippageSuggestedValue.value,
                    };
                  }
                  return quote;
                });
                const hasMultiplierMismatch = incompatibleProviderKeys.size > 0;
                if (
                  hasMultiplierMismatch &&
                  (!quoteActionLock.hasMultiplierMismatch ||
                    multiplierMismatch.from !==
                      Boolean(quoteActionLock.multiplierMismatch?.from) ||
                    multiplierMismatch.to !==
                      Boolean(quoteActionLock.multiplierMismatch?.to))
                ) {
                  set(swapQuoteActionLockAtom(), {
                    ...quoteActionLock,
                    hasMultiplierMismatch,
                    multiplierMismatch,
                  });
                }
                const currentQuoteList = get(swapQuoteListAtom()).filter(
                  (quote) =>
                    !incompatibleProviderKeys.has(
                      buildSwapQuoteProviderKey(quote),
                    ),
                );
                let newQuoteList = currentQuoteList.map((oldQuoteRes) => {
                  const newUpdateQuoteRes = quoteResultsUpdateSlippage.find(
                    (quote) =>
                      quote.info.provider === oldQuoteRes.info.provider &&
                      quote.info.providerName === oldQuoteRes.info.providerName,
                  );
                  if (newUpdateQuoteRes) {
                    return newUpdateQuoteRes;
                  }
                  // OK-49700: Preserve unrefreshed providers for the same quote input.
                  const kind = event.params.kind ?? ESwapQuoteKind.SELL;
                  const isBuy = kind === ESwapQuoteKind.BUY;
                  const currentAmount = isBuy
                    ? oldQuoteRes.toAmount
                    : oldQuoteRes.fromAmount;
                  const requestAmount = isBuy
                    ? event.params.toTokenAmount
                    : event.params.fromTokenAmount;
                  if (
                    (oldQuoteRes.kind ?? ESwapQuoteKind.SELL) === kind &&
                    (isStockProtocol(event.params.protocol)
                      ? isSameSwapQuoteAmountValue({
                          currentAmount,
                          requestAmount,
                        })
                      : currentAmount === requestAmount) &&
                    isSwapReviewMultiplierCurrent(
                      oldQuoteRes.fromTokenInfo,
                      fromToken,
                    ) &&
                    isSwapReviewMultiplierCurrent(
                      oldQuoteRes.toTokenInfo,
                      toToken,
                    ) &&
                    activeQuoteEventTotalCount.eventId
                  ) {
                    return {
                      ...oldQuoteRes,
                      eventId: activeQuoteEventTotalCount.eventId,
                    };
                  }
                  return oldQuoteRes;
                });
                const newAddQuoteRes = quoteResultsUpdateSlippage.filter(
                  (quote) =>
                    !currentQuoteList.find(
                      (oldQuoteRes) =>
                        quote.info.provider === oldQuoteRes.info.provider &&
                        quote.info.providerName ===
                          oldQuoteRes.info.providerName,
                    ),
                );
                newQuoteList = [...newQuoteList, ...newAddQuoteRes]
                  .filter((quote) => !!quote.info.provider)
                  ?.filter(
                    (q) =>
                      equalTokenNoCaseSensitive({
                        token1: q.fromTokenInfo,
                        token2: event.tokenPairs.fromToken,
                      }) &&
                      equalTokenNoCaseSensitive({
                        token1: q.toTokenInfo,
                        token2: event.tokenPairs.toToken,
                      }) &&
                      q.protocol === event.params.protocol,
                  )
                  ?.filter(
                    (q) =>
                      activeQuoteEventTotalCount.eventId &&
                      q.eventId &&
                      activeQuoteEventTotalCount.eventId === q.eventId,
                  );
                const currentEventProviderKeys = [
                  ...new Set([
                    ...get(swapQuoteCurrentEventProviderKeysAtom()).filter(
                      (key) => !incompatibleProviderKeys.has(key),
                    ),
                    ...quoteResults.map(buildSwapQuoteProviderKey),
                  ]),
                ];
                set(
                  swapQuoteCurrentEventProviderKeysAtom(),
                  currentEventProviderKeys,
                );
                // With no compatible provider, the event ID alone cannot
                // make a retained quote eligible for review.
                set(
                  swapQuoteListAtom(),
                  (hasMultiplierMismatch ||
                    quoteActionLock.hasMultiplierMismatch) &&
                    currentEventProviderKeys.length === 0
                    ? []
                    : newQuoteList,
                );
                set(
                  swapQuoteCurrentEventReceivedCountAtom(),
                  Math.min(
                    activeQuoteEventTotalCount.count,
                    currentEventProviderKeys.length,
                  ),
                );
                const selectedQuote = get(swapQuoteCurrentSelectAtom());
                const shouldEndQuoteStartup =
                  quoteActionLock.type !== ESwapTabSwitchType.SWAP ||
                  (isSwapQuoteActionable(selectedQuote) &&
                    selectedQuote?.eventId ===
                      activeQuoteEventTotalCount.eventId);
                if (shouldEndQuoteStartup) {
                  const shouldScheduleAutoRefresh = get(
                    swapQuoteFetchingAtom(),
                  );
                  set(swapQuoteFetchingAtom(), false);
                  if (shouldScheduleAutoRefresh) {
                    this.scheduleQuoteAutoRefresh.call(set, event);
                  }
                }
              }
            }
          }
          break;
        }
        case 'done': {
          const shouldScheduleAutoRefresh = get(swapQuoteFetchingAtom());
          this.reconcileManualSelectQuoteProviders.call(set);
          if (
            quoteActionLock.hasMultiplierMismatch &&
            !isSwapQuoteActionable(get(swapQuoteCurrentSelectAtom()))
          ) {
            this.requireManualQuoteRefresh.call(set);
          } else {
            set(swapQuoteEventCompletedAtom(), true);
            set(swapQuoteActionLockAtom(), (v) => ({
              ...v,
              actionLock: false,
            }));
            set(swapQuoteFetchingAtom(), false);
            this.closeQuoteEvent(event.quoteRequestId);
            this.settleQuoteRefresh.call(set, event, shouldScheduleAutoRefresh);
          }
          void this.refreshQuotedTokenPrices.call(set, event);
          break;
        }
        case 'error': {
          const shouldScheduleAutoRefresh = get(swapQuoteFetchingAtom());
          this.reconcileManualSelectQuoteProviders.call(set);
          set(swapQuoteEventTotalCountAtom(), (current) =>
            current.interrupted ? current : { ...current, interrupted: true },
          );
          set(swapQuoteEventCompletedAtom(), true);
          set(swapQuoteFetchingAtom(), false);
          set(swapQuoteActionLockAtom(), (v) => ({ ...v, actionLock: false }));
          this.closeQuoteEvent(event.quoteRequestId);
          this.settleQuoteRefresh.call(set, event, shouldScheduleAutoRefresh);
          void this.refreshQuotedTokenPrices.call(set, event);
          break;
        }
        case 'close': {
          const shouldScheduleAutoRefresh = get(swapQuoteFetchingAtom());
          set(swapQuoteEventTotalCountAtom(), (current) =>
            current.interrupted ? current : { ...current, interrupted: true },
          );
          set(swapQuoteEventCompletedAtom(), true);
          set(swapQuoteFetchingAtom(), false);
          set(swapQuoteActionLockAtom(), (v) => ({ ...v, actionLock: false }));
          this.settleQuoteRefresh.call(set, event, shouldScheduleAutoRefresh);
          void this.refreshQuotedTokenPrices.call(set, event);
          break;
        }
        default:
      }
    },
  );

  runQuoteEvent = contextAtomMethod(
    async (
      get,
      set,
      fromToken: ISwapToken,
      toToken: ISwapToken,
      slippagePercentage: number,
      autoSlippage?: boolean,
      address?: string,
      accountId?: string,
      blockNumber?: number,
      kind?: ESwapQuoteKind,
      fromTokenAmount?: string,
      toTokenAmount?: string,
      receivingAddress?: string,
      incognito?: boolean,
      quoteRequestId?: string,
      protocolOverride?: ESwapTabSwitchType,
      source?: ESwapQuoteSource,
    ) => {
      const shouldRefreshQuote = get(swapShouldRefreshQuoteAtom());
      const protocol = protocolOverride ?? get(swapTypeSwitchAtom());
      const { swapIncognitoMode } = await settingsAtom.get();
      const incognitoEnabled =
        protocol === ESwapTabSwitchType.LIMIT ||
        protocol === ESwapTabSwitchType.STOCK
          ? false
          : (incognito ?? swapIncognitoMode);
      if (get(swapQuoteActionLockAtom()).quoteRequestId === quoteRequestId) {
        set(swapQuoteActionLockAtom(), (value) => ({
          ...value,
          incognito: incognitoEnabled,
        }));
      }
      const isActiveQuoteRequest = () => {
        const activeQuoteRequest = get(swapQuoteActionLockAtom());
        return (
          activeQuoteRequest.actionLock &&
          activeQuoteRequest.quoteRequestId === quoteRequestId
        );
      };
      const limitPartiallyFillableObj = get(swapLimitPartiallyFillAtom());
      const limitPartiallyFillable = limitPartiallyFillableObj.value;
      const expirationTime = get(swapLimitExpirationTimeAtom());
      if (!isActiveQuoteRequest()) {
        return;
      }
      if (shouldRefreshQuote) {
        this.cleanQuoteInterval.call(set);
        if (isActiveQuoteRequest()) {
          set(swapQuoteActionLockAtom(), (value) => ({
            ...value,
            actionLock: false,
          }));
        }
        return;
      }
      const handleQuoteRequestFailure = () => {
        if (isActiveQuoteRequest()) {
          this.requireManualQuoteRefresh.call(set, quoteRequestId);
        }
      };
      try {
        await backgroundApiProxy.serviceSwap.closeApproving();
      } catch {
        handleQuoteRequestFailure();
        return;
      }
      if (!isActiveQuoteRequest()) {
        return;
      }
      set(swapQuoteEventErrorAtom(), undefined);
      set(swapQuoteFetchingAtom(), true);
      set(swapQuoteEventCompletedAtom(), false);
      const limitUserMarketPrice = get(swapLimitPriceUseRateAtom());
      const userMarketPriceRate =
        get(swapQuoteActionLockAtom()).scaledLimitPriceKey &&
        fromTokenAmount &&
        toTokenAmount
          ? getSwapLimitRateFromRawAmounts({
              fromTokenAmount,
              toTokenAmount,
            })
          : getSelectedPairLimitPriceRate({
              protocol,
              limitPriceUseRate: limitUserMarketPrice,
              fromToken,
              toToken,
            });
      try {
        await backgroundApiProxy.serviceSwap.fetchQuotesEvents({
          source,
          fromToken,
          toToken,
          fromTokenAmount,
          userAddress: address,
          slippagePercentage,
          autoSlippage,
          blockNumber,
          accountId,
          kind,
          toTokenAmount,
          protocol,
          receivingAddress,
          incognito: incognitoEnabled,
          userMarketPriceRate,
          quoteRequestId,
          ...(protocol === ESwapTabSwitchType.LIMIT
            ? {
                expirationTime: Number(expirationTime.value),
                limitPartiallyFillable,
              }
            : {}),
        });
        // The background call resolves after the transport is registered.
        // Give it the full stream timeout independently of setup latency.
        if (isActiveQuoteRequest() && !get(swapQuoteEventCompletedAtom())) {
          set(swapQuoteActionLockAtom(), (lock) => ({
            ...lock,
            streamStartedAt: Date.now(),
          }));
        }
      } catch {
        handleQuoteRequestFailure();
      }
    },
  );

  requireManualQuoteRefresh = contextAtomMethod(
    (
      get,
      set,
      expectedQuoteRequestId?: string,
      timeout?: { elapsedMs: number; streamStartedAt?: number },
    ) => {
      const { quoteRequestId, actionLock, streamStartedAt } = get(
        swapQuoteActionLockAtom(),
      );
      if (expectedQuoteRequestId !== undefined) {
        if (
          !actionLock ||
          expectedQuoteRequestId !== quoteRequestId ||
          (timeout && timeout.streamStartedAt !== streamStartedAt) ||
          get(swapQuoteEventCompletedAtom())
        ) {
          return;
        }
        this.clearUnconfirmedQuotes.call(set);
        // A timeout closes the stream but cannot confirm a partial provider limit.
        set(swapQuoteEventTotalCountAtom(), (event) => ({
          ...event,
          interrupted: true,
        }));
      }
      this.cleanQuoteInterval.call(set);
      this.closeQuoteEvent(quoteRequestId);
      set(swapQuoteEventCompletedAtom(), true);
      set(swapQuoteFetchingAtom(), false);
      set(swapShouldRefreshQuoteAtom(), true);
      set(swapQuoteActionLockAtom(), (value) => ({
        ...value,
        actionLock: false,
      }));
      if (expectedQuoteRequestId !== undefined && timeout) {
        defaultLogger.swap.swapQuote.swapQuoteTimeout({
          elapsedMs: timeout.elapsedMs,
          preparing: streamStartedAt === undefined,
          receivedCount: get(swapQuoteCurrentEventReceivedCountAtom()),
          totalReceived:
            get(swapQuoteEventTotalCountAtom()).totalQuoteCountReceived ===
            true,
        });
      }
    },
  );

  resetQuoteAction = contextAtomMethod(async (get, set, invalidate = false) => {
    const fromToken = get(swapSelectFromTokenAtom());
    const toToken = get(swapSelectToTokenAtom());
    const fromTokenAmount = get(swapFromTokenAmountAtom());
    const toTokenAmount = get(swapToTokenAmountAtom());
    const swapTypeSwitch = get(swapTypeSwitchAtom());
    this.closeQuoteEvent(get(swapQuoteActionLockAtom()).quoteRequestId);
    set(swapQuoteFetchingAtom(), false);
    set(swapQuoteEventErrorAtom(), undefined);
    set(swapQuoteCurrentEventProviderKeysAtom(), []);
    set(swapQuoteCurrentEventReceivedCountAtom(), 0);
    set(swapQuoteEventCompletedAtom(), false);
    set(swapQuoteEventTotalCountAtom(), {
      count: 0,
    });
    set(swapQuoteListAtom(), []);
    set(swapManualSelectQuoteProvidersAtom(), undefined);
    set(rateDifferenceAtom(), undefined);
    const invalidateProRequest =
      isSwapProModeActive(swapTypeSwitch, platformEnv.isNative) &&
      get(swapProTradeTypeAtom()) === ESwapProTradeType.MARKET;
    set(swapQuoteActionLockAtom(), (v) => ({
      ...v,
      actionLock: false,
      manualRefresh: false,
      hasMultiplierMismatch: false,
      multiplierMismatch: undefined,
      ...(invalidateProRequest || invalidate
        ? { quoteRequestId: undefined }
        : {}),
    }));
    const currentAlerts = get(swapAlertsAtom());
    if (swapTypeSwitch === ESwapTabSwitchType.STOCK) {
      set(swapAlertsAtom(), {
        quoteId: '',
        states: currentAlerts.states.filter(
          (item) => item.isAccountNetworkUnsupported,
        ),
      });
    } else if (currentAlerts.states.some((item) => item.inputShowError)) {
      set(swapAlertsAtom(), {
        ...currentAlerts,
        states: currentAlerts.states.filter((item) => !item.inputShowError),
      });
    }
    if (!fromToken) {
      set(swapFromTokenAmountAtom(), { value: '', isInput: false });
    }
    if (!toToken) {
      set(swapToTokenAmountAtom(), { value: '', isInput: false });
    }
    if (!fromTokenAmount.value && fromTokenAmount.isInput) {
      set(swapToTokenAmountAtom(), { value: '', isInput: false });
    } else if (!toTokenAmount.value && toTokenAmount.isInput) {
      set(swapFromTokenAmountAtom(), { value: '', isInput: false });
    }
  });

  invalidateSourceAccountQuote = contextAtomMethod((_get, set) => {
    this.cleanQuoteInterval.call(set);
    return this.resetQuoteAction.call(set, true);
  });

  resumeQuoteAction = contextAtomMethod(
    async (
      get,
      set,
      {
        slippageItem,
        address,
        accountId,
        kind,
        receivingAddress,
        pausedQuoteRequestId,
        incognito,
      }: {
        slippageItem: { key: ESwapSlippageSegmentKey; value: number };
        address?: string;
        accountId?: string;
        kind: ESwapQuoteKind;
        receivingAddress?: string;
        pausedQuoteRequestId?: string;
        incognito?: boolean;
      },
    ) => {
      const request = get(swapQuoteActionLockAtom());
      const selectedType = get(swapTypeSwitchAtom());
      if (selectedType === ESwapTabSwitchType.TWAP) {
        return;
      }
      const proTradeType = get(swapProTradeTypeAtom());
      const isNativeProMarket =
        isSwapProModeActive(selectedType, platformEnv.isNative) &&
        proTradeType === ESwapProTradeType.MARKET;
      const type = isNativeProMarket ? ESwapTabSwitchType.SWAP : selectedType;
      let fromToken = get(swapSelectFromTokenAtom());
      let toToken = get(swapSelectToTokenAtom());
      if (
        isNativeProMarket ||
        (isSwapProModeActive(type, platformEnv.isNative) &&
          proTradeType === ESwapProTradeType.LIMIT)
      ) {
        const isBuy = get(swapProDirectionAtom()) === ESwapDirection.BUY;
        fromToken = get(
          isBuy ? swapProUseSelectBuyTokenAtom() : swapProSelectTokenAtom(),
        );
        toToken = get(
          isBuy ? swapProSelectTokenAtom() : swapProSellToTokenAtom(),
        );
      }
      if (
        isNativeProMarket &&
        (!fromToken || !toToken || fromToken.networkId !== toToken.networkId)
      ) {
        this.cleanQuoteInterval.call(set);
        await this.resetQuoteAction.call(set);
        return;
      }
      const fromInput = isNativeProMarket
        ? get(swapProInputAmountStateAtom())
        : get(swapFromTokenAmountAtom());
      const fromAmount = fromInput.value;
      const toAmount = get(swapToTokenAmountAtom()).value;
      const effectiveIncognito =
        isNativeProMarket ||
        type === ESwapTabSwitchType.STOCK ||
        type === ESwapTabSwitchType.LIMIT
          ? false
          : incognito;
      const isSameInput =
        Boolean(request.quoteRequestId) &&
        (request.incognito === undefined ||
          request.incognito === effectiveIncognito) &&
        isSwapQuoteRequestForCurrentInput({
          currentAccountId: accountId,
          currentAddress: address,
          currentReceivingAddress: receivingAddress,
          currentSwapType: type,
          fromAmount,
          fromToken,
          quoteKind: kind,
          quoteRequest: request,
          toAmount,
          toToken,
        }) &&
        (!request.slippageItem ||
          (request.slippageItem.key === slippageItem.key &&
            (slippageItem.key !== ESwapSlippageSegmentKey.CUSTOM ||
              request.slippageItem.value === slippageItem.value)));
      // An input effect or another visibility callback may already have resumed.
      if (
        isSameInput &&
        (request.actionLock ||
          get(swapQuoteAutoRefreshTimerAtom()) !== undefined ||
          (pausedQuoteRequestId !== undefined &&
            pausedQuoteRequestId !== request.quoteRequestId))
      ) {
        return;
      }
      if (isSameInput) {
        const quoteError = get(swapQuoteEventErrorAtom());
        if (quoteError?.isStock && quoteError.isMarketOpen === false) {
          return;
        }
        if (get(swapShouldRefreshQuoteAtom())) {
          this.requireManualQuoteRefresh.call(set);
          return;
        }
      }
      const preserveRefreshBudget =
        isSameInput &&
        (isSwapOrBridgeQuoteType(type) || type === ESwapTabSwitchType.STOCK);
      await this.quoteAction.call(
        set,
        slippageItem,
        address,
        accountId,
        undefined,
        preserveRefreshBudget,
        kind,
        undefined,
        receivingAddress,
        effectiveIncognito,
        (preserveRefreshBudget || isNativeProMarket) && fromToken && toToken
          ? {
              type,
              fromToken,
              toToken,
              fromTokenAmount: fromAmount,
              toTokenAmount: toAmount,
              maxAmountSnapshot: fromInput.maxAmountSnapshot,
              source: isNativeProMarket
                ? ESwapQuoteSource.MARKET
                : request.source,
            }
          : undefined,
      );
    },
  );

  replayDeferredQuote = contextAtomMethod(
    (
      get,
      set,
      {
        address,
        accountId,
        receivingAddress,
      }: {
        address?: string;
        accountId?: string;
        receivingAddress?: string;
      },
    ) => {
      const deferred = get(swapDeferredQuoteAtom());
      if (
        !deferred ||
        get(swapSelectedTokenMultiplierStatusAtom()) !== 'ready'
      ) {
        return false;
      }
      set(swapDeferredQuoteAtom(), undefined);
      const fromToken = get(swapSelectFromTokenAtom());
      const toToken = get(swapSelectToTokenAtom());
      const fromInput = get(swapFromTokenAmountAtom());
      const currentAmount =
        deferred.kind === ESwapQuoteKind.BUY
          ? get(swapToTokenAmountAtom()).value
          : fromInput.value;
      if (
        deferred.type !== get(swapTypeSwitchAtom()) ||
        deferred.address !== address ||
        deferred.accountId !== accountId ||
        deferred.receivingAddress !== receivingAddress ||
        !equalTokenNoCaseSensitive({
          token1: deferred.fromToken,
          token2: fromToken,
        }) ||
        !equalTokenNoCaseSensitive({
          token1: deferred.toToken,
          token2: toToken,
        }) ||
        !isSameSwapQuoteAmountValue({
          currentAmount,
          requestAmount: deferred.amount,
        }) ||
        deferred.maxAmountSnapshot !== fromInput.maxAmountSnapshot ||
        // An automatic refresh carries a snapshot of the previous request.
        (deferred.usesQuoteSnapshot &&
          (deferred.fromToken.decimals !== fromToken?.decimals ||
            deferred.toToken.decimals !== toToken?.decimals ||
            !isSwapReviewMultiplierCurrent(deferred.fromToken, fromToken) ||
            !isSwapReviewMultiplierCurrent(deferred.toToken, toToken)))
      ) {
        return false;
      }
      void this.quoteAction.call(set, ...deferred.args);
      return true;
    },
  );

  quoteAction = contextAtomMethod(
    async (get, set, ...args: ISwapQuoteActionArgs) => {
      if (get(swapMarketPairBlockedAtom())) return;
      const [
        slippageItem,
        address,
        accountId,
        blockNumber,
        isAutomaticRefresh,
        kind,
        reQuote,
        receivingAddress,
        incognito,
        quoteOverride,
      ] = args;
      let fromToken =
        quoteOverride?.fromToken ?? get(swapSelectFromTokenAtom());
      let toToken = quoteOverride?.toToken ?? get(swapSelectToTokenAtom());
      const fromTokenAmount: ISwapTokenAmountState = quoteOverride
        ? {
            value: quoteOverride.fromTokenAmount,
            isInput: true,
            maxAmountSnapshot: quoteOverride.maxAmountSnapshot,
          }
        : get(swapFromTokenAmountAtom());
      const swapTabSwitchType =
        quoteOverride?.type ?? get(swapTypeSwitchAtom());
      const toTokenAmount = quoteOverride
        ? { value: quoteOverride.toTokenAmount ?? '', isInput: false }
        : get(swapToTokenAmountAtom());
      const swapProTradeType = get(swapProTradeTypeAtom());
      const swapProDirection = get(swapProDirectionAtom());
      if (swapTabSwitchType === ESwapTabSwitchType.TWAP) {
        // The TWAP tab owns its own `/swap/v1/quote` lifecycle.
        return;
      }
      if (
        !quoteOverride &&
        isSwapProModeActive(swapTabSwitchType, platformEnv.isNative) &&
        swapProTradeType === ESwapProTradeType.MARKET
      ) {
        // The native Pro Market panel owns its quote lifecycle.
        return;
      }
      if (
        !quoteOverride &&
        swapProTradeType === ESwapProTradeType.LIMIT &&
        isSwapProModeActive(swapTabSwitchType, platformEnv.isNative)
      ) {
        if (swapProDirection === ESwapDirection.BUY) {
          fromToken = get(swapProUseSelectBuyTokenAtom());
          toToken = get(swapProSelectTokenAtom());
        } else {
          fromToken = get(swapProSelectTokenAtom());
          toToken = get(swapProSellToTokenAtom());
        }
      }
      const fromTokenAmountNumber = Number(fromTokenAmount.value);
      const toTokenAmountNumber = Number(toTokenAmount.value);
      let quoteKind = kind;
      if (reQuote) {
        const lockedQuoteKind = get(swapQuoteActionLockAtom()).kind;
        if (lockedQuoteKind) {
          quoteKind = lockedQuoteKind;
        } else if (
          kind === ESwapQuoteKind.SELL &&
          !Number.isNaN(toTokenAmountNumber) &&
          toTokenAmountNumber > 0 &&
          (fromTokenAmountNumber === 0 || Number.isNaN(fromTokenAmountNumber))
        ) {
          quoteKind = ESwapQuoteKind.BUY;
        } else if (
          kind === ESwapQuoteKind.BUY &&
          !Number.isNaN(fromTokenAmountNumber) &&
          fromTokenAmountNumber > 0 &&
          (toTokenAmountNumber === 0 || Number.isNaN(toTokenAmountNumber))
        ) {
          quoteKind = ESwapQuoteKind.SELL;
        }
      }
      const hasValidQuoteInput =
        fromToken &&
        toToken &&
        ((quoteKind === ESwapQuoteKind.SELL &&
          !Number.isNaN(fromTokenAmountNumber) &&
          fromTokenAmountNumber > 0) ||
          (quoteKind === ESwapQuoteKind.BUY &&
            !Number.isNaN(toTokenAmountNumber) &&
            toTokenAmountNumber > 0));
      const hasXmrQuoteAddresses = hasRequiredXmrQuoteAddresses({
        swapType: swapTabSwitchType,
        fromNetworkId: fromToken?.networkId,
        toNetworkId: toToken?.networkId,
        fromAccountId: accountId,
        fromAddress: address,
        toAddress: receivingAddress,
      });

      if (
        isSwapOrBridgeQuoteType(swapTabSwitchType) &&
        quoteOverride?.source !== ESwapQuoteSource.MARKET
      ) {
        if (
          hasXmrQuoteAddresses &&
          get(swapSelectedTokenMultiplierStatusAtom()) !== 'ready'
        ) {
          // A timer for the previous quote cannot replace a newer input or
          // an explicit Refresh tap while Wallet is verifying the pair.
          if (!isAutomaticRefresh || !get(swapDeferredQuoteAtom())) {
            set(
              swapDeferredQuoteAtom(),
              hasValidQuoteInput && fromToken && toToken && quoteKind
                ? {
                    args,
                    type: swapTabSwitchType,
                    fromToken,
                    toToken,
                    kind: quoteKind,
                    address,
                    accountId,
                    receivingAddress,
                    amount:
                      quoteKind === ESwapQuoteKind.BUY
                        ? toTokenAmount.value
                        : fromTokenAmount.value,
                    maxAmountSnapshot: fromTokenAmount.maxAmountSnapshot,
                    usesQuoteSnapshot: Boolean(quoteOverride),
                  }
                : undefined,
            );
          }
          return;
        }
        set(swapDeferredQuoteAtom(), undefined);
      }
      if (isAutomaticRefresh) {
        if (get(swapShouldRefreshQuoteAtom())) {
          return;
        }
        const refresh = resolveSwapQuoteRefreshAction({
          automaticRefreshCount: get(swapQuoteIntervalCountAtom()),
          maxAutomaticRefreshCount: swapQuoteIntervalMaxCount,
        });
        if (refresh.action === ESwapQuoteRefreshAction.RequireManualRefresh) {
          this.requireManualQuoteRefresh.call(set);
          return;
        }
        set(swapQuoteIntervalCountAtom(), refresh.nextAutomaticRefreshCount);
      } else {
        set(swapQuoteIntervalCountAtom(), 0);
      }
      set(swapQuoteEventErrorAtom(), undefined);
      this.cleanQuoteInterval.call(set);
      this.closeQuoteEvent(get(swapQuoteActionLockAtom()).quoteRequestId);
      set(swapQuoteCurrentEventProviderKeysAtom(), []);
      set(swapQuoteCurrentEventReceivedCountAtom(), 0);
      set(swapQuoteEventCompletedAtom(), false);
      set(swapQuoteEventTotalCountAtom(), { count: 0 });
      set(swapBuildTxFetchingAtom(), false);
      set(swapShouldRefreshQuoteAtom(), false);

      if (
        !hasValidQuoteInput ||
        !fromToken ||
        !toToken ||
        !hasXmrQuoteAddresses
      ) {
        void this.resetQuoteAction.call(set);
        return;
      }
      if (
        swapTabSwitchType !== ESwapTabSwitchType.PRIVATE_SEND &&
        [fromToken, toToken].some(tokenRebaseUtils.needsBalanceMultiplierLookup)
      ) {
        void this.resetQuoteAction.call(set);
        return;
      }
      if (
        swapTabSwitchType === ESwapTabSwitchType.STOCK &&
        !isStockExecutionTokensReady({
          currentSyncId: get(swapStockExecutionTokenSyncIdAtom()),
          executionTokens: get(swapStockExecutionTokensAtom()),
          fromToken,
          toToken,
        })
      ) {
        void this.resetQuoteAction.call(set);
        return;
      }

      const maxSnapshot = fromTokenAmount.maxAmountSnapshot;
      if (
        maxSnapshot &&
        !isSwapMaxAmountCurrent({
          snapshot: maxSnapshot,
          displayAmount: fromTokenAmount.value,
          token: fromToken,
          accountId,
          accountAddress: address,
        })
      ) {
        if (
          get(swapProInputAmountStateAtom()).maxAmountSnapshot === maxSnapshot
        ) {
          set(swapProInputAmountStateAtom(), { value: '', isInput: true });
        }
        if (get(swapFromTokenAmountAtom()).maxAmountSnapshot === maxSnapshot) {
          set(swapFromTokenAmountAtom(), { value: '', isInput: true });
        }
        void this.resetQuoteAction.call(set);
        return;
      }
      const scaledLimitPrice =
        swapTabSwitchType === ESwapTabSwitchType.LIMIT
          ? getScaledSwapLimitPrice(
              get(swapLimitPriceUseRateAtom()),
              fromToken,
              toToken,
            )
          : undefined;
      const scaledLimitAmounts =
        scaledLimitPrice && quoteKind
          ? getScaledSwapLimitAmounts({
              fromToken,
              toToken,
              kind: quoteKind,
              input:
                quoteKind === ESwapQuoteKind.BUY
                  ? toTokenAmount.value
                  : fromTokenAmount.value,
              price: scaledLimitPrice,
              maxRawAmount: maxSnapshot?.rawAmount,
            })
          : undefined;
      if (
        scaledLimitPrice &&
        (!scaledLimitAmounts ||
          !new BigNumber(scaledLimitAmounts.fromTokenAmount).gt(0) ||
          !new BigNumber(scaledLimitAmounts.toTokenAmount).gt(0))
      ) {
        void this.resetQuoteAction.call(set);
        return;
      }
      const rawFromTokenAmount =
        scaledLimitAmounts?.fromTokenAmount ??
        quoteOverride?.rawAmounts?.fromTokenAmount ??
        maxSnapshot?.rawAmount ??
        (swapTabSwitchType === ESwapTabSwitchType.PRIVATE_SEND
          ? fromTokenAmount.value
          : getSwapRawInputAmount(fromTokenAmount.value, fromToken, 'down'));
      const rawToTokenAmount =
        scaledLimitAmounts?.toTokenAmount ??
        quoteOverride?.rawAmounts?.toTokenAmount ??
        (swapTabSwitchType === ESwapTabSwitchType.PRIVATE_SEND
          ? toTokenAmount.value
          : getSwapRawInputAmount(toTokenAmount.value, toToken, 'up'));
      const rawInputAmount =
        quoteKind === ESwapQuoteKind.BUY
          ? rawToTokenAmount
          : rawFromTokenAmount;
      const rawInputAmountBN = new BigNumber(rawInputAmount ?? '');
      if (
        rawFromTokenAmount === undefined ||
        rawToTokenAmount === undefined ||
        !rawInputAmountBN.isFinite() ||
        !rawInputAmountBN.gt(0)
      ) {
        void this.resetQuoteAction.call(set);
        return;
      }

      // check limit zero
      const quoteRequestId = generateUUID();
      set(swapQuoteActionLockAtom(), (v) => ({
        ...v,
        type: swapTabSwitchType,
        source: quoteOverride?.source,
        actionLock: true,
        fromToken,
        toToken,
        fromTokenAmount: fromTokenAmount.value,
        toTokenAmount: toTokenAmount.value,
        rawFromTokenAmount,
        rawToTokenAmount,
        scaledLimitPriceKey: getSwapLimitPriceKey(scaledLimitPrice),
        maxAmountSnapshot: maxSnapshot,
        kind: quoteKind,
        accountId,
        address,
        receivingAddress,
        quoteRequestId,
        streamStartedAt: undefined,
        manualRefresh: quoteOverride?.manualRefresh ?? false,
        hasMultiplierMismatch: false,
        multiplierMismatch: undefined,
        slippageItem: { ...slippageItem },
        incognito,
      }));
      void this.runQuoteEvent.call(
        set,
        fromToken,
        toToken,
        slippageItem.value,
        slippageItem.key === ESwapSlippageSegmentKey.AUTO,
        address,
        accountId,
        blockNumber,
        quoteKind,
        rawFromTokenAmount,
        rawToTokenAmount,
        receivingAddress,
        incognito,
        quoteRequestId,
        swapTabSwitchType,
        quoteOverride?.source,
      );
    },
  );

  quoteSpeedAction = contextAtomMethod(
    async (
      get,
      set,
      slippageItem: { key: ESwapSlippageSegmentKey; value: number },
      address?: string,
      accountId?: string,
      receivingAddress?: string,
      trigger?: 'manual-refresh' | 'multiplier-change',
    ) => {
      const [fromAtom, toAtom] = getSwapProMarketTokenAtoms(
        get(swapProDirectionAtom()),
      );
      const fromInput = get(swapProInputAmountStateAtom());
      const fromToken = get(fromAtom);
      const toToken = get(toAtom);
      if (!fromToken || !toToken || fromToken.networkId !== toToken.networkId) {
        void this.resetQuoteAction.call(set);
        return;
      }
      const request = get(swapQuoteActionLockAtom());
      if (
        trigger === 'multiplier-change' &&
        request.source === ESwapQuoteSource.MARKET &&
        request.quoteRequestId &&
        request.maxAmountSnapshot === fromInput.maxAmountSnapshot &&
        request.slippageItem?.key === slippageItem.key &&
        (slippageItem.key !== ESwapSlippageSegmentKey.CUSTOM ||
          request.slippageItem.value === slippageItem.value) &&
        isSwapQuoteRequestForCurrentInput({
          currentAccountId: accountId,
          currentAddress: address,
          currentReceivingAddress: receivingAddress,
          currentSwapType: ESwapTabSwitchType.SWAP,
          fromAmount: fromInput.value,
          fromToken,
          quoteKind: ESwapQuoteKind.SELL,
          quoteRequest: request,
          toAmount: '',
          toToken,
        })
      ) {
        // A retry can start the quote before React observes the new metadata.
        return;
      }
      void this.quoteAction.call(
        set,
        slippageItem,
        address,
        accountId,
        undefined,
        undefined,
        ESwapQuoteKind.SELL,
        undefined,
        receivingAddress,
        false,
        {
          fromToken,
          toToken,
          fromTokenAmount: fromInput.value,
          maxAmountSnapshot: fromInput.maxAmountSnapshot,
          source: ESwapQuoteSource.MARKET,
          type: ESwapTabSwitchType.SWAP,
          manualRefresh: trigger === 'manual-refresh',
        },
      );
    },
  );

  retrySwapProMarketQuote = contextAtomMethod(
    async (
      get,
      set,
      {
        slippageItem,
        address,
        accountId,
        isActive,
      }: {
        slippageItem: { key: ESwapSlippageSegmentKey; value: number };
        address: string;
        accountId: string;
        isActive: () => boolean;
      },
    ) => {
      const direction = get(swapProDirectionAtom());
      const [fromAtom, toAtom] = getSwapProMarketTokenAtoms(direction);
      const fromToken = get(fromAtom);
      const toToken = get(toAtom);
      const input = get(swapProInputAmountStateAtom());
      const failedRequest = get(swapQuoteActionLockAtom());
      const initialLookupFailed = get(
        swapProReceiveMultiplierLookupFailedAtom(),
      );
      const requestToRetry = initialLookupFailed
        ? {
            ...failedRequest,
            source: ESwapQuoteSource.MARKET,
            type: ESwapTabSwitchType.SWAP,
            address,
            receivingAddress: address,
            accountId,
            fromToken,
            toToken,
            fromTokenAmount: input.value,
            kind: ESwapQuoteKind.SELL,
          }
        : failedRequest;
      const requestMatchesInput = () =>
        isSwapQuoteRequestForCurrentInput({
          currentAccountId: accountId,
          currentAddress: address,
          currentReceivingAddress: address,
          currentSwapType: ESwapTabSwitchType.SWAP,
          fromAmount: get(swapProInputAmountStateAtom()).value,
          fromToken: get(fromAtom),
          quoteKind: ESwapQuoteKind.SELL,
          quoteRequest: requestToRetry,
          toAmount: '',
          toToken: get(toAtom),
        });
      const isProMarket = () =>
        isSwapProModeActive(get(swapTypeSwitchAtom()), platformEnv.isNative) &&
        get(swapProTradeTypeAtom()) === ESwapProTradeType.MARKET;
      if (
        !isProMarket() ||
        !isActive() ||
        (!initialLookupFailed &&
          (!get(swapShouldRefreshQuoteAtom()) ||
            failedRequest.source !== ESwapQuoteSource.MARKET)) ||
        failedRequest.actionLock ||
        !fromToken ||
        !toToken ||
        fromToken.networkId !== toToken.networkId ||
        (initialLookupFailed &&
          !new BigNumber(
            getSwapRawInputAmount(input.value, fromToken, 'down') ?? '',
          ).gt(0)) ||
        !requestMatchesInput()
      ) {
        return;
      }

      const preparationId = generateUUID();
      this.invalidateSwapProReceiveDetails.call(set);
      void this.resetQuoteAction.call(set);
      set(swapQuoteActionLockAtom(), {
        ...requestToRetry,
        quoteRequestId: preparationId,
        streamStartedAt: undefined,
        actionLock: true,
        manualRefresh: true,
      });
      set(swapQuoteFetchingAtom(), true);
      const balanceRequestId = this.beginSwapProTokenBalanceRequest.call(set);

      const fetchDetail = async (token: ISwapToken, isPayToken: boolean) => {
        const contractAddress = await getSwapTokenBalanceContractAddress(token);
        const details =
          await backgroundApiProxy.serviceSwap.fetchSwapTokenDetails({
            networkId: token.networkId,
            contractAddress,
            currency: USD_CURRENCY_ID,
            requireFreshBalanceMultiplier:
              tokenRebaseUtils.isScalingBalanceMultiplier(
                token.balanceMultiplier,
              ),
            ...(isPayToken ? { accountAddress: address, accountId } : {}),
          });
        const detail = details?.find(
          (item) =>
            item.decimals === token.decimals &&
            equalTokenNoCaseSensitive({
              token1: item,
              token2: { networkId: token.networkId, contractAddress },
            }),
        );
        if (
          detail &&
          (tokenRebaseUtils.isValidBalanceMultiplier(
            detail.balanceMultiplier,
          ) ||
            (detail.balanceMultiplier === undefined &&
              !tokenRebaseUtils.isScalingBalanceMultiplier(
                token.balanceMultiplier,
              ) &&
              (token.isNative ||
                !tokenRebaseUtils.supportsBalanceMultiplierLookup(token))))
        ) {
          return detail;
        }
      };
      try {
        const [fromDetail, toDetail] = await Promise.all([
          fetchDetail(fromToken, true),
          fetchDetail(toToken, false),
        ]);
        const currentFrom = get(fromAtom);
        const currentTo = get(toAtom);
        if (
          !fromDetail ||
          !toDetail ||
          !this.isSwapProTokenBalanceRequestLatest.call(
            set,
            balanceRequestId,
          ) ||
          get(swapQuoteActionLockAtom()).quoteRequestId !== preparationId ||
          !isActive() ||
          !isProMarket() ||
          get(swapProDirectionAtom()) !== direction ||
          get(swapProInputAmountStateAtom()) !== input ||
          !requestMatchesInput() ||
          !currentFrom ||
          !currentTo ||
          currentFrom.decimals !== fromToken.decimals ||
          currentTo.decimals !== toToken.decimals
        ) {
          return;
        }
        const fromUpdate = {
          balanceMultiplier: fromDetail.balanceMultiplier,
          ...(fromDetail.balanceParsed === undefined
            ? {}
            : {
                balanceParsed: fromDetail.balanceParsed,
                accountAddress: address,
              }),
        };
        const toUpdate = { balanceMultiplier: toDetail.balanceMultiplier };
        this.invalidateSwapProReceiveDetails.call(set);
        if (direction === ESwapDirection.BUY) {
          set(swapProUseSelectBuyTokenAtom(), (token) =>
            token ? { ...token, ...fromUpdate } : token,
          );
          set(swapProSelectTokenAtom(), { ...currentTo, ...toUpdate });
        } else {
          set(swapProSelectTokenAtom(), { ...currentFrom, ...fromUpdate });
          set(swapProSellToTokenAtom(), (token) =>
            token ? { ...token, ...toUpdate } : token,
          );
        }
        await this.quoteSpeedAction.call(
          set,
          slippageItem,
          address,
          accountId,
          address,
          'manual-refresh',
        );
      } catch {
        // Leave the same input available for another retry if metadata is unavailable.
      } finally {
        this.finishSwapProTokenBalanceRequest.call(set, balanceRequestId);
        if (get(swapQuoteActionLockAtom()).quoteRequestId === preparationId) {
          set(swapQuoteFetchingAtom(), false);
          set(swapQuoteEventCompletedAtom(), true);
          set(swapQuoteActionLockAtom(), (request) => ({
            ...request,
            actionLock: false,
          }));
        }
      }
    },
  );

  canPreviewSwapProMarketQuote = contextAtomMethod(
    (
      get,
      _set,
      quote: IFetchQuoteResult,
      address?: string,
      accountId?: string,
    ) => {
      const request = get(swapQuoteActionLockAtom());
      const [fromAtom, toAtom] = getSwapProMarketTokenAtoms(
        get(swapProDirectionAtom()),
      );
      return Boolean(
        address &&
        accountId &&
        !get(swapShouldRefreshQuoteAtom()) &&
        request.source === ESwapQuoteSource.MARKET &&
        quote === get(swapQuoteCurrentSelectAtom()) &&
        isSwapQuoteActionable(quote) &&
        quote.eventId &&
        quote.eventId === get(swapQuoteEventTotalCountAtom()).eventId &&
        hasSwapCurrentEventProvider(
          quote,
          get(swapQuoteCurrentEventProviderKeysAtom()),
        ) &&
        isSwapQuoteRequestForCurrentInput({
          currentAccountId: accountId,
          currentAddress: address,
          currentReceivingAddress: address,
          currentSwapType: ESwapTabSwitchType.SWAP,
          fromAmount: get(swapProInputAmountStateAtom()).value,
          fromToken: get(fromAtom),
          quoteKind: ESwapQuoteKind.SELL,
          quoteRequest: request,
          toAmount: '',
          toToken: get(toAtom),
        }),
      );
    },
  );

  readScaledSwapLimitReviewAmounts = contextAtomMethod(
    (
      get,
      _set,
      quote: IFetchQuoteResult,
      address?: string,
      accountId?: string,
      receivingAddress?: string,
    ) => {
      const request = get(swapQuoteActionLockAtom());
      if (
        get(swapTypeSwitchAtom()) !== ESwapTabSwitchType.LIMIT ||
        !request.scaledLimitPriceKey ||
        !request.rawFromTokenAmount ||
        !request.rawToTokenAmount ||
        !address ||
        !accountId ||
        get(swapShouldRefreshQuoteAtom()) ||
        quote !== get(swapQuoteCurrentSelectAtom()) ||
        !isSwapQuoteActionable(quote) ||
        !quote.eventId ||
        quote.eventId !== get(swapQuoteEventTotalCountAtom()).eventId ||
        !hasSwapCurrentEventProvider(
          quote,
          get(swapQuoteCurrentEventProviderKeysAtom()),
        )
      ) {
        return undefined;
      }
      const [fromAtom, toAtom] =
        get(swapProTradeTypeAtom()) === ESwapProTradeType.LIMIT
          ? getSwapProMarketTokenAtoms(get(swapProDirectionAtom()))
          : [swapSelectFromTokenAtom(), swapSelectToTokenAtom()];
      const fromToken = get(fromAtom);
      const toToken = get(toAtom);
      const fromInput = get(swapFromTokenAmountAtom());
      const toInput = get(swapToTokenAmountAtom());
      const kind =
        toInput.value && toInput.isInput
          ? ESwapQuoteKind.BUY
          : ESwapQuoteKind.SELL;
      if (
        request.scaledLimitPriceKey !==
          getSwapLimitPriceKey(
            getScaledSwapLimitPrice(
              get(swapLimitPriceUseRateAtom()),
              fromToken,
              toToken,
            ),
          ) ||
        request.fromToken?.decimals !== fromToken?.decimals ||
        request.toToken?.decimals !== toToken?.decimals ||
        quote.kind !== kind ||
        !isSwapQuoteRequestForCurrentInput({
          currentAccountId: accountId,
          currentAddress: address,
          currentReceivingAddress: receivingAddress,
          currentSwapType: ESwapTabSwitchType.LIMIT,
          fromAmount: fromInput.value,
          fromToken,
          quoteKind: kind,
          quoteRequest: request,
          toAmount: toInput.value,
          toToken,
        })
      ) {
        return undefined;
      }
      const isBuy = kind === ESwapQuoteKind.BUY;
      if (
        !new BigNumber((isBuy ? quote.toAmount : quote.fromAmount) ?? '').eq(
          isBuy ? request.rawToTokenAmount : request.rawFromTokenAmount,
        )
      ) {
        return undefined;
      }
      return {
        fromTokenAmount: request.rawFromTokenAmount,
        toTokenAmount: request.rawToTokenAmount,
      };
    },
  );

  cleanQuoteInterval = contextAtomMethod((get, set) => {
    const quoteAutoRefreshTimer = get(swapQuoteAutoRefreshTimerAtom());
    if (quoteAutoRefreshTimer !== undefined) {
      clearTimeout(quoteAutoRefreshTimer);
      set(swapQuoteAutoRefreshTimerAtom(), undefined);
    }
  });

  closeQuoteEvent = (quoteRequestId?: string) => {
    if (quoteRequestId) {
      void backgroundApiProxy.serviceSwap.cancelFetchQuoteEvents(
        quoteRequestId,
      );
    }
  };

  cleanLimitOrderMarketPriceInterval = () => {
    this.limitOrderMarketPriceRequestId += 1;
    if (this.limitOrderMarketPriceInterval) {
      clearInterval(this.limitOrderMarketPriceInterval);
      this.limitOrderMarketPriceInterval = undefined;
    }
  };

  // Marker only, no notice copy: the action button reads it and offers to
  // create the address itself (getSwapCreateAddressAction, OK-69130).
  checkAddressNeedCreate = (
    swapSupportAllNetworks: ISwapNetwork[],
    token: ISwapToken,
    addressInfo: ReturnType<typeof useSwapAddressInfo>,
    directionType: ESwapDirectionType,
  ) => {
    const networkId = addressInfo.networkId || token.networkId;
    const netInfo = swapSupportAllNetworks.find(
      (net) => net.networkId === networkId,
    );
    const walletId = addressInfo.accountInfo?.wallet?.id;
    const indexedAccountId = addressInfo.accountInfo?.indexedAccount?.id;
    const deriveType = addressInfo.deriveType;
    const account = {
      walletId,
      indexedAccountId,
      deriveType,
      networkId,
    };
    const key =
      networkId && walletId && (deriveType || indexedAccountId)
        ? [networkId, deriveType, walletId, indexedAccountId].join('-')
        : Math.random().toString();
    return {
      alertLevel: ESwapAlertLevel.INFO,
      action: {
        actionType: ESwapAlertActionType.CREATE_ADDRESS,
        directionType,
        actionData: {
          num: 0,
          key,
          networkName: netInfo?.name,
          account,
        } as ISwapAlertActionData,
      },
    } as ISwapAlertState;
  };

  checkAccountNetworkNotSupportedAlert = async ({
    addressInfo,
    activeNetworkId,
    directionType,
    message,
  }: {
    addressInfo?: ReturnType<typeof useSwapAddressInfo>;
    activeNetworkId: string;
    directionType: ESwapDirectionType;
    message?: string;
  }) => {
    if (!addressInfo) {
      return undefined;
    }

    const walletId = addressInfo.accountInfo?.wallet?.id;
    const accountId = addressInfo.accountInfo?.account?.id;
    const sourceAccount = addressInfo.activeAccount?.dbAccount;
    const activeAccountId = addressInfo.activeAccount?.account?.id;
    const isWatchingAccountNetworkUnsupported = Boolean(
      directionType === ESwapDirectionType.FROM &&
      addressInfo.isAddressInfoReady &&
      !addressInfo.address &&
      addressInfo.activeAccount?.ready &&
      accountUtils.isWatchingWallet({ walletId }) &&
      sourceAccount &&
      accountUtils.isWatchingAccount({ accountId: sourceAccount.id }) &&
      (!activeAccountId || activeAccountId === sourceAccount.id) &&
      !accountUtils.isAccountCompatibleWithNetwork({
        account: sourceAccount,
        networkId: activeNetworkId,
      }),
    );

    const accountNetworkNotSupported =
      isWatchingAccountNetworkUnsupported ||
      (await backgroundApiProxy.serviceAccount.checkAccountNetworkNotSupported({
        walletId,
        accountId,
        activeNetworkId,
      }));
    if (accountNetworkNotSupported) {
      let unsupportedMessage = message;
      if (!unsupportedMessage) {
        // eslint-disable-next-line onekey/no-app-locale-main-thread
        unsupportedMessage = appLocale.intl.formatMessage({
          id: ETranslations.swap_page_alert_account_does_not_support_swap,
        });
      }
      return {
        message: unsupportedMessage,
        alertLevel: ESwapAlertLevel.ERROR,
        isAccountNetworkUnsupported: true,
        accountNetworkUnsupportedContext: {
          accountId,
          walletId,
          networkId: activeNetworkId,
          directionType,
        },
      };
    }
    return undefined;
  };

  checkSwapWarning = contextAtomMethod(
    async (
      get,
      set,
      swapFromAddressInfo: ReturnType<typeof useSwapAddressInfo>,
      swapToAddressInfo: ReturnType<typeof useSwapAddressInfo>,
      options?: {
        allowNoConnectWallet?: boolean;
      },
    ) => {
      const warningRequestId = get(swapWarningRequestIdAtom()) + 1;
      set(swapWarningRequestIdAtom(), warningRequestId);
      const fromToken = get(swapSelectFromTokenAtom());
      const toToken = get(swapSelectToTokenAtom());
      const swapTypeSwitch = get(swapTypeSwitchAtom());
      const isLatestSwapWarningCheck = () =>
        get(swapWarningRequestIdAtom()) === warningRequestId &&
        get(swapTypeSwitchAtom()) === swapTypeSwitch &&
        isSameOptionalSwapToken({
          token1: get(swapSelectFromTokenAtom()),
          token2: fromToken,
        }) &&
        isSameOptionalSwapToken({
          token1: get(swapSelectToTokenAtom()),
          token2: toToken,
        });
      const networks = get(swapNetworks());
      const swapSupportAllNetworks = get(swapNetworksIncludeAllNetworkAtom());
      const quoteResult = get(swapQuoteCurrentSelectAtom());
      const quoteLoading =
        get(swapQuoteFetchingAtom()) || get(swapSilenceQuoteLoading());
      const quoteEventTotalCount = get(swapQuoteEventTotalCountAtom());
      const quoteEventCompleted = get(swapQuoteEventCompletedAtom());
      const quoteEventError = get(swapQuoteEventErrorAtom());
      const currentEventReceivedCount = get(
        swapQuoteCurrentEventReceivedCountAtom(),
      );
      const { swapIncognitoMode } = await settingsAtom.get();
      if (!isLatestSwapWarningCheck()) {
        return;
      }
      const quoteEventProgressTotalCount = getSwapQuoteEventProgressTotalCount({
        quoteEventTotalCount,
        maxQuoteCount:
          swapIncognitoMode &&
          swapTypeSwitch !== ESwapTabSwitchType.LIMIT &&
          swapTypeSwitch !== ESwapTabSwitchType.STOCK
            ? SWAP_INCOGNITO_QUOTE_PROVIDER_COUNT_CAP
            : undefined,
      });
      const quoteEventFetching = isSwapQuoteEventFetching({
        quoteEventTotalCount: quoteEventProgressTotalCount,
        currentEventReceivedCount,
        quoteEventCompleted,
      });
      const { isWaitingActionableQuote } = getSwapQuoteProgressState({
        quoteLoading,
        quoteEventFetching,
        quoteCurrentSelect: quoteResult,
        quoteEventTotalCount: quoteEventProgressTotalCount,
        quoteEventCompleted,
        quoteEventError,
      });
      const fromTokenAmount = get(swapFromTokenAmountAtom());
      const rawFromTokenInput = fromToken
        ? getSwapRawInputAmount(fromTokenAmount.value, fromToken, 'down')
        : undefined;
      let alertsRes: ISwapAlertState[] = [];
      const isCurrentQuoteResult = isQuoteResultSelectedTokenPair({
        quoteResult,
        fromToken,
        toToken,
      });
      const isCurrentQuoteEventError = isQuoteEventErrorSelectedTokenPair({
        quoteEventError,
        fromTokenAmount: rawFromTokenInput,
        fromToken,
        toToken,
      });
      if (
        quoteEventError &&
        (isCurrentQuoteResult || isCurrentQuoteEventError)
      ) {
        if (!quoteEventError.isStock) {
          alertsRes = [
            {
              message: quoteEventError.message,
              alertLevel: ESwapAlertLevel.ERROR,
            },
          ];
        }
      } else if (quoteEventError) {
        set(swapQuoteEventErrorAtom(), undefined);
      }
      const isLatestStockWarningCheck = () => {
        if (!isLatestSwapWarningCheck()) {
          return false;
        }
        if (swapTypeSwitch !== ESwapTabSwitchType.STOCK) {
          return true;
        }
        const latestFromToken = get(swapSelectFromTokenAtom());
        const latestToToken = get(swapSelectToTokenAtom());
        const latestFromTokenAmount = get(swapFromTokenAmountAtom());
        const latestSwapTypeSwitch = get(swapTypeSwitchAtom());
        const isLatestStockQuoteResult =
          !quoteResult ||
          (isQuoteResultSelectedTokenPair({
            quoteResult,
            fromToken: latestFromToken,
            toToken: latestToToken,
          }) &&
            isSameSwapQuoteAmountValue({
              currentAmount: latestFromToken
                ? getSwapRawInputAmount(
                    latestFromTokenAmount.value,
                    latestFromToken,
                    'down',
                  )
                : undefined,
              requestAmount: quoteResult.fromAmount,
            }));
        const isLatestStockQuoteEventError =
          !quoteEventError ||
          isQuoteEventErrorSelectedTokenPair({
            quoteEventError,
            fromTokenAmount: latestFromToken
              ? getSwapRawInputAmount(
                  latestFromTokenAmount.value,
                  latestFromToken,
                  'down',
                )
              : undefined,
            fromToken: latestFromToken,
            toToken: latestToToken,
          });
        return (
          latestSwapTypeSwitch === ESwapTabSwitchType.STOCK &&
          isLatestStockQuoteResult &&
          isLatestStockQuoteEventError
        );
      };
      let rateDifferenceRes: ISwapPreSwapData['rateDifference'];
      // current quote result  current token  not match
      // Keep the account/network warning stable while Stock rebuilds its quote
      // pair during a Buy/Sell switch. The next warning check owns removal.
      if (quoteResult && fromToken && toToken && !isCurrentQuoteResult) {
        const currentAlerts = get(swapAlertsAtom());
        const accountNetworkAlerts =
          swapTypeSwitch === ESwapTabSwitchType.STOCK
            ? currentAlerts.states.filter(
                (item) => item.isAccountNetworkUnsupported,
              )
            : [];
        set(swapAlertsAtom(), {
          states: [...alertsRes, ...accountNetworkAlerts],
          quoteId: '',
        });
        set(rateDifferenceAtom(), rateDifferenceRes);
        return;
      }

      if (
        !networks.length ||
        !swapFromAddressInfo.accountInfo?.ready ||
        isWaitingActionableQuote
      ) {
        if (alertsRes.length) {
          set(swapAlertsAtom(), {
            states: alertsRes,
            quoteId: '',
          });
        } else {
          const alerts = get(swapAlertsAtom());
          const currentAccountId = getSwapAccountNetworkWarningAccountId({
            accountInfo: swapFromAddressInfo.accountInfo,
            activeAccount: swapFromAddressInfo.activeAccount,
          });
          const currentWalletId =
            swapFromAddressInfo.accountInfo?.wallet?.id ??
            swapFromAddressInfo.activeAccount?.wallet?.id;
          const nextAlerts = removeSwapNoConnectWalletAlerts(
            alerts.states,
          ).filter((item) => {
            if (item.inputShowError) {
              return false;
            }
            if (swapTypeSwitch !== ESwapTabSwitchType.STOCK) {
              return true;
            }
            return (
              item.isAccountNetworkUnsupported &&
              isCurrentSwapAccountNetworkUnsupportedAlert({
                alert: item,
                accountId: currentAccountId,
                walletId: currentWalletId,
                networkId: fromToken?.networkId,
                directionType: ESwapDirectionType.FROM,
              })
            );
          });
          if (nextAlerts.length !== alerts.states.length) {
            set(swapAlertsAtom(), {
              states: nextAlerts,
              quoteId: alerts.quoteId,
            });
          }
        }
        return;
      }
      const hasFromAccountWallet = Boolean(
        swapFromAddressInfo.accountInfo?.wallet,
      );
      const hasFromAccount = Boolean(swapFromAddressInfo.accountInfo?.account);
      // check account
      if (
        !hasFromAccountWallet ||
        (!hasFromAccount && options?.allowNoConnectWallet)
      ) {
        if (!options?.allowNoConnectWallet) {
          const alerts = get(swapAlertsAtom());
          set(swapAlertsAtom(), {
            states: removeSwapNoConnectWalletAlerts(alerts.states),
            quoteId: alerts.quoteId,
          });
          return;
        }
        // Set noConnectWallet flag without showing alert message
        set(swapAlertsAtom(), {
          states: [...alertsRes, { noConnectWallet: true }],
          quoteId: quoteResult?.quoteId ?? '',
        });
        return;
      }
      if (!isLatestStockWarningCheck()) {
        return;
      }
      // eslint-disable-next-line onekey/no-app-locale-main-thread
      const notSupportSwapMessage = appLocale.intl.formatMessage({
        id: ETranslations.swap_page_alert_account_does_not_support_swap,
      });
      if (
        swapFromAddressInfo.isAddressInfoReady &&
        shouldShowSwapAccountUnsupportedAlert({
          hasFromToken: Boolean(fromToken),
          fromAddress: swapFromAddressInfo.address,
          walletId: swapFromAddressInfo.accountInfo?.wallet?.id,
          accountId: swapFromAddressInfo.accountInfo?.account?.id,
        })
      ) {
        alertsRes = [
          ...alertsRes,
          {
            message: notSupportSwapMessage,
            alertLevel: ESwapAlertLevel.ERROR,
            isAccountNetworkUnsupported: true,
            accountNetworkUnsupportedContext: {
              accountId: swapFromAddressInfo.accountInfo?.account?.id,
              walletId: swapFromAddressInfo.accountInfo?.wallet?.id,
              networkId: fromToken?.networkId,
              directionType: ESwapDirectionType.FROM,
            },
          },
        ];
      }

      if (
        swapFromAddressInfo.isAddressInfoReady &&
        fromToken &&
        swapFromAddressInfo.accountInfo?.wallet?.id &&
        alertsRes.every((item) => item.message !== notSupportSwapMessage)
      ) {
        const needCheck =
          !swapFromAddressInfo.address ||
          accountUtils.isHwWallet({
            walletId: swapFromAddressInfo.accountInfo?.wallet?.id,
          });

        if (needCheck) {
          const accountNetworkNotSupportedAlert =
            await this.checkAccountNetworkNotSupportedAlert({
              addressInfo: swapFromAddressInfo,
              activeNetworkId: fromToken.networkId,
              directionType: ESwapDirectionType.FROM,
            });
          if (!isLatestSwapWarningCheck()) {
            return;
          }
          if (accountNetworkNotSupportedAlert) {
            alertsRes = [...alertsRes, accountNetworkNotSupportedAlert];
            set(swapAlertsAtom(), {
              states: alertsRes,
              quoteId: quoteResult?.quoteId ?? '',
            });
            return;
          }
        }
      }
      const toWalletId = swapToAddressInfo.accountInfo?.wallet?.id;
      const shouldCheckToAccountNetwork =
        Boolean(fromToken && fromToken.networkId === toToken?.networkId) ||
        accountUtils.isHwWallet({ walletId: toWalletId }) ||
        !get(swapProviderSupportReceiveAddressAtom());
      if (
        swapToAddressInfo.isAddressInfoReady &&
        toToken &&
        !swapToAddressInfo.address &&
        toWalletId &&
        shouldCheckToAccountNetwork &&
        alertsRes.every((item) => item.message !== notSupportSwapMessage)
      ) {
        const toNetworkName =
          swapSupportAllNetworks.find(
            (network) => network.networkId === toToken.networkId,
          )?.name ?? toToken.symbol;
        const accountNetworkNotSupportedAlert =
          await this.checkAccountNetworkNotSupportedAlert({
            addressInfo: swapToAddressInfo,
            activeNetworkId: toToken.networkId,
            directionType: ESwapDirectionType.TO,
            // eslint-disable-next-line onekey/no-app-locale-main-thread
            message: appLocale.intl.formatMessage(
              { id: ETranslations.wallet_unsupported_network_title },
              { network: toNetworkName },
            ),
          });
        if (!isLatestSwapWarningCheck()) {
          return;
        }
        if (accountNetworkNotSupportedAlert) {
          alertsRes = [...alertsRes, accountNetworkNotSupportedAlert];
          set(swapAlertsAtom(), {
            states: alertsRes,
            quoteId: quoteResult?.quoteId ?? '',
          });
          return;
        }
      }
      // check from address
      const missingAddressSides = getSwapMissingAddressSides({
        fromToken,
        toToken,
        from: swapFromAddressInfo,
        to: swapToAddressInfo,
      });
      if (fromToken && missingAddressSides.from) {
        const alertAction: ISwapAlertState = this.checkAddressNeedCreate(
          swapSupportAllNetworks,
          fromToken,
          swapFromAddressInfo,
          ESwapDirectionType.FROM,
        );
        alertsRes = [...alertsRes, alertAction];
      }
      // check to address
      if (toToken && missingAddressSides.to) {
        const alertAction = this.checkAddressNeedCreate(
          swapSupportAllNetworks,
          toToken,
          swapToAddressInfo,
          ESwapDirectionType.TO,
        );
        alertsRes = [...alertsRes, alertAction];
      }

      const limitPriceUseRate = get(swapLimitPriceUseRateAtom());
      // market rate check
      if (
        fromToken?.price &&
        toToken?.price &&
        (quoteResult?.instantRate ||
          (limitPriceUseRate?.rate &&
            quoteResult?.protocol === EProtocolOfExchange.LIMIT))
      ) {
        let instantRate = quoteResult?.instantRate
          ? getSwapDisplayRate(
              quoteResult.instantRate,
              fromToken.balanceMultiplier,
              toToken.balanceMultiplier,
            )
          : undefined;
        if (
          quoteResult?.protocol === EProtocolOfExchange.LIMIT &&
          limitPriceUseRate.rate
        ) {
          instantRate = limitPriceUseRate.rate;
        }
        const [{ currencyMap }, { currencyInfo }] = await Promise.all([
          currencyPersistAtom.get(),
          settingsPersistAtom.get(),
        ]);
        rateDifferenceRes = buildSwapRateDifference({
          fromTokenPrice: fromToken.price,
          toTokenPrice: toToken.price,
          fromTokenCurrency: fromToken.currency,
          toTokenCurrency: toToken.currency,
          defaultTokenCurrency: currencyInfo.id,
          currencyMap,
          instantRate,
          strictCurrencyConversion:
            swapTypeSwitch === ESwapTabSwitchType.STOCK ||
            quoteResult?.protocol === EProtocolOfExchange.STOCK,
        });
      }

      const fromTokenAmountBN = new BigNumber(rawFromTokenInput ?? 'NaN');
      const shouldUseStockLimitAlert =
        swapTypeSwitch === ESwapTabSwitchType.STOCK ||
        quoteResult?.protocol === EProtocolOfExchange.STOCK;
      const latestToTokenAmount = get(swapToTokenAmountAtom());
      const latestFromTokenAmount = get(swapFromTokenAmountAtom());
      const latestQuoteActionLock = get(swapQuoteActionLockAtom());
      const quoteKind =
        swapTypeSwitch === ESwapTabSwitchType.LIMIT &&
        latestToTokenAmount.isInput &&
        latestToTokenAmount.value
          ? ESwapQuoteKind.BUY
          : ESwapQuoteKind.SELL;
      const isCurrentLimitQuoteRequest = isSwapQuoteProvenForCurrentRequest({
        quote: quoteResult,
        quoteEventTotalCount: quoteEventProgressTotalCount,
        quoteLoading,
        quoteEventFetching,
        quoteActionLocked: latestQuoteActionLock.actionLock,
        requestMatchesCurrentInput: isSwapQuoteRequestForCurrentInput({
          currentAccountId: swapFromAddressInfo.accountInfo?.account?.id,
          currentAddress: swapFromAddressInfo.address,
          currentReceivingAddress: swapToAddressInfo.address,
          currentSwapType: swapTypeSwitch,
          fromAmount: latestFromTokenAmount.value,
          fromToken,
          quoteKind,
          quoteRequest: latestQuoteActionLock,
          toAmount: latestToTokenAmount.value,
          toToken,
        }),
      });
      const shouldShowLimitWarning =
        isCurrentLimitQuoteRequest &&
        shouldShowSwapQuoteLimitWarning({
          quoteEventInterrupted: quoteEventTotalCount.interrupted,
          quoteEventCompleted,
          quoteEventFetching,
        });
      // Limit metadata can arrive before the quote event has settled. Wait for
      // the authoritative event result so a transient provider cannot flash a
      // warning before a later actionable quote replaces it.
      if (
        shouldShowLimitWarning &&
        quoteResult &&
        quoteResult.limit?.min &&
        !shouldUseStockLimitAlert
      ) {
        const minAmountBN = new BigNumber(quoteResult.limit.min);
        if (fromTokenAmountBN.lt(minAmountBN)) {
          alertsRes = [
            ...alertsRes,
            {
              // eslint-disable-next-line onekey/no-app-locale-main-thread
              message: appLocale.intl.formatMessage(
                {
                  id: ETranslations.swap_page_alert_minimum_amount,
                },
                {
                  number:
                    getSwapDisplayAmount(
                      minAmountBN.toFixed(),
                      fromToken?.balanceMultiplier,
                    ) ?? '--',
                  symbol: fromToken?.symbol ?? 'unknown',
                },
              ),
              alertLevel: ESwapAlertLevel.ERROR,
              inputShowError: true,
            },
          ];
        }
      }
      if (
        shouldShowLimitWarning &&
        quoteResult &&
        quoteResult.limit?.max &&
        !shouldUseStockLimitAlert
      ) {
        const maxAmountBN = new BigNumber(quoteResult.limit.max);
        if (fromTokenAmountBN.gt(maxAmountBN)) {
          alertsRes = [
            ...alertsRes,
            {
              // eslint-disable-next-line onekey/no-app-locale-main-thread
              message: appLocale.intl.formatMessage(
                {
                  id: ETranslations.swap_page_alert_maximum_amount,
                },
                {
                  number:
                    getSwapDisplayAmount(
                      maxAmountBN.toFixed(),
                      fromToken?.balanceMultiplier,
                    ) ?? '--',
                  symbol: fromToken?.symbol ?? 'unknown',
                },
              ),
              alertLevel: ESwapAlertLevel.ERROR,
              inputShowError: true,
            },
          ];
        }
      }

      // check other fee
      const otherFeeInfo = quoteResult?.fee?.otherFeeInfos;
      if (otherFeeInfo?.length) {
        otherFeeInfo.forEach((item) => {
          const tokenAmountBN = new BigNumber(item.amount ?? 0);
          if (tokenAmountBN.gt(0)) {
            alertsRes = [
              ...alertsRes,
              {
                // eslint-disable-next-line onekey/no-app-locale-main-thread
                title: appLocale.intl.formatMessage(
                  {
                    id: ETranslations.swap_page_alert_require_native_token_title,
                  },
                  {
                    n: numberFormat(tokenAmountBN.toFixed(), {
                      formatter: 'balance',
                    }),
                    token: item.token?.symbol ?? '',
                  },
                ),
                alertLevel: ESwapAlertLevel.WARNING,
                // eslint-disable-next-line onekey/no-app-locale-main-thread
                message: appLocale.intl.formatMessage({
                  id: ETranslations.swap_page_alert_require_native_token_content,
                }),
              },
            ];
          }
        });
      }

      const { buyTaxPercentage, sellTaxPercentage } =
        getSwapQuoteTokenTaxPercentages(quoteResult);
      if (buyTaxPercentage) {
        // eslint-disable-next-line onekey/no-app-locale-main-thread
        const actionLabel = appLocale.intl.formatMessage({
          id: ETranslations.swap_page_alert_tax_detected_buy,
        });
        alertsRes = [
          ...alertsRes,
          {
            icon: 'HandCoinsOutline',
            // eslint-disable-next-line onekey/no-app-locale-main-thread
            title: appLocale.intl.formatMessage(
              {
                id: ETranslations.swap_page_alert_tax_detected_title,
              },
              {
                percentage: `${buyTaxPercentage}%`,
                token: toToken?.symbol ?? '',
                action: actionLabel,
              },
            ),
            // eslint-disable-next-line onekey/no-app-locale-main-thread
            message: appLocale.intl.formatMessage({
              id: ETranslations.swap_page_alert_tax_detected,
            }),
            alertLevel: ESwapAlertLevel.INFO,
          },
        ];
      }

      if (sellTaxPercentage) {
        // eslint-disable-next-line onekey/no-app-locale-main-thread
        const actionLabel = appLocale.intl.formatMessage({
          id: ETranslations.swap_page_alert_tax_detected_sell,
        });
        alertsRes = [
          ...alertsRes,
          {
            icon: 'HandCoinsOutline',
            // eslint-disable-next-line onekey/no-app-locale-main-thread
            title: appLocale.intl.formatMessage(
              {
                id: ETranslations.swap_page_alert_tax_detected_title,
              },
              {
                percentage: `${sellTaxPercentage}%`,
                token: fromToken?.symbol ?? '',
                action: actionLabel,
              },
            ),
            // eslint-disable-next-line onekey/no-app-locale-main-thread
            message: appLocale.intl.formatMessage({
              id: ETranslations.swap_page_alert_tax_detected,
            }),
            alertLevel: ESwapAlertLevel.INFO,
          },
        ];
      }

      // check limit native should wrapped
      if (quoteResult?.shouldWrappedToken) {
        alertsRes = [
          ...alertsRes,
          {
            // eslint-disable-next-line onekey/no-app-locale-main-thread
            title: appLocale.intl.formatMessage(
              {
                id: ETranslations.Limit_native_token_no_sell,
              },
              {
                token: quoteResult.fromTokenInfo.symbol,
              },
            ),
            alertLevel: ESwapAlertLevel.INFO,
            action: {
              actionType: ESwapAlertActionType.LIMIT_NATIVE_WRAPPED,
              actionData: {
                wrappedToken: quoteResult?.shouldWrappedToken,
              },
            },
          },
        ];
      }

      if (!isLatestStockWarningCheck()) {
        return;
      }

      set(swapAlertsAtom(), {
        states: alertsRes,
        quoteId: quoteResult?.quoteId ?? '',
      });
      set(rateDifferenceAtom(), rateDifferenceRes);
    },
  );

  invalidateSwapWarningCheck = contextAtomMethod((get, set) => {
    set(swapWarningRequestIdAtom(), get(swapWarningRequestIdAtom()) + 1);
  });

  requestSelectedTokenBalanceRefresh = contextAtomMethod((get, set) => {
    const swapType = get(swapTypeSwitchAtom());
    if (
      swapType === ESwapTabSwitchType.STOCK ||
      isSwapProModeActive(swapType, platformEnv.isNative)
    ) {
      return;
    }
    set(swapSelectedTokenBalanceRefreshRequestedAtom(), {
      from: Boolean(get(swapSelectFromTokenAtom())),
      to: Boolean(get(swapSelectToTokenAtom())),
    });
  });

  loadSwapSelectTokenDetail = contextAtomMethod(
    async (
      get,
      set,
      type: ESwapDirectionType,
      swapAddressInfo: ReturnType<typeof useSwapAddressInfo>,
      fetchBalance?: boolean,
    ) => {
      const currentSwapType = get(swapTypeSwitchAtom());
      if (
        currentSwapType === ESwapTabSwitchType.STOCK ||
        isSwapProModeActive(currentSwapType, platformEnv.isNative)
      ) {
        return;
      }
      const selectedTokenAtom =
        type === ESwapDirectionType.FROM
          ? swapSelectFromTokenAtom()
          : swapSelectToTokenAtom();
      const token = get(selectedTokenAtom);
      const isXmr = isXmrSwapNetwork(token?.networkId);
      const needsMultiplier = Boolean(
        token &&
        currentSwapType !== ESwapTabSwitchType.PRIVATE_SEND &&
        tokenRebaseUtils.needsBalanceMultiplierLookup(token),
      );
      const verifyingMultiplier = Boolean(
        token &&
        !token.isNative &&
        isSwapOrBridgeQuoteType(currentSwapType) &&
        tokenRebaseUtils.supportsBalanceMultiplierLookup(token),
      );
      const twapVisit =
        currentSwapType === ESwapTabSwitchType.TWAP
          ? get(swapTwapSettledTokenKeysAtom()).visit
          : undefined;
      const requestId = get(swapSelectTokenDetailRequestIdAtom())[type] + 1;
      const priceRevision = get(swapSelectTokenPriceRevisionAtom())[type];
      const multiplierRevision = get(swapSelectTokenMultiplierRevisionAtom())[
        type
      ];
      // Replacing a refresh must not fall back to its previously cached balance.
      const shouldFetchBalance =
        fetchBalance || get(swapSelectTokenDetailFetchingAtom())[type];
      set(swapSelectTokenDetailRequestIdAtom(), (previous) => ({
        ...previous,
        [type]: requestId,
      }));
      // Resolved together with the result below, so a refresh keeps the
      // previous verdict on screen instead of briefly clearing a stale error.
      let balanceFetchFailed = false;
      let multiplierVerified = false;
      if (shouldFetchBalance || verifyingMultiplier) {
        set(swapSelectTokenDetailFetchingAtom(), (previous) => ({
          ...previous,
          [type]: true,
        }));
      }
      const isCurrentRequest = () => {
        const selectedToken =
          type === ESwapDirectionType.FROM
            ? get(swapSelectFromTokenAtom())
            : get(swapSelectToTokenAtom());
        return (
          get(swapSelectTokenDetailRequestIdAtom())[type] === requestId &&
          get(swapTypeSwitchAtom()) === currentSwapType &&
          (twapVisit === undefined ||
            get(swapTwapSettledTokenKeysAtom()).visit === twapVisit) &&
          (equalTokenNoCaseSensitive({
            token1: selectedToken,
            token2: token,
          }) ||
            (!selectedToken && !token))
        );
      };
      let accountAddress: string | undefined;
      let accountNetworkId: string | undefined;
      let accountId: string | undefined;
      if (type === ESwapDirectionType.TO) {
        // fetch to Token balance use FromAccount id
        if (
          token?.networkId &&
          !networkUtils.isAllNetwork({ networkId: token?.networkId })
        ) {
          try {
            const accountDeriveType =
              await backgroundApiProxy.serviceNetwork.getGlobalDeriveTypeOfNetwork(
                { networkId: token.networkId },
              );
            const toAccountInfos =
              await backgroundApiProxy.serviceAccount.getNetworkAccount({
                deriveType: accountDeriveType ?? 'default',
                indexedAccountId:
                  swapAddressInfo.accountInfo?.indexedAccount?.id,
                accountId: swapAddressInfo.accountInfo?.indexedAccount?.id
                  ? undefined
                  : (swapAddressInfo.accountInfo?.account?.id ?? ''),
                dbAccount: swapAddressInfo.accountInfo?.dbAccount,
                networkId: token.networkId,
              });
            if (toAccountInfos) {
              accountAddress = toAccountInfos.addressDetail?.address;
              accountNetworkId = toAccountInfos.addressDetail?.networkId;
              accountId = toAccountInfos.id;
            }
          } catch (e) {
            console.error('swap_toToken_getNetworkAccountError--', e);
          }
        }
      } else {
        accountAddress = swapAddressInfo.address;
        accountNetworkId = swapAddressInfo.networkId;
        accountId = swapAddressInfo.accountInfo?.account?.id;
      }
      let balanceDisplay: string | undefined;
      let hasAuthoritativeBalance = false;
      // Network-agnostic identity of the account this request belongs to. The
      // stored figure is tagged with it so another account can never read it
      // while its own cross-network lookup is still pending.
      const accountIdentity = buildSwapBalanceAccountIdentity(
        swapAddressInfo.activeAccount,
      );
      if (!isCurrentRequest()) {
        if (get(swapSelectTokenDetailRequestIdAtom())[type] === requestId) {
          set(swapSelectTokenDetailFetchingAtom(), (previous) => ({
            ...previous,
            [type]: false,
          }));
        }
        return;
      }
      if (!verifyingMultiplier) {
        set(swapSelectTokenDetailFetchingAtom(), (previous) => ({
          ...previous,
          [type]: false,
        }));
      }
      if (
        (token &&
          accountAddress &&
          accountNetworkId &&
          accountNetworkId === token?.networkId) ||
        (token && (needsMultiplier || verifyingMultiplier || !token.price))
      ) {
        if (
          !isXmr &&
          token.accountAddress === accountAddress &&
          accountNetworkId === token.networkId &&
          token.balanceParsed &&
          !needsMultiplier &&
          !verifyingMultiplier &&
          !tokenRebaseUtils.isScalingBalanceMultiplier(
            token.balanceMultiplier,
          ) &&
          !shouldFetchBalance
        ) {
          const balanceParsedBN = new BigNumber(token.balanceParsed ?? 0);
          balanceDisplay = balanceParsedBN.isNaN()
            ? '0.0'
            : balanceParsedBN.toFixed();
          hasAuthoritativeBalance = true;
        } else {
          try {
            set(swapSelectTokenDetailFetchingAtom(), (pre) => ({
              ...pre,
              [type]: true,
            }));
            // A reload for the token + account the stored balance belongs to
            // is a refresh (forced, focus, or one replacing an in-flight
            // fetch): keep the figure while the fetching flag reports
            // progress. Anything else is a new selection and clears it so a
            // stale figure never shows.
            const isSameBalanceOwner = isSameSwapBalanceOwner(
              get(swapSelectedTokenBalanceMetaAtom())[type],
              buildSwapBalanceOwner({
                token,
                accountAddress,
                accountIdentity,
              }),
            );
            if (!isSameBalanceOwner) {
              if (type === ESwapDirectionType.FROM) {
                set(swapSelectedFromTokenBalanceAtom(), '');
              } else {
                set(swapSelectedToTokenBalanceAtom(), '');
              }
            }
            const contractAddress =
              await getSwapTokenBalanceContractAddress(token);
            // A superseded lookup must not cancel the newer detail request.
            if (!isCurrentRequest()) {
              return;
            }
            const detailInfo =
              await backgroundApiProxy.serviceSwap.fetchSwapTokenDetails({
                networkId: token.networkId,
                accountAddress,
                ...(isXmr || isXmrSwapNetwork(accountNetworkId)
                  ? { accountNetworkId }
                  : {}),
                accountId,
                contractAddress,
                direction: type,
                currency: USD_CURRENCY_ID,
                ...(token.balanceMultiplier
                  ? { balanceMultiplier: token.balanceMultiplier }
                  : {}),
              });
            if (!isCurrentRequest()) {
              return;
            }
            const detail = verifyingMultiplier
              ? detailInfo?.find(
                  (item) =>
                    item.decimals === token.decimals &&
                    equalTokenNoCaseSensitive({
                      token1: item,
                      token2: { networkId: token.networkId, contractAddress },
                    }) &&
                    tokenRebaseUtils.isValidBalanceMultiplier(
                      item.balanceMultiplier,
                    ),
                )
              : detailInfo?.[0];
            if (detail) {
              const balanceParsedBN = new BigNumber(
                detail.balanceParsed ?? (isXmr ? '' : 0),
              );
              hasAuthoritativeBalance =
                detail.balanceParsed !== undefined &&
                (!isXmr ||
                  (balanceParsedBN.isFinite() && balanceParsedBN.gte(0)));
              if (!isXmr || hasAuthoritativeBalance) {
                balanceDisplay = balanceParsedBN.isNaN()
                  ? '0.0'
                  : balanceParsedBN.toFixed();
              }
              const condition: {
                price?: string;
                fiatValue?: string;
                balanceParsed?: string;
                balanceMultiplier?: string;
                reservationValue?: string;
                logoURI?: string;
                currency?: string;
              } = {};
              const newToken =
                type === ESwapDirectionType.FROM
                  ? get(swapSelectFromTokenAtom())
                  : get(swapSelectToTokenAtom());
              // A balance request may finish after a quote refreshed the price.
              if (
                get(swapSelectTokenPriceRevisionAtom())[type] ===
                  priceRevision &&
                newToken?.price === token.price &&
                newToken?.currency === token.currency
              ) {
                if (detail.price) {
                  condition.price = detail.price;
                }
                if (detail.fiatValue) {
                  condition.fiatValue = detail.fiatValue;
                }
                if (condition.price || condition.fiatValue) {
                  condition.currency = USD_CURRENCY_ID;
                }
              }
              if (detail.balanceParsed) {
                condition.balanceParsed = detail.balanceParsed;
              }
              const balanceMultiplier =
                type === ESwapDirectionType.TO &&
                token.isNative &&
                isSwapOrBridgeQuoteType(currentSwapType) &&
                isXmrSwapNetwork(get(swapSelectFromTokenAtom())?.networkId)
                  ? undefined
                  : tokenRebaseUtils.pickBalanceMultiplier(detail);
              multiplierVerified = balanceMultiplier !== undefined;
              if (
                balanceMultiplier !== undefined &&
                get(swapSelectTokenMultiplierRevisionAtom())[type] ===
                  multiplierRevision &&
                (token.balanceMultiplier === newToken?.balanceMultiplier ||
                  isSwapReviewMultiplierCurrent(token, newToken)) &&
                (needsMultiplier ||
                  !tokenRebaseUtils.equalBalanceMultipliers(
                    newToken?.balanceMultiplier,
                    balanceMultiplier,
                  ))
              ) {
                condition.balanceMultiplier = balanceMultiplier;
              }
              if (detail.reservationValue) {
                condition.reservationValue = detail.reservationValue;
              }
              if (detail.logoURI) {
                condition.logoURI = detail.logoURI;
              }
              if (
                equalTokenNoCaseSensitive({
                  token1: newToken,
                  token2: token,
                })
              ) {
                if (
                  verifyingMultiplier &&
                  condition.balanceMultiplier !== undefined
                ) {
                  if (
                    type === ESwapDirectionType.FROM &&
                    get(swapFromTokenAmountAtom()).maxAmountSnapshot
                  ) {
                    set(swapFromTokenAmountAtom(), {
                      value: '',
                      isInput: true,
                    });
                  }
                  void this.resetQuoteAction.call(set);
                  set(swapQuoteActionLockAtom(), (lock) => ({
                    ...lock,
                    quoteRequestId: undefined,
                  }));
                }
                if (type === ESwapDirectionType.FROM) {
                  set(swapSelectFromTokenAtom(), (pre) => {
                    if (pre) {
                      return {
                        ...pre,
                        ...condition,
                        accountAddress: isXmr
                          ? detail.accountAddress
                          : accountAddress,
                      };
                    }
                  });
                } else {
                  set(swapSelectToTokenAtom(), (pre) => {
                    if (pre) {
                      return {
                        ...pre,
                        ...condition,
                        accountAddress: isXmr
                          ? detail.accountAddress
                          : accountAddress,
                      };
                    }
                  });
                }
              }
            }
          } catch (e: any) {
            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
            if (e?.cause !== ESwapFetchCancelCause.SWAP_TOKENS_CANCEL) {
              balanceDisplay = isXmr ? undefined : '0.0';
              balanceFetchFailed = true;
            }
          } finally {
            if (
              get(swapSelectTokenDetailRequestIdAtom())[type] === requestId &&
              (!verifyingMultiplier || !isCurrentRequest())
            ) {
              set(swapSelectTokenDetailFetchingAtom(), (pre) => ({
                ...pre,
                [type]: false,
              }));
            }
          }
        }
      }
      if (isCurrentRequest()) {
        if (twapVisit !== undefined) {
          const key = getTwapTokenKey(token);
          set(swapTwapSettledTokenKeysAtom(), (previous) =>
            previous.visit !== twapVisit || previous[type] === key
              ? previous
              : { ...previous, [type]: key },
          );
        }
        if (
          isXmr &&
          !hasAuthoritativeBalance &&
          token?.balanceParsed !== undefined
        ) {
          set(selectedTokenAtom, (previous) =>
            previous
              ? {
                  ...previous,
                  accountAddress: undefined,
                  balanceParsed: undefined,
                  fiatValue: undefined,
                }
              : previous,
          );
        }
        // A failed refresh (or a response without an authoritative balance) for
        // the token + account the stored figure already belongs to must not
        // replace a verified balance with the '0.0' fallback: that would drop
        // the deposit entry, the Top up chip and the balance refresh control
        // together and leave a zero-balance user on a disabled "Enter amount"
        // with no way to retry (OK-63470). Keep the last verified figure and
        // its verdict; the refresh control stays available for another attempt.
        const storedBalanceMeta = get(swapSelectedTokenBalanceMetaAtom())[type];
        const keepsPreviousVerifiedBalance =
          !isXmr &&
          isSameSwapBalanceOwner(
            storedBalanceMeta,
            buildSwapBalanceOwner({
              token,
              accountAddress,
              accountIdentity,
            }),
          ) &&
          !storedBalanceMeta.unverified &&
          !hasAuthoritativeBalance;
        if (!keepsPreviousVerifiedBalance) {
          if (type === ESwapDirectionType.FROM) {
            set(swapSelectedFromTokenBalanceAtom(), balanceDisplay ?? '');
          } else {
            set(swapSelectedToTokenBalanceAtom(), balanceDisplay ?? '');
          }
          const balanceOwner =
            balanceDisplay === undefined
              ? undefined
              : buildSwapBalanceOwner({
                  token,
                  accountAddress,
                  accountIdentity,
                });
          const nextBalanceMeta: ISwapSelectedTokenBalanceMeta = {
            tokenKey: balanceOwner?.tokenKey,
            accountAddress: balanceOwner?.accountAddress,
            accountIdentity: balanceOwner?.accountIdentity,
            // A failed fetch and a response without balanceParsed both leave a
            // '0' fallback in the balance atom; neither is an authoritative
            // zero, so the deposit verdict must not act on it.
            unverified:
              balanceFetchFailed ||
              (balanceDisplay !== undefined && !hasAuthoritativeBalance),
          };
          // Same-value refreshes keep the previous object so subscribers of the
          // verdict do not re-render for nothing.
          set(swapSelectedTokenBalanceMetaAtom(), (previous) =>
            previous[type].tokenKey === nextBalanceMeta.tokenKey &&
            previous[type].accountAddress === nextBalanceMeta.accountAddress &&
            previous[type].accountIdentity ===
              nextBalanceMeta.accountIdentity &&
            previous[type].unverified === nextBalanceMeta.unverified
              ? previous
              : { ...previous, [type]: nextBalanceMeta },
          );
        }
        if (
          token &&
          accountAddress &&
          hasAuthoritativeBalance &&
          balanceDisplay !== undefined
        ) {
          const accountKey = buildSwapSelectedTokensColdStartAccountKey(
            swapAddressInfo.activeAccount,
          );
          set(swapBalanceDisplayCacheAtom(), (cache) =>
            updateSwapBalanceDisplayCache({
              accountAddress,
              accountKey,
              balance: balanceDisplay,
              cache,
              token,
            }),
          );
        }
        if (verifyingMultiplier) {
          set(swapTokenMultiplierLookupFailureAtom(), (previous) => ({
            ...previous,
            [type]: multiplierVerified ? undefined : token,
          }));
          set(swapSelectTokenDetailFetchingAtom(), (previous) => ({
            ...previous,
            [type]: false,
          }));
        }
      }
    },
  );

  updateAllNetworkTokenList = contextAtomMethod(
    async (
      get,
      set,
      accountNetworkId: string,
      protocol: ESwapTabSwitchType,
      accountId?: string,
      accountAddress?: string,
      lpToken?: boolean,
      currency?: string,
      options?: ISwapTokenSelectorLoadOptions,
    ) => {
      if (
        (platformEnv.isDesktop ||
          platformEnv.isWeb ||
          (platformEnv.isExtension && options?.fullChainLists)) &&
        !isStockProtocol(protocol)
      ) {
        const network = get(swapNetworks()).find(
          (item) => item.networkId === accountNetworkId,
        );
        const params = buildSwapAccountTokenListParams({
          network,
          accountNetworkId,
          protocol,
          accountAddress,
          accountId,
          lpToken,
          currency,
        });
        const result = await this.tokenListFetchAction.call(set, params, {
          background: true,
          throwOnError: true,
          policy: options?.policy,
        });
        // The complete chain list also powers selection. Aggregate only held
        // assets into the sidebar instead of fetching a second, sparse list.
        return (
          result?.filter((token) =>
            new BigNumber(token.balanceParsed ?? 0).gt(0),
          ) ?? []
        );
      }
      return backgroundApiProxy.serviceSwap.fetchSwapTokens({
        networkId: accountNetworkId,
        accountNetworkId,
        accountAddress,
        accountId,
        onlyAccountTokens: !isStockProtocol(protocol),
        isAllNetworkFetchAccountTokens: true,
        protocol,
        lpToken,
        currency,
        throwOnError: true,
        ...(options?.background ? { isTokenListPrefetch: true } : {}),
        ...(isStockProtocol(protocol)
          ? { limit: swapStockTokenListMaxCount }
          : {}),
      });
    },
  );

  swapLoadAllNetworkTokenList = contextAtomMethod(
    async (
      get,
      set,
      indexedAccountId?: string,
      otherWalletTypeAccountId?: string,
      lpToken?: boolean,
      currency?: string,
      options?: ISwapTokenSelectorLoadOptions,
    ): Promise<void> => {
      const cacheStore = getSwapTokenSelectorStore();
      if (
        isSwapTokenSelectorAccountRemoved({
          indexedAccountId,
          accountId: otherWalletTypeAccountId,
        })
      )
        return;
      const swapTypeSwitchValue = get(swapTypeSwitchAtom());
      const fullChainLists =
        !isStockProtocol(swapTypeSwitchValue) &&
        (platformEnv.isDesktop ||
          platformEnv.isWeb ||
          (platformEnv.isExtension && options?.fullChainLists === true));
      const tokenListCacheKey = buildSwapAllNetworkTokenListCacheKey({
        accountId:
          indexedAccountId ?? otherWalletTypeAccountId ?? 'noAccountId',
        lpToken,
        currency,
        protocol: swapTypeSwitchValue,
      });
      // Only the last few lists are saved for the next launch, so the one in
      // use goes last, even when it needs no reload.
      cacheStore.set(swapAllNetworkTokenListMapAtom(), (value) => {
        const { [tokenListCacheKey]: inUse, ...others } = value;
        return inUse && Object.keys(value).at(-1) !== tokenListCacheKey
          ? { ...others, [tokenListCacheKey]: inUse }
          : value;
      });
      const buildRequestContext = () => {
        const swapSupportNetworks = get(swapNetworks());
        let currentTypeSupportNetworks = swapSupportNetworks.filter(
          (item) => item.supportLimit,
        );
        if (
          swapTypeSwitchValue === ESwapTabSwitchType.SWAP ||
          swapTypeSwitchValue === ESwapTabSwitchType.BRIDGE
        ) {
          currentTypeSupportNetworks = swapSupportNetworks;
        } else if (swapTypeSwitchValue === ESwapTabSwitchType.TWAP) {
          currentTypeSupportNetworks = swapSupportNetworks.filter((item) =>
            isSwapTwapSupportedNetwork(item),
          );
        } else if (swapTypeSwitchValue === ESwapTabSwitchType.STOCK) {
          currentTypeSupportNetworks = swapSupportNetworks.filter(
            (item) => item.supportStock,
          );
        }
        const tokenListSupportNetworks = lpToken
          ? currentTypeSupportNetworks.filter(
              isTokenSelectorDappTokenFilterSupportedNetworkBase,
            )
          : currentTypeSupportNetworks;
        return {
          requestKey: JSON.stringify([
            buildSwapNetworkReadyKey(tokenListSupportNetworks),
            getSwapTokenSelectorCacheEpoch(),
            fullChainLists,
          ]),
          epoch: getSwapTokenSelectorCacheEpoch(),
          tokenListSupportNetworks,
        };
      };
      let requestContext = buildRequestContext();
      const getAccountSnapshots = (
        accounts: {
          networkId: string;
          accountId?: string;
          apiAddress?: string;
        }[],
      ) => {
        const tokenCatch = cacheStore.get(swapTokenMapAtom()).tokenCatch;
        const networks = get(swapNetworks());
        return accounts.map(
          ({ networkId, apiAddress, accountId }) =>
            tokenCatch?.[
              buildSwapTokenListCacheKey(
                buildSwapAccountTokenListParams({
                  network: networks.find(
                    (network) => network.networkId === networkId,
                  ),
                  accountNetworkId: networkId,
                  protocol: swapTypeSwitchValue,
                  accountAddress: apiAddress,
                  accountId,
                  lpToken,
                  currency,
                }),
              )
            ],
        );
      };
      const preload = options?.policy === 'preload';
      let checkedAccounts:
        | Awaited<
            ReturnType<
              typeof backgroundApiProxy.serviceSwap.getSupportSwapAllAccounts
            >
          >
        | undefined;
      if (
        preload &&
        fullChainLists &&
        !cacheStore.get(swapAllNetworkActionLockAtom())[tokenListCacheKey]
      ) {
        // Inspect complete per-chain snapshots without taking the refresh lock:
        // a modal must never join a cache-only operation as its opening refresh.
        const contextBeforeCheck = requestContext;
        const accounts =
          await backgroundApiProxy.serviceSwap.getSupportSwapAllAccounts({
            indexedAccountId,
            otherWalletTypeAccountId,
            swapSupportNetworks: contextBeforeCheck.tokenListSupportNetworks,
          });
        if (
          isSwapTokenSelectorAccountRemoved({
            indexedAccountId,
            accountId: otherWalletTypeAccountId,
          })
        )
          return;
        requestContext = buildRequestContext();
        if (requestContext.requestKey === contextBeforeCheck.requestKey)
          checkedAccounts = accounts;
        if (
          !accounts.supportAccountsFetchFailed &&
          requestContext.requestKey === contextBeforeCheck.requestKey &&
          !cacheStore.get(swapAllNetworkActionLockAtom())[tokenListCacheKey]
        ) {
          const snapshots = getAccountSnapshots(
            dedupeTokenSelectorNetworkAccounts(
              accounts.swapSupportAccounts,
            ).filter(
              (account) =>
                !networkUtils.isAllNetwork({ networkId: account.networkId }),
            ),
          );
          const now = Date.now();
          if (
            snapshots.every((snapshot) =>
              isSwapTokenSelectorSnapshotFreshForPreload(snapshot, now),
            )
          ) {
            const previousStatus = cacheStore.get(
              swapAllNetworkTokenListStatusAtom(),
            )[tokenListCacheKey];
            if (
              cacheStore.get(swapAllNetworkTokenListMapAtom())[
                tokenListCacheKey
              ] === undefined ||
              previousStatus?.identityVersion !==
                requestContext.epoch.identity ||
              previousStatus?.dataReady !== true
            ) {
              const tokens = snapshots
                .flatMap((snapshot) => snapshot?.data ?? [])
                .filter((token) =>
                  new BigNumber(token.balanceParsed ?? 0).gt(0),
                );
              cacheStore.set(swapAllNetworkTokenListMapAtom(), (value) => ({
                ...value,
                [tokenListCacheKey]: tokens,
              }));
              cacheStore.set(swapAllNetworkTokenListStatusAtom(), (value) => ({
                ...value,
                [tokenListCacheKey]: {
                  requestKey: requestContext.requestKey,
                  status: 'partial',
                  dataReady: true,
                  updatedAt: 0,
                  identityVersion: requestContext.epoch.identity,
                  refreshVersion: requestContext.epoch.refresh,
                },
              }));
            }
            return;
          }
        }
      }
      let currentLock = cacheStore.get(swapAllNetworkActionLockAtom())[
        tokenListCacheKey
      ];
      while (currentLock) {
        const lock = currentLock;
        const statusBeforeWait = cacheStore.get(
          swapAllNetworkTokenListStatusAtom(),
        )[tokenListCacheKey];
        const joinedSamePlan =
          lock.activeRequestKey === requestContext.requestKey;
        // A shared load owns one captured network plan. Other entries wait and
        // then run their own plan if that load did not satisfy it.
        const pendingRequestKey = joinedSamePlan
          ? undefined
          : requestContext.requestKey;
        if (lock.pendingRequestKey !== pendingRequestKey) {
          cacheStore.set(swapAllNetworkActionLockAtom(), (value) => ({
            ...value,
            [tokenListCacheKey]: { ...lock, pendingRequestKey },
          }));
        }
        await lock.completionPromise;
        const nextContext = buildRequestContext();
        const latestStatus = cacheStore.get(
          swapAllNetworkTokenListStatusAtom(),
        )[tokenListCacheKey];
        if (
          (joinedSamePlan &&
            nextContext.requestKey === requestContext.requestKey) ||
          (latestStatus !== statusBeforeWait &&
            latestStatus?.requestKey === nextContext.requestKey)
        )
          return;
        requestContext = nextContext;
        checkedAccounts = undefined;
        currentLock = cacheStore.get(swapAllNetworkActionLockAtom())[
          tokenListCacheKey
        ];
      }
      const cachedStatus = cacheStore.get(swapAllNetworkTokenListStatusAtom())[
        tokenListCacheKey
      ];
      if (
        !preload &&
        options?.policy !== 'revalidate' &&
        cachedStatus?.status === 'success' &&
        cachedStatus.requestKey === requestContext.requestKey &&
        isSwapTokenSelectorSnapshotCurrent(cachedStatus)
      )
        return;
      let resolveCompletionPromise: (() => void) | undefined;
      const completionPromise = new Promise<void>((resolve) => {
        resolveCompletionPromise = resolve;
      });
      cacheStore.set(swapAllNetworkActionLockAtom(), (value) => ({
        ...value,
        [tokenListCacheKey]: {
          activeRequestKey: requestContext.requestKey,
          completionPromise,
        },
      }));
      let activeRequestKey = requestContext.requestKey;
      let runOptions = preload
        ? { ...options, policy: 'revalidate' as const }
        : options;
      try {
        for (;;) {
          const runContext = requestContext;
          const requestOptions = runOptions;
          let requestError: unknown;
          try {
            const { swapSupportAccounts, supportAccountsFetchFailed } =
              checkedAccounts ??
              (await backgroundApiProxy.serviceSwap.getSupportSwapAllAccounts({
                indexedAccountId,
                otherWalletTypeAccountId,
                swapSupportNetworks: requestContext.tokenListSupportNetworks,
              }));
            checkedAccounts = undefined;
            const isCurrentIdentity = () =>
              getSwapTokenSelectorCacheEpoch().identity ===
                runContext.epoch.identity &&
              !isSwapTokenSelectorAccountRemoved({
                indexedAccountId,
                accountId: otherWalletTypeAccountId,
              });
            const isCurrentRun = () =>
              isCurrentIdentity() &&
              getSwapTokenSelectorCacheEpoch().refresh ===
                runContext.epoch.refresh &&
              !cacheStore.get(swapAllNetworkActionLockAtom())[tokenListCacheKey]
                ?.pendingRequestKey;
            const previousStatus = cacheStore.get(
              swapAllNetworkTokenListStatusAtom(),
            )[tokenListCacheKey];
            let dataIdentityVersion = previousStatus?.identityVersion ?? 0;
            let dataReady = previousStatus?.dataReady;
            let status: 'success' | 'partial' | 'error' = 'error';
            if (!supportAccountsFetchFailed && isCurrentIdentity()) {
              let previousTokens =
                previousStatus?.identityVersion === runContext.epoch.identity ||
                (!previousStatus && runContext.epoch.identity === 0)
                  ? cacheStore.get(swapAllNetworkTokenListMapAtom())[
                      tokenListCacheKey
                    ]
                  : undefined;
              const accountAddressList = dedupeTokenSelectorNetworkAccounts(
                swapSupportAccounts,
              ).filter(
                (item) =>
                  !networkUtils.isAllNetwork({ networkId: item.networkId }),
              );
              const parallelDesktop =
                platformEnv.isDesktop || platformEnv.isWeb || fullChainLists;
              if (
                parallelDesktop &&
                !isStockProtocol(swapTypeSwitchValue) &&
                previousTokens === undefined &&
                isCurrentRun()
              ) {
                const snapshots = getAccountSnapshots(accountAddressList);
                // Verify every current account address before deriving the wallet
                // projection. A holdings-only list is never a complete chain snapshot.
                if (
                  snapshots.every(
                    (snapshot) =>
                      snapshot?.identityVersion === runContext.epoch.identity,
                  )
                ) {
                  previousTokens = snapshots
                    .flatMap((snapshot) => snapshot?.data ?? [])
                    .filter((token) =>
                      new BigNumber(token.balanceParsed ?? 0).gt(0),
                    );
                  dataIdentityVersion = runContext.epoch.identity;
                  dataReady = true;
                  const seededTokens = previousTokens;
                  cacheStore.set(swapAllNetworkTokenListMapAtom(), (value) => ({
                    ...value,
                    [tokenListCacheKey]: seededTokens,
                  }));
                  cacheStore.set(
                    swapAllNetworkTokenListStatusAtom(),
                    (value) => ({
                      ...value,
                      [tokenListCacheKey]: {
                        requestKey: runContext.requestKey,
                        status: 'partial',
                        dataReady: true,
                        updatedAt: 0,
                        identityVersion: runContext.epoch.identity,
                        refreshVersion: runContext.epoch.refresh,
                      },
                    }),
                  );
                }
              }
              const previousSnapshotTokens = previousTokens;
              const tasks = accountAddressList.map(
                ({ apiAddress, networkId, accountId }) =>
                  async () => {
                    const tokens = await this.updateAllNetworkTokenList.call(
                      set,
                      networkId,
                      swapTypeSwitchValue,
                      accountId,
                      apiAddress,
                      lpToken,
                      currency,
                      requestOptions,
                    );
                    // Native retains progressive cold-start loading while its
                    // bounded batches run. Desktop publishes one stable group.
                    if (
                      !parallelDesktop &&
                      tokens.length > 0 &&
                      previousSnapshotTokens === undefined &&
                      isCurrentRun()
                    ) {
                      dataReady = false;
                      cacheStore.set(
                        swapAllNetworkTokenListMapAtom(),
                        (value) => {
                          const snapshotIdentity =
                            cacheStore.get(swapAllNetworkTokenListStatusAtom())[
                              tokenListCacheKey
                            ]?.identityVersion ?? 0;
                          const previous =
                            snapshotIdentity === runContext.epoch.identity
                              ? (value[tokenListCacheKey] ?? [])
                              : [];
                          return {
                            ...value,
                            [tokenListCacheKey]: [
                              ...previous.filter(
                                (token) =>
                                  !tokens.some((next) =>
                                    equalTokenNoCaseSensitive({
                                      token1: token,
                                      token2: next,
                                    }),
                                  ),
                              ),
                              ...tokens,
                            ],
                          };
                        },
                      );
                      cacheStore.set(
                        swapAllNetworkTokenListStatusAtom(),
                        (value) => ({
                          ...value,
                          [tokenListCacheKey]: {
                            requestKey: runContext.requestKey,
                            status: 'partial',
                            dataReady: false,
                            updatedAt: Date.now(),
                            identityVersion: runContext.epoch.identity,
                            refreshVersion: runContext.epoch.refresh,
                          },
                        }),
                      );
                    }
                    return tokens;
                  },
              );
              const results = parallelDesktop
                ? await Promise.allSettled(tasks.map((task) => task()))
                : await this.executeBatched(tasks, 3);
              const failedNetworkIds = new Set(
                accountAddressList.flatMap((account, index) =>
                  results[index]?.status === 'rejected'
                    ? [account.networkId]
                    : [],
                ),
              );
              const successful =
                results.length === 0 ||
                results.some((result) => result.status === 'fulfilled');
              if (failedNetworkIds.size === 0) status = 'success';
              else if (successful) status = 'partial';
              if (successful && isCurrentRun()) {
                dataIdentityVersion = runContext.epoch.identity;
                dataReady = true;
                const refreshedTokens = results.flatMap((result, index) =>
                  result.status === 'fulfilled' &&
                  !failedNetworkIds.has(accountAddressList[index].networkId)
                    ? (result.value ?? [])
                    : [],
                );
                // Publish one snapshot, including the first load. Partial
                // progress must not repeatedly grow and reorder the sidebar.
                cacheStore.set(swapAllNetworkTokenListMapAtom(), (value) => ({
                  ...value,
                  [tokenListCacheKey]: [
                    ...(previousSnapshotTokens ?? []).filter((token) =>
                      failedNetworkIds.has(token.networkId),
                    ),
                    ...refreshedTokens,
                  ],
                }));
              }
            }
            if (isCurrentRun()) {
              cacheStore.set(swapAllNetworkTokenListStatusAtom(), (value) => ({
                ...value,
                [tokenListCacheKey]: {
                  requestKey: runContext.requestKey,
                  status,
                  dataReady,
                  updatedAt: Date.now(),
                  identityVersion: dataIdentityVersion,
                  refreshVersion: runContext.epoch.refresh,
                },
              }));
            }
          } catch (error) {
            requestError = error;
          }

          const latestLock = cacheStore.get(swapAllNetworkActionLockAtom())[
            tokenListCacheKey
          ];
          const nextRequestContext = buildRequestContext();
          if (
            latestLock?.activeRequestKey === activeRequestKey &&
            nextRequestContext.requestKey !== activeRequestKey
          ) {
            const nextActiveRequestKey = nextRequestContext.requestKey;
            requestContext = nextRequestContext;
            activeRequestKey = nextActiveRequestKey;
            // Single-chain requests already revalidate on an epoch change.
            // Reuse those completed results instead of refreshing them twice.
            runOptions = { ...options, policy: 'snapshot' };
            cacheStore.set(swapAllNetworkActionLockAtom(), (value) => ({
              ...value,
              [tokenListCacheKey]: {
                ...latestLock,
                activeRequestKey: nextActiveRequestKey,
                pendingRequestKey: undefined,
              },
            }));
          } else {
            if (requestError) {
              throw requestError instanceof Error
                ? requestError
                : new OneKeyLocalError(String(requestError));
            }
            break;
          }
        }
      } finally {
        cacheStore.set(swapAllNetworkActionLockAtom(), (value) => {
          if (value[tokenListCacheKey]?.activeRequestKey !== activeRequestKey) {
            return value;
          }
          const nextValue = { ...value };
          delete nextValue[tokenListCacheKey];
          return nextValue;
        });
        resolveCompletionPromise?.();
      }
    },
  );

  swapProLoadSupportNetworksTokenList = contextAtomMethod(
    (
      get,
      set,
      supportNetworks: ISwapNetwork[],
      indexedAccountId?: string,
      otherWalletTypeAccountId?: string,
      currencyId?: string,
      options?: ISwapProPositionsLoadOptions & {
        positionLoader?: ISwapProPositionsLoader;
      },
    ) =>
      options?.positionLoader?.(
        get,
        set,
        this.executeBatched.bind(this),
        supportNetworks,
        indexedAccountId,
        otherWalletTypeAccountId,
        currencyId,
        options,
      ),
  );

  updateSwapProPositionTokenBalances = contextAtomMethod(
    (
      get,
      set,
      {
        positionOwnerKey,
        tokens,
      }: {
        positionOwnerKey: string;
        tokens: ISwapToken[];
      },
    ) => {
      const runtimeEntry = get(swapProPositionsRuntimeDataAtom())[
        positionOwnerKey
      ];
      if (!positionOwnerKey || !runtimeEntry) {
        return;
      }
      const mergeTokenBalances = (previousTokens: ISwapToken[]) => {
        const updatedTokens = [...previousTokens];
        for (const tokenDetail of tokens) {
          const existingIndex = updatedTokens.findIndex((token) =>
            equalTokenNoCaseSensitive({
              token1: token,
              token2: tokenDetail,
            }),
          );
          const nextToken = {
            ...tokenDetail,
            balanceParsed: tokenDetail.balanceParsed ?? '',
            fiatValue: tokenDetail.fiatValue ?? '',
            price: tokenDetail.price ?? '',
          };
          if (existingIndex === -1) {
            updatedTokens.push(nextToken);
          } else {
            updatedTokens[existingIndex] = {
              ...updatedTokens[existingIndex],
              ...nextToken,
            };
          }
        }
        return updatedTokens;
      };
      set(swapProPositionsRuntimeDataAtom(), (currentEntries) => {
        const currentEntry = currentEntries[positionOwnerKey];
        if (!currentEntry) {
          return currentEntries;
        }
        return upsertSwapProPositionsRuntimeEntry({
          entries: currentEntries,
          entry: {
            ...currentEntry,
            tokens: mergeTokenBalances(currentEntry.tokens),
          },
          ownerKey: positionOwnerKey,
        });
      });
      set(swapProPositionsCacheAtom(), (previousCache) => {
        const validPreviousCache = getValidSwapProPositionsCache(previousCache);
        const cachedEntry = validPreviousCache.byOwner[positionOwnerKey];
        if (!cachedEntry) {
          return validPreviousCache;
        }
        return upsertSwapProPositionsCacheEntry({
          cache: validPreviousCache,
          entry: {
            ...cachedEntry,
            tokens: mergeTokenBalances(cachedEntry.tokens),
          },
        });
      });
    },
  );

  revalidateRestoredMarketPair = contextAtomMethod(
    (get, set, entry: { sameOwner: boolean; hasNewAmount: boolean }) => {
      const pending = get(swapPendingMarketPairAtom());
      if (!pending) return;
      const fromToken = get(swapSelectFromTokenAtom());
      const toToken = get(swapSelectToTokenAtom());
      if (
        !entry.sameOwner ||
        get(swapTypeSwitchAtom()) !== ESwapTabSwitchType.SWAP ||
        pending.fromKey !== getTokenIdentityKey(fromToken) ||
        pending.toKey !== getTokenIdentityKey(toToken)
      ) {
        set(swapPendingMarketPairAtom(), undefined);
        return;
      }
      if (entry.hasNewAmount && fromToken && toToken) {
        this.advanceSwapTabPrefillEditRevision.call(set, 'amount');
      }
      const networks = get(swapNetworks());
      if (
        get(swapNetworkConfigStatusAtom()) !== 'success' ||
        !isSwapEntryCatalogUsable(networks)
      ) {
        return;
      }
      const swapType =
        fromToken?.networkId === toToken?.networkId
          ? ESwapTabSwitchType.SWAP
          : ESwapTabSwitchType.BRIDGE;
      const supports = (token?: ISwapToken) =>
        fromToken && toToken
          ? isSwapTokenSupportedBySwapType({
              token,
              swapNetworks: networks,
              swapType,
            })
          : supportsSwapToken(get(swapNetworksIncludeAllNetworkAtom()), token);
      const resetFrom = !supports(fromToken);
      const resetTo = !supports(toToken);
      // An amount edit owns the input, but cannot authorize this route.
      if (
        (resetFrom || resetTo) &&
        pending.editRevision !== get(swapTabPrefillEditRevisionAtom())
      ) {
        return;
      }
      set(swapPendingMarketPairAtom(), undefined);
      if (fromToken && toToken) set(swapQuoteListAtom(), []);
      if (!resetFrom && !resetTo) return;
      if (resetFrom) {
        void this.resetSwapTokenData.call(set, ESwapDirectionType.FROM);
      }
      if (resetTo) {
        void this.resetSwapTokenData.call(set, ESwapDirectionType.TO);
      }
      // Both amounts belong to the restored pair, even if one token survives.
      set(swapFromTokenAmountAtom(), { value: '', isInput: false });
      set(swapToTokenAmountAtom(), { value: '', isInput: false });
      return {
        bothRejected: resetFrom && resetTo,
        editRevision: pending.editRevision,
      };
    },
  );

  swapTypeSwitchAction = contextAtomMethod(
    async (
      get,
      set,
      type: ESwapTabSwitchType,
      swapAccountNetworkId?: string,
      options?: {
        carryTargetToken?: boolean;
        initializeSwapDefaultsFromHome?: boolean;
        recalledLimitPair?: ISwapTokenPair;
        proSupportedNetworkIds?: ReadonlySet<string>;
        stableTokenKeys?: ReadonlySet<string>;
        tokenCarryUtils?: ISwapProTokenCarryUtils;
      },
    ): Promise<ISwapToken | undefined> => {
      const oldType = get(swapTypeSwitchAtom());
      const normalizedType = getVisibleSwapTabSwitchType(type) ?? type;
      const oldVisibleType = getVisibleSwapTabSwitchType(oldType) ?? oldType;
      if (normalizedType !== oldVisibleType) {
        set(swapPendingMarketPairAtom(), undefined);
        if (normalizedType === ESwapTabSwitchType.TWAP) {
          // The same pair may still have a detail request from the previous visit.
          set(swapTwapSettledTokenKeysAtom(), ({ visit }) => ({
            visit: visit + 1,
          }));
        }
        // A tab change restores or replaces the pair without a new chip tap.
        this.endRecentTokenPairAttribution.call(set);
        set(swapDeferredQuoteAtom(), undefined);
        set(swapSelectedTokenBalanceRefreshRequestedAtom(), {
          from: false,
          to: false,
        });
        set(swapSelectedTokensColdStartContextAtom(), (context) =>
          context?.defaultTokenSeed
            ? { ...context, defaultTokenSeed: undefined }
            : context,
        );
      }
      const stableTokenKeys = options?.stableTokenKeys ?? EMPTY_SWAP_TOKEN_KEYS;
      const swapProUserSelectedToken = get(swapProUserSelectedTokenAtom());
      const swapProTargetToken =
        options?.carryTargetToken &&
        isSwapProModeActive(oldType, platformEnv.isNative) &&
        normalizedType === ESwapTabSwitchType.SWAP &&
        equalTokenNoCaseSensitive({
          token1: swapProUserSelectedToken,
          token2: get(swapProSelectTokenAtom()),
        })
          ? swapProUserSelectedToken
          : undefined;
      const carrySwapProTargetToSwap = () => {
        const carriedPair = options?.tokenCarryUtils?.resolveProToSwapCarryPair(
          {
            fromToken: get(swapSelectFromTokenAtom()),
            proToken: swapProTargetToken,
            stableTokenKeys,
            swapNetworks: get(swapNetworks()),
          },
        );
        if (!carriedPair) {
          return;
        }
        this.cleanManualSelectQuoteProviders.call(set);
        set(swapSelectFromTokenAtom(), carriedPair.fromToken);
        set(swapSelectToTokenAtom(), carriedPair.toToken);
        void this.syncNetworksSort.call(set, carriedPair.toToken.networkId);
      };
      let currentFromToken = get(swapSelectFromTokenAtom());
      let currentToToken = get(swapSelectToTokenAtom());
      if (
        oldType === ESwapTabSwitchType.LIMIT &&
        normalizedType !== ESwapTabSwitchType.LIMIT
      ) {
        set(swapProUserSelectedTokenAtom(), undefined);
      }
      const shouldHandleInputAmountDraft =
        oldVisibleType !== normalizedType &&
        isIndependentSwapInputAmountType(oldVisibleType) &&
        isIndependentSwapInputAmountType(normalizedType);
      // Native Limit owns its own amount state. Preserve the non-Limit side in
      // the shared draft map without copying the Limit owner's state into it.
      const shouldSaveInputAmountDraft =
        shouldHandleInputAmountDraft &&
        !isSwapProModeActive(oldVisibleType, platformEnv.isNative);
      const shouldRestoreInputAmountDraft =
        shouldHandleInputAmountDraft &&
        !isSwapProModeActive(normalizedType, platformEnv.isNative);
      let targetInputAmountDraft: ISwapInputAmountDraft | undefined;
      if (shouldSaveInputAmountDraft || shouldRestoreInputAmountDraft) {
        const inputAmountDrafts = get(swapInputAmountDraftsAtom());
        if (shouldSaveInputAmountDraft) {
          const currentInputAmountDraft = buildSwapInputAmountDraft({
            fromTokenAmount: get(swapFromTokenAmountAtom()),
            toTokenAmount: get(swapToTokenAmountAtom()),
            fromToken: currentFromToken,
            toToken: currentToToken,
          });
          const shouldPreservePendingStockDraft =
            oldVisibleType === ESwapTabSwitchType.STOCK &&
            Boolean(inputAmountDrafts[ESwapTabSwitchType.STOCK]) &&
            !currentInputAmountDraft;
          set(swapInputAmountDraftsAtom(), {
            ...inputAmountDrafts,
            [oldVisibleType]: shouldPreservePendingStockDraft
              ? inputAmountDrafts[ESwapTabSwitchType.STOCK]
              : currentInputAmountDraft,
          });
        }
        targetInputAmountDraft = shouldRestoreInputAmountDraft
          ? inputAmountDrafts[normalizedType]
          : undefined;
        set(swapFromTokenAmountAtom(), { value: '', isInput: false });
        set(swapToTokenAmountAtom(), { value: '', isInput: false });
      }
      const restoreTargetInputAmountDraft = () => {
        if (
          !targetInputAmountDraft ||
          normalizedType === ESwapTabSwitchType.STOCK
        ) {
          return;
        }
        if (
          isSwapInputAmountDraftForTokenPair({
            draft: targetInputAmountDraft,
            fromToken: get(swapSelectFromTokenAtom()),
            toToken: get(swapSelectToTokenAtom()),
          })
        ) {
          set(
            swapFromTokenAmountAtom(),
            targetInputAmountDraft.fromTokenAmount,
          );
          set(swapToTokenAmountAtom(), targetInputAmountDraft.toTokenAmount);
        }
        set(swapInputAmountDraftsAtom(), (drafts) => ({
          ...drafts,
          [normalizedType]: undefined,
        }));
      };
      const isCrossingStockBoundary =
        (oldType === ESwapTabSwitchType.STOCK) !==
        (normalizedType === ESwapTabSwitchType.STOCK);
      if (isCrossingStockBoundary) {
        set(swapStockSelectedFromTokenBalanceAtom(), '');
      }
      // Stock has its own pair. Only the selections on the non-Stock side
      // can identify balances that arrived before their account metadata.
      const previousFromKey =
        oldType === ESwapTabSwitchType.STOCK
          ? undefined
          : getTokenIdentityKey(currentFromToken);
      const previousToKey =
        oldType === ESwapTabSwitchType.STOCK
          ? undefined
          : getTokenIdentityKey(currentToToken);
      if (
        isCrossingStockBoundary &&
        normalizedType === ESwapTabSwitchType.STOCK
      ) {
        const meta = get(swapSelectedTokenBalanceMetaAtom());
        const from =
          !meta.from.tokenKey &&
          previousFromKey &&
          get(swapSelectedFromTokenBalanceAtom())
            ? { tokenKey: previousFromKey, unverified: true }
            : meta.from;
        const to =
          !meta.to.tokenKey &&
          previousToKey &&
          get(swapSelectedToTokenBalanceAtom())
            ? { tokenKey: previousToKey, unverified: true }
            : meta.to;
        if (from !== meta.from || to !== meta.to) {
          set(swapSelectedTokenBalanceMetaAtom(), { from, to });
        }
      }
      if (
        oldType === ESwapTabSwitchType.STOCK &&
        (normalizedType === ESwapTabSwitchType.LIMIT ||
          normalizedType === ESwapTabSwitchType.TWAP)
      ) {
        set(swapSelectedFromTokenBalanceAtom(), '');
        set(swapSelectedTokenBalanceMetaAtom(), (previous) => ({
          ...previous,
          from: EMPTY_SWAP_SELECTED_TOKEN_BALANCE_META,
        }));
      }
      // Only the market tab owns this pair. Limit and TWAP may replace a
      // native token with its wrapped equivalent or force a single network.
      if (
        oldVisibleType === ESwapTabSwitchType.SWAP &&
        (normalizedType === ESwapTabSwitchType.STOCK ||
          normalizedType === ESwapTabSwitchType.LIMIT ||
          normalizedType === ESwapTabSwitchType.TWAP)
      ) {
        set(
          swapLastNonLimitSelectedTokensAtom(),
          currentFromToken || currentToToken
            ? {
                sourceSwapType: oldVisibleType,
                fromToken: currentFromToken,
                toToken: currentToToken,
              }
            : undefined,
        );
      }
      // A network list that is still loading or failed to load cannot rule out
      // the Market pair.
      const isMarketSupportUnknown =
        normalizedType === ESwapTabSwitchType.SWAP &&
        !isSwapEntryCatalogUsable(get(swapNetworks()));
      const isSwitchingFromStockToNonStock =
        oldType === ESwapTabSwitchType.STOCK &&
        normalizedType !== ESwapTabSwitchType.STOCK;
      let stockExitDefaultTokens:
        | ReturnType<typeof buildSwapDefaultSelectedTokensForNetwork>
        | undefined;
      if (isSwitchingFromStockToNonStock) {
        const lastNonLimitSelectedTokens = get(
          swapLastNonLimitSelectedTokensAtom(),
        );
        const supportsToken = (token?: ISwapToken) =>
          !token ||
          isMarketSupportUnknown ||
          get(swapNetworks()).some((net) => {
            if (net.networkId !== token.networkId) {
              return false;
            }
            if (normalizedType === ESwapTabSwitchType.LIMIT) {
              return net.supportLimit;
            }
            if (normalizedType === ESwapTabSwitchType.TWAP) {
              return isSwapTwapSupportedNetwork(net);
            }
            return canNetworkEnterSwap(net);
          });
        const shouldRestoreLastNonLimitSelectedTokens =
          normalizedType !== ESwapTabSwitchType.LIMIT &&
          normalizedType !== ESwapTabSwitchType.TWAP &&
          lastNonLimitSelectedTokens &&
          (!lastNonLimitSelectedTokens.sourceSwapType ||
            lastNonLimitSelectedTokens.sourceSwapType === normalizedType) &&
          (lastNonLimitSelectedTokens.fromToken ||
            lastNonLimitSelectedTokens.toToken) &&
          supportsToken(lastNonLimitSelectedTokens.fromToken) &&
          supportsToken(lastNonLimitSelectedTokens.toToken);
        if (shouldRestoreLastNonLimitSelectedTokens) {
          currentFromToken = restoreSwapToken(
            lastNonLimitSelectedTokens.fromToken,
          );
          currentToToken = restoreSwapToken(lastNonLimitSelectedTokens.toToken);
        } else if (
          normalizedType === ESwapTabSwitchType.SWAP &&
          options?.initializeSwapDefaultsFromHome
        ) {
          // Stock's payment network does not own an uncached Swap pair.
          // Let Swap initialization resolve defaults from its Home selection.
          currentFromToken = undefined;
          currentToToken = undefined;
        } else {
          const defaultNetworkId =
            normalizedType === ESwapTabSwitchType.LIMIT ||
            normalizedType === ESwapTabSwitchType.TWAP
              ? getLimitDefaultNetworkId({
                  allowStaticFallback: true,
                  preferredNetworkId: swapAccountNetworkId,
                  swapSupportNetworks: get(swapNetworks()).filter((net) =>
                    normalizedType === ESwapTabSwitchType.TWAP
                      ? isSwapTwapSupportedNetwork(net)
                      : net.supportLimit,
                  ),
                })
              : (swapAccountNetworkId ??
                currentFromToken?.networkId ??
                currentToToken?.networkId);
          stockExitDefaultTokens = buildSwapDefaultSelectedTokensForNetwork({
            networkId: defaultNetworkId,
            swapType: normalizedType,
            swapNetworks: get(swapNetworks()),
          });
          currentFromToken = stockExitDefaultTokens?.fromToken;
          currentToToken = stockExitDefaultTokens?.toToken;
        }
        set(swapSelectFromTokenAtom(), currentFromToken);
        set(swapSelectToTokenAtom(), currentToToken);
        set(swapFromTokenAmountAtom(), { value: '', isInput: false });
        set(swapToTokenAmountAtom(), { value: '', isInput: false });
        set(swapSelectedTokensColdStartContextAtom(), undefined);
        set(swapInitialSelectedTokensSyncedAtom(), false);
      }
      if (
        options?.carryTargetToken &&
        options.tokenCarryUtils &&
        isSwapOrBridgeQuoteType(oldType) &&
        isSwapProModeActive(normalizedType, platformEnv.isNative)
      ) {
        const carryToken = options.tokenCarryUtils.resolveSwapToProCarryToken({
          fromToken: currentFromToken,
          proSupportedNetworkIds:
            options.proSupportedNetworkIds ?? EMPTY_SWAP_TOKEN_KEYS,
          stableTokenKeys,
          toToken: currentToToken,
        });
        if (carryToken) {
          const networkLogoURI = resolveSwapTokenNetworkLogoURI({
            swapNetworks: get(swapNetworks()),
            token: carryToken,
          });
          void this.persistSwapProSelectToken.call(
            set,
            networkLogoURI && networkLogoURI !== carryToken.networkLogoURI
              ? { ...carryToken, networkLogoURI }
              : carryToken,
          );
        }
      }
      if (
        isSwapProModeActive(oldType, platformEnv.isNative) ||
        isSwapProModeActive(type, platformEnv.isNative)
      ) {
        set(swapFromTokenAmountAtom(), { value: '', isInput: false });
        set(swapToTokenAmountAtom(), { value: '', isInput: false });
      }
      // OK-49718: Clear quote list when switching type to prevent showing stale data
      set(swapQuoteListAtom(), []);
      set(swapQuoteCurrentEventProviderKeysAtom(), []);
      set(swapQuoteCurrentEventReceivedCountAtom(), 0);
      set(swapQuoteEventCompletedAtom(), false);
      set(swapQuoteEventTotalCountAtom(), { count: 0 });
      set(swapTypeSwitchAtom(), normalizedType);
      if (isSwapProModeActive(normalizedType, platformEnv.isNative)) {
        return get(swapSelectFromTokenAtom());
      }
      const finishTokenSwitch = () => {
        carrySwapProTargetToSwap();
        const fromToken = get(swapSelectFromTokenAtom());
        const toToken = get(swapSelectToTokenAtom());
        if (
          oldVisibleType !== normalizedType &&
          isMarketSupportUnknown &&
          !stockExitDefaultTokens &&
          (fromToken || toToken)
        ) {
          set(swapPendingMarketPairAtom(), {
            fromKey: getTokenIdentityKey(fromToken),
            toKey: getTokenIdentityKey(toToken),
            editRevision: get(swapTabPrefillEditRevisionAtom()),
          });
          if (fromToken && toToken) {
            void this.invalidateSourceAccountQuote.call(set);
          }
        }
        // Max and percentage shortcuts can run before the debounced balance
        // refresh. Stock keeps the market balances while showing its own pair.
        if (normalizedType !== ESwapTabSwitchType.STOCK) {
          const meta = get(swapSelectedTokenBalanceMetaAtom());
          const fromChanged =
            (meta.from.tokenKey ?? previousFromKey) !==
            getTokenIdentityKey(fromToken);
          const toChanged =
            (meta.to.tokenKey ?? previousToKey) !==
            getTokenIdentityKey(toToken);
          if (fromChanged) set(swapSelectedFromTokenBalanceAtom(), '');
          if (toChanged) set(swapSelectedToTokenBalanceAtom(), '');
          if (fromChanged || toChanged) {
            // A fast round trip can reselect the old token before the next
            // debounced load. Retire only replaced sides so an unchanged
            // token's pending refresh still takes priority over its cache.
            set(swapSelectTokenDetailRequestIdAtom(), ({ from, to }) => ({
              from: fromChanged ? from + 1 : from,
              to: toChanged ? to + 1 : to,
            }));
            set(swapSelectTokenDetailFetchingAtom(), ({ from, to }) => ({
              from: !fromChanged && from,
              to: !toChanged && to,
            }));
            set(swapSelectedTokenBalanceMetaAtom(), {
              from: fromChanged
                ? EMPTY_SWAP_SELECTED_TOKEN_BALANCE_META
                : meta.from,
              to: toChanged ? EMPTY_SWAP_SELECTED_TOKEN_BALANCE_META : meta.to,
            });
          }
        }
        restoreTargetInputAmountDraft();
        return fromToken;
      };
      if (
        isSwitchingFromStockToNonStock &&
        normalizedType === ESwapTabSwitchType.SWAP &&
        options?.initializeSwapDefaultsFromHome &&
        !currentFromToken &&
        !currentToToken
      ) {
        this.cleanManualSelectQuoteProviders.call(set);
        return finishTokenSwitch();
      }
      const swapSupportNetworks = get(swapNetworksIncludeAllNetworkAtom());
      const supports = (token?: ISwapToken) =>
        isMarketSupportUnknown || supportsSwapToken(swapSupportNetworks, token);
      // Restore the destination tab's pair before matching its input. Only
      // Swap can restore an incomplete pair or tokens on different networks.
      let savedPair: Partial<ISwapTokenPair> | undefined;
      if (
        (oldType === ESwapTabSwitchType.LIMIT ||
          oldType === ESwapTabSwitchType.TWAP) &&
        normalizedType === ESwapTabSwitchType.SWAP
      ) {
        const marketPair = get(swapLastNonLimitSelectedTokensAtom());
        if (
          !marketPair?.sourceSwapType ||
          marketPair.sourceSwapType === normalizedType
        ) {
          savedPair = marketPair;
        }
      } else if (
        normalizedType === ESwapTabSwitchType.TWAP ||
        normalizedType === ESwapTabSwitchType.LIMIT
      ) {
        // Only a manual return to Limit can supply a fallback for a missing
        // or unsupported draft. Both pairs must pass the same network checks.
        const recalledPair =
          normalizedType === ESwapTabSwitchType.LIMIT &&
          (oldVisibleType === ESwapTabSwitchType.STOCK ||
            oldVisibleType === ESwapTabSwitchType.TWAP)
            ? options?.recalledLimitPair
            : undefined;
        savedPair = [targetInputAmountDraft, recalledPair].find(
          (pair) =>
            pair?.fromToken?.networkId &&
            pair.fromToken.networkId === pair.toToken?.networkId &&
            supports(pair.fromToken),
        );
      }
      if (savedPair?.fromToken || savedPair?.toToken) {
        const { fromToken, toToken } = savedPair;
        if (supports(fromToken) && supports(toToken)) {
          this.cleanManualSelectQuoteProviders.call(set);
          set(
            swapSelectFromTokenAtom(),
            restoreSwapToken(fromToken, currentFromToken),
          );
          set(
            swapSelectToTokenAtom(),
            restoreSwapToken(toToken, currentToToken),
          );
          const sortNetworkId = fromToken?.networkId ?? toToken?.networkId;
          if (sortNetworkId) {
            void this.syncNetworksSort.call(set, sortNetworkId);
          }
          return finishTokenSwitch();
        }
      }
      const fromTokenAmount = get(swapFromTokenAmountAtom());
      const fromTokenAmountBN = new BigNumber(fromTokenAmount.value);
      if (
        normalizedType === ESwapTabSwitchType.LIMIT &&
        !fromTokenAmountBN.isNaN() &&
        !fromTokenAmountBN.isZero()
      ) {
        set(swapFromTokenAmountAtom(), (o) => ({ ...o, isInput: true }));
      }
      this.cleanManualSelectQuoteProviders.call(set);
      let fromToken = get(swapSelectFromTokenAtom());
      let toToken = get(swapSelectToTokenAtom());
      const isStockExitDefaultToken = (token?: ISwapToken) =>
        Boolean(
          token &&
          stockExitDefaultTokens &&
          (equalTokenNoCaseSensitive({
            token1: token,
            token2: stockExitDefaultTokens.fromToken,
          }) ||
            equalTokenNoCaseSensitive({
              token1: token,
              token2: stockExitDefaultTokens.toToken,
            })),
        );
      const defaultNetworkId =
        normalizedType === ESwapTabSwitchType.LIMIT ||
        normalizedType === ESwapTabSwitchType.TWAP
          ? getLimitDefaultNetworkId({
              preferredNetworkId: swapAccountNetworkId,
              swapSupportNetworks,
            })
          : swapAccountNetworkId;
      const fromNetworkDefault = swapDefaultSetTokens[defaultNetworkId ?? ''];
      if (!isStockExitDefaultToken(fromToken) && !supports(fromToken)) {
        void this.resetSwapTokenData.call(set, ESwapDirectionType.FROM);
        fromToken = undefined;
      }
      if (!isStockExitDefaultToken(toToken) && !supports(toToken)) {
        void this.resetSwapTokenData.call(set, ESwapDirectionType.TO);
        toToken = undefined;
      }
      if (
        defaultNetworkId &&
        swapSupportNetworks.some((net) => net.networkId === defaultNetworkId)
      ) {
        if (normalizedType === ESwapTabSwitchType.SWAP) {
          if (
            !fromToken &&
            fromNetworkDefault?.fromToken?.isNative &&
            !toToken?.isNative
          ) {
            set(swapSelectFromTokenAtom(), fromNetworkDefault?.fromToken);
            fromToken = fromNetworkDefault.fromToken;
          }
          if (fromToken && !toToken) {
            const needChangeToToken = this.needChangeToken({
              swapNetworks:
                get(swapNetworkConfigStatusAtom()) === 'failed'
                  ? []
                  : get(swapNetworks()),
              token: fromToken,
              toToken,
              swapTypeSwitchValue: normalizedType,
            });
            if (needChangeToToken) {
              set(swapSelectToTokenAtom(), needChangeToToken);
              void this.syncNetworksSort.call(set, needChangeToToken.networkId);
            }
          }
        } else if (
          normalizedType === ESwapTabSwitchType.LIMIT ||
          normalizedType === ESwapTabSwitchType.TWAP
        ) {
          if (
            !fromToken &&
            fromNetworkDefault?.limitFromToken &&
            !equalTokenNoCaseSensitive({
              token1: fromNetworkDefault?.limitFromToken,
              token2: toToken,
            })
          ) {
            set(swapSelectFromTokenAtom(), fromNetworkDefault?.limitFromToken);
            fromToken = fromNetworkDefault.limitFromToken;
          }
          if (
            !toToken &&
            fromNetworkDefault?.limitToToken &&
            !equalTokenNoCaseSensitive({
              token1: fromNetworkDefault?.limitToToken,
              token2: fromToken,
            })
          ) {
            set(swapSelectToTokenAtom(), fromNetworkDefault?.limitToToken);
            toToken = fromNetworkDefault.limitToToken;
            if (fromNetworkDefault?.limitToToken?.networkId) {
              void this.syncNetworksSort.call(
                set,
                fromNetworkDefault?.limitToToken?.networkId,
              );
            }
          }
          // limit and twap only support single network
          if (toToken?.networkId !== fromToken?.networkId) {
            const pairDefault =
              swapDefaultSetTokens[
                fromToken?.networkId ?? defaultNetworkId ?? ''
              ] ?? fromNetworkDefault;
            if (pairDefault?.limitToToken) {
              if (
                !fromToken ||
                !equalsIgnoreCase(
                  fromToken?.contractAddress,
                  pairDefault?.limitToToken?.contractAddress,
                )
              ) {
                set(swapSelectToTokenAtom(), pairDefault?.limitToToken);
                toToken = pairDefault.limitToToken;
                if (pairDefault?.limitToToken?.networkId) {
                  void this.syncNetworksSort.call(
                    set,
                    pairDefault?.limitToToken?.networkId,
                  );
                }
              } else if (
                fromToken &&
                !equalsIgnoreCase(
                  fromToken?.contractAddress,
                  pairDefault?.limitFromToken?.contractAddress,
                )
              ) {
                set(swapSelectToTokenAtom(), pairDefault?.limitFromToken);
                toToken = pairDefault.limitFromToken;
                if (pairDefault?.limitFromToken?.networkId) {
                  void this.syncNetworksSort.call(
                    set,
                    pairDefault?.limitFromToken?.networkId,
                  );
                }
              }
            } else {
              void this.resetSwapTokenData.call(set, ESwapDirectionType.TO);
            }
          }
          const fromLimitTokenDefault = fromNetworkDefault?.limitFromToken;
          if (
            (normalizedType === ESwapTabSwitchType.LIMIT ||
              normalizedType === ESwapTabSwitchType.TWAP) &&
            fromToken &&
            fromToken.isNative &&
            fromLimitTokenDefault &&
            !equalTokenNoCaseSensitive({
              token1: toToken,
              token2: fromLimitTokenDefault,
            })
          ) {
            set(swapSelectFromTokenAtom(), fromLimitTokenDefault);
            fromToken = fromLimitTokenDefault;
          }
        }
      }
      return finishTokenSwitch();
    },
  );

  limitMarketPriceRun = contextAtomMethod(
    async (
      get,
      set,
      fromToken?: ISwapToken,
      toToken?: ISwapToken,
      requestId?: number,
    ) => {
      try {
        if (fromToken && toToken) {
          const { fromTokenPrice, toTokenPrice } =
            await backgroundApiProxy.serviceSwap.fetchLimitMarketPrice({
              fromToken,
              toToken,
            });
          if (requestId !== this.limitOrderMarketPriceRequestId) {
            return;
          }
          const fromTokenPriceInfo = {
            tokenInfo: fromToken,
            price: fromTokenPrice || (fromToken.price ?? ''),
          };
          const toTokenPriceInfo = {
            tokenInfo: toToken,
            price: toTokenPrice || (toToken.price ?? ''),
          };
          set(limitOrderMarketPriceAtom(), (v) => ({
            ...v,
            fromTokenPriceInfo,
            toTokenPriceInfo,
          }));
        }
      } catch (error) {
        console.error(error);
      }
      if (requestId !== this.limitOrderMarketPriceRequestId) {
        return;
      }
      this.limitOrderMarketPriceInterval = setTimeout(() => {
        void this.limitOrderMarketPriceIntervalAction.call(
          set,
          fromToken,
          toToken,
        );
      }, ESwapLimitOrderMarketPriceUpdateInterval);
    },
  );

  limitOrderMarketPriceIntervalAction = contextAtomMethod(
    async (get, set, fromToken?: ISwapToken, toToken?: ISwapToken) => {
      this.limitOrderMarketPriceRequestId += 1;
      const requestId = this.limitOrderMarketPriceRequestId;
      if (this.limitOrderMarketPriceInterval) {
        clearInterval(this.limitOrderMarketPriceInterval);
      }
      const type = get(swapTypeSwitchAtom());
      if (type !== ESwapTabSwitchType.LIMIT) {
        set(limitOrderMarketPriceAtom(), {});
        return;
      }
      if (checkWrappedTokenPair({ fromToken, toToken })) {
        set(limitOrderMarketPriceAtom(), {});
        return;
      }
      await this.limitMarketPriceRun.call(set, fromToken, toToken, requestId);
    },
  );

  swapProTokenMarketDetailFetchAction = contextAtomMethod(
    async (get, set, contractAddress: string, networkId: string) => {
      try {
        set(swapProTokenMarketDetailInfoLoadingAtom(), true);
        const tokenDetail =
          await backgroundApiProxy.serviceMarketV2.fetchMarketTokenDetailByTokenAddress(
            contractAddress,
            networkId,
          );
        const responseData = tokenDetail;

        if (
          typeof responseData?.data?.token?.name === 'undefined' ||
          responseData.data.token.name === ''
        ) {
          console.warn('Token detail is not available');
          return;
        }

        // Extract token and websocket data from new response format
        const tokenData = responseData.data.token;
        const websocketConfig = responseData.data.websocket;
        const currentSelectToken = get(swapProSelectTokenAtom());
        if (
          !currentSelectToken ||
          !equalTokenNoCaseSensitive({
            token1: {
              networkId,
              contractAddress,
            },
            token2: currentSelectToken,
          })
        ) {
          return;
        }
        const currentTokenDetail = get(swapProTokenMarketDetailInfoAtom());
        const isSameToken =
          currentTokenDetail &&
          equalTokenNoCaseSensitive({
            token1: {
              networkId,
              contractAddress: tokenData.address,
            },
            token2: {
              networkId,
              contractAddress: currentTokenDetail.address || '',
            },
          });
        const hasKLinePrice = isSameToken && currentTokenDetail?.lastUpdated;

        const finalTokenData = {
          ...(hasKLinePrice
            ? {
                ...tokenData,
                price: currentTokenDetail.price, // Always use K-line price
                lastUpdated: currentTokenDetail.lastUpdated,
              }
            : tokenData),
          networkId,
        };
        set(swapProTokenMarketDetailInfoAtom(), finalTokenData);
        set(swapProTokenDetailWebsocketAtom(), websocketConfig);
        if (
          currentSelectToken &&
          equalTokenNoCaseSensitive({
            token1: {
              networkId,
              contractAddress,
            },
            token2: currentSelectToken,
          })
        ) {
          set(swapProSelectTokenAtom(), {
            ...currentSelectToken,
            price: finalTokenData.price,
          });
        }
      } catch (error) {
        console.error('swap__tokenDetail error', error);
      } finally {
        const currentSelectToken = get(swapProSelectTokenAtom());
        if (
          currentSelectToken &&
          equalTokenNoCaseSensitive({
            token1: {
              networkId,
              contractAddress,
            },
            token2: currentSelectToken,
          })
        ) {
          set(swapProTokenMarketDetailInfoLoadingAtom(), false);
        }
      }
    },
  );
}

const createActions = memoFn(() => new ContentJotaiActionsSwap());

export const getInvalidateSwapSourceAccountQuoteAtom = () =>
  createActions().invalidateSourceAccountQuote.atom();

export const getSwapTypeSwitchActionAtom = () =>
  createActions().swapTypeSwitchAction.atom();

// Read at log time instead of subscribing, so a "Recent trades" tap does not
// re-render the hosts of useSwapBuildTx.
export const useSwapRecentTokenPairAttribution = () => {
  const actions = createActions();
  const getRecentTokenPairSelectionFor =
    actions.getRecentTokenPairSelectionFor.use();
  const clearRecentTokenPairSelection =
    actions.clearRecentTokenPairSelection.use();
  return useRef({
    getRecentTokenPairSelectionFor,
    clearRecentTokenPairSelection,
  });
};

export const useInvalidateSwapSourceAccountQuote = () =>
  createActions().invalidateSourceAccountQuote.use();

export const useRevalidateRestoredMarketPair = () =>
  createActions().revalidateRestoredMarketPair.use();

export const useSwapActions = () => {
  const actions = createActions();
  const selectFromToken = actions.selectFromToken.use();
  const selectToToken = actions.selectToToken.use();
  const selectRecentTokenPair = actions.selectRecentTokenPair.use();
  const applySwapTabPrefill = actions.applySwapTabPrefill.use();
  const advanceSwapTabPrefillEditRevision =
    actions.advanceSwapTabPrefillEditRevision.use();
  const restoreApprovedSwapDraft = actions.restoreApprovedSwapDraft.use();
  const applyTwapProtectionPrefill = actions.applyTwapProtectionPrefill.use();
  const setSwapUserInputAmount = actions.setSwapUserInputAmount.use();
  const beginStockRecentTokenPairPick =
    actions.beginStockRecentTokenPairPick.use();
  const markRecentTokenPairSelection =
    actions.markRecentTokenPairSelection.use();
  const endRecentTokenPairAttribution =
    actions.endRecentTokenPairAttribution.use();
  const selectStockExecutionTokens = actions.selectStockExecutionTokens.use();
  const alternationToken = actions.alternationToken.use();
  const syncNetworksSort = actions.syncNetworksSort.use();
  const catchSwapTokensMap = actions.catchSwapTokensMap.use();
  const quoteAction = actions.quoteAction.use();
  const resumeQuoteAction = actions.resumeQuoteAction.use();
  const replayDeferredQuote = actions.replayDeferredQuote.use();
  const requireManualQuoteRefresh = actions.requireManualQuoteRefresh.use();
  const checkSwapWarning = actions.checkSwapWarning.use();
  const invalidateSwapWarningCheck = actions.invalidateSwapWarningCheck.use();
  const tokenListFetchAction = actions.tokenListFetchAction.use();
  const quoteEventHandler = actions.quoteEventHandler.use();
  const loadSwapSelectTokenDetail = actions.loadSwapSelectTokenDetail.use();
  const requestSelectedTokenBalanceRefresh =
    actions.requestSelectedTokenBalanceRefresh.use();
  const swapLoadAllNetworkTokenList = actions.swapLoadAllNetworkTokenList.use();
  const swapTypeSwitchAction = actions.swapTypeSwitchAction.use();
  const limitOrderMarketPriceIntervalAction =
    actions.limitOrderMarketPriceIntervalAction.use();
  const swapProTokenMarketDetailFetchAction =
    actions.swapProTokenMarketDetailFetchAction.use();
  const swapProLoadSupportNetworksTokenList =
    actions.swapProLoadSupportNetworksTokenList.use();
  const updateSwapProPositionTokenBalances =
    actions.updateSwapProPositionTokenBalances.use();
  const beginSwapProTokenBalanceRequest =
    actions.beginSwapProTokenBalanceRequest.use();
  const isSwapProTokenBalanceRequestLatest =
    actions.isSwapProTokenBalanceRequestLatest.use();
  const invalidateSwapProTokenBalanceRequest =
    actions.invalidateSwapProTokenBalanceRequest.use();
  const finishSwapProTokenBalanceRequest =
    actions.finishSwapProTokenBalanceRequest.use();
  const syncSwapProReceiveTokenDetail =
    actions.syncSwapProReceiveTokenDetail.use();
  const quoteSpeedAction = actions.quoteSpeedAction.use();
  const retrySwapProMarketQuote = actions.retrySwapProMarketQuote.use();
  const canPreviewSwapProMarketQuote =
    actions.canPreviewSwapProMarketQuote.use();
  const readScaledSwapLimitReviewAmounts =
    actions.readScaledSwapLimitReviewAmounts.use();
  const cleanQuoteInterval = actions.cleanQuoteInterval.use();
  const selectSwapProToken = actions.selectSwapProToken.use();
  const initializeSwapProSelectToken =
    actions.initializeSwapProSelectToken.use();
  const updateSwapProSelectTokenMetadata =
    actions.updateSwapProSelectTokenMetadata.use();
  const clearSwapTokenCarryIntent = actions.clearSwapTokenCarryIntent.use();
  const resetSwapTokenData = actions.resetSwapTokenData.use();
  const resetQuoteAction = actions.resetQuoteAction.use();
  const {
    closeQuoteEvent,
    needChangeToken,
    cleanLimitOrderMarketPriceInterval,
  } = actions;

  return useRef({
    selectFromToken,
    quoteAction,
    resumeQuoteAction,
    replayDeferredQuote,
    requireManualQuoteRefresh,
    selectToToken,
    selectRecentTokenPair,
    applySwapTabPrefill,
    advanceSwapTabPrefillEditRevision,
    restoreApprovedSwapDraft,
    applyTwapProtectionPrefill,
    setSwapUserInputAmount,
    beginStockRecentTokenPairPick,
    markRecentTokenPairSelection,
    endRecentTokenPairAttribution,
    selectStockExecutionTokens,
    alternationToken,
    syncNetworksSort,
    catchSwapTokensMap,
    cleanQuoteInterval,
    tokenListFetchAction,
    checkSwapWarning,
    invalidateSwapWarningCheck,
    loadSwapSelectTokenDetail,
    requestSelectedTokenBalanceRefresh,
    quoteEventHandler,
    swapLoadAllNetworkTokenList,
    closeQuoteEvent,
    swapTypeSwitchAction,
    needChangeToken,
    limitOrderMarketPriceIntervalAction,
    cleanLimitOrderMarketPriceInterval,
    swapProTokenMarketDetailFetchAction,
    swapProLoadSupportNetworksTokenList,
    updateSwapProPositionTokenBalances,
    beginSwapProTokenBalanceRequest,
    isSwapProTokenBalanceRequestLatest,
    invalidateSwapProTokenBalanceRequest,
    finishSwapProTokenBalanceRequest,
    syncSwapProReceiveTokenDetail,
    quoteSpeedAction,
    retrySwapProMarketQuote,
    canPreviewSwapProMarketQuote,
    readScaledSwapLimitReviewAmounts,
    selectSwapProToken,
    initializeSwapProSelectToken,
    updateSwapProSelectTokenMetadata,
    clearSwapTokenCarryIntent,
    resetSwapTokenData,
    resetQuoteAction,
  });
};
