/* eslint-disable no-restricted-syntax */
// oxlint-disable preserve-caught-error
import { Semaphore } from 'async-mutex';
import axios from 'axios';
import BigNumber from 'bignumber.js';
import { EventSourcePolyfill } from 'event-source-polyfill';
import { cloneDeep, has, isEqual, omit } from 'lodash';

import {
  getBtcForkNetwork,
  validateBtcAddress,
} from '@onekeyhq/core/src/chains/btc/sdkBtc';
import {
  backgroundClass,
  backgroundMethod,
  toastIfError,
} from '@onekeyhq/shared/src/background/backgroundDecorators';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import { XMR_DECIMALS } from '@onekeyhq/shared/src/config/xmr';
import { USD_CURRENCY_ID } from '@onekeyhq/shared/src/consts/currencyConsts';
import {
  PERPS_DEPOSIT_IN_FLIGHT_LIMIT_MS,
  PERPS_NETWORK_ID,
} from '@onekeyhq/shared/src/consts/perp';
import {
  IMPL_BCH,
  IMPL_BTC,
  IMPL_DNX,
  IMPL_DOGE,
  IMPL_KASPA,
  IMPL_LIGHTNING,
  IMPL_LTC,
  IMPL_NEURAI,
  IMPL_NEXA,
  IMPL_TBTC,
  IMPL_XMR,
  IMPL_ZCASH,
} from '@onekeyhq/shared/src/engine/engineConsts';
import {
  InvalidAddress,
  OneKeyError,
  OneKeyLocalError,
} from '@onekeyhq/shared/src/errors';
import { isLocallyCreatedSwapReviewSigningFailure } from '@onekeyhq/shared/src/errors/swapReviewQuoteExpired';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import EventSource from '@onekeyhq/shared/src/eventSource';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  createApiAvailabilityTiming,
  reportApiAvailabilityStream,
} from '@onekeyhq/shared/src/request/availabilityMetrics';
import type { IApiAvailabilityTiming } from '@onekeyhq/shared/src/request/availabilityMetrics';
import { withCustomUAHeaders } from '@onekeyhq/shared/src/request/customUA';
import { getRequestHeaders } from '@onekeyhq/shared/src/request/Interceptor';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import {
  memoizee,
  shareAsyncRead,
} from '@onekeyhq/shared/src/utils/cacheUtils';
import type { ISharedAsyncRead } from '@onekeyhq/shared/src/utils/cacheUtils';
import {
  buildRecoveredEarnSwapHistory,
  isEarnSwapRecovery,
} from '@onekeyhq/shared/src/utils/earnSwapRecovery';
import { prunePerpsDepositHistoryConfirmationMarkers } from '@onekeyhq/shared/src/utils/hyperliquidDepositUtils';
import {
  buildSwapLiveActivitySnapshot,
  getSwapLiveActivityOrderKey,
} from '@onekeyhq/shared/src/utils/liveActivityUtils';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import type { INumberFormatProps } from '@onekeyhq/shared/src/utils/numberUtils';
import {
  formatBalance,
  numberFormat,
} from '@onekeyhq/shared/src/utils/numberUtils';
import { isStockPayTokenSymbol } from '@onekeyhq/shared/src/utils/stockTokenVariant';
import { equalsIgnoreCase } from '@onekeyhq/shared/src/utils/stringUtils';
import {
  getSwapHistoryNetworkIdsToEnrich,
  normalizeSwapHistoryNetworkInfo,
} from '@onekeyhq/shared/src/utils/swapHistoryNetworkUtils';
import type {
  IPrivateSendHistorySource,
  ISwapHistoryClearOptions,
} from '@onekeyhq/shared/src/utils/swapHistoryUtils';
import {
  getSwapHistoryDisplayFromAmount,
  getSwapHistoryDisplayToAmount,
  getSwapProviderOrderIdFromContext,
  isPrivateSendSwapHistoryItem,
  isSamePrivateSendSwapHistoryItem,
  isSwapHistoryTerminalStatus,
  matchesEarnSwapDeposit,
  matchesPrivateSendHistorySource,
  shouldDeleteSwapHistoryItem,
} from '@onekeyhq/shared/src/utils/swapHistoryUtils';
import {
  getDenyBridgeProviderString,
  getDenySwapProviderString,
  hasUnifiedCrossChainSwapProviderManagers,
  mergeDenyProviderStrings,
} from '@onekeyhq/shared/src/utils/swapProviderManagerUtils';
import { capRecentTokenPairsPreservingOrder } from '@onekeyhq/shared/src/utils/swapRecentTokenPairsUtils';
import { buildSwapTokenSearchRequests } from '@onekeyhq/shared/src/utils/swapTokenSearchRequestUtils';
import {
  getSwapTwapRetainedAllowance,
  getSwapTwapSkippedParts,
  getSwapTwapTopUpAmount,
  getTwapExplorerUrl,
  isSwapTwapHistoryOrder,
  isSwapTwapOrderEnded,
  isSwapTwapOwnerAddress,
  isTwapFundingWindows,
  isTwapOrderAtomAmount,
  isTwapOrderDetail,
  isValidTokenDecimals,
  normalizeSwapTwapCowEventId,
  parseSwapTwapQuoteEvents,
  parseTwapOrderToken,
  sanitizeSwapTwapOrderImageUris,
} from '@onekeyhq/shared/src/utils/swapTwapUtils';
import {
  hasXmrMainnetPrimaryAddressShape,
  isXmrSwapNetwork,
  isXmrSwapProvider,
  isXmrUnavailableOnWeb,
} from '@onekeyhq/shared/src/utils/swapXmrUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import tokenRebaseUtils from '@onekeyhq/shared/src/utils/tokenRebaseUtils';
import { isHex64TokenContractOnNetwork } from '@onekeyhq/shared/src/utils/tokenSelectorCrossNetworkUtils';
import { shouldSendSwapLpTokenParam } from '@onekeyhq/shared/src/utils/tokenSelectorFilterUtils';
import {
  checkWrappedTokenPair,
  equalTokenNoCaseSensitive,
} from '@onekeyhq/shared/src/utils/tokenUtils';
import {
  EXT_UI_TO_BG_PORT_NAME,
  type IServerNetwork,
} from '@onekeyhq/shared/types';
import { EServiceEndpointEnum } from '@onekeyhq/shared/types/endpoint';
import {
  HYPERLIQUID_DEPOSIT_ADDRESS,
  USDC_TOKEN_INFO,
} from '@onekeyhq/shared/types/hyperliquid/perp.constants';
import type { IMarketTokenDetailData } from '@onekeyhq/shared/types/marketV2';
import type { ESigningScheme } from '@onekeyhq/shared/types/message';
import { DUST_SWEEP_THRESHOLDS } from '@onekeyhq/shared/types/swap/dustSweep';
import type { IDustSweepThreshold } from '@onekeyhq/shared/types/swap/dustSweep';
import type {
  ISwapProviderManager,
  ISwapServiceProvider,
} from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import {
  mevSwapNetworks,
  privateSendFallbackOrderIdPrefix,
  privateSendProvider,
  swapApprovingStateFetchInterval,
  swapDefaultSetTokens,
  swapHistoryStateFetchInterval,
  swapHistoryStateFetchRiceIntervalCount,
  swapQuoteEventTimeout,
  swapSpeedSwapApprovingStateFetchInterval,
} from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import {
  COW_VAULT_RELAYER_ADDRESS,
  ESwapTwapOrderStatus,
  ESwapTwapPartStatus,
  SWAP_TWAP_PROVIDER,
} from '@onekeyhq/shared/types/swap/twapTypes';
import type {
  ISwapTwapBuildTxResult,
  ISwapTwapEvmTx,
  ISwapTwapLocalOrder,
  ISwapTwapOrderState,
  ISwapTwapPreparedPlan,
  ISwapTwapQuoteParams,
  ISwapTwapQuoteResult,
} from '@onekeyhq/shared/types/swap/twapTypes';
import {
  EProtocolOfExchange,
  ESwapApproveTransactionStatus,
  ESwapDirectionType,
  ESwapFetchCancelCause,
  ESwapLimitOrderStatus,
  ESwapLimitOrderUpdateInterval,
  ESwapQuoteKind,
  ESwapQuoteSource,
  ESwapTabSwitchType,
  ESwapTradeSource,
  ESwapTxHistoryStatus,
} from '@onekeyhq/shared/types/swap/types';
import type {
  ESwapExtraStatus,
  IFetchBuildTxParams,
  IFetchBuildTxResponse,
  IFetchLimitOrderRes,
  IFetchQuotesParams,
  IFetchResponse,
  IFetchSwapQuoteParams,
  IFetchSwapTxHistoryStatusResponse,
  IFetchTokenDetailParams,
  IFetchTokenListParams,
  IFetchTokensParams,
  IFetchUSMarketStatusResult,
  ILMTronObject,
  IOKXTransactionObject,
  IPerpDepositQuoteResponse,
  IPopularTrading,
  ISpeedSwapConfig,
  ISwapApproveAllowanceResponse,
  ISwapApproveTransaction,
  ISwapCheckSupportResponse,
  ISwapInitParams,
  ISwapNativeTokenConfig,
  ISwapNetwork,
  ISwapNetworkBase,
  ISwapTips,
  ISwapToken,
  ISwapTokenBase,
  ISwapTxHistory,
} from '@onekeyhq/shared/types/swap/types';
import type { IFetchTokenDetailItem } from '@onekeyhq/shared/types/token';
import { EReplaceTxType } from '@onekeyhq/shared/types/tx';

import { withWebEntityLock } from '../dbs/simple/base/SimpleDbEntityBase';
import { matchesSwapHistoryDeposit } from '../dbs/simple/entity/SimpleDbEntitySwapHistory';
import {
  dustSweepPreferencesAtom,
  filterSwapHistoryPendingList,
  inAppNotificationAtom,
  perpsDepositOrderAtom,
  perpsDepositSendingAtom,
  settingsAtom,
  settingsPersistAtom,
  swapLimitOrdersLoadingAtom,
} from '../states/jotai/atoms';
import { isWalletSecretSearchInput } from '../utils/walletSecretSearchUtils';
import { vaultFactory } from '../vaults/factory';
import { isAddressWithheldFromBackend } from '../vaults/localWallet/isLocalWalletNetwork';

import ServiceBase from './ServiceBase';
import {
  isReplacedDeposit,
  markBlockedOrder,
  markReplacedDeposit,
} from './ServiceLiveActivity/replacementGuard';
import { liveActivityRemoteTracking } from './ServiceLiveActivity/subscriptionTransport';
import { assertUSDaiSwapBatch, verifyUSDaiSwap } from './ServiceSwap/usdAiSwap';
import {
  buildPerpDepositOrderStatusRequestParams,
  buildSwapReferralBuildTxParams,
  mergeSwapTokenLists,
  normalizeSwapTokenListCurrency,
  resolveSwapRequestAccountContext,
  shouldAttachSwapReferralBuildTxParams,
} from './ServiceSwap.utils';
import {
  COMPOSABLE_COW_ADDRESS,
  COMPOSABLE_COW_POLLER_ADDRESS,
  EVM_NATIVE_TOKEN_ADDRESS,
  VERIFIED_COW_TWAP_NETWORK_IDS,
  assertTwapCreateTxMatchesQuote,
  assertTwapDecimalsMatch,
  assertTwapMinPartLimitInRange,
  assertTwapRemoveTx,
  assertVerifiedTwapNetwork,
  assertVerifiedTwapToken,
  buildSwapTwapOrderId,
  computeComposableCowOrderHash,
  decodeTwapStaticInput,
  getKnownTwapDecimals,
  getTwapShed,
  isNativeTwapToken,
  isSameAddress,
  isTwapOrderPair,
  readVerifiedTwapPlan,
  resolveVerifiedTwapSpender,
  resolveVerifiedTwapWrappedToken,
  withVerifiedTwapToken,
} from './swapTwap/swapTwapContract';
import { getSwapHistoryStateTxIdParam } from './utils/swapHistoryStateUtils';
import {
  mergeSwapOrderHash,
  shouldEmitSwapHistoryBalanceUpdate,
  shouldShowSwapHistoryStatusToast,
  shouldUpdateSwapHistoryAfterTxState,
} from './utils/swapHistoryStatusUtils';
import {
  decideStockTopUpSource,
  getStockFundingTokenKey,
  getStockTopUpAssetFamily,
  isSameStockTopUpAsset,
  isStockFundingStableCandidate,
  isStockPayNetworkFunded,
  mergeStockFundingHoldings,
  parseStockTopUpShortfall,
  selectStockFundingToken,
  selectStockTopUpSource,
} from './utils/swapStockFundingUtils';

import type { IAllNetworkAccountInfo } from './ServiceAllNetwork/ServiceAllNetwork';
import type { ISwapTwapStaticInput } from './swapTwap/swapTwapContract';
import type { IStockFundingNetworkHoldings } from './utils/swapStockFundingUtils';
import type {
  IPerpsDepositOrderAtom,
  IPerpsDepositSending,
} from '../states/jotai/atoms';
import type { IApproveInfo, IPerpsDepositInfo } from '../vaults/types';

const SWAP_QUOTE_EVENTS_PATH = '/swap/v1/quote/events';
const SWAP_REFERRAL_LOOKUP_TIMEOUT_MS = 3000;
const SWAP_TOKEN_SEARCH_CANCELLATION_TTL_MS = 5 * 60 * 1000;
const SWAP_TOKEN_SEARCH_CANCELLATION_MAX_ENTRIES = 256;

type IStockFundingScanAccount = Pick<
  IAllNetworkAccountInfo,
  'networkId' | 'accountId' | 'apiAddress'
>;
type IStockFundingScan = {
  accounts: IStockFundingScanAccount[];
  canSwapOnTargetNetwork: boolean;
};

function withTwapSellDecimals(
  order: ISwapTwapLocalOrder,
  decimals: number,
): ISwapTwapLocalOrder {
  const shift = order.fromToken.decimals - decimals;
  if (!shift) return order;
  return {
    ...order,
    fromToken: { ...order.fromToken, decimals },
    // The cancel proof compares the atoms with the chain, so they stay the same.
    fromTokenAmount: new BigNumber(order.fromTokenAmount)
      .shiftedBy(shift)
      .toFixed(),
  };
}

function readSwapOrderId(value: unknown) {
  return typeof value === 'string' && value.length > 0 && value.trim() === value
    ? value
    : undefined;
}

type ITwapListItem = Partial<ISwapTwapOrderState> & {
  orderId?: unknown;
  manualCancel?: unknown;
  twapSupportUrl?: unknown;
  cowTwapHash: string;
  cowTwapSalt?: string;
  cowTwapStaticInput?: string;
  userAddress: string;
  networkId?: string;
  fromToken?: ISwapToken;
  toToken?: ISwapToken;
  fromAmount?: string;
  createdAt?: string | number;
  txId?: string;
  providerLogo?: string;
  twapState?: ISwapTwapOrderState | null;
};

function hasValidTwapFillCount(state: ISwapTwapOrderState) {
  return (
    Number.isSafeInteger(state.numberOfParts) &&
    state.numberOfParts > 0 &&
    Number.isSafeInteger(state.filledParts) &&
    state.filledParts >= 0 &&
    state.filledParts <= state.numberOfParts
  );
}

function mergeTwapSettlement(
  fills: ISwapTwapOrderState,
  ended: ISwapTwapOrderState,
): ISwapTwapOrderState {
  const settledParts = new Map(
    Array.isArray(ended.parts)
      ? ended.parts.map((part) => [part.index, part] as const)
      : [],
  );
  return {
    ...fills,
    status: ended.status,
    active: ended.active,
    // A terminal summary can't identify which individual windows settled.
    // Leave them unavailable for retry instead of displaying stale pending rows.
    fundingWindows: ended.fundingWindows,
    hasPartActivity: ended.hasPartActivity,
    skippedParts: ended.skippedParts,
    parts: (settledParts.size && Array.isArray(fills.parts)
      ? fills.parts
      : []
    ).map((part) => {
      if (
        part.status !== ESwapTwapPartStatus.PENDING &&
        part.status !== ESwapTwapPartStatus.OPEN
      ) {
        return part;
      }
      const settled = settledParts.get(part.index);
      return settled?.status === ESwapTwapPartStatus.CANCELLED ||
        settled?.status === ESwapTwapPartStatus.SKIPPED
        ? settled
        : part;
    }),
  };
}

function getStaleTwapReason(
  current?: ISwapTwapOrderState,
  incoming?: ISwapTwapOrderState,
) {
  if (!current || !incoming || !hasValidTwapFillCount(current))
    return undefined;
  if (current.filledParts !== incoming.filledParts) {
    return current.filledParts > incoming.filledParts ? 'fills' : undefined;
  }
  if (
    current.status === ESwapTwapOrderStatus.OPEN &&
    incoming.status === ESwapTwapOrderStatus.OPEN
  ) {
    // A slower list response must not reopen a window settled by a detail read.
    return getSwapTwapSkippedParts(current) > getSwapTwapSkippedParts(incoming)
      ? 'skips'
      : undefined;
  }
  return isSwapTwapOrderEnded(current.status) &&
    !isSwapTwapOrderEnded(incoming.status)
    ? 'settlement'
    : undefined;
}

function matchesListedTwapTerms(
  previous: ISwapTwapLocalOrder,
  listed: ISwapTwapLocalOrder,
) {
  const plan = readVerifiedTwapPlan(previous) ?? readVerifiedTwapPlan(listed);
  const state = listed.lastState;
  if (
    plan &&
    (!state ||
      state.numberOfParts !== plan.n ||
      state.timeBetweenParts !== plan.t ||
      state.partSellAmount !== plan.partSellAmount ||
      !new BigNumber(plan.partSellAmount)
        .times(plan.n)
        .eq(state.totalSellAmount))
  ) {
    return false;
  }
  return isTwapOrderPair(
    listed.fromToken,
    listed.toToken,
    plan ?? {
      sellToken: previous.fromToken.contractAddress,
      buyToken: previous.toToken.contractAddress || EVM_NATIVE_TOKEN_ADDRESS,
    },
  );
}

// The flat /twap-orders DTO encodes the CoW native buy address as an
// explicit empty string and omits isNative. Check the wire value before a
// missing/null address can be confused with it. Never infer a native sell.
function readListedTwapBuyToken(item: ITwapListItem) {
  const token = parseTwapOrderToken(item?.toToken);
  if (
    item?.toToken?.contractAddress === '' &&
    !item.twapState &&
    !item.cowTwapStaticInput &&
    item.buyToken === undefined &&
    token?.isNative === undefined &&
    token?.symbol === 'ETH' &&
    token.decimals === getKnownTwapDecimals(token)
  ) {
    return { ...token, isNative: true };
  }
  return token;
}

type ITwapWalletScope = { networkId?: string; userAddress: string };
type ITwapRefreshScope = ITwapWalletScope & { cowTwapHash?: string };
type ITwapWrapAttempt = { uuid: string; networkId: string; accountId: string };

// The shared Swap service also starts on non-trading pages.
const loadTwapProof = () => import('./swapTwap/swapTwapProof');

type ISwapBuildTxContext = {
  accountId?: string;
  protocol: EProtocolOfExchange;
  referralBuildTxParams: ReturnType<typeof buildSwapReferralBuildTxParams>;
  walletTypeHeader: { 'X-OneKey-Wallet-Type': string };
};

const formatter: INumberFormatProps = {
  formatter: 'balance',
};

const SWAP_HISTORY_PERSIST_MAX_ATTEMPTS = 3;
const SWAP_HISTORY_PERSIST_RETRY_MIN_TIMEOUT_MS = timerUtils.getTimeDurationMs({
  seconds: 1,
});
const SWAP_HISTORY_DURABLE_RETRY_MIN_TIMEOUT_MS = timerUtils.getTimeDurationMs({
  seconds: 1,
});
const SWAP_HISTORY_DURABLE_RETRY_MAX_TIMEOUT_MS = timerUtils.getTimeDurationMs({
  seconds: 30,
});
// Bounded because storage can stay unavailable indefinitely, and this queue is
// the one place a broadcast swap is held outside any store.
const SWAP_HISTORY_DURABLE_RETRY_MAX_ENTRIES = 50;

type ICheckStableCoinsListParamsItem = {
  networkId: string;
  contractAddressList: string[];
};

type ICheckStableCoinsListResultItem = {
  contractAddress: string;
  isStableCoin: boolean;
};

type ICheckStableCoinsListItem = {
  networkId: string;
  results: ICheckStableCoinsListResultItem[];
};

type IPrivateSendOrderDetail = {
  protocol?: EProtocolOfExchange;
  kind?: ESwapQuoteKind;
  changellyOrder?: IFetchBuildTxResponse['changellyOrder'];
  rocketXOrderId?: string;
  providerInfo?: ISwapTxHistory['swapInfo']['provider'];
  fromAmount?: string;
  fromToken?: ISwapTokenBase;
  toToken?: ISwapTokenBase;
  toAmount?: string;
  percentageFee?: number;
  protocolFee?: number;
  instantRate?: string;
  state?: ESwapTxHistoryStatus | 'created';
  extraStatus?: ESwapExtraStatus;
  stateDetail?: string;
  txId?: string;
  swapOrderHash?: IFetchSwapTxHistoryStatusResponse['swapOrderHash'];
  orderId?: string;
  createdAt?: string;
  updatedAt?: string;
};

type IPrivateSendStatusSource = 'stateTx' | 'orderDetail';

type ISwapHistoryFeeUpdate = Pick<
  ISwapTxHistory['txInfo'],
  'gasFeeInNative' | 'gasFeeFiatValue'
>;

type IFetchSwapHistoryStatusResult = {
  orderDetail?: IPrivateSendOrderDetail;
  txStatusRes?: IFetchSwapTxHistoryStatusResponse;
  shouldPreserveExistingExtraStatus?: boolean;
};

function normalizePrivateSendOrderDetailState(
  state?: IPrivateSendOrderDetail['state'],
) {
  if (!state) {
    return undefined;
  }
  if (state === 'created') {
    return ESwapTxHistoryStatus.PENDING;
  }
  return Object.values(ESwapTxHistoryStatus).includes(state)
    ? state
    : undefined;
}

function getPrivateSendOrderDetailTime(value?: string) {
  if (!value) {
    return undefined;
  }
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : undefined;
}

function mergePrivateSendOrderDetailToken({
  currentToken,
  orderDetailToken,
}: {
  currentToken: ISwapToken;
  orderDetailToken?: ISwapTokenBase;
}): ISwapToken {
  if (!orderDetailToken) {
    return currentToken;
  }
  const isSameToken = equalTokenNoCaseSensitive({
    token1: currentToken,
    token2: orderDetailToken,
  });
  return {
    ...currentToken,
    ...orderDetailToken,
    price: isSameToken ? currentToken.price : undefined,
  };
}

function getPrivateSendOrderDetailTxState(
  orderDetail?: IPrivateSendOrderDetail | null,
): IFetchSwapTxHistoryStatusResponse | undefined {
  if (!orderDetail) {
    return undefined;
  }
  const state = normalizePrivateSendOrderDetailState(orderDetail.state);
  if (!state) {
    return undefined;
  }
  return {
    state,
    extraStatus: orderDetail.extraStatus,
    stateDetail: orderDetail.stateDetail,
    txId: orderDetail.txId,
    dealReceiveAmount: orderDetail.toAmount,
    swapOrderHash: orderDetail.swapOrderHash,
  };
}

function mergePrivateSendOrderDetailToSwapHistory({
  item,
  orderDetail,
}: {
  item: ISwapTxHistory;
  orderDetail: IPrivateSendOrderDetail;
}): ISwapTxHistory {
  const created = getPrivateSendOrderDetailTime(orderDetail.createdAt);
  const updated = getPrivateSendOrderDetailTime(orderDetail.updatedAt);
  const state = normalizePrivateSendOrderDetailState(orderDetail.state);
  return {
    ...item,
    protocol: orderDetail.protocol ?? item.protocol,
    status: state ?? item.status,
    extraStatus: orderDetail.extraStatus ?? item.extraStatus,
    stateDetail: orderDetail.stateDetail ?? item.stateDetail,
    swapOrderHash: orderDetail.swapOrderHash ?? item.swapOrderHash,
    baseInfo: {
      ...item.baseInfo,
      fromAmount: orderDetail.fromAmount ?? item.baseInfo.fromAmount,
      toAmount: orderDetail.toAmount ?? item.baseInfo.toAmount,
      fromToken: mergePrivateSendOrderDetailToken({
        currentToken: item.baseInfo.fromToken,
        orderDetailToken: orderDetail.fromToken,
      }),
      toToken: mergePrivateSendOrderDetailToken({
        currentToken: item.baseInfo.toToken,
        orderDetailToken: orderDetail.toToken,
      }),
    },
    txInfo: {
      ...item.txInfo,
      txId: orderDetail.txId ?? item.txInfo.txId,
      orderId: orderDetail.orderId ?? item.txInfo.orderId,
      useOrderId: item.txInfo.useOrderId,
    },
    swapInfo: {
      ...item.swapInfo,
      provider: orderDetail.providerInfo ?? item.swapInfo.provider,
      instantRate: orderDetail.instantRate ?? item.swapInfo.instantRate,
      oneKeyFee: orderDetail.percentageFee ?? item.swapInfo.oneKeyFee,
      protocolFee: orderDetail.protocolFee ?? item.swapInfo.protocolFee,
      orderId: orderDetail.orderId ?? item.swapInfo.orderId,
    },
    ctx: {
      ...(typeof item.ctx === 'object' && item.ctx !== null ? item.ctx : {}),
      ...(orderDetail.rocketXOrderId
        ? { rocketXOrderId: orderDetail.rocketXOrderId }
        : {}),
      ...(orderDetail.changellyOrder?.payinAddress
        ? { payinAddress: orderDetail.changellyOrder.payinAddress }
        : {}),
    },
    date: {
      created: created ?? item.date.created,
      updated: updated ?? item.date.updated,
    },
  };
}

function isPrivateSendProtocol(protocol?: string) {
  return (
    protocol === ESwapTabSwitchType.PRIVATE_SEND ||
    protocol === EProtocolOfExchange.PRIVATE_SEND
  );
}

function isStockProtocol(protocol?: string) {
  return (
    protocol === ESwapTabSwitchType.STOCK ||
    protocol === EProtocolOfExchange.STOCK
  );
}

function getProtocolOfExchangeFromSwapTab(
  protocol?: string,
): EProtocolOfExchange {
  if (
    protocol === ESwapTabSwitchType.LIMIT ||
    protocol === EProtocolOfExchange.LIMIT
  ) {
    return EProtocolOfExchange.LIMIT;
  }
  if (
    protocol === ESwapTabSwitchType.TWAP ||
    protocol === EProtocolOfExchange.TWAP
  ) {
    return EProtocolOfExchange.TWAP;
  }
  if (isPrivateSendProtocol(protocol)) {
    return EProtocolOfExchange.PRIVATE_SEND;
  }
  if (isStockProtocol(protocol)) {
    return EProtocolOfExchange.STOCK;
  }
  return EProtocolOfExchange.SWAP;
}

function getPrivateSendPayinAddressFromCtx(ctx: unknown) {
  const payinAddress = (ctx as { payinAddress?: unknown } | undefined)
    ?.payinAddress;
  return typeof payinAddress === 'string' && payinAddress
    ? payinAddress
    : undefined;
}

function isPrivateSendFallbackOrderId(orderId?: string) {
  return orderId?.startsWith(privateSendFallbackOrderIdPrefix) ?? false;
}

function getSwapHistoryStateReceivedAddress({
  swapTxHistory,
  isPrivateSendHistory,
}: {
  swapTxHistory: ISwapTxHistory;
  isPrivateSendHistory: boolean;
}) {
  if (!isPrivateSendHistory) {
    if (
      isXmrSwapNetwork(swapTxHistory.baseInfo.toToken.networkId) &&
      !isXmrSwapNetwork(swapTxHistory.baseInfo.fromToken.networkId) &&
      isXmrSwapProvider(swapTxHistory.swapInfo.provider.provider)
    ) {
      return undefined;
    }
    return swapTxHistory.txInfo.receiver || undefined;
  }
  return (
    getPrivateSendPayinAddressFromCtx(swapTxHistory.ctx) ||
    swapTxHistory.txInfo.receiver ||
    undefined
  );
}

function getXmrSwapRequestAddress({
  fromToken,
  toToken,
  userAddress,
  receivingAddress,
  protocol,
  kind,
}: {
  fromToken: ISwapToken;
  toToken: ISwapToken;
  userAddress?: string;
  receivingAddress?: string;
  protocol: EProtocolOfExchange;
  kind?: ESwapQuoteKind;
}) {
  const isSource = isXmrSwapNetwork(fromToken.networkId);
  const isDestination = isXmrSwapNetwork(toToken.networkId);
  if (
    (!isSource && hasXmrMainnetPrimaryAddressShape(userAddress)) ||
    (!isDestination && hasXmrMainnetPrimaryAddressShape(receivingAddress))
  ) {
    throw new InvalidAddress();
  }
  if (!isSource && !isDestination) return undefined;
  const token = isSource ? fromToken : toToken;
  if (
    platformEnv.isWeb ||
    protocol !== EProtocolOfExchange.SWAP ||
    kind === ESwapQuoteKind.BUY ||
    (isSource && isDestination) ||
    !token.isNative
  ) {
    throw new OneKeyLocalError('Unsupported XMR swap route');
  }
  const address = isSource ? userAddress : receivingAddress;
  if (!hasXmrMainnetPrimaryAddressShape(address)) throw new InvalidAddress();
  return { address, isSource, networkId: token.networkId };
}

function getSwapHistoryStateOrderId({
  swapTxHistory,
  isPrivateSendHistory,
}: {
  swapTxHistory: ISwapTxHistory;
  isPrivateSendHistory: boolean;
}) {
  const orderId = isPrivateSendHistory
    ? (swapTxHistory.swapInfo.orderId ?? swapTxHistory.txInfo.orderId)
    : swapTxHistory.swapInfo.orderId;
  if (!isPrivateSendHistory) {
    return orderId;
  }
  const rocketXOrderId = getSwapProviderOrderIdFromContext(
    privateSendProvider,
    swapTxHistory.ctx,
  );
  return orderId &&
    orderId !== rocketXOrderId &&
    !isPrivateSendFallbackOrderId(orderId)
    ? orderId
    : undefined;
}

function getPrivateSendAnalyticsFinalStatus(status: ESwapTxHistoryStatus) {
  if (
    status === ESwapTxHistoryStatus.SUCCESS ||
    status === ESwapTxHistoryStatus.PARTIALLY_FILLED
  ) {
    return 'done';
  }
  return isSwapHistoryTerminalStatus(status) ? 'failed' : undefined;
}

function getPrivateSendHistoryDurationSeconds(swapTxHistory: ISwapTxHistory) {
  const createdAt = swapTxHistory.date.created;
  if (!Number.isFinite(createdAt)) {
    return undefined;
  }
  return Math.max(0, Math.floor((Date.now() - createdAt) / 1000));
}

function getPrivateSendFinalFailedReason(swapTxHistory: ISwapTxHistory) {
  const reason = swapTxHistory.extraStatus ?? swapTxHistory.stateDetail;
  if (reason === undefined || reason === null) {
    return undefined;
  }
  return String(reason);
}

function trackPrivateSendOrderFinalStatusIfNeeded({
  isPrivateSendHistory,
  previousSwapTxHistory,
  currentSwapTxHistory,
}: {
  isPrivateSendHistory: boolean;
  previousSwapTxHistory: ISwapTxHistory;
  currentSwapTxHistory: ISwapTxHistory;
}) {
  if (
    !isPrivateSendHistory ||
    isSwapHistoryTerminalStatus(previousSwapTxHistory.status)
  ) {
    return;
  }
  const finalStatus = getPrivateSendAnalyticsFinalStatus(
    currentSwapTxHistory.status,
  );
  if (!finalStatus) {
    return;
  }
  defaultLogger.transaction.send.sendPrivateOrderFinalStatus({
    orderId:
      currentSwapTxHistory.swapInfo.orderId ??
      currentSwapTxHistory.txInfo.orderId,
    finalStatus,
    failedReason:
      finalStatus === 'failed'
        ? getPrivateSendFinalFailedReason(currentSwapTxHistory)
        : undefined,
    provider: currentSwapTxHistory.swapInfo.provider.provider,
    network:
      currentSwapTxHistory.baseInfo.fromToken.networkId ??
      currentSwapTxHistory.baseInfo.fromNetwork?.networkId,
    tokenSymbol: currentSwapTxHistory.baseInfo.fromToken.symbol,
    receivedTokenSymbol: currentSwapTxHistory.baseInfo.toToken.symbol,
    sendAmount: currentSwapTxHistory.baseInfo.fromAmount,
    receivedAmount:
      finalStatus === 'done'
        ? currentSwapTxHistory.baseInfo.toAmount
        : undefined,
    duration: getPrivateSendHistoryDurationSeconds(currentSwapTxHistory),
  });
}

function matchesTwapFundingTargetAccount(
  account:
    | Pick<IStockFundingScanAccount, 'accountId' | 'apiAddress'>
    | undefined,
  twapTarget?: NonNullable<ISwapInitParams['stockFunding']>['twapTarget'],
): boolean {
  return (
    !twapTarget ||
    (account?.accountId === twapTarget.accountId &&
      equalsIgnoreCase(account.apiAddress, twapTarget.address))
  );
}

@backgroundClass()
export default class ServiceSwap extends ServiceBase {
  private readonly tokenListSemaphore = new Semaphore(6);

  private readonly foregroundTokenListQueue: (() => Promise<void>)[] = [];

  private readonly backgroundTokenListQueue: (() => Promise<void>)[] = [];

  private readonly tokenSearchControllers = new Map<
    string,
    Set<AbortController>
  >();

  private readonly canceledTokenSearchRequests = new Map<string, number>();

  private _checkTokenApproveAllowanceAbortController?: AbortController;

  private _perpDepositQuoteController?: AbortController;

  private _quoteEventSources = new Map<
    string,
    {
      eventSource?: EventSource;
      eventSourcePolyfill?: EventSourcePolyfill;
      availabilityTiming?: IApiAvailabilityTiming;
    }
  >();

  private _activeQuoteEventRequestIds = new Set<string>();
  private _isolatedQuoteEventRequestIds = new Set<string>();

  private _quoteEventRequestSequence = 0;

  private _tokenDetailAbortControllerMap: Record<
    ESwapDirectionType,
    AbortController | undefined
  > = { from: undefined, to: undefined };

  private historyStateIntervals: Record<string, ReturnType<typeof setTimeout>> =
    {};

  private limitOrderStateInterval: ReturnType<typeof setTimeout> | null = null;

  private swapLimitOrdersFetchMutex = new Semaphore(1);

  private perpDepositOrderFetchLoopInterval: ReturnType<
    typeof setTimeout
  > | null = null;

  private perpDepositOrderFetchLoopIntervalTimeout = 1000;

  private historyCurrentStateIntervalIds: string[] = [];

  private pendingSwapHistoryDeletes = new Map<string, number>();

  private liveActivityStatusRequests = new Map<
    string,
    {
      promise: Promise<void>;
      shouldScheduleNextFetch: boolean;
      shouldShowToast: boolean;
      close: () => void;
    }
  >();

  private historyStateIntervalCountMap: Record<string, number> = {};

  // Keep durable history and its non-persisted notification projection linear.
  private swapHistoryMutationMutex = new Semaphore(1);

  /**
   * Broadcast swaps whose durable write failed outright. The service owns an
   * independent backoff timer until every queued item reaches storage.
   *
   * The pending atom cannot stand in for this list. The reconcile rebuilds that
   * atom from the very store the write failed against, so a non-durable item is
   * evicted from it and its absence there proves nothing. Holding the item here
   * is also why the delete paths have to clear it: a queued retry must never
   * reinstate a history the user cleared in the meantime.
   *
   * In-memory because an unavailable store cannot persist its own retry. The
   * timer keeps the payload alive for this service runtime; runtime teardown
   * owns final timer cleanup when the JS heap is destroyed.
   */
  private swapHistoryDurableRetryQueue = new Map<string, ISwapTxHistory>();

  private swapHistoryDurableRetryTimer?: ReturnType<typeof setTimeout>;

  private swapHistoryDurableRetryTimeoutMs =
    SWAP_HISTORY_DURABLE_RETRY_MIN_TIMEOUT_MS;

  private _crossChainReceiveTxBlockNotificationMap: Record<string, boolean> =
    {};

  // cache for limit order
  private _swapSupportNetworks: ISwapNetwork[] = [];

  private swapSupportNetworksCacheTime = 0;

  private swapSupportNetworksTtl = 1000 * 60 * 120;

  private async getSwapReferralBuildTxParams({
    accountId,
    protocol,
  }: {
    accountId?: string;
    protocol: EProtocolOfExchange;
  }) {
    if (!accountId || !shouldAttachSwapReferralBuildTxParams(protocol)) {
      return buildSwapReferralBuildTxParams();
    }
    // Referral attribution is best effort and must not block building a swap.
    const referralInfo = await this.backgroundApi.serviceReferralCode
      .getBoundEvmReferralCodeWalletInfo({
        accountId,
        requestTimeoutMs: SWAP_REFERRAL_LOOKUP_TIMEOUT_MS,
      })
      .catch(() => undefined);
    return buildSwapReferralBuildTxParams(referralInfo);
  }

  @backgroundMethod()
  async prepareSwapBuildTxContext({
    accountId,
    protocol,
  }: {
    accountId?: string;
    protocol: EProtocolOfExchange;
  }): Promise<ISwapBuildTxContext> {
    const [referralBuildTxParams, walletTypeHeader] = await Promise.all([
      this.getSwapReferralBuildTxParams({ accountId, protocol }),
      this.backgroundApi.serviceAccountProfile._getWalletTypeHeader({
        accountId,
      }) as Promise<ISwapBuildTxContext['walletTypeHeader']>,
    ]);
    return { accountId, protocol, referralBuildTxParams, walletTypeHeader };
  }

  private _limitOrderCurrentAccountId?: string;

  private approvingInterval: ReturnType<typeof setTimeout> | undefined;

  private approvingIntervalCount = 0;

  // Invalidates receipts from an older polling loop, even for the same tx.
  private approvingPollingRequestId = 0;

  private speedSwapApprovingInterval: ReturnType<typeof setTimeout> | undefined;

  private speedSwapApprovingIntervalCount = 0;

  private _swapHistoryNetworkRepairPromise?: Promise<ISwapTxHistory[]>;

  constructor({ backgroundApi }: { backgroundApi: any }) {
    super({ backgroundApi });
  }

  private readonly dustSweepThresholdWrites = new Semaphore(1);

  @backgroundMethod()
  @toastIfError()
  async setDustSweepThreshold(threshold: IDustSweepThreshold) {
    if (!DUST_SWEEP_THRESHOLDS.includes(threshold)) {
      throw new OneKeyLocalError('Invalid Dust Sweep threshold');
    }
    await this.dustSweepThresholdWrites.runExclusive(async () => {
      const { jotaiInit } = await import('../states/jotai/jotaiInit');
      await jotaiInit();
      const { writeDustSweepThreshold } =
        await import('./ServiceSwap/dustSweepThresholdStorage');
      const environment = await travelModeManager.getRuntimeEnvironment();
      await environment.commands.run(async () => {
        await writeDustSweepThreshold(threshold);
        await dustSweepPreferencesAtom.set({ ready: true, threshold });
      });
    });
  }

  // --------------------- fetch
  @backgroundMethod()
  async cancelCheckTokenApproveAllowance() {
    if (this._checkTokenApproveAllowanceAbortController) {
      this._checkTokenApproveAllowanceAbortController.abort();
      this._checkTokenApproveAllowanceAbortController = undefined;
    }
  }

  @backgroundMethod()
  async cancelFetchPerpDepositQuote() {
    if (this._perpDepositQuoteController) {
      this._perpDepositQuoteController.abort();
      this._perpDepositQuoteController = undefined;
    }
  }

  private removeQuoteEventSourceListeners(quoteRequestId: string) {
    const sources = this._quoteEventSources.get(quoteRequestId);
    if (sources?.eventSource) {
      sources.eventSource.removeAllEventListeners();
    }
    if (sources?.eventSourcePolyfill) {
      sources.eventSourcePolyfill.onmessage = null;
      sources.eventSourcePolyfill.onerror = null;
      sources.eventSourcePolyfill.onopen = null;
    }
  }

  @backgroundMethod()
  async cancelFetchQuoteEvents(quoteRequestId?: string) {
    const requestIds = quoteRequestId
      ? [quoteRequestId]
      : Array.from(
          new Set([
            ...this._activeQuoteEventRequestIds,
            ...this._quoteEventSources.keys(),
          ]),
        ).filter(
          (requestId) => !this._isolatedQuoteEventRequestIds.has(requestId),
        );
    for (const requestId of requestIds) {
      this._activeQuoteEventRequestIds.delete(requestId);
      this._isolatedQuoteEventRequestIds.delete(requestId);
      const sources = this._quoteEventSources.get(requestId);
      reportApiAvailabilityStream(sources?.availabilityTiming, 'abandoned');
      this.removeQuoteEventSourceListeners(requestId);
      sources?.eventSource?.close();
      sources?.eventSourcePolyfill?.close();
      this._quoteEventSources.delete(requestId);
    }
  }

  @backgroundMethod()
  async cancelFetchTokenDetail(direction?: ESwapDirectionType) {
    if (direction && this._tokenDetailAbortControllerMap) {
      if (has(this._tokenDetailAbortControllerMap, direction)) {
        this._tokenDetailAbortControllerMap[direction]?.abort();
        delete this._tokenDetailAbortControllerMap[direction];
      }
    }
  }

  private swapNetworksReads = new Map<
    string,
    ISharedAsyncRead<IFetchResponse<ISwapNetworkBase[]>>
  >();

  private swapProvidersReads = new Map<
    string,
    ISharedAsyncRead<ISwapServiceProvider[]>
  >();

  private swapProviderNetworksReads = new Map<
    string,
    ISharedAsyncRead<Pick<ISwapNetworkBase, 'networkId'>[]>
  >();

  private async getSwapCatalogReadKey(
    endpoint: string | undefined,
    provider?: string,
  ) {
    const settings = await settingsPersistAtom.get();
    return JSON.stringify([
      endpoint,
      provider,
      settings?.locale,
      settings?.currencyInfo?.id,
      settings?.theme,
    ]);
  }

  @backgroundMethod()
  @toastIfError()
  async fetchSwapNetworks(options?: {
    refreshClientNetworks?: boolean;
    autoHandleError?: boolean;
  }): Promise<ISwapNetwork[]> {
    try {
      const protocol = EProtocolOfExchange.ALL;
      const requestParams = {
        protocol,
      };
      const client = await this.getClient(EServiceEndpointEnum.Swap);
      const key = await this.getSwapCatalogReadKey(client.defaults?.baseURL);
      const request = shareAsyncRead(
        this.swapNetworksReads,
        key,
        async () => {
          const response = await client.get<IFetchResponse<ISwapNetworkBase[]>>(
            '/swap/v1/networks',
            // Bound transport separately from the UI's default-token wait budget.
            { params: requestParams, timeout: 10_000 },
          );
          return response.data;
        },
        (response) => (response?.data?.length ? 4000 : 0),
      );
      const catalogRead = this.swapNetworksReads.get(key);
      const data = await request.catch((error: unknown) => {
        // Each caller owns its toast policy, which mutates the error.
        if (
          catalogRead &&
          catalogRead.consumers > 1 &&
          error instanceof Error
        ) {
          const callerError = new Error(error.message);
          Object.setPrototypeOf(callerError, Object.getPrototypeOf(error));
          Object.defineProperties(
            callerError,
            Object.getOwnPropertyDescriptors(error),
          );
          throw callerError;
        }
        throw error;
      });
      const allClientSupportNetworks =
        await this.backgroundApi.serviceNetwork.getAllNetworks({
          clearCache: options?.refreshClientNetworks,
        });
      const deFiEnabledNetworksMapState =
        await this.backgroundApi.serviceDeFi.getDeFiEnabledNetworksMapState({
          syncIfEmpty: false,
        });
      const swapNetworks = data?.data
        ?.map((network) => {
          const isXmr = isXmrSwapNetwork(network.networkId);
          if (
            isXmr &&
            (platformEnv.isWeb || network.supportCrossChainSwap !== true)
          ) {
            return null;
          }
          const clientNetwork = allClientSupportNetworks.networks.find(
            (n) => n.id === network.networkId,
          );
          if (clientNetwork) {
            return {
              name: clientNetwork.name,
              symbol: clientNetwork.symbol,
              shortcode: clientNetwork.shortcode,
              logoURI: clientNetwork.logoURI,
              backendIndex: clientNetwork.backendIndex ?? false,
              ...(deFiEnabledNetworksMapState.isReady
                ? {
                    isDeFiEnabled:
                      !!deFiEnabledNetworksMapState.enabledNetworksMap[
                        network.networkId
                      ],
                  }
                : {}),
              networkId: network.networkId,
              isL2: network.isL2 ?? false,
              ...(network.parentNetworkId
                ? { parentNetworkId: network.parentNetworkId }
                : {}),
              defaultSelectToken: network.defaultSelectToken,
              defaultSelectTokenDetail: network.defaultSelectTokenDetail,
              supportCrossChainSwap: network.supportCrossChainSwap,
              supportSingleSwap: !isXmr && network.supportSingleSwap,
              supportLimit: !isXmr && network.supportLimit,
              supportTwap:
                !isXmr &&
                Boolean(
                  network.supportTwap &&
                  VERIFIED_COW_TWAP_NETWORK_IDS.has(network.networkId),
                ),
              supportPrivateSend: !isXmr && network.supportPrivateSend,
              supportStock: !isXmr && network.supportStock,
            };
          }
          return null;
        })
        .filter(Boolean);
      return swapNetworks ?? [];
    } catch (error) {
      if (options?.autoHandleError === false) {
        errorToastUtils.toastIfErrorDisable(error);
      }
      throw error;
    }
  }

  private runTokenListRequest<T>(
    request: () => Promise<T>,
    foreground: boolean,
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const queue = foreground
        ? this.foregroundTokenListQueue
        : this.backgroundTokenListQueue;
      queue.push(async () => {
        try {
          resolve(await request());
        } catch (error) {
          reject(error);
        }
      });
      // Semaphore tickets only reserve capacity. Choose the actual task when a
      // slot opens so queued wallet sweeps cannot delay a foreground search.
      void this.tokenListSemaphore
        .runExclusive(async () => {
          const next =
            this.foregroundTokenListQueue.shift() ??
            this.backgroundTokenListQueue.shift();
          await next?.();
        })
        .catch(reject);
    });
  }

  @backgroundMethod()
  async cancelSwapTokenSearch({ requestId }: { requestId: string }) {
    if (!requestId) return;
    this.pruneCanceledTokenSearchRequests();
    // Keep a bounded tombstone when cancellation reaches the background before
    // the corresponding service call has finished lazy initialization.
    this.canceledTokenSearchRequests.delete(requestId);
    this.canceledTokenSearchRequests.set(requestId, Date.now());
    this.pruneCanceledTokenSearchRequests();
    this.tokenSearchControllers
      .get(requestId)
      ?.forEach((controller) => controller.abort());
  }

  private pruneCanceledTokenSearchRequests() {
    const now = Date.now();
    for (const [requestId, canceledAt] of this.canceledTokenSearchRequests) {
      if (
        now - canceledAt >= SWAP_TOKEN_SEARCH_CANCELLATION_TTL_MS ||
        this.canceledTokenSearchRequests.size >
          SWAP_TOKEN_SEARCH_CANCELLATION_MAX_ENTRIES
      ) {
        this.canceledTokenSearchRequests.delete(requestId);
      }
    }
  }

  @backgroundMethod()
  async fetchSwapTokens(params: IFetchTokensParams): Promise<ISwapToken[]> {
    const requestId = params.keywords ? params.searchRequestId : undefined;
    const controller = requestId ? new AbortController() : undefined;
    if (requestId && controller) {
      this.pruneCanceledTokenSearchRequests();
      if (this.canceledTokenSearchRequests.has(requestId)) controller.abort();
      const controllers =
        this.tokenSearchControllers.get(requestId) ??
        new Set<AbortController>();
      controllers.add(controller);
      this.tokenSearchControllers.set(requestId, controllers);
    }
    try {
      return await this.fetchSwapTokensInternal(params, controller?.signal);
    } catch (error) {
      if (axios.isCancel(error)) {
        // eslint-disable-next-line no-restricted-syntax, onekey/no-raw-error -- needs standard Error cause semantics
        throw new Error('swap fetch token cancel', {
          cause: ESwapFetchCancelCause.SWAP_TOKENS_CANCEL,
        });
      }
      throw error;
    } finally {
      if (requestId && controller) {
        const controllers = this.tokenSearchControllers.get(requestId);
        controllers?.delete(controller);
        if (controllers?.size === 0) {
          this.tokenSearchControllers.delete(requestId);
        }
      }
    }
  }

  private async getXmrSwapSpendableBalance({
    networkId,
    accountId,
    accountAddress,
  }: {
    networkId: string;
    accountId?: string;
    accountAddress?: string;
  }): Promise<string | undefined> {
    if (!accountId || !accountAddress) return undefined;

    try {
      const address =
        await this.backgroundApi.serviceAccount.getAccountAddressForApi({
          networkId,
          accountId,
        });
      if (address !== accountAddress) return undefined;

      const balance =
        await this.backgroundApi.servicePrivacyChain.getLocalWalletAccountBalance(
          { networkId, accountId },
        );
      if (
        typeof balance?.spendable !== 'string' ||
        !/^\d+$/.test(balance.spendable)
      ) {
        return undefined;
      }
      return new BigNumber(balance.spendable)
        .shiftedBy(-XMR_DECIMALS)
        .toFixed();
    } catch {
      return undefined;
    }
  }

  private async applyLocalXmrSwapBalance({
    tokens,
    protocol,
    accountId,
    accountAddress,
  }: {
    tokens: ISwapToken[];
    protocol: EProtocolOfExchange;
    accountId?: string;
    accountAddress?: string;
  }): Promise<ISwapToken[]> {
    const xmrToken = tokens.find((token) => isXmrSwapNetwork(token.networkId));
    if (!xmrToken) return tokens;

    const xmrAvailable =
      !platformEnv.isWeb && protocol === EProtocolOfExchange.SWAP;
    const balanceParsed = xmrAvailable
      ? await this.getXmrSwapSpendableBalance({
          networkId: xmrToken.networkId,
          accountId,
          accountAddress,
        })
      : undefined;

    return tokens.flatMap((token) => {
      if (token.networkId !== xmrToken.networkId) return [token];
      if (
        !xmrAvailable ||
        token.contractAddress !== '' ||
        token.isNative !== true ||
        token.decimals !== XMR_DECIMALS
      ) {
        return [];
      }
      const price = new BigNumber(token.price ?? '');
      return [
        {
          ...token,
          accountAddress:
            balanceParsed === undefined ? undefined : accountAddress,
          balanceParsed,
          balanceMultiplier: undefined,
          reservationValue: undefined,
          fiatValue:
            balanceParsed !== undefined && price.isFinite() && price.gt(0)
              ? price.times(balanceParsed).toFixed()
              : undefined,
        },
      ];
    });
  }

  private async fetchSwapTokensInternal(
    {
      networkId,
      keywords,
      limit = 50,
      accountAddress,
      accountNetworkId,
      accountId,
      onlyAccountTokens,
      onlySwapTokens,
      isAllNetworkFetchAccountTokens,
      throwOnError,
      isTokenListPrefetch,
      tokenListPriority,
      protocol,
      lpToken,
      currency,
    }: IFetchTokensParams,
    signal?: AbortSignal,
  ): Promise<ISwapToken[]> {
    const throwIfCanceled = () => {
      if (signal?.aborted)
        throw new axios.CanceledError('Token search canceled');
    };
    throwIfCanceled();
    if (isWalletSecretSearchInput(keywords)) {
      return [];
    }
    const accountContext = resolveSwapRequestAccountContext({
      accountAddress,
      accountId,
      accountNetworkId,
      isAllNetworkFetchAccountTokens,
      isTravelMode: await travelModeManager.isActive(),
      onlyAccountTokens,
    });
    const targetNetworkId = networkId ?? getNetworkIdsMap().onekeyall;
    const requestProtocol = getProtocolOfExchangeFromSwapTab(protocol);
    const isXmrTarget = isXmrSwapNetwork(targetNetworkId);
    const isXmrAccount = isXmrSwapNetwork(accountContext.accountNetworkId);
    if (
      isXmrTarget &&
      (platformEnv.isWeb || requestProtocol !== EProtocolOfExchange.SWAP)
    ) {
      return [];
    }
    const withholdAccountContext =
      isXmrTarget ||
      isXmrAccount ||
      hasXmrMainnetPrimaryAddressShape(accountContext.accountAddress?.trim());
    const {
      accountAddress: requestAccountAddress,
      accountId: requestAccountId,
      accountNetworkId: requestAccountNetworkId,
      onlyAccountTokens: requestOnlyAccountTokens,
    } = withholdAccountContext ? {} : accountContext;
    const params: IFetchTokenListParams = {
      protocol: requestProtocol,
      networkId: targetNetworkId,
      keywords,
      limit,
      accountAddress: !networkUtils.isAllNetwork({ networkId: targetNetworkId })
        ? requestAccountAddress
        : undefined,
      accountNetworkId: requestAccountNetworkId,
      skipReservationValue: true,
      onlyAccountTokens: requestOnlyAccountTokens,
      onlySwapTokens,
      ...(shouldSendSwapLpTokenParam(lpToken) ? { lpToken } : {}),
    };
    const client = await this.getClient(EServiceEndpointEnum.Swap);
    const requestCurrency =
      currency ??
      (await settingsPersistAtom.get())?.currencyInfo?.id ??
      USD_CURRENCY_ID;
    if (
      requestAccountId &&
      requestAccountAddress &&
      networkId &&
      !networkUtils.isAllNetwork({
        networkId,
      })
    ) {
      try {
        const accountAddressForAccountId =
          await this.backgroundApi.serviceAccount.getAccountAddressForApi({
            accountId: requestAccountId,
            networkId,
          });
        if (
          equalsIgnoreCase(accountAddressForAccountId, requestAccountAddress)
        ) {
          params.accountXpub =
            await this.backgroundApi.serviceAccount.getAccountXpub({
              accountId: requestAccountId,
              networkId,
            });
        } else {
          // Drop stale addresses during network-switch races. The token list
          // endpoint treats accountAddress as optional and should not receive
          // another network's address.
          params.accountAddress = undefined;
          params.accountNetworkId = undefined;
          params.accountXpub = undefined;
        }
      } catch (e) {
        console.error(e);
      }

      if (requestProtocol !== EProtocolOfExchange.STOCK) {
        const withCheckInscription =
          await this.backgroundApi.serviceSetting.getEffectiveInscriptionProtection(
            {
              networkId,
              accountId: requestAccountId,
            },
          );
        params.withCheckInscription = withCheckInscription;
      }
    }
    try {
      throwIfCanceled();
      const requestConfig = {
        params,
        headers: {
          ...(await this.backgroundApi.serviceAccountProfile._getWalletTypeHeader(
            {
              accountId: requestAccountId,
            },
          )),
          'x-onekey-request-currency': requestCurrency,
        },
      };
      const requests = buildSwapTokenSearchRequests({
        params,
      });
      throwIfCanceled();
      const responses = await Promise.allSettled(
        requests.map(({ endpoint, params: requestParams }) => {
          const fetchTokens = () => {
            // A superseded search may have waited behind other requests. Never
            // spend a newly available slot sending its remaining requests.
            throwIfCanceled();
            return client.get<IFetchResponse<ISwapToken[]>>(endpoint, {
              ...requestConfig,
              params: requestParams,
              ...(signal ? { signal } : {}),
            });
          };
          // Reads asked once per network and shared through a cache run
          // outside the queue.
          if (tokenListPriority === 'unqueued') return fetchTokens();
          // Share one HTTP budget across providers, preloads and search rounds.
          // Failed requests release their slot through runExclusive.
          return this.runTokenListRequest(
            fetchTokens,
            Boolean(keywords) ||
              tokenListPriority === 'foreground' ||
              (tokenListPriority !== 'background' &&
                !isTokenListPrefetch &&
                !isAllNetworkFetchAccountTokens),
          );
        }),
      );
      throwIfCanceled();
      const canceledResponse = responses.find(
        (response) =>
          response.status === 'rejected' && axios.isCancel(response.reason),
      );
      if (canceledResponse?.status === 'rejected') {
        throw canceledResponse.reason;
      }
      const successfulResponses = responses.flatMap((response) =>
        response.status === 'fulfilled' ? [response.value] : [],
      );
      const failedResponse = responses.find(
        (response): response is PromiseRejectedResult =>
          response.status === 'rejected',
      );
      const tokens = mergeSwapTokenLists(
        successfulResponses.map(({ data }) => data?.data ?? []),
      );
      // An incomplete empty search cannot invalidate the last-good result.
      if (failedResponse && tokens.length === 0) {
        throw failedResponse.reason;
      }
      const localXmrAccount = isXmrTarget
        ? !accountContext.accountNetworkId || isXmrAccount
        : isXmrAccount &&
          networkUtils.isAllNetwork({ networkId: targetNetworkId });
      const tokensWithLocalBalance = await this.applyLocalXmrSwapBalance({
        tokens,
        protocol: requestProtocol,
        accountId: localXmrAccount ? accountContext.accountId : undefined,
        accountAddress: localXmrAccount
          ? accountContext.accountAddress
          : undefined,
      });
      throwIfCanceled();
      return normalizeSwapTokenListCurrency({
        tokens:
          withholdAccountContext && accountContext.onlyAccountTokens
            ? tokensWithLocalBalance.filter(
                (token) =>
                  isXmrSwapNetwork(token.networkId) &&
                  new BigNumber(token.balanceParsed ?? '').gt(0),
              )
            : tokensWithLocalBalance,
        currency: requestCurrency,
      });
    } catch (e) {
      if (axios.isCancel(e)) {
        throw e;
      } else {
        const error = e as { code: number; message: string; requestId: string };
        if (!isTokenListPrefetch) {
          void this.backgroundApi.serviceApp.showToast({
            method: 'error',
            title: error?.message,
            message: error?.requestId,
          });
        }
        if (throwOnError) {
          throw e;
        }
        return [];
      }
    }
  }

  @backgroundMethod()
  async getSupportSwapAllAccounts({
    indexedAccountId,
    otherWalletTypeAccountId,
    swapSupportNetworks,
  }: {
    indexedAccountId?: string;
    otherWalletTypeAccountId?: string;
    swapSupportNetworks: ISwapNetwork[];
  }) {
    const accountIdKey =
      indexedAccountId ?? otherWalletTypeAccountId ?? 'noAccountId';
    let swapSupportAccounts: IAllNetworkAccountInfo[] = [];
    let supportAccountsFetchFailed = false;
    if (indexedAccountId || otherWalletTypeAccountId) {
      try {
        const allNetAccountId = indexedAccountId
          ? (
              await this.backgroundApi.serviceAccount.getMockedAllNetworkAccount(
                {
                  indexedAccountId,
                },
              )
            ).id
          : (otherWalletTypeAccountId ?? '');
        // const accountsInfo: IAllNetworkAccountInfo[] = [];
        const { accountsInfo } =
          await this.backgroundApi.serviceAllNetwork.getAllNetworkAccounts({
            accountId: allNetAccountId,
            networkId: getNetworkIdsMap().onekeyall,
          });
        const noBtcAccounts = accountsInfo.filter(
          (networkDataString) =>
            !networkUtils.isBTCNetwork(networkDataString.networkId),
        );
        const btcAccounts = accountsInfo.filter((networkDataString) =>
          networkUtils.isBTCNetwork(networkDataString.networkId),
        );
        const btcAccountsWithMatchDeriveType = await Promise.all(
          btcAccounts.map(async (networkData) => {
            const globalDeriveType =
              await this.backgroundApi.serviceNetwork.getGlobalDeriveTypeOfNetwork(
                {
                  networkId: networkData.networkId,
                },
              );
            const btcNet = getBtcForkNetwork(
              networkUtils.getNetworkImpl({
                networkId: networkData.networkId,
              }),
            );
            const addressValidate = validateBtcAddress({
              network: btcNet,
              address: networkData.apiAddress,
            });
            if (addressValidate.isValid && addressValidate.encoding) {
              const deriveTypeRes =
                await this.backgroundApi.serviceNetwork.getDeriveTypeByAddressEncoding(
                  {
                    networkId: networkData.networkId,
                    encoding: addressValidate.encoding,
                  },
                );
              if (deriveTypeRes === globalDeriveType) {
                return networkData;
              }
            }
            return null;
          }),
        );
        const filteredAccounts = [
          ...noBtcAccounts,
          ...btcAccountsWithMatchDeriveType.filter(Boolean),
        ];
        swapSupportAccounts = filteredAccounts.filter((networkDataString) => {
          const { networkId: accountNetworkId } = networkDataString;
          return swapSupportNetworks.find(
            (network) => network.networkId === accountNetworkId,
          );
        });
      } catch (e) {
        supportAccountsFetchFailed = true;
        console.error(e);
      }
    }
    return { accountIdKey, swapSupportAccounts, supportAccountsFetchFailed };
  }

  @backgroundMethod()
  async fetchSwapTokenDetails({
    networkId,
    accountAddress,
    accountNetworkId,
    accountId,
    contractAddress,
    direction,
    currency,
    protocol = EProtocolOfExchange.SWAP,
    throwOnError = false,
    balanceMultiplier,
    requireFreshBalanceMultiplier = false,
    skipWalletEnrichment = false,
  }: {
    networkId: string;
    accountAddress?: string;
    accountNetworkId?: string;
    accountId?: string;
    contractAddress: string;
    direction?: ESwapDirectionType;
    currency?: string;
    protocol?: EProtocolOfExchange;
    throwOnError?: boolean;
    balanceMultiplier?: string;
    requireFreshBalanceMultiplier?: boolean;
    // For a contract address that is pasted text no token is known by yet
    // (fetchSwapTokensByHex64Contract): the Swap service alone is asked, and
    // its answer cannot send that text on to the Wallet service. A token
    // whose amounts need Wallet data is returned without a balance.
    skipWalletEnrichment?: boolean;
  }): Promise<ISwapToken[] | undefined> {
    // Capture this request's controller before any asynchronous preparation.
    // A successor can cancel it even while local balance or headers are pending.
    let fetchSignal: AbortSignal | undefined;
    if (
      direction === ESwapDirectionType.FROM ||
      direction === ESwapDirectionType.TO
    ) {
      const controller = new AbortController();
      this._tokenDetailAbortControllerMap[direction]?.abort();
      this._tokenDetailAbortControllerMap[direction] = controller;
      fetchSignal = controller.signal;
    }
    try {
      const accountContext = resolveSwapRequestAccountContext({
        accountAddress,
        accountNetworkId,
        accountId,
        isTravelMode: await travelModeManager.isActive(),
      });
      const isXmr = isXmrSwapNetwork(networkId);
      if (
        isXmr &&
        (platformEnv.isWeb ||
          protocol !== EProtocolOfExchange.SWAP ||
          contractAddress !== '')
      ) {
        return [];
      }
      const withholdAccountContext =
        isXmr ||
        isXmrSwapNetwork(accountContext.accountNetworkId) ||
        hasXmrMainnetPrimaryAddressShape(accountContext.accountAddress?.trim());
      const {
        accountAddress: requestAccountAddress,
        accountId: requestAccountId,
      } = withholdAccountContext ? {} : accountContext;
      const params: IFetchTokenDetailParams = {
        protocol,
        networkId,
        accountAddress: requestAccountAddress,
        contractAddress,
        currency,
      };
      const client = await this.getClient(EServiceEndpointEnum.Swap);
      if (requestAccountId && requestAccountAddress && networkId) {
        try {
          const accountAddressForAccountId =
            await this.backgroundApi.serviceAccount.getAccountAddressForApi({
              accountId: requestAccountId,
              networkId,
            });
          if (accountAddressForAccountId === requestAccountAddress) {
            params.xpub =
              await this.backgroundApi.serviceAccount.getAccountXpub({
                accountId: requestAccountId,
                networkId,
              });
          }
        } catch (e) {
          console.error(e);
        }
        const withCheckInscription =
          await this.backgroundApi.serviceSetting.getEffectiveInscriptionProtection(
            {
              networkId,
              accountId: requestAccountId,
            },
          );
        params.withCheckInscription = withCheckInscription;
      }
      if (fetchSignal?.aborted) {
        throw new axios.CanceledError('Token detail canceled');
      }
      const fetchWalletTokens = (
        walletAccountId: string,
        expectedAccountAddress: string,
      ) =>
        this.backgroundApi.serviceToken.fetchTokensDetails({
          accountId: walletAccountId,
          networkId,
          contractList: [contractAddress],
          expectedAccountAddress,
          withFrozenBalance: true,
          withCheckInscription: params.withCheckInscription,
        });
      // Wallet's account-bound answer is what makes a SOL/TON or scaled token
      // balance usable, so start it together with the Swap request rather than
      // chaining it after `/swap/v1/token/detail` returns.
      const walletTokensRequest =
        !skipWalletEnrichment &&
        requestAccountId &&
        requestAccountAddress &&
        contractAddress &&
        protocol !== EProtocolOfExchange.PRIVATE_SEND &&
        (requireFreshBalanceMultiplier ||
          tokenRebaseUtils.supportsBalanceMultiplierLookup({
            networkId,
            contractAddress,
          }) ||
          tokenRebaseUtils.isScalingBalanceMultiplier(balanceMultiplier))
          ? fetchWalletTokens(requestAccountId, requestAccountAddress)
          : undefined;
      // The Swap request can fail or abort first and leave this one unread.
      walletTokensRequest?.catch(() => undefined);
      const { data } = await client.get<IFetchResponse<ISwapToken[]>>(
        '/swap/v1/token/detail',
        {
          params,
          signal: fetchSignal,
          headers: {
            ...(await this.backgroundApi.serviceAccountProfile._getWalletTypeHeader(
              {
                accountId: requestAccountId,
              },
            )),
            ...(currency ? { 'x-onekey-request-currency': currency } : {}),
          },
        },
      );
      const tokens = data?.data;
      if (isXmr && tokens) {
        if (fetchSignal?.aborted) {
          throw new axios.CanceledError('Token detail canceled');
        }
        const localXmrAccount =
          !accountContext.accountNetworkId ||
          isXmrSwapNetwork(accountContext.accountNetworkId);
        const tokensWithLocalBalance = await this.applyLocalXmrSwapBalance({
          tokens: tokens.filter((token) => token.networkId === networkId),
          protocol,
          accountId: localXmrAccount ? accountContext.accountId : undefined,
          accountAddress: localXmrAccount
            ? accountContext.accountAddress
            : undefined,
        });
        if (fetchSignal?.aborted) {
          throw new axios.CanceledError('Token detail canceled');
        }
        return tokensWithLocalBalance;
      }
      if (
        protocol === EProtocolOfExchange.PRIVATE_SEND ||
        !contractAddress ||
        !tokens?.length
      ) {
        return tokens;
      }
      const identity = { networkId, contractAddress };
      const token = tokens.find((item) =>
        equalTokenNoCaseSensitive({ token1: item, token2: identity }),
      );
      if (!token) return tokens;
      // A selected token's multiplier is a snapshot. A cached unit multiplier
      // must not bypass Wallet when Swap omits SOL/TON metadata.
      const needsWalletMultiplier =
        requireFreshBalanceMultiplier ||
        tokenRebaseUtils.needsBalanceMultiplierLookup(token);
      let resolvedMultiplier = [
        token.balanceMultiplier,
        needsWalletMultiplier ? undefined : balanceMultiplier,
      ].find(tokenRebaseUtils.isValidBalanceMultiplier);
      const matchesWalletToken = ({ info }: IFetchTokenDetailItem) =>
        equalTokenNoCaseSensitive({
          token1: {
            networkId: info?.networkId ?? networkId,
            contractAddress: info?.address,
          },
          token2: identity,
        });
      let walletToken: IFetchTokenDetailItem | undefined;
      let walletRawBalance: string | undefined;
      if (
        !skipWalletEnrichment &&
        requestAccountId &&
        requestAccountAddress &&
        (needsWalletMultiplier ||
          tokenRebaseUtils.isScalingBalanceMultiplier(resolvedMultiplier))
      ) {
        // Older Swap deployments may already scale balanceParsed. Use the
        // same account-bound Wallet response for the multiplier and raw balance.
        const walletTokens = await (walletTokensRequest ??
          fetchWalletTokens(requestAccountId, requestAccountAddress));
        walletToken = walletTokens.find(matchesWalletToken);
        const balance = new BigNumber(walletToken?.balanceParsed ?? '');
        if (
          !walletToken ||
          walletToken.info.decimals !== token.decimals ||
          !balance.isFinite() ||
          balance.isNegative()
        ) {
          throw new OneKeyLocalError('Scaled token balance is unavailable');
        }
        walletRawBalance = balance.toFixed();
      } else if (!skipWalletEnrichment && needsWalletMultiplier) {
        walletToken = await this.backgroundApi.serviceToken.fetchTokenInfoOnly({
          networkId,
          tokenAddress: contractAddress,
          forceRefresh: true,
        });
        if (
          !walletToken ||
          walletToken.info?.decimals !== token.decimals ||
          !matchesWalletToken(walletToken)
        ) {
          throw new OneKeyLocalError(
            'Swap token amount metadata is unavailable',
          );
        }
      }
      if (walletToken) {
        const walletMultiplier =
          tokenRebaseUtils.pickBalanceMultiplier(walletToken);
        if (needsWalletMultiplier && walletMultiplier === undefined) {
          if (
            requireFreshBalanceMultiplier ||
            walletToken.balanceMultiplier !== undefined ||
            walletToken.info.balanceMultiplier !== undefined
          ) {
            throw new OneKeyLocalError(
              'Swap token balance multiplier is invalid',
            );
          }
          // For a SOL/TON token without a known scale, Wallet omission means unit.
          resolvedMultiplier = '1';
        } else {
          resolvedMultiplier = walletMultiplier ?? resolvedMultiplier;
        }
      }
      const balanceParsed =
        walletRawBalance ??
        (needsWalletMultiplier ||
        tokenRebaseUtils.isScalingBalanceMultiplier(resolvedMultiplier)
          ? undefined
          : token.balanceParsed);
      if (
        resolvedMultiplier === token.balanceMultiplier &&
        balanceParsed === token.balanceParsed
      ) {
        return tokens;
      }
      return tokens.map((item) =>
        item === token
          ? { ...item, balanceParsed, balanceMultiplier: resolvedMultiplier }
          : item,
      );
    } catch (e) {
      if (throwOnError) throw e;
      if (!axios.isCancel(e)) console.error(e);
      return [];
    }
  }

  // The token selector's lookup by contract address, which runs only when the
  // user asks for it, on the one network asked. The text is sent as a contract
  // address, never as search keywords, and only where 32-byte hex is a token
  // contract format. It is not logged.
  @backgroundMethod()
  async fetchSwapTokensByHex64Contract({
    contractAddress,
    network,
    protocol,
    currency,
  }: {
    contractAddress: string;
    network: {
      networkId: string;
      accountAddress?: string;
      accountId?: string;
    };
    protocol?: string;
    currency?: string;
  }): Promise<ISwapToken[]> {
    // The Swap service knows these contracts in lower case.
    const address = contractAddress.trim().toLowerCase();
    const { networkId, accountAddress, accountId } = network;
    if (
      !isHex64TokenContractOnNetwork({ networkId, contractAddress: address })
    ) {
      return [];
    }
    const requestCurrency =
      currency ??
      (await settingsPersistAtom.get())?.currencyInfo?.id ??
      USD_CURRENCY_ID;
    let answer: ISwapToken[] | undefined;
    try {
      answer = await this.fetchSwapTokenDetails({
        networkId,
        contractAddress: address,
        accountAddress,
        accountNetworkId: accountAddress ? networkId : undefined,
        accountId,
        currency: requestCurrency,
        protocol: getProtocolOfExchangeFromSwapTab(protocol),
        throwOnError: true,
        skipWalletEnrichment: true,
      });
    } catch {
      // Not the request's own error: it can carry the request's URL.
      throw new OneKeyLocalError('Token lookup by contract address failed');
    }
    return normalizeSwapTokenListCurrency({
      tokens: (answer ?? [])
        // An answer is a token on the network that was asked. Its contract is
        // not compared: the service can name an asset by another id than the
        // address looked up (a native coin's).
        .filter((token) => token.networkId === networkId)
        // For a contract it does not know, the service answers an account's
        // request with the balance alone: no symbol, no decimals, no token.
        .filter((token) => token.symbol && Number.isFinite(token.decimals)),
      currency: requestCurrency,
    });
  }

  @backgroundMethod()
  async checkMainlandIp(): Promise<boolean> {
    try {
      const client = await this.getClient(EServiceEndpointEnum.Swap);
      const requestOptions = { timeout: 10_000, autoHandleError: false };
      const { data } = await client.get<
        IFetchResponse<{ isChinaMainland?: unknown }>
      >('/swap/v1/check/mainland-ip', requestOptions);
      if (data?.code !== 0 || typeof data.data?.isChinaMainland !== 'boolean') {
        throw new OneKeyLocalError('Invalid Swap mainland IP check response');
      }
      return data.data.isChinaMainland;
    } catch (error) {
      errorToastUtils.toastIfErrorDisable(error);
      throw error;
    }
  }

  private checkTokenPrivateSendSupportedMemo = memoizee(
    async (
      networkId: string,
      contractAddress: string,
      accountAddress: string,
      accountId: string,
    ) => {
      const tokens = await this.fetchSwapTokenDetails({
        networkId,
        contractAddress,
        accountAddress,
        accountId,
        protocol: EProtocolOfExchange.PRIVATE_SEND,
      });
      if (!tokens || tokens.length === 0) {
        // fetchSwapTokenDetails swallows request errors and resolves with an
        // empty list, which is indistinguishable from "backend knows nothing
        // about this token". Throw so memoizee drops the entry and the next
        // caller retries instead of pinning a false negative for the TTL.
        throw new OneKeyError('Private send support check returned no data');
      }
      const matchedToken = tokens.find((item) =>
        equalTokenNoCaseSensitive({
          token1: item,
          token2: { networkId, contractAddress },
        }),
      );
      return matchedToken?.supportProtocol === true;
    },
    {
      max: 50,
      maxAge: timerUtils.getTimeDurationMs({ minute: 3 }),
      promise: true,
      primitive: true,
    },
  );

  // Prefetched from the send recipient page and read again on the amount
  // page with identical keys, so the amount page hits the memo cache (or
  // joins the in-flight request) and the Regular/Private switch can render
  // without waiting for a fresh round trip.
  @backgroundMethod()
  async checkTokenPrivateSendSupported({
    networkId,
    contractAddress,
    accountAddress,
    accountId,
  }: {
    networkId: string;
    contractAddress: string;
    accountAddress: string;
    accountId: string;
  }): Promise<boolean> {
    if (await isAddressWithheldFromBackend({ networkId })) return false;
    return this.checkTokenPrivateSendSupportedMemo(
      networkId,
      contractAddress,
      accountAddress,
      accountId,
    );
  }

  @backgroundMethod()
  @toastIfError()
  async fetchQuotesEvents({
    source,
    skipSingleSwapProviderDenyList,
    denySingleSwapProvider: inputDenySingleSwapProvider,
    fromToken,
    toToken,
    fromTokenAmount,
    userAddress,
    slippagePercentage,
    autoSlippage,
    blockNumber,
    accountId,
    protocol,
    expirationTime,
    receivingAddress,
    incognito,
    limitPartiallyFillable,
    kind,
    toTokenAmount,
    userMarketPriceRate,
    quoteRequestId: inputQuoteRequestId,
    cancelOnGlobalStop,
  }: IFetchSwapQuoteParams) {
    const quoteProtocol = getProtocolOfExchangeFromSwapTab(protocol);
    const xmrRequest = getXmrSwapRequestAddress({
      fromToken,
      toToken,
      userAddress,
      receivingAddress,
      protocol: quoteProtocol,
      kind,
    });
    if (xmrRequest?.isSource && !accountId) throw new InvalidAddress();
    const quoteRequestId =
      inputQuoteRequestId ??
      `service-quote-${Date.now()}-${(this._quoteEventRequestSequence += 1)}`;
    await this.cancelFetchQuoteEvents(quoteRequestId);
    this._activeQuoteEventRequestIds.add(quoteRequestId);
    if (cancelOnGlobalStop === false) {
      this._isolatedQuoteEventRequestIds.add(quoteRequestId);
    }
    const denyCrossChainProvider = await this.getDenyCrossChainProvider(
      fromToken.networkId,
      toToken.networkId,
    );
    const configuredDenySingleSwapProvider = skipSingleSwapProviderDenyList
      ? undefined
      : await this.getDenySingleSwapProvider(
          fromToken.networkId,
          toToken.networkId,
        );
    const denySingleSwapProvider = inputDenySingleSwapProvider
      ? mergeDenyProviderStrings(
          configuredDenySingleSwapProvider,
          inputDenySingleSwapProvider,
        )
      : configuredDenySingleSwapProvider;
    const walletDevice =
      await this.backgroundApi.serviceAccount.getAccountDeviceSafe({
        accountId: accountId ?? '',
      });
    const params: IFetchQuotesParams = {
      source,
      fromTokenAddress: fromToken.contractAddress,
      toTokenAddress: toToken.contractAddress,
      ...(fromTokenAmount ? { fromTokenAmount } : {}),
      fromNetworkId: fromToken.networkId,
      toNetworkId: toToken.networkId,
      protocol: quoteProtocol,
      userAddress,
      slippagePercentage,
      autoSlippage,
      blockNumber,
      expirationTime,
      receivingAddress,
      limitPartiallyFillable,
      kind,
      ...(toTokenAmount ? { toTokenAmount } : {}),
      userMarketPriceRate,
      denyCrossChainProvider,
      ...(skipSingleSwapProviderDenyList ? {} : { denySingleSwapProvider }),
      walletDeviceType: walletDevice?.deviceType,
      ...(incognito ? { incognito } : {}),
    };
    // Keep Market event ownership while restoring the legacy provider pool for
    // native BTC outbound routes, which the Market-approved pool cannot quote.
    const requestParams =
      source === ESwapQuoteSource.MARKET &&
      fromToken.isNative &&
      fromToken.networkId !== toToken.networkId &&
      networkUtils.isBTCNetwork(fromToken.networkId)
        ? omit(params, 'source')
        : params;
    const swapEventUrl = (
      await this.getClient(EServiceEndpointEnum.Swap)
    ).getUri({
      url: SWAP_QUOTE_EVENTS_PATH,
      params: requestParams,
    });
    let headers = await getRequestHeaders();
    const walletType =
      await this.backgroundApi.serviceAccountProfile._getRequestWalletType({
        accountId,
      });
    headers = {
      ...headers,
      ...(accountId
        ? {
            'X-OneKey-Wallet-Type': walletType,
          }
        : {}),
    };
    headers = await withCustomUAHeaders(
      swapEventUrl,
      headers as Record<string, string>,
    );
    const quoteCurrency = headers['x-onekey-request-currency'];
    if (!this._activeQuoteEventRequestIds.has(quoteRequestId)) {
      return;
    }
    // Interceptors skip event streams: the quote stream's first result is
    // counted here, and a stream the user closes early is not counted.
    const quoteAvailabilityTiming = createApiAvailabilityTiming({
      url: swapEventUrl,
    });
    // Info and slippage events precede the first quote result or error event.
    const reportQuoteMessage = (data: unknown) => {
      try {
        const json = JSON.parse(String(data)) as Record<string, unknown>;
        if ('totalQuoteCount' in json || 'autoSuggestedSlippage' in json) {
          return;
        }
      } catch {
        // Unparsable data still counts as the stream's first result.
      }
      reportApiAvailabilityStream(quoteAvailabilityTiming, 'ok');
    };
    if (platformEnv.isExtension) {
      const quoteEventSourcePolyfill = new EventSourcePolyfill(swapEventUrl, {
        headers: headers as Record<string, string>,
      });
      this._quoteEventSources.set(quoteRequestId, {
        eventSourcePolyfill: quoteEventSourcePolyfill,
        availabilityTiming: quoteAvailabilityTiming,
      });
      quoteEventSourcePolyfill.onmessage = (event) => {
        reportQuoteMessage(event.data);
        appEventBus.emit(EAppEventBusNames.SwapQuoteEvent, {
          type: 'message',
          event: {
            type: 'message',
            data: event.data,
            lastEventId: null,
            url: swapEventUrl,
          },
          params,
          tokenPairs: { fromToken, toToken },
          accountId,
          quoteCurrency,
          quoteRequestId,
        });
      };
      quoteEventSourcePolyfill.onerror = async (event) => {
        const errorEvent = event as {
          error?: string;
          type: string;
          target: any;
        };
        // An HTTP error or wrong content type arrives with `status` only.
        const { status } = event as { status?: number };
        reportApiAvailabilityStream(
          quoteAvailabilityTiming,
          errorEvent?.error || status ? 'error' : 'ok',
          status,
        );
        if (!errorEvent?.error) {
          appEventBus.emit(EAppEventBusNames.SwapQuoteEvent, {
            type: 'done',
            event: { type: 'done' },
            params,
            accountId,
            tokenPairs: { fromToken, toToken },
            quoteRequestId,
          });
        } else {
          appEventBus.emit(EAppEventBusNames.SwapQuoteEvent, {
            type: 'error',
            event: {
              type: 'error',
              message: xmrRequest ? '' : errorEvent.error,
              xhrState: quoteEventSourcePolyfill.readyState,
              xhrStatus: quoteEventSourcePolyfill.readyState,
            },
            params,
            accountId,
            tokenPairs: { fromToken, toToken },
            quoteRequestId,
          });
        }
        await this.cancelFetchQuoteEvents(quoteRequestId);
      };
      quoteEventSourcePolyfill.onopen = () => {
        appEventBus.emit(EAppEventBusNames.SwapQuoteEvent, {
          type: 'open',
          event: { type: 'open' },
          params,
          accountId,
          tokenPairs: { fromToken, toToken },
          quoteRequestId,
        });
      };
    } else {
      const quoteEventSource = new EventSource(swapEventUrl, {
        headers,
        pollingInterval: 0,
        timeoutBeforeConnection: 0,
        timeout: swapQuoteEventTimeout,
      });
      this._quoteEventSources.set(quoteRequestId, {
        eventSource: quoteEventSource,
        availabilityTiming: quoteAvailabilityTiming,
      });
      quoteEventSource.addEventListener('open', (event) => {
        appEventBus.emit(EAppEventBusNames.SwapQuoteEvent, {
          type: 'open',
          event,
          params,
          accountId,
          tokenPairs: { fromToken, toToken },
          quoteRequestId,
        });
      });
      quoteEventSource.addEventListener('message', (event) => {
        reportQuoteMessage((event as { data?: unknown } | undefined)?.data);
        appEventBus.emit(EAppEventBusNames.SwapQuoteEvent, {
          type: 'message',
          event,
          params,
          accountId,
          tokenPairs: { fromToken, toToken },
          quoteCurrency,
          quoteRequestId,
        });
      });
      quoteEventSource.addEventListener('done', (event) => {
        // Deferred: on React Native a dropped connection dispatches 'done'
        // right before its 'error', which must win.
        void Promise.resolve().then(() =>
          reportApiAvailabilityStream(quoteAvailabilityTiming, 'ok'),
        );
        appEventBus.emit(EAppEventBusNames.SwapQuoteEvent, {
          type: 'done',
          event,
          params,
          accountId,
          tokenPairs: { fromToken, toToken },
          quoteRequestId,
        });
      });
      quoteEventSource.addEventListener('close', (event) => {
        appEventBus.emit(EAppEventBusNames.SwapQuoteEvent, {
          type: 'close',
          event,
          params,
          accountId,
          tokenPairs: { fromToken, toToken },
          quoteRequestId,
        });
      });
      quoteEventSource.addEventListener('error', (event) => {
        const { type, xhrStatus } = (event ?? {}) as {
          type?: string;
          xhrStatus?: number;
        };
        reportApiAvailabilityStream(
          quoteAvailabilityTiming,
          type === 'timeout' ? 'timeout' : 'error',
          xhrStatus,
        );
        // Native SSE events can include the complete request URL.
        const errorEvent = xmrRequest
          ? {
              type: 'error' as const,
              message: '',
              xhrState: 0,
              xhrStatus: xhrStatus ?? 0,
            }
          : event;
        appEventBus.emit(EAppEventBusNames.SwapQuoteEvent, {
          type: 'error',
          event: errorEvent,
          params,
          accountId,
          tokenPairs: { fromToken, toToken },
          quoteRequestId,
        });
      });
    }
  }

  async getDenyCrossChainProvider(fromNetworkId: string, toNetworkId: string) {
    if (fromNetworkId === toNetworkId) {
      return undefined;
    }
    const { swapProviderManager, bridgeProviderManager } =
      await inAppNotificationAtom.get();
    return mergeDenyProviderStrings(
      getDenySwapProviderString({
        providerManagers: swapProviderManager,
        fromNetworkId,
        toNetworkId,
      }),
      getDenyBridgeProviderString({
        providerManagers: bridgeProviderManager,
      }),
    );
  }

  async getDenySingleSwapProvider(fromNetworkId: string, toNetworkId: string) {
    if (fromNetworkId !== toNetworkId) {
      return undefined;
    }
    const { swapProviderManager } = await inAppNotificationAtom.get();
    return getDenySwapProviderString({
      providerManagers: swapProviderManager,
      fromNetworkId,
      toNetworkId,
    });
  }

  @backgroundMethod()
  @toastIfError()
  async fetchBuildTx({
    fromToken,
    toToken,
    fromTokenAmount,
    userAddress,
    toTokenAmount,
    provider,
    receivingAddress,
    slippagePercentage,
    quoteResultCtx,
    accountId,
    protocol,
    kind,
    walletType,
    deviceType,
    source,
    tradeSource,
    preparedContext,
    reviewQuoteValidUntil,
  }: {
    fromToken: ISwapToken;
    toToken: ISwapToken;
    toTokenAmount: string;
    fromTokenAmount: string;
    provider: string;
    userAddress: string;
    receivingAddress: string;
    slippagePercentage: number;
    accountId?: string;
    quoteResultCtx?: any;
    protocol: EProtocolOfExchange;
    kind: ESwapQuoteKind;
    walletType?: string;
    deviceType?: string;
    source?: ESwapQuoteSource;
    tradeSource: ESwapTradeSource;
    preparedContext?: ISwapBuildTxContext;
    reviewQuoteValidUntil?: number;
  }): Promise<IFetchBuildTxResponse | undefined> {
    const xmrRequest = getXmrSwapRequestAddress({
      fromToken,
      toToken,
      userAddress,
      receivingAddress,
      protocol,
      kind,
    });
    if (xmrRequest) {
      if (!isXmrSwapProvider(provider)) {
        throw new OneKeyLocalError('Unsupported XMR swap provider');
      }
      const { address, networkId, isSource } = xmrRequest;
      if (isSource) {
        if (
          !accountId ||
          address !==
            (await this.backgroundApi.serviceAccount.getAccountAddressForApi({
              accountId,
              networkId,
            }))
        ) {
          throw new InvalidAddress();
        }
      } else {
        const validation =
          await this.backgroundApi.serviceValidator.localValidateAddress({
            networkId,
            address,
          });
        if (!validation.isValid) throw new InvalidAddress();
      }
    }
    const contextPromise =
      preparedContext &&
      preparedContext.accountId === accountId &&
      preparedContext.protocol === protocol
        ? Promise.resolve(preparedContext)
        : this.prepareSwapBuildTxContext({ accountId, protocol });
    const accountDevicePromise =
      !deviceType && accountId
        ? this.backgroundApi.serviceAccount.getAccountDeviceSafe({
            accountId,
          })
        : Promise.resolve(undefined);
    const [context, accountDevice, client] = await Promise.all([
      contextPromise,
      accountDevicePromise,
      this.getClient(EServiceEndpointEnum.Swap),
    ]);
    const params: IFetchBuildTxParams = {
      source,
      fromTokenAddress: fromToken.contractAddress,
      toTokenAddress: toToken.contractAddress,
      fromTokenAmount,
      toTokenAmount,
      fromNetworkId: fromToken.networkId,
      toNetworkId: toToken.networkId,
      protocol,
      provider,
      userAddress,
      receivingAddress,
      slippagePercentage,
      quoteResultCtx,
      kind,
      walletType,
      deviceType: deviceType ?? accountDevice?.deviceType,
      // Preserve the trading entry for attribution even when native BTC quotes
      // fall back to the legacy provider pool.
      tradeSource,
      ...context.referralBuildTxParams,
    };
    if (
      reviewQuoteValidUntil !== undefined &&
      (!Number.isFinite(reviewQuoteValidUntil) ||
        Date.now() >= reviewQuoteValidUntil)
    ) {
      return {
        reviewQuoteExpiredBeforeSubmit: true,
        result: {
          info: { provider, providerName: provider },
          fromTokenInfo: fromToken,
          toTokenInfo: toToken,
        },
      };
    }
    if (platformEnv.isNativeIOS) {
      // Start warming the icons before signing without holding up the swap.
      void this.backgroundApi.serviceLiveActivity
        ?.prefetchSwapIcons?.({ protocol, fromToken, toToken })
        ?.catch(() => undefined);
    }
    const { data } = await client.post<IFetchResponse<IFetchBuildTxResponse>>(
      '/swap/v1/build-tx',
      params,
      {
        headers: context.walletTypeHeader,
      },
    );
    const build = data?.data?.reviewQuoteExpiredBeforeSubmit
      ? omit(data.data, 'reviewQuoteExpiredBeforeSubmit')
      : data?.data;
    if (xmrRequest) {
      const providerOrderId = getSwapProviderOrderIdFromContext(
        provider,
        build?.ctx,
      );
      const depositAmount = new BigNumber(
        build?.changellyOrder?.amountExpectedFrom ?? '',
      );
      if (
        typeof build?.orderId !== 'string' ||
        !build.orderId.trim() ||
        build.swftOrder ||
        build.result?.info?.provider !== provider ||
        !equalTokenNoCaseSensitive({
          token1: fromToken,
          token2: build.result.fromTokenInfo,
        }) ||
        !equalTokenNoCaseSensitive({
          token1: toToken,
          token2: build.result.toTokenInfo,
        }) ||
        Boolean(build.result.fromTokenInfo.isNative) !==
          Boolean(fromToken.isNative) ||
        build.result.fromTokenInfo.decimals !== fromToken.decimals ||
        Boolean(build.result.toTokenInfo.isNative) !==
          Boolean(toToken.isNative) ||
        build.result.toTokenInfo.decimals !== toToken.decimals ||
        !providerOrderId ||
        build.changellyOrder?.orderId !== providerOrderId ||
        typeof build.changellyOrder.payinAddress !== 'string' ||
        !build.changellyOrder.payinAddress.trim() ||
        !depositAmount.isFinite() ||
        !depositAmount.gt(0) ||
        !depositAmount.eq(fromTokenAmount) ||
        !depositAmount.eq(build.result.fromAmount ?? '')
      ) {
        throw new OneKeyLocalError('XMR swap order could not be verified');
      }
    }
    return build;
  }

  @backgroundMethod()
  // @toastIfError()
  async fetchTxState({
    txId,
    provider,
    networkId,
    protocol,
    toTokenAddress,
    receivedAddress,
    orderId,
    ctx,
    requestCurrency,
    requireValidStatus = false,
  }: {
    txId?: string;
    toTokenAddress?: string;
    receivedAddress?: string;
    networkId: string;
    protocol?: EProtocolOfExchange;
    provider?: string;
    orderId?: string;
    ctx?: any;
    requestCurrency?: string;
    requireValidStatus?: boolean;
  }): Promise<IFetchSwapTxHistoryStatusResponse> {
    const params = {
      txId,
      protocol,
      provider,
      ctx,
      networkId,
      toTokenAddress,
      receivedAddress,
      orderId,
    };
    const client = await this.getClient(EServiceEndpointEnum.Swap);

    const { data } = await client.post<
      IFetchResponse<IFetchSwapTxHistoryStatusResponse>
    >('/swap/v1/state-tx', params, {
      headers: requestCurrency
        ? { 'x-onekey-request-currency': requestCurrency }
        : undefined,
    });
    const result = data?.data;
    if (
      requireValidStatus &&
      (!result || !Object.values(ESwapTxHistoryStatus).includes(result.state))
    ) {
      throw new OneKeyLocalError('Swap status response is missing or invalid');
    }
    return result ?? { state: ESwapTxHistoryStatus.PENDING };
  }

  private async fetchSwapOrderDetail({
    txId,
    networkId,
  }: {
    txId?: string;
    networkId?: string;
  }): Promise<IPrivateSendOrderDetail | undefined> {
    if (!txId) {
      return undefined;
    }
    const client = await this.getClient(EServiceEndpointEnum.Swap);
    const { data } = await client.get<
      IFetchResponse<IPrivateSendOrderDetail | null>
    >('/swap/v1/order-detail', {
      params: { txId },
    });
    const orderDetail = data?.data;
    if (
      !orderDetail ||
      (orderDetail.txId && orderDetail.txId !== txId) ||
      (networkId &&
        orderDetail.fromToken?.networkId &&
        orderDetail.fromToken.networkId !== networkId)
    ) {
      return undefined;
    }
    return orderDetail;
  }

  @backgroundMethod()
  async fetchSwapOrderDetailTxState({
    txId,
  }: {
    txId?: string;
  }): Promise<IFetchSwapTxHistoryStatusResponse | undefined> {
    const orderDetail = await this.fetchSwapOrderDetail({ txId });
    return getPrivateSendOrderDetailTxState(orderDetail);
  }

  @backgroundMethod()
  async fetchPrivateSendOrderDetailHistoryItem({
    item,
  }: {
    item: ISwapTxHistory;
  }): Promise<ISwapTxHistory> {
    if (!isPrivateSendSwapHistoryItem(item) || !item.txInfo.txId) {
      return item;
    }
    const orderDetail = await this.fetchSwapOrderDetail({
      txId: item.txInfo.txId,
      networkId: item.accountInfo.sender.networkId,
    });
    if (!orderDetail) {
      return item;
    }
    return mergePrivateSendOrderDetailToSwapHistory({ item, orderDetail });
  }

  @backgroundMethod()
  async getStockFundingFromToken({
    stockFunding,
    toToken,
  }: {
    stockFunding: NonNullable<ISwapInitParams['stockFunding']>;
    toToken: ISwapToken;
  }): Promise<ISwapToken | undefined> {
    if (
      !stockFunding.indexedAccountId &&
      !stockFunding.otherWalletTypeAccountId
    ) {
      return undefined;
    }
    const { accounts } = await this.getStockFundingScanAccountsMemo(
      stockFunding.accountKey,
      stockFunding.indexedAccountId,
      stockFunding.otherWalletTypeAccountId,
      toToken.networkId,
    );
    const { tokens, stableTokenKeys } = mergeStockFundingHoldings(
      await this.readStockFundingHoldings({
        accountKey: stockFunding.accountKey,
        accounts,
        targetNetworkId: toToken.networkId,
      }),
    );
    return selectStockFundingToken({
      tokens,
      stableTokenKeys,
      targetNetworkId: toToken.networkId,
      targetSymbol: toToken.symbol,
    });
  }

  // Where the swap on a stock buy's deposit page starts from. The order lives
  // in STOCK_TOP_UP_SOURCE_ORDER; when nothing there qualifies it is still the
  // pay network's own native token, so the swap never opens without a From
  // unless that network cannot swap in place.
  @backgroundMethod()
  async getStockTopUpSourceToken({
    stockFunding,
    toToken,
    neededUsd,
    buyToken: orderBuyToken,
  }: {
    stockFunding: NonNullable<ISwapInitParams['stockFunding']>;
    toToken: ISwapToken;
    // What the buy is short of, when it said so.
    neededUsd?: string;
    buyToken?: ISwapToken;
  }): Promise<ISwapToken | undefined> {
    const { indexedAccountId, otherWalletTypeAccountId } = stockFunding;
    if (!indexedAccountId && !otherWalletTypeAccountId) {
      return undefined;
    }
    const targetNetworkId = toToken.networkId;
    const scan = this.getStockFundingScanAccountsMemo(
      stockFunding.accountKey,
      indexedAccountId,
      otherWalletTypeAccountId,
      targetNetworkId,
    );
    // Every network is read even when the pay network answers alone: the next
    // ask, from this page or another, starts from what lands in the cache.
    const holdings = scan.then(({ accounts }) =>
      this.readStockFundingHoldings({
        accountKey: stockFunding.accountKey,
        accounts,
        targetNetworkId,
        allowSmallOnTarget: Boolean(orderBuyToken),
        allowUnpricedStable: Boolean(orderBuyToken),
        neededUsd,
      }),
    );
    // An early answer leaves this read with no one waiting on it.
    void holdings.catch(() => undefined);
    // Recovered orders can name an unfamiliar buy token by address alone.
    // Leave From empty if we cannot rule out selling that asset.
    let buyToken = orderBuyToken;
    if (orderBuyToken && !getStockTopUpAssetFamily(orderBuyToken)) {
      const details = await this.fetchSwapTokenDetails({
        networkId: orderBuyToken.networkId,
        contractAddress: orderBuyToken.contractAddress,
      }).catch(() => undefined);
      buyToken = details?.find(
        (token) =>
          equalTokenNoCaseSensitive({ token1: token, token2: orderBuyToken }) &&
          getStockTopUpAssetFamily(token),
      );
      if (!buyToken) return undefined;
    }
    // Whichever lands first decides: an early pick is always the one the read
    // of every network would make, so a stalled pay network read never holds
    // back a full read that is already in.
    const early = await Promise.race([
      this.decideStockTopUpSourceOnPayNetwork({
        stockFunding,
        toToken,
        neededUsd,
        buyToken,
        scan,
      }).then(
        (pick) => (pick?.settled ? pick.token : undefined),
        // The read of every network below decides instead.
        () => undefined,
      ),
      holdings.then(
        () => undefined,
        () => undefined,
      ),
    ]);
    // With nothing picked, the full read below still falls back to the pay
    // network's native token.
    if (early) return early;
    const [{ accounts, canSwapOnTargetNetwork }, read] = await Promise.all([
      scan,
      holdings,
    ]);
    const targetAccount = accounts.find(
      (item) => item.networkId === targetNetworkId,
    );
    const targetMatchesTwapOwner = matchesTwapFundingTargetAccount(
      targetAccount,
      stockFunding.twapTarget,
    );
    const { tokens, stableTokenKeys } = mergeStockFundingHoldings(
      read,
      Boolean(buyToken),
    );
    // Fee reserves weigh in when a shortfall is named, and for TWAP gas checks.
    const nativeNetworkIds =
      parseStockTopUpShortfall(neededUsd) || buyToken
        ? Array.from(
            new Set(
              tokens
                .filter((token) => token.isNative)
                .map((token) => token.networkId),
            ),
          )
        : [];
    // Resolves with no reserve when a network's config cannot be read.
    const reserves = await Promise.all(
      nativeNetworkIds.map((networkId) =>
        this.fetchSwapNativeTokenConfig({ networkId }),
      ),
    );
    const selected = selectStockTopUpSource({
      tokens,
      stableTokenKeys,
      toToken,
      neededUsd,
      buyToken,
      disallowSameChainWrap: !targetMatchesTwapOwner,
      reserveGasByNetwork: Object.fromEntries(
        // Keyed by the network asked about, not by what the response names.
        reserves.map((config, index) => [
          nativeNetworkIds[index],
          config.reserveGas,
        ]),
      ),
    });
    if (selected || !canSwapOnTargetNetwork) return selected;
    // Direct wraps always credit msg.sender, so never fall back to another
    // derivation's native token when topping up a wrapped TWAP sell token.
    if (
      !targetMatchesTwapOwner &&
      checkWrappedTokenPair({
        fromToken: {
          networkId: targetNetworkId,
          contractAddress: '',
          isNative: true,
        },
        toToken,
      })
    ) {
      return undefined;
    }
    const native =
      tokens.find(
        (token) => token.isNative && token.networkId === targetNetworkId,
      ) ?? (await this.fetchStockFundingNative(stockFunding, targetNetworkId));
    return native && buyToken && isSameStockTopUpAsset(native, buyToken)
      ? undefined
      : native;
  }

  private async fetchStockFundingNative(
    stockFunding: NonNullable<ISwapInitParams['stockFunding']>,
    networkId: string,
  ) {
    try {
      const account = await this.getStockFundingNetworkAccount({
        ...stockFunding,
        networkId,
      });
      const details = await this.fetchSwapTokenDetails({
        networkId,
        contractAddress: '',
        accountId: account.id,
        accountAddress: account.addressDetail?.address ?? account.address,
        currency: USD_CURRENCY_ID,
      });
      return details?.find((token) => token.isNative);
    } catch {
      return undefined;
    }
  }

  // The pay network can settle the choice before any bridge answers.
  private async decideStockTopUpSourceOnPayNetwork({
    stockFunding,
    toToken,
    neededUsd,
    buyToken,
    scan,
  }: {
    stockFunding: NonNullable<ISwapInitParams['stockFunding']>;
    toToken: ISwapToken;
    neededUsd?: string;
    buyToken?: ISwapToken;
    scan: Promise<IStockFundingScan>;
  }) {
    const targetNetworkId = toToken.networkId;
    // One account lookup instead of every network's, so the pay network's
    // holdings are asked for at once.
    const payAccount = await this.getStockFundingNetworkAccount({
      ...stockFunding,
      networkId: targetNetworkId,
    });
    const account: IStockFundingScanAccount = {
      networkId: targetNetworkId,
      accountId: payAccount.id,
      // The address the scan of every network asks with.
      apiAddress: payAccount.address,
    };
    // Asked for now, but waited on only when the pay network holds its
    // native token. Resolves with no reserve when it cannot be read.
    const reserve =
      parseStockTopUpShortfall(neededUsd) || buyToken
        ? this.fetchSwapNativeTokenConfig({ networkId: targetNetworkId })
        : undefined;
    const [tokens, { accounts, canSwapOnTargetNetwork }] = await Promise.all([
      this.getStockFundingNetworkHoldingsMemo(
        stockFunding.accountKey,
        account,
        'foreground',
      ),
      scan,
    ]);
    // Only the account the full read uses for the pay network counts, so an
    // early pick is always the one the full read would make.
    const scanned = accounts.find((item) => item.networkId === targetNetworkId);
    if (
      !canSwapOnTargetNetwork ||
      scanned?.accountId !== account.accountId ||
      scanned.apiAddress !== account.apiAddress
    ) {
      return undefined;
    }
    const targetMatchesTwapOwner = matchesTwapFundingTargetAccount(
      account,
      stockFunding.twapTarget,
    );
    const hasNative = tokens.some((token) => token.isNative);
    if (!hasNative && !buyToken) return undefined;
    const params = {
      tokens,
      toToken,
      neededUsd,
      buyToken,
      disallowSameChainWrap: !targetMatchesTwapOwner,
      reserveGasByNetwork: hasNative
        ? { [targetNetworkId]: (await reserve)?.reserveGas }
        : undefined,
      pendingNetworkIds: accounts
        .map((item) => item.networkId)
        .filter((networkId) => networkId !== targetNetworkId),
    };
    const native = decideStockTopUpSource({
      ...params,
      pendingStableCheck: Boolean(buyToken),
    });
    if (!buyToken || native.settled) return native;
    return decideStockTopUpSource({
      ...params,
      stableTokenKeys: await this.getStockFundingStableTokenKeys(
        targetNetworkId,
        tokens,
        {
          allowSmallStable: Boolean(buyToken),
          allowUnpricedStable: Boolean(buyToken),
          neededUsd,
        },
      ),
    });
  }

  // The account the Pay row itself resolves for a network.
  private async getStockFundingNetworkAccount({
    indexedAccountId,
    otherWalletTypeAccountId,
    networkId,
  }: {
    indexedAccountId?: string;
    otherWalletTypeAccountId?: string;
    networkId: string;
  }) {
    const deriveType =
      await this.backgroundApi.serviceNetwork.getGlobalDeriveTypeOfNetwork({
        networkId,
      });
    return this.backgroundApi.serviceAccount.getNetworkAccount({
      deriveType,
      indexedAccountId,
      accountId: indexedAccountId ? undefined : otherWalletTypeAccountId,
      networkId,
    });
  }

  // The networks a stock buy can be funded from, with the account on each.
  private getStockFundingScanAccountsMemo = memoizee(
    async (
      _accountKey: string,
      indexedAccountId: string | undefined,
      otherWalletTypeAccountId: string | undefined,
      targetNetworkId: string,
    ): Promise<IStockFundingScan> => {
      const [swapNetworks, { networks }] = await Promise.all([
        this.getCacheSwapSupportNetworks(),
        this.backgroundApi.serviceNetwork.getAllNetworks({
          excludeTestNetwork: true,
          excludeCustomNetwork: true,
          excludeAllNetworkItem: true,
        }),
      ]);
      const mainnetIds = new Set(networks.map((network) => network.id));
      const excludedImpls = new Set([
        IMPL_BTC,
        IMPL_TBTC,
        IMPL_BCH,
        IMPL_DOGE,
        IMPL_LTC,
        IMPL_KASPA,
        IMPL_LIGHTNING,
        IMPL_NEURAI,
        IMPL_NEXA,
        IMPL_ZCASH,
        IMPL_XMR,
        IMPL_DNX,
      ]);
      const canSwapOnTargetNetwork = swapNetworks.some(
        (network) =>
          network.networkId === targetNetworkId &&
          mainnetIds.has(network.networkId) &&
          Boolean(network.supportSingleSwap),
      );
      const { swapSupportAccounts } = await this.getSupportSwapAllAccounts({
        indexedAccountId,
        otherWalletTypeAccountId,
        swapSupportNetworks: swapNetworks.filter(
          (network) =>
            mainnetIds.has(network.networkId) &&
            // The target network funds itself with a swap in place, every
            // other network with a bridge.
            (network.networkId === targetNetworkId
              ? canSwapOnTargetNetwork
              : network.supportCrossChainSwap) &&
            !excludedImpls.has(
              networkUtils.getNetworkImpl({ networkId: network.networkId }),
            ),
        ),
      });
      return {
        accounts: swapSupportAccounts.filter(
          (account) => !account.isTestnet && account.apiAddress,
        ),
        canSwapOnTargetNetwork,
      };
    },
    { max: 20, maxAge: 60_000, promise: true },
  );

  // Every network's holdings, waiting for each read to answer or fail. A
  // network whose read fails is left out.
  private async readStockFundingHoldings({
    accountKey,
    accounts,
    targetNetworkId,
    allowSmallOnTarget = false,
    allowUnpricedStable = false,
    neededUsd,
  }: {
    accountKey: string;
    accounts: IStockFundingScanAccount[];
    targetNetworkId: string;
    allowSmallOnTarget?: boolean;
    allowUnpricedStable?: boolean;
    neededUsd?: string;
  }): Promise<IStockFundingNetworkHoldings[]> {
    const results = await Promise.allSettled(
      accounts.map(async (account) => {
        const isTargetNetwork = account.networkId === targetNetworkId;
        const tokens = await this.getStockFundingNetworkHoldingsMemo(
          accountKey,
          account,
          isTargetNetwork ? 'foreground' : 'background',
        );
        return {
          tokens,
          stableTokenKeys: await this.getStockFundingStableTokenKeys(
            account.networkId,
            tokens,
            {
              allowSmallStable: allowSmallOnTarget && isTargetNetwork,
              allowUnpricedStable,
              neededUsd,
            },
          ),
        };
      }),
    );
    return results.flatMap((result) =>
      result.status === 'fulfilled' ? [result.value] : [],
    );
  }

  // What one network holds that a stock buy can be funded from, kept for a
  // minute and shared by every entry that asks. A failed read is not kept.
  private getStockFundingNetworkHoldingsMemo = memoizee(
    async (
      _accountKey: string,
      account: IStockFundingScanAccount,
      // Only orders the read within the shared queue on native clients.
      priority: 'foreground' | 'background',
    ): Promise<ISwapToken[]> => {
      const held = await this.fetchSwapTokens({
        networkId: account.networkId,
        accountId: account.accountId,
        accountAddress: account.apiAddress,
        accountNetworkId: account.networkId,
        protocol: EProtocolOfExchange.SWAP,
        onlyAccountTokens: true,
        onlySwapTokens: true,
        limit: 1000,
        currency: USD_CURRENCY_ID,
        isAllNetworkFetchAccountTokens: true,
        isTokenListPrefetch: true,
        // Asked all at once, one per network: on desktop every network then
        // answers in about the time of the slowest. Native clients keep the
        // shared queue until it is measured there.
        tokenListPriority: platformEnv.isNative ? priority : 'unqueued',
        throwOnError: true,
      });
      // Only the selector knows whether a small holding covers the order.
      return held.filter(
        (token) =>
          new BigNumber(token.balanceParsed ?? '0').gt(0) &&
          (token.isNative || Boolean(token.contractAddress)),
      );
    },
    {
      max: 200,
      maxAge: 60_000,
      promise: true,
      normalizer: ([accountKey, account]) =>
        [
          accountKey,
          account.networkId,
          account.accountId,
          account.apiAddress,
        ].join('|'),
    },
  );

  // Which of a network's contract holdings the backend verifies as stable
  // coins. Undefined when it cannot say: they then go by symbol.
  private async getStockFundingStableTokenKeys(
    networkId: string,
    tokens: ISwapToken[],
    options?: {
      allowSmallStable?: boolean;
      allowUnpricedStable?: boolean;
      neededUsd?: string;
    },
  ): Promise<Set<string> | undefined> {
    const contractAddressList = Array.from(
      new Set(
        tokens
          .filter((token) =>
            isStockFundingStableCandidate({
              token,
              ...options,
            }),
          )
          .map((token) => token.contractAddress),
      ),
    ).toSorted();
    if (!contractAddressList.length) return new Set();
    try {
      const stableCoins = await this.checkStableCoinsList({
        list: [{ networkId, contractAddressList }],
      });
      return new Set(
        stableCoins.flatMap((network) =>
          network.results
            .filter((result) => result.isStableCoin)
            .map((result) =>
              getStockFundingTokenKey({
                networkId: network.networkId,
                contractAddress: result.contractAddress,
              }),
            ),
        ),
      );
    } catch {
      return undefined;
    }
  }

  // The networks, among those given, where the account already holds enough
  // of a stock pay token to buy with. A network whose lookup fails is named
  // apart: it is not funded as far as this answer goes, but the caller may
  // know better from an earlier one.
  @backgroundMethod()
  async getStockFundedPayNetworkIds({
    stockFunding,
    networkIds,
  }: {
    stockFunding: NonNullable<ISwapInitParams['stockFunding']>;
    networkIds: string[];
  }): Promise<{ fundedNetworkIds: string[]; failedNetworkIds: string[] }> {
    const fundedNetworkIds: string[] = [];
    const failedNetworkIds: string[] = [];
    if (
      !stockFunding.indexedAccountId &&
      !stockFunding.otherWalletTypeAccountId
    ) {
      return { fundedNetworkIds, failedNetworkIds };
    }
    const ids = Array.from(new Set(networkIds.filter(Boolean)));
    const results = await Promise.allSettled(
      ids.map((networkId) =>
        this.getStockPayNetworkFundedMemo(
          stockFunding.accountKey,
          stockFunding.indexedAccountId,
          stockFunding.otherWalletTypeAccountId,
          networkId,
        ),
      ),
    );
    results.forEach((result, index) => {
      if (result.status === 'rejected') {
        failedNetworkIds.push(ids[index]);
      } else if (result.value) {
        fundedNetworkIds.push(ids[index]);
      }
    });
    return { fundedNetworkIds, failedNetworkIds };
  }

  // Per network, so every stock that trades on it shares one answer. One
  // balance that covers a buy settles it at once, whatever the other reads
  // say or take. Short of that, a failed read throws and is not cached; a
  // settled answer is kept as long as the funding source list above.
  private getStockPayNetworkFundedMemo = memoizee(
    async (
      _accountKey: string,
      indexedAccountId: string | undefined,
      otherWalletTypeAccountId: string | undefined,
      networkId: string,
    ): Promise<boolean> => {
      const [config, account] = await Promise.all([
        this.fetchSpeedSwapConfig({ networkId }),
        this.getStockFundingNetworkAccount({
          indexedAccountId,
          otherWalletTypeAccountId,
          networkId,
        }),
      ]);
      if (config.unavailable) {
        throw new OneKeyLocalError('Stock pay tokens are unavailable');
      }
      const accountAddress = account.addressDetail?.address ?? account.address;
      if (!account.id || !accountAddress) {
        throw new OneKeyLocalError('Stock pay account is unavailable');
      }
      const payTokens = (config.speedConfig?.defaultTokens ?? []).filter(
        (token) => !token.isNative && isStockPayTokenSymbol(token.symbol),
      );
      const reads = payTokens.map(async (payToken) => {
        const details = await this.fetchSwapTokenDetails({
          protocol: EProtocolOfExchange.STOCK,
          networkId: payToken.networkId,
          contractAddress: payToken.contractAddress,
          accountId: account.id,
          accountAddress,
          currency: USD_CURRENCY_ID,
          throwOnError: true,
        });
        const detail = details?.find((item) =>
          equalTokenNoCaseSensitive({ token1: item, token2: payToken }),
        );
        if (detail?.balanceParsed === undefined) {
          throw new OneKeyLocalError('Stock pay balance is unavailable');
        }
        return detail;
      });
      // True at the first balance that covers a buy, false once every read
      // has settled without one.
      const funded = await new Promise<boolean>((resolve) => {
        void Promise.allSettled(
          reads.map(async (read) => {
            if (isStockPayNetworkFunded([await read])) resolve(true);
          }),
        ).then(() => resolve(false));
      });
      if (funded) return true;
      // Every read has settled by now: a failed one throws here.
      await Promise.all(reads);
      return false;
    },
    { max: 60, maxAge: 60_000, promise: true },
  );

  @backgroundMethod()
  async checkStableCoinsList({
    list,
  }: {
    list: ICheckStableCoinsListParamsItem[];
  }): Promise<ICheckStableCoinsListItem[]> {
    if (!list.length) {
      return [];
    }
    return this.checkStableCoinsListMemo(list);
  }

  private checkStableCoinsListMemo = memoizee(
    async (list: ICheckStableCoinsListParamsItem[]) => {
      const client = await this.getRawDataClient(EServiceEndpointEnum.Swap);
      const response = await client.post<
        IFetchResponse<ICheckStableCoinsListItem[]>
      >('/swap/v1/check-stable-coins-list', list);
      return response.data?.data ?? [];
    },
    {
      max: 100,
      maxAge: timerUtils.getTimeDurationMs({ hour: 12 }),
      promise: true,
    },
  );

  @backgroundMethod()
  async checkSupportSwap({ networkId }: { networkId: string }) {
    return this.checkSupportSwapMemo(networkId);
  }

  checkSupportSwapMemo = memoizee(
    async (networkId: string) => {
      const client = await this.getClient(EServiceEndpointEnum.Swap);
      const resp = await client.get<{
        data: ISwapCheckSupportResponse[];
      }>(`/swap/v1/check-support`, {
        params: {
          networkId,
          protocol: EProtocolOfExchange.SWAP,
        },
      });
      return resp.data.data[0];
    },
    {
      max: 10,
      maxAge: timerUtils.getTimeDurationMs({ minute: 3 }),
      promise: true,
      primitive: true,
    },
  );

  @backgroundMethod()
  async fetchApproveAllowanceForDisplay({
    networkId,
    tokenAddress,
    spenderAddress,
    walletAddress,
    accountId,
    amount,
  }: {
    networkId: string;
    tokenAddress: string;
    spenderAddress: string;
    walletAddress: string;
    accountId?: string;
    amount: string;
  }) {
    // Read-only allowance lookup for passive display surfaces. Skips the
    // shared abort controller so concurrent display queries (or the swap /
    // bulk-send authorization state machines) don't cancel each other.
    const params = {
      networkId,
      tokenAddress,
      spenderAddress,
      walletAddress,
      amount,
    };
    const client = await this.getClient(EServiceEndpointEnum.Swap);
    const { data } = await client.get<
      IFetchResponse<ISwapApproveAllowanceResponse>
    >('/swap/v1/allowance', {
      params,
      headers:
        await this.backgroundApi.serviceAccountProfile._getWalletTypeHeader({
          accountId,
        }),
    });
    return data?.data;
  }

  @backgroundMethod()
  async fetchApproveAllowance({
    networkId,
    tokenAddress,
    spenderAddress,
    walletAddress,
    accountId,
    amount,
  }: {
    networkId: string;
    tokenAddress: string;
    spenderAddress: string;
    walletAddress: string;
    accountId?: string;
    amount: string;
  }) {
    await this.cancelCheckTokenApproveAllowance();
    const params = {
      networkId,
      tokenAddress,
      spenderAddress,
      walletAddress,
      amount,
    };
    const client = await this.getClient(EServiceEndpointEnum.Swap);
    this._checkTokenApproveAllowanceAbortController = new AbortController();
    try {
      const { data } = await client.get<
        IFetchResponse<ISwapApproveAllowanceResponse>
      >('/swap/v1/allowance', {
        params,
        signal: this._checkTokenApproveAllowanceAbortController.signal,
        headers:
          await this.backgroundApi.serviceAccountProfile._getWalletTypeHeader({
            accountId,
          }),
      });
      return data?.data;
    } catch (e) {
      if (axios.isCancel(e)) {
        // eslint-disable-next-line no-restricted-syntax, onekey/no-raw-error -- needs standard Error cause semantics
        throw new Error('swap check token approve allowance cancel', {
          cause: ESwapFetchCancelCause.SWAP_APPROVE_ALLOWANCE_CANCEL,
        });
      }
      throw e;
    }
  }

  private async getXmrSwapVault(networkId: string, accountId: string) {
    if (!isXmrSwapNetwork(networkId) || isXmrUnavailableOnWeb(networkId)) {
      throw new OneKeyLocalError('Unsupported XMR swap route');
    }
    const { default: XmrVault } = await import('../vaults/impls/xmr/Vault');
    const vault = await vaultFactory.getVault({ networkId, accountId });
    if (!(vault instanceof XmrVault)) {
      throw new OneKeyLocalError('Unsupported XMR swap account');
    }
    return vault;
  }

  private throwXmrSwapPreviewError(error: unknown): never {
    // The form owns feedback for the current input and drops stale results.
    if (error instanceof OneKeyError) {
      error.autoToast = false;
      throw error;
    }
    throw new OneKeyLocalError({
      autoToast: false,
      key: ETranslations.privacy_error_build_failed__msg,
      message: appLocale.intl.formatMessage({
        id: ETranslations.privacy_error_build_failed__msg,
      }),
    });
  }

  @backgroundMethod()
  async previewXmrSwapMaxAmount({
    networkId,
    accountId,
    fromAddress,
  }: {
    networkId: string;
    accountId: string;
    fromAddress: string;
  }): Promise<string> {
    try {
      const vault = await this.getXmrSwapVault(networkId, accountId);
      return await vault.previewSwapMaxAmount(fromAddress);
    } catch (error) {
      return this.throwXmrSwapPreviewError(error);
    }
  }

  @backgroundMethod()
  async checkXmrSwapPaymentWithFee({
    networkId,
    accountId,
    fromAddress,
    amountAtomic,
  }: {
    networkId: string;
    accountId: string;
    fromAddress: string;
    amountAtomic: string;
  }): Promise<void> {
    try {
      const vault = await this.getXmrSwapVault(networkId, accountId);
      await vault.checkSwapPaymentWithFee(fromAddress, amountAtomic);
    } catch (error) {
      this.throwXmrSwapPreviewError(error);
    }
  }

  @backgroundMethod()
  async fetchSwapNativeTokenConfig({
    networkId,
    throwOnError,
  }: {
    networkId: string;
    throwOnError?: boolean;
  }) {
    try {
      return await this.fetchSwapNativeTokenConfigMemo(networkId);
    } catch (e) {
      console.error(e);
      if (throwOnError) {
        throw e;
      }
      return {
        networkId,
        reserveGas: 0,
      };
    }
  }

  fetchSwapNativeTokenConfigMemo = memoizee(
    async (networkId: string) => {
      const client = await this.getClient(EServiceEndpointEnum.Swap);
      const resp = await client.get<{
        data: ISwapNativeTokenConfig;
      }>(`/swap/v1/native-token-config`, {
        params: { networkId },
      });
      return resp.data.data;
    },
    {
      max: 50,
      maxAge: timerUtils.getTimeDurationMs({ minute: 3 }),
      promise: true,
      primitive: true,
    },
  );

  // swap approving transaction
  @backgroundMethod()
  async getApprovingTransaction() {
    const { swapApprovingTransaction } = await inAppNotificationAtom.get();
    return swapApprovingTransaction;
  }

  @backgroundMethod()
  async getSpeedSwapApprovingTransaction() {
    const { speedSwapApprovingTransaction } = await inAppNotificationAtom.get();
    return speedSwapApprovingTransaction;
  }

  @backgroundMethod()
  async setApprovingTransaction(item?: ISwapApproveTransaction) {
    await inAppNotificationAtom.set((pre) => ({
      ...pre,
      swapApprovingTransaction: item,
      ...(item?.status !== ESwapApproveTransactionStatus.PENDING && {
        swapApprovingLoading: false,
      }),
    }));
  }

  @backgroundMethod()
  async setSpeedSwapApprovingTransaction(item?: ISwapApproveTransaction) {
    await inAppNotificationAtom.set((pre) => ({
      ...pre,
      speedSwapApprovingTransaction: item,
      ...(item?.status !== ESwapApproveTransactionStatus.PENDING && {
        speedSwapApprovingLoading: false,
      }),
    }));
  }

  @backgroundMethod()
  async closeApproving() {
    await inAppNotificationAtom.set((pre) => ({
      ...pre,
      swapApprovingTransaction: undefined,
      swapApprovingLoading: false,
    }));
  }

  @backgroundMethod()
  async closeSpeedSwapApproving() {
    await inAppNotificationAtom.set((pre) => ({
      ...pre,
      speedSwapApprovingTransaction: undefined,
      speedSwapApprovingLoading: false,
    }));
  }

  // --- swap provider manager
  @backgroundMethod()
  async fetchSwapProviderSupportNetworks({
    provider,
  }: {
    provider: string;
  }): Promise<Pick<ISwapNetworkBase, 'networkId'>[]> {
    const client = await this.getClient(EServiceEndpointEnum.Swap);
    const key = await this.getSwapCatalogReadKey(
      client.defaults?.baseURL,
      provider,
    );
    return shareAsyncRead(this.swapProviderNetworksReads, key, async () => {
      const { data } = await client.get<
        IFetchResponse<Pick<ISwapNetworkBase, 'networkId'>[]>
      >('/swap/v1/provider/support-networks', { params: { provider } });
      return data?.data ?? [];
    });
  }

  @backgroundMethod()
  async getSwapProviderManager() {
    const client = await this.getClient(EServiceEndpointEnum.Swap);
    const key = await this.getSwapCatalogReadKey(client.defaults?.baseURL);
    return shareAsyncRead(this.swapProvidersReads, key, async () => {
      const resp = await client.get<{
        data: ISwapServiceProvider[];
      }>(`/swap/v1/providers/list`);
      return resp.data.data;
    });
  }

  @backgroundMethod()
  async updateSwapProviderManager(
    data: ISwapProviderManager[],
    isBridge?: boolean,
  ) {
    if (isBridge) {
      await this.backgroundApi.simpleDb.swapConfigs.setBridgeProviderManager(
        data,
      );
      await inAppNotificationAtom.set((pre) => ({
        ...pre,
        bridgeProviderManager: data,
      }));
      return;
    }
    const shouldClearLegacyBridgeProviderManager =
      hasUnifiedCrossChainSwapProviderManagers(data);

    await this.backgroundApi.simpleDb.swapConfigs.setSwapProviderManager(data);
    if (shouldClearLegacyBridgeProviderManager) {
      await this.backgroundApi.simpleDb.swapConfigs.setBridgeProviderManager(
        [],
      );
    }
    await inAppNotificationAtom.set((pre) => ({
      ...pre,
      swapProviderManager: data,
      ...(shouldClearLegacyBridgeProviderManager
        ? { bridgeProviderManager: [] }
        : undefined),
    }));
  }

  @backgroundMethod()
  async updateSwapApprovingLoading(loading: boolean) {
    await inAppNotificationAtom.set((pre) => ({
      ...pre,
      swapApprovingLoading: loading,
    }));
  }

  @backgroundMethod()
  async cleanApprovingInterval() {
    this.approvingPollingRequestId += 1;
    if (this.approvingInterval) {
      clearTimeout(this.approvingInterval);
      this.approvingInterval = undefined;
    }
  }

  @backgroundMethod()
  async cleanSpeedSwapApprovingInterval() {
    if (this.speedSwapApprovingInterval) {
      clearTimeout(this.speedSwapApprovingInterval);
      this.speedSwapApprovingInterval = undefined;
    }
  }

  async approvingStateRunSync(
    networkId: string,
    txId: string,
    approvalRequestId?: string,
    pollingRequestId = this.approvingPollingRequestId,
  ) {
    let enableInterval = true;
    let trackedTxId: string | undefined = txId;
    const ownsPolling = () =>
      pollingRequestId === this.approvingPollingRequestId;
    const matchesApproval = (approval?: ISwapApproveTransaction) =>
      approval?.txId === trackedTxId &&
      approval?.fromToken.networkId === networkId &&
      approval?.approvalRequestId === approvalRequestId;
    try {
      const txState = await this.fetchTxState({
        txId,
        networkId,
      });
      await inAppNotificationAtom.set((pre) => {
        const approval = pre.swapApprovingTransaction;
        if (!ownsPolling() || !approval || !matchesApproval(approval)) {
          return pre;
        }
        const failed = txState.state === ESwapTxHistoryStatus.FAILED;
        if (failed || txState.state === ESwapTxHistoryStatus.SUCCESS) {
          enableInterval = false;
          trackedTxId = failed ? undefined : txId;
          return {
            ...pre,
            swapApprovingLoading: false,
            swapApprovingTransaction: {
              ...approval,
              txId: trackedTxId,
              ...(failed ? {} : { blockNumber: txState.blockNumber }),
              status: failed
                ? ESwapApproveTransactionStatus.FAILED
                : ESwapApproveTransactionStatus.SUCCESS,
            },
          };
        }
        return approval.status === ESwapApproveTransactionStatus.PENDING
          ? pre
          : {
              ...pre,
              swapApprovingTransaction: {
                ...approval,
                status: ESwapApproveTransactionStatus.PENDING,
              },
            };
      });
    } catch (e) {
      console.error(e);
    } finally {
      const approval = await this.getApprovingTransaction();
      if (ownsPolling() && matchesApproval(approval)) {
        if (enableInterval) {
          this.approvingIntervalCount += 1;
          void this.approvingStateAction();
        } else {
          void this.cleanApprovingInterval();
          this.approvingIntervalCount = 0;
        }
      }
    }
  }

  async speedSwapApprovingStateRunSync(networkId: string, txId: string) {
    let enableInterval = true;
    try {
      const txState = await this.fetchTxState({
        txId,
        networkId,
      });
      const preApproveTx = await this.getSpeedSwapApprovingTransaction();
      if (
        txState.state === ESwapTxHistoryStatus.SUCCESS ||
        txState.state === ESwapTxHistoryStatus.FAILED
      ) {
        enableInterval = false;
        if (preApproveTx) {
          if (
            txState.state === ESwapTxHistoryStatus.SUCCESS ||
            txState.state === ESwapTxHistoryStatus.FAILED
          ) {
            let newApproveTx: ISwapApproveTransaction = {
              ...preApproveTx,
              blockNumber: txState.blockNumber,
              status: ESwapApproveTransactionStatus.SUCCESS,
            };
            if (txState.state === ESwapTxHistoryStatus.FAILED) {
              newApproveTx = {
                ...preApproveTx,
                txId: undefined,
                status: ESwapApproveTransactionStatus.FAILED,
              };
            }
            await this.setSpeedSwapApprovingTransaction(newApproveTx);
          }
        }
      } else if (
        preApproveTx &&
        preApproveTx.status !== ESwapApproveTransactionStatus.PENDING
      ) {
        await this.setSpeedSwapApprovingTransaction({
          ...preApproveTx,
          status: ESwapApproveTransactionStatus.PENDING,
        });
      }
    } catch (e) {
      console.error(e);
    } finally {
      if (enableInterval) {
        this.speedSwapApprovingIntervalCount += 1;
        void this.speedSwapApprovingStateAction();
      } else {
        void this.cleanSpeedSwapApprovingInterval();
        this.speedSwapApprovingIntervalCount = 0;
      }
    }
  }

  @backgroundMethod()
  async approvingStateAction() {
    void this.cleanApprovingInterval();
    const pollingRequestId = this.approvingPollingRequestId;
    const approvingTransaction = await this.getApprovingTransaction();
    if (
      pollingRequestId === this.approvingPollingRequestId &&
      approvingTransaction?.txId
    ) {
      this.approvingInterval = setTimeout(
        () => {
          if (approvingTransaction.txId) {
            void this.approvingStateRunSync(
              approvingTransaction.fromToken.networkId,
              approvingTransaction.txId,
              approvingTransaction.approvalRequestId,
              pollingRequestId,
            );
          }
        },
        swapApprovingStateFetchInterval *
          (Math.floor(
            this.approvingIntervalCount /
              swapHistoryStateFetchRiceIntervalCount,
          ) +
            1),
      );
    }
  }

  @backgroundMethod()
  async speedSwapApprovingStateAction() {
    void this.cleanSpeedSwapApprovingInterval();
    const approvingTransaction = await this.getSpeedSwapApprovingTransaction();
    if (approvingTransaction && approvingTransaction.txId) {
      this.speedSwapApprovingInterval = setTimeout(
        () => {
          if (approvingTransaction.txId) {
            void this.speedSwapApprovingStateRunSync(
              approvingTransaction.fromToken.networkId,
              approvingTransaction.txId,
            );
          }
        },
        swapSpeedSwapApprovingStateFetchInterval *
          (Math.floor(
            this.speedSwapApprovingIntervalCount /
              swapHistoryStateFetchRiceIntervalCount,
          ) +
            1),
      );
    }
  }

  // --- swap history
  private async fetchSwapHistoryNetworks(
    networkIds: string[],
  ): Promise<IServerNetwork[]> {
    if (!networkIds.length) {
      return [];
    }
    try {
      const { networks } =
        await this.backgroundApi.serviceNetwork.getNetworksByIds({
          networkIds,
        });
      return networks;
    } catch (_error) {
      // History persistence must not fail when the server-network registry is
      // temporarily unavailable. Canonical IDs are retained and retried later.
      return [];
    }
  }

  private async enrichSwapHistoryItemNetworkInfo(
    item: ISwapTxHistory,
  ): Promise<ISwapTxHistory> {
    const networkIds = getSwapHistoryNetworkIdsToEnrich([item]);
    if (!networkIds.length) {
      return item;
    }
    const networks = await this.fetchSwapHistoryNetworks(networkIds);
    return (
      normalizeSwapHistoryNetworkInfo({ histories: [item], networks })
        .histories[0] ?? item
    );
  }

  private async repairSwapHistoryNetworkInfo(): Promise<ISwapTxHistory[]> {
    if (this._swapHistoryNetworkRepairPromise) {
      return this._swapHistoryNetworkRepairPromise;
    }

    const repairPromise = (async () => {
      await this.backgroundApi.simpleDb.swapHistory.recoverPendingSwapHistoryItems();
      const histories =
        await this.backgroundApi.simpleDb.swapHistory.getSwapHistoryList();
      const networkIds = getSwapHistoryNetworkIdsToEnrich(histories);
      if (!networkIds.length) {
        return histories;
      }
      const networks = await this.fetchSwapHistoryNetworks(networkIds);
      const repaired =
        await this.backgroundApi.simpleDb.swapHistory.repairSwapHistoryNetworkInfo(
          networks,
        );
      if (repaired.changed) {
        appEventBus.emit(EAppEventBusNames.RefreshSwapHistoryList, undefined);
      }
      return repaired.histories;
    })();
    this._swapHistoryNetworkRepairPromise = repairPromise;
    try {
      return await repairPromise;
    } finally {
      if (this._swapHistoryNetworkRepairPromise === repairPromise) {
        this._swapHistoryNetworkRepairPromise = undefined;
      }
    }
  }

  @backgroundMethod()
  async fetchSwapHistoryListFromSimple() {
    const histories = await this.repairSwapHistoryNetworkInfo();
    return histories.toSorted((a, b) => b.date.created - a.date.created);
  }

  private isSwapHistoryPendingStatus(history: ISwapTxHistory) {
    return (
      history.status === ESwapTxHistoryStatus.PENDING ||
      history.status === ESwapTxHistoryStatus.CANCELING
    );
  }

  private isReplacedLiveActivityDeposit(
    history: ISwapTxHistory,
    remoteTrackingEnabled: boolean,
  ) {
    return (
      remoteTrackingEnabled &&
      this.isReplacedLiveActivityDepositTxId(
        history.baseInfo.fromToken.networkId,
        history.txInfo.txId,
      ) &&
      !!buildSwapLiveActivitySnapshot(history)
    );
  }

  private isReplacedLiveActivityDepositTxId(
    networkId: string,
    txId: string | undefined,
  ) {
    return isReplacedDeposit(networkId, txId);
  }

  private shouldContinueLiveActivityRefundPolling(
    history: ISwapTxHistory,
    remoteTrackingEnabled: boolean,
  ) {
    if (!remoteTrackingEnabled) return false;
    const snapshot = buildSwapLiveActivitySnapshot(history);
    return (
      snapshot?.content.status === 'refunding' &&
      snapshot.order.expiresAtMs > Date.now()
    );
  }

  private isSameSwapHistoryItem(a: ISwapTxHistory, b: ISwapTxHistory) {
    if (isPrivateSendSwapHistoryItem(a) || isPrivateSendSwapHistoryItem(b)) {
      return isSamePrivateSendSwapHistoryItem(a, b);
    }
    const bPrimaryId = b.txInfo.useOrderId ? b.txInfo.orderId : b.txInfo.txId;
    const aPrimaryId = b.txInfo.useOrderId ? a.txInfo.orderId : a.txInfo.txId;
    return !!bPrimaryId && aPrimaryId === bPrimaryId;
  }

  private getSwapHistoryIntervalKey(swapTxHistory: ISwapTxHistory) {
    return swapTxHistory.txInfo.useOrderId
      ? (swapTxHistory.txInfo.orderId ?? '')
      : (swapTxHistory.txInfo.txId ?? '');
  }

  private getSwapHistoryIntervalKeys(swapTxHistory: ISwapTxHistory) {
    return Array.from(
      new Set(
        [
          this.getSwapHistoryIntervalKey(swapTxHistory),
          swapTxHistory.txInfo.txId,
          swapTxHistory.txInfo.orderId,
          swapTxHistory.swapInfo.orderId,
        ].filter((id): id is string => !!id),
      ),
    );
  }

  private async cleanSwapHistoryStateIntervals(
    ...swapTxHistories: ISwapTxHistory[]
  ) {
    const ids = Array.from(
      new Set(
        swapTxHistories.flatMap((item) =>
          this.getSwapHistoryIntervalKeys(item),
        ),
      ),
    );
    await Promise.all(ids.map((id) => this.cleanHistoryStateIntervals(id)));
  }

  @backgroundMethod()
  async syncSwapHistoryPendingList() {
    await this.fetchSwapHistoryListFromSimple();
    await this.swapHistoryMutationMutex.runExclusive(async () => {
      await this.flushSwapHistoryDurableRetries();
      const histories =
        await this.backgroundApi.simpleDb.swapHistory.getSwapHistoryList();
      const pendingHistories = histories.filter((history: ISwapTxHistory) =>
        this.isSwapHistoryPendingStatus(history),
      );
      await inAppNotificationAtom.set((pre) => ({
        ...pre,
        swapHistoryPendingList: filterSwapHistoryPendingList(pendingHistories),
      }));
    });
  }

  @backgroundMethod()
  async markAllSwapHistoryPreviewRead() {
    await this.backgroundApi.simpleDb.swapHistory.markUnreadTerminalPreviewRead(
      Date.now(),
    );
    // Re-derive the pending atom so subscribed UIs re-read the persisted list
    // (newly-read terminal items drop out of the preview).
    await this.syncSwapHistoryPendingList();
  }

  @backgroundMethod()
  async seedSwapHistoryPreviewReadIfNeeded() {
    await this.repairSwapHistoryNetworkInfo();
    const seeded =
      await this.backgroundApi.simpleDb.swapHistory.seedPreviewReadIfNeeded(
        Date.now(),
      );
    if (seeded) {
      // Re-derive the pending atom (same invalidation as
      // markAllSwapHistoryPreviewRead) so a foreground that already read the
      // pre-seed history re-reads it and drops the now-read legacy terminal
      // items from the preview, instead of keeping them for the whole session.
      await this.syncSwapHistoryPendingList();
    }
  }

  @backgroundMethod()
  async refreshSwapHistoryPendingStatusOnce() {
    const remoteTrackingEnabled = await liveActivityRemoteTracking.isReady();
    await this.fetchSwapHistoryListFromSimple();
    const pendingHistories = await this.swapHistoryMutationMutex.runExclusive(
      async () => {
        await this.flushSwapHistoryDurableRetries();
        const histories =
          await this.backgroundApi.simpleDb.swapHistory.getSwapHistoryList();
        const nextPendingHistories = histories.filter(
          (history: ISwapTxHistory) => this.isSwapHistoryPendingStatus(history),
        );
        await inAppNotificationAtom.set((pre) => ({
          ...pre,
          swapHistoryPendingList:
            filterSwapHistoryPendingList(nextPendingHistories),
        }));
        return histories.filter(
          (history) =>
            this.isSwapHistoryPendingStatus(history) ||
            this.shouldContinueLiveActivityRefundPolling(
              history,
              remoteTrackingEnabled,
            ),
        );
      },
    );

    if (!pendingHistories.length) {
      return;
    }

    await Promise.all(
      pendingHistories.map((swapTxHistory) =>
        this.swapHistoryStatusRunFetch(swapTxHistory, {
          shouldScheduleNextFetch: false,
          shouldShowToast: false,
        }),
      ),
    );
  }

  @backgroundMethod()
  async getSwapHistoryByTxId({
    txId,
    replacementNetworkId,
  }: {
    txId: string;
    replacementNetworkId?: string;
  }) {
    if (!txId) return undefined;
    const histories = await this.repairSwapHistoryNetworkInfo();
    // Exact lookups keep their previous semantics. A form waiting on the
    // original hash can opt into the replacement on its source network.
    return histories.find((item) =>
      replacementNetworkId
        ? matchesEarnSwapDeposit(item, txId, replacementNetworkId)
        : item.txInfo.txId === txId,
    );
  }

  @backgroundMethod()
  async getPrivateSendSwapHistory(source: IPrivateSendHistorySource) {
    const histories = await this.repairSwapHistoryNetworkInfo();
    return histories.find((item) =>
      matchesPrivateSendHistorySource(item, source),
    );
  }

  @backgroundMethod()
  async restoreEarnSwapHistory({
    scope,
    txId,
  }: {
    scope: string;
    txId: string;
  }): Promise<boolean> {
    let attemptId: string | undefined;
    let recoveryNetworkId: string | undefined;
    const log = (reason: string, error?: unknown) =>
      defaultLogger.staking.page.workflowDiagnostic(
        {
          flow: 'funding',
          step: 'restoreSwapHistory',
          attemptId,
          networkId: recoveryNetworkId,
          reason,
        },
        error,
      );
    const reject = (reason: string) => {
      log(reason);
      return false;
    };
    if (platformEnv.isWeb && !globalThis.navigator?.locks)
      return reject('storageLockUnavailable');
    if (!scope || !txId || scope.length > 2048 || txId.length > 256)
      return reject('invalidRequest');
    let parts: unknown;
    try {
      parts = JSON.parse(scope);
    } catch {
      return reject('invalidScope');
    }
    if (!Array.isArray(parts)) return reject('invalidScope');
    const loan = parts[0] === 'loan';
    const offset = loan ? 1 : 0;
    const normalized = (networkId: string, address: string) =>
      networkUtils.isEvmNetwork({ networkId })
        ? address.toLowerCase()
        : address;
    const result = this.swapHistoryMutationMutex.runExclusive(async () => {
      const funding =
        await this.backgroundApi.serviceStaking.getEarnFunding(scope);
      attemptId = funding?.swapTxUuid;
      if (
        funding?.status !== 'submitted' ||
        funding.txId !== txId ||
        !isEarnSwapRecovery(funding.swapRecovery) ||
        !funding.intentAmount
      )
        return reject('fundingMissingOrMismatched');
      const recovery = funding.swapRecovery;
      const { sender, receiver } = recovery;
      recoveryNetworkId = sender.networkId;
      if (
        parts[offset] !== sender.accountId ||
        parts[offset + 1] !== sender.networkId ||
        parts[offset + 2] !== normalized(sender.networkId, sender.address) ||
        parts[offset + 3] !== receiver.accountId ||
        parts[offset + 4] !== receiver.networkId ||
        parts[offset + 5] !==
          normalized(receiver.networkId, receiver.address) ||
        parts[offset + 6] !==
          normalized(sender.networkId, sender.token.contractAddress) ||
        parts[offset + (loan ? 8 : 7)] !==
          normalized(receiver.networkId, receiver.token.contractAddress) ||
        (loan &&
          ((parts[8] !== null && typeof parts[8] !== 'boolean') ||
            (parts[10] !== null && typeof parts[10] !== 'boolean') ||
            Boolean(parts[8]) !== Boolean(sender.token.isNative) ||
            Boolean(parts[10]) !== Boolean(receiver.token.isNative))) ||
        sender.token.networkId !== sender.networkId ||
        receiver.token.networkId !== receiver.networkId ||
        !new BigNumber(funding.intentAmount).eq(sender.amount)
      )
        return reject('fundingIdentityMismatch');
      const [senderAddress, receiverAddress] = await Promise.all([
        this.backgroundApi.serviceAccount.getAccountAddressForApi({
          accountId: sender.accountId,
          networkId: sender.networkId,
        }),
        this.backgroundApi.serviceAccount.getAccountAddressForApi({
          accountId: receiver.accountId,
          networkId: receiver.networkId,
        }),
      ]);
      if (
        !senderAddress ||
        !receiverAddress ||
        normalized(sender.networkId, senderAddress) !==
          normalized(sender.networkId, sender.address) ||
        normalized(receiver.networkId, receiverAddress) !==
          normalized(receiver.networkId, receiver.address)
      )
        return reject('accountChanged');
      const histories = await this.repairSwapHistoryNetworkInfo();
      const current =
        await this.backgroundApi.serviceStaking.getEarnFunding(scope);
      if (
        current?.status !== 'submitted' ||
        current.txId !== txId ||
        !isEqual(current.swapRecovery, recovery)
      )
        return reject('fundingChanged');
      const existing = histories.find((item) =>
        matchesEarnSwapDeposit(item, txId, sender.networkId),
      );
      if (existing) {
        if (
          existing.accountInfo.sender.accountId !== sender.accountId ||
          existing.accountInfo.sender.networkId !== sender.networkId ||
          existing.accountInfo.receiver.accountId !== receiver.accountId ||
          existing.accountInfo.receiver.networkId !== receiver.networkId ||
          existing.baseInfo.fromToken.networkId !== sender.networkId ||
          existing.baseInfo.toToken.networkId !== receiver.networkId ||
          normalized(
            sender.networkId,
            existing.baseInfo.fromToken.contractAddress,
          ) !== normalized(sender.networkId, sender.token.contractAddress) ||
          normalized(
            receiver.networkId,
            existing.baseInfo.toToken.contractAddress,
          ) !==
            normalized(receiver.networkId, receiver.token.contractAddress) ||
          Boolean(existing.baseInfo.fromToken.isNative) !==
            Boolean(sender.token.isNative) ||
          Boolean(existing.baseInfo.toToken.isNative) !==
            Boolean(receiver.token.isNative) ||
          normalized(sender.networkId, existing.txInfo.sender) !==
            normalized(sender.networkId, sender.address) ||
          normalized(receiver.networkId, existing.txInfo.receiver) !==
            normalized(receiver.networkId, receiver.address)
        )
          return reject('historyIdentityMismatch');
        if (!current.sourceTxFailed) return true;
        // A failure of the original wallet transaction cannot establish that
        // a locally broadcast speed-up or cancellation also failed.
        if (
          (existing.txInfo.walletTxId ?? existing.txInfo.txId) !== txId ||
          ![
            ESwapTxHistoryStatus.PENDING,
            ESwapTxHistoryStatus.FAILED,
            ESwapTxHistoryStatus.CANCELED,
            ESwapTxHistoryStatus.EXPIRED,
            ESwapTxHistoryStatus.REFUNDED,
          ].includes(existing.status)
        )
          return reject('historyIdentityMismatch');
        const updated =
          await this.backgroundApi.simpleDb.swapHistory.markEarnSwapSourceFailed(
            existing,
          );
        if (
          !updated ||
          !updated.sourceTxFailed ||
          ![
            ESwapTxHistoryStatus.FAILED,
            ESwapTxHistoryStatus.CANCELED,
            ESwapTxHistoryStatus.EXPIRED,
            ESwapTxHistoryStatus.REFUNDED,
          ].includes(updated.status)
        )
          return reject('sourceFailureNotPersisted');
        this.discardSwapHistoryDurableRetry(updated);
        await inAppNotificationAtom.set((previous) => ({
          ...previous,
          swapHistoryPendingList: filterSwapHistoryPendingList(
            previous.swapHistoryPendingList,
          ).filter(
            (item) =>
              !matchesSwapHistoryDeposit(item, updated, updated.txInfo.txId),
          ),
        }));
        appEventBus.emit(EAppEventBusNames.RefreshSwapHistoryList, undefined);
        return true;
      }
      const history = buildRecoveredEarnSwapHistory(recovery, txId);
      if (current.sourceTxFailed) {
        history.status = ESwapTxHistoryStatus.FAILED;
        history.sourceTxFailed = true;
      }
      const staged = await this.retrySwapHistoryPersistence(() =>
        this.backgroundApi.simpleDb.swapHistory.stagePendingSwapHistoryItem(
          history,
        ),
      );
      if (!staged) return reject('historyNotStaged');
      if (history.sourceTxFailed) {
        this.discardSwapHistoryDurableRetry(history);
      }
      await this.backgroundApi.simpleDb.swapHistory
        .commitPendingSwapHistoryItem(history)
        .catch((error: unknown) => log('historyCommitFailed', error));
      await inAppNotificationAtom
        .set((previous) => {
          const pending = filterSwapHistoryPendingList(
            previous.swapHistoryPendingList,
          );
          if (current.sourceTxFailed) {
            return {
              ...previous,
              swapHistoryPendingList: pending.filter(
                (item) => !matchesSwapHistoryDeposit(item, history, txId),
              ),
            };
          }
          if (pending.some((item) => this.isSameSwapHistoryItem(item, history)))
            return previous;
          return {
            ...previous,
            swapHistoryPendingList: [...pending, history],
          };
        })
        .catch((error: unknown) => log('historyNotificationFailed', error));
      appEventBus.emit(EAppEventBusNames.RefreshSwapHistoryList, undefined);
      return true;
    });
    return result.catch((error: unknown) => {
      log('restoreFailed', error);
      throw error;
    });
  }

  /**
   * The failures worth retrying here — a quota rejection, a busy or briefly
   * unavailable store — do not clear within a tick, so the attempts have to be
   * spaced to be worth making at all. Same shape as the Earn order retry in
   * ServiceStaking; p-retry is ESM-only and would not load under jest here.
   */
  private async retrySwapHistoryPersistence(operation: () => Promise<boolean>) {
    let lastError = new Error('Persist swap history failed');
    for (
      let attempt = 0;
      attempt < SWAP_HISTORY_PERSIST_MAX_ATTEMPTS;
      attempt += 1
    ) {
      try {
        return await operation();
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
        if (attempt < SWAP_HISTORY_PERSIST_MAX_ATTEMPTS - 1) {
          await timerUtils.wait(
            SWAP_HISTORY_PERSIST_RETRY_MIN_TIMEOUT_MS * (attempt + 1),
          );
        }
      }
    }
    throw lastError;
  }

  private logSwapHistoryPersistError(error: unknown) {
    defaultLogger.app.error.log(
      `Persist swap history error: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }

  private enqueueSwapHistoryDurableRetry(item: ISwapTxHistory) {
    const key = this.getSwapHistoryIntervalKey(item);
    if (!key) {
      return;
    }
    this.swapHistoryDurableRetryQueue.delete(key);
    if (
      this.swapHistoryDurableRetryQueue.size >=
      SWAP_HISTORY_DURABLE_RETRY_MAX_ENTRIES
    ) {
      // Map iteration is insertion-ordered, so this drops the oldest. Logged
      // rather than dropped quietly: it is a broadcast swap losing its last
      // chance at a durable record.
      const [oldestKey] = this.swapHistoryDurableRetryQueue.keys();
      this.swapHistoryDurableRetryQueue.delete(oldestKey);
      defaultLogger.app.error.log(
        `Swap history durable retry queue is full; dropped ${oldestKey}`,
      );
    }
    this.swapHistoryDurableRetryQueue.set(key, item);
    this.syncSwapHistoryDurableRetrySchedule();
  }

  private discardSwapHistoryDurableRetry(item: ISwapTxHistory) {
    const key = this.getSwapHistoryIntervalKey(item);
    const queued = this.swapHistoryDurableRetryQueue.get(key);
    if (
      queued &&
      queued.txInfo.txId === item.txInfo.txId &&
      queued.baseInfo.fromToken.networkId === item.baseInfo.fromToken.networkId
    ) {
      this.swapHistoryDurableRetryQueue.delete(key);
      this.syncSwapHistoryDurableRetrySchedule();
    }
  }

  private clearSwapHistoryDurableRetrySchedule() {
    if (this.swapHistoryDurableRetryTimer !== undefined) {
      clearTimeout(this.swapHistoryDurableRetryTimer);
      this.swapHistoryDurableRetryTimer = undefined;
    }
    this.swapHistoryDurableRetryTimeoutMs =
      SWAP_HISTORY_DURABLE_RETRY_MIN_TIMEOUT_MS;
  }

  private syncSwapHistoryDurableRetrySchedule() {
    if (!this.swapHistoryDurableRetryQueue.size) {
      this.clearSwapHistoryDurableRetrySchedule();
      return;
    }
    if (this.swapHistoryDurableRetryTimer !== undefined) {
      return;
    }
    const timeoutMs = this.swapHistoryDurableRetryTimeoutMs;
    this.swapHistoryDurableRetryTimeoutMs = Math.min(
      timeoutMs * 2,
      SWAP_HISTORY_DURABLE_RETRY_MAX_TIMEOUT_MS,
    );
    this.swapHistoryDurableRetryTimer = setTimeout(() => {
      this.swapHistoryDurableRetryTimer = undefined;
      void this.flushSwapHistoryDurableRetriesWithLock().catch((error) => {
        this.logSwapHistoryPersistError(error);
        this.syncSwapHistoryDurableRetrySchedule();
      });
    }, timeoutMs);
  }

  /**
   * Entry point for timer, reconcile, and status-poll callers outside the mutex.
   */
  private async flushSwapHistoryDurableRetriesWithLock() {
    // Checked before taking the mutex: this runs on every poll tick, and the
    // queue is empty in every ordinary session.
    if (!this.swapHistoryDurableRetryQueue.size) {
      return;
    }
    await this.swapHistoryMutationMutex.runExclusive(() =>
      this.flushSwapHistoryDurableRetries(),
    );
  }

  /**
   * Re-attempts the durable write for swaps that reached no store at all.
   *
   * One attempt per item per pass. The independent timer provides the spacing,
   * so this method never holds the mutex while waiting. Must run before a
   * reconcile reads storage, otherwise the rebuild evicts these items from the
   * atom before they have been written back into it.
   *
   * Caller holds swapHistoryMutationMutex.
   */
  private async flushSwapHistoryDurableRetries() {
    if (!this.swapHistoryDurableRetryQueue.size) {
      return;
    }
    // Iterated live rather than over a copy: removing the current entry mid-loop
    // is well-defined for Map, and the caller's mutex rules out a concurrent
    // writer, so a snapshot would only risk acting on a stale payload.
    for (const [key, item] of this.swapHistoryDurableRetryQueue) {
      try {
        const staged =
          await this.backgroundApi.simpleDb.swapHistory.stagePendingSwapHistoryItem(
            item,
          );
        if (!staged) {
          this.syncSwapHistoryDurableRetrySchedule();
          return;
        }
      } catch (error) {
        this.logSwapHistoryPersistError(error);
        // Every queued item targets the same store, so one rejection settles
        // the rest of this pass too.
        this.syncSwapHistoryDurableRetrySchedule();
        return;
      }
      // Staged is already durable — recoverPendingSwapHistoryItems promotes it
      // on the next history read even if the commit below never lands.
      this.swapHistoryDurableRetryQueue.delete(key);
      try {
        await this.backgroundApi.simpleDb.swapHistory.commitPendingSwapHistoryItem(
          item,
        );
      } catch (error) {
        this.logSwapHistoryPersistError(error);
      }
      this.publishSwapHistoryLiveActivity(item);
    }
    this.syncSwapHistoryDurableRetrySchedule();
  }

  private publishSwapHistoryLiveActivity(item: ISwapTxHistory) {
    if (
      item.swapInfo.liveActivityOrderKey &&
      this.isSwapHistoryPendingStatus(item)
    ) {
      void this.backgroundApi.serviceLiveActivity
        .onSwapBroadcast(item)
        .catch(() => undefined);
    }
  }

  /**
   * Records a swap, and reports whether the record actually reached storage.
   *
   * A pending item is broadcast before this runs, so aborting the caller's
   * post-broadcast flow on a storage error would strand the user worse than a
   * missing row does — hence the failures are caught rather than thrown. What
   * must not follow from that is the caller reading a resolved promise as an
   * acknowledgement: `durable: false` means nothing survives a runtime restart,
   * because the notification atom this still publishes to is not persisted.
   */
  @backgroundMethod()
  async addSwapHistoryItem(
    item: ISwapTxHistory,
  ): Promise<{ durable: boolean }> {
    const remoteTrackingEnabled = await liveActivityRemoteTracking.isReady();
    if (remoteTrackingEnabled && buildSwapLiveActivitySnapshot(item)) {
      item.swapInfo.liveActivityOrderKey = getSwapLiveActivityOrderKey(item);
    }
    const enrichedItem = await this.enrichSwapHistoryItemNetworkInfo(item);
    const isPending = this.isSwapHistoryPendingStatus(enrichedItem);
    let durable = true;
    await this.swapHistoryMutationMutex.runExclusive(async () => {
      const persistHistoryItem = () =>
        this.backgroundApi.simpleDb.swapHistory.addSwapHistoryItem(
          enrichedItem,
        );
      let pendingWriteStaged = false;
      if (isPending) {
        try {
          pendingWriteStaged = await this.retrySwapHistoryPersistence(() =>
            this.backgroundApi.simpleDb.swapHistory.stagePendingSwapHistoryItem(
              enrichedItem,
            ),
          );
        } catch (error) {
          this.logSwapHistoryPersistError(error);
        }
      } else {
        durable = await persistHistoryItem();
      }
      await inAppNotificationAtom.set((pre) => {
        const filteredList = filterSwapHistoryPendingList(
          pre.swapHistoryPendingList,
        );
        const matchFn = (i: ISwapTxHistory) =>
          this.isSameSwapHistoryItem(i, enrichedItem);
        const unmatchedList = filteredList.filter((i) => !matchFn(i));
        if (isPending) {
          return {
            ...pre,
            swapHistoryPendingList: [...unmatchedList, enrichedItem],
          };
        }
        const matchedInPendingList = filteredList.some(matchFn);
        if (matchedInPendingList) {
          return {
            ...pre,
            swapHistoryPendingList: filteredList.map((i) =>
              matchFn(i) ? enrichedItem : i,
            ),
          };
        }
        // Item already exists — only update state if dirty entries were removed,
        // otherwise return the original reference to avoid unnecessary re-renders.
        if (filteredList.length !== pre.swapHistoryPendingList.length) {
          return { ...pre, swapHistoryPendingList: filteredList };
        }
        return pre;
      });
      if (isPending) {
        try {
          const committed = await this.retrySwapHistoryPersistence(() =>
            pendingWriteStaged
              ? this.backgroundApi.simpleDb.swapHistory.commitPendingSwapHistoryItem(
                  enrichedItem,
                )
              : persistHistoryItem(),
          );
          durable = committed || pendingWriteStaged;
        } catch (error) {
          this.logSwapHistoryPersistError(error);
          // A staged write is already durable: recoverPendingSwapHistoryItems
          // promotes it on the next history read. Only losing both leaves the
          // item with no storage backing at all.
          durable = pendingWriteStaged;
        }
      }
      if (durable) {
        this.swapHistoryDurableRetryQueue.delete(
          this.getSwapHistoryIntervalKey(enrichedItem),
        );
        this.syncSwapHistoryDurableRetrySchedule();
      } else if (isPending) {
        this.enqueueSwapHistoryDurableRetry(enrichedItem);
      }
    });
    if (durable) this.publishSwapHistoryLiveActivity(enrichedItem);
    if (isPrivateSendSwapHistoryItem(enrichedItem) && !isPending) {
      appEventBus.emit(EAppEventBusNames.HistoryTxStatusChanged, undefined);
    }
    return { durable };
  }

  /**
   * Status updates can only change a committed row or promote its durable
   * pending-write stage. A deleted item has neither, so it cannot be reinserted.
   */
  private async persistSwapHistoryUpdate(
    item: ISwapTxHistory,
    oldTxId?: string,
    feeUpdate?: ISwapHistoryFeeUpdate,
    shouldCommit?: () => boolean,
    requirePersisted?: boolean,
    sourceTxId?: string,
  ) {
    let persistedItem: ISwapTxHistory | undefined;
    if (shouldCommit) {
      persistedItem =
        await this.backgroundApi.simpleDb.swapHistory.updateSwapHistoryItemIfCurrent(
          item,
          shouldCommit,
          feeUpdate,
          sourceTxId,
        );
    } else if (feeUpdate) {
      persistedItem =
        await this.backgroundApi.simpleDb.swapHistory.updateSwapHistoryItem(
          item,
          oldTxId,
          feeUpdate,
        );
    } else {
      persistedItem =
        await this.backgroundApi.simpleDb.swapHistory.updateSwapHistoryItem(
          item,
          oldTxId,
        );
    }
    // The durable write for a queued item never landed, so this update had
    // nothing to change. Re-queue under the current identity instead, or the
    // retry would eventually persist a status the swap has already left.
    const key = this.getSwapHistoryIntervalKey(item);
    const previousTxId = oldTxId ?? sourceTxId;
    const queuedKey =
      previousTxId && this.swapHistoryDurableRetryQueue.has(previousTxId)
        ? previousTxId
        : key;
    if (shouldCommit && !shouldCommit()) {
      throw new OneKeyLocalError(
        'Swap history status was superseded during refresh',
      );
    }
    if (
      (shouldCommit || requirePersisted) &&
      !persistedItem &&
      !this.swapHistoryDurableRetryQueue.has(queuedKey)
    ) {
      return undefined;
    }
    const updatedItem = persistedItem ?? item;
    if (this.swapHistoryDurableRetryQueue.has(queuedKey)) {
      this.swapHistoryDurableRetryQueue.delete(queuedKey);
      this.enqueueSwapHistoryDurableRetry(updatedItem);
    }
    return updatedItem;
  }

  @backgroundMethod()
  async updateSwapHistoryTx({
    accountId,
    networkId,
    oldTxId,
    newTxId,
    status,
  }: {
    accountId?: string;
    networkId: string;
    oldTxId: string;
    newTxId: string;
    status: ESwapTxHistoryStatus;
  }) {
    const closeActivity = status !== ESwapTxHistoryStatus.PENDING;
    if (platformEnv.isNativeIOS) {
      const now = Date.now();
      markReplacedDeposit(networkId, oldTxId, now + 8 * 60 * 60 * 1000);
      if (closeActivity) {
        void this.backgroundApi.serviceLiveActivity
          ?.onSwapDepositReplaced?.({ networkId, oldTxId })
          ?.catch((error: unknown) => {
            defaultLogger.notification.jpush.consoleError(
              'Live Activity replacement notification failed',
              {
                errorType: error instanceof Error ? error.name : 'UnknownError',
              },
            );
          });
      }
    }
    const remoteTrackingEnabled = await liveActivityRemoteTracking.isReady();
    const foundHistory = await this.swapHistoryMutationMutex.runExclusive(
      async () => {
        const { swapHistoryPendingList } = await inAppNotificationAtom.get();
        const matchesOldDeposit = (item: ISwapTxHistory) =>
          isPrivateSendSwapHistoryItem(item)
            ? matchesPrivateSendHistorySource(item, {
                accountId: accountId ?? '',
                networkId,
                txId: oldTxId,
              })
            : item.baseInfo.fromToken.networkId === networkId &&
              (!accountId || item.accountInfo.sender.accountId === accountId) &&
              (item.txInfo.walletTxId ?? item.txInfo.txId) === oldTxId;
        // A replacement comes from the wallet. A provider settlement hash can
        // be shared by multiple orders and must not select a different row.
        const matches = filterSwapHistoryPendingList(
          swapHistoryPendingList,
        ).filter(matchesOldDeposit);
        if (matches.length !== 1) return false;
        const [oldHistoryItem] = matches;
        const storedTxId = oldHistoryItem.txInfo.txId;
        if (!storedTxId || !this.isSwapHistoryPendingStatus(oldHistoryItem))
          return false;
        const liveActivitySnapshot = platformEnv.isNativeIOS
          ? buildSwapLiveActivitySnapshot(oldHistoryItem)
          : undefined;
        // A provider settlement may be shared by other orders. Block the
        // wallet deposit and this order only, never the shared settlement.
        if (liveActivitySnapshot && closeActivity) {
          markBlockedOrder(
            liveActivitySnapshot.order.orderKey,
            Math.max(
              liveActivitySnapshot.order.expiresAtMs,
              Date.now() + 8 * 60 * 60 * 1000,
            ),
          );
          void this.backgroundApi.serviceLiveActivity
            ?.onSwapDepositReplaced?.({
              networkId,
              oldTxId,
              orderKey: liveActivitySnapshot.order.orderKey,
              expiresAtMs: liveActivitySnapshot.order.expiresAtMs,
            })
            ?.catch((error: unknown) => {
              defaultLogger.notification.jpush.consoleError(
                'Live Activity replacement notification failed',
                {
                  errorType:
                    error instanceof Error ? error.name : 'UnknownError',
                },
              );
            });
        }
        const updated = Date.now();
        const newHistoryItem = await this.enrichSwapHistoryItemNetworkInfo({
          ...oldHistoryItem,
          date: { ...oldHistoryItem.date, updated },
          txInfo: {
            ...oldHistoryItem.txInfo,
            txId: newTxId,
            ...(!isPrivateSendSwapHistoryItem(oldHistoryItem)
              ? {
                  replacedOriginalTxId:
                    oldHistoryItem.txInfo.replacedOriginalTxId ?? oldTxId,
                  walletTxId: undefined,
                }
              : undefined),
          },
          swapInfo: {
            ...oldHistoryItem.swapInfo,
            ...(liveActivitySnapshot && remoteTrackingEnabled
              ? {
                  liveActivityOrderKey:
                    getSwapLiveActivityOrderKey(oldHistoryItem),
                }
              : undefined),
          },
          status,
        });
        const persisted = await this.persistSwapHistoryUpdate(
          newHistoryItem,
          storedTxId,
          undefined,
          undefined,
          true,
        );
        if (!persisted) return true;
        const intervalKey = this.getSwapHistoryIntervalKey(oldHistoryItem);
        if (intervalKey) await this.cleanHistoryStateIntervals(intervalKey);
        await inAppNotificationAtom.set((pre) => {
          const pending = filterSwapHistoryPendingList(
            pre.swapHistoryPendingList,
          );
          const newPendingList = persisted.sourceTxFailed
            ? pending.filter((item) => !matchesOldDeposit(item))
            : pending.map((item) =>
                matchesOldDeposit(item) ? persisted : item,
              );
          return {
            ...pre,
            swapHistoryPendingList: newPendingList,
          };
        });
        return true;
      },
    );
    if (foundHistory) return;
    const approvingTransaction = await this.getApprovingTransaction();
    if (
      approvingTransaction &&
      approvingTransaction.status === ESwapApproveTransactionStatus.PENDING &&
      approvingTransaction.txId === oldTxId
    ) {
      approvingTransaction.txId = newTxId;
      await this.setApprovingTransaction(approvingTransaction);
    }
  }

  @backgroundMethod()
  async updateSwapHistoryItem(
    item: ISwapTxHistory,
    options?: {
      shouldShowToast?: boolean;
      privateSendFeeUpdate?: ISwapHistoryFeeUpdate;
      rejectReplacedLiveActivityDeposit?: string;
    },
  ) {
    const { swapHistoryPendingList } = await inAppNotificationAtom.get();
    const shouldShowToast = options?.shouldShowToast ?? true;
    const filteredList = filterSwapHistoryPendingList(swapHistoryPendingList);
    const sourceTxId = options?.rejectReplacedLiveActivityDeposit;
    const matchFn = (i: ISwapTxHistory) =>
      sourceTxId
        ? matchesSwapHistoryDeposit(i, item, sourceTxId)
        : this.isSameSwapHistoryItem(i, item);
    let oldItem = filteredList.find(matchFn);
    const updated = Date.now();
    item.date = { ...item.date, updated };
    if (
      !sourceTxId &&
      oldItem?.status === ESwapTxHistoryStatus.CANCELING &&
      item.status === ESwapTxHistoryStatus.SUCCESS
    ) {
      // Status polling reads the caller object after this method resolves, so
      // preserve the original in-place cancellation reconciliation contract.
      item.status = ESwapTxHistoryStatus.CANCELED;
    }
    let enrichedItem = await this.enrichSwapHistoryItemNetworkInfo(item);
    const publishHistorySideEffects = () => {
      if (oldItem && !enrichedItem.sourceTxFailed) {
        if (
          enrichedItem.txInfo.receiverTransactionId &&
          !this._crossChainReceiveTxBlockNotificationMap[
            enrichedItem.txInfo.receiverTransactionId
          ]
        ) {
          void this.backgroundApi.serviceNotification.blockNotificationForTxId({
            networkId: enrichedItem.baseInfo.toToken.networkId,
            tx: enrichedItem.txInfo.receiverTransactionId,
          });
          this._crossChainReceiveTxBlockNotificationMap[
            enrichedItem.txInfo.receiverTransactionId
          ] = true;
        }
        const isPrivateSendHistory = isPrivateSendSwapHistoryItem(enrichedItem);
        const isSuccessStatus =
          enrichedItem.status === ESwapTxHistoryStatus.SUCCESS ||
          enrichedItem.status === ESwapTxHistoryStatus.PARTIALLY_FILLED;
        if (
          shouldShowToast &&
          enrichedItem.status !== ESwapTxHistoryStatus.PENDING &&
          (!isPrivateSendHistory || isSuccessStatus)
        ) {
          let toastTitleId = ETranslations.swap_page_toast_swap_failed;
          if (isSuccessStatus) {
            toastTitleId = isPrivateSendHistory
              ? ETranslations.private_send_success
              : ETranslations.swap_page_toast_swap_successful;
          }
          let fromAmountFinal = enrichedItem.baseInfo.fromAmount;
          if (enrichedItem.swapInfo.otherFeeInfos?.length) {
            enrichedItem.swapInfo.otherFeeInfos.forEach((extraFeeInfo) => {
              if (
                equalTokenNoCaseSensitive({
                  token1: extraFeeInfo.token,
                  token2: enrichedItem.baseInfo.fromToken,
                })
              ) {
                fromAmountFinal = new BigNumber(fromAmountFinal)
                  .plus(extraFeeInfo.amount ?? 0)
                  .toFixed();
              }
            });
          }
          void this.backgroundApi.serviceApp.showToast({
            method: isSuccessStatus ? 'success' : 'error',
            title: appLocale.intl.formatMessage({
              id: toastTitleId,
            }),
            message: `${numberFormat(getSwapHistoryDisplayFromAmount(enrichedItem, fromAmountFinal), formatter)} ${
              enrichedItem.baseInfo.fromToken.symbol
            } → ${numberFormat(getSwapHistoryDisplayToAmount(enrichedItem), formatter)} ${
              enrichedItem.baseInfo.toToken.symbol
            }`,
          });
        }
      }
    };
    await this.swapHistoryMutationMutex.runExclusive(async () => {
      if (
        options?.rejectReplacedLiveActivityDeposit &&
        this.isReplacedLiveActivityDepositTxId(
          item.baseInfo.fromToken.networkId,
          options.rejectReplacedLiveActivityDeposit,
        )
      ) {
        throw new OneKeyLocalError(
          'Swap deposit was replaced during status refresh',
        );
      }
      if (sourceTxId) {
        const current = await inAppNotificationAtom.get();
        oldItem = filterSwapHistoryPendingList(
          current.swapHistoryPendingList,
        ).find(matchFn);
        if (
          oldItem?.status === ESwapTxHistoryStatus.CANCELING &&
          item.status === ESwapTxHistoryStatus.SUCCESS
        ) {
          item.status = ESwapTxHistoryStatus.CANCELED;
          enrichedItem.status = ESwapTxHistoryStatus.CANCELED;
        }
      }
      const persisted = await this.persistSwapHistoryUpdate(
        enrichedItem,
        undefined,
        options?.privateSendFeeUpdate,
        options?.rejectReplacedLiveActivityDeposit
          ? () =>
              !this.isReplacedLiveActivityDepositTxId(
                item.baseInfo.fromToken.networkId,
                options.rejectReplacedLiveActivityDeposit,
              ) &&
              !this.pendingSwapHistoryDeletes.has(
                options.rejectReplacedLiveActivityDeposit ?? '',
              )
          : undefined,
        undefined,
        options?.rejectReplacedLiveActivityDeposit,
      );
      if (!persisted) {
        throw new OneKeyLocalError(
          'Swap history status update was not committed',
        );
      }
      enrichedItem = persisted;
      if (
        options?.rejectReplacedLiveActivityDeposit &&
        this.isReplacedLiveActivityDepositTxId(
          item.baseInfo.fromToken.networkId,
          options.rejectReplacedLiveActivityDeposit,
        )
      ) {
        throw new OneKeyLocalError(
          'Swap deposit was replaced during status refresh',
        );
      }
      if (oldItem) {
        await inAppNotificationAtom.set((pre) => {
          const newPendingList = filterSwapHistoryPendingList(
            pre.swapHistoryPendingList,
          ).map((i) => (matchFn(i) ? enrichedItem : i));
          return {
            ...pre,
            swapHistoryPendingList: newPendingList,
          };
        });
      }
      if (
        options?.rejectReplacedLiveActivityDeposit &&
        !this.isReplacedLiveActivityDepositTxId(
          item.baseInfo.fromToken.networkId,
          options.rejectReplacedLiveActivityDeposit,
        )
      ) {
        publishHistorySideEffects();
      }
    });
    if (!sourceTxId) {
      publishHistorySideEffects();
    }
    if (isPrivateSendSwapHistoryItem(enrichedItem)) {
      appEventBus.emit(EAppEventBusNames.HistoryTxStatusChanged, undefined);
    }
    return enrichedItem;
  }

  @backgroundMethod()
  async cleanSwapHistoryItems(
    statuses?: ESwapTxHistoryStatus[],
    options?: ISwapHistoryClearOptions,
  ) {
    const shouldDeleteHistory = (item: ISwapTxHistory) =>
      shouldDeleteSwapHistoryItem(item, statuses, options);
    await this.swapHistoryMutationMutex.runExclusive(async () => {
      const deleted =
        await this.backgroundApi.simpleDb.swapHistory.deleteSwapHistoryItem(
          statuses,
          options,
        );
      const deletedIds = new Set(
        (deleted ?? []).map((item) => this.getSwapHistoryIntervalKey(item)),
      );
      // Reconciliation can evict a queued item from the pending atom, so
      // apply the clear scope to the queue entries directly.
      for (const [key, item] of this.swapHistoryDurableRetryQueue) {
        if (shouldDeleteHistory(item)) {
          this.swapHistoryDurableRetryQueue.delete(key);
          deletedIds.add(key);
        }
      }
      this.syncSwapHistoryDurableRetrySchedule();
      const inAppNotification = await inAppNotificationAtom.get();
      for (const item of filterSwapHistoryPendingList(
        inAppNotification.swapHistoryPendingList,
      ).filter(shouldDeleteHistory)) {
        deletedIds.add(this.getSwapHistoryIntervalKey(item));
      }
      await inAppNotificationAtom.set((pre) => ({
        ...pre,
        swapHistoryPendingList: filterSwapHistoryPendingList(
          pre.swapHistoryPendingList,
        ).filter((item) => !shouldDeleteHistory(item)),
      }));
      for (const id of deletedIds) {
        if (id) await this.cleanHistoryStateIntervals(id);
      }
    });
    // The history list refreshes off the pending-status key, which does not
    // change when only finished orders are removed. Signal list views to
    // re-fetch so a clear is reflected immediately instead of leaving stale rows.
    appEventBus.emit(EAppEventBusNames.RefreshSwapHistoryList, undefined);
  }

  @backgroundMethod()
  async cleanOneSwapHistory(txInfo: {
    txId?: string;
    useOrderId?: boolean;
    orderId?: string;
  }) {
    const txId = txInfo.txId;
    if (txId) {
      this.pendingSwapHistoryDeletes.set(
        txId,
        (this.pendingSwapHistoryDeletes.get(txId) ?? 0) + 1,
      );
    }
    try {
      await this.swapHistoryMutationMutex.runExclusive(async () => {
        await this.backgroundApi.simpleDb.swapHistory.deleteOneSwapHistory(
          txInfo,
        );
        const deleteHistoryId = txInfo.useOrderId
          ? (txInfo.orderId ?? '')
          : (txInfo.txId ?? '');
        // Same identity the retry queue is keyed by, so a pending durable retry
        // cannot write this history back after the user removed it.
        this.swapHistoryDurableRetryQueue.delete(deleteHistoryId);
        this.syncSwapHistoryDurableRetrySchedule();
        await inAppNotificationAtom.set((pre) => ({
          ...pre,
          swapHistoryPendingList: filterSwapHistoryPendingList(
            pre.swapHistoryPendingList,
          ).filter(
            (item) =>
              (item.txInfo.useOrderId
                ? item.txInfo.orderId
                : item.txInfo.txId) !== deleteHistoryId,
          ),
        }));
        await this.cleanHistoryStateIntervals(deleteHistoryId);
      });
    } finally {
      if (txId) {
        const remaining = (this.pendingSwapHistoryDeletes.get(txId) ?? 1) - 1;
        if (remaining > 0) this.pendingSwapHistoryDeletes.set(txId, remaining);
        else this.pendingSwapHistoryDeletes.delete(txId);
      }
    }
    // Deleting a finished order does not change the pending-status key the list
    // refreshes off, so signal list views to re-fetch (same reason as the
    // batch clean above) — otherwise the deleted row lingers until a pending
    // order transitions.
    appEventBus.emit(EAppEventBusNames.RefreshSwapHistoryList, undefined);
  }

  @backgroundMethod()
  async cleanHistoryStateIntervals(historyId?: string) {
    if (!historyId) {
      this.historyCurrentStateIntervalIds = [];
      await Promise.all(
        Object.keys(this.historyStateIntervals).map(async (id) => {
          clearInterval(this.historyStateIntervals[id]);
          delete this.historyStateIntervals[id];
          delete this.historyStateIntervalCountMap[id];
        }),
      );
    } else {
      if (this.historyStateIntervals[historyId]) {
        clearInterval(this.historyStateIntervals[historyId]);
      }
      this.historyCurrentStateIntervalIds =
        this.historyCurrentStateIntervalIds.filter((id) => id !== historyId);
      delete this.historyStateIntervals[historyId];
      delete this.historyStateIntervalCountMap[historyId];
    }
  }

  private async clearLocalPendingTxForTerminalSwap(
    swapTxHistory: ISwapTxHistory,
  ) {
    const txId = swapTxHistory.txInfo.txId;
    if (!txId) {
      return;
    }

    try {
      await this.backgroundApi.serviceHistory.clearLocalHistoryPendingTxByTxId({
        accountId: swapTxHistory.accountInfo.sender.accountId,
        networkId: swapTxHistory.baseInfo.fromToken.networkId,
        txid: txId,
        accountAddress: swapTxHistory.txInfo.sender,
      });
    } catch (error) {
      console.error('Clear swap local pending tx error', error);
    }
  }

  private async fetchSwapHistoryStateTx({
    currentSwapTxHistory,
    isPrivateSendHistory,
  }: {
    currentSwapTxHistory: ISwapTxHistory;
    isPrivateSendHistory: boolean;
  }) {
    const stateOrderId = getSwapHistoryStateOrderId({
      swapTxHistory: currentSwapTxHistory,
      isPrivateSendHistory,
    });
    const stateReceivedAddress = getSwapHistoryStateReceivedAddress({
      swapTxHistory: currentSwapTxHistory,
      isPrivateSendHistory,
    });
    return this.fetchTxState({
      txId: getSwapHistoryStateTxIdParam(currentSwapTxHistory),
      // Status fees must use the persisted record's denomination, even after
      // the user changes their display currency.
      requestCurrency: currentSwapTxHistory.currencyId,
      provider: currentSwapTxHistory.swapInfo.provider.provider,
      protocol:
        currentSwapTxHistory.protocol ??
        (currentSwapTxHistory.swapInfo.provider.provider === privateSendProvider
          ? EProtocolOfExchange.PRIVATE_SEND
          : EProtocolOfExchange.SWAP),
      networkId: currentSwapTxHistory.baseInfo.fromToken.networkId,
      ctx: currentSwapTxHistory.ctx,
      toTokenAddress: currentSwapTxHistory.baseInfo.toToken.contractAddress,
      receivedAddress: stateReceivedAddress,
      orderId: stateOrderId,
      requireValidStatus: true,
    });
  }

  private async fetchSwapHistoryStatus({
    currentSwapTxHistory,
    isPrivateSendHistory,
    privateSendStatusSource,
  }: {
    currentSwapTxHistory: ISwapTxHistory;
    isPrivateSendHistory: boolean;
    privateSendStatusSource: IPrivateSendStatusSource;
  }): Promise<IFetchSwapHistoryStatusResult | undefined> {
    if (isPrivateSendHistory && privateSendStatusSource === 'orderDetail') {
      const orderDetail = await this.fetchSwapOrderDetail({
        txId: currentSwapTxHistory.txInfo.txId,
        networkId: currentSwapTxHistory.accountInfo.sender.networkId,
      });
      const orderDetailTxStatusRes =
        getPrivateSendOrderDetailTxState(orderDetail);
      return orderDetailTxStatusRes
        ? {
            orderDetail,
            txStatusRes: orderDetailTxStatusRes,
            shouldPreserveExistingExtraStatus: true,
          }
        : undefined;
    }
    const txStatusRes = await this.fetchSwapHistoryStateTx({
      currentSwapTxHistory,
      isPrivateSendHistory,
    });
    return { txStatusRes };
  }

  @backgroundMethod()
  async fetchPrivateSendInitialTxState(swapTxHistory: ISwapTxHistory) {
    if (!isPrivateSendSwapHistoryItem(swapTxHistory)) {
      return;
    }
    await this.fetchSwapHistoryStateTx({
      currentSwapTxHistory: swapTxHistory,
      isPrivateSendHistory: true,
    });
  }

  async swapHistoryStatusRunFetch(
    swapTxHistory: ISwapTxHistory,
    options?: {
      shouldScheduleNextFetch?: boolean;
      shouldShowToast?: boolean;
      privateSendStatusSource?: IPrivateSendStatusSource;
    },
  ) {
    const remoteTrackingEnabled = await liveActivityRemoteTracking.isReady();
    const snapshot = remoteTrackingEnabled
      ? buildSwapLiveActivitySnapshot(swapTxHistory)
      : undefined;
    if (!snapshot) {
      return this.swapHistoryStatusRunFetchInner(
        swapTxHistory,
        options,
        remoteTrackingEnabled,
      );
    }
    const key = JSON.stringify([
      snapshot.order.orderKey,
      swapTxHistory.txInfo.txId,
    ]);
    const existing = this.liveActivityStatusRequests.get(key);
    if (existing) {
      existing.shouldScheduleNextFetch ||=
        options?.shouldScheduleNextFetch ?? true;
      existing.shouldShowToast ||= options?.shouldShowToast ?? true;
      return existing.promise;
    }
    const request: {
      promise: Promise<void>;
      shouldScheduleNextFetch: boolean;
      shouldShowToast: boolean;
      close: () => void;
    } = {
      promise: Promise.resolve(),
      shouldScheduleNextFetch: options?.shouldScheduleNextFetch ?? true,
      shouldShowToast: options?.shouldShowToast ?? true,
      close: () => {
        if (this.liveActivityStatusRequests.get(key) === request) {
          this.liveActivityStatusRequests.delete(key);
        }
      },
    };
    this.liveActivityStatusRequests.set(key, request);
    request.promise = Promise.resolve()
      .then(() =>
        this.swapHistoryStatusRunFetchInner(
          swapTxHistory,
          options,
          remoteTrackingEnabled,
          request,
        ),
      )
      .finally(request.close);
    return request.promise;
  }

  private async swapHistoryStatusRunFetchInner(
    swapTxHistory: ISwapTxHistory,
    options:
      | {
          shouldScheduleNextFetch?: boolean;
          shouldShowToast?: boolean;
          privateSendStatusSource?: IPrivateSendStatusSource;
        }
      | undefined,
    remoteTrackingEnabled: boolean,
    sharedRequest?: {
      shouldScheduleNextFetch: boolean;
      shouldShowToast: boolean;
      close: () => void;
    },
  ) {
    let enableInterval = true;
    let migratedPollingOwner = false;
    const privateSendStatusSource =
      options?.privateSendStatusSource ?? 'orderDetail';
    // Retry opportunistically on each pending-status tick rather than waiting
    // for the queue's backoff timer. Awaited and released before the status
    // update below takes the same mutex.
    await this.flushSwapHistoryDurableRetriesWithLock();
    let currentSwapTxHistory = cloneDeep(swapTxHistory);
    const refundSnapshot =
      platformEnv.isNativeIOS &&
      isSwapHistoryTerminalStatus(swapTxHistory.status)
        ? buildSwapLiveActivitySnapshot(swapTxHistory)
        : undefined;
    const refundExpiresAt =
      refundSnapshot?.content.status === 'refunding'
        ? refundSnapshot.order.expiresAtMs
        : undefined;
    const isPrivateSendHistory =
      currentSwapTxHistory.protocol === EProtocolOfExchange.PRIVATE_SEND ||
      currentSwapTxHistory.swapInfo.provider.provider === privateSendProvider;
    try {
      const fetchResult = await this.fetchSwapHistoryStatus({
        currentSwapTxHistory,
        isPrivateSendHistory,
        privateSendStatusSource,
      });
      const txStatusRes = fetchResult?.txStatusRes;
      if (!txStatusRes) {
        return;
      }
      if (
        txStatusRes.txId !== undefined &&
        txStatusRes.txId !== null &&
        (typeof txStatusRes.txId !== 'string' ||
          txStatusRes.txId.trim() !== txStatusRes.txId)
      ) {
        throw new OneKeyLocalError('Invalid swap status transaction ID');
      }
      if (
        this.isReplacedLiveActivityDeposit(
          currentSwapTxHistory,
          remoteTrackingEnabled,
        )
      ) {
        enableInterval = false;
        return;
      }
      const previousSwapTxHistory = currentSwapTxHistory;
      if (fetchResult?.orderDetail) {
        currentSwapTxHistory = mergePrivateSendOrderDetailToSwapHistory({
          item: currentSwapTxHistory,
          orderDetail: fetchResult.orderDetail,
        });
      }
      const shouldUpdateOrderDetailFields = !isEqual(
        previousSwapTxHistory,
        currentSwapTxHistory,
      );
      if (
        shouldUpdateOrderDetailFields ||
        shouldUpdateSwapHistoryAfterTxState({
          swapTxHistory: currentSwapTxHistory,
          txStatusRes,
        })
      ) {
        // A provider can rename a deposit even without Live Activities.
        // Commit against the polled row and keep the first hash for Earn.
        const polledTxId = previousSwapTxHistory.txInfo.txId;
        const depositChanged =
          !isPrivateSendHistory &&
          !!polledTxId &&
          !!txStatusRes.txId &&
          polledTxId !== txStatusRes.txId;
        // A settlement can be shared by multiple orders. Even an unchanged
        // response must still belong to the deposit polled for that order.
        const guardDeposit =
          sharedRequest ||
          depositChanged ||
          (!isPrivateSendHistory && previousSwapTxHistory.txInfo.useOrderId);
        const rawStatus = txStatusRes.state;
        const shouldPreserveExistingExtraStatus =
          fetchResult?.shouldPreserveExistingExtraStatus &&
          !isSwapHistoryTerminalStatus(rawStatus);
        currentSwapTxHistory = {
          ...currentSwapTxHistory,
          // A pending read for a replaced cancel transaction must
          // not turn its eventual confirmation into a successful payment.
          status:
            (depositChanged ||
              currentSwapTxHistory.txInfo.replacedOriginalTxId) &&
            currentSwapTxHistory.status === ESwapTxHistoryStatus.CANCELING &&
            !isSwapHistoryTerminalStatus(rawStatus)
              ? ESwapTxHistoryStatus.CANCELING
              : rawStatus,
          extraStatus: shouldPreserveExistingExtraStatus
            ? (txStatusRes.extraStatus ?? currentSwapTxHistory.extraStatus)
            : txStatusRes.extraStatus,
          stateDetail:
            txStatusRes.stateDetail ?? currentSwapTxHistory.stateDetail,
          swapInfo: {
            ...currentSwapTxHistory.swapInfo,
            surplus:
              txStatusRes.surplus ?? currentSwapTxHistory.swapInfo.surplus,
            chainFlipExplorerUrl:
              txStatusRes.chainFlipExplorerUrl ??
              currentSwapTxHistory.swapInfo?.chainFlipExplorerUrl,
          },
          swapOrderHash: mergeSwapOrderHash(
            currentSwapTxHistory.swapOrderHash,
            txStatusRes.swapOrderHash,
          ),
          crossChainStatus:
            txStatusRes.crossChainStatus ??
            currentSwapTxHistory?.crossChainStatus,
          txInfo: {
            ...currentSwapTxHistory.txInfo,
            txId: txStatusRes.txId || polledTxId,
            ...(depositChanged
              ? {
                  replacedOriginalTxId:
                    previousSwapTxHistory.txInfo.replacedOriginalTxId ??
                    polledTxId,
                  walletTxId:
                    previousSwapTxHistory.txInfo.walletTxId ?? polledTxId,
                }
              : undefined),
            receiverTransactionId:
              txStatusRes.crossChainReceiveTxHash ||
              currentSwapTxHistory.txInfo.receiverTransactionId,
            gasFeeInNative: txStatusRes.gasFee
              ? txStatusRes.gasFee
              : currentSwapTxHistory.txInfo.gasFeeInNative,
            gasFeeFiatValue: txStatusRes.gasFeeFiatValue
              ? txStatusRes.gasFeeFiatValue
              : currentSwapTxHistory.txInfo.gasFeeFiatValue,
          },
          baseInfo: {
            ...currentSwapTxHistory.baseInfo,
            toAmount: txStatusRes.dealReceiveAmount
              ? txStatusRes.dealReceiveAmount
              : currentSwapTxHistory.baseInfo.toAmount,
          },
        };
        try {
          currentSwapTxHistory = await this.updateSwapHistoryItem(
            currentSwapTxHistory,
            {
              ...(isPrivateSendHistory
                ? {
                    privateSendFeeUpdate: {
                      gasFeeInNative: txStatusRes.gasFee,
                      gasFeeFiatValue: txStatusRes.gasFeeFiatValue,
                    },
                  }
                : undefined),
              rejectReplacedLiveActivityDeposit: guardDeposit
                ? polledTxId
                : undefined,
              shouldShowToast: shouldShowSwapHistoryStatusToast({
                previousSwapTxHistory,
                swapTxHistory: currentSwapTxHistory,
                shouldShowToast:
                  sharedRequest?.shouldShowToast ??
                  options?.shouldShowToast ??
                  true,
              }),
            },
          );
        } catch (error) {
          // Retry from the last persisted state when terminal publication fails.
          currentSwapTxHistory = cloneDeep(previousSwapTxHistory);
          if (
            this.isReplacedLiveActivityDeposit(
              currentSwapTxHistory,
              remoteTrackingEnabled,
            )
          ) {
            enableInterval = false;
            return;
          }
          throw error;
        }
        if (
          this.isReplacedLiveActivityDeposit(
            swapTxHistory,
            remoteTrackingEnabled,
          )
        ) {
          enableInterval = false;
          return;
        }
        const finalStatus = currentSwapTxHistory.status;
        const previousIntervalKey = this.getSwapHistoryIntervalKey(
          previousSwapTxHistory,
        );
        const currentIntervalKey =
          this.getSwapHistoryIntervalKey(currentSwapTxHistory);
        if (
          (sharedRequest || depositChanged) &&
          previousIntervalKey &&
          currentIntervalKey &&
          previousIntervalKey !== currentIntervalKey &&
          (!isSwapHistoryTerminalStatus(finalStatus) ||
            this.shouldContinueLiveActivityRefundPolling(
              currentSwapTxHistory,
              remoteTrackingEnabled,
            ))
        ) {
          const currentItem = currentSwapTxHistory;
          migratedPollingOwner =
            await this.swapHistoryMutationMutex.runExclusive(async () => {
              if (
                !this.historyCurrentStateIntervalIds.includes(
                  previousIntervalKey,
                )
              )
                return false;
              const { swapHistoryPendingList } =
                await inAppNotificationAtom.get();
              let stillTracked = filterSwapHistoryPendingList(
                swapHistoryPendingList,
              ).some((item) => this.isSameSwapHistoryItem(item, currentItem));
              if (
                !stillTracked &&
                this.shouldContinueLiveActivityRefundPolling(
                  currentItem,
                  remoteTrackingEnabled,
                )
              ) {
                const histories =
                  await this.backgroundApi.simpleDb.swapHistory.getSwapHistoryList();
                stillTracked = histories.some((item) =>
                  this.isSameSwapHistoryItem(item, currentItem),
                );
              }
              const nextAlreadyOwned =
                this.historyCurrentStateIntervalIds.includes(
                  currentIntervalKey,
                );
              const count =
                this.historyStateIntervalCountMap[previousIntervalKey];
              await this.cleanHistoryStateIntervals(previousIntervalKey);
              if (!stillTracked || nextAlreadyOwned) return false;
              this.historyCurrentStateIntervalIds.push(currentIntervalKey);
              if (count !== undefined)
                this.historyStateIntervalCountMap[currentIntervalKey] = count;
              return true;
            });
          if (!migratedPollingOwner) enableInterval = false;
        }
        trackPrivateSendOrderFinalStatusIfNeeded({
          isPrivateSendHistory,
          previousSwapTxHistory,
          currentSwapTxHistory,
        });
        if (
          finalStatus === ESwapTxHistoryStatus.FAILED ||
          finalStatus === ESwapTxHistoryStatus.REFUNDED ||
          finalStatus === ESwapTxHistoryStatus.EXPIRED ||
          finalStatus === ESwapTxHistoryStatus.CANCELED
        ) {
          await this.clearLocalPendingTxForTerminalSwap(currentSwapTxHistory);
        }
        if (
          shouldEmitSwapHistoryBalanceUpdate({
            swapTxHistory: currentSwapTxHistory,
            previousSwapTxHistory,
            txStatusRes,
          })
        ) {
          appEventBus.emit(EAppEventBusNames.SwapTxHistoryStatusUpdate, {
            fromToken: currentSwapTxHistory.baseInfo.fromToken,
            toToken: currentSwapTxHistory.baseInfo.toToken,
            status: rawStatus,
            crossChainStatus: txStatusRes.crossChainStatus,
          });
          appEventBus.emit(EAppEventBusNames.SwapSpeedBalanceUpdate, {
            orderFromToken: currentSwapTxHistory.baseInfo.fromToken,
            orderToToken: currentSwapTxHistory.baseInfo.toToken,
          });
        }
        if (
          isSwapHistoryTerminalStatus(finalStatus) &&
          !this.shouldContinueLiveActivityRefundPolling(
            currentSwapTxHistory,
            remoteTrackingEnabled,
          )
        ) {
          enableInterval = false;
          await this.cleanSwapHistoryStateIntervals(
            previousSwapTxHistory,
            currentSwapTxHistory,
          );
        }
      }
      if (
        remoteTrackingEnabled &&
        !currentSwapTxHistory.sourceTxFailed &&
        !this.isReplacedLiveActivityDeposit(
          swapTxHistory,
          remoteTrackingEnabled,
        )
      ) {
        // Project provider steps even when the coarse persisted state is unchanged.
        void this.backgroundApi.serviceLiveActivity
          .onSwapStatus({ history: previousSwapTxHistory, status: txStatusRes })
          .catch(() => undefined);
      }
    } catch (e) {
      const error = e as { message?: string };
      console.error('Swap History Status Fetch Error', error?.message);
    } finally {
      if (
        this.isReplacedLiveActivityDeposit(swapTxHistory, remoteTrackingEnabled)
      ) {
        enableInterval = false;
      }
      if (refundExpiresAt !== undefined && refundExpiresAt <= Date.now()) {
        enableInterval = false;
        await this.cleanSwapHistoryStateIntervals(swapTxHistory);
      }
      sharedRequest?.close();
      const keyId = this.getSwapHistoryIntervalKey(currentSwapTxHistory);
      if (
        enableInterval &&
        (migratedPollingOwner ||
          (sharedRequest?.shouldScheduleNextFetch ??
            options?.shouldScheduleNextFetch ??
            true)) &&
        this.historyCurrentStateIntervalIds.includes(keyId)
      ) {
        this.historyStateIntervalCountMap[keyId] =
          (this.historyStateIntervalCountMap[keyId] ?? 0) + 1;
        this.historyStateIntervals[keyId] = setTimeout(
          () => {
            void this.swapHistoryStatusRunFetch(currentSwapTxHistory);
          },
          swapHistoryStateFetchInterval *
            (Math.floor(
              (this.historyStateIntervalCountMap[keyId] ?? 0) /
                swapHistoryStateFetchRiceIntervalCount,
            ) +
              1),
        );
      }
    }
  }

  @backgroundMethod()
  async swapHistoryStatusFetchLoop() {
    const remoteTrackingEnabled = await liveActivityRemoteTracking.isReady();
    // Also retry on the pending-list transition so a terminal item gets one
    // immediate attempt before the independent backoff timer takes over.
    await this.flushSwapHistoryDurableRetriesWithLock();
    const newlyOwned = await this.swapHistoryMutationMutex.runExclusive(
      async () => {
        const { swapHistoryPendingList } = await inAppNotificationAtom.get();
        const pendingList = filterSwapHistoryPendingList(
          swapHistoryPendingList,
        ).filter((item) => this.isSwapHistoryPendingStatus(item));
        // Refunds can have a coarse FAILED state and be absent from the pending atom.
        const refundList = remoteTrackingEnabled
          ? (
              await this.backgroundApi.simpleDb.swapHistory
                .getSwapHistoryList()
                .catch(() => [])
            ).filter((item) =>
              this.shouldContinueLiveActivityRefundPolling(
                item,
                remoteTrackingEnabled,
              ),
            )
          : [];
        return [...pendingList, ...refundList].filter((item) => {
          const key = this.getSwapHistoryIntervalKey(item);
          if (!key || this.historyCurrentStateIntervalIds.includes(key)) {
            return false;
          }
          this.historyCurrentStateIntervalIds.push(key);
          return true;
        });
      },
    );
    await Promise.all(
      newlyOwned.map((history) => this.swapHistoryStatusRunFetch(history)),
    );
  }

  @backgroundMethod()
  async swapRecentTokenSync() {
    const recentTokenPairs =
      await this.backgroundApi.simpleDb.swapConfigs.getRecentTokenPairs();

    // To avoid getting the token balance information of the last transaction, we need to get the token base information again
    const recentTokenPairsBase = recentTokenPairs.map((tokenPairs) => {
      const { fromToken, toToken } = tokenPairs;
      return {
        fromToken: {
          networkId: fromToken.networkId,
          contractAddress: fromToken.contractAddress,
          symbol: fromToken.symbol,
          decimals: fromToken.decimals,
          name: fromToken.name,
          logoURI: fromToken.logoURI,
          networkLogoURI: fromToken.networkLogoURI,
          isNative: fromToken.isNative,
        },
        toToken: {
          networkId: toToken.networkId,
          contractAddress: toToken.contractAddress,
          symbol: toToken.symbol,
          decimals: toToken.decimals,
          name: toToken.name,
          logoURI: toToken.logoURI,
          networkLogoURI: toToken.networkLogoURI,
          isNative: toToken.isNative,
        },
      };
    });
    await inAppNotificationAtom.set((pre) => ({
      ...pre,
      swapRecentTokenPairs: recentTokenPairsBase,
    }));
  }

  @backgroundMethod()
  async swapRecentTokenPairsUpdate({
    fromToken,
    toToken,
  }: {
    fromToken: ISwapToken;
    toToken: ISwapToken;
  }) {
    let { swapRecentTokenPairs: recentTokenPairs } =
      await inAppNotificationAtom.get();
    const isExit = recentTokenPairs.some(
      (pair) =>
        (equalTokenNoCaseSensitive({
          token1: fromToken,
          token2: pair.fromToken,
        }) &&
          equalTokenNoCaseSensitive({
            token1: toToken,
            token2: pair.toToken,
          })) ||
        (equalTokenNoCaseSensitive({
          token1: fromToken,
          token2: pair.toToken,
        }) &&
          equalTokenNoCaseSensitive({
            token1: toToken,
            token2: pair.fromToken,
          })),
    );
    if (isExit) {
      recentTokenPairs = recentTokenPairs.filter(
        (pair) =>
          !(
            (equalTokenNoCaseSensitive({
              token1: fromToken,
              token2: pair.fromToken,
            }) &&
              equalTokenNoCaseSensitive({
                token1: toToken,
                token2: pair.toToken,
              })) ||
            (equalTokenNoCaseSensitive({
              token1: fromToken,
              token2: pair.toToken,
            }) &&
              equalTokenNoCaseSensitive({
                token1: toToken,
                token2: pair.fromToken,
              }))
          ),
      );
    }
    const fromTokenBaseInfo: ISwapToken = {
      networkId: fromToken.networkId,
      contractAddress: fromToken.contractAddress,
      symbol: fromToken.symbol,
      decimals: fromToken.decimals,
      name: fromToken.name,
      logoURI: fromToken.logoURI,
      networkLogoURI: fromToken.networkLogoURI,
      isNative: fromToken.isNative,
    };
    const toTokenBaseInfo: ISwapToken = {
      networkId: toToken.networkId,
      contractAddress: toToken.contractAddress,
      symbol: toToken.symbol,
      decimals: toToken.decimals,
      name: toToken.name,
      logoURI: toToken.logoURI,
      networkLogoURI: toToken.networkLogoURI,
      isNative: toToken.isNative,
    };
    const newRecentTokenPairs = capRecentTokenPairsPreservingOrder([
      {
        fromToken: fromTokenBaseInfo,
        toToken: toTokenBaseInfo,
      },
      ...recentTokenPairs,
    ]);
    await inAppNotificationAtom.set((pre) => ({
      ...pre,
      swapRecentTokenPairs: newRecentTokenPairs,
    }));
    await this.backgroundApi.simpleDb.swapConfigs.addRecentTokenPair(
      fromTokenBaseInfo,
      toTokenBaseInfo,
      isExit,
    );
  }

  @backgroundMethod()
  async buildOkxSwapEncodedTx(params: {
    accountId: string;
    networkId: string;
    okxTx: IOKXTransactionObject;
    fromTokenInfo: ISwapTokenBase;
    type: ESwapTabSwitchType;
  }) {
    const vault = await vaultFactory.getVault({
      accountId: params.accountId,
      networkId: params.networkId,
    });
    return vault.buildOkxSwapEncodedTx({
      okxTx: params.okxTx,
      fromTokenInfo: params.fromTokenInfo,
      type: params.type,
    });
  }

  @backgroundMethod()
  async buildLMSwapEncodedTx(params: {
    accountId: string;
    networkId: string;
    lmTx: ILMTronObject;
  }) {
    const vault = await vaultFactory.getVault({
      accountId: params.accountId,
      networkId: params.networkId,
    });
    return vault.buildLiquidMeshSwapEncodedTx({
      lmTx: params.lmTx,
    });
  }

  async getCacheSwapSupportNetworks() {
    const now = Date.now();
    if (
      this._swapSupportNetworks.length &&
      now - this.swapSupportNetworksCacheTime < this.swapSupportNetworksTtl
    ) {
      return this._swapSupportNetworks;
    }
    const swapSupportNetworks = await this.fetchSwapNetworks();
    this._swapSupportNetworks = swapSupportNetworks;
    this.swapSupportNetworksCacheTime = now;
    return swapSupportNetworks;
  }

  // --- limit order ---

  async checkLimitOrderStatus(
    fetchResult: IFetchLimitOrderRes[],
    currentSwapLimitOrders: IFetchLimitOrderRes[],
  ) {
    const openOrders = currentSwapLimitOrders.filter(
      (order) =>
        order.status === ESwapLimitOrderStatus.OPEN ||
        order.status === ESwapLimitOrderStatus.PRESIGNATURE_PENDING,
    );
    openOrders.forEach((openOrder) => {
      const updatedOrder = fetchResult.find(
        (order) => order.orderId === openOrder.orderId,
      );
      const newStatus = updatedOrder?.status;
      if (
        updatedOrder &&
        newStatus !== ESwapLimitOrderStatus.OPEN &&
        newStatus !== ESwapLimitOrderStatus.PRESIGNATURE_PENDING
      ) {
        let toastTitle = '';
        let toastMessage = '';
        const method: 'success' | 'error' | 'message' = 'success';
        if (ESwapLimitOrderStatus.FULFILLED === newStatus) {
          appEventBus.emit(EAppEventBusNames.SwapTxHistoryStatusUpdate, {
            fromToken: updatedOrder.fromTokenInfo,
            toToken: updatedOrder.toTokenInfo,
            status: ESwapTxHistoryStatus.SUCCESS,
          });
          const executedBuyAmountBN = new BigNumber(
            updatedOrder.executedBuyAmount ?? '0',
          ).shiftedBy(-(updatedOrder.toTokenInfo?.decimals ?? 0));
          const formattedExecutedBuyAmount = formatBalance(
            tokenRebaseUtils.applyBalanceMultiplier({
              amount: executedBuyAmountBN.toFixed(),
              balanceMultiplier: updatedOrder.toTokenInfo.balanceMultiplier,
            }),
          );
          const executedSellAmountBN = new BigNumber(
            updatedOrder.executedSellAmount ?? '0',
          ).shiftedBy(-(updatedOrder.fromTokenInfo?.decimals ?? 0));
          const formattedExecutedSellAmount = formatBalance(
            tokenRebaseUtils.applyBalanceMultiplier({
              amount: executedSellAmountBN.toFixed(),
              balanceMultiplier: updatedOrder.fromTokenInfo.balanceMultiplier,
            }),
          );
          toastTitle = appLocale.intl.formatMessage({
            id: ETranslations.limit_toast_order_filled,
          });
          toastMessage = appLocale.intl.formatMessage(
            {
              id: ETranslations.limit_toast_order_content,
            },
            {
              num1: formattedExecutedSellAmount.formattedValue,
              num2: formattedExecutedBuyAmount.formattedValue,
              token1: updatedOrder.fromTokenInfo.symbol,
              token2: updatedOrder.toTokenInfo.symbol,
            },
          );
        }
        if (ESwapLimitOrderStatus.CANCELLED === newStatus) {
          toastTitle = appLocale.intl.formatMessage({
            id: ETranslations.limit_toast_order_cancelled,
          });
        }
        if (toastTitle || toastMessage) {
          void this.backgroundApi.serviceApp.showToast({
            method,
            title: toastTitle,
            message: toastMessage,
          });
        }
      }
    });
  }

  @backgroundMethod()
  async refreshSwapLimitOrders(
    indexedAccountId?: string,
    otherWalletTypeAccountId?: string,
  ) {
    await this.swapLimitOrdersFetchLoop(
      indexedAccountId,
      otherWalletTypeAccountId,
      true,
    );
  }

  private scheduleSwapLimitOrdersFetchLoop(
    indexedAccountId?: string,
    otherWalletTypeAccountId?: string,
  ) {
    if (this.limitOrderStateInterval) {
      clearTimeout(this.limitOrderStateInterval);
    }
    this.limitOrderStateInterval = setTimeout(() => {
      void this.swapLimitOrdersFetchLoop(
        indexedAccountId,
        otherWalletTypeAccountId,
        false,
        true,
      );
    }, ESwapLimitOrderUpdateInterval);
  }

  @backgroundMethod()
  async swapLimitOrdersFetchLoop(
    indexedAccountId?: string,
    otherWalletTypeAccountId?: string,
    forceRefresh?: boolean,
    interval?: boolean,
  ) {
    await this.swapLimitOrdersFetchMutex.runExclusive(() =>
      this.runSwapLimitOrdersFetchLoop(
        indexedAccountId,
        otherWalletTypeAccountId,
        forceRefresh,
        interval,
      ),
    );
  }

  private async runSwapLimitOrdersFetchLoop(
    indexedAccountId?: string,
    otherWalletTypeAccountId?: string,
    forceRefresh?: boolean,
    interval?: boolean,
  ) {
    if (
      interval &&
      this._limitOrderCurrentAccountId &&
      this._limitOrderCurrentAccountId !==
        `${indexedAccountId ?? ''}-${otherWalletTypeAccountId ?? ''}`
    ) {
      return;
    }
    if (this.limitOrderStateInterval) {
      clearTimeout(this.limitOrderStateInterval);
      this.limitOrderStateInterval = null;
    }
    if (
      !interval &&
      this._limitOrderCurrentAccountId !==
        `${indexedAccountId ?? ''}-${otherWalletTypeAccountId ?? ''}`
    ) {
      this._limitOrderCurrentAccountId = `${indexedAccountId ?? ''}-${
        otherWalletTypeAccountId ?? ''
      }`;
    }
    let sameAccount = true;
    const swapSupportNetworks = await this.getCacheSwapSupportNetworks();
    const swapLimitSupportNetworks = swapSupportNetworks.filter(
      (item) => item.supportLimit,
    );
    const { accountIdKey, swapSupportAccounts, supportAccountsFetchFailed } =
      await this.getSupportSwapAllAccounts({
        indexedAccountId,
        otherWalletTypeAccountId,
        swapSupportNetworks: swapLimitSupportNetworks,
      });
    if (supportAccountsFetchFailed) {
      await swapLimitOrdersLoadingAtom.set(() => false);
      this.scheduleSwapLimitOrdersFetchLoop(
        indexedAccountId,
        otherWalletTypeAccountId,
      );
      return;
    }
    if (swapSupportAccounts.length > 0) {
      const { swapLimitOrders } = await inAppNotificationAtom.get();
      if (
        swapLimitOrders.length &&
        swapLimitOrders.find(
          (item) =>
            !swapSupportAccounts.find(
              (account) =>
                equalsIgnoreCase(item.userAddress, account.apiAddress) &&
                item.networkId === account.networkId,
            ),
        )
      ) {
        sameAccount = false;
      }
      const openOrders = swapLimitOrders.filter(
        (or) => or.status === ESwapLimitOrderStatus.OPEN,
      );
      let res: IFetchLimitOrderRes[] = [];
      try {
        const shouldFetchLimitOrders =
          !swapLimitOrders.length ||
          forceRefresh ||
          !sameAccount ||
          openOrders.length;
        if (shouldFetchLimitOrders) {
          const accounts = swapSupportAccounts.map((account) => ({
            userAddress: account.apiAddress,
            networkId: account.networkId,
          }));
          await swapLimitOrdersLoadingAtom.set(() => true);
          res = await this.fetchLimitOrders(accounts);
          await this.checkLimitOrderStatus(res, swapLimitOrders);
          await inAppNotificationAtom.set((pre) => {
            if (sameAccount) {
              let newList = [...pre.swapLimitOrders];
              res.forEach((item) => {
                const index = newList.findIndex(
                  (i) => i.orderId === item.orderId,
                );
                if (index !== -1) {
                  newList[index] = item;
                } else {
                  newList = [item, ...newList];
                }
              });
              return {
                ...pre,
                swapLimitOrders: [...newList],
                swapLimitOrdersAccountIdKey: accountIdKey,
              };
            }
            return {
              ...pre,
              swapLimitOrders: [...res],
              swapLimitOrdersAccountIdKey: accountIdKey,
            };
          });
          if (res.find((item) => item.status === ESwapLimitOrderStatus.OPEN)) {
            this.scheduleSwapLimitOrdersFetchLoop(
              indexedAccountId,
              otherWalletTypeAccountId,
            );
          }
        } else {
          await inAppNotificationAtom.set((pre) =>
            pre.swapLimitOrdersAccountIdKey === accountIdKey
              ? pre
              : { ...pre, swapLimitOrdersAccountIdKey: accountIdKey },
          );
        }
      } catch (_error) {
        this.scheduleSwapLimitOrdersFetchLoop(
          indexedAccountId,
          otherWalletTypeAccountId,
        );
      } finally {
        await swapLimitOrdersLoadingAtom.set(() => false);
      }
    } else {
      await inAppNotificationAtom.set((pre) =>
        pre.swapLimitOrders.length === 0 &&
        pre.swapLimitOrdersAccountIdKey === accountIdKey
          ? pre
          : {
              ...pre,
              swapLimitOrders: [],
              swapLimitOrdersAccountIdKey: accountIdKey,
            },
      );
      await swapLimitOrdersLoadingAtom.set(() => false);
    }
  }

  @backgroundMethod()
  async fetchLimitOrders(
    accounts: {
      userAddress: string;
      networkId: string;
      orderIds?: string;
      limit?: number;
      offset?: number;
    }[],
  ) {
    try {
      const client = await this.getClient(EServiceEndpointEnum.Swap);
      const res = await client.post<{
        data: IFetchLimitOrderRes[];
      }>(`/swap/v1/limit-orders`, {
        accounts,
      });
      // TWAP parts share this endpoint; they belong to their TWAP order.
      return res.data.data.filter(
        (order) => order.provider !== SWAP_TWAP_PROVIDER,
      );
    } catch (error) {
      console.error(error);
      throw error;
    }
  }

  @backgroundMethod()
  async cancelLimitOrder(params: {
    orderIds: string[];
    signature: string;
    signingScheme: ESigningScheme;
    networkId: string;
    provider: string;
    userAddress: string;
  }) {
    try {
      const client = await this.getClient(EServiceEndpointEnum.Swap);
      const resp = await client.post<{ success: boolean }>(
        `/swap/v1/cancel-limit-orders`,
        {
          networkId: params.networkId,
          orderIds: params.orderIds.join(','),
          userAddress: params.userAddress,
          provider: params.provider,
          signature: params.signature,
          signingScheme: params.signingScheme,
        },
      );
      return resp.data.success;
    } catch (error) {
      console.error(error);
      return false;
    }
  }

  private twapPendingRegistrations = new Map<
    string,
    {
      built: ISwapTwapBuildTxResult;
      order: ISwapTwapLocalOrder;
      createTxId?: string;
    }
  >();

  private readonly twapQuoteControllers = new Map<string, AbortController>();

  @backgroundMethod()
  async cancelFetchTwapQuote(requestId: string) {
    this.twapQuoteControllers.get(requestId)?.abort();
  }

  @backgroundMethod()
  async fetchTwapQuote(
    params: ISwapTwapQuoteParams,
    requestId?: string,
  ): Promise<ISwapTwapQuoteResult | undefined> {
    if (!requestId) return this.requestTwapQuote(params);
    const controller = new AbortController();
    this.twapQuoteControllers.set(requestId, controller);
    try {
      return await this.requestTwapQuote(params, controller.signal);
    } finally {
      this.twapQuoteControllers.delete(requestId);
    }
  }

  private async requestTwapQuote(
    params: ISwapTwapQuoteParams,
    signal?: AbortSignal,
  ): Promise<ISwapTwapQuoteResult | undefined> {
    const { fromToken, toToken } = params;
    assertVerifiedTwapNetwork(fromToken.networkId);
    if (fromToken.networkId !== toToken.networkId) {
      throw new OneKeyLocalError('TWAP cross-chain is not supported');
    }
    const [client, walletDevice, walletTypeHeader] = await Promise.all([
      this.getClient(EServiceEndpointEnum.Swap),
      this.backgroundApi.serviceAccount.getAccountDeviceSafe({
        accountId: params.accountId ?? '',
      }),
      params.accountId
        ? this.backgroundApi.serviceAccountProfile._getWalletTypeHeader({
            accountId: params.accountId,
          })
        : undefined,
    ]);
    const requestQuote = async (
      sellToken: ISwapToken,
      allowNativeWrapPrompt: boolean,
    ): Promise<ISwapTwapQuoteResult | undefined> => {
      const options = {
        // The event stream does not use the standard { code, data } JSON envelope.
        autoHandleError: false,
        responseType: 'text' as const,
        headers: { Accept: 'text/event-stream', ...walletTypeHeader },
        timeout: 30_000,
        signal,
        params: {
          protocol: EProtocolOfExchange.TWAP,
          kind: ESwapQuoteKind.SELL,
          fromNetworkId: sellToken.networkId,
          toNetworkId: toToken.networkId,
          fromTokenAddress: sellToken.contractAddress,
          toTokenAddress: toToken.contractAddress,
          fromTokenAmount: params.fromTokenAmount,
          userAddress: params.userAddress,
          receivingAddress: params.receivingAddress ?? params.userAddress,
          slippagePercentage: params.priceProtectionPercent,
          numberOfParts: params.numberOfParts,
          timeBetweenParts: params.timeBetweenParts,
          walletDeviceType: walletDevice?.deviceType,
        },
      };
      const { data } = await client.get<unknown>(
        SWAP_QUOTE_EVENTS_PATH,
        options,
      );
      if (signal?.aborted) return undefined;
      const parsed = parseSwapTwapQuoteEvents(data);
      if (!parsed) return undefined;
      // A stream rejection replaces the previous quote, even on a silent poll.
      // Only a provider item can supply amounts or build-tx data.
      if (!('provider' in parsed)) {
        return {
          provider: SWAP_TWAP_PROVIDER,
          fromTokenInfo: withVerifiedTwapToken(sellToken),
          toTokenInfo: withVerifiedTwapToken(toToken),
          errorMessage: parsed.errorMessage,
          raw: {},
        };
      }
      resolveVerifiedTwapSpender(
        sellToken.networkId,
        parsed.allowanceResult?.allowanceTarget,
      );
      resolveVerifiedTwapSpender(
        sellToken.networkId,
        parsed.approvedInfo?.allowanceTarget,
      );
      if (
        allowNativeWrapPrompt &&
        isNativeTwapToken(sellToken) &&
        parsed.shouldWrappedToken &&
        !parsed.toAmount
      ) {
        return {
          ...parsed,
          shouldWrappedToken: resolveVerifiedTwapWrappedToken(
            sellToken.networkId,
            parsed.shouldWrappedToken,
          ),
        };
      }
      if (
        !equalTokenNoCaseSensitive({
          token1: parsed.fromTokenInfo,
          token2: sellToken,
        }) ||
        !equalTokenNoCaseSensitive({
          token1: parsed.toTokenInfo,
          token2: toToken,
        })
      ) {
        throw new OneKeyLocalError('TWAP quote token mismatch');
      }
      return {
        ...parsed,
        // Only the verified wrapper of a native sell may reach the review.
        shouldWrappedToken: undefined,
        fromTokenInfo: withVerifiedTwapToken(parsed.fromTokenInfo),
        toTokenInfo: withVerifiedTwapToken(parsed.toTokenInfo),
      };
    };
    const initialQuote = await requestQuote(fromToken, true);
    // Native sell tokens must be wrapped first (Figma C7); re-quote with the
    // verified wrapped ERC-20 so the user sees the real schedule and allowance.
    if (
      initialQuote?.shouldWrappedToken &&
      !initialQuote.toAmount &&
      !equalTokenNoCaseSensitive({
        token1: initialQuote.shouldWrappedToken,
        token2: toToken,
      })
    ) {
      const wrappedQuote = await requestQuote(
        initialQuote.shouldWrappedToken,
        false,
      );
      if (wrappedQuote) {
        return {
          ...wrappedQuote,
          shouldWrappedToken: initialQuote.shouldWrappedToken,
        };
      }
    }
    return initialQuote;
  }

  @backgroundMethod()
  async verifyUSDaiSwap(params: Parameters<typeof verifyUSDaiSwap>[0]) {
    return verifyUSDaiSwap(params);
  }

  @backgroundMethod()
  async assertUSDaiSwapBatch(
    params: Parameters<typeof assertUSDaiSwapBatch>[0],
  ) {
    assertUSDaiSwapBatch(params);
  }

  @backgroundMethod()
  async assertTwapDirectTxAllowed({
    networkId,
    spender,
    approveAmount,
    isMaxApprove,
    wrapContract,
  }: {
    networkId: string;
    spender?: string;
    approveAmount?: string;
    isMaxApprove?: boolean;
    wrapContract?: string;
  }) {
    assertVerifiedTwapNetwork(networkId);
    if (spender !== undefined) {
      resolveVerifiedTwapSpender(networkId, spender);
      const bn = new BigNumber(approveAmount ?? '');
      if (isMaxApprove || !bn.isFinite() || bn.lt(0)) {
        throw new OneKeyLocalError('TWAP approval rejected: invalid amount');
      }
    }
    if (wrapContract !== undefined) {
      resolveVerifiedTwapWrappedToken(networkId, {
        networkId,
        contractAddress: wrapContract,
        symbol: 'WETH',
        decimals: 18,
      });
    }
  }

  /** Orders that share an allowance, with the sell token in one precision. */
  private async getTwapAllowanceOrders({
    networkId,
    userAddress,
    tokenAddress,
    tokenDecimals,
  }: {
    networkId: string;
    userAddress: string;
    tokenAddress: string;
    tokenDecimals: number;
  }) {
    if (!isValidTokenDecimals(tokenDecimals)) {
      throw new OneKeyLocalError(
        'TWAP approval rejected: unexpected token precision',
      );
    }
    const orders = await this.getTwapOrders({ networkId, userAddress });
    return orders.map((order) =>
      isSameAddress(order.fromToken.contractAddress, tokenAddress)
        ? withTwapSellDecimals(order, tokenDecimals)
        : order,
    );
  }

  private resolveProvenTwapSpender(identity: {
    owner: string;
    funder: string;
  }) {
    return isSameAddress(identity.owner, identity.funder)
      ? COW_VAULT_RELAYER_ADDRESS
      : COMPOSABLE_COW_POLLER_ADDRESS;
  }

  private assertValidTwapAllowanceOrder(item: ISwapTwapLocalOrder) {
    const rejectInvalidProgress = () => {
      throw new OneKeyLocalError({
        key: ETranslations.global_failed,
        data: { reason: 'invalid_order_progress' },
      });
    };
    const state = item.lastState;
    if (!state) return;
    if (
      !isTwapOrderAtomAmount(state.totalSellAmount) ||
      !isTwapOrderAtomAmount(state.executedSellAmount) ||
      !isTwapOrderAtomAmount(state.partSellAmount) ||
      typeof state.filledParts !== 'number' ||
      !Number.isSafeInteger(state.filledParts) ||
      state.filledParts < 0 ||
      state.filledParts > state.numberOfParts
    ) {
      rejectInvalidProgress();
    }
    const totalBN = new BigNumber(state.totalSellAmount);
    const executedBN = new BigNumber(state.executedSellAmount);
    const partBN = new BigNumber(state.partSellAmount);
    const minFilledAtoms = partBN.times(state.filledParts);
    if (
      !totalBN.gt(0) ||
      !partBN.gt(0) ||
      executedBN.gt(totalBN) ||
      executedBN.lt(minFilledAtoms)
    ) {
      rejectInvalidProgress();
    }
    if (Array.isArray(state.parts) && state.parts.length > 0) {
      let partsExecutedSum = new BigNumber(0);
      let filledPartCount = 0;
      for (const part of state.parts) {
        if (
          !isTwapOrderAtomAmount(part.executedSellAmount) ||
          !isTwapOrderAtomAmount(part.sellAmount)
        ) {
          rejectInvalidProgress();
        }
        const partExecuted = new BigNumber(part.executedSellAmount);
        if (partExecuted.gt(part.sellAmount)) {
          rejectInvalidProgress();
        }
        if (part.status === ESwapTwapPartStatus.FILLED) {
          filledPartCount += 1;
          if (!partExecuted.eq(part.sellAmount)) {
            rejectInvalidProgress();
          }
        }
        partsExecutedSum = partsExecutedSum.plus(partExecuted);
      }
      if (
        executedBN.lt(partsExecutedSum) ||
        state.filledParts < filledPartCount
      ) {
        rejectInvalidProgress();
      }
    }
    if (
      Array.isArray(state.fundingWindows) &&
      state.fundingWindows.length > 0
    ) {
      let windowsExecutedSum = new BigNumber(0);
      for (const win of state.fundingWindows) {
        if (!isTwapOrderAtomAmount(win.executedSellAmount)) {
          rejectInvalidProgress();
        }
        windowsExecutedSum = windowsExecutedSum.plus(win.executedSellAmount);
      }
      if (executedBN.lt(windowsExecutedSum)) {
        rejectInvalidProgress();
      }
    }
  }

  private async getVerifiedTwapAllowanceSnapshot({
    networkId,
    userAddress,
    tokenAddress,
    tokenDecimals,
    verifyOnChain,
    targetOrderId,
  }: {
    networkId: string;
    userAddress: string;
    tokenAddress: string;
    tokenDecimals: number;
    verifyOnChain: boolean;
    targetOrderId?: string;
  }) {
    const initialOrders = await this.getTwapAllowanceOrders({
      networkId,
      userAddress,
      tokenAddress,
      tokenDecimals,
    });
    if (!tokenAddress) {
      return initialOrders;
    }
    const normalizedOwner = userAddress.toLowerCase();
    const shouldVerifyOrder = (item: ISwapTwapLocalOrder) =>
      item.id === targetOrderId ||
      (item.networkId === networkId &&
        item.userAddress.toLowerCase() === normalizedOwner &&
        item.isBroadcasted !== false &&
        item.createTxStatus !== ESwapTxHistoryStatus.FAILED &&
        isSameAddress(item.fromToken.contractAddress, tokenAddress) &&
        !isSwapTwapHistoryOrder(item));

    const candidates = initialOrders.filter(shouldVerifyOrder);
    for (const item of candidates) {
      this.assertValidTwapAllowanceOrder(item);
    }
    if (!verifyOnChain || !candidates.length) {
      return initialOrders;
    }

    const { verifyTwapOrder, readTwapCreateReceipt } = await loadTwapProof();
    const verifiedById = new Map<
      string,
      {
        createTxId: string;
        hash: string;
        provenSpender: string;
        proof?: {
          owner: string;
          twapSalt: string;
          twapStaticInput: string;
        };
      }
    >();

    await Promise.all(
      candidates.map(async (item) => {
        const local = await this.backgroundApi.simpleDb.swapTwapOrders.getOrder(
          item.id,
        );
        let provenSpender: string;
        let proof:
          | {
              owner: string;
              twapSalt: string;
              twapStaticInput: string;
            }
          | undefined;
        if (!local?.accountId || !local.twapSalt || !local.twapStaticInput) {
          if (!/^0x[0-9a-f]{64}$/i.test(item.createTxId) || !item.lastState) {
            throw new OneKeyLocalError('TWAP order missing creation evidence');
          }
          const receipt = await this.readTwapRpc(
            item.networkId,
            'eth_getTransactionReceipt',
            [item.createTxId],
          );
          proof = readTwapCreateReceipt(item, receipt);
          const identity = verifyTwapOrder(item, proof);
          provenSpender = this.resolveProvenTwapSpender(identity);
          if (
            !isSameAddress(local?.allowanceTarget, provenSpender) ||
            local?.fromToken.decimals !== tokenDecimals
          ) {
            await this.backgroundApi.simpleDb.swapTwapOrders.patchOrder(
              item.id,
              (latest) => ({
                ...withTwapSellDecimals(latest, tokenDecimals),
                allowanceTarget: provenSpender,
              }),
            );
          }
        } else {
          provenSpender = resolveVerifiedTwapSpender(
            item.networkId,
            local.allowanceTarget ?? item.allowanceTarget,
          );
          if (readVerifiedTwapPlan(local)) {
            const owner = isSameAddress(
              local.allowanceTarget,
              COMPOSABLE_COW_POLLER_ADDRESS,
            )
              ? getTwapShed(local.userAddress)
              : local.userAddress;
            proof = {
              owner,
              twapSalt: local.twapSalt,
              twapStaticInput: local.twapStaticInput,
            };
            const identity = verifyTwapOrder(item, proof);
            const receiptSpender = this.resolveProvenTwapSpender(identity);
            if (
              local.allowanceTarget &&
              !isSameAddress(local.allowanceTarget, receiptSpender)
            ) {
              throw new OneKeyLocalError(
                'TWAP approval rejected: spender changed',
              );
            }
            provenSpender = receiptSpender;
          }
        }
        verifiedById.set(item.id, {
          createTxId: item.createTxId,
          hash: item.cowTwapHash || item.lastState?.singleOrderHash || '',
          provenSpender,
          proof,
        });
      }),
    );

    // Re-read after async RPC verification so fills, cancellations, tampered
    // static terms, or newly arrived siblings cannot approve a stale snapshot.
    const latestOrders = await this.getTwapAllowanceOrders({
      networkId,
      userAddress,
      tokenAddress,
      tokenDecimals,
    });
    return latestOrders.map((item) => {
      const verified = verifiedById.get(item.id);
      if (shouldVerifyOrder(item)) {
        if (!isSameAddress(item.fromToken.contractAddress, tokenAddress)) {
          throw new OneKeyLocalError('TWAP approval rejected: token changed');
        }
        this.assertValidTwapAllowanceOrder(item);
        const latestHash =
          item.cowTwapHash || item.lastState?.singleOrderHash || '';
        if (!verified) {
          throw new OneKeyLocalError(
            item.id === targetOrderId
              ? 'TWAP approval rejected: unavailable order'
              : 'TWAP approval rejected: retained amount changed',
          );
        }
        if (
          verified.createTxId !== item.createTxId ||
          verified.hash !== latestHash
        ) {
          throw new OneKeyLocalError({
            key: ETranslations.global_failed,
            data: { reason: 'order_identity_changed' },
          });
        }
        if (verified.proof) {
          verifyTwapOrder(item, verified.proof);
        }
        return {
          ...item,
          allowanceTarget: verified.provenSpender,
        };
      }
      return verified
        ? {
            ...item,
            allowanceTarget: verified.provenSpender,
          }
        : item;
    });
  }

  @backgroundMethod()
  async computeTwapRequiredAllowance({
    networkId,
    userAddress,
    tokenAddress,
    tokenDecimals,
    additionalSellAmount,
    excludeOrderId,
    candidateSpender,
    verifyOnChain = false,
  }: {
    networkId: string;
    userAddress: string;
    tokenAddress: string;
    tokenDecimals: number;
    additionalSellAmount: string;
    excludeOrderId?: string;
    candidateSpender?: string;
    verifyOnChain?: boolean;
  }): Promise<{
    spender: string;
    retainedAmount: string;
    requiredAmount: string;
  }> {
    const spender = resolveVerifiedTwapSpender(networkId, candidateSpender);
    const addBN = new BigNumber(additionalSellAmount);
    if (!addBN.isFinite() || addBN.lt(0)) {
      throw new OneKeyLocalError('TWAP approval rejected: invalid amount');
    }
    const orders = await this.getVerifiedTwapAllowanceSnapshot({
      networkId,
      userAddress,
      tokenAddress,
      tokenDecimals,
      verifyOnChain,
    });
    const retainedAmount = tokenAddress
      ? getSwapTwapRetainedAllowance({
          orders,
          excludeOrderId,
          userAddress,
          spender,
          networkId,
          tokenAddress,
        })
      : '0';
    return {
      spender,
      retainedAmount,
      requiredAmount: new BigNumber(retainedAmount).plus(addBN).toFixed(),
    };
  }

  @backgroundMethod()
  async prepareTwapOrderApproval({
    orderId,
    accountId,
    expectedToken,
    expectedSpender,
    retainedAmount: expectedRetainedAmount,
    additionalSellAmount,
  }: {
    orderId: string;
    accountId: string;
    expectedToken: string;
    expectedSpender: string;
    retainedAmount: string;
    additionalSellAmount: string;
  }): Promise<IApproveInfo | undefined> {
    const requireOrder = (
      order: ISwapTwapLocalOrder | undefined,
      requireProvenSpender: boolean,
    ) => {
      if (
        !order ||
        order.isBroadcasted === false ||
        order.createTxStatus === ESwapTxHistoryStatus.FAILED ||
        isNativeTwapToken(order.fromToken)
      ) {
        throw new OneKeyLocalError('TWAP approval rejected: unavailable order');
      }
      if (!isSameAddress(expectedToken, order.fromToken.contractAddress)) {
        throw new OneKeyLocalError('TWAP approval rejected: token changed');
      }
      const spender = resolveVerifiedTwapSpender(
        order.networkId,
        requireProvenSpender || order.allowanceTarget
          ? order.allowanceTarget
          : expectedSpender,
      );
      if (!isSameAddress(expectedSpender, spender)) {
        throw new OneKeyLocalError('TWAP approval rejected: spender changed');
      }
      return { order, spender };
    };
    const {
      order: { networkId, userAddress, fromToken: cachedToken },
      spender,
    } = requireOrder(
      await this.backgroundApi.simpleDb.swapTwapOrders.getOrder(orderId),
      false,
    );
    const owner =
      await this.backgroundApi.serviceAccount.getAccountAddressForApi({
        accountId,
        networkId,
      });
    if (!owner || owner.toLowerCase() !== userAddress.toLowerCase()) {
      throw new OneKeyLocalError('TWAP approval rejected: account changed');
    }
    const tokenAddress = cachedToken.contractAddress;
    const [allowance, tokenDecimals] = await Promise.all([
      this.fetchApproveAllowanceForDisplay({
        networkId,
        tokenAddress,
        spenderAddress: spender,
        walletAddress: userAddress,
        accountId,
        amount: '0',
      }),
      this.readTwapTokenDecimals(cachedToken),
    ]);
    const current = new BigNumber(allowance?.approveAmounted ?? '');
    if (
      !current.isFinite() ||
      current.lt(0) ||
      allowance?.allowanceTarget?.toLowerCase() !== spender.toLowerCase()
    ) {
      throw new OneKeyLocalError('TWAP approval rejected: invalid allowance');
    }
    // Read, verify on-chain, and re-read after verification so neither a forged
    // recovered row nor a concurrent fill/cancellation can skew shared approval.
    const orders = await this.getVerifiedTwapAllowanceSnapshot({
      networkId,
      userAddress,
      tokenAddress,
      tokenDecimals,
      verifyOnChain: true,
      targetOrderId: orderId,
    });
    const { order } = requireOrder(
      orders.find((item) => item.id === orderId),
      true,
    );
    const retainedAmount = getSwapTwapRetainedAllowance({
      orders,
      excludeOrderId: orderId,
      userAddress,
      spender,
      networkId,
      tokenAddress,
    });
    if (expectedRetainedAmount !== retainedAmount) {
      throw new OneKeyLocalError(
        'TWAP approval rejected: retained amount changed',
      );
    }
    if (additionalSellAmount !== getSwapTwapTopUpAmount(order)) {
      throw new OneKeyLocalError(
        'TWAP approval rejected: remaining amount changed',
      );
    }
    const requiredAmount = new BigNumber(retainedAmount)
      .plus(additionalSellAmount)
      .toFixed();
    // Open orders share this allowance, so a top-up must never reduce it.
    if (current.gte(requiredAmount)) {
      return undefined;
    }
    return {
      owner: userAddress,
      spender,
      amount: requiredAmount,
      isMax: false,
      tokenInfo: {
        ...order.fromToken,
        decimals: tokenDecimals,
        isNative: false,
        address: tokenAddress,
        name: order.fromToken.name ?? order.fromToken.symbol,
      },
    };
  }

  @backgroundMethod()
  async prepareTwapReviewPlan({
    quote,
    fromToken,
    toToken,
    fromTokenAmount,
    numberOfParts,
    timeBetweenParts,
    priceProtectionPercent,
    userAddress,
    receivingAddress,
    accountId,
  }: {
    quote: ISwapTwapQuoteResult;
    fromToken: ISwapToken;
    toToken: ISwapToken;
    fromTokenAmount: string;
    numberOfParts: number;
    timeBetweenParts: number;
    priceProtectionPercent: number;
    userAddress: string;
    receivingAddress?: string;
    accountId?: string;
  }): Promise<ISwapTwapPreparedPlan> {
    const networkId = fromToken.networkId;
    const wrappedToken = isNativeTwapToken(fromToken)
      ? resolveVerifiedTwapWrappedToken(networkId, quote.shouldWrappedToken)
      : undefined;
    const effectiveSellToken = wrappedToken ?? fromToken;
    const verifiedSellDecimals = isNativeTwapToken(effectiveSellToken)
      ? 18
      : await this.readTwapTokenDecimals(effectiveSellToken);
    assertTwapDecimalsMatch(effectiveSellToken, verifiedSellDecimals);
    const { spender: allowanceTarget, requiredAmount: requiredApproveAmount } =
      await this.computeTwapRequiredAllowance({
        networkId,
        userAddress,
        tokenAddress: effectiveSellToken.contractAddress,
        tokenDecimals: verifiedSellDecimals,
        additionalSellAmount: fromTokenAmount,
        candidateSpender:
          quote.allowanceResult?.allowanceTarget ||
          quote.approvedInfo?.allowanceTarget,
        verifyOnChain: true,
      });

    let needsApprove = !effectiveSellToken.isNative;
    let shouldResetApprove = Boolean(quote.allowanceResult?.shouldResetApprove);
    if (!effectiveSellToken.isNative && effectiveSellToken.contractAddress) {
      try {
        const allowanceRes = await this.fetchApproveAllowanceForDisplay({
          networkId,
          tokenAddress: effectiveSellToken.contractAddress,
          spenderAddress: allowanceTarget,
          walletAddress: userAddress,
          accountId,
          amount: requiredApproveAmount,
        });
        if (allowanceRes) {
          needsApprove = !allowanceRes.isApproved;
          shouldResetApprove = Boolean(allowanceRes.shouldResetApprove);
        }
      } catch {
        needsApprove = true;
      }
    } else {
      needsApprove = false;
    }

    const preBuiltCreate = await this.buildTwapCreateTx({
      quote,
      fromToken,
      toToken,
      fromTokenAmount,
      numberOfParts,
      timeBetweenParts,
      priceProtectionPercent,
      userAddress,
      receivingAddress,
      accountId,
    });

    return {
      wrappedToken,
      effectiveSellToken,
      allowanceTarget,
      requiredApproveAmount,
      needsApprove,
      shouldResetApprove,
      preBuiltCreate,
    };
  }

  @backgroundMethod()
  async buildTwapCreateTx({
    quote,
    fromToken,
    toToken,
    fromTokenAmount,
    numberOfParts,
    timeBetweenParts,
    priceProtectionPercent,
    userAddress,
    receivingAddress,
    accountId,
  }: {
    quote: ISwapTwapQuoteResult;
    fromToken?: ISwapToken;
    toToken?: ISwapToken;
    fromTokenAmount: string;
    numberOfParts?: number;
    timeBetweenParts?: number;
    priceProtectionPercent: number;
    userAddress: string;
    receivingAddress?: string;
    accountId?: string;
  }): Promise<ISwapTwapBuildTxResult> {
    const cowTwap = quote.quoteResultCtx?.cowTwap;
    if (!cowTwap || !quote.toAmount) {
      throw new OneKeyLocalError('TWAP quote is incomplete');
    }
    const reviewedFrom = fromToken ?? quote.fromTokenInfo;
    const reviewedTo = toToken ?? quote.toTokenInfo;
    assertVerifiedTwapToken(reviewedFrom);
    assertVerifiedTwapToken(reviewedTo);
    const buyTokenAddress = isNativeTwapToken(reviewedTo)
      ? ''
      : reviewedTo.contractAddress;
    assertTwapMinPartLimitInRange({
      cowTwap,
      toAmount: quote.toAmount,
      toDecimals: reviewedTo.decimals,
      priceProtectionPercent,
    });
    const networkId = reviewedFrom.networkId;
    assertVerifiedTwapNetwork(networkId);
    if (reviewedTo.networkId !== networkId) {
      throw new OneKeyLocalError('TWAP cross-chain is not supported');
    }
    const expectedSpender = resolveVerifiedTwapSpender(
      networkId,
      quote.allowanceResult?.allowanceTarget ||
        quote.approvedInfo?.allowanceTarget,
    );
    const verifiedSellToken = isNativeTwapToken(reviewedFrom)
      ? resolveVerifiedTwapWrappedToken(networkId, quote.shouldWrappedToken)
      : reviewedFrom;
    if (
      !equalTokenNoCaseSensitive({
        token1: quote.fromTokenInfo,
        token2: verifiedSellToken,
      }) ||
      !equalTokenNoCaseSensitive({
        token1: quote.toTokenInfo,
        token2: reviewedTo,
      })
    ) {
      throw new OneKeyLocalError('TWAP quote token mismatch');
    }
    const expectedTotalSellBN = new BigNumber(fromTokenAmount)
      .shiftedBy(verifiedSellToken.decimals)
      .integerValue(BigNumber.ROUND_FLOOR);
    if (!expectedTotalSellBN.isFinite() || expectedTotalSellBN.lte(0)) {
      throw new OneKeyLocalError('Invalid TWAP sell amount');
    }
    const expectedParts = numberOfParts ?? cowTwap.numberOfParts;
    const expectedInterval = timeBetweenParts ?? cowTwap.timeBetweenParts;
    const effectiveReceiver = receivingAddress || userAddress;
    const protocol = EProtocolOfExchange.TWAP;
    const [context, client, sellDecimals, buyDecimals] = await Promise.all([
      this.prepareSwapBuildTxContext({ accountId, protocol }),
      this.getClient(EServiceEndpointEnum.Swap),
      this.readTwapTokenDecimals(verifiedSellToken),
      this.readTwapTokenDecimals(reviewedTo),
    ]);
    assertTwapDecimalsMatch(verifiedSellToken, sellDecimals);
    assertTwapDecimalsMatch(reviewedTo, buyDecimals);
    const { data } = await client.post<
      IFetchResponse<{
        tx?: ISwapTwapEvmTx;
        orderId?: unknown;
        ctx?: {
          cowTwapSalt?: unknown;
          cowTwapStaticInput?: unknown;
          cowTwapHash?: unknown;
          twapSalt?: unknown;
          twapStaticInput?: unknown;
        };
      }>
    >(
      '/swap/v1/build-tx',
      {
        protocol,
        provider: SWAP_TWAP_PROVIDER,
        kind: ESwapQuoteKind.SELL,
        fromNetworkId: networkId,
        toNetworkId: networkId,
        fromTokenAddress: verifiedSellToken.contractAddress,
        toTokenAddress: buyTokenAddress,
        fromTokenAmount,
        toTokenAmount: quote.toAmount,
        userAddress,
        receivingAddress: effectiveReceiver,
        numberOfParts: expectedParts,
        timeBetweenParts: expectedInterval,
        quoteResultCtx: quote.raw.quoteResultCtx,
        ...context.referralBuildTxParams,
      },
      { headers: context.walletTypeHeader },
    );
    const tx = data?.data?.tx;
    const ctx = data?.data?.ctx;
    const twapSalt = ctx?.cowTwapSalt ?? ctx?.twapSalt;
    const twapStaticInput = ctx?.cowTwapStaticInput ?? ctx?.twapStaticInput;
    if (
      !tx ||
      typeof twapSalt !== 'string' ||
      !twapSalt ||
      typeof twapStaticInput !== 'string' ||
      !twapStaticInput
    ) {
      throw new OneKeyLocalError('TWAP create transaction is missing');
    }
    assertTwapCreateTxMatchesQuote({
      tx,
      twapSalt,
      twapStaticInput,
      cowTwap,
      sellToken: verifiedSellToken.contractAddress,
      buyToken: buyTokenAddress,
      receiver: effectiveReceiver,
      funder: userAddress,
      expectedSpender,
      networkId,
      expectedTotalSellBaseUnits: expectedTotalSellBN.toFixed(0),
      expectedNumberOfParts: expectedParts,
      expectedTimeBetweenParts: expectedInterval,
    });
    if (!isSameAddress(tx.to, COMPOSABLE_COW_ADDRESS)) {
      const { getTwapScheduleRead, assertUnusedTwapSchedule } =
        await loadTwapProof();
      const result = await this.readTwapRpc(networkId, 'eth_call', [
        getTwapScheduleRead(userAddress, twapSalt),
        'latest',
      ]);
      assertUnusedTwapSchedule(result);
    }
    const singleOrderHash = computeComposableCowOrderHash({
      twapSalt,
      twapStaticInput,
    });
    if (
      ctx?.cowTwapHash !== undefined &&
      (typeof ctx.cowTwapHash !== 'string' ||
        ctx.cowTwapHash.toLowerCase() !== singleOrderHash.toLowerCase())
    ) {
      throw new OneKeyLocalError(
        'TWAP create transaction rejected: order hash mismatch',
      );
    }
    const orderId = buildSwapTwapOrderId({
      networkId,
      userAddress,
      singleOrderHash,
    });
    return {
      tx,
      twapSalt,
      twapStaticInput,
      singleOrderHash,
      orderId,
      swapOrderId: readSwapOrderId(data.data.orderId),
    };
  }

  @backgroundMethod()
  async prepareTwapCreateRegistration({
    sessionId,
    quote,
    fromToken,
    toToken,
    fromTokenAmount,
    numberOfParts,
    timeBetweenParts,
    priceProtectionPercent,
    userAddress,
    receivingAddress,
    accountId,
  }: {
    sessionId: string;
    quote: ISwapTwapQuoteResult;
    fromToken: ISwapToken;
    toToken: ISwapToken;
    fromTokenAmount: string;
    numberOfParts: number;
    timeBetweenParts: number;
    priceProtectionPercent: number;
    userAddress: string;
    receivingAddress?: string;
    accountId?: string;
  }): Promise<{
    built: ISwapTwapBuildTxResult;
    order: ISwapTwapLocalOrder;
    alreadyBroadcastTxId?: string;
  }> {
    const existing = this.twapPendingRegistrations.get(sessionId);
    if (existing) {
      return {
        built: existing.built,
        order: existing.order,
        alreadyBroadcastTxId: existing.createTxId,
      };
    }
    const built = await this.buildTwapCreateTx({
      quote,
      fromToken,
      toToken,
      fromTokenAmount,
      numberOfParts,
      timeBetweenParts,
      priceProtectionPercent,
      userAddress,
      receivingAddress,
      accountId,
    });
    const networkId = fromToken.networkId;
    const effectiveSellToken = isNativeTwapToken(fromToken)
      ? resolveVerifiedTwapWrappedToken(networkId, quote.shouldWrappedToken)
      : fromToken;
    const draftOrder: ISwapTwapLocalOrder = sanitizeSwapTwapOrderImageUris({
      id: built.orderId,
      swapOrderId: built.swapOrderId,
      networkId,
      userAddress,
      accountId,
      twapSalt: built.twapSalt,
      twapStaticInput: built.twapStaticInput,
      cowTwapHash: built.singleOrderHash,
      createTxId: '',
      createTxStatus: ESwapTxHistoryStatus.PENDING,
      isBroadcasted: false,
      createdAt: Date.now(),
      fromToken: effectiveSellToken,
      toToken,
      fromTokenAmount,
      numberOfParts,
      timeBetweenParts,
      priceProtectionPercent,
      allowanceTarget: resolveVerifiedTwapSpender(
        networkId,
        quote.allowanceResult?.allowanceTarget ||
          quote.approvedInfo?.allowanceTarget,
      ),
      providerLogo: quote.providerLogo,
    });
    await this.backgroundApi.simpleDb.swapTwapOrders.upsertOrder(draftOrder);
    this.twapPendingRegistrations.set(sessionId, { built, order: draftOrder });
    return { built, order: draftOrder };
  }

  @backgroundMethod()
  async recordTwapCreateBroadcast({
    sessionId,
    createTxId,
  }: {
    sessionId: string;
    createTxId: string;
  }): Promise<ISwapTwapLocalOrder> {
    const existing = this.twapPendingRegistrations.get(sessionId);
    if (!existing) {
      throw new OneKeyLocalError('TWAP pending registration not found');
    }
    const finalTxId = existing.createTxId || createTxId;
    existing.createTxId = finalTxId;
    const finalized: ISwapTwapLocalOrder = {
      ...existing.order,
      createTxId: finalTxId,
      createTxStatus: ESwapTxHistoryStatus.PENDING,
      isBroadcasted: true,
    };
    existing.order = finalized;
    await this.backgroundApi.simpleDb.swapTwapOrders.upsertOrder(finalized);
    return finalized;
  }

  @backgroundMethod()
  async discardPendingTwapRegistration(sessionId: string) {
    const existing = this.twapPendingRegistrations.get(sessionId);
    if (!existing || existing.createTxId) return;
    this.twapPendingRegistrations.delete(sessionId);
    await this.backgroundApi.simpleDb.swapTwapOrders
      .deleteOrder(existing.order.id)
      .catch((error: unknown) =>
        this.logTwapDiagnostic('discard-draft', error),
      );
  }

  // Extension windows write whole settings snapshots. Keep ownership in
  // background so an unrelated, delayed settings write cannot roll it back.
  private swapRecipientSelectionId?: string;

  @backgroundMethod()
  async selectSwapRecipient(selectionId: string) {
    if (!selectionId) return;
    this.swapRecipientSelectionId = selectionId;
    await settingsAtom.set((prev) => ({
      ...prev,
      swapToAnotherAccountSwitchOn: true,
    }));
  }

  @backgroundMethod()
  async clearSwapRecipientSelection(selectionId: string) {
    if (!selectionId) return;
    await settingsAtom.set((prev) =>
      prev.swapToAnotherAccountSwitchOn &&
      this.swapRecipientSelectionId === selectionId
        ? { ...prev, swapToAnotherAccountSwitchOn: false }
        : prev,
    );
  }

  private async getTwapWrapRecord({
    uuid,
    networkId,
    accountId,
  }: ITwapWrapAttempt) {
    // Native broadcasts can land before the node acknowledges them. Even
    // isBroadcast=false must be reconciled if the original hash is on file.
    const record =
      await this.backgroundApi.simpleDb.broadcastRecords.getRecord(uuid);
    if (!record) return undefined;
    const txId = record.signedTx?.txid;
    if (
      record.uuid !== uuid ||
      record.networkId !== networkId ||
      record.accountId !== accountId ||
      record.supersededSignedTxs?.length ||
      typeof txId !== 'string' ||
      !/^0x[0-9a-f]{64}$/i.test(txId)
    ) {
      throw new OneKeyLocalError('TWAP wrap attempt cannot be verified');
    }
    const vault = await vaultFactory.getVault({ networkId, accountId });
    if (
      !(await vault
        .verifyTxId({ txid: txId, signedTx: record.signedTx })
        .catch(() => false))
    ) {
      throw new OneKeyLocalError(
        'TWAP wrap hash does not match the signed transaction',
      );
    }
    return record;
  }

  @backgroundMethod()
  async getTwapWrapAttemptTxId(attempt: ITwapWrapAttempt) {
    return (await this.getTwapWrapRecord(attempt))?.signedTx.txid;
  }

  @backgroundMethod()
  async fetchTwapWrapReceipt(
    params: ITwapWrapAttempt & {
      txId: string;
      userAddress: string;
      amount: string;
    },
  ) {
    const { networkId, accountId, txId, userAddress } = params;
    const { contractAddress, decimals } =
      resolveVerifiedTwapWrappedToken(networkId);
    const { PENDING, SUCCESS } = ESwapTxHistoryStatus;
    if (typeof txId !== 'string' || !/^0x[0-9a-f]{64}$/i.test(txId))
      return PENDING;
    const {
      getTwapWrapPayment,
      matchesTwapWrap,
      parseTwapWrap,
      readTwapWrapReceipt,
    } = await loadTwapProof();
    const chainId = networkUtils.getNetworkChainId({ networkId });
    const payment = getTwapWrapPayment(params.amount, decimals);
    if (!payment) return PENDING;
    // Both reads use Wallet. Cross-check the mined transaction against the
    // review, but never use a reported revert to authorize a fresh deposit.
    const checkDeposit = async (hash: string, replacementNonce?: number) => {
      const receipt = await this.readTwapRpc(
        networkId,
        'eth_getTransactionReceipt',
        [hash],
      );
      if (receipt === null) return null;
      if (
        readTwapWrapReceipt(receipt, hash, userAddress, contractAddress) !==
        SUCCESS
      )
        return PENDING;
      const tx = await this.readTwapRpc(networkId, 'eth_getTransactionByHash', [
        hash,
      ]);
      return matchesTwapWrap(payment, chainId, tx, receipt, replacementNonce)
        ? SUCCESS
        : PENDING;
    };
    let originalStatus: ESwapTxHistoryStatus | null | undefined;
    let lookupError: unknown;
    try {
      originalStatus = await checkDeposit(txId);
      if (originalStatus === SUCCESS) return SUCCESS;
    } catch (error) {
      // A dropped hash can fail independently of the mined replacement.
      lookupError = error;
    }

    // Wallet also supplies receipts on preset chains. Even a correctly
    // identified revert has no independent confirmation here. Keep the
    // original attempt, and look for a mined replacement as usual.
    const original = await this.getTwapWrapRecord(params);
    if (original?.signedTx.txid.toLowerCase() !== txId.toLowerCase())
      return PENDING;

    // Saving a Speed Up drops its predecessor from pending history. Look for
    // candidates by sender and nonce, then prove the payment on chain.
    const { serviceAccount, simpleDb } = this.backgroundApi;
    const [accountAddress, xpub] = await Promise.all([
      serviceAccount.getAccountAddressForApi({ networkId, accountId }),
      serviceAccount.getAccountXpub({ networkId, accountId }),
    ]);
    if (!isSameAddress(accountAddress, userAddress)) return PENDING;
    const scope = { networkId, accountAddress, xpub };
    const { localHistory } = simpleDb;
    const [pending, confirmed] = await Promise.all([
      localHistory.getAccountLocalHistoryPendingTxs(scope),
      localHistory.getAccountLocalHistoryConfirmedTxs(scope),
    ]);
    // Include confirmed rows without a Speed Up label after history refresh.
    // Any competing transaction, including cancellation, precludes a relay.
    const signed = parseTwapWrap(original.signedTx.rawTx, chainId, payment);
    if (
      !signed ||
      !isSameAddress(signed.from, userAddress) ||
      !isSameAddress(signed.to, contractAddress)
    )
      return PENDING;
    const candidates = [...pending, ...confirmed].filter(
      ({ decodedTx }) =>
        decodedTx.networkId === networkId &&
        // Accounts with the same address share history. An incoming transfer
        // has our account ID but uses the other sender's nonce.
        (decodedTx.signer
          ? isSameAddress(decodedTx.signer, userAddress)
          : decodedTx.accountId === accountId) &&
        decodedTx.nonce === signed.nonce,
    );
    if (
      originalStatus === null &&
      original.isBroadcast === false &&
      !candidates.length
    ) {
      // Only the same signed bytes can be relayed. This is never a revert.
      return 'unseen' as const;
    }
    const hashes = new Set<string>();
    for (const { decodedTx, replacedPrevId, replacedType } of candidates) {
      if (hashes.size < 16) {
        if (replacedType !== EReplaceTxType.Cancel) hashes.add(decodedTx.txid);
        // The previous speed-up may mine before a later bump or cancellation.
        const prev = replacedPrevId?.split('_')[1];
        if (
          prev &&
          accountUtils.buildLocalHistoryId({ ...scope, txid: prev }) ===
            replacedPrevId
        )
          hashes.add(prev);
      }
    }
    for (const hash of hashes) {
      if (
        typeof hash === 'string' &&
        /^0x[0-9a-f]{64}$/i.test(hash) &&
        hash.toLowerCase() !== txId.toLowerCase()
      ) {
        try {
          if ((await checkDeposit(hash, signed.nonce)) === SUCCESS)
            return SUCCESS;
        } catch (error) {
          // One failed lookup must not hide a different mined replacement.
          lookupError = error;
        }
      }
    }
    if (lookupError) throw lookupError;
    return PENDING;
  }

  private async readTwapRpc(
    networkId: string,
    method:
      | 'eth_getTransactionReceipt'
      | 'eth_getTransactionByHash'
      | 'eth_call',
    params: unknown[],
  ): Promise<unknown> {
    const [result] = await this.backgroundApi.serviceDApp.proxyRPCCall<unknown>(
      {
        networkId,
        origin: 'onekey://swap',
        request: { id: 0, jsonrpc: '2.0', method, params },
      },
    );
    return result;
  }

  // The Swap service also supplies the precision that amounts are shown with, so
  // an order is signed only with the one the token contract reports.
  private async readTwapTokenDecimals(token: ISwapToken) {
    const known = getKnownTwapDecimals(token);
    if (known !== undefined) return known;
    const { getTwapDecimalsRead, readTwapDecimals } = await loadTwapProof();
    return readTwapDecimals(
      await this.readTwapRpc(token.networkId, 'eth_call', [
        getTwapDecimalsRead(token.contractAddress),
        'latest',
      ]),
    );
  }

  private async verifyRecoveredTwapOrder(order: ISwapTwapLocalOrder) {
    if (!/^0x[0-9a-f]{64}$/i.test(order.createTxId) || !order.lastState) {
      throw new OneKeyLocalError('TWAP order missing creation evidence');
    }
    const receipt = await this.readTwapRpc(
      order.networkId,
      'eth_getTransactionReceipt',
      [order.createTxId],
    );
    const { verifyTwapOrder, readTwapCreateReceipt } = await loadTwapProof();
    return verifyTwapOrder(order, readTwapCreateReceipt(order, receipt));
  }

  private async getTwapCancelIdentity(order: ISwapTwapLocalOrder) {
    const local = await this.backgroundApi.simpleDb.swapTwapOrders.getOrder(
      order.id,
    );
    // List rows never carry a local account id. A tuple from the list is not proof.
    if (!local?.accountId || !local.twapSalt || !local.twapStaticInput) {
      return this.verifyRecoveredTwapOrder(order);
    }
    const owner = isSameAddress(
      local.allowanceTarget,
      COMPOSABLE_COW_POLLER_ADDRESS,
    )
      ? getTwapShed(local.userAddress)
      : local.userAddress;
    const { verifyTwapOrder } = await loadTwapProof();
    return verifyTwapOrder(order, {
      owner,
      twapSalt: local.twapSalt,
      twapStaticInput: local.twapStaticInput,
    });
  }

  @backgroundMethod()
  async verifyTwapOrderSellToken(order: ISwapTwapLocalOrder): Promise<{
    contractAddress: string;
    decimals: number;
    allowanceTarget: string;
  }> {
    assertVerifiedTwapNetwork(order.networkId);
    const [identity, decimals] = await Promise.all([
      this.getTwapCancelIdentity(order),
      isNativeTwapToken(order.fromToken)
        ? Promise.resolve(18)
        : this.readTwapTokenDecimals(order.fromToken),
    ]);
    const allowanceTarget = this.resolveProvenTwapSpender(identity);
    if (
      decimals !== order.fromToken.decimals ||
      !isSameAddress(order.allowanceTarget, allowanceTarget)
    ) {
      await this.backgroundApi.simpleDb.swapTwapOrders.patchOrder(
        order.id,
        (latest) => ({
          ...withTwapSellDecimals(latest, decimals),
          allowanceTarget,
        }),
      );
    }
    return {
      contractAddress: order.fromToken.contractAddress,
      decimals,
      allowanceTarget,
    };
  }

  @backgroundMethod()
  async buildTwapRemoveTx(
    order: ISwapTwapLocalOrder,
    options?: { autoHandleError?: boolean },
  ): Promise<ISwapTwapEvmTx> {
    try {
      assertVerifiedTwapNetwork(order.networkId);
      const local = await this.backgroundApi.simpleDb.swapTwapOrders.getOrder(
        order.id,
      );
      const isRecovered = Boolean(
        !local?.accountId || !local.twapSalt || !local.twapStaticInput,
      );
      const [identity, verifiedSellDecimals] = await Promise.all([
        this.getTwapCancelIdentity(order),
        isNativeTwapToken(order.fromToken)
          ? Promise.resolve(18)
          : this.readTwapTokenDecimals(order.fromToken).catch(() => undefined),
      ]);
      const provenSpender = this.resolveProvenTwapSpender(identity);
      if (
        (verifiedSellDecimals !== undefined &&
          verifiedSellDecimals !== order.fromToken.decimals) ||
        (isRecovered && !isSameAddress(order.allowanceTarget, provenSpender))
      ) {
        await this.backgroundApi.simpleDb.swapTwapOrders.patchOrder(
          order.id,
          (latest) => ({
            ...(verifiedSellDecimals !== undefined
              ? withTwapSellDecimals(latest, verifiedSellDecimals)
              : latest),
            ...(isRecovered ? { allowanceTarget: provenSpender } : {}),
          }),
        );
      }
      const { getTwapScheduleRead, readTwapRevokeEpoch } =
        await loadTwapProof();
      const cancelHash = identity.hash;
      const authEpoch = isSameAddress(identity.owner, identity.funder)
        ? undefined
        : readTwapRevokeEpoch(
            await this.readTwapRpc(order.networkId, 'eth_call', [
              getTwapScheduleRead(identity.funder, identity.salt),
              'latest',
            ]),
            identity,
          );
      const client = await this.getClient(EServiceEndpointEnum.Swap);
      const { data } = await client.post<
        IFetchResponse<{ tx?: ISwapTwapEvmTx }>
      >('/swap/v1/cancel-twap-orders', {
        networkId: order.networkId,
        userAddress: order.userAddress,
        provider: SWAP_TWAP_PROVIDER,
        cowTwapHash: cancelHash,
      });
      const tx = data?.data?.tx;
      if (!tx) {
        throw new OneKeyLocalError('TWAP remove transaction is missing');
      }
      assertTwapRemoveTx(tx, cancelHash, { ...identity, authEpoch });
      return tx;
    } catch (error) {
      if (options?.autoHandleError === false) {
        errorToastUtils.toastIfErrorDisable(error);
      }
      throw error;
    }
  }

  private readonly signingTwapCancellations = new Set<string>();

  // Serialize signing across dialogs and, where supported, across Web tabs.
  async withTwapCancellation<T extends { txid: string }>(
    orderId: string,
    networkId: string,
    accountId: string,
    submit: (record: (txId: string) => Promise<void>) => Promise<T>,
  ): Promise<T> {
    const unavailable = () =>
      new OneKeyLocalError(ETranslations.swap_review_transaction_failed);
    if (this.signingTwapCancellations.has(orderId)) throw unavailable();
    this.signingTwapCancellations.add(orderId);
    try {
      return await withWebEntityLock(`twap-cancel:${orderId}`, async () => {
        const owner =
          await this.backgroundApi.serviceAccount.getAccountAddressForApi({
            networkId,
            accountId,
          });
        const db = this.backgroundApi.simpleDb.swapTwapOrders;
        const canSubmit = (order?: ISwapTwapLocalOrder) =>
          order &&
          order.networkId === networkId &&
          isSameAddress(owner, order.userAddress) &&
          !order.cancelTxId &&
          !order.manualCancel &&
          !isSwapTwapOrderEnded(order.lastState?.status);
        if (!canSubmit(await db.getOrder(orderId))) throw unavailable();
        let attempt: ISwapTwapLocalOrder | undefined;
        const record = async (txId: string) => {
          // External wallet response lost: retain the existing unverified
          // marker for deduplication, never use it as a transaction hash.
          const cancelTxId = /^0x[0-9a-f]{64}$/i.test(txId)
            ? txId
            : 'unverified';
          const saved = await db.patchOrder(orderId, (latest) => {
            if (!canSubmit(latest)) throw unavailable();
            return { cancelTxId };
          });
          if (!saved) throw unavailable();
          attempt = saved;
        };
        try {
          const result = await submit(record);
          // External wallets return the hash only after sending.
          if (!attempt) await record(result.txid);
          return result;
        } catch (error) {
          if (attempt && isLocallyCreatedSwapReviewSigningFailure(error)) {
            const txId = attempt.cancelTxId;
            attempt = undefined;
            await db.patchOrder(orderId, (latest) =>
              latest.cancelTxId === txId && !latest.manualCancel
                ? { cancelTxId: undefined }
                : undefined,
            );
          }
          throw error;
        } finally {
          if (attempt?.swapOrderId) {
            void this.reportTwapCancellation(attempt).catch((error) =>
              this.logTwapDiagnostic('cancel-report', error),
            );
          }
        }
      });
    } finally {
      this.signingTwapCancellations.delete(orderId);
    }
  }

  private async reportTwapCancellation(order: ISwapTwapLocalOrder) {
    const state = await this.readTwapCancelState(order);
    if (state !== ESwapTxHistoryStatus.SUCCESS) return;
    await this.backgroundApi.simpleDb.swapTwapOrders.patchOrder(
      order.id,
      (latest) =>
        latest.cancelTxId === order.cancelTxId
          ? { manualCancel: true }
          : undefined,
    );
  }

  @backgroundMethod()
  async markTwapOrderCancelSent({
    orderId,
    cancelTxId,
  }: {
    orderId: string;
    cancelTxId: string;
  }) {
    return this.backgroundApi.simpleDb.swapTwapOrders.patchOrder(orderId, {
      cancelTxId,
    });
  }

  @backgroundMethod()
  async getTwapOrders(params: {
    networkId?: string;
    userAddress: string;
    includeDrafts?: boolean;
  }) {
    const orders = (
      await this.backgroundApi.simpleDb.swapTwapOrders.getOrders(params)
    ).map(sanitizeSwapTwapOrderImageUris);
    return params.includeDrafts
      ? orders
      : orders.filter(
          (order) => order.createTxStatus !== ESwapTxHistoryStatus.FAILED,
        );
  }

  private readonly twapDiagnosticTimes = new Map<string, number>();

  private logTwapDiagnostic(stage: string, error?: unknown) {
    const now = Date.now();
    if (now - (this.twapDiagnosticTimes.get(stage) ?? 0) < 60_000) return;
    this.twapDiagnosticTimes.set(stage, now);
    let reason = 'invalid-data';
    if (axios.isAxiosError(error)) reason = 'request';
    else if (error instanceof Error) reason = 'exception';
    defaultLogger.app.error.log(
      `[twap-reconcile] stage=${stage} outcome=failed reason=${reason}`,
    );
  }

  private localOrderFromRemoteTwap(
    item: ITwapListItem,
    scope: ITwapWalletScope,
  ): ISwapTwapLocalOrder | undefined {
    const atoms = item?.twapState?.totalSellAmount ?? item?.fromAmount;
    const status = item?.twapState?.status ?? item?.status;
    const listedFrom = parseTwapOrderToken(item?.fromToken);
    const listedTo = readListedTwapBuyToken(item);
    if (
      !item ||
      !/^0x[0-9a-f]{64}$/i.test(item.cowTwapHash) ||
      !item.networkId ||
      !VERIFIED_COW_TWAP_NETWORK_IDS.has(item.networkId) ||
      (scope.networkId && scope.networkId !== item.networkId) ||
      typeof item.userAddress !== 'string' ||
      item.userAddress.toLowerCase() !== scope.userAddress.toLowerCase() ||
      listedFrom?.networkId !== item.networkId ||
      listedTo?.networkId !== item.networkId ||
      typeof atoms !== 'string' ||
      !/^[0-9]+$/.test(atoms) ||
      !status ||
      !Object.values(ESwapTwapOrderStatus).includes(status)
    ) {
      this.logTwapDiagnostic('list-item');
      return undefined;
    }
    let numberOfParts =
      item.numberOfParts ?? item.twapState?.numberOfParts ?? 0;
    let timeBetweenParts =
      item.timeBetweenParts ?? item.twapState?.timeBetweenParts ?? 0;
    let staticInput = item.cowTwapStaticInput;
    let plan: ISwapTwapStaticInput | undefined;
    if (staticInput) {
      try {
        plan = decodeTwapStaticInput(staticInput);
        numberOfParts = plan.n;
        timeBetweenParts = plan.t;
      } catch (error) {
        this.logTwapDiagnostic('decode-static-input', error);
        staticInput = undefined;
      }
    }
    if (
      !isTwapOrderPair(listedFrom, listedTo, plan ?? item.twapState ?? item)
    ) {
      this.logTwapDiagnostic('list-item');
      return undefined;
    }
    const fromToken = withVerifiedTwapToken(listedFrom);
    const toToken = withVerifiedTwapToken(listedTo);
    const createdAt = item.createdAt ? new Date(item.createdAt).getTime() : 0;
    const cowEventId =
      normalizeSwapTwapCowEventId(item.cowEventId) ??
      normalizeSwapTwapCowEventId(item.twapState?.cowEventId);
    if (
      !item.twapState &&
      ((item.executedSellAmount !== undefined &&
        item.executedSellAmount !== '' &&
        (!isTwapOrderAtomAmount(item.executedSellAmount) ||
          new BigNumber(item.executedSellAmount).gt(atoms))) ||
        (item.executedBuyAmount !== undefined &&
          item.executedBuyAmount !== '' &&
          !isTwapOrderAtomAmount(item.executedBuyAmount)) ||
        (item.partSellAmount !== undefined &&
          item.partSellAmount !== '' &&
          !isTwapOrderAtomAmount(item.partSellAmount)) ||
        (item.minPartLimit !== undefined &&
          item.minPartLimit !== '' &&
          !isTwapOrderAtomAmount(item.minPartLimit)))
    ) {
      this.logTwapDiagnostic('list-item');
      return undefined;
    }
    const twapState: ISwapTwapOrderState = item.twapState
      ? {
          ...item.twapState,
          cowEventId,
        }
      : {
          singleOrderHash: item.cowTwapHash,
          active: item.active ?? null,
          status,
          numberOfParts,
          timeBetweenParts,
          filledParts: item.filledParts ?? 0,
          totalSellAmount: atoms,
          executedSellAmount: item.executedSellAmount || '0',
          executedBuyAmount: item.executedBuyAmount || '0',
          partSellAmount: item.partSellAmount || '0',
          minPartLimit: item.minPartLimit || '0',
          t0: item.t0 ?? 0,
          endTime: item.endTime ?? 0,
          sellToken: fromToken.contractAddress,
          buyToken: toToken.contractAddress,
          receiver: item.receiver || item.userAddress,
          cowEventId,
          skippedParts:
            typeof item.skippedParts === 'number' &&
            Number.isSafeInteger(item.skippedParts) &&
            item.skippedParts >= 0 &&
            item.skippedParts <= numberOfParts - (item.filledParts ?? 0)
              ? item.skippedParts
              : undefined,
          hasPartActivity:
            typeof item.hasPartActivity === 'boolean'
              ? item.hasPartActivity
              : undefined,
          fundingWindows: isTwapFundingWindows(
            item.fundingWindows,
            numberOfParts,
          )
            ? item.fundingWindows.toSorted((a, b) => a.index - b.index)
            : undefined,
          parts: item.parts ?? [],
        };
    if (!hasValidTwapFillCount(twapState)) {
      this.logTwapDiagnostic('list-item');
      return undefined;
    }
    return sanitizeSwapTwapOrderImageUris({
      id: buildSwapTwapOrderId({
        networkId: item.networkId,
        userAddress: item.userAddress,
        singleOrderHash: item.cowTwapHash,
      }),
      networkId: item.networkId,
      userAddress: item.userAddress,
      twapSalt: item.cowTwapSalt || '',
      twapStaticInput: staticInput || '',
      cowTwapHash: item.cowTwapHash,
      swapOrderId: readSwapOrderId(item.orderId),
      manualCancel: item.manualCancel === true,
      twapSupportUrl: getTwapExplorerUrl(item.twapSupportUrl),
      cowEventId,
      createTxId: item.txId || '',
      createdAt: Number.isFinite(createdAt) ? createdAt : 0,
      fromToken: {
        ...fromToken,
        symbol: fromToken.symbol || fromToken.contractAddress,
      },
      toToken: {
        ...toToken,
        symbol: toToken.symbol || toToken.contractAddress,
      },
      fromTokenAmount: new BigNumber(atoms)
        .shiftedBy(-fromToken.decimals)
        .toFixed(),
      numberOfParts,
      timeBetweenParts,
      isBroadcasted: true,
      createTxStatus: ESwapTxHistoryStatus.SUCCESS,
      everActiveOnChain: twapState.active === true || twapState.filledParts > 0,
      providerLogo: item.providerLogo,
      lastState: twapState,
      lastStateUpdatedAt: Date.now(),
    });
  }

  private async twapReceipt(
    networkId: string,
    txId: string,
    stage: 'cancel' | 'create',
  ) {
    try {
      const receipt = await this.fetchTxState({
        networkId,
        txId,
        requireValidStatus: true,
      });
      return receipt.state;
    } catch (error) {
      this.logTwapDiagnostic(`${stage}-tx-receipt`, error);
      return undefined;
    }
  }

  private readonly twapCancelReads = new Map<
    string,
    ISharedAsyncRead<ESwapTxHistoryStatus | undefined>
  >();

  private async readTwapCancelState(
    order: ISwapTwapLocalOrder,
    indexed?: ISwapTwapLocalOrder,
  ) {
    const { cancelTxId, networkId, userAddress } = order;
    if (
      !cancelTxId ||
      !/^0x[0-9a-f]{64}$/i.test(cancelTxId) ||
      order.manualCancel ||
      indexed?.manualCancel
    )
      return undefined;
    const orderId = readSwapOrderId(order.swapOrderId) ?? indexed?.swapOrderId;
    const cowTwapHash =
      order.cowTwapHash ??
      indexed?.cowTwapHash ??
      order.lastState?.singleOrderHash;
    if (!orderId || !cowTwapHash) {
      // Old clients didn't persist a Swap ID. The generic receipt can prove
      // failure but cannot acknowledge a cancellation on the order service.
      if (
        !indexed ||
        isSwapTwapOrderEnded(indexed.lastState?.status) ||
        isSwapTwapOrderEnded(order.lastState?.status)
      )
        return undefined;
      const receipt = await this.twapReceipt(networkId, cancelTxId, 'cancel');
      return receipt === ESwapTxHistoryStatus.FAILED ? receipt : undefined;
    }
    return shareAsyncRead(
      this.twapCancelReads,
      `${order.id}:${orderId}:${cancelTxId}`,
      async () => {
        try {
          const client = await this.getClient(EServiceEndpointEnum.Swap);
          const { data } = await client.post<
            IFetchResponse<{ state?: unknown; stateDetail?: unknown }>
          >('/swap/v1/cancel-twap-order-state-tx', {
            orderId,
            txId: cancelTxId,
            networkId,
            userAddress,
            cowTwapHash,
            provider: SWAP_TWAP_PROVIDER,
          });
          const result = data?.data;
          if (
            data?.code === 0 &&
            result?.state === ESwapTxHistoryStatus.SUCCESS
          )
            return ESwapTxHistoryStatus.SUCCESS;
          // Invalid order/tx IDs are returned as FAILED with stateDetail. They
          // provide no evidence that it is safe to send another transaction.
          if (
            data?.code === 0 &&
            result?.state === ESwapTxHistoryStatus.FAILED &&
            !result.stateDetail
          )
            return ESwapTxHistoryStatus.FAILED;
          if (result?.state !== ESwapTxHistoryStatus.PENDING)
            this.logTwapDiagnostic('cancel-state');
        } catch (error) {
          this.logTwapDiagnostic('cancel-state', error);
        }
        return undefined;
      },
    );
  }

  private readonly twapOrderReads = new Map<
    string,
    ISharedAsyncRead<ISwapTwapLocalOrder[]>
  >();

  @backgroundMethod()
  async refreshTwapOrders(
    params: ITwapRefreshScope,
  ): Promise<ISwapTwapLocalOrder[]> {
    if (!isSwapTwapOwnerAddress(params.userAddress)) {
      throw new OneKeyLocalError({
        message: 'Invalid TWAP order owner address',
        autoToast: false,
      });
    }
    const { networkId, userAddress, cowTwapHash } = params;
    let detailId: string | undefined;
    if (cowTwapHash !== undefined) {
      if (
        !networkId ||
        !VERIFIED_COW_TWAP_NETWORK_IDS.has(networkId) ||
        !/^0x[0-9a-f]{64}$/i.test(cowTwapHash)
      ) {
        throw new OneKeyLocalError('Invalid TWAP detail request');
      }
      detailId = buildSwapTwapOrderId({
        networkId,
        userAddress,
        singleOrderHash: cowTwapHash,
      });
    }
    const key = detailId ?? `${networkId ?? '*'}:${userAddress.toLowerCase()}`;
    return shareAsyncRead(this.twapOrderReads, key, async () => {
      try {
        return await this.refreshTwapWallet(params, detailId);
      } catch (error) {
        this.logTwapDiagnostic(
          detailId ? 'twap-order-detail' : 'twap-orders',
          error,
        );
        throw error;
      }
    });
  }

  private async fetchTwapDetail(scope: ITwapRefreshScope, detailId: string) {
    const client = await this.getClient(EServiceEndpointEnum.Swap);
    const { data } = await client.post<IFetchResponse<unknown>>(
      '/swap/v1/twap-order-detail',
      {
        userAddress: scope.userAddress,
        networkId: scope.networkId,
        cowTwapHash: scope.cowTwapHash,
        provider: SWAP_TWAP_PROVIDER,
      },
    );
    if (data?.code !== 0 || !isTwapOrderDetail(data.data)) {
      throw new OneKeyLocalError('Invalid TWAP order detail');
    }
    const order = this.localOrderFromRemoteTwap(
      {
        ...data.data,
        parts: data.data.parts.toSorted((a, b) => a.index - b.index),
      },
      scope,
    );
    if (
      order?.id !== detailId ||
      order.numberOfParts !== data.data.numberOfParts
    ) {
      throw new OneKeyLocalError('Mismatched TWAP order detail');
    }
    return {
      remote: new Map([[detailId, order]]),
      rawListedIds: new Set([detailId]),
    };
  }

  private async fetchTwapList(scope: ITwapWalletScope) {
    const client = await this.getClient(EServiceEndpointEnum.Swap);
    const { data } = await client.post<IFetchResponse<ITwapListItem[]>>(
      '/swap/v1/twap-orders',
      {
        networkId: scope.networkId,
        userAddress: scope.userAddress,
        provider: SWAP_TWAP_PROVIDER,
      },
    );
    if (!Array.isArray(data?.data)) {
      throw new OneKeyLocalError('Invalid TWAP order list');
    }
    const remote = new Map<string, ISwapTwapLocalOrder>();
    const rawListedIds = new Set<string>();
    for (const item of data.data) {
      if (
        item &&
        typeof item.cowTwapHash === 'string' &&
        /^0x[0-9a-f]{64}$/i.test(item.cowTwapHash) &&
        typeof item.networkId === 'string' &&
        VERIFIED_COW_TWAP_NETWORK_IDS.has(item.networkId) &&
        (!scope.networkId || scope.networkId === item.networkId) &&
        typeof item.userAddress === 'string' &&
        item.userAddress.toLowerCase() === scope.userAddress.toLowerCase()
      ) {
        rawListedIds.add(
          buildSwapTwapOrderId({
            networkId: item.networkId,
            userAddress: item.userAddress,
            singleOrderHash: item.cowTwapHash,
          }),
        );
      }
      const order = this.localOrderFromRemoteTwap(item, scope);
      if (order) remote.set(order.id, order);
    }
    return { remote, rawListedIds };
  }

  private async refreshTwapWallet(scope: ITwapRefreshScope, detailId?: string) {
    const db = this.backgroundApi.simpleDb.swapTwapOrders;
    const [local, [list]] = await Promise.all([
      this.getTwapOrders({ ...scope, includeDrafts: true }),
      Promise.allSettled([
        detailId
          ? this.fetchTwapDetail(scope, detailId)
          : this.fetchTwapList(scope),
      ]),
    ]);
    // Receipt reporting must survive an unavailable index. Preserve the list
    // failure for consumers that require a complete snapshot (e.g. approvals).
    const remote =
      list.status === 'fulfilled'
        ? list.value.remote
        : new Map<string, ISwapTwapLocalOrder>();
    const listedIds =
      list.status === 'fulfilled' ? list.value.rawListedIds : new Set<string>();
    // Only reconcile the requested order. Keep siblings for the allowance snapshot.
    const targets = detailId
      ? local.filter((row) => row.id === detailId)
      : local;
    for (const previous of targets) {
      const listed = remote.get(previous.id);
      // An order ID is a hash of its terms, so its tokens never change. The list
      // may only correct them with terms that reproduce the ID.
      const indexed =
        listed && matchesListedTwapTerms(previous, listed) ? listed : undefined;
      if (listed && !indexed) {
        this.logTwapDiagnostic('list-item');
        remote.delete(previous.id);
      }
      if (previous.isBroadcasted === false) {
        if (indexed) {
          // A restart can lose the broadcast callback after a successful create.
          try {
            await this.verifyRecoveredTwapOrder(indexed);
            await db.patchOrder(previous.id, (latest) =>
              latest.isBroadcasted === false
                ? {
                    isBroadcasted: true,
                    createTxId: indexed.createTxId,
                    createTxStatus: ESwapTxHistoryStatus.SUCCESS,
                    cowEventId:
                      indexed.cowEventId ??
                      normalizeSwapTwapCowEventId(latest.cowEventId) ??
                      normalizeSwapTwapCowEventId(latest.lastState?.cowEventId),
                    swapOrderId: latest.swapOrderId ?? indexed.swapOrderId,
                    manualCancel: indexed.manualCancel,
                    twapSupportUrl: indexed.twapSupportUrl,
                    lastState: indexed.lastState,
                    everActiveOnChain: indexed.everActiveOnChain,
                    lastStateUpdatedAt: indexed.lastStateUpdatedAt,
                  }
                : undefined,
            );
          } catch (error) {
            this.logTwapDiagnostic('recover-draft', error);
            remote.delete(previous.id);
            listedIds.delete(previous.id);
          }
        }
      } else {
        const cancelState = await this.readTwapCancelState(previous, indexed);
        // A broadcast can predate indexing. Absence alone never proves failure.
        const createStatus =
          list.status === 'fulfilled' &&
          !indexed &&
          !previous.everActiveOnChain &&
          previous.createTxStatus === ESwapTxHistoryStatus.PENDING &&
          previous.createTxId?.startsWith('0x')
            ? await this.twapReceipt(
                previous.networkId,
                previous.createTxId,
                'create',
              )
            : undefined;
        if (indexed || cancelState || createStatus) {
          await db.patchOrder(previous.id, (latest) => {
            // Preserve confirmed fills across stale responses. An independent
            // cancellation acknowledgement can arrive with an older snapshot.
            const stale = getStaleTwapReason(
              latest.lastState,
              indexed?.lastState,
            );
            const patch: Partial<ISwapTwapLocalOrder> =
              indexed && !stale
                ? {
                    ...indexed,
                    swapOrderId: latest.swapOrderId ?? indexed.swapOrderId,
                    manualCancel:
                      latest.manualCancel === true ||
                      indexed.manualCancel === true,
                    // A list item without a placed time must not erase ours.
                    createdAt: indexed.createdAt || latest.createdAt,
                    twapSalt: latest.twapSalt || indexed.twapSalt,
                    twapStaticInput:
                      latest.twapStaticInput || indexed.twapStaticInput,
                    cowEventId:
                      indexed.cowEventId ??
                      normalizeSwapTwapCowEventId(latest.cowEventId) ??
                      normalizeSwapTwapCowEventId(latest.lastState?.cowEventId),
                    createTxId: latest.createTxId || indexed.createTxId,
                    everActiveOnChain:
                      latest.everActiveOnChain || indexed.everActiveOnChain,
                  }
                : {};
            const cached = latest.lastState;
            const summary = patch.lastState;
            if (
              summary &&
              !summary.parts.length &&
              cached?.parts.length &&
              cached.status === summary.status &&
              cached.filledParts === summary.filledParts &&
              cached.numberOfParts === summary.numberOfParts &&
              cached.executedSellAmount === summary.executedSellAmount &&
              cached.executedBuyAmount === summary.executedBuyAmount &&
              (summary.skippedParts === undefined ||
                summary.skippedParts === getSwapTwapSkippedParts(cached)) &&
              (!summary.fundingWindows ||
                !cached.fundingWindows ||
                isEqual(summary.fundingWindows, cached.fundingWindows))
            ) {
              patch.lastState = { ...summary, parts: cached.parts };
            }
            if (indexed && stale) {
              if (indexed.manualCancel) patch.manualCancel = true;
              if (!latest.swapOrderId && indexed.swapOrderId)
                patch.swapOrderId = indexed.swapOrderId;
              if (!latest.twapSupportUrl && indexed.twapSupportUrl)
                patch.twapSupportUrl = indexed.twapSupportUrl;
            }
            // Settlement and fills can be indexed in either order. Keep the
            // terminal status even when the more complete fill data is open.
            const fills = stale ? latest.lastState : indexed?.lastState;
            const other = stale ? indexed?.lastState : latest.lastState;
            if (
              indexed &&
              fills &&
              other &&
              !isSwapTwapOrderEnded(fills.status) &&
              isSwapTwapOrderEnded(other.status)
            ) {
              patch.lastState = mergeTwapSettlement(fills, other);
            }
            if (
              latest.cancelTxId === previous.cancelTxId &&
              !latest.manualCancel
            ) {
              if (cancelState === ESwapTxHistoryStatus.SUCCESS)
                patch.manualCancel = true;
              // A lagging skip count protects the cached parts, but cannot
              // invalidate a definitive failure for this cancellation hash.
              if (
                cancelState === ESwapTxHistoryStatus.FAILED &&
                indexed &&
                (!stale || stale === 'skips')
              )
                patch.cancelTxId = undefined;
            }
            if (
              createStatus &&
              latest.createTxId === previous.createTxId &&
              !latest.everActiveOnChain &&
              latest.createTxStatus === ESwapTxHistoryStatus.PENDING
            ) {
              patch.createTxStatus = createStatus;
            }
            return patch;
          });
        }
      }
    }
    if (list.status === 'rejected') throw list.reason;
    if (detailId && !remote.has(detailId)) {
      throw new OneKeyLocalError('Unverified TWAP order detail');
    }
    const known = new Set(targets.map((order) => order.id));
    for (const order of remote.values()) {
      if (!known.has(order.id))
        await db.upsertOrder(order, { onlyIfMissing: true });
    }
    // Reconcile CoW-listed orders with local metadata; keep non-indexed local
    // rows in SimpleDB for credentials/recovery without listing ghost orders (OK-70580).
    for (const order of await this.getTwapOrders(scope)) {
      if (
        detailId
          ? true
          : remote.has(order.id) ||
            (listedIds.has(order.id) && Boolean(order.lastState))
      ) {
        remote.set(order.id, order);
      }
    }
    return Array.from(remote.values()).toSorted(
      (a, b) => b.createdAt - a.createdAt,
    );
  }

  @backgroundMethod()
  async fetchLimitMarketPrice(params: {
    fromToken: ISwapTokenBase;
    toToken: ISwapTokenBase;
  }) {
    const client = await this.getClient(EServiceEndpointEnum.Utility);
    const fromTokenFetchPromise = client.get<{ data: IMarketTokenDetailData }>(
      `/utility/v2/market/token/detail`,
      {
        params: {
          tokenAddress: params.fromToken.contractAddress,
          networkId: params.fromToken.networkId,
        },
      },
    );
    const toTokenFetchPromise = client.get<{ data: IMarketTokenDetailData }>(
      `/utility/v2/market/token/detail`,
      {
        params: {
          tokenAddress: params.toToken.contractAddress,
          networkId: params.toToken.networkId,
        },
      },
    );
    try {
      const [{ data: fromTokenRes }, { data: toTokenRes }] = await Promise.all([
        fromTokenFetchPromise,
        toTokenFetchPromise,
      ]);
      return {
        fromTokenPrice: fromTokenRes.data?.token?.price,
        toTokenPrice: toTokenRes.data?.token?.price,
      };
    } catch (error) {
      console.error(error);
      return {
        fromTokenPrice: '',
        toTokenPrice: '',
      };
    }
  }

  @backgroundMethod()
  async fetchSpeedSwapConfig(params: { networkId: string }) {
    const defaultConfig: ISpeedSwapConfig = {
      provider: '',
      speedConfig: {
        slippage: 0.5,
        spenderAddress: '',
        defaultTokens: [],
        defaultLimitTokens: [],
        swapMevNetConfig: mevSwapNetworks,
      },
      supportSpeedSwap: false,
      onlySupportCrossChain: false,
      onlySupportSingleChain: false,
      speedDefaultSelectToken: swapDefaultSetTokens['evm--1'].toToken,
      unavailable: true,
    };
    try {
      const client = await this.getClient(EServiceEndpointEnum.Swap);
      const res = await client.get<{ data: ISpeedSwapConfig }>(
        `/swap/v1/speed-config`,
        {
          params: { networkId: params.networkId },
        },
      );
      return res?.data?.data || defaultConfig;
    } catch (error) {
      console.error(error);
      return defaultConfig;
    }
  }

  // Short-lived memo so many concurrent subscribers (status badges, the
  // trading-hours panel) share one request instead of each polling the API.
  private fetchCheckUSMarketStatusMemo = memoizee(
    async (): Promise<IFetchUSMarketStatusResult> => {
      const unavailableStatus: IFetchUSMarketStatusResult = {
        open: false,
        session: 'CLOSED',
        reason: 'market-status-unavailable',
        unavailable: true,
      };
      try {
        const client = await this.getClient(EServiceEndpointEnum.Swap);
        const { data } = await client.get<
          IFetchResponse<IFetchUSMarketStatusResult>
        >('/swap/v1/check/us-market-status');
        return data?.data ?? unavailableStatus;
      } catch (error) {
        console.error(error);
        return unavailableStatus;
      }
    },
    {
      promise: true,
      maxAge: timerUtils.getTimeDurationMs({ seconds: 20 }),
    },
  );

  @backgroundMethod()
  async fetchCheckUSMarketStatus(): Promise<IFetchUSMarketStatusResult> {
    return this.fetchCheckUSMarketStatusMemo();
  }

  @backgroundMethod()
  async fetchSwapTips() {
    try {
      const client = await this.getClient(EServiceEndpointEnum.Utility);
      const { data } = await client.get<{ data: ISwapTips }>(
        '/utility/v1/swap-tips',
      );
      return data?.data;
    } catch (e) {
      console.error(e);
      return undefined;
    }
  }

  @backgroundMethod()
  async fetchSwapConfigs() {
    try {
      const client = await this.getClient(EServiceEndpointEnum.Swap);
      const { data } = await client.get<{
        data: {
          swapMevNetConfig: string[];
        };
      }>('/swap/v1/swap-config');
      return data?.data;
    } catch (e) {
      console.error(e);
      return {
        swapMevNetConfig: null,
      };
    }
  }

  @backgroundMethod()
  async fetchPerpDepositQuote(params: {
    fromNetworkId: string;
    fromTokenAmount: string;
    fromTokenAddress: string;
    userAddress: string;
    receivingAddress: string;
    accountId?: string;
  }) {
    try {
      await this.cancelFetchPerpDepositQuote();
      const { accountId } = params;
      let headers = await getRequestHeaders();
      this._perpDepositQuoteController = new AbortController();
      const walletType =
        await this.backgroundApi.serviceAccountProfile._getRequestWalletType({
          accountId,
        });
      headers = {
        ...headers,
        ...(accountId
          ? {
              'X-OneKey-Wallet-Type': walletType,
            }
          : {}),
      };
      const fetchParams = {
        fromNetworkId: params.fromNetworkId,
        fromTokenAmount: params.fromTokenAmount,
        fromTokenAddress: params.fromTokenAddress,
        userAddress: params.userAddress,
        receivingAddress: params.receivingAddress,
        tradeSource: ESwapTradeSource.PERPS,
      };
      const client = await this.getClient(EServiceEndpointEnum.Swap);
      const { data } = await client.post<{ data: IPerpDepositQuoteResponse }>(
        '/swap/v1/perp-deposit-quote',
        fetchParams,
        {
          headers,
          signal: this._perpDepositQuoteController.signal,
        },
      );
      return data?.data;
    } catch (e) {
      if (axios.isCancel(e)) {
        throw new OneKeyError({
          message: 'perp deposit quote cancel',
          autoToast: false,
          data: {
            cause: ESwapFetchCancelCause.SWAP_PERP_DEPOSIT_QUOTE_CANCEL,
          },
        });
      }
      throw e;
    }
  }

  @backgroundMethod()
  async fetchPerpDepositOrderStatus(params: {
    networkId: string;
    txId: string;
    isArbUSDCToken: boolean;
    toPerpDepositTokenAddress?: string;
    receivingAddress: string;
    orderId?: string;
  }) {
    try {
      const client = await this.getClient(EServiceEndpointEnum.Swap);

      const { data } = await client.get<
        IFetchResponse<IFetchSwapTxHistoryStatusResponse>
      >('/swap/v1/perp-deposit-order-status', {
        params: buildPerpDepositOrderStatusRequestParams(params),
      });
      if (data?.data) {
        const now = Date.now();
        const perpDepositOrder = await perpsDepositOrderAtom.get();
        const findTxidOrder = perpDepositOrder.orders.find(
          (item) => item.fromTxId === params.txId,
        );
        if (findTxidOrder) {
          const filteredPerpDepositOrder = perpDepositOrder.orders.filter(
            (item) => item.fromTxId !== params.txId,
          );
          if (data?.data.state === ESwapTxHistoryStatus.SUCCESS) {
            const successOrder = {
              ...findTxidOrder,
              status: ESwapTxHistoryStatus.SUCCESS,
              time: now,
              keepForHistoryConfirmation: true,
            };
            if (!params.isArbUSDCToken) {
              successOrder.toTxId = data?.data.swapOrderHash?.toTxHash;
            }
            void this.backgroundApi.serviceApp.showToast({
              method: 'success',
              title: appLocale.intl.formatMessage({
                id: ETranslations.perp_deposit_success_title,
              }),
              message: appLocale.intl.formatMessage(
                {
                  id: ETranslations.perp_deposit_success_msg,
                },
                {
                  num: findTxidOrder.amount,
                  token: USDC_TOKEN_INFO.symbol,
                },
              ),
            });
            await perpsDepositOrderAtom.set((prev) => ({
              ...prev,
              orders: prunePerpsDepositHistoryConfirmationMarkers(
                [...filteredPerpDepositOrder, successOrder],
                now,
              ),
            }));
          } else if (
            data?.data.state === ESwapTxHistoryStatus.FAILED ||
            data?.data.state === ESwapTxHistoryStatus.CANCELED ||
            data?.data.state === ESwapTxHistoryStatus.CANCELING ||
            data?.data.state === ESwapTxHistoryStatus.REFUNDED ||
            data?.data.state === ESwapTxHistoryStatus.PARTIALLY_FILLED
          ) {
            findTxidOrder.status = ESwapTxHistoryStatus.FAILED;
            void this.backgroundApi.serviceApp.showToast({
              method: 'error',
              title: appLocale.intl.formatMessage({
                id: ETranslations.perp_deposit_fail_title,
              }),
              message: appLocale.intl.formatMessage(
                {
                  id: ETranslations.perp_deposit_fail_msg,
                },
                {
                  num: findTxidOrder.amount,
                  token: USDC_TOKEN_INFO.symbol,
                },
              ),
            });
            await perpsDepositOrderAtom.set((prev) => ({
              ...prev,
              orders: prunePerpsDepositHistoryConfirmationMarkers(
                filteredPerpDepositOrder,
                now,
              ),
            }));
          }
        }
      }
    } catch (e) {
      console.error(e);
    }
  }

  // The step and the kind of the error only, nothing about the deposit.
  private logPerpDepositError(step: 'note' | 'order', error: unknown) {
    defaultLogger.app.error.log(
      `[perp-deposit] step=${step} outcome=failed error=${
        error instanceof Error ? error.name : typeof error
      }`,
    );
  }

  // Runs the sending of a Perps deposit. Its form can be closed before it ends,
  // so what keeps a second deposit from being started meanwhile, and what is
  // left of this one afterwards, is kept here.
  async withPerpDeposit<T extends { txid: string }>({
    deposit,
    pageSignal,
    submit,
  }: {
    deposit: IPerpsDepositInfo;
    // Aborted when the confirm page is left. Not set without a confirm page.
    pageSignal?: AbortSignal;
    submit: () => Promise<T>;
  }): Promise<T> {
    // A write that fails must not stop a deposit, nor report a sent one as
    // failed.
    const updateSending = (
      update: (prev: IPerpsDepositSending[]) => IPerpsDepositSending[],
    ) =>
      perpsDepositSendingAtom
        .set(update)
        .catch((e) => this.logPerpDepositError('note', e));
    const ports = this.backgroundApi.bridgeExtBg?.ports ?? {};
    const windowPortIds = Object.keys(ports).filter(
      (portId) => ports[portId].name === EXT_UI_TO_BG_PORT_NAME,
    );
    const id = generateUUID();
    const receiverAddress = deposit.receiverAddress.toLowerCase();
    // The forms of the account are locked meanwhile, but not a confirm page that
    // is already open in another extension window.
    let isOtherInFlight = false;
    await updateSending((prev) => {
      isOtherInFlight = prev.some(
        (item) =>
          item.receiverAddress === receiverAddress &&
          Math.abs(Date.now() - item.startedAt) <
            PERPS_DEPOSIT_IN_FLIGHT_LIMIT_MS,
      );
      return isOtherInFlight
        ? prev
        : [...prev, { id, receiverAddress, startedAt: Date.now() }];
    });
    if (isOtherInFlight) {
      throw new OneKeyLocalError({
        message: appLocale.intl.formatMessage({
          id: ETranslations.perp_unifold_deposit_processing__title,
        }),
        autoToast: true,
      });
    }
    try {
      const result = await submit();
      // A closed extension window takes its confirm page with it unnoticed.
      const isWindowClosed = windowPortIds.some((portId) => !ports[portId]);
      await this.followPerpDeposit({
        deposit,
        txId: result.txid,
        pageSignal: isWindowClosed ? undefined : pageSignal,
      });
      return result;
    } finally {
      await updateSending((prev) => prev.filter((item) => item.id !== id));
    }
  }

  // Says that a deposit was sent when no confirm page does, and adds its order.
  // Never throws: the deposit is on its way.
  async followPerpDeposit({
    deposit,
    txId,
    pageSignal,
  }: {
    deposit: IPerpsDepositInfo;
    txId: string;
    pageSignal?: AbortSignal;
  }) {
    try {
      const { orders } = await perpsDepositOrderAtom.get();
      if (orders.some((item) => item.fromTxId === txId)) {
        return;
      }
      const showSentToast = () => {
        void this.backgroundApi.serviceApp.showToast({
          method: 'success',
          title: appLocale.intl.formatMessage({
            id: ETranslations.feedback_transaction_submitted,
          }),
          message: appLocale.intl.formatMessage(
            {
              id: ETranslations.perp_toast_deposit_success_eta_one_minute__msg,
            },
            {
              amount: new BigNumber(deposit.fromAmount).toFixed(),
              token: deposit.token.symbol,
            },
          ),
          // Toasts without an id are told apart by their title.
          toastId: txId,
        });
      };
      if (pageSignal && !pageSignal.aborted) {
        // The page can still be left before it gets to say it.
        pageSignal.addEventListener('abort', showSentToast, { once: true });
      } else {
        showSentToast();
      }
      const order: IPerpsDepositOrderAtom = {
        ...omit(deposit, ['receiverAddress', 'fromAmount']),
        fromTxId: txId,
        status: ESwapTxHistoryStatus.PENDING,
        time: Date.now(),
      };
      await perpsDepositOrderAtom.set((prev) => ({
        ...prev,
        orders: [...prev.orders, order],
      }));
      void this.perpDepositOrderFetchLoop(order);
    } catch (e) {
      this.logPerpDepositError('order', e);
    }
  }

  @backgroundMethod()
  async perpDepositOrderFetchLoop(params: {
    accountId?: string | null;
    indexedAccountId?: string | null;
  }) {
    if (this.perpDepositOrderFetchLoopInterval) {
      clearTimeout(this.perpDepositOrderFetchLoopInterval);
      this.perpDepositOrderFetchLoopInterval = null;
    }
    const { accountId, indexedAccountId } = params;
    const perpDepositOrder = await perpsDepositOrderAtom.get();
    const now = Date.now();
    const prunedPerpDepositOrders = prunePerpsDepositHistoryConfirmationMarkers(
      perpDepositOrder.orders,
      now,
    );
    if (prunedPerpDepositOrders.length !== perpDepositOrder.orders.length) {
      await perpsDepositOrderAtom.set((prev) => ({
        ...prev,
        orders: prunePerpsDepositHistoryConfirmationMarkers(prev.orders, now),
      }));
    }
    const filteredPerpDepositOrder = prunedPerpDepositOrders.filter((item) => {
      return (
        ((!item.accountId && !accountId) || item.accountId === accountId) &&
        ((!item.indexedAccountId && !indexedAccountId) ||
          item.indexedAccountId === indexedAccountId) &&
        item.status === ESwapTxHistoryStatus.PENDING
      );
    });
    if (filteredPerpDepositOrder.length > 0) {
      const receivingAddressInfo =
        await this.backgroundApi.serviceAccount.getNetworkAccount({
          accountId: indexedAccountId ? undefined : (accountId ?? ''),
          indexedAccountId: indexedAccountId ?? '',
          networkId: PERPS_NETWORK_ID,
          deriveType: 'default',
        });
      await Promise.all(
        filteredPerpDepositOrder.map((item) => {
          // Self-heal legacy orders persisted with a wrong isArbUSDCOrder=false:
          // if the order's from-token is Arb USDC, the tx is a direct deposit
          // (no swap order on the server), so the status must be queried with
          // isArbUSDCToken=true, otherwise it stays pending forever.
          const isArbUSDCToken =
            item.isArbUSDCOrder ||
            equalTokenNoCaseSensitive({
              token1: item.token,
              token2: {
                networkId: PERPS_NETWORK_ID,
                contractAddress: USDC_TOKEN_INFO.address,
              },
            });
          return this.fetchPerpDepositOrderStatus({
            networkId: item.token.networkId,
            txId: item.fromTxId,
            isArbUSDCToken,
            toPerpDepositTokenAddress: HYPERLIQUID_DEPOSIT_ADDRESS,
            receivingAddress: receivingAddressInfo.addressDetail.address,
            orderId: item.orderId,
          });
        }),
      );
      this.perpDepositOrderFetchLoopInterval = setTimeout(() => {
        void this.perpDepositOrderFetchLoop(params);
      }, this.perpDepositOrderFetchLoopIntervalTimeout);
    }
  }

  @backgroundMethod()
  async fetchPopularTrading(
    params: { limit?: number; saveToLocal?: boolean } | undefined,
  ) {
    try {
      const client = await this.getClient(EServiceEndpointEnum.Swap);
      const { data } = await client.get<IFetchResponse<IPopularTrading[]>>(
        '/swap/v1/popular/tokens',
      );

      let result = data?.data ?? [];

      if (params?.limit) {
        result = result.slice(0, params.limit);
      }
      if (params?.saveToLocal) {
        void this.updateLocalPopularTrading(result);
      }
      return result;
    } catch (e) {
      console.error(e);
      return [];
    }
  }

  @backgroundMethod()
  async updateLocalPopularTrading(popularTrading: IPopularTrading[]) {
    await this.backgroundApi.simpleDb.swapConfigs.updatePopularTrading(
      popularTrading,
    );
  }

  @backgroundMethod()
  async getLocalPopularTrading() {
    return this.backgroundApi.simpleDb.swapConfigs.getPopularTrading();
  }
}
