import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';
import axios from 'axios';
import BigNumber from 'bignumber.js';
import { omit } from 'lodash';
import uuid from 'react-native-uuid';

import { isTaprootAddress } from '@onekeyhq/core/src/chains/btc/sdkBtc';
import type { IAxiosResponse } from '@onekeyhq/shared/src/appApiClient/appApiClient';
import {
  backgroundClass,
  backgroundMethod,
  toastIfError,
} from '@onekeyhq/shared/src/background/backgroundDecorators';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import {
  EtherFiLiquidReferContract,
  EthereumSUSDe,
  EthereumWETH,
} from '@onekeyhq/shared/src/consts/addresses';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { OneKeyServerApiError } from '@onekeyhq/shared/src/errors/errors/baseErrors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import {
  isBorrowReservesPayloadUsable,
  parseBorrowMarketsResponse,
  parseBorrowReservesPayload,
} from '@onekeyhq/shared/src/utils/borrowMarketsResponse';
import {
  LRUCache,
  memoizee,
  shareAsyncRead,
} from '@onekeyhq/shared/src/utils/cacheUtils';
import type { ISharedAsyncRead } from '@onekeyhq/shared/src/utils/cacheUtils';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import {
  PROMISE_CONCURRENCY_LIMIT,
  promiseAllSettledEnhanced,
} from '@onekeyhq/shared/src/utils/promiseUtils';
import stringUtils from '@onekeyhq/shared/src/utils/stringUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import type { INetworkAccount } from '@onekeyhq/shared/types/account';
import type {
  EAvailableAssetsTypeEnum,
  EEarnProviderEnum,
  IEarnAvailableAssetV2,
  IEarnBannerTheme,
  IEarnPageBannerListItem,
  ISupportedSymbol,
} from '@onekeyhq/shared/types/earn';
import { parseBorrowRewardsBatch } from '@onekeyhq/shared/types/earn/borrowRewardsBatch';
import {
  parseEarnCatalog,
  parseEarnHoldings,
} from '@onekeyhq/shared/types/earn/desktopCatalog';
import type {
  IEarnCatalog,
  IEarnCatalogOffer,
  IEarnHoldingResponse,
} from '@onekeyhq/shared/types/earn/desktopCatalog';
import { getEarnNetworkIds } from '@onekeyhq/shared/types/earn/earnProvider.constants';
import { EARN_FUNDING_MAX_REPLACEMENTS } from '@onekeyhq/shared/types/earn/funding';
import type {
  IEarnFundingChange,
  IEarnFundingReplaceTx,
} from '@onekeyhq/shared/types/earn/funding';
import { parseEarnLoanPairs } from '@onekeyhq/shared/types/earn/loanPairs';
import type {
  IEarnLoanPairs,
  IEarnLoanPairsParams,
} from '@onekeyhq/shared/types/earn/loanPairs';
import type {
  IEarnEarningsRequest,
  IEarnEarningsResponse,
  IEarnPositionKey,
} from '@onekeyhq/shared/types/earn/portfolioEarnings';
import type { IEarnPortfolioPositionsResponse } from '@onekeyhq/shared/types/earn/portfolioPositions';
import { EServiceEndpointEnum } from '@onekeyhq/shared/types/endpoint';
import type {
  IAccountHistoryTx,
  IChangedPendingTxInfo,
} from '@onekeyhq/shared/types/history';
import type { IEarnClientFeature } from '@onekeyhq/shared/types/setting';
import type {
  EBorrowActionsEnum,
  ECheckAmountActionType,
  EInternalDappEnum,
  EInternalStakingAction,
  IAllowanceOverview,
  IApyHistoryResponse,
  IAvailableAsset,
  IBabylonPortfolioItem,
  IBorrowApyHistoryItem,
  IBorrowAssetsList,
  IBorrowFaqList,
  IBorrowHistory,
  IBorrowMarketItem,
  IBorrowReserveItem,
  IBorrowReserveRequestParams,
  IBuildPermit2ApproveSignDataParams,
  IBuildRegisterSignMessageParams,
  ICheckAmountAlert,
  IClaimRecordParams,
  IClaimableListResponse,
  IEarnAccountResponse,
  IEarnAccountToken,
  IEarnAccountTokenResponse,
  IEarnAirdropInvestmentItemV2,
  IEarnApyHistoryForRange,
  IEarnApyHistoryRange,
  IEarnAssetsList,
  IEarnBabylonTrackingItem,
  IEarnEstimateAction,
  IEarnEstimateFeeResp,
  IEarnFAQList,
  IEarnInvestmentItem,
  IEarnInvestmentItemV2,
  IEarnManagePageResponse,
  IEarnPermit2ApproveSignData,
  IEarnRegisterSignMessageResponse,
  IEarnRewardsPortfolioResponse,
  IEarnRewardsPortfolioStage,
  IEarnServerClaimRequest,
  IEarnServerClaimRequestResult,
  IEarnServerClaimSubmission,
  IEarnServerOrderDetail,
  IEarnServerOrderWaitResult,
  IEarnSponsorAction,
  IEarnSponsorEligibility,
  IEarnStakeType,
  IEarnSummary,
  IEarnSummaryV2,
  IEarnUnbondingDelegationList,
  IEarnVerifyRegisterSignMessageResponse,
  IEarnWithdrawType,
  IEarnWithdrawWay,
  IGetPortfolioParams,
  IRecommendAsset,
  IStakeBaseParams,
  IStakeBlockRegionResponse,
  IStakeClaimBaseParams,
  IStakeEarnDetail,
  IStakeHistoriesResponse,
  IStakeHistoryParams,
  IStakeProtocolDetails,
  IStakeProtocolListItem,
  IStakeTag,
  IStakeTransactionConfirmation,
  IStakeTx,
  IStakeTxResponse,
  IUnderlyingApyHistoryResponse,
  IUnstakePushParams,
  IVerifyRegisterSignMessageParams,
  IWithdrawBaseParams,
} from '@onekeyhq/shared/types/staking';
import {
  EApproveType,
  EStakeProtocolGroupEnum,
} from '@onekeyhq/shared/types/staking';
import { EDecodedTxStatus, EReplaceTxType } from '@onekeyhq/shared/types/tx';

import { createLazyServiceProxy } from '../apis/lazyServiceProxy';
import simpleDb from '../dbs/simple/simpleDb';
import {
  devSettingsPersistAtom,
  getDevSettingsForceEarnClientFeatures,
  settingsPersistAtom,
} from '../states/jotai/atoms';
import { vaultFactory } from '../vaults/factory';
import { pendleFlowConfig } from '../vaults/impls/evm/settings';

import ServiceBase from './ServiceBase';
import {
  getEarnSponsorEligibilityMaxAgeMs,
  parseEarnSponsorEligibility,
  withParsedEarnSponsor,
} from './utils/earnSponsorUtils';
import { pollSolTxFinalization } from './utils/pollSolTxFinalization';
import {
  EARN_EARNINGS_MAX_ACCOUNTS,
  EARN_EARNINGS_MAX_POSITIONS,
  EARN_EARNINGS_MIN_INTERVAL_MS,
  isEarnMsTimestamp,
  isEarnServerErrorRateLimited,
  isEarnServerErrorRejected,
  isEarnServerErrorUnserved,
  parseEarnEarningsResponse,
  readEarnServerError,
} from './utils/portfolioEarningsValidate';
import {
  getUSDaiAssetsForShares,
  verifyUSDaiTransaction,
} from './utils/usdAiTransaction';

import type { ISimpleDBAppStatus } from '../dbs/simple/entity/SimpleDbEntityAppStatus';
import type {
  IAddEarnOrderParams,
  IEarnOrderItem,
} from '../dbs/simple/entity/SimpleDbEntityEarnOrders';
import type { IAccountDeriveTypes } from '../vaults/types';

type IProtocolDetailsParams = {
  accountId?: string;
  indexedAccountId?: string;
  expectedAccountAddress?: string;
  // A holding may be visible only in its owner's catalog even when reading public detail.
  accountForValidationOnly?: boolean;
  networkId: string;
  symbol: string;
  provider: string;
  vault?: string;
};

interface ICheckAmountResponse {
  code: number;
  message: string;
  data?: {
    alerts?: ICheckAmountAlert[];
  };
}

interface IRecommendResponse {
  code: string;
  message?: string;
  data: { tokens: IEarnAccountToken[] };
}

interface IRecommendV2Response {
  code: string;
  message?: string;
  data: { tokens: IRecommendAsset[] };
}

interface IAvailableAssetsResponse {
  code: string;
  message?: string;
  data: { assets: IAvailableAsset[] };
}

interface IAvailableAssetsResponseV2 {
  code: string;
  message?: string;
  data: {
    assets: IEarnAvailableAssetV2[];
  };
}

interface IEarnBatchInvestmentDetailError {
  vault: string;
  symbol: string;
  errorCode: string;
}

interface IEarnBatchInvestmentDetailResponse {
  items: IEarnInvestmentItemV2[];
  errors: IEarnBatchInvestmentDetailError[];
}

const loadBorrowActionServiceUtils = () =>
  import('./utils/borrowActionServiceUtils');

// Earn server error code for "this account has nothing to claim for the
// requested identity" (EEarnError.NoClaimableAmount).
const EARN_ERROR_NO_CLAIMABLE_AMOUNT = 70_813;

// EEarnError codes that explicitly reject the conversion. A busy order
// (70906) or a changed claim allocation (70018) may still settle separately.
const CLAIM_CONVERSION_REJECTIONS = new Set([
  70_008, // MinAmountLimit
  70_022, // InsufficientTokenAllowanceError
  70_028, // InsufficientBalance
  70_902, // UnitasPausedError
  70_903, // UnitasRedeemLimitExceededError
  70_905, // UnitasOrderFailedError
]);

type IEarnPortfolioEarningsScope = {
  accountId: string;
  networkId: string;
  indexedAccountId?: string;
  /** what X-Onekey-Request-Currency sends, and the response must echo */
  currency: string;
  networkIds?: string[];
  positions?: IEarnPositionKey[];
};

type IEarnPortfolioEarningsEntry = {
  response?: IEarnEarningsResponse;
  /** the request the response came from: an older one never replaces it */
  responseSeq: number;
  /** ms; when the last request started */
  requestedAt: number;
  /** ms; RATE_LIMITED: nothing is asked before it */
  retryAt?: number;
  inFlight?: Promise<IEarnEarningsResponse | undefined>;
  inFlightSeq?: number;
  /** the request in flight asks past the server's cache: a refresh joins it */
  inFlightRefresh?: boolean;
};

type IEarnTimedEntry<T> = {
  value?: T;
  /** ms */
  expiresAt: number;
  inFlight?: Promise<T | undefined>;
};

// The caches of the EARN_CLIENT_FEATURES endpoints keep this many scopes
const EARN_CLIENT_CACHE_MAX_ENTRIES = 20;
// Withdraw ways, and a failed or malformed read of a gated endpoint, are
// asked again after this long
const EARN_GATED_READ_MAX_AGE_MS = 60_000;
const EARN_DISPLAY_NAVIGATION_REUSE_MS = 5000;

// Decimal strings, plain or in scientific notation ("1e-8")
const UNSIGNED_DECIMAL = /^\d+(\.\d+)?(e[-+]?\d+)?$/i;
const SIGNED_DECIMAL = /^-?\d+(\.\d+)?(e[-+]?\d+)?$/i;
const WITHDRAW_WAY_TYPES: Array<IEarnWithdrawWay['withdrawType']> = [
  'instant',
  'queued',
];

function setBoundedEntry<T>(cache: Map<string, T>, key: string, entry: T) {
  cache.delete(key);
  cache.set(key, entry);
  if (cache.size > EARN_CLIENT_CACHE_MAX_ENTRIES) {
    const oldest = cache.keys().next();
    if (!oldest.done) {
      cache.delete(oldest.value);
    }
  }
}

function isUnknownRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isAbsentValue(value: unknown): value is null | undefined {
  return value === undefined || value === null;
}

// A decimal string that is a finite number ("1e999" is not)
function isDecimalString(value: unknown, pattern: RegExp): value is string {
  return (
    typeof value === 'string' &&
    pattern.test(value) &&
    Number.isFinite(Number(value))
  );
}

// 0-1, as a decimal string
function isFractionString(value: unknown): value is string {
  return isDecimalString(value, UNSIGNED_DECIMAL) && Number(value) <= 1;
}

function normalizeEarnAddress(networkId: string, address: string) {
  return networkUtils.isEvmNetwork({ networkId })
    ? address.toLowerCase()
    : address;
}

function toEarnBatchAccounts(
  resolved: { networkId: string; accountAddress: string }[],
) {
  const unique = new Map<string, { impl: string; accountAddress: string }>();
  for (const account of resolved) {
    const impl = networkUtils.getNetworkImpl({
      networkId: account.networkId,
    });
    const accountAddress = normalizeEarnAddress(
      account.networkId,
      account.accountAddress,
    );
    unique.set(`${impl}:${accountAddress}`, { impl, accountAddress });
  }
  return [...unique.values()];
}

function catalogVaultKey(
  endpoint: string,
  route: {
    provider: string;
    networkId: string;
    symbol: string;
    vault?: string;
  },
) {
  return stringUtils.stableStringify([
    endpoint,
    route.networkId,
    route.provider.toLowerCase(),
    route.symbol,
    normalizeEarnAddress(route.networkId, route.vault ?? ''),
  ]);
}

// Known fields only (the server rejects unknown ones), EVM addresses and the
// provider lowercased, each key once, in a stable order for the cache key
function normalizeEarnPositionKeys(
  positions: IEarnPositionKey[],
): IEarnPositionKey[] {
  const keys = new Map<string, IEarnPositionKey>();
  for (const position of positions) {
    const { networkId, vault, reserveAddress, category } = position;
    const key: IEarnPositionKey = {
      networkId,
      accountAddress: normalizeEarnAddress(networkId, position.accountAddress),
      provider: position.provider.toLowerCase(),
      symbol: position.symbol,
      ...(vault ? { vault: normalizeEarnAddress(networkId, vault) } : {}),
      ...(reserveAddress
        ? { reserveAddress: normalizeEarnAddress(networkId, reserveAddress) }
        : {}),
      ...(category ? { category } : {}),
    };
    keys.set(stringUtils.stableStringify(key), key);
  }
  return Array.from(keys.entries())
    .toSorted(([a], [b]) => (a < b ? -1 : 1))
    .map(([, key]) => key);
}

// One way of B17's list, or undefined when it does not parse
function parseEarnWithdrawWay(way: unknown): IEarnWithdrawWay | undefined {
  if (!isUnknownRecord(way)) {
    return undefined;
  }
  const { feeRate, waitSeconds, availableLiquidity, disabled, reason } = way;
  const withdrawType = WITHDRAW_WAY_TYPES.find(
    (type) => type === way.withdrawType,
  );
  if (
    !withdrawType ||
    !(isAbsentValue(feeRate) || isFractionString(feeRate)) ||
    !(
      isAbsentValue(waitSeconds) ||
      (typeof waitSeconds === 'number' &&
        Number.isFinite(waitSeconds) &&
        waitSeconds >= 0)
    ) ||
    !(
      isAbsentValue(availableLiquidity) ||
      isDecimalString(availableLiquidity, UNSIGNED_DECIMAL)
    ) ||
    !(isAbsentValue(disabled) || typeof disabled === 'boolean') ||
    !(isAbsentValue(reason) || typeof reason === 'string')
  ) {
    return undefined;
  }
  return {
    withdrawType,
    ...(typeof feeRate === 'string' ? { feeRate } : {}),
    ...(typeof waitSeconds === 'number' ? { waitSeconds } : {}),
    ...(typeof availableLiquidity === 'string' ? { availableLiquidity } : {}),
    ...(typeof disabled === 'boolean' ? { disabled } : {}),
    ...(typeof reason === 'string' && reason.trim()
      ? { reason: reason.trim() }
      : {}),
  };
}

// GET /earn/v1/withdraw/ways (B17): the ways that parse. A type sent more
// than once is dropped, as neither copy can be told right; none when no way
// is left
function parseEarnWithdrawWays(raw: unknown): IEarnWithdrawWay[] | undefined {
  const ways = isUnknownRecord(raw) ? raw.ways : undefined;
  if (!Array.isArray(ways) || !ways.length) {
    return undefined;
  }
  const kept = ways
    .map(parseEarnWithdrawWay)
    .filter(
      (way): way is IEarnWithdrawWay =>
        way !== undefined &&
        ways.filter(
          (item) =>
            isUnknownRecord(item) && item.withdrawType === way.withdrawType,
        ).length === 1,
    );
  return kept.length ? kept : undefined;
}

function isBorrowLoanPair(value: unknown): boolean {
  if (!isUnknownRecord(value)) {
    return false;
  }
  const { collateralReserveAddress, borrowReserveAddress, netApy, maxLtv } =
    value;
  // A network's own coin is the empty reserve address (Aave's ETH)
  return (
    typeof collateralReserveAddress === 'string' &&
    typeof borrowReserveAddress === 'string' &&
    isDecimalString(netApy, SIGNED_DECIMAL) &&
    isFractionString(maxLtv)
  );
}

// B15's pairs, which the markets schema lets through unchecked: a malformed
// pair is dropped, which leaves it off the list as a pair the server does not
// lend. When every pair sent is malformed the client works Net APY out
// itself, as when none is sent
function withCheckedLoanPairs(market: IBorrowMarketItem): IBorrowMarketItem {
  if (market.loanPairs === undefined) {
    return market;
  }
  const { loanPairs, ...rest } = market;
  if (!Array.isArray(loanPairs)) {
    return rest;
  }
  const pairs = loanPairs.filter(isBorrowLoanPair);
  return pairs.length || !loanPairs.length
    ? { ...rest, loanPairs: pairs }
    : rest;
}

function isEarnTextValue(value: unknown): boolean {
  return (
    isUnknownRecord(value) &&
    typeof value.text === 'string' &&
    (isAbsentValue(value.color) || typeof value.color === 'string') &&
    (isAbsentValue(value.size) || typeof value.size === 'string')
  );
}

function isEarnDetailFact(value: unknown): boolean {
  return (
    isUnknownRecord(value) &&
    typeof value.key === 'string' &&
    value.key !== '' &&
    isEarnTextValue(value.title) &&
    isEarnTextValue(value.value)
  );
}

// B10's fields, which the detail's cast does not check: a blank name leaves
// the page on the route's name, and a malformed fact is dropped; with no fact
// left the page shows the facts it derives
function withCheckedEarnDetailFields(
  detail: IStakeEarnDetail,
): IStakeEarnDetail {
  if (
    !detail ||
    (detail.vaultName === undefined && detail.facts === undefined)
  ) {
    return detail;
  }
  const { vaultName, facts, ...rest } = detail;
  const name = typeof vaultName === 'string' ? vaultName.trim() : '';
  const checkedFacts = Array.isArray(facts)
    ? facts.filter(isEarnDetailFact)
    : [];
  return {
    ...rest,
    ...(name ? { vaultName: name } : {}),
    ...(checkedFacts.length ? { facts: checkedFacts } : {}),
  };
}

type IEarnFundingOrderRepair =
  | 'skipped'
  | 'existing'
  | 'local'
  | 'conflict'
  | 'reported';

@backgroundClass()
class ServiceStaking extends ServiceBase {
  private readonly earnOrderRecordAttempts = new Map<
    string,
    {
      identity: string;
      state: 'pending' | 'retryable' | 'sent' | 'reconciling';
      guardHistory: boolean;
      order?: IAddEarnOrderParams;
      deferredTx?: IChangedPendingTxInfo;
    }
  >();

  private readonly earnFunding = createLazyServiceProxy({
    serviceName: 'simpleDb@earnFunding',
    loader: () =>
      import('../dbs/simple/entity/SimpleDbEntityEarnFunding').then(
        ({ SimpleDbEntityEarnFunding }) => new SimpleDbEntityEarnFunding(),
      ),
  });

  // EARN_CLIENT_FEATURES whose endpoint this backend does not serve (404 and
  // its kin): off until the app restarts
  private readonly earnClientFeaturesOff = new Set<IEarnClientFeature>();

  // Total earned per scope (getPortfolioEarnings), in memory only
  private readonly portfolioEarnings = new Map<
    string,
    IEarnPortfolioEarningsEntry
  >();

  private portfolioEarningsRequestSeq = 0;

  private readonly sponsorEligibilityReads = new Map<
    string,
    IEarnTimedEntry<IEarnSponsorEligibility>
  >();

  private readonly withdrawWaysReads = new Map<
    string,
    IEarnTimedEntry<IEarnWithdrawWay[]>
  >();

  private notifyEarnFundingChanged(scope: string) {
    appEventBus.emit(EAppEventBusNames.EarnFundingChanged, { scope });
    if (
      platformEnv.isWeb &&
      typeof globalThis.BroadcastChannel === 'function'
    ) {
      try {
        const channel = new BroadcastChannel('onekey-earn-funding-changed');
        channel.postMessage('changed');
        channel.close();
      } catch {
        // A later focus refresh can still read the persisted state.
      }
    }
  }

  private _abortControllersByRequestId: Record<string, Set<AbortController>> =
    {};

  private _registerAbortController(params: {
    requestId?: string;
    controller: AbortController;
  }) {
    const { requestId, controller } = params;
    if (!requestId) {
      return;
    }
    if (!this._abortControllersByRequestId[requestId]) {
      this._abortControllersByRequestId[requestId] = new Set();
    }
    this._abortControllersByRequestId[requestId].add(controller);
  }

  private _unregisterAbortController(params: {
    requestId?: string;
    controller: AbortController;
  }) {
    const { requestId, controller } = params;
    if (!requestId) {
      return;
    }
    const controllers = this._abortControllersByRequestId[requestId];
    if (!controllers) {
      return;
    }
    controllers.delete(controller);
    if (controllers.size === 0) {
      delete this._abortControllersByRequestId[requestId];
    }
  }

  private _createScopedAbortController(params: { requestId?: string }) {
    if (!params.requestId) {
      return undefined;
    }
    const controller = new AbortController();
    this._registerAbortController({
      requestId: params.requestId,
      controller,
    });
    return controller;
  }

  constructor({ backgroundApi }: { backgroundApi: any }) {
    super({ backgroundApi });
  }

  @backgroundMethod()
  async getEarnFunding(scope: string) {
    return this.earnFunding.getFunding(scope);
  }

  /**
   * A transaction sped up or cancelled from History: a submitted funding
   * record waiting on it follows it to the new hash, so its recheck can
   * settle or release it on whichever of them the chain runs (PR-30)
   */
  @backgroundMethod()
  async recordEarnFundingReplacement(change: IEarnFundingReplaceTx) {
    const scopes = await this.earnFunding.recordReplacement(change);
    scopes.forEach((scope) => this.notifyEarnFundingChanged(scope));
    if (scopes.length)
      defaultLogger.staking.page.workflowDiagnostic({
        flow: 'funding',
        step: 'recordReplacement',
        networkId: change.networkId,
        reason: change.cancel ? 'cancel' : 'speedUp',
      });
    return scopes;
  }

  /**
   * Brings History's speed-ups and cancels of a submitted funding
   * transaction into its record, with their shared nonce (PR-30). A record
   * that learned its hash late (recovered after a restart) or missed a
   * History update would otherwise take its original's missing receipt for
   * a send that never ran. `whole` is true only when History holds the
   * transaction and every replacement of it is now on the record: only
   * then may a recheck rule the send out by its nonce.
   */
  @backgroundMethod()
  async syncEarnFundingReplacements(scope: string) {
    const result = await this.syncEarnFundingReplacementChain(scope);
    // The recheck of a recovered deposit: its order is reported once the
    // record knows its replacements
    if (
      result.funding?.status === 'submitted' &&
      result.funding.destinationRecovery?.order
    )
      void this.repairEarnFundingOrder(scope);
    return result;
  }

  private async syncEarnFundingReplacementChain(scope: string) {
    const funding = await this.earnFunding.getFunding(scope);
    if (funding?.status !== 'submitted' || funding.sourceTxFailed)
      return { funding, whole: false };
    const owner = funding.swapRecovery
      ? {
          accountId: funding.swapRecovery.sender.accountId,
          networkId: funding.swapRecovery.sender.networkId,
          accountAddress: funding.swapRecovery.sender.address,
        }
      : funding.destinationRecovery;
    // Speed-up and cancel exist only for EVM transactions
    if (!owner || !networkUtils.isEvmNetwork({ networkId: owner.networkId }))
      return { funding, whole: false };
    const { accountId, networkId, accountAddress } = owner;
    // An external wallet signs with a nonce of its own choosing: the one
    // History holds is OneKey's suggestion, so it never rules a send out
    const isExternal = accountUtils.isExternalAccount({ accountId });
    const xpub = await this.backgroundApi.serviceAccount.getAccountXpub({
      accountId,
      networkId,
    });
    const { localHistory } = this.backgroundApi.simpleDb;
    const params = { networkId, accountAddress, xpub };
    const histories = (
      await Promise.all([
        localHistory.getAccountLocalHistoryPendingTxs(params),
        localHistory.getAccountLocalHistoryConfirmedTxs(params),
      ])
    ).flat();
    const sameTx = (first: string, second: string) =>
      first.toLowerCase() === second.toLowerCase();
    const original = histories.find(
      (item) =>
        item.decodedTx.networkId === networkId &&
        sameTx(item.decodedTx.txid, funding.txId),
    );
    if (!original) return { funding, whole: false };
    const byId = new Map(histories.map((item) => [item.id, item]));
    const chain = [original];
    let last = original;
    while (
      last.replacedNextId &&
      chain.length <= EARN_FUNDING_MAX_REPLACEMENTS
    ) {
      const next = byId.get(last.replacedNextId);
      if (!next || chain.includes(next)) break;
      chain.push(next);
      last = next;
    }
    // Each link builds on the one before it
    for (let index = 1; index < chain.length; index += 1) {
      await this.recordEarnFundingReplacement({
        networkId,
        prevTxId: chain[index - 1].decodedTx.txid,
        nextTxId: chain[index].decodedTx.txid,
        cancel: chain[index].replacedType === EReplaceTxType.Cancel,
      });
    }
    const { nonce } = original.decodedTx;
    if (nonce !== undefined && !isExternal)
      await this.earnFunding.recordNonce(scope, funding.txId, nonce);
    const synced = await this.earnFunding.getFunding(scope);
    const candidates =
      synced?.status === 'submitted'
        ? [synced.txId, ...(synced.replacements ?? []).map(({ txId }) => txId)]
        : [];
    return {
      funding: synced,
      whole:
        !isExternal &&
        // A record whose hash replaced an earlier one does not know that
        // earlier hash, which can still run
        !original.replacedPrevId &&
        !last.replacedNextId &&
        synced?.status === 'submitted' &&
        sameTx(synced.txId, funding.txId) &&
        chain.every((item) =>
          candidates.some((txId) => sameTx(txId, item.decodedTx.txid)),
        ),
    };
  }

  @backgroundMethod()
  async getEarnFundingGroup(group: string) {
    return this.earnFunding.getGroupFunding(group);
  }

  async getExternalEarnSwapAcceptance(params: {
    uuid: string;
    accountId: string;
    networkId: string;
    senderAddress: string;
  }) {
    return this.earnFunding.getExternalSwapAcceptance(params);
  }

  async recordExternalEarnSwapAcceptance(params: {
    uuid: string;
    accountId: string;
    networkId: string;
    senderAddress: string;
    txid: string;
  }) {
    const result = await this.earnFunding.recordExternalSwapAcceptance(params);
    if (result.changedScope) this.notifyEarnFundingChanged(result.changedScope);
    if (!result.recorded) {
      defaultLogger.staking.page.workflowDiagnostic({
        flow: 'funding',
        step: 'recordExternalAcceptance',
        attemptId: params.uuid,
        networkId: params.networkId,
        reason: 'noMatchingClaim',
      });
    }
    return result.recorded;
  }

  @backgroundMethod()
  async recoverEarnSwapFunding(scope: string) {
    const funding = await this.earnFunding.getFunding(scope);
    if (
      (funding?.status !== 'unknown' && funding?.status !== 'submitted') ||
      (funding.status === 'submitted' && funding.sourceTxFailed) ||
      !funding.swapTxUuid ||
      !funding.swapRecovery
    )
      return funding;
    const { sender } = funding.swapRecovery;
    const log = (reason: string) =>
      defaultLogger.staking.page.workflowDiagnostic({
        flow: 'funding',
        step: 'recoverSwap',
        attemptId: funding.swapTxUuid,
        networkId: sender.networkId,
        reason,
      });
    const matchesSender = async () => {
      const current =
        await this.backgroundApi.serviceAccount.getAccountAddressForApi({
          accountId: sender.accountId,
          networkId: sender.networkId,
        });
      if (!current) return false;
      return networkUtils.isEvmNetwork({ networkId: sender.networkId })
        ? current.toLowerCase() === sender.address.toLowerCase()
        : current === sender.address;
    };
    if (!(await matchesSender())) {
      log('payerChanged');
      return funding;
    }
    const fact =
      await this.backgroundApi.serviceSend.resolveBroadcastAcceptanceFactByUuid(
        {
          uuid: funding.swapTxUuid,
          accountId: sender.accountId,
          networkId: sender.networkId,
          expectedAccountAddress: sender.address,
        },
      );
    if (fact.status !== 'accepted' || !(await matchesSender())) {
      log(
        fact.status !== 'accepted' ? 'acceptanceUnavailable' : 'payerChanged',
      );
      return funding;
    }
    const result = await this.earnFunding.recoverSwapFunding(
      scope,
      funding.swapTxUuid,
      fact.txid,
      fact.sourceTxFailed,
    );
    if (result.applied) {
      this.notifyEarnFundingChanged(scope);
    }
    log(result.applied ? 'preexistingBroadcastRecovered' : 'claimUnchanged');
    return result.funding;
  }

  @backgroundMethod()
  async recoverEarnFundingDestination(scope: string) {
    const candidate =
      await this.earnFunding.getDestinationRecoveryCandidate(scope);
    if (!candidate) return this.earnFunding.getFunding(scope);
    const { recovery } = candidate;
    const log = (reason: string) =>
      defaultLogger.staking.page.workflowDiagnostic({
        flow: 'funding',
        step: 'recoverDestination',
        attemptId: recovery.uuid,
        networkId: recovery.networkId,
        reason,
      });
    if (accountUtils.isExternalAccount({ accountId: recovery.accountId }))
      return this.earnFunding.getFunding(scope);
    const matchesAccount = async () => {
      const current =
        await this.backgroundApi.serviceAccount.getAccountAddressForApi({
          accountId: recovery.accountId,
          networkId: recovery.networkId,
        });
      return Boolean(
        current &&
        (networkUtils.isEvmNetwork({ networkId: recovery.networkId })
          ? current.toLowerCase() === recovery.accountAddress.toLowerCase()
          : current === recovery.accountAddress),
      );
    };
    if (!(await matchesAccount())) {
      log('payerChanged');
      return this.earnFunding.getFunding(scope);
    }
    const fact =
      await this.backgroundApi.serviceSend.resolveBroadcastAcceptanceFactByUuid(
        {
          uuid: recovery.uuid,
          accountId: recovery.accountId,
          networkId: recovery.networkId,
          expectedAccountAddress: recovery.accountAddress,
        },
      );
    if (
      fact.status !== 'accepted' ||
      fact.uuid !== recovery.uuid ||
      fact.accountId !== recovery.accountId ||
      fact.networkId !== recovery.networkId ||
      !fact.txid?.trim() ||
      !(await matchesAccount())
    ) {
      log('acceptanceUnavailableOrMismatched');
      return this.earnFunding.getFunding(scope);
    }
    const result = await this.earnFunding.recoverDestinationFunding(
      scope,
      candidate,
      fact.txid,
    );
    if (result.applied) {
      this.notifyEarnFundingChanged(scope);
      // Here in the background, so a page that closes does not stop it
      void this.repairEarnFundingOrder(scope);
    }
    log(result.applied ? 'preexistingBroadcastRecovered' : 'claimUnchanged');
    return result.funding;
  }

  // One order repair per record at a time, and none again for a hash whose
  // repair has ended for good
  private earnFundingOrderRepairs = new Map<
    string,
    Promise<IEarnFundingOrderRepair>
  >();

  private finishedEarnFundingOrderRepairs = new Set<string>();

  /**
   * Reports the order of a deposit whose transaction was recovered without
   * its order being recorded (a restart between the send and the report).
   * The server's order is read first, so an order is reported at most once
   * and never with another transaction (#99). A repair that could not finish
   * (offline, or waiting on a speed-up) runs again on the record's next
   * recheck and when it settles.
   */
  @backgroundMethod()
  async repairEarnFundingOrder(scope: string) {
    const running = this.earnFundingOrderRepairs.get(scope);
    if (running) return running;
    const repair = this.runEarnFundingOrderRepair(scope).finally(() => {
      this.earnFundingOrderRepairs.delete(scope);
    });
    this.earnFundingOrderRepairs.set(scope, repair);
    return repair;
  }

  private async runEarnFundingOrderRepair(
    scope: string,
  ): Promise<IEarnFundingOrderRepair> {
    const funding = await this.earnFunding.getFunding(scope);
    const recovery = funding?.destinationRecovery;
    const order = recovery?.order;
    if (
      (funding?.status !== 'submitted' && funding?.status !== 'funded') ||
      !recovery ||
      !order
    )
      return 'skipped' as const;
    const { txId } = funding;
    const { accountId, networkId } = recovery;
    const finishedKey = JSON.stringify([scope, txId]);
    if (this.finishedEarnFundingOrderRepairs.has(finishedKey))
      return 'skipped' as const;
    const finish = <T extends IEarnFundingOrderRepair>(result: T) => {
      this.finishedEarnFundingOrderRepairs.add(finishedKey);
      return result;
    };
    const log = (reason: string, error?: unknown) =>
      defaultLogger.staking.page.workflowDiagnostic(
        {
          flow: 'funding',
          step: 'repairOrder',
          attemptId: recovery.uuid,
          networkId,
          reason,
        },
        error,
      );
    // History replaced the hash, so the chain may run a speed-up instead:
    // an order reported with a hash that never runs stays pending (PR-30)
    if (funding.status === 'submitted' && funding.replacements?.length) {
      log('replacedTx');
      return 'skipped' as const;
    }
    const normalize = (value: string) =>
      networkUtils.isEvmNetwork({ networkId }) ? value.toLowerCase() : value;
    try {
      const current =
        await this.backgroundApi.serviceAccount.getAccountAddressForApi({
          accountId,
          networkId,
        });
      if (
        !current ||
        normalize(current) !== normalize(recovery.accountAddress)
      ) {
        log('payerChanged');
        return finish('skipped' as const);
      }
      if (await simpleDb.earnOrders.getOrderByTxId(txId))
        return finish('existing' as const);
      const detail = await this.getEarnOrderDetail({
        networkId,
        accountId,
        orderId: order.orderId,
        expectedAccountAddress: recovery.accountAddress,
      });
      if (detail.orderId !== order.orderId || detail.networkId !== networkId) {
        log('orderMismatch');
        return finish('skipped' as const);
      }
      const params = {
        orderId: order.orderId,
        networkId,
        txId,
        status: EDecodedTxStatus.Pending,
        stakingLabel: order.label,
        stakingProtocol: order.protocol,
        stakingTags: order.tags,
      };
      if (detail.txId) {
        if (normalize(detail.txId) !== normalize(txId)) {
          log('orderTxConflict');
          return finish('conflict' as const);
        }
        // The server has it: only this device's record is missing
        await simpleDb.earnOrders.addOrder(params, {
          preserveExistingTx: true,
        });
        return finish('local' as const);
      }
      if (detail.status !== 'created' && detail.status !== 'pending') {
        log('orderClosed');
        return finish('skipped' as const);
      }
      await this.addEarnOrder(params, {
        remoteSync: 'once',
        preserveExistingTx: true,
      });
      return finish('reported' as const);
    } catch (error) {
      // The next recheck, or the settle, reads it again
      log('orderLookupFailed', error);
      return 'skipped' as const;
    }
  }

  @backgroundMethod()
  async changeEarnFunding(scope: string, change: IEarnFundingChange) {
    const attemptId =
      (change?.type === 'claim' &&
        (change.swapTxUuid ?? change.destinationRecovery?.uuid)) ||
      (change && typeof change === 'object' && 'attemptId' in change
        ? change.attemptId
        : undefined);
    const result = await this.earnFunding
      .changeFunding(scope, change)
      .catch((error: unknown) => {
        defaultLogger.staking.page.workflowDiagnostic(
          {
            flow: 'funding',
            step: 'changeFunding',
            attemptId,
            reason: 'storageFailed',
          },
          error,
        );
        throw error;
      });
    if (result.applied || result.funding?.status === 'unknown') {
      defaultLogger.staking.page.workflowDiagnostic({
        flow: 'funding',
        step: 'changeFunding',
        attemptId:
          result.funding?.swapTxUuid ??
          result.funding?.destinationRecovery?.uuid ??
          attemptId,
        reason: result.applied ? 'applied' : 'claimUnchanged',
      });
    }
    if (result.applied) {
      this.notifyEarnFundingChanged(scope);
      if (result.consumedScope) {
        this.notifyEarnFundingChanged(result.consumedScope);
      }
      // Settled on the hash that ran: a recovered deposit's order goes with it
      if (
        change.type === 'settled' &&
        result.funding?.status === 'funded' &&
        result.funding.destinationRecovery?.order
      )
        void this.repairEarnFundingOrder(scope);
    }
    return result;
  }

  @backgroundMethod()
  async abortPendingRequestsByRequestId(params: { requestId: string }) {
    const controllers = this._abortControllersByRequestId[params.requestId];
    if (!controllers) {
      return;
    }
    controllers.forEach((controller) => controller.abort());
    delete this._abortControllersByRequestId[params.requestId];
  }

  @backgroundMethod()
  public async fetchTokenAllowance(params: {
    networkId: string;
    accountId: string;
    tokenAddress: string;
    spenderAddress: string;
    blockNumber?: number;
    expectedAccountAddress?: string;
  }) {
    const { networkId, accountId, expectedAccountAddress, ...rest } = params;
    const client = await this.getClient(EServiceEndpointEnum.Earn);
    const accountAddress =
      await this.backgroundApi.serviceAccount.getAccountAddressForApi({
        networkId,
        accountId,
      });
    if (expectedAccountAddress !== undefined) {
      const matches = networkUtils.isEvmNetwork({ networkId })
        ? accountAddress.toLowerCase() === expectedAccountAddress.toLowerCase()
        : accountAddress === expectedAccountAddress;
      if (!expectedAccountAddress || !matches)
        throw new OneKeyLocalError('Allowance account changed');
    }

    const resp = await client.get<{
      data: IAllowanceOverview;
    }>(`/earn/v1/on-chain/allowance`, {
      params: { accountAddress, networkId, ...rest },
    });

    return resp.data.data;
  }

  @backgroundMethod()
  async getEarnSummary({
    accountAddress,
    networkId,
  }: {
    accountAddress: string;
    networkId: string;
  }) {
    const client = await this.getClient(EServiceEndpointEnum.Earn);
    const response = await client.get<{
      data: IEarnSummary;
    }>('/earn/v1/rebate', {
      params: {
        accountAddress,
        networkId,
      },
    });
    return response.data.data;
  }

  @backgroundMethod()
  async getEarnSummaryV2({
    accountAddress,
    networkId,
  }: {
    accountAddress: string;
    networkId: string;
  }): Promise<IEarnSummaryV2> {
    const client = await this.getClient(EServiceEndpointEnum.Earn);
    const response = await client.get<{
      data: IEarnSummaryV2;
    }>('/earn/v2/rebate', {
      params: {
        accountAddress,
        networkId,
      },
    });
    return response.data.data;
  }

  @backgroundMethod()
  public async fetchLocalStakingHistory({
    accountId,
    networkId,
    stakeTag,
  }: {
    accountId: string;
    networkId: string;
    stakeTag: IStakeTag;
  }) {
    const result = await this.fetchLocalStakingHistoryInternal({
      accountId,
      networkId,
      stakeTag,
    });
    return result.txs;
  }

  @backgroundMethod()
  public async fetchLocalStakingHistoryWithAccount({
    accountId,
    networkId,
    stakeTag,
  }: {
    accountId: string;
    networkId: string;
    stakeTag: IStakeTag;
  }) {
    const { accountAddress, xpub, txs } =
      await this.fetchLocalStakingHistoryInternal({
        accountId,
        networkId,
        stakeTag,
      });
    const accountIdentity =
      accountAddress || xpub
        ? bytesToHex(
            sha256(
              stringUtils.stableStringify({
                domain: 'earn-pending-history-account-v1',
                accountId,
                networkId,
                accountAddress,
                xpub: xpub ?? '',
              }),
            ),
          )
        : undefined;
    return { accountIdentity, txs };
  }

  private async fetchLocalStakingHistoryInternal({
    accountId,
    networkId,
    stakeTag,
  }: {
    accountId: string;
    networkId: string;
    stakeTag: IStakeTag;
  }) {
    const [xpub, accountAddress] = await Promise.all([
      this.backgroundApi.serviceAccount.getAccountXpub({
        accountId,
        networkId,
      }),
      this.backgroundApi.serviceAccount.getAccountAddressForApi({
        accountId,
        networkId,
      }),
    ]);

    const pendingTxs =
      await this.backgroundApi.serviceHistory.getAccountLocalHistoryPendingTxs({
        networkId,
        accountAddress,
        xpub,
      });

    const stakingTxs = pendingTxs.filter(
      (
        o,
      ): o is IAccountHistoryTx &
        Required<Pick<IAccountHistoryTx, 'stakingInfo'>> =>
        o.replacedType !== EReplaceTxType.Cancel &&
        Boolean(o.stakingInfo && o.stakingInfo.tags.includes(stakeTag)),
    );

    return { accountAddress, xpub, txs: stakingTxs };
  }

  @backgroundMethod()
  public async buildLidoEthPermitMessageData({
    amount,
    accountId,
    networkId,
    expectedAccountAddress,
  }: {
    amount: string;
    accountId: string;
    networkId: string;
    expectedAccountAddress?: string;
  }) {
    const client = await this.getClient(EServiceEndpointEnum.Earn);
    const accountAddress =
      await this.backgroundApi.serviceAccount.getAccountAddressForApi({
        networkId,
        accountId,
      });
    if (expectedAccountAddress !== undefined) {
      const matches = networkUtils.isEvmNetwork({ networkId })
        ? accountAddress.toLowerCase() === expectedAccountAddress.toLowerCase()
        : accountAddress === expectedAccountAddress;
      if (!expectedAccountAddress || !matches)
        throw new OneKeyLocalError('Task account address changed');
    }
    const resp = await client.post<{
      data: { message: string; deadline: number };
    }>(`/earn/v1/lido-eth/tx/permit_message`, {
      amount,
      accountAddress,
      networkId,
    });
    return resp.data.data;
  }

  private async getFirmwareDeviceTypeParam({
    accountId,
  }: {
    accountId: string;
  }) {
    if (!accountUtils.isHwAccount({ accountId })) {
      return undefined;
    }
    const device = await this.backgroundApi.serviceAccount.getAccountDeviceSafe(
      {
        accountId,
      },
    );
    if (device?.deviceType) {
      return device?.deviceType;
    }
    return undefined;
  }

  private readUSDaiVault = async (to: string, data: string) => {
    const [read] = await this.backgroundApi.serviceDApp.proxyRPCCall<unknown>({
      networkId: getNetworkIdsMap().arbitrum,
      origin: 'onekey://earn',
      request: {
        id: 0,
        jsonrpc: '2.0',
        method: 'eth_call',
        params: [{ to, data }, 'latest'],
      },
    });
    return read;
  };

  @backgroundMethod()
  async getUSDaiAssetsForShares(shares: string) {
    return getUSDaiAssetsForShares(shares, this.readUSDaiVault);
  }

  private async checkUSDaiTransaction(
    request: Parameters<typeof verifyUSDaiTransaction>[0],
    accountAddress: string,
    tx: IStakeTx | null,
  ) {
    if (!earnUtils.isUSDaiProvider({ providerName: request.params.provider }))
      return;
    await verifyUSDaiTransaction(
      request,
      accountAddress,
      tx,
      this.readUSDaiVault,
    );
  }

  @backgroundMethod()
  async buildStakeTransaction(
    params: IStakeBaseParams & { expectedAccountAddress?: string },
  ): Promise<IStakeTxResponse> {
    const {
      networkId,
      accountId,
      amount,
      provider,
      symbol,
      protocolVault,
      approveType,
      permitSignature,
      unsignedMessage,
      message,
      effectiveApy,
      validatorPublicKey,
      fromDepositCatalog,
      expectedAccountAddress,
      ...rest
    } = params;
    const client = await this.getClient(EServiceEndpointEnum.Earn);
    const vault = await vaultFactory.getVault({ networkId, accountId });
    const account = await vault.getAccount();
    if (expectedAccountAddress !== undefined) {
      const matches = networkUtils.isEvmNetwork({ networkId })
        ? account.address.toLowerCase() === expectedAccountAddress.toLowerCase()
        : account.address === expectedAccountAddress;
      if (!expectedAccountAddress || !matches)
        throw new OneKeyLocalError('Task account changed before stake');
    }
    const stakingConfig = await this.getStakingConfigs({
      networkId,
      symbol,
      provider,
    });
    if (!stakingConfig) {
      throw new OneKeyLocalError('Staking config not found');
    }
    const shouldSendProtocolVault = earnUtils.shouldSendEarnProtocolVault({
      providerName: provider,
    });
    const registeredProtocol = await this._getValidatedEarnProtocol(
      {
        networkId,
        accountId,
        provider,
        symbol,
        vault: protocolVault,
        fromDepositCatalog,
      },
      'deposit',
    );

    // Determine publicKey: Stakefish validator pubkey takes priority
    let publicKey: string | undefined;
    if (validatorPublicKey) {
      // Stakefish: use validator pubkey from selector
      publicKey = validatorPublicKey;
    } else if (stakingConfig.usePublicKey) {
      publicKey = account.pub;
    }

    const paramsToSend: Record<string, any> = {
      accountAddress: account.address,
      publicKey,
      term: params.term,
      feeRate: params.feeRate,
      networkId,
      symbol,
      provider,
      firmwareDeviceType: await this.getFirmwareDeviceTypeParam({
        accountId,
      }),
      approveType,
      permitSignature:
        approveType === EApproveType.Permit ||
        earnUtils.isStakefishProvider({ providerName: provider })
          ? permitSignature
          : undefined,
      unsignedMessage:
        approveType === EApproveType.Permit ? unsignedMessage : undefined,
      message,
      effectiveApy,
      ...rest,
      amount: /^\.\d+$/.test(amount) ? `0${amount}` : amount,
    };

    if (shouldSendProtocolVault) {
      paramsToSend.vault = registeredProtocol?.provider.vault ?? protocolVault;
    }

    const walletReferralCode = await this.backgroundApi.serviceReferralCode
      .checkAndUpdateReferralCode({
        accountId,
      })
      .catch((_e) => {
        // ignore
      });
    if (walletReferralCode) {
      paramsToSend.bindedAccountAddress = walletReferralCode.address;
      paramsToSend.bindedNetworkId = walletReferralCode.networkId;
    }
    const resp = await client.post<{
      data: IStakeTxResponse;
    }>(`/earn/v2/stake`, paramsToSend);
    await this.checkUSDaiTransaction(
      { action: 'stake', params },
      account.address,
      resp.data.data.tx,
    );
    return resp.data.data;
  }

  @backgroundMethod()
  async buildUnstakeTransaction(
    params: IWithdrawBaseParams & { expectedAccountAddress?: string },
  ) {
    const {
      networkId,
      accountId,
      protocolVault,
      effectiveApy,
      expectedAccountAddress,
      ...rest
    } = params;
    const client = await this.getClient(EServiceEndpointEnum.Earn);
    const vault = await vaultFactory.getVault({ networkId, accountId });
    const account = await vault.getAccount();
    if (expectedAccountAddress !== undefined) {
      const matches = networkUtils.isEvmNetwork({ networkId })
        ? account.address.toLowerCase() === expectedAccountAddress.toLowerCase()
        : account.address === expectedAccountAddress;
      if (!expectedAccountAddress || !matches)
        throw new OneKeyLocalError('Task account address changed');
    }
    const stakingConfig = await this.getStakingConfigs({
      networkId,
      symbol: params.symbol,
      provider: params.provider,
    });
    if (!stakingConfig) {
      throw new OneKeyLocalError('Staking config not found');
    }
    const shouldSendProtocolVault = earnUtils.shouldSendEarnProtocolVault({
      providerName: params.provider,
    });
    const resp = await client.post<{
      data: IStakeTxResponse;
    }>(`/earn/v2/unstake`, {
      accountAddress: account.address,
      networkId,
      publicKey: stakingConfig.usePublicKey ? account.pub : undefined,
      firmwareDeviceType: await this.getFirmwareDeviceTypeParam({
        accountId,
      }),
      vault: shouldSendProtocolVault ? protocolVault : undefined,
      effectiveApy,
      ...rest,
    });
    await this.checkUSDaiTransaction(
      { action: 'withdraw', params },
      account.address,
      resp.data.data.tx,
    );
    return resp.data.data;
  }

  @backgroundMethod()
  async unstakePush(
    params: IUnstakePushParams & { expectedAccountAddress?: string },
  ) {
    const { networkId, accountId, expectedAccountAddress, ...rest } = params;
    const client = await this.getClient(EServiceEndpointEnum.Earn);
    const vault = await vaultFactory.getVault({ networkId, accountId });
    const acc = await vault.getAccount();
    if (
      expectedAccountAddress !== undefined &&
      (!expectedAccountAddress || acc.address !== expectedAccountAddress)
    )
      throw new OneKeyLocalError('Task account address changed');
    const resp = await client.post<{
      data: IStakeTxResponse;
    }>(`/earn/v1/unstake/push`, {
      accountAddress: acc.address,
      networkId,
      ...rest,
    });
    return resp.data.data;
  }

  @backgroundMethod()
  async babylonClaimRecord(
    params: IClaimRecordParams & {
      expectedAccountAddress?: string;
      expectedAccountPublicKey?: string;
    },
  ) {
    const {
      networkId,
      accountId,
      expectedAccountAddress,
      expectedAccountPublicKey,
      ...rest
    } = params;
    const client = await this.getClient(EServiceEndpointEnum.Earn);
    const vault = await vaultFactory.getVault({ networkId, accountId });
    const acc = await vault.getAccount();
    if (expectedAccountPublicKey !== undefined) {
      if (
        !expectedAccountAddress ||
        !expectedAccountPublicKey ||
        acc.pub !== expectedAccountPublicKey
      )
        throw new OneKeyLocalError('Claim account changed');
    } else if (
      expectedAccountAddress !== undefined &&
      (!expectedAccountAddress || acc.address !== expectedAccountAddress)
    ) {
      throw new OneKeyLocalError('Claim account changed');
    }
    const resp = await client.post<{
      data: IStakeTxResponse;
    }>(`/earn/v1/claim/record`, {
      accountAddress: expectedAccountPublicKey
        ? expectedAccountAddress
        : acc.address,
      publicKey: expectedAccountPublicKey ?? acc.pub,
      networkId,
      ...rest,
    });
    return resp.data.data;
  }

  @backgroundMethod()
  async buildClaimTransaction(
    params: IStakeClaimBaseParams & { expectedAccountAddress?: string },
  ) {
    // The reward proxy is separate from the vault. Do not create an Earn
    // order until the Arbitrum production deployment can be verified.
    if (
      params.claimType === 'airdrop' &&
      earnUtils.isUSDaiProvider({ providerName: params.provider })
    ) {
      throw new OneKeyLocalError('USD.AI reward claim unavailable');
    }
    const {
      networkId,
      accountId,
      expectedAccountAddress,
      claimTokenAddress: rewardTokenAddress,
      vault: vaultAddress,
      ...rest
    } = params;
    const client = await this.getClient(EServiceEndpointEnum.Earn);
    const vault = await vaultFactory.getVault({ networkId, accountId });
    const account = await vault.getAccount();
    if (expectedAccountAddress !== undefined) {
      const matches = networkUtils.isEvmNetwork({ networkId })
        ? account.address.toLowerCase() === expectedAccountAddress.toLowerCase()
        : account.address === expectedAccountAddress;
      if (!expectedAccountAddress || !matches)
        throw new OneKeyLocalError('Claim account changed');
    }
    const stakingConfig = await this.getStakingConfigs({
      networkId,
      symbol: params.symbol,
      provider: params.provider,
    });
    if (!stakingConfig) {
      throw new OneKeyLocalError('Staking config not found');
    }

    const sendParams: Record<string, string | undefined> = {
      accountAddress: account.address,
      networkId,
      publicKey: stakingConfig.usePublicKey ? account.pub : undefined,
      firmwareDeviceType: await this.getFirmwareDeviceTypeParam({
        accountId,
      }),
      ...rest,
    };

    if (rewardTokenAddress) {
      sendParams.rewardTokenAddress = rewardTokenAddress;
    }
    if (
      earnUtils.shouldSendEarnProtocolVault({
        providerName: params.provider,
      }) &&
      vaultAddress
    ) {
      sendParams.vault = vaultAddress;
    }
    const resp = await client.post<{
      data: IStakeTxResponse;
    }>(`/earn/v2/claim`, sendParams);
    await this.checkUSDaiTransaction(
      { action: 'claim', params },
      account.address,
      resp.data.data.tx,
    );
    return {
      ...resp.data.data,
      ...(earnUtils.isBabylonProvider({ providerName: params.provider })
        ? { claimOwnerPublicKey: account.pub }
        : undefined),
    };
  }

  @backgroundMethod()
  async buildPermit2ApproveSignData(
    params: IBuildPermit2ApproveSignDataParams,
  ) {
    if (!params?.networkId) {
      throw new OneKeyLocalError('networkId is required');
    }
    if (!params?.provider) {
      throw new OneKeyLocalError('provider is required');
    }
    if (!params?.symbol) {
      throw new OneKeyLocalError('symbol is required');
    }
    if (!params?.accountAddress) {
      throw new OneKeyLocalError('accountAddress is required');
    }
    if (!params?.amount) {
      throw new OneKeyLocalError('amount is required');
    }
    if (!params?.vault && !params?.action) {
      throw new OneKeyLocalError('vault or action is required');
    }
    const client = await this.getClient(EServiceEndpointEnum.Earn);
    const resp = await client.post<{
      data: IEarnPermit2ApproveSignData;
    }>(`/earn/v1/permit-signature`, params);
    return resp.data.data;
  }

  @backgroundMethod()
  async buildRegisterSignMessageData(params: IBuildRegisterSignMessageParams) {
    if (!params?.networkId) {
      throw new OneKeyLocalError('networkId is required');
    }
    if (!params?.provider) {
      throw new OneKeyLocalError('provider is required');
    }
    if (!params?.symbol) {
      throw new OneKeyLocalError('symbol is required');
    }
    if (!params?.accountAddress) {
      throw new OneKeyLocalError('accountAddress is required');
    }
    const client = await this.getClient(EServiceEndpointEnum.Earn);
    const resp = await client.post<{
      data: IEarnRegisterSignMessageResponse;
    }>(`/earn/v1/permit-signature`, params);
    return resp.data.data;
  }

  @backgroundMethod()
  async verifyRegisterSignMessage(params: IVerifyRegisterSignMessageParams) {
    const client = await this.getClient(EServiceEndpointEnum.Earn);
    let verifyParams = params;
    if (earnUtils.isEthenaProvider({ providerName: params.provider })) {
      verifyParams = omit(params, [
        'signature',
        'message',
      ]) as IVerifyRegisterSignMessageParams;
    }
    const resp = await client.post<{
      data: IEarnVerifyRegisterSignMessageResponse;
    }>(`/earn/v1/verify-sig`, verifyParams);
    return resp.data.data;
  }

  @backgroundMethod()
  async getStakeHistory(params: IStakeHistoryParams) {
    const { networkId, accountId, protocolVault, type, ...rest } = params;
    const client = await this.getClient(EServiceEndpointEnum.Earn);
    const accountAddress =
      await this.backgroundApi.serviceAccount.getAccountAddressForApi({
        networkId,
        accountId,
      });
    const shouldSendProtocolVault =
      params.provider &&
      earnUtils.shouldSendEarnProtocolVault({
        providerName: params.provider,
      });
    const data: Record<string, string | undefined> & { type?: string } = {
      accountAddress,
      networkId,
      ...rest,
    };

    if (shouldSendProtocolVault) {
      data.vault = protocolVault;
    }
    if (type) {
      data.type = params.type;
    }
    const resp = await client.get<{
      data: IStakeHistoriesResponse;
    }>(`/earn/v1/stake-histories`, {
      params: data,
    });
    return resp.data.data;
  }

  @backgroundMethod()
  async getPortfolioList(params: IGetPortfolioParams) {
    const { networkId, accountId, ...rest } = params;
    const client = await this.getClient(EServiceEndpointEnum.Earn);
    const vault = await vaultFactory.getVault({ networkId, accountId });
    const acc = await vault.getAccount();

    const resp = await client.get<{
      data: IBabylonPortfolioItem[];
    }>(`/earn/v1/portfolio/list`, {
      params: {
        accountAddress: acc.address,
        networkId,
        publicKey: networkUtils.isBTCNetwork(networkId) ? acc.pub : undefined,
        ...rest,
      },
      headers:
        await this.backgroundApi.serviceAccountProfile._getWalletTypeHeader({
          accountId,
        }),
    });
    return resp.data.data;
  }

  /** Match registered vaults for position access and enforce deposit eligibility before spending. */
  private async _getValidatedEarnProtocol(
    params: {
      networkId: string;
      provider: string;
      symbol: string;
      vault?: string;
      accountId?: string;
      indexedAccountId?: string;
      fromDepositCatalog?: boolean;
    },
    intent: 'position' | 'deposit',
  ) {
    const usesVault = earnUtils.shouldSendEarnProtocolVault({
      providerName: params.provider,
    });
    const catalogDeposit = intent === 'deposit' && params.fromDepositCatalog;
    if (!usesVault && !catalogDeposit) return undefined;
    const protocols = await this.getProtocolList({
      symbol: params.symbol,
      accountId: params.accountId,
      indexedAccountId: params.indexedAccountId,
      networkId: params.networkId,
      filterNetworkId: params.networkId,
      includeWithdrawOnly: true,
      skipStakingConfigFilter: intent === 'position',
      // Registration can close between rendering, approval and stake construction.
      ...(catalogDeposit && { skipCache: true, throwOnReadError: true }),
    });
    const protocol = earnUtils.findEarnProtocol({
      protocols,
      networkId: params.networkId,
      providerName: params.provider,
      protocolVault: params.vault,
    });
    if (
      !protocol ||
      (intent === 'deposit' &&
        protocol.provider.group === EStakeProtocolGroupEnum.WithdrawOnly)
    ) {
      throw new OneKeyLocalError('Earn protocol is unavailable');
    }
    // A non-vault registration only verifies eligibility. Never adopt its vault.
    return usesVault ? protocol : undefined;
  }

  /** Re-read authoritative approval metadata at the Earn signing boundary. */
  @backgroundMethod()
  async assertEarnApproval(params: {
    fromDepositCatalog?: boolean;
    networkId: string;
    accountId: string;
    provider: string;
    symbol: string;
    vault?: string;
    action: 'stake' | 'unstake' | 'claim';
    tokenAddress: string;
    spenderAddress: string;
    expectedAccountAddress: string;
  }) {
    const protocol = await this._getValidatedEarnProtocol(
      params,
      params.action === 'stake' ? 'deposit' : 'position',
    );
    const vault = protocol?.provider.vault ?? params.vault;
    const query = {
      networkId: params.networkId,
      accountId: params.accountId,
      provider: params.provider,
      symbol: params.symbol,
      vault,
    };
    const sameAddress = (a?: string, b?: string) =>
      !!a &&
      !!b &&
      earnUtils.normalizeBorrowAddress({
        networkId: params.networkId,
        address: a,
      }) ===
        earnUtils.normalizeBorrowAddress({
          networkId: params.networkId,
          address: b,
        });
    const accountAddress =
      await this.backgroundApi.serviceAccount.getAccountAddressForApi({
        accountId: params.accountId,
        networkId: params.networkId,
      });
    if (!sameAddress(accountAddress, params.expectedAccountAddress)) {
      throw new OneKeyLocalError('Earn approval account changed');
    }
    if (
      earnUtils.isUSDaiProvider({ providerName: params.provider }) &&
      (params.action !== 'stake' ||
        !earnUtils.isUSDaiDepositAsset({
          networkId: params.networkId,
          vault,
          tokenAddress: params.tokenAddress,
        }) ||
        !sameAddress(params.spenderAddress, vault))
    ) {
      throw new OneKeyLocalError(
        'Earn approval does not match the selected protocol',
      );
    }
    let target: string | undefined;
    let tokenAddress: string | undefined;
    if (params.action === 'claim') {
      const claimable = await this.getClaimableList(query);
      target = claimable.claimApprove?.approveTarget;
      tokenAddress = claimable.claimApprove?.tokenAddress;
    } else {
      const data = await this.getManagePage({ ...query, accountAddress });
      if (params.action === 'unstake') {
        target = data.withdrawApprove?.approveTarget;
        tokenAddress = data.withdrawApprove?.tokenAddress;
        if (
          !data.withdrawApprove &&
          earnUtils.isEtherFiProvider({ providerName: params.provider }) &&
          vault &&
          sameAddress(data.withdraw?.data?.token?.info.address, vault) &&
          data.deposit?.data?.token?.info &&
          !sameAddress(data.deposit.data.token.info.address, vault) &&
          !data.buy &&
          !data.sell
        ) {
          const detail = await this.getProtocolDetailsV2(query);
          if (sameAddress(detail.withdrawApprove?.tokenAddress, vault)) {
            target = detail.withdrawApprove?.approveTarget;
            tokenAddress = detail.withdrawApprove?.tokenAddress;
          }
        }
        // Pendle spends the PT shown on the pay side, even when the user selects another receive asset.
        if (earnUtils.isPendleProvider({ providerName: params.provider })) {
          if (!target || !tokenAddress) {
            tokenAddress = data.sell?.payButton?.data?.token?.info.address;
          }
          target = earnUtils.resolveEarnApproveSpenderAddress({
            providerName: params.provider,
          });
        }
      } else {
        target = earnUtils.resolveEarnApproveSpenderAddress({
          providerName: params.provider,
          verifiedProtocolVault: protocol?.provider.vault,
          backendApproveTarget:
            data.approve?.approveTarget ?? data.approveTarget,
        });
        tokenAddress = (data.deposit ?? data.buy?.payButton)?.data?.token?.info
          .address;
        const isEtherFi = earnUtils.isEtherFiProvider({
          providerName: params.provider,
        });
        if (isEtherFi) {
          // The EtherFi receipt vault never spends deposits. Assets approved here
          // must also belong to the selected vault's deposit catalog.
          target =
            params.networkId === getNetworkIdsMap().eth
              ? EtherFiLiquidReferContract
              : undefined;
          if (
            params.symbol.toUpperCase() === 'ETH' &&
            data.deposit?.data?.token?.info.isNative
          ) {
            tokenAddress = EthereumWETH;
          }
        }
        if (
          !sameAddress(tokenAddress, params.tokenAddress) &&
          (earnUtils.isPendleProvider({ providerName: params.provider }) ||
            earnUtils.isNativeProvider({ providerName: params.provider }) ||
            isEtherFi)
        ) {
          const assets = await this.getEarnAssetsList({
            ...query,
            action: 'stake',
            forceRefresh: true,
          });
          tokenAddress = assets.assets?.find((item) =>
            sameAddress(item.info.address, params.tokenAddress),
          )?.info.address;
        }
      }
    }
    if (
      !sameAddress(target, params.spenderAddress) ||
      !sameAddress(tokenAddress, params.tokenAddress)
    ) {
      throw new OneKeyLocalError(
        'Earn approval does not match the selected protocol',
      );
    }
    const currentAccountAddress =
      await this.backgroundApi.serviceAccount.getAccountAddressForApi({
        accountId: params.accountId,
        networkId: params.networkId,
      });
    if (!sameAddress(currentAccountAddress, params.expectedAccountAddress)) {
      throw new OneKeyLocalError('Earn approval account changed');
    }
  }

  @backgroundMethod()
  async getProtocolDetails(
    params: IProtocolDetailsParams & { isV2?: boolean },
  ) {
    const {
      networkId,
      accountId,
      indexedAccountId,
      expectedAccountAddress,
      accountForValidationOnly,
      isV2,
      ...rest
    } = params;
    const client = await this.getClient(EServiceEndpointEnum.Earn);
    const requestParams: {
      accountAddress?: string;
      networkId: string;
      symbol: string;
      provider: string;
      publicKey?: string;
      vault?: string;
      kycAccountAddress?: string;
    } = { networkId, ...rest };

    const registeredProtocol = await this._getValidatedEarnProtocol(
      params,
      'position',
    );
    if (registeredProtocol)
      requestParams.vault = registeredProtocol.provider.vault;

    const isNoAccount = !accountId && !indexedAccountId;
    const account = isNoAccount
      ? null
      : await this.getEarnAccount({
          accountId: accountId ?? '',
          networkId,
          indexedAccountId,
          btcOnlyTaproot: true,
        });
    if (
      expectedAccountAddress !== undefined &&
      account?.accountAddress !== expectedAccountAddress
    ) {
      throw new axios.CanceledError('Earn detail account changed');
    }
    if (!isNoAccount && !accountForValidationOnly) {
      if (account?.accountAddress) {
        requestParams.accountAddress = account.accountAddress;
      }
      if (account?.account?.pub) {
        requestParams.publicKey = account?.account?.pub;
      }
      if (
        earnUtils.isEthenaProvider({ providerName: requestParams.provider }) &&
        params.symbol?.toUpperCase() === 'USDE'
      ) {
        const ethenaKycAddress =
          await this.backgroundApi.serviceStaking.getEthenaKycAddress();
        if (ethenaKycAddress) {
          requestParams.kycAccountAddress = ethenaKycAddress;
        }
      }
    }
    if (requestParams.provider) {
      requestParams.provider = requestParams.provider.toLowerCase();
    }
    const resp = await client.get<{ data: IStakeProtocolDetails }>(
      isV2
        ? '/earn/v2/stake-protocol/detail'
        : '/earn/v1/stake-protocol/detail',
      {
        params: requestParams,
        headers:
          await this.backgroundApi.serviceAccountProfile._getWalletTypeHeader({
            accountId: accountForValidationOnly ? undefined : accountId,
          }),
      },
    );
    const result = resp.data.data;
    return result;
  }

  @backgroundMethod()
  async getProtocolDetailsV2(params: IProtocolDetailsParams) {
    const result = await this.getProtocolDetails({
      ...params,
      isV2: true,
    });
    return withCheckedEarnDetailFields(result as unknown as IStakeEarnDetail);
  }

  // Only remember vault identities from server responses. An offer brought
  // in by the UI cannot register a vault or authorize any transaction.
  private readonly catalogVaults = new LRUCache<string, string>({
    max: 512,
    ttl: timerUtils.getTimeDurationMs({ minute: 5 }),
  });

  private rememberEarnCatalogOffers(
    offers: readonly IEarnCatalogOffer[],
    endpoint?: string,
  ) {
    if (!endpoint) return;
    offers.forEach((offer) => {
      if (offer.kind !== 'protocol' || !offer.vault) return;
      const key = catalogVaultKey(endpoint, offer);
      const canDeposit =
        offer.disable === undefined
          ? Boolean(offer.actionType)
          : !offer.disable;
      if (canDeposit && offer.actions.includes('deposit')) {
        this.catalogVaults.set(key, offer.vault);
      } else {
        this.catalogVaults.delete(key);
      }
    });
  }

  @backgroundMethod()
  async getManagePage(params: {
    networkId: string;
    provider: string;
    symbol: string;
    vault?: string;
    accountAddress: string;
    publicKey?: string;
    accountId: string;
    shareInFlight?: boolean;
    fromDepositCatalog?: boolean;
  }) {
    const client = await this.getClient(EServiceEndpointEnum.Earn);
    const endpoint = client.defaults?.baseURL;
    const cachedVault =
      params.fromDepositCatalog && params.vault && endpoint
        ? this.catalogVaults.get(catalogVaultKey(endpoint, params))
        : undefined;
    const protocolVault =
      cachedVault ??
      (await this._getValidatedEarnProtocol(params, 'position'))?.provider
        .vault ??
      params.vault;
    const requestParams: {
      networkId: string;
      provider: string;
      symbol: string;
      accountAddress: string;
      vault?: string;
      publicKey?: string;
      kycAccountAddress?: string;
    } = {
      networkId: params.networkId,
      provider: params.provider.toLowerCase(),
      symbol: params.symbol,
      accountAddress: params.accountAddress,
      ...(protocolVault && { vault: protocolVault }),
      ...(params.publicKey && { publicKey: params.publicKey }),
    };

    if (
      earnUtils.isEthenaProvider({ providerName: params.provider }) &&
      params.symbol?.toUpperCase() === 'USDE'
    ) {
      const ethenaKycAddress =
        await this.backgroundApi.serviceStaking.getEthenaKycAddress();
      if (ethenaKycAddress) {
        requestParams.kycAccountAddress = ethenaKycAddress;
      }
    }

    const headers =
      await this.backgroundApi.serviceAccountProfile._getWalletTypeHeader({
        accountId: params.accountId,
      });
    const load = async () => {
      const resp = await client.get<{ data: IEarnManagePageResponse }>(
        '/earn/v1/manage-page',
        { params: requestParams, headers },
      );
      return resp.data.data;
    };
    if (!params.shareInFlight) return load();
    const key = await this.getSharedEarnReadKey(client.defaults?.baseURL, {
      requestParams,
      headers,
      accountId: params.accountId,
    });
    return shareAsyncRead(this.managePageReads, key, load);
  }

  _getEarnAssetsList = memoizee(
    async (params: {
      networkId: string;
      provider: string;
      symbol: string;
      vault?: string;
      accountId: string;
      action: 'stake' | 'unstake';
    }) => {
      const { accountId, provider, ...rest } = params;
      const accountAddress =
        await this.backgroundApi.serviceAccount.getAccountAddressForApi({
          networkId: params.networkId,
          accountId,
        });

      const client = await this.getClient(EServiceEndpointEnum.Earn);
      const response = await client.get<{
        data: IEarnAssetsList;
      }>('/earn/v1/asset-list', {
        params: {
          ...rest,
          provider: provider.toLowerCase(),
          accountAddress,
        },
      });
      return response.data.data;
    },
    {
      // NOTE: this file imports `memoizee` from shared cacheUtils wrapper,
      // which applies a stable JSON normalizer by default. So object params
      // here are cached by value instead of reference identity.
      promise: true,
      maxAge: timerUtils.getTimeDurationMs({ seconds: 10 }),
    },
  );

  @backgroundMethod()
  async getEarnAssetsList({
    forceRefresh,
    ...params
  }: {
    networkId: string;
    provider: string;
    symbol: string;
    vault?: string;
    accountId: string;
    action: 'stake' | 'unstake';
    forceRefresh?: boolean;
  }) {
    if (forceRefresh) {
      void this._getEarnAssetsList.delete(params);
    }
    return this._getEarnAssetsList(params);
  }

  @backgroundMethod()
  async getTransactionConfirmation(params: {
    networkId: string;
    provider: string;
    symbol: string;
    vault?: string;
    accountAddress: string;
    action: ECheckAmountActionType;
    amount: string;
    identity?: string;
    inputTokenAddress?: string;
    outputTokenAddress?: string;
    slippage?: number;
    withdrawType?: IEarnWithdrawType;
    disableAutoToast?: boolean;
  }) {
    const { disableAutoToast, ...requestParams } = params;
    const client = await this.getClient(EServiceEndpointEnum.Earn);
    const amountNumber = BigNumber(requestParams.amount);
    try {
      const resp = await client.get<{
        data: IStakeTransactionConfirmation;
      }>(`/earn/v1/transaction-confirmation`, {
        params: {
          ...requestParams,
          amount: amountNumber.isNaN() ? '0' : amountNumber.toFixed(),
        },
      });
      return resp.data.data;
    } catch (error) {
      if (disableAutoToast && error && typeof error === 'object') {
        (error as { autoToast?: boolean }).autoToast = false;
      }
      throw error;
    }
  }

  private async _fetchProtocolList(params: {
    symbol: string;
    type?: EAvailableAssetsTypeEnum;
    accountAddress?: string;
    signal?: AbortSignal;
  }) {
    const { symbol, type, accountAddress, signal } = params;
    const client = await this.getClient(EServiceEndpointEnum.Earn);

    const protocolListResp = await client.post<{
      data: { protocols: IStakeProtocolListItem[] };
    }>(
      '/earn/v2/stake-protocol/list',
      {
        symbol,
        type,
        accountAddress,
      },
      { signal },
    );
    return protocolListResp.data.data.protocols;
  }

  _getProtocolList = memoizee(
    async (params: {
      symbol: string;
      type?: EAvailableAssetsTypeEnum;
      accountAddress?: string;
    }) => {
      return this._fetchProtocolList(params);
    },
    {
      promise: true,
      maxAge: timerUtils.getTimeDurationMs({ seconds: 5 }),
    },
  );

  // Full protocol list (Protocols aggregation page, 6.6.0+): the same
  // endpoint without a symbol returns every protocol row in one response.
  // Display-only data (TVL/APY), cached for 5 minutes.
  _getAllProtocolList = memoizee(
    async () => {
      const client = await this.getClient(EServiceEndpointEnum.Earn);
      const resp = await client.post<{
        data: { protocols: IStakeProtocolListItem[] };
      }>('/earn/v2/stake-protocol/list', {});
      return resp.data.data.protocols;
    },
    {
      promise: true,
      maxAge: timerUtils.getTimeDurationMs({ minute: 5 }),
    },
  );

  @backgroundMethod()
  async getAllProtocolList() {
    const allItems = await this._getAllProtocolList();
    // Reuse getProtocolList's enabled gating on the full-list fast path
    // (review P1) so locally disabled / client-unsupported protocols never
    // surface. WithdrawOnly rows are KEPT (OK-59305): sunset protocols like
    // lido/babylon are withdraw-only, and users with existing positions need
    // the aggregation pages to reach the redeem flow.
    //
    // Usability is decided BEFORE anything is dropped (PR 12791 review P1).
    // Filtering symbol-less rows away first would make the caller's own
    // "every row has a symbol" completeness check vacuously true, so a
    // response the client cannot fully aggregate would look complete and the
    // pages would silently render a subset instead of falling back to the
    // per-symbol path. An empty result is the agreed "not usable" signal.
    if (allItems.length === 0 || allItems.some((item) => !item.symbol)) {
      return [];
    }
    const itemsWithEnabledStatus = await promiseAllSettledEnhanced(
      allItems.map((item) => async () => {
        const stakingConfig = await this.getStakingConfigs({
          networkId: item.network.networkId,
          symbol: item.symbol ?? '',
          provider: item.provider.name,
        });
        return { item, isEnabled: stakingConfig?.enabled };
      }),
      { continueOnError: true, concurrency: PROMISE_CONCURRENCY_LIMIT },
    );
    // continueOnError turns a rejected config lookup into null, which is
    // indistinguishable from "config says disabled". Hiding a provider because
    // its lookup happened to throw is a silent data loss on a primary surface,
    // so treat the whole fast path as unusable instead and let the caller fall
    // back to the per-symbol aggregation, which re-evaluates gating per symbol
    // (PR 12791 review P1).
    if (itemsWithEnabledStatus.some((r) => r === null || r === undefined)) {
      return [];
    }
    return itemsWithEnabledStatus
      .filter(
        (r): r is NonNullable<typeof r> =>
          r !== null && r !== undefined && !!r.isEnabled,
      )
      .map((r) => r.item);
  }

  @backgroundMethod()
  async getProtocolList(params: {
    symbol: string;
    type?: EAvailableAssetsTypeEnum;
    accountId?: string;
    indexedAccountId?: string;
    networkId?: string;
    filterNetworkId?: string;
    skipStakingConfigFilter?: boolean;
    includeWithdrawOnly?: boolean;
    requestId?: string;
    throwOnReadError?: boolean;
    skipCache?: boolean;
  }) {
    const accountNetworkId = params.networkId ?? params.filterNetworkId;
    let accountAddress: string | undefined;
    try {
      accountAddress =
        params.accountId &&
        accountNetworkId &&
        !networkUtils.isAllNetwork({ networkId: accountNetworkId })
          ? await this.backgroundApi.serviceAccount.getAccountAddressForApi({
              networkId: accountNetworkId,
              accountId: params.accountId,
            })
          : undefined;
    } catch (error) {
      if (params.throwOnReadError) throw error;
    }

    let allItems: IStakeProtocolListItem[] = [];
    const controller = this._createScopedAbortController({
      requestId: params.requestId,
    });
    try {
      if (controller || params.skipCache) {
        allItems = await this._fetchProtocolList({
          symbol: params.symbol,
          type: params.type,
          accountAddress,
          signal: controller?.signal,
        });
      } else {
        allItems = await this._getProtocolList({
          symbol: params.symbol,
          type: params.type,
          accountAddress,
        });
      }
    } catch (error) {
      if (params.throwOnReadError) throw error;
      if (axios.isCancel(error)) {
        // Cancellation is silent — fall back to empty
        allItems = [];
      } else if (controller) {
        // Scoped (requestId) callers handle errors themselves so they can
        // distinguish "no data" from "transient failure" for caching decisions.
        throw error;
      } else {
        defaultLogger.app.error.log(
          `Failed to fetch protocol list for symbol ${params.symbol}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
        // Fall back to empty array if request fails
        allItems = [];
      }
    } finally {
      if (controller) {
        this._unregisterAbortController({
          requestId: params.requestId,
          controller,
        });
      }
    }

    // Apply network filter if specified
    if (
      params.filterNetworkId &&
      !networkUtils.isAllNetwork({ networkId: params.filterNetworkId })
    ) {
      allItems = allItems.filter(
        (item) => item.network.networkId === params.filterNetworkId,
      );
    }

    if (!params.includeWithdrawOnly) {
      allItems = allItems.filter(
        (item) => item.provider.group !== EStakeProtocolGroupEnum.WithdrawOnly,
      );
    }

    if (params.skipStakingConfigFilter) {
      return allItems;
    }

    // Check enabled status for all items
    const itemsWithEnabledStatus = await promiseAllSettledEnhanced(
      allItems.map((item) => async () => {
        const stakingConfig = await this.getStakingConfigs({
          networkId: item.network.networkId,
          symbol: params.symbol,
          provider: item.provider.name,
        });
        const isEnabled = stakingConfig?.enabled;
        return { item, isEnabled };
      }),
      {
        continueOnError: !params.throwOnReadError,
        concurrency: PROMISE_CONCURRENCY_LIMIT,
      },
    );

    const enabledItems = itemsWithEnabledStatus
      .filter(
        (r): r is NonNullable<typeof r> =>
          r !== null && r !== undefined && !!r.isEnabled,
      )
      .map((r) => r.item);

    return enabledItems;
  }

  @backgroundMethod()
  async getClaimableList(params: {
    networkId: string;
    accountId: string;
    symbol: string;
    provider: string;
    vault?: string;
  }) {
    const { networkId, accountId, symbol, vault, ...rest } = params;
    const accountVault = await vaultFactory.getVault({ networkId, accountId });
    const acc = await accountVault.getAccount();
    const client = await this.getClient(EServiceEndpointEnum.Earn);
    const resp = await client.get<{
      data: IClaimableListResponse;
    }>('/earn/v1/claimable/list', {
      params: {
        networkId,
        accountAddress: acc.address,
        symbol,
        publicKey: networkUtils.isBTCNetwork(networkId) ? acc.pub : undefined,
        // Several call sites normalize a missing vault to '' before it gets
        // here. Forwarding that empty string made the backend reject the whole
        // request with `"vault" is not allowed to be empty` for providers that
        // have no vault at all (Stakefish SOL). undefined is dropped from the
        // query string, which is what "no vault" is supposed to mean.
        vault: vault || undefined,
        ...rest,
      },
    });
    return resp.data.data;
  }

  @backgroundMethod()
  async getWithdrawList(params: {
    networkId: string;
    accountId: string;
    symbol: string;
    provider: string;
    vault?: string;
    expectedAccountAddress?: string;
  }) {
    const { networkId, accountId, symbol, expectedAccountAddress, ...rest } =
      params;
    const vault = await vaultFactory.getVault({ networkId, accountId });
    const acc = await vault.getAccount();
    if (expectedAccountAddress !== undefined) {
      const matches = networkUtils.isEvmNetwork({ networkId })
        ? acc.address.toLowerCase() === expectedAccountAddress.toLowerCase()
        : acc.address === expectedAccountAddress;
      if (!expectedAccountAddress || !matches)
        throw new OneKeyLocalError('Task account address changed');
    }

    const client = await this.getClient(EServiceEndpointEnum.Earn);
    const resp = await client.get<{
      data: IClaimableListResponse;
    }>('/earn/v1/withdraw/list', {
      params: {
        networkId,
        accountAddress: acc.address,
        symbol,
        publicKey: networkUtils.isBTCNetwork(networkId) ? acc.pub : undefined,
        ...rest,
      },
    });
    return resp.data.data;
  }

  @backgroundMethod()
  async getAccountAsset(
    params: {
      networkId: string;
      accountAddress: string;
      publicKey?: string;
    }[],
  ) {
    const client = await this.getRawDataClient(EServiceEndpointEnum.Earn);
    const result: IEarnAccountTokenResponse = {
      accounts: [],
    };
    const tokensResponse = await client.post<
      IRecommendResponse,
      IAxiosResponse<IRecommendResponse>
    >(`/earn/v1/recommend`, { accounts: params });

    this.handleServerError({
      ...tokensResponse.data,
      requestId: tokensResponse.$requestId,
    });
    const tokens =
      tokensResponse?.data.data.tokens?.map((item, index) => ({
        ...item,
        orderIndex: index,
      })) || [];

    for (const account of params) {
      result.accounts.push({
        ...account,
        tokens: tokens?.filter((i) => i.networkId === account.networkId) || [],
      });
    }
    return result;
  }

  private _getAccountAssetV2 = memoizee(
    async (
      params: {
        networkId: string;
        accountAddress: string;
        publicKey?: string;
      }[],
    ) => {
      const client = await this.getRawDataClient(EServiceEndpointEnum.Earn);
      const tokensResponse = await client.post<
        IRecommendV2Response,
        IAxiosResponse<IRecommendV2Response>
      >(`/earn/v2/recommend`, { accounts: params });
      this.handleServerError({
        ...tokensResponse.data,
        requestId: tokensResponse.$requestId,
      });
      return tokensResponse.data.data;
    },
    {
      promise: true,
      maxAge: timerUtils.getTimeDurationMs({ seconds: 2 }),
      // Accounts arrive as a fresh array each call — key by content so the
      // 2s dedupe still works
      normalizer: (args) => JSON.stringify(args[0]),
    },
  );

  @backgroundMethod()
  async getEarnAvailableAccountsParams({
    accountId,
    networkId,
    indexedAccountId,
    requireComplete,
  }: {
    accountId: string;
    networkId: string;
    indexedAccountId?: string;
    requireComplete?: boolean;
  }) {
    const devSettings = await devSettingsPersistAtom.get();
    const enableTestEndpoint =
      devSettings.enabled && devSettings.settings?.enableTestEndpoint;

    const accounts = await this.getEarnAvailableAccounts({
      accountId,
      networkId,
      indexedAccountId,
      excludeTestNetwork: !enableTestEndpoint,
      requireComplete,
    });
    const accountParams: {
      networkId: string;
      accountAddress: string;
      publicKey?: string;
    }[] = [];

    const earnNetworkIds = getEarnNetworkIds({ enableTestEndpoint });

    earnNetworkIds.forEach((earnNetworkId) => {
      const account = accounts.find((i) => i.networkId === earnNetworkId);
      if (account?.apiAddress) {
        accountParams.push({
          accountAddress: account?.apiAddress,
          networkId: earnNetworkId,
          publicKey: account?.pub?.trim() || undefined,
        });
      }
    });

    const uniqueAccountParams = Array.from(
      new Map(
        accountParams.map((item) => [
          `${item.networkId}-${item.accountAddress}-${item.publicKey || ''}`,
          item,
        ]),
      ).values(),
    );
    return uniqueAccountParams;
  }

  /**
   * Phone positions page, Rewards tab: one stage of the wallet's ledger
   * rewards across every earn account and protocol (OK-61377). Ledger only —
   * the protocol rewards a position accrues on chain come from the
   * investment detail the page already holds, and on this page the response
   * replaces the ledger rows /v1/investment/airdrop-detail used to carry.
   */
  @backgroundMethod()
  async getRewardsPortfolio(params: {
    accountId: string;
    networkId: string;
    indexedAccountId?: string;
    stage: IEarnRewardsPortfolioStage;
    cursor?: string;
    limit?: number;
    /** the page's network filter; the server pages the filtered groups */
    networkIds?: string[];
  }): Promise<IEarnRewardsPortfolioResponse> {
    const {
      accountId,
      networkId,
      indexedAccountId,
      stage,
      cursor,
      limit,
      networkIds,
    } = params;
    const accounts = await this.getEarnAvailableAccountsParams({
      accountId,
      networkId,
      indexedAccountId,
    });
    if (accounts.length === 0) {
      return {
        asOf: Date.now(),
        stage,
        totals: { claimable: '0', pending: '0', rewards: '0' },
        groups: [],
      };
    }
    const client = await this.getClient(EServiceEndpointEnum.Earn);
    const resp = await client.post<{ data: IEarnRewardsPortfolioResponse }>(
      '/earn/v1/rewards/portfolio',
      {
        accounts,
        stage,
        ...(cursor ? { cursor } : {}),
        ...(limit ? { limit } : {}),
        ...(networkIds?.length ? { networkIds } : {}),
      },
    );
    return resp.data.data;
  }

  @backgroundMethod()
  async fetchAccountOverview(params: {
    accountId: string;
    networkId: string;
    indexedAccountId?: string;
  }) {
    const accounts = await this.getEarnAvailableAccountsParams(params);
    const client = await this.getRawDataClient(EServiceEndpointEnum.Earn);
    const overviewData = (
      await promiseAllSettledEnhanced(
        accounts.map(
          (account) => () =>
            client.get<{
              data: IEarnAccountResponse;
            }>(`/earn/v1/overview`, { params: account }),
        ),
        { continueOnError: true, concurrency: PROMISE_CONCURRENCY_LIMIT },
      )
    ).filter(Boolean) as {
      data: { data: IEarnAccountResponse };
    }[];

    const { totalFiatValue, earnings24h, hasClaimableAssets } =
      overviewData.reduce(
        (prev, item) => {
          prev.totalFiatValue = prev.totalFiatValue.plus(
            BigNumber(item?.data?.data?.totalFiatValue || 0),
          );
          prev.earnings24h = prev.earnings24h.plus(
            BigNumber(item?.data?.data?.earnings24h || 0),
          );
          prev.hasClaimableAssets =
            prev.hasClaimableAssets || !!item?.data?.data?.canClaim;
          return prev;
        },
        {
          totalFiatValue: BigNumber(0),
          earnings24h: BigNumber(0),
          hasClaimableAssets: false,
        },
      );

    return {
      totalFiatValue: totalFiatValue.toFixed(),
      earnings24h: earnings24h.toFixed(),
      hasClaimableAssets,
    };
  }

  @backgroundMethod()
  async fetchAllNetworkAssets({
    accountId,
    networkId,
    indexedAccountId,
  }: {
    accountId: string;
    networkId: string;
    indexedAccountId?: string;
  }) {
    const accounts = await this.getEarnAvailableAccountsParams({
      accountId,
      networkId,
      indexedAccountId,
    });
    return this.getAccountAsset(accounts);
  }

  @backgroundMethod()
  async fetchAllNetworkAssetsV2(params?: {
    accountId: string;
    networkId: string;
    indexedAccountId?: string;
  }) {
    // OK-59302: /earn/v2/recommend computes per-account balances
    // (available.text -> the "Balance" subtitle), so the request must carry
    // the wallet's per-network addresses. Calling it with an empty accounts
    // list made every recommended row show "Balance: 0".
    let accounts: {
      networkId: string;
      accountAddress: string;
      publicKey?: string;
    }[] = [];
    // An indexedAccountId alone is enough to resolve the per-network
    // addresses, and it is a real home state: the selected network may have
    // no address created yet, and all-network falls back to
    // `account === undefined` when the mocked account cannot be built. Gating
    // on accountId only would leave those users at "Balance: 0" while the
    // overview on the same page shows real numbers. Matches the sibling earn
    // paths (useEarnPortfolio / fetchAllNetworkAssets), which pass `''`.
    const hasAccountScope = Boolean(
      params?.networkId && (params?.accountId || params?.indexedAccountId),
    );
    if (params && hasAccountScope) {
      try {
        accounts = await this.getEarnAvailableAccountsParams({
          ...params,
          accountId: params.accountId || '',
        });
      } catch {
        accounts = [];
      }
    }
    return this._getAccountAssetV2(accounts);
  }

  @backgroundMethod()
  async fetchInvestmentDetail(
    list: {
      accountAddress: string;
      networkId: string;
      publicKey?: string;
    }[],
  ) {
    const client = await this.getClient(EServiceEndpointEnum.Earn);
    const response = await client.post<{
      data: IEarnInvestmentItem[];
    }>(`/earn/v1/investment/detail`, {
      list,
    });
    return response.data.data;
  }

  @backgroundMethod()
  async fetchInvestmentDetailV2(params: {
    publicKey?: string | undefined;
    vault?: string | undefined;
    ptAddress?: string | undefined;
    accountAddress: string;
    networkId: string;
    provider: string;
    symbol: string;
    kycAccountAddress?: string;
    accountId: string;
  }) {
    const client = await this.getClient(EServiceEndpointEnum.Earn);

    if (
      earnUtils.isEthenaProvider({ providerName: params.provider }) &&
      params.symbol?.toUpperCase() === 'USDE'
    ) {
      const ethenaKycAddress =
        await this.backgroundApi.serviceStaking.getEthenaKycAddress();
      if (ethenaKycAddress) {
        params.kycAccountAddress = ethenaKycAddress;
      }
    }

    const { accountId, ...rest } = params;

    const response = await client.get<{ data: IEarnInvestmentItemV2 }>(
      `/earn/v2/investment/detail`,
      {
        params: rest,
        headers:
          await this.backgroundApi.serviceAccountProfile._getWalletTypeHeader({
            accountId,
          }),
      },
    );

    return response.data.data;
  }

  /**
   * Phone positions page (OK-61377): one provider's positions on one network
   * for one account, in the wallet DeFi Portfolio contract. Same scope and
   * headers as the batch investment detail, so the server caches per client.
   */
  @backgroundMethod()
  async getPortfolioPositions(params: {
    accountId: string;
    accountAddress: string;
    networkId: string;
    provider: string;
    publicKey?: string;
  }): Promise<IEarnPortfolioPositionsResponse> {
    const client = await this.getClient(EServiceEndpointEnum.Earn);
    const { accountId, accountAddress, networkId, provider, publicKey } =
      params;
    // Explicit body: the server rejects unknown fields, and callers pass
    // richer request objects.
    const body = {
      accountAddress,
      networkId,
      provider,
      ...(publicKey ? { publicKey } : {}),
      // Spark's and Native's ledger rewards on their holdings, marked
      // `source: 'ledger'`; the Rewards totals leave those rows out.
      withLedgerRewards: true,
    };
    const response = await client.post<{
      data: IEarnPortfolioPositionsResponse;
    }>('/earn/v1/portfolio/positions', body, {
      headers:
        await this.backgroundApi.serviceAccountProfile._getWalletTypeHeader({
          accountId,
        }),
    });
    return response.data.data;
  }

  /**
   * EARN_CLIENT_FEATURES (PORT-01): whether to ask an endpoint that may not be
   * live yet. Read in the background only; the developer-mode force switch
   * turns every feature on, past the remote value and the session breaker.
   */
  private async isEarnClientFeatureEnabled(
    feature: IEarnClientFeature,
  ): Promise<boolean> {
    if (
      getDevSettingsForceEarnClientFeatures(await devSettingsPersistAtom.get())
    ) {
      return true;
    }
    if (this.earnClientFeaturesOff.has(feature)) {
      return false;
    }
    const features =
      await this.backgroundApi.serviceSetting.getEarnClientFeatures();
    return features[feature] === true;
  }

  // An endpoint this backend does not serve turns the feature off for the
  // session, so a key turned on too early costs one request. A request the
  // server turns down (400, INVALID_REQUEST, TOO_MANY_*) fails on its own.
  private tripEarnClientFeature(
    feature: IEarnClientFeature,
    error: unknown,
  ): boolean {
    if (!isEarnServerErrorUnserved(readEarnServerError(error))) {
      return false;
    }
    this.earnClientFeaturesOff.add(feature);
    this.logEarnClientFeature(feature, 'endpointUnavailable', error);
    return true;
  }

  private logEarnClientFeature(
    feature: IEarnClientFeature,
    reason: string,
    error?: unknown,
  ) {
    defaultLogger.staking.page.workflowDiagnostic(
      { flow: 'earn', step: feature, reason },
      error,
    );
  }

  // One read per key at a time, reused until its max age; `load` settles
  // every failure itself
  private readTimedEntry<T>(
    cache: Map<string, IEarnTimedEntry<T>>,
    key: string,
    load: () => Promise<{ value?: T; maxAgeMs: number }>,
  ): Promise<T | undefined> {
    const cached = cache.get(key);
    if (cached?.inFlight) {
      return cached.inFlight;
    }
    if (cached && Date.now() < cached.expiresAt) {
      return Promise.resolve(cached.value);
    }
    const inFlight = load().then(
      ({ value, maxAgeMs }) => {
        setBoundedEntry(cache, key, {
          value,
          expiresAt: Date.now() + maxAgeMs,
        });
        return value;
      },
      () => {
        cache.delete(key);
        return undefined;
      },
    );
    setBoundedEntry(cache, key, { expiresAt: 0, inFlight });
    return inFlight;
  }

  /**
   * Total earned (PORT-01, BACKEND-REQUIREMENTS §3): the account's, or with
   * `positions` a vault or reserve page's. Undefined while
   * EARN_CLIENT_FEATURES.portfolioEarnings is off, before a first good
   * response, or when no complete request can be made, so the screens keep
   * the 24h estimate; it never throws, so no error toast reaches the UI.
   *
   * A scope (account, currency, network filter, positions) is asked at most
   * once a minute (§3.6), an earlier call getting what is held; `refresh`,
   * sent only after the user's own order settles, skips that wait but not a
   * RATE_LIMITED retryAfterMs. A failed request keeps the scope's last good
   * response. Held in the background runtime's memory only.
   */
  @backgroundMethod()
  async getPortfolioEarnings(params: {
    accountId: string;
    networkId: string;
    indexedAccountId?: string;
    /**
     * The account's addresses as the page read them: an external wallet keeps
     * its id across addresses, and each address holds its own answer
     */
    accountScope?: string;
    /** My portfolio's network filter; omitted or empty: every network */
    networkIds?: string[];
    /** a vault or reserve page's positions, at most 20; the account's own */
    positions?: IEarnPositionKey[];
    /** only once after the user's own order settles */
    refresh?: boolean;
  }): Promise<IEarnEarningsResponse | undefined> {
    try {
      if (!(await this.isEarnClientFeatureEnabled('portfolioEarnings'))) {
        this.portfolioEarnings.clear();
        return undefined;
      }
      const { accountId, networkId, indexedAccountId, refresh } = params;
      const { currencyInfo } = await settingsPersistAtom.get();
      const scope: IEarnPortfolioEarningsScope = {
        accountId,
        networkId,
        indexedAccountId,
        currency: currencyInfo.id,
        networkIds: params.networkIds?.length
          ? Array.from(new Set(params.networkIds)).toSorted()
          : undefined,
        positions: params.positions?.length
          ? normalizeEarnPositionKeys(params.positions)
          : undefined,
      };
      const key = stringUtils.stableStringify({
        ...scope,
        accountScope: params.accountScope,
      });
      const entry = this.portfolioEarnings.get(key);
      const now = Date.now();
      if (entry?.retryAt !== undefined && now < entry.retryAt) {
        return entry.response;
      }
      // A refresh joins only a refresh: a plain request may predate the order
      if (entry?.inFlight && (!refresh || entry.inFlightRefresh)) {
        return await entry.inFlight;
      }
      if (
        entry &&
        !refresh &&
        now < entry.requestedAt + EARN_EARNINGS_MIN_INTERVAL_MS
      ) {
        return entry.response;
      }
      return await this.requestPortfolioEarnings(
        key,
        entry,
        scope,
        Boolean(refresh),
      );
    } catch (error) {
      this.logEarnClientFeature('portfolioEarnings', 'requestFailed', error);
      return undefined;
    }
  }

  private requestPortfolioEarnings(
    key: string,
    previous: IEarnPortfolioEarningsEntry | undefined,
    scope: IEarnPortfolioEarningsScope,
    refresh: boolean,
  ): Promise<IEarnEarningsResponse | undefined> {
    this.portfolioEarningsRequestSeq += 1;
    const seq = this.portfolioEarningsRequestSeq;
    const entry: IEarnPortfolioEarningsEntry = previous ?? {
      responseSeq: 0,
      requestedAt: 0,
    };
    const inFlight = this.postPortfolioEarnings(scope, refresh)
      .then(
        (response) => {
          entry.retryAt = undefined;
          if (response && seq > entry.responseSeq) {
            entry.response = response;
            entry.responseSeq = seq;
          }
          return entry.response;
        },
        (error: unknown) => {
          if (this.tripEarnClientFeature('portfolioEarnings', error)) {
            this.portfolioEarnings.clear();
            return undefined;
          }
          const info = readEarnServerError(error);
          if (isEarnServerErrorRateLimited(info)) {
            entry.retryAt =
              Date.now() +
              Math.max(info.retryAfterMs ?? 0, EARN_EARNINGS_MIN_INTERVAL_MS);
          }
          this.logEarnClientFeature(
            'portfolioEarnings',
            'requestFailed',
            error,
          );
          return entry.response;
        },
      )
      .finally(() => {
        if (entry.inFlightSeq === seq) {
          entry.inFlight = undefined;
          entry.inFlightSeq = undefined;
          entry.inFlightRefresh = undefined;
        }
      });
    entry.requestedAt = Date.now();
    entry.inFlight = inFlight;
    entry.inFlightSeq = seq;
    entry.inFlightRefresh = refresh;
    setBoundedEntry(this.portfolioEarnings, key, entry);
    return inFlight;
  }

  // Undefined without a request when the accounts cannot be named in full
  private async postPortfolioEarnings(
    scope: IEarnPortfolioEarningsScope,
    refresh: boolean,
  ): Promise<IEarnEarningsResponse | undefined> {
    const { accountId, networkId, indexedAccountId, networkIds, positions } =
      scope;
    let accounts: IEarnEarningsRequest['accounts'];
    try {
      // The account's total needs every Earn network's address, or the
      // server would call a total complete for part of the wallet
      accounts = await this.getEarnAvailableAccountsParams({
        accountId,
        networkId,
        indexedAccountId,
        requireComplete: !positions,
      });
    } catch (error) {
      this.logEarnClientFeature(
        'portfolioEarnings',
        'accountsIncomplete',
        error,
      );
      return undefined;
    }
    if (positions) {
      const isOwn = (
        account: IEarnEarningsRequest['accounts'][number],
        position: IEarnPositionKey,
      ) =>
        account.networkId === position.networkId &&
        normalizeEarnAddress(account.networkId, account.accountAddress) ===
          position.accountAddress;
      if (
        !positions.every((position) =>
          accounts.some((account) => isOwn(account, position)),
        )
      ) {
        this.logEarnClientFeature('portfolioEarnings', 'notOwnPosition');
        return undefined;
      }
      // A page's positions go with their own accounts only
      accounts = accounts.filter((account) =>
        positions.some((position) => isOwn(account, position)),
      );
    }
    if (
      !accounts.length ||
      accounts.length > EARN_EARNINGS_MAX_ACCOUNTS ||
      (positions?.length ?? 0) > EARN_EARNINGS_MAX_POSITIONS
    ) {
      this.logEarnClientFeature('portfolioEarnings', 'requestLimits');
      return undefined;
    }
    // Explicit body: the server rejects unknown fields
    const body: IEarnEarningsRequest = {
      accounts,
      ...(networkIds ? { networkIds } : {}),
      ...(positions ? { positions, include: ['positions'] } : {}),
      ...(refresh ? { refresh: true } : {}),
    };
    const client = await this.getClient(EServiceEndpointEnum.Earn);
    const response = await client.post<{ data?: unknown }>(
      '/earn/v1/portfolio/earnings',
      body,
      {
        headers:
          await this.backgroundApi.serviceAccountProfile._getWalletTypeHeader({
            accountId,
          }),
      },
    );
    const earnings = parseEarnEarningsResponse(response.data?.data);
    // Figures in another currency than the one asked for are not shown
    if (
      !earnings ||
      earnings.currency.toLowerCase() !== scope.currency.toLowerCase()
    ) {
      this.logEarnClientFeature('portfolioEarnings', 'invalidResponse');
      return undefined;
    }
    return earnings;
  }

  /**
   * Whether an action would be sponsored, read before an amount is known
   * (B8): only the deposit guide's step count uses it; the form reads
   * estimate-fee's sponsor block. Undefined, read as not sponsored, while
   * EARN_CLIENT_FEATURES.sponsorEligibility is off, on any failure, and for a
   * malformed or expired answer. A good answer is reused until it expires, at
   * most 5 minutes; anything else for a minute.
   */
  @backgroundMethod()
  async getSponsorEligibility(params: {
    networkId: string;
    accountAddress: string;
    provider: string;
    symbol: string;
    vault?: string;
    reserveAddress?: string;
    action: IEarnSponsorAction;
  }): Promise<IEarnSponsorEligibility | undefined> {
    try {
      if (!(await this.isEarnClientFeatureEnabled('sponsorEligibility'))) {
        this.sponsorEligibilityReads.clear();
        return undefined;
      }
      const { vault, reserveAddress } = params;
      // These parameters only: no wallet type, no OneKey ID token
      const query = {
        networkId: params.networkId,
        accountAddress: params.accountAddress,
        provider: params.provider,
        symbol: params.symbol,
        ...(vault ? { vault } : {}),
        ...(reserveAddress ? { reserveAddress } : {}),
        action: params.action,
      };
      return await this.readTimedEntry(
        this.sponsorEligibilityReads,
        stringUtils.stableStringify(query),
        async () => {
          try {
            const client = await this.getClient(EServiceEndpointEnum.Earn);
            const response = await client.get<{ data?: unknown }>(
              '/earn/v1/sponsor/eligibility',
              { params: query },
            );
            const now = Date.now();
            const eligibility = parseEarnSponsorEligibility(
              response.data?.data,
              now,
            );
            if (!eligibility) {
              this.logEarnClientFeature(
                'sponsorEligibility',
                'invalidResponse',
              );
              return { maxAgeMs: EARN_GATED_READ_MAX_AGE_MS };
            }
            return {
              value: eligibility,
              maxAgeMs: getEarnSponsorEligibilityMaxAgeMs(eligibility, now),
            };
          } catch (error) {
            if (!this.tripEarnClientFeature('sponsorEligibility', error)) {
              this.logEarnClientFeature(
                'sponsorEligibility',
                'requestFailed',
                error,
              );
            }
            return { maxAgeMs: EARN_GATED_READ_MAX_AGE_MS };
          }
        },
      );
    } catch (error) {
      this.logEarnClientFeature('sponsorEligibility', 'requestFailed', error);
      return undefined;
    }
  }

  /**
   * The withdraw ways before an amount is typed (B17): wait, fee rate and
   * liquidity per way, for the empty withdraw form; the quote takes over once
   * there is an amount. Undefined while
   * EARN_CLIENT_FEATURES.withdrawWaysPreview is off, on any failure, and for
   * a malformed or empty answer. Each read is reused for a minute.
   */
  @backgroundMethod()
  async getWithdrawWays(params: {
    networkId: string;
    provider: string;
    symbol: string;
    vault?: string;
    accountAddress: string;
  }): Promise<IEarnWithdrawWay[] | undefined> {
    try {
      if (!(await this.isEarnClientFeatureEnabled('withdrawWaysPreview'))) {
        this.withdrawWaysReads.clear();
        return undefined;
      }
      const { vault } = params;
      const query = {
        networkId: params.networkId,
        provider: params.provider,
        symbol: params.symbol,
        ...(vault ? { vault } : {}),
        accountAddress: params.accountAddress,
      };
      return await this.readTimedEntry(
        this.withdrawWaysReads,
        stringUtils.stableStringify(query),
        async () => {
          try {
            const client = await this.getClient(EServiceEndpointEnum.Earn);
            const response = await client.get<{ data?: unknown }>(
              '/earn/v1/withdraw/ways',
              { params: query },
            );
            const ways = parseEarnWithdrawWays(response.data?.data);
            if (!ways) {
              this.logEarnClientFeature(
                'withdrawWaysPreview',
                'invalidResponse',
              );
            }
            return { value: ways, maxAgeMs: EARN_GATED_READ_MAX_AGE_MS };
          } catch (error) {
            if (!this.tripEarnClientFeature('withdrawWaysPreview', error)) {
              this.logEarnClientFeature(
                'withdrawWaysPreview',
                'requestFailed',
                error,
              );
            }
            return { maxAgeMs: EARN_GATED_READ_MAX_AGE_MS };
          }
        },
      );
    } catch (error) {
      this.logEarnClientFeature('withdrawWaysPreview', 'requestFailed', error);
      return undefined;
    }
  }

  @backgroundMethod()
  async fetchInvestmentBatchDetail(params: {
    publicKey?: string | undefined;
    accountAddress: string;
    networkId: string;
    provider: string;
    accountId: string;
  }) {
    const client = await this.getClient(EServiceEndpointEnum.Earn);
    const { accountId, ...rest } = params;

    const response = await client.post<{
      data: IEarnBatchInvestmentDetailResponse;
    }>(`/earn/v1/investment/batch/detail`, rest, {
      headers:
        await this.backgroundApi.serviceAccountProfile._getWalletTypeHeader({
          accountId,
        }),
    });

    return response.data.data;
  }

  @backgroundMethod()
  async fetchAirdropInvestmentDetail(params: {
    publicKey?: string | undefined;
    vault?: string | undefined;
    ptAddress?: string | undefined;
    accountAddress: string;
    networkId: string;
    provider: string;
    symbol: string;
    accountId: string;
  }) {
    const client = await this.getClient(EServiceEndpointEnum.Earn);

    const { accountId, ...rest } = params;

    const headers =
      await this.backgroundApi.serviceAccountProfile._getWalletTypeHeader({
        accountId,
      });
    try {
      const response = await client.get<{ data: IEarnAirdropInvestmentItemV2 }>(
        '/earn/v1/investment/airdrop-detail',
        { params: rest, headers },
      );
      if (!response.data.data) {
        throw new OneKeyLocalError('Missing airdrop investment detail');
      }
      return response.data.data;
    } catch (error) {
      if (
        error instanceof OneKeyServerApiError &&
        error.code === 70_018 &&
        params.networkId === getNetworkIdsMap().eth &&
        params.provider.toLowerCase() === 'pendle' &&
        params.symbol === 'USDe' &&
        params.vault?.toLowerCase() === EthereumSUSDe.toLowerCase() &&
        !params.ptAddress &&
        // An unavailable second read leaves the original detail error in force.
        (await this.isEmptyEthenaCooldown(params.accountAddress).catch(
          () => false,
        ))
      ) {
        return null;
      }
      throw error;
    }
  }

  private async isEmptyEthenaCooldown(accountAddress: string) {
    // This legacy Pendle entry only represents the account's sUSDe cooldown.
    // Its amount stays in the contract after the wallet's token balance is zero.
    const { Interface } = await import('@ethersproject/abi');
    const contract = new Interface([
      'function cooldowns(address) view returns (uint104 cooldownEnd, uint152 underlyingAmount)',
    ]);
    const method = 'cooldowns';
    const [read] = await this.backgroundApi.serviceDApp.proxyRPCCall<unknown>({
      networkId: getNetworkIdsMap().eth,
      origin: 'onekey://earn',
      request: {
        id: 0,
        jsonrpc: '2.0',
        method: 'eth_call',
        params: [
          {
            to: EthereumSUSDe,
            data: contract.encodeFunctionData(method, [accountAddress]),
          },
          'latest',
        ],
      },
    });
    const result = await read;
    if (typeof result !== 'string' || result.length !== 130) return false;
    const [cooldownEnd] = contract.decodeFunctionResult(method, result);
    // Require an exact ABI tuple with zero principal, including canonical padding.
    return (
      contract.encodeFunctionResult(method, [cooldownEnd, 0]) ===
      result.toLowerCase()
    );
  }

  _getAvailableAssets = memoizee(
    async ({ type }: { type?: EAvailableAssetsTypeEnum }) => {
      const client = await this.getRawDataClient(EServiceEndpointEnum.Earn);
      const resp = await client.get<
        IAvailableAssetsResponse,
        IAxiosResponse<IAvailableAssetsResponse>
      >(`/earn/v1/available-assets`, {
        params: {
          type,
        },
      });

      this.handleServerError({
        ...resp.data,
        requestId: resp.$requestId,
      });
      return resp.data.data.assets;
    },
    {
      promise: true,
      maxAge: timerUtils.getTimeDurationMs({ minute: 5 }),
    },
  );

  @backgroundMethod()
  async getAvailableAssets({ type }: { type?: EAvailableAssetsTypeEnum } = {}) {
    return this._getAvailableAssets({ type });
  }

  @backgroundMethod()
  async clearAvailableAssetsCache() {
    void this._getAvailableAssets.clear();
    this.availableAssetsV2Reads.clear();
    this.catalogReads.clear();
    this.catalogVaults.clear();
    this.holdingReads.clear();
    this.borrowLoanPairReads.clear();
  }

  @backgroundMethod()
  async getEarnPageBannerList({
    theme,
  }: {
    theme: IEarnBannerTheme;
  }): Promise<IEarnPageBannerListItem[]> {
    const client = await this.getClient(EServiceEndpointEnum.Earn);
    const response = await client.get<{
      data: IEarnPageBannerListItem[];
    }>('/earn/v1/banner/list');
    // The common request interceptor sends the same active theme to the
    // server. Keep this local guard as well so a malformed or stale response
    // cannot be rendered or persisted under the current theme cache key.
    const list = response.data.data.filter((banner) => banner.theme === theme);
    // Persist so the next cold start paints at the right height instead of
    // expanding once this request lands (OK-60299).
    //
    // Deliberately not awaited. earnExtra runs with enableCache = false, so
    // setRawData is a full read-modify-write — getItem + JSON.parse of the
    // whole record, then stringify + setItem, all under the entity's shared
    // mutex — which on native is real AsyncStorage IO. Awaiting it put that on
    // the return path of a request the UI is blocked on, once per tab switch
    // and once per pull-to-refresh. Skipping an unchanged write keeps the
    // common case off the disk entirely, and off the mutex that
    // setEthenaKycAddresses and markFirstOperation also queue on.
    //
    // Concurrent requests can still land out of order here, so the record may
    // trail the newest response by one round. That only costs the next cold
    // start a stale first paint, which the request behind it corrects.
    void (async () => {
      try {
        const previous =
          await this.backgroundApi.simpleDb.earnExtra.getPageBannerListCache(
            theme,
          );
        if (
          previous.isThemeScoped &&
          stringUtils.stableStringify(previous.list) ===
            stringUtils.stableStringify(list)
        ) {
          return;
        }
        await this.backgroundApi.simpleDb.earnExtra.setPageBannerList({
          theme,
          pageBannerList: list,
        });
      } catch {
        // A cache write must never surface to the caller.
      }
    })();
    return list;
  }

  @backgroundMethod()
  async getEarnPageBannerListFromCache({
    theme,
  }: {
    theme: IEarnBannerTheme;
  }): Promise<{
    list: IEarnPageBannerListItem[];
    isCacheHit: boolean;
  }> {
    const cache =
      await this.backgroundApi.simpleDb.earnExtra.getPageBannerListCache(theme);
    return {
      list: cache.list,
      isCacheHit: cache.isThemeScoped || cache.list.length > 0,
    };
  }

  private managePageReads = new Map<
    string,
    ISharedAsyncRead<IEarnManagePageResponse>
  >();

  private catalogReads = new Map<string, ISharedAsyncRead<IEarnCatalog>>();
  private holdingReads = new Map<
    string,
    ISharedAsyncRead<IEarnHoldingResponse>
  >();

  @backgroundMethod()
  async getEarnCatalog({
    networkIds = [],
    refresh,
  }: { networkIds?: string[]; refresh?: boolean } = {}) {
    const client = await this.getClient(EServiceEndpointEnum.Earn);
    const networks = [...new Set(networkIds)].toSorted();
    const key = await this.getSharedEarnReadKey(
      client.defaults.baseURL,
      networks,
    );
    if (refresh) this.catalogReads.delete(key);
    return shareAsyncRead(
      this.catalogReads,
      key,
      async () => {
        const resp = await client.get<{ data: unknown }>(
          '/earn/v1/earn-catalog',
          {
            params: networks.length ? { networkIds: networks } : undefined,
            paramsSerializer: { indexes: null },
          },
        );
        const data = parseEarnCatalog(resp.data.data);
        this.rememberEarnCatalogOffers(
          data.items.flatMap((item) => item.offers),
          client.defaults?.baseURL,
        );
        return data;
      },
      () => 20_000,
    );
  }

  @backgroundMethod()
  async getHoldingEarn(params: {
    accountId: string;
    indexedAccountId?: string;
    networkId: string;
    refresh?: boolean;
  }) {
    const { accountId, indexedAccountId, networkId, refresh } = params;
    const resolved = await this.getEarnAvailableAccountsParams({
      accountId,
      indexedAccountId,
      networkId,
      requireComplete: true,
    });
    const accounts = toEarnBatchAccounts(resolved);
    if (!accounts.length) return { currency: '', items: [] };
    // Splitting an account set would change the server's cross-chain yield threshold.
    if (accounts.length > 50)
      throw new OneKeyLocalError('Too many accounts for holding earn');
    const client = await this.getClient(EServiceEndpointEnum.Earn);
    const key = await this.getSharedEarnReadKey(client.defaults.baseURL, [
      accountId,
      indexedAccountId,
      accounts,
    ]);
    if (refresh) this.holdingReads.delete(key);
    return shareAsyncRead(
      this.holdingReads,
      key,
      async () => {
        const resp = await client.post<{ data: unknown }>(
          '/earn/v1/holding-earn',
          { accounts },
        );
        const data = parseEarnHoldings(resp.data.data);
        this.rememberEarnCatalogOffers(
          data.items.flatMap((item) => item.protocols),
          client.defaults?.baseURL,
        );
        return data;
      },
      () => 20_000,
    );
  }

  private availableAssetsV2Reads = new Map<
    string,
    ISharedAsyncRead<IEarnAvailableAssetV2[]>
  >();

  private borrowReserveDisplayReads = new Map<
    string,
    ISharedAsyncRead<IBorrowReserveItem>
  >();

  private async getSharedEarnReadKey(
    endpoint: string | undefined,
    scope?: unknown,
  ) {
    const { currencyInfo, locale, theme } = await settingsPersistAtom.get();
    return stringUtils.stableStringify([
      endpoint,
      currencyInfo?.id,
      locale,
      theme,
      scope,
    ]);
  }

  @backgroundMethod()
  async getAvailableAssetsV2() {
    const client = await this.getRawDataClient(EServiceEndpointEnum.Earn);
    const key = await this.getSharedEarnReadKey(client.defaults?.baseURL);
    return shareAsyncRead(
      this.availableAssetsV2Reads,
      key,
      async () => {
        const resp = await client.get<
          IAvailableAssetsResponseV2,
          IAxiosResponse<IAvailableAssetsResponseV2>
        >(`/earn/v2/available-assets`);
        this.handleServerError({
          ...resp.data,
          requestId: resp.$requestId,
        });
        return resp.data.data.assets;
      },
      (assets) => (assets?.length > 0 ? EARN_DISPLAY_NAVIGATION_REUSE_MS : 0),
    );
  }

  handleServerError(data: {
    code?: string | number;
    message?: string;
    requestId?: string;
    disableAutoToast?: boolean;
  }) {
    if (data.code !== undefined && Number(data.code) !== 0 && data.message) {
      throw new OneKeyServerApiError({
        autoToast: !data.disableAutoToast,
        disableFallbackMessage: true,
        code: Number(data.code),
        message: data.message,
        requestId: data.requestId,
      });
    }
  }

  @backgroundMethod()
  async checkAmount({
    networkId,
    accountId,
    symbol,
    provider,
    action,
    withdrawAll,
    amount,
    protocolVault,
    identity,
    inputTokenAddress,
    outputTokenAddress,
    slippage,
    stakeType,
    withdrawType,
  }: {
    accountId?: string;
    networkId?: string;
    symbol?: string;
    provider?: string;
    action: ECheckAmountActionType;
    withdrawAll: boolean;
    amount?: string;
    protocolVault?: string;
    identity?: string;
    inputTokenAddress?: string;
    outputTokenAddress?: string;
    slippage?: number;
    stakeType?: IEarnStakeType;
    withdrawType?: IEarnWithdrawType;
  }) {
    if (!networkId || !accountId || !provider) {
      throw new OneKeyLocalError(
        'networkId or accountId or provider not found',
      );
    }
    const shouldSendProtocolVault = earnUtils.shouldSendEarnProtocolVault({
      providerName: provider,
    });
    const vault = await vaultFactory.getVault({ networkId, accountId });
    const account = await vault.getAccount();
    const client = await this.getRawDataClient(EServiceEndpointEnum.Earn);
    const amountNumber = BigNumber(amount || 0);
    const result = await client.get<
      ICheckAmountResponse,
      IAxiosResponse<ICheckAmountResponse>
    >(`/earn/v1/check-amount`, {
      params: {
        networkId,
        accountAddress: account.address,
        symbol,
        provider: provider || '',
        action,
        amount: amountNumber.isNaN() ? '0' : amountNumber.toFixed(),
        vault: shouldSendProtocolVault ? protocolVault : '',
        withdrawAll,
        identity,
        inputTokenAddress,
        outputTokenAddress,
        slippage,
        stakeType,
        withdrawType,
      },
    });
    return result.data;
  }

  @backgroundMethod()
  async getStakingConfigs({
    networkId,
    symbol,
    provider,
  }: {
    networkId: string;
    symbol: string;
    provider: string;
  }) {
    const providerKey = earnUtils.getEarnProviderEnumKey(provider);
    if (!providerKey) {
      return null;
    }

    const vaultSettings =
      await this.backgroundApi.serviceNetwork.getVaultSettings({ networkId });
    const allStakingConfig = vaultSettings.stakingConfig;
    if (!allStakingConfig) {
      return null;
    }

    const stakingConfig = allStakingConfig[networkId];
    if (!stakingConfig) {
      return null;
    }

    const providerConfig = stakingConfig.providers[providerKey];
    if (!providerConfig) {
      return null;
    }

    // Pendle is vault-based with a backend-driven symbol set.
    // All Pendle symbols share the same flow config, no per-token lookup needed.
    if (earnUtils.isPendleProvider({ providerName: provider })) {
      return pendleFlowConfig;
    }

    const tokenSymbol = symbol as ISupportedSymbol;
    const isProviderSupportedSymbol =
      providerConfig.supportedSymbols.includes(tokenSymbol);
    const configuredFlow = isProviderSupportedSymbol
      ? providerConfig.configs[tokenSymbol]
      : undefined;
    return configuredFlow ?? null;
  }

  /**
   * The deposit token each item's staking config names, in one call instead
   * of one per row: the lookup of getStakingConfigs, kept where the flow is
   * enabled and names a token, else null (TOKENS-03)
   */
  @backgroundMethod()
  async getStakingConfigTokenAddresses(
    items: { networkId: string; provider: string; symbol: string }[],
  ): Promise<(string | null)[]> {
    return Promise.all(
      items.map(async (item) => {
        const config = await this.getStakingConfigs(item);
        return config?.enabled && config.tokenAddress
          ? config.tokenAddress
          : null;
      }),
    );
  }

  @backgroundMethod()
  async findSymbolByTokenAddress({
    networkId,
    tokenAddress,
  }: {
    networkId: string;
    tokenAddress: string;
  }) {
    const vaultSettings =
      await this.backgroundApi.serviceNetwork.getVaultSettings({ networkId });

    const allStakingConfig = vaultSettings.stakingConfig;
    if (!allStakingConfig) {
      return null;
    }

    const stakingConfig = allStakingConfig[networkId];
    if (!stakingConfig) {
      return null;
    }

    const normalizedTokenAddress = tokenAddress.toLowerCase();

    const providerEntries = Object.entries(stakingConfig.providers).filter(
      ([, providerConfig]) => providerConfig !== undefined,
    );

    for (const [provider, providerConfig] of providerEntries) {
      const symbolEntry = Object.entries(providerConfig.configs).find(
        ([, config]) =>
          config &&
          config.tokenAddress.toLowerCase() === normalizedTokenAddress &&
          config.enabled,
      );

      if (symbolEntry) {
        const [symbol] = symbolEntry;
        return {
          symbol: symbol as ISupportedSymbol,
          provider: provider as EEarnProviderEnum,
        };
      }
    }

    return null;
  }

  @backgroundMethod()
  async getEarnAccount(params: {
    accountId: string;
    networkId: string;
    indexedAccountId?: string;
    deriveType?: IAccountDeriveTypes;
    btcOnlyTaproot?: boolean;
  }) {
    const {
      accountId,
      networkId,
      indexedAccountId,
      deriveType: requestedDeriveType,
      btcOnlyTaproot,
    } = params;
    if (!accountId && !indexedAccountId) {
      return null;
    }
    if (networkUtils.isAllNetwork({ networkId })) {
      throw new OneKeyLocalError('networkId should not be all network');
    }
    if (networkUtils.isAllNetwork({ networkId }) && !indexedAccountId) {
      throw new OneKeyLocalError('indexedAccountId should be provided');
    }
    if (accountUtils.isOthersAccount({ accountId }) || !indexedAccountId) {
      let account: INetworkAccount | null = null;
      try {
        account = await this.backgroundApi.serviceAccount.getAccount({
          accountId,
          networkId,
        });
      } catch (_e) {
        return null;
      }
      if (
        networkUtils.isBTCNetwork(networkId) &&
        btcOnlyTaproot &&
        !isTaprootAddress(account?.address)
      ) {
        return null;
      }
      const accountAddress =
        await this.backgroundApi.serviceAccount.getAccountAddressForApi({
          networkId,
          accountId,
        });
      const walletId = accountUtils.getWalletIdFromAccountId({
        accountId: account.id,
      });
      return {
        walletId,
        accountId: account.id,
        networkId,
        accountAddress,
        account,
      };
    }
    try {
      const globalDeriveType =
        requestedDeriveType ??
        (await this.backgroundApi.serviceNetwork.getGlobalDeriveTypeOfNetwork({
          networkId,
        }));
      let deriveType = globalDeriveType;
      // only support taproot for earn
      if (networkUtils.isBTCNetwork(networkId) && btcOnlyTaproot) {
        deriveType = 'BIP86';
      }
      const networkAccount =
        await this.backgroundApi.serviceAccount.getNetworkAccount({
          accountId: undefined,
          indexedAccountId,
          networkId,
          deriveType,
        });
      const accountAddress =
        await this.backgroundApi.serviceAccount.getAccountAddressForApi({
          networkId,
          accountId: networkAccount.id,
        });
      const walletId = accountUtils.getWalletIdFromAccountId({
        accountId: networkAccount.id,
      });
      return {
        walletId,
        accountId: networkAccount.id,
        networkId,
        accountAddress,
        account: networkAccount,
      };
    } catch (_e) {
      // ignore error
      return null;
    }
  }

  @backgroundMethod()
  async getUnbondingDelegationList(params: {
    accountAddress: string;
    provider: string;
    networkId: string;
    symbol: string;
  }) {
    const client = await this.getClient(EServiceEndpointEnum.Earn);
    const resp = await client.get<{
      data: {
        delegations: IEarnUnbondingDelegationList;
      };
    }>(`/earn/v1/unbonding-delegation/list`, {
      params,
    });
    return resp.data.data.delegations;
  }

  // Memoized for a short window so concurrent Earn account callers collapse
  // into a single backend roundtrip instead of each firing their own
  // serviceAllNetwork.getAllNetworkAccounts() call on every tab switch.
  // CDP profile showed 3-4 redundant calls per Wallet/Earn focus producing
  // ~700ms of cumulative CPU work in ServiceAllNetwork.
  private _getEarnAvailableAccounts = memoizee(
    async (params: {
      accountId: string;
      networkId: string;
      indexedAccountId?: string;
      excludeTestNetwork?: boolean;
      requireComplete?: boolean;
    }) => {
      const { accountId, networkId } = params;
      const { accountsInfo } =
        await this.backgroundApi.serviceAllNetwork.getAllNetworkAccounts({
          accountId,
          networkId,
          indexedAccountId: params.indexedAccountId,
          fetchAllNetworkAccounts: accountUtils.isOthersAccount({ accountId })
            ? undefined
            : true,
          excludeTestNetwork: params.excludeTestNetwork,
          // Cache the validated result here, so retry can re-read incomplete addresses.
          skipCache: params.requireComplete,
          requireComplete: params.requireComplete,
        });

      // Check if the wallet is using BTC-only firmware
      const walletId = accountUtils.getWalletIdFromAccountId({ accountId });
      let isBtcOnlyFirmware = false;
      if (walletId && accountUtils.isHwWallet({ walletId })) {
        isBtcOnlyFirmware =
          await this.backgroundApi.serviceAccount.isBtcOnlyFirmwareByWalletId({
            walletId,
          });
      }

      const earnNetworks = params.requireComplete
        ? getEarnNetworkIds({ enableTestEndpoint: !params.excludeTestNetwork })
        : undefined;
      return accountsInfo.filter((account) => {
        const isBitcoin = networkUtils.isBTCNetwork(account.networkId);
        if (isBtcOnlyFirmware && !isBitcoin) {
          return false;
        }
        const isEligibleDerivation =
          !isBitcoin || !account.deriveType || account.deriveType === 'BIP86';
        if (
          earnNetworks?.includes(account.networkId) &&
          account.accountId &&
          isEligibleDerivation &&
          !account.apiAddress
        ) {
          throw new OneKeyLocalError('Earn account address is unavailable');
        }
        if (isBitcoin && !isTaprootAddress(account.apiAddress)) {
          return false;
        }
        return true;
      });
    },
    {
      promise: true,
      maxAge: timerUtils.getTimeDurationMs({ seconds: 10 }),
    },
  );

  @backgroundMethod()
  async getEarnAvailableAccounts(params: {
    accountId: string;
    networkId: string;
    indexedAccountId?: string;
    excludeTestNetwork?: boolean;
    requireComplete?: boolean;
  }) {
    return this._getEarnAvailableAccounts(params);
  }

  _getFAQListForHome = memoizee(
    async () => {
      const client = await this.getClient(EServiceEndpointEnum.Earn);
      const resp = await client.get<{
        data: {
          list: IEarnFAQList;
        };
      }>(`/earn/v1/faq/list`);
      return resp.data.data.list;
    },
    {
      promise: true,
      maxAge: timerUtils.getTimeDurationMs({ minute: 1 }),
    },
  );

  @backgroundMethod()
  async getFAQListForHome() {
    return this._getFAQListForHome();
  }

  @backgroundMethod()
  async getFAQList(params: { provider: string; symbol: string }) {
    const client = await this.getClient(EServiceEndpointEnum.Earn);
    const resp = await client.get<{
      data: {
        list: IEarnFAQList;
      };
    }>(`/earn/v1/faq/list`, {
      params,
    });
    return resp.data.data.list;
  }

  @toastIfError()
  @backgroundMethod()
  async buildInternalDappTx({
    accountId,
    networkId,
    tx,
    internalDappType,
    stakingAction,
  }: {
    accountId: string;
    networkId: string;
    tx: IStakeTx | null;
    internalDappType: EInternalDappEnum;
    stakingAction?: EInternalStakingAction;
  }) {
    if (!tx) {
      // Server-executed order (Unitas): the caller must poll the order with
      // waitForServerExecutedOrder instead of building a transaction.
      throw new OneKeyLocalError(
        'Order is executed by the protocol, no transaction to sign',
      );
    }
    const vault = await vaultFactory.getVault({ networkId, accountId });
    const encodedTx = await vault.buildInternalDappEncodedTx({
      internalDappTx: tx as any,
      internalDappType,
      stakingAction,
    });
    return encodedTx;
  }

  @backgroundMethod()
  async getEarnOrderDetail({
    networkId,
    accountId,
    orderId,
    expectedAccountAddress,
  }: {
    networkId: string;
    accountId: string;
    orderId: string;
    expectedAccountAddress?: string;
  }): Promise<IEarnServerOrderDetail> {
    const client = await this.getClient(EServiceEndpointEnum.Earn);
    const vault = await vaultFactory.getVault({ networkId, accountId });
    const account = await vault.getAccount();
    if (expectedAccountAddress) {
      const normalize = (address: string) =>
        networkUtils.isEvmNetwork({ networkId })
          ? address.toLowerCase()
          : address;
      if (normalize(account.address) !== normalize(expectedAccountAddress))
        throw new OneKeyLocalError('Earn order account changed');
    }
    const resp = await client.get<{ data: IEarnServerOrderDetail }>(
      '/earn/v1/orders/detail',
      {
        params: { networkId, accountAddress: account.address, orderId },
      },
    );
    return resp.data.data;
  }

  /**
   * Polls a server-executed order (OK-61790, Unitas Booster) until it settles.
   * Transient request errors are ignored; a timeout is not a failure because
   * the server keeps tracking the order.
   */
  @backgroundMethod()
  async waitForServerExecutedOrder({
    networkId,
    accountId,
    orderId,
    expectedAccountAddress,
    intervalMs = 3000,
    timeoutMs = 5 * 60 * 1000,
    returnOnBroadcast = false,
    refreshScope,
  }: {
    networkId: string;
    accountId: string;
    orderId: string;
    expectedAccountAddress?: string;
    intervalMs?: number;
    timeoutMs?: number;
    returnOnBroadcast?: boolean;
    refreshScope?: { provider: string; vault?: string };
  }): Promise<IEarnServerOrderWaitResult> {
    const deadline = Date.now() + timeoutMs;
    let order: IEarnServerOrderDetail | undefined;
    for (;;) {
      try {
        const detail = await this.getEarnOrderDetail({
          networkId,
          accountId,
          orderId,
          expectedAccountAddress,
        });
        // A stale detail must not settle the requested order or unlock retry.
        if (
          detail.orderId === orderId &&
          detail.networkId === networkId &&
          (!refreshScope ||
            (typeof detail.provider === 'string' &&
              detail.provider.toLowerCase() ===
                refreshScope.provider.toLowerCase()))
        ) {
          order = detail;
        }
      } catch {
        // transient network error: keep polling until the deadline
      }
      if (order?.status === 'success' || order?.status === 'failed') {
        if (refreshScope) {
          // Publish from background even when the UI stopped awaiting this
          // call. Account metadata failure must not hide a settled order.
          const account = await this.backgroundApi.serviceAccount
            .getAccount({ accountId, networkId })
            .catch(() => undefined);
          if (
            expectedAccountAddress &&
            account?.address &&
            normalizeEarnAddress(networkId, account.address) !==
              normalizeEarnAddress(networkId, expectedAccountAddress)
          ) {
            return { status: 'accountChanged' };
          }
          appEventBus.emit(EAppEventBusNames.EarnServerOrderSettled, {
            ...refreshScope,
            // Use the server provider key, also used by portfolio scopes.
            provider: order.provider,
            accountId,
            indexedAccountId: account?.indexedAccountId,
            networkId,
            orderId,
            status: order.status,
          });
        }
        return { status: order.status, order };
      }
      if (returnOnBroadcast && order?.txId) {
        return { status: 'submitted', order };
      }
      if (Date.now() >= deadline) {
        return { status: 'timeout', order };
      }
      await timerUtils.wait(intervalMs);
    }
  }

  private readonly activeClaimConversions = new Set<string>();

  /**
   * Asks the server to run a claim step itself (OK-61790, Unitas: converting
   * the claimed USDu back to USDT) and waits for the order. It is called
   * right after the claim transaction is broadcast, and until that transaction
   * is mined the server has nothing to convert and answers "no claimable
   * amount". Only that response permits another POST while we wait. Losing
   * the response leaves the conversion unconfirmed (OK-70452).
   */
  @backgroundMethod()
  async requestServerExecutedClaim({
    intervalMs = 3000,
    timeoutMs = 90 * 1000,
    ...params
  }: IEarnServerClaimRequest & {
    intervalMs?: number;
    timeoutMs?: number;
  }): Promise<IEarnServerClaimRequestResult> {
    // Closing the dialog leaves submission and polling alive. A second entry must
    // neither submit in parallel nor inherit another attempt's success.
    // Two local wallet IDs can point at the same on-chain account.
    const { accountId, ...request } = params;
    const key = stringUtils.stableStringify({
      ...request,
      provider: params.provider.toLowerCase(),
      vault: normalizeEarnAddress(params.networkId, params.vault),
      expectedAccountAddress: normalizeEarnAddress(
        params.networkId,
        params.expectedAccountAddress,
      ),
    });
    if (this.activeClaimConversions.has(key)) return { status: 'unconfirmed' };
    this.activeClaimConversions.add(key);
    try {
      const submission = await this.submitClaimConversion(
        params,
        intervalMs,
        timeoutMs,
      );
      if (submission.status !== 'accepted') return submission;
      // Keep the same submission guard through polling, even if the UI
      // closes. A polling failure must never retry the POST.
      return await this.waitForServerExecutedOrder({
        networkId: params.networkId,
        accountId,
        expectedAccountAddress: params.expectedAccountAddress,
        orderId: submission.orderId,
        refreshScope: { provider: params.provider, vault: params.vault },
      });
    } finally {
      this.activeClaimConversions.delete(key);
    }
  }

  private async submitClaimConversion(
    params: IEarnServerClaimRequest,
    intervalMs: number,
    timeoutMs: number,
  ): Promise<IEarnServerClaimSubmission> {
    const deadline = Date.now() + timeoutMs;
    do {
      try {
        const { tx, orderId } = await this.buildClaimTransaction(params);
        // The order detail endpoint requires a UUID.
        if (tx !== null || !orderId || !uuid.validate(orderId)) {
          return { status: 'unconfirmed' };
        }
        return { status: 'accepted', orderId };
      } catch (error) {
        // The interceptor also wraps HTTP failures as OneKeyServerApiError.
        if (
          !(error instanceof OneKeyServerApiError) ||
          error.httpStatusCode !== 200
        ) {
          return { status: 'unconfirmed' };
        }
        const code = Number(error.code);
        if (CLAIM_CONVERSION_REJECTIONS.has(code)) {
          return { status: 'rejected', message: error.message };
        }
        if (code !== EARN_ERROR_NO_CLAIMABLE_AMOUNT) {
          return { status: 'unconfirmed' };
        }
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      await timerUtils.wait(Math.min(intervalMs, remaining));
    } while (Date.now() < deadline);
    return { status: 'timeout' };
  }

  @backgroundMethod()
  async estimateFee(params: {
    networkId: string;
    provider: string;
    symbol: string;
    action: IEarnEstimateAction;
    amount: string;
    txId?: string;
    protocolVault?: string;
    identity?: string;
    accountAddress?: string;
    publicKey?: string;
    approveType?: 'permit';
    permitSignature?: string;
    withdrawAll?: boolean;
    inputTokenAddress?: string;
    outputTokenAddress?: string;
    message?: string;
    stakeType?: IEarnStakeType;
    withdrawType?: IEarnWithdrawType;
  }) {
    const { symbol, protocolVault, withdrawAll, ...rest } = params;
    const client = await this.getClient(EServiceEndpointEnum.Earn);
    const sendParams: Record<string, string | number | boolean | undefined> = {
      symbol,
      ...rest,
    };
    if (
      earnUtils.shouldSendEarnProtocolVault({ providerName: params.provider })
    ) {
      sendParams.vault = protocolVault;
    }
    if (withdrawAll !== undefined) {
      sendParams.withdrawAll = withdrawAll;
    }
    const resp = await client.get<{
      data: IEarnEstimateFeeResp;
    }>(`/earn/v1/estimate-fee`, {
      params: sendParams,
    });
    const fee = resp.data.data;
    return withParsedEarnSponsor({
      ...fee,
      feeFiatValue: fee.feeFiatValue ?? '0',
    });
  }

  @backgroundMethod()
  async addBabylonTrackingItem(item: IEarnBabylonTrackingItem) {
    return simpleDb.babylonSync.addTrackingItem(item);
  }

  @backgroundMethod()
  async getBabylonTrackingItems({
    accountId,
    networkId,
  }: {
    accountId: string;
    networkId: string;
  }) {
    const items = await simpleDb.babylonSync.getTrackingList();
    const result = items.filter(
      (o) => o.accountId === accountId && networkId === o.networkId,
    );
    return result;
  }

  @backgroundMethod()
  async removeBabylonTrackingItem(item: { txIds: string[] }) {
    return simpleDb.babylonSync.removeTrackingItem({ txIds: item.txIds });
  }

  @backgroundMethod()
  async getPendingActivationPortfolioList({
    accountId,
    networkId,
  }: {
    accountId: string;
    networkId: string;
  }): Promise<IBabylonPortfolioItem[]> {
    const trackingItems = await this.getBabylonTrackingItems({
      accountId,
      networkId,
    });
    const pendingActivationItems = trackingItems.filter(
      (o) => o.action === 'stake',
    );
    return pendingActivationItems.map((o) => {
      const item = {
        txId: '',
        status: 'local_pending_activation',
        amount: o.amount,
        fiatValue: '',
        lockBlocks: 0,
        isOverflow: '',
      } as IBabylonPortfolioItem;
      if (o.minStakeTerm && o.createAt) {
        item.startTime = o.createAt;
        item.endTime = o.createAt + o.minStakeTerm;
      }
      return item;
    });
  }

  @backgroundMethod()
  async addEarnOrder(
    order: IAddEarnOrderParams,
    options?: {
      remoteSync: 'once';
      preserveExistingTx?: true;
      recordAttemptId?: string;
      retryLocalFailure?: true;
      guardHistory?: 'ethena-unstake';
    },
  ) {
    const attemptId = options?.recordAttemptId;
    const guardHistory = options?.guardHistory === 'ethena-unstake';
    const recoveryOrder = guardHistory ? { ...order } : undefined;
    if (guardHistory && !attemptId)
      throw new OneKeyLocalError('Invalid Earn order history guard');
    const identity = JSON.stringify([
      order.networkId,
      order.orderId,
      order.txId,
    ]);
    if (attemptId) {
      if (!options?.preserveExistingTx)
        throw new OneKeyLocalError('Invalid Earn order recording attempt');
      const previous = this.earnOrderRecordAttempts.get(attemptId);
      if (
        (options.retryLocalFailure &&
          (!previous ||
            previous.identity !== identity ||
            previous.guardHistory !== guardHistory ||
            previous.state !== 'retryable')) ||
        (!options.retryLocalFailure && previous)
      )
        return { localStatus: 'existing', remoteStatus: 'skipped' } as const;
      this.earnOrderRecordAttempts.set(attemptId, {
        identity,
        guardHistory,
        order: recoveryOrder,
        state: 'pending',
      });
    } else if (options?.retryLocalFailure) {
      throw new OneKeyLocalError('Invalid Earn order recording attempt');
    }
    defaultLogger.staking.order.addOrder({
      status: order.status,
      stakingLabel: order.stakingLabel,
      stakingProtocol: order.stakingProtocol,
      stakingTags: order.stakingTags,
    });
    let isCurrent: boolean | undefined;
    try {
      isCurrent = options?.preserveExistingTx
        ? await simpleDb.earnOrders.addOrder(order, {
            preserveExistingTx: true,
            ...(attemptId ? { recordAttemptId: attemptId } : undefined),
            ...(options.retryLocalFailure
              ? { retryLocalFailure: true }
              : undefined),
          })
        : await simpleDb.earnOrders.addOrder(order);
    } catch (error) {
      if (options?.remoteSync === 'once') {
        if (attemptId)
          this.earnOrderRecordAttempts.set(attemptId, {
            identity,
            guardHistory,
            order: recoveryOrder,
            state: 'retryable',
          });
        return { localStatus: 'failed', remoteStatus: 'notAttempted' } as const;
      }
      throw error;
    }
    if (isCurrent === undefined && options?.remoteSync === 'once') {
      if (attemptId)
        this.earnOrderRecordAttempts.set(attemptId, {
          identity,
          guardHistory,
          order: recoveryOrder,
          state: 'retryable',
        });
      return {
        localStatus: 'unavailable',
        remoteStatus: 'notAttempted',
      } as const;
    }
    if (isCurrent === false) {
      if (attemptId) this.earnOrderRecordAttempts.delete(attemptId);
      return {
        localStatus: options?.preserveExistingTx ? 'existing' : 'superseded',
        remoteStatus: 'skipped',
      } as const;
    }
    let remoteStatus: 'synced' | 'failed' | 'pending' = 'synced';
    try {
      const result = await this.updateEarnOrderStatusToServer({
        order: order as IEarnOrderItem,
        ...(options?.remoteSync === 'once' ? { maxAttempts: 1 as const } : {}),
      });
      if (result?.retryable) remoteStatus = 'pending';
    } catch (error) {
      remoteStatus = 'failed';
      defaultLogger.staking.page.workflowDiagnostic(
        {
          flow: 'earn',
          step: 'syncOrder',
          networkId: order.networkId,
          attemptId,
        },
        error,
      );
      defaultLogger.staking.order.updateOrderStatusError({
        status: order.status,
      });
    }
    if (attemptId) {
      const currentAttempt = this.earnOrderRecordAttempts.get(attemptId);
      if (currentAttempt) {
        const deferredTx = currentAttempt.deferredTx;
        const effectiveIdentity = currentAttempt.identity;
        const effectiveOrder = currentAttempt.order ?? recoveryOrder;
        const latestTxId =
          effectiveOrder?.txId ?? (order as IEarnOrderItem).txId;
        const normalizeTx = (value: string) =>
          networkUtils.isEvmNetwork({ networkId: order.networkId })
            ? value.toLowerCase()
            : value;
        const matchingDeferredTx =
          deferredTx && normalizeTx(deferredTx.txId) === normalizeTx(latestTxId)
            ? deferredTx
            : undefined;
        if (
          guardHistory &&
          remoteStatus === 'synced' &&
          order.status === EDecodedTxStatus.Pending
        ) {
          // EarnOrders retains this attempt for durable duplicate detection.
          this.earnOrderRecordAttempts.delete(attemptId);
          if (matchingDeferredTx) {
            await this.updateEarnOrder({ txs: [matchingDeferredTx] });
          }
        } else {
          const sentAttempt = {
            identity: effectiveIdentity,
            guardHistory,
            order: effectiveOrder,
            state: 'sent' as const,
          };
          this.earnOrderRecordAttempts.set(attemptId, sentAttempt);
          if (matchingDeferredTx && guardHistory) {
            await this.recoverGuardedEthenaOrder({
              order: {
                ...(order as IEarnOrderItem),
                txId: latestTxId,
                recordAttemptId: attemptId,
              },
              tx: matchingDeferredTx,
              attempt: sentAttempt,
            }).catch(() => false);
          }
        }
      }
    }
    return {
      localStatus: isCurrent === undefined ? 'unavailable' : 'saved',
      remoteStatus,
    } as const;
  }

  @backgroundMethod()
  async updateSingleEarnOrderStatus({ order }: { order: IEarnOrderItem }) {
    await this.updateEarnOrderStatusToServer({
      order,
    });
  }

  private async recoverGuardedEthenaOrder({
    order,
    tx,
    attempt,
  }: {
    order: IEarnOrderItem;
    tx: IChangedPendingTxInfo;
    attempt: {
      identity: string;
      state: 'pending' | 'retryable' | 'sent' | 'reconciling';
    };
  }) {
    if (
      tx.networkId !== order.networkId ||
      (tx.status !== EDecodedTxStatus.Confirmed &&
        tx.status !== EDecodedTxStatus.Failed) ||
      !order.recordAttemptId
    )
      return false;
    if (attempt.state === 'reconciling') {
      return false;
    }
    if (attempt.state === 'pending') {
      if (
        attempt.identity ===
        JSON.stringify([order.networkId, order.orderId, order.txId])
      ) {
        const current = this.earnOrderRecordAttempts.get(order.recordAttemptId);
        if (current?.state === 'pending') {
          this.earnOrderRecordAttempts.set(order.recordAttemptId, {
            ...current,
            deferredTx: tx,
          });
        }
      }
      return false;
    }
    if (attempt.state === 'retryable') {
      await this.addEarnOrder(
        {
          orderId: order.orderId,
          networkId: order.networkId,
          txId: order.txId,
          status: tx.status,
          stakingLabel: order.stakingLabel,
          stakingProtocol: order.stakingProtocol,
          stakingTags: order.stakingTags,
        },
        {
          remoteSync: 'once',
          preserveExistingTx: true,
          recordAttemptId: order.recordAttemptId,
          retryLocalFailure: true,
          guardHistory: 'ethena-unstake',
        },
      );
    }
    return this.reconcileEthenaUnstakeOrder({
      ...tx,
      orderId: order.orderId,
      recordAttemptId: order.recordAttemptId,
    });
  }

  @backgroundMethod()
  async hasUnreconciledEthenaUnstake({
    accountId,
    networkId,
    expectedAccountAddress,
  }: {
    accountId: string;
    networkId: string;
    expectedAccountAddress?: string;
  }) {
    const hasAnyGuarded = Array.from(
      this.earnOrderRecordAttempts.values(),
    ).some((entry) => entry.guardHistory);
    if (!hasAnyGuarded || !networkUtils.isEvmNetwork({ networkId })) {
      return false;
    }
    const [xpub, accountAddress] = await Promise.all([
      this.backgroundApi.serviceAccount.getAccountXpub({
        accountId,
        networkId,
      }),
      this.backgroundApi.serviceAccount.getAccountAddressForApi({
        accountId,
        networkId,
      }),
    ]);
    if (!accountAddress) return false;
    if (
      expectedAccountAddress &&
      accountAddress.toLowerCase() !== expectedAccountAddress.toLowerCase()
    ) {
      return true;
    }
    const preReadIdentities = new Map(
      Array.from(this.earnOrderRecordAttempts.entries())
        .filter(([, entry]) => entry.guardHistory)
        .map(([id, entry]) => [id, entry.identity]),
    );
    if (!preReadIdentities.size) return false;
    const { localHistory } = this.backgroundApi.simpleDb;
    const params = { networkId, accountAddress, xpub };
    const [pendingTxs, confirmedTxs] = await Promise.all([
      localHistory.getAccountLocalHistoryPendingTxs(params),
      localHistory.getAccountLocalHistoryConfirmedTxs(params),
    ]);
    const guardedEntries = Array.from(
      this.earnOrderRecordAttempts.entries(),
    ).filter(([, entry]) => entry.guardHistory);
    for (const [attemptId, entry] of guardedEntries) {
      const preIdentity = preReadIdentities.get(attemptId);
      if (!preIdentity || preIdentity !== entry.identity) {
        return true;
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(entry.identity);
      } catch {
        parsed = undefined;
      }
      if (
        Array.isArray(parsed) &&
        parsed[0] === networkId &&
        typeof parsed[1] === 'string' &&
        typeof parsed[2] === 'string'
      ) {
        const [, , txId] = parsed as [string, string, string];
        const normalizedTxId = txId.toLowerCase();
        const pendingMatch = pendingTxs.find(
          (item) =>
            item.replacedType !== EReplaceTxType.Cancel &&
            item.decodedTx.networkId === networkId &&
            item.decodedTx.txid.toLowerCase() === normalizedTxId,
        );
        if (pendingMatch) {
          return true;
        }
        const confirmedMatch = confirmedTxs.find(
          (item) =>
            item.replacedType !== EReplaceTxType.Cancel &&
            item.decodedTx.networkId === networkId &&
            item.decodedTx.txid.toLowerCase() === normalizedTxId,
        );
        if (!confirmedMatch) {
          if (
            this.earnOrderRecordAttempts.get(attemptId)?.identity !==
            entry.identity
          ) {
            return true;
          }
        } else {
          const finalStatus =
            confirmedMatch.decodedTx.status === EDecodedTxStatus.Failed
              ? EDecodedTxStatus.Failed
              : EDecodedTxStatus.Confirmed;
          if (entry.state === 'pending' || entry.state === 'reconciling') {
            if (finalStatus === EDecodedTxStatus.Confirmed) return true;
          } else {
            const order =
              (await this.backgroundApi.simpleDb.earnOrders.getOrderByTxId(
                txId,
              )) ??
              (entry.order
                ? ({
                    ...entry.order,
                    recordAttemptId: attemptId,
                  } as IEarnOrderItem)
                : undefined);
            const latestEntry = this.earnOrderRecordAttempts.get(attemptId);
            if (latestEntry && latestEntry.identity !== entry.identity) {
              return true;
            }
            if (order) {
              const reconciled = await this.recoverGuardedEthenaOrder({
                order,
                tx: {
                  txId,
                  networkId,
                  accountId,
                  status: finalStatus,
                },
                attempt: entry,
              }).catch(() => false);
              if (!reconciled && finalStatus === EDecodedTxStatus.Confirmed) {
                return true;
              }
            } else if (finalStatus === EDecodedTxStatus.Confirmed) {
              return true;
            }
          }
        }
      }
    }
    for (const [attemptId, entry] of this.earnOrderRecordAttempts.entries()) {
      if (
        entry.guardHistory &&
        preReadIdentities.get(attemptId) !== entry.identity
      ) {
        return true;
      }
    }
    return false;
  }

  @backgroundMethod()
  async reconcileEthenaUnstakeOrder({
    accountId,
    networkId,
    orderId,
    txId,
    status,
    recordAttemptId,
    expectedAccountAddress,
  }: IChangedPendingTxInfo & {
    orderId: string;
    recordAttemptId: string;
    expectedAccountAddress?: string;
  }) {
    if (
      status !== EDecodedTxStatus.Confirmed &&
      status !== EDecodedTxStatus.Failed
    )
      return false;
    const attempt = this.earnOrderRecordAttempts.get(recordAttemptId);
    if (
      !attempt?.guardHistory ||
      attempt.state !== 'sent' ||
      attempt.identity !== JSON.stringify([networkId, orderId, txId])
    ) {
      return false;
    }
    const request = { accountId, networkId, orderId, expectedAccountAddress };
    let detail = await this.getEarnOrderDetail(request);
    if (
      detail.orderId !== orderId ||
      detail.networkId !== networkId ||
      this.earnOrderRecordAttempts.get(recordAttemptId) !== attempt
    ) {
      return false;
    }
    // A history update and an explicit retry can observe the same unreported order.
    const lease = { ...attempt, state: 'reconciling' as const };
    this.earnOrderRecordAttempts.set(recordAttemptId, lease);
    let finalized = false;
    try {
      if (
        detail.status === 'created' &&
        !detail.txId &&
        detail.action === 'unstake'
      ) {
        const local =
          await this.backgroundApi.simpleDb.earnOrders.getOrderByTxId(txId);
        if (
          !local ||
          local.txId !== txId ||
          local.orderId !== orderId ||
          local.networkId !== networkId ||
          local.recordAttemptId !== recordAttemptId
        )
          return false;
        const reported = await this.updateEarnOrderStatusToServer({
          order: { ...local, status },
          maxAttempts: 1,
        });
        if (reported?.retryable) return false;
        detail = await this.getEarnOrderDetail(request);
      }
      const normalize = (value: string) =>
        networkUtils.isEvmNetwork({ networkId }) ? value.toLowerCase() : value;
      if (
        detail.orderId !== orderId ||
        detail.networkId !== networkId ||
        !detail.txId ||
        normalize(detail.txId) !== normalize(txId) ||
        (detail.status !== 'pending' &&
          detail.status !==
            (status === EDecodedTxStatus.Confirmed ? 'success' : 'failed'))
      ) {
        return false;
      }
      finalized = await this.updateOrderStatusByTxId({
        currentTxId: txId,
        expectedOrderId: orderId,
        expectedNetworkId: networkId,
        expectedRecordAttemptId: recordAttemptId,
        status,
      });
      return finalized;
    } finally {
      if (this.earnOrderRecordAttempts.get(recordAttemptId) === lease) {
        if (finalized) this.earnOrderRecordAttempts.delete(recordAttemptId);
        else this.earnOrderRecordAttempts.set(recordAttemptId, attempt);
      }
    }
  }

  private async recoverMissingEthenaOrder(tx: IChangedPendingTxInfo) {
    if (
      tx.status !== EDecodedTxStatus.Confirmed &&
      tx.status !== EDecodedTxStatus.Failed
    )
      return undefined;
    const normalize = (value: string) =>
      networkUtils.isEvmNetwork({ networkId: tx.networkId })
        ? value.toLowerCase()
        : value;
    const attempts = [...this.earnOrderRecordAttempts.entries()].filter(
      ([, attempt]) =>
        attempt.guardHistory &&
        attempt.order?.networkId === tx.networkId &&
        normalize(attempt.order.txId) === normalize(tx.txId),
    );
    // None after a restart, or when the page closed before recording it
    if (!attempts.length) return this.recoverEthenaOrderFromHistory(tx);
    const matches = attempts.filter(
      ([, attempt]) =>
        attempt.state === 'retryable' || attempt.state === 'sent',
    );
    if (matches.length !== 1) return undefined;
    const [attemptId, attempt] = matches[0];
    const original = attempt.order;
    if (!original) return undefined;
    const detail = await this.getEarnOrderDetail({
      accountId: tx.accountId,
      networkId: tx.networkId,
      orderId: original.orderId,
    });
    if (
      detail.orderId !== original.orderId ||
      detail.networkId !== original.networkId ||
      detail.action !== 'unstake' ||
      (detail.txId && normalize(detail.txId) !== normalize(original.txId)) ||
      (detail.status !== 'pending' &&
        !(detail.status === 'created' && !detail.txId) &&
        detail.status !==
          (tx.status === EDecodedTxStatus.Confirmed ? 'success' : 'failed')) ||
      this.earnOrderRecordAttempts.get(attemptId) !== attempt
    )
      return undefined;
    if (detail.txId) {
      this.earnOrderRecordAttempts.set(attemptId, {
        ...attempt,
        state: 'pending',
      });
      try {
        const saved = await simpleDb.earnOrders.addOrder(original, {
          preserveExistingTx: true,
          recordAttemptId: attemptId,
        });
        this.earnOrderRecordAttempts.set(attemptId, {
          ...attempt,
          state: 'sent',
        });
        if (!saved) return undefined;
      } catch (error) {
        this.earnOrderRecordAttempts.set(attemptId, {
          ...attempt,
          state: 'sent',
        });
        throw error;
      }
    } else {
      if (attempt.state !== 'retryable') return undefined;
      if (detail.status !== 'pending' && detail.status !== 'created')
        return undefined;
      await this.addEarnOrder(
        { ...original, status: tx.status },
        {
          remoteSync: 'once',
          preserveExistingTx: true,
          recordAttemptId: attemptId,
          retryLocalFailure: true,
          guardHistory: 'ethena-unstake',
        },
      );
    }
    return this.backgroundApi.simpleDb.earnOrders.getOrderByTxId(tx.txId);
  }

  /**
   * The order of an Ethena withdrawal that was never recorded on this device:
   * local history saved it with the transaction before the send, so it is
   * found after a restart. The server's order is read first, so it is
   * reported once and never with another transaction (G3.9).
   */
  private async recoverEthenaOrderFromHistory(tx: IChangedPendingTxInfo) {
    const { accountId, networkId, txId } = tx;
    // Ethena runs only on EVM networks
    if (!networkUtils.isEvmNetwork({ networkId })) return undefined;
    const normalize = (value: string) => value.toLowerCase();
    const [xpub, accountAddress] = await Promise.all([
      this.backgroundApi.serviceAccount.getAccountXpub({
        accountId,
        networkId,
      }),
      this.backgroundApi.serviceAccount.getAccountAddressForApi({
        accountId,
        networkId,
      }),
    ]);
    if (!accountAddress) return undefined;
    const { localHistory } = this.backgroundApi.simpleDb;
    const params = { networkId, accountAddress, xpub };
    const histories = await Promise.all([
      localHistory.getAccountLocalHistoryPendingTxs(params),
      localHistory.getAccountLocalHistoryConfirmedTxs(params),
    ]);
    const orders = histories
      .flat()
      .flatMap((item) =>
        item.replacedType !== EReplaceTxType.Cancel &&
        item.decodedTx.networkId === networkId &&
        normalize(item.decodedTx.txid) === normalize(txId) &&
        item.stakingInfo?.orderId
          ? [{ ...item.stakingInfo, orderId: item.stakingInfo.orderId }]
          : [],
      );
    const info = orders[0];
    if (
      !info ||
      orders.some((item) => item.orderId !== info.orderId) ||
      !earnUtils.isEthenaProvider({ providerName: info.protocol })
    )
      return undefined;
    const detail = await this.getEarnOrderDetail({
      accountId,
      networkId,
      orderId: info.orderId,
      expectedAccountAddress: accountAddress,
    });
    if (
      detail.orderId !== info.orderId ||
      detail.networkId !== networkId ||
      detail.action !== 'unstake' ||
      (detail.txId && normalize(detail.txId) !== normalize(txId)) ||
      (detail.status !== 'pending' &&
        !(detail.status === 'created' && !detail.txId) &&
        detail.status !==
          (tx.status === EDecodedTxStatus.Confirmed ? 'success' : 'failed'))
    ) {
      defaultLogger.staking.page.workflowDiagnostic({
        flow: 'earn',
        step: 'recoverOrder',
        networkId,
        reason: 'orderMismatch',
      });
      return undefined;
    }
    // Saved as pending: the caller then reports its final status
    const saved = await simpleDb.earnOrders.addOrder(
      {
        orderId: info.orderId,
        networkId,
        txId,
        status: EDecodedTxStatus.Pending,
        stakingLabel: info.label,
        stakingProtocol: info.protocol,
        stakingTags: info.tags,
      },
      { preserveExistingTx: true },
    );
    if (!saved) return undefined;
    return this.backgroundApi.simpleDb.earnOrders.getOrderByTxId(txId);
  }

  @backgroundMethod()
  async updateEarnOrder({ txs }: { txs: IChangedPendingTxInfo[] }) {
    const updatedOrders: {
      tx: IChangedPendingTxInfo;
      order: IEarnOrderItem;
    }[] = [];

    for (const tx of txs) {
      try {
        let order = await this.backgroundApi.simpleDb.earnOrders.getOrderByTxId(
          tx.txId,
        );
        if (!order) order = await this.recoverMissingEthenaOrder(tx);
        const attempt = order?.recordAttemptId
          ? this.earnOrderRecordAttempts.get(order.recordAttemptId)
          : undefined;
        if (order && attempt?.guardHistory) {
          if (await this.recoverGuardedEthenaOrder({ order, tx, attempt }))
            updatedOrders.push({ tx, order: { ...order, status: tx.status } });
        } else {
          const shouldUpdate =
            Boolean(order) &&
            tx.status !== EDecodedTxStatus.Pending &&
            order?.status !== tx.status;
          if (order && shouldUpdate) {
            const updatedOrder = {
              ...order,
              status: tx.status,
            };
            await this.updateEarnOrderStatusToServer({ order: updatedOrder });
            await this.backgroundApi.simpleDb.earnOrders.updateOrderStatusByTxId(
              {
                currentTxId: tx.txId,
                status: tx.status,
              },
            );
            defaultLogger.staking.order.updateOrderStatus({
              status: tx.status,
              stakingLabel: updatedOrder.stakingLabel,
              stakingProtocol: updatedOrder.stakingProtocol,
              stakingTags: updatedOrder.stakingTags,
            });
            updatedOrders.push({
              tx,
              order: updatedOrder,
            });
          }
        }
      } catch (error) {
        defaultLogger.staking.page.workflowDiagnostic(
          { flow: 'earn', step: 'updateOrder', networkId: tx.networkId },
          error,
        );
        defaultLogger.staking.order.updateOrderStatusError({
          status: tx.status,
        });
      }
    }

    return updatedOrders;
  }

  @backgroundMethod()
  async updateEarnOrderStatusToServer({
    order,
    maxAttempts = 3,
  }: {
    order: IEarnOrderItem;
    maxAttempts?: number;
  }) {
    if (maxAttempts !== 1 && maxAttempts !== 3) {
      throw new OneKeyLocalError('Invalid Earn order retry policy');
    }
    const maxRetries = maxAttempts;
    let lastError;

    for (let i = 0; i < maxRetries; i += 1) {
      try {
        const client = await this.getClient(EServiceEndpointEnum.Earn);
        const response = await client.post<{
          data?: { retryable?: boolean };
        }>('/earn/v1/orders', {
          orderId: order.orderId,
          networkId: order.networkId,
          txId: order.txId,
        });
        if (maxAttempts === 1 && response?.data?.data?.retryable === true)
          return { retryable: true };
        return; // Return early on success
      } catch (error) {
        lastError = error;
        if (i === maxRetries - 1) break; // Exit loop on final retry
        await new Promise((resolve) => setTimeout(resolve, 1000 * (i + 1))); // 1s, 2s, 3s
      }
    }

    throw lastError instanceof Error ? lastError : new Error(String(lastError)); // Throw last error after all retries fail
  }

  @backgroundMethod()
  async updateOrderStatusByTxId(params: {
    currentTxId: string;
    newTxId?: string;
    status: EDecodedTxStatus;
    expectedOrderId?: string;
    expectedNetworkId?: string;
    expectedRecordAttemptId?: string;
  }) {
    const result =
      await this.backgroundApi.simpleDb.earnOrders.updateOrderStatusByTxId(
        params,
      );
    if (!result.success || !result.order) {
      return false;
    }
    if (params.expectedRecordAttemptId) {
      const attempt = this.earnOrderRecordAttempts.get(
        params.expectedRecordAttemptId,
      );
      const identity = JSON.stringify([
        result.order.networkId,
        result.order.orderId,
        result.order.txId,
      ]);
      if (
        attempt?.guardHistory &&
        attempt.identity === identity &&
        attempt.state === 'sent'
      )
        this.earnOrderRecordAttempts.delete(params.expectedRecordAttemptId);
    } else if (result.order.recordAttemptId) {
      const attemptId = result.order.recordAttemptId;
      const attempt = this.earnOrderRecordAttempts.get(attemptId);
      if (attempt?.guardHistory) {
        const normalize = (value: string) =>
          networkUtils.isEvmNetwork({ networkId: result.order!.networkId })
            ? value.toLowerCase()
            : value;
        let parsed: unknown;
        try {
          parsed = JSON.parse(attempt.identity);
        } catch {
          parsed = undefined;
        }
        const matchesReplaced =
          Array.isArray(parsed) &&
          parsed[0] === result.order.networkId &&
          parsed[1] === result.order.orderId &&
          typeof parsed[2] === 'string' &&
          (normalize(parsed[2]) === normalize(params.currentTxId) ||
            Boolean(
              result.order.previousTxIds?.some(
                (prev) => normalize(prev) === normalize(parsed[2] as string),
              ),
            ));
        if (matchesReplaced) {
          if (params.status === EDecodedTxStatus.Removed) {
            this.earnOrderRecordAttempts.delete(attemptId);
          } else if (
            params.newTxId &&
            params.status === EDecodedTxStatus.Pending
          ) {
            const nextTxId = result.order.txId;
            this.earnOrderRecordAttempts.set(attemptId, {
              ...attempt,
              identity: JSON.stringify([
                result.order.networkId,
                result.order.orderId,
                nextTxId,
              ]),
              order: attempt.order
                ? { ...attempt.order, txId: nextTxId }
                : undefined,
              deferredTx:
                attempt.deferredTx &&
                normalize(attempt.deferredTx.txId) === normalize(nextTxId)
                  ? attempt.deferredTx
                  : undefined,
            });
          }
        }
      }
    }
    defaultLogger.staking.order.updateOrderStatusByTxId({
      status: params.status,
      stakingLabel: result.order.stakingLabel,
      stakingProtocol: result.order.stakingProtocol,
      stakingTags: result.order.stakingTags,
    });
    return true;
  }

  @backgroundMethod()
  async getFetchHistoryPollingInterval({ networkId }: { networkId: string }) {
    const vaultSettings =
      await this.backgroundApi.serviceNetwork.getVaultSettings({ networkId });
    return vaultSettings.stakingResultPollingInterval ?? 30;
  }

  // Batched variant: callers iterating `effectiveNetworkIds` (see
  // useStakingPendingTxsByInfo) MUST prefer this over N parallel
  // `getFetchHistoryPollingInterval` calls. Single-item method retained for
  // legacy callers; the cascade hot path collapses N RPCs into 1.
  @backgroundMethod()
  async getFetchHistoryPollingIntervalsBatch({
    networkIds,
  }: {
    networkIds: string[];
  }): Promise<Record<string, number>> {
    const result: Record<string, number> = {};
    await Promise.all(
      networkIds.map(async (networkId) => {
        try {
          const vaultSettings =
            await this.backgroundApi.serviceNetwork.getVaultSettings({
              networkId,
            });
          result[networkId] = vaultSettings.stakingResultPollingInterval ?? 30;
        } catch {
          result[networkId] = 30;
        }
      }),
    );
    return result;
  }

  @backgroundMethod()
  async queryInviteCodeByAddress(params: {
    networkId: string;
    accountAddress: string;
  }) {
    const client = await this.getClient(EServiceEndpointEnum.Earn);
    const response = await client.get<{
      data: {
        referCode: string;
      };
    }>(`/earn/v1/account/invite-code/query`, {
      params,
    });
    return response.data.data.referCode;
  }

  @backgroundMethod()
  async checkInviteCode(inviteCode: string) {
    const client = await this.getClient(EServiceEndpointEnum.Earn);
    const response = await client.get<{
      code: number;
    }>(`/earn/v1/account/invite-code/check`, {
      params: { inviteCode },
    });
    return response.data.code === 0;
  }

  @backgroundMethod()
  async setFalconDepositDoNotShowAgain() {
    await simpleDb.appStatus.setRawData(
      (v): ISimpleDBAppStatus => ({
        ...v,
        falconDepositDoNotShowAgain: true,
      }),
    );
  }

  @backgroundMethod()
  async getFalconDepositDoNotShowAgain() {
    const v = await simpleDb.appStatus.getRawData();
    return v?.falconDepositDoNotShowAgain ?? false;
  }

  @backgroundMethod()
  async resetEarnCache() {
    await this.backgroundApi.simpleDb.earn.resetEarnData();
  }

  @backgroundMethod()
  async checkEthenaKycStatusByAccounts({
    accounts,
  }: {
    accounts: Array<{ accountAddress: string; networkId: string }>;
  }) {
    try {
      const client = await this.getClient(EServiceEndpointEnum.Earn);
      const response = await client.post<{
        data: {
          networkId: string;
          accountAddress: string;
          kycVerifyStatus: 'none' | 'pending' | 'verified' | 'rejected';
        }[];
      }>('/earn/v1/sumsub/status', {
        accounts,
      });
      const result = response.data.data
        .filter((i) => i.kycVerifyStatus === 'verified')
        .map((i) => i.accountAddress);
      if (Array.isArray(result) && result.length > 0) {
        await this.backgroundApi.simpleDb.earnExtra.setEthenaKycAddresses(
          result,
        );
        return true;
      }
      return false;
    } catch (e) {
      console.error('checkEthenaKycStatusByAccounts error:', e);
      return false;
    }
  }

  @backgroundMethod()
  async getEthenaKycAddress() {
    return this.backgroundApi.simpleDb.earnExtra.getEthenaKycAddress();
  }

  @backgroundMethod()
  async getBlockRegion(params?: { requestId?: string }) {
    const controller = this._createScopedAbortController({
      requestId: params?.requestId,
    });
    try {
      const isIpConnection =
        await this.backgroundApi.serviceIpTable.isUsingIpConnection();
      if (isIpConnection) {
        return null;
      }
      const client = await this.getClient(EServiceEndpointEnum.Earn);
      const response = await client.get<{
        data: IStakeBlockRegionResponse;
      }>('/earn/v1/block-region', { signal: controller?.signal });
      const blockResult = response.data.data;
      const blockData = blockResult.isBlockedRegion
        ? blockResult.notification
        : null;

      return blockData;
    } catch (_error) {
      return null;
    } finally {
      if (controller) {
        this._unregisterAbortController({
          requestId: params?.requestId,
          controller,
        });
      }
    }
  }

  @backgroundMethod()
  async getApyHistory(params: {
    networkId: string;
    provider: string;
    symbol: string;
    vault?: string;
  }) {
    const client = await this.getClient(EServiceEndpointEnum.Earn);
    const requestParams: {
      networkId: string;
      provider: string;
      symbol: string;
      vault?: string;
    } = {
      networkId: params.networkId,
      provider: params.provider.toLowerCase(),
      symbol: params.symbol,
    };

    if (params.vault) {
      requestParams.vault = params.vault;
    }

    const response = await client.get<IApyHistoryResponse>(
      '/earn/v1/apy/history',
      {
        params: requestParams,
      },
    );

    return response.data.data;
  }

  /**
   * The APY chart's series for a range (B16): cut and sampled by the server
   * while EARN_CLIENT_FEATURES.apyHistoryRange is on, `from` telling where a
   * shorter history starts. Otherwise the full series getApyHistory reads,
   * with no `range`, for the chart to cut by time itself: when the server
   * turns this range request down, and for the session once this backend
   * does not serve ranges.
   */
  @backgroundMethod()
  async getApyHistoryForRange(params: {
    networkId: string;
    provider: string;
    symbol: string;
    vault?: string;
    range: IEarnApyHistoryRange;
  }): Promise<IEarnApyHistoryForRange> {
    const { range, ...series } = params;
    if (await this.isEarnClientFeatureEnabled('apyHistoryRange')) {
      try {
        const client = await this.getClient(EServiceEndpointEnum.Earn);
        const response = await client.get<IApyHistoryResponse>(
          '/earn/v1/apy/history',
          {
            params: {
              networkId: series.networkId,
              provider: series.provider.toLowerCase(),
              symbol: series.symbol,
              ...(series.vault ? { vault: series.vault } : {}),
              range,
            },
          },
        );
        const { data, from } = response.data;
        if (Array.isArray(data)) {
          return {
            items: data,
            range,
            ...(isEarnMsTimestamp(from) ? { from } : {}),
          };
        }
        this.logEarnClientFeature('apyHistoryRange', 'invalidResponse');
      } catch (error) {
        if (!this.tripEarnClientFeature('apyHistoryRange', error)) {
          if (!isEarnServerErrorRejected(readEarnServerError(error))) {
            throw error;
          }
          this.logEarnClientFeature('apyHistoryRange', 'requestFailed', error);
        }
      }
    }
    return { items: await this.getApyHistory(series) };
  }

  @backgroundMethod()
  async getUnderlyingApyHistory(params: {
    networkId: string;
    provider: string;
    symbol: string;
    vault?: string;
  }) {
    const client = await this.getClient(EServiceEndpointEnum.Earn);
    const requestParams: {
      networkId: string;
      provider: string;
      symbol: string;
      vault?: string;
    } = {
      networkId: params.networkId,
      provider: params.provider.toLowerCase(),
      symbol: params.symbol,
    };

    if (params.vault) {
      requestParams.vault = params.vault;
    }

    const response = await client.get<IUnderlyingApyHistoryResponse>(
      '/earn/v1/apy/underlying-history',
      {
        params: requestParams,
      },
    );

    return response.data.data;
  }

  private borrowLoanPairReads = new Map<
    string,
    ISharedAsyncRead<IEarnLoanPairs>
  >();

  @backgroundMethod()
  async getBorrowLoanPairs({
    refreshGeneration = 0,
    ...params
  }: IEarnLoanPairsParams & { refreshGeneration?: number }) {
    const client = await this.getClient(EServiceEndpointEnum.Earn);
    // The preview and the list both refresh. Deleting a shared entry here
    // would cancel reuse between them, so scope each read to the same refresh.
    const key = await this.getSharedEarnReadKey(client.defaults?.baseURL, [
      refreshGeneration,
      params,
    ]);
    return shareAsyncRead(
      this.borrowLoanPairReads,
      key,
      async () => {
        const response = await client.get<unknown>(
          '/earn/v1/borrow/loan-pairs',
          {
            params,
            paramsSerializer: { indexes: null },
          },
        );
        return parseEarnLoanPairs(response.data);
      },
      () => EARN_DISPLAY_NAVIGATION_REUSE_MS,
    );
  }

  _getBorrowMarkets = memoizee(
    async () => {
      const client = await this.getClient(EServiceEndpointEnum.Earn);
      const response = await client.get<{
        data: {
          markets: IBorrowMarketItem[];
        };
      }>('/earn/v1/borrow/markets');
      const markets = response.data.data?.markets || [];
      return markets.map(withCheckedLoanPairs);
    },
    {
      promise: true,
      maxAge: timerUtils.getTimeDurationMs({ minute: 3 }),
    },
  );

  @backgroundMethod()
  async getBorrowMarkets() {
    return this._getBorrowMarkets();
  }

  @backgroundMethod()
  async getBorrowMarketsStrict() {
    const client = await this.getClient(EServiceEndpointEnum.Earn);
    const response = await client.get<unknown>('/earn/v1/borrow/markets');
    return parseBorrowMarketsResponse(response.data).map(withCheckedLoanPairs);
  }

  @backgroundMethod()
  async getBorrowReserves(
    params: IBorrowReserveRequestParams & {
      expectedAccountAddress?: string;
      shareDisplayRead?: boolean;
      minDisplayReadAt?: number;
    },
  ) {
    const {
      accountId,
      expectedAccountAddress,
      shareDisplayRead,
      minDisplayReadAt,
      ...rest
    } = earnUtils.normalizeBorrowAddressParams(params);

    const accountAddress = accountId
      ? await this.backgroundApi.serviceAccount.getAccountAddressForApi({
          networkId: params.networkId,
          accountId,
        })
      : undefined;

    if (expectedAccountAddress !== undefined) {
      const matches = networkUtils.isEvmNetwork({ networkId: params.networkId })
        ? accountAddress?.toLowerCase() === expectedAccountAddress.toLowerCase()
        : accountAddress === expectedAccountAddress;
      if (!expectedAccountAddress || !matches)
        throw new OneKeyLocalError('Borrow account changed');
    }

    const client = await this.getClient(EServiceEndpointEnum.Earn);
    const query = { ...rest, ...(accountAddress ? { accountAddress } : {}) };
    const load = async () => {
      const response = await client.get<{ data: IBorrowReserveItem }>(
        '/earn/v1/borrow/reserves',
        { params: query },
      );
      // A payload without the sections the page needs goes on as it came,
      // for the callers' isBorrowReservesPayloadUsable to turn down
      return (
        parseBorrowReservesPayload(response.data.data) ?? response.data.data
      );
    };
    if (!shareDisplayRead) return load();
    const key = await this.getSharedEarnReadKey(client.defaults?.baseURL, {
      query,
      accountId,
    });
    const pending = this.borrowReserveDisplayReads.get(key);
    if (
      pending &&
      minDisplayReadAt !== undefined &&
      pending.startedAt < minDisplayReadAt
    ) {
      this.borrowReserveDisplayReads.delete(key);
    }
    return shareAsyncRead(this.borrowReserveDisplayReads, key, load, (data) =>
      !accountId && isBorrowReservesPayloadUsable(data)
        ? EARN_DISPLAY_NAVIGATION_REUSE_MS
        : 0,
    );
  }

  @backgroundMethod()
  async getBorrowHistory(params: {
    networkId: string;
    provider: string;
    marketAddress: string;
    accountId: string;
    type?: string;
  }) {
    const { accountId, type, ...rest } =
      earnUtils.normalizeBorrowAddressParams(params);

    const accountAddress =
      await this.backgroundApi.serviceAccount.getAccountAddressForApi({
        networkId: params.networkId,
        accountId,
      });

    const data: Record<string, string | undefined> & { type?: string } = {
      ...rest,
      accountAddress,
    };

    if (type) {
      data.type = type;
    }

    const client = await this.getClient(EServiceEndpointEnum.Earn);
    const response = await client.get<{
      data: IBorrowHistory;
    }>('/earn/v1/borrow/histories', {
      params: data,
    });
    return response.data.data;
  }

  @backgroundMethod()
  async getBorrowApyHistory(params: {
    networkId: string;
    provider: string;
    marketAddress: string;
    reserveAddress: string;
    action: 'supply' | 'borrow';
    days: 'week' | 'month' | 'quarter' | 'half-year' | 'year';
  }) {
    const client = await this.getClient(EServiceEndpointEnum.Earn);

    const response = await client.get<{
      data: {
        items: IBorrowApyHistoryItem[];
      };
    }>('/earn/v1/borrow/apy/history', {
      params: earnUtils.normalizeBorrowAddressParams(params),
    });

    return response.data.data;
  }

  @backgroundMethod()
  getBorrowReserveDetails(params: {
    networkId: string;
    provider: string;
    marketAddress: string;
    reserveAddress: string;
    accountId?: string;
    expectedAccountAddress?: string;
  }) {
    return loadBorrowActionServiceUtils().then((utils) =>
      utils.getBorrowReserveDetails(this, params),
    );
  }

  @backgroundMethod()
  getBorrowTransactionConfirmation(params: {
    networkId: string;
    provider: string;
    marketAddress: string;
    reserveAddress: string;
    accountId: string;
    expectedAccountAddress?: string;
    action:
      | 'supply'
      | 'withdraw'
      | 'borrow'
      | 'repay'
      | 'repayWithCollateral'
      | 'setCollateral';
    amount: string;
    withdrawAll?: boolean;
    repayAll?: boolean;
    useAsCollateral?: boolean;
    eModeId?: number;
    collateralReserveAddress?: string;
    slippageBps?: number;
    disableAutoToast?: boolean;
  }) {
    return loadBorrowActionServiceUtils().then((utils) =>
      utils.getBorrowTransactionConfirmation(this, params),
    );
  }

  @backgroundMethod()
  borrowBuildSupplyTransaction(params: {
    networkId: string;
    provider: string;
    marketAddress: string;
    reserveAddress: string;
    accountId: string;
    expectedAccountAddress?: string;
    amount: string;
  }) {
    return loadBorrowActionServiceUtils().then((utils) =>
      utils.borrowBuildSupplyTransaction(this, params),
    );
  }

  @backgroundMethod()
  borrowBuildWithdrawTransaction(params: {
    networkId: string;
    provider: string;
    marketAddress: string;
    reserveAddress: string;
    accountId: string;
    expectedAccountAddress?: string;
    amount: string;
    withdrawAll?: boolean;
    unwrap?: boolean;
  }) {
    return loadBorrowActionServiceUtils().then((utils) =>
      utils.borrowBuildWithdrawTransaction(this, params),
    );
  }

  @backgroundMethod()
  borrowBuildBorrowTransaction(params: {
    networkId: string;
    provider: string;
    marketAddress: string;
    reserveAddress: string;
    accountId: string;
    expectedAccountAddress?: string;
    amount: string;
    unwrap?: boolean;
  }) {
    return loadBorrowActionServiceUtils().then((utils) =>
      utils.borrowBuildBorrowTransaction(this, params),
    );
  }

  @backgroundMethod()
  borrowBuildApproveDelegationTransaction(params: {
    networkId: string;
    provider: string;
    marketAddress: string;
    reserveAddress: string;
    accountId: string;
    expectedAccountAddress?: string;
  }) {
    return loadBorrowActionServiceUtils().then((utils) =>
      utils.borrowBuildApproveDelegationTransaction(this, params),
    );
  }

  @backgroundMethod()
  borrowBuildMorphoAuthorizationTransaction(params: {
    networkId: string;
    provider: string;
    marketAddress: string;
    reserveAddress: string;
    accountId: string;
    expectedAccountAddress?: string;
    action: 'borrow' | 'withdraw';
    amount: string;
  }) {
    return loadBorrowActionServiceUtils().then((utils) =>
      utils.borrowBuildMorphoAuthorizationTransaction(this, params),
    );
  }

  @backgroundMethod()
  borrowBuildRepayTransaction(params: {
    networkId: string;
    provider: string;
    marketAddress: string;
    reserveAddress: string;
    accountId: string;
    expectedAccountAddress?: string;
    amount: string;
    repayAll?: boolean;
  }) {
    return loadBorrowActionServiceUtils().then((utils) =>
      utils.borrowBuildRepayTransaction(this, params),
    );
  }

  @backgroundMethod()
  getBorrowRepayWithCollateralQuote(params: {
    networkId: string;
    provider: string;
    marketAddress: string;
    reserveAddress: string;
    collateralReserveAddress: string;
    accountId: string;
    amount: string;
    repayAll?: boolean;
    slippageBps?: number;
    expectedAccountAddress?: string;
  }) {
    return loadBorrowActionServiceUtils().then((utils) =>
      utils.getBorrowRepayWithCollateralQuote(this, params),
    );
  }

  @backgroundMethod()
  borrowBuildRepayWithCollateralTransaction(params: {
    networkId: string;
    provider: string;
    marketAddress: string;
    reserveAddress: string;
    collateralReserveAddress: string;
    accountId: string;
    amount: string;
    repayAll?: boolean;
    slippageBps?: number;
    routeKey?: string;
    expectedAccountAddress?: string;
  }) {
    return loadBorrowActionServiceUtils().then((utils) =>
      utils.borrowBuildRepayWithCollateralTransaction(this, params),
    );
  }

  @backgroundMethod()
  borrowBuildSetupLutTransaction(params: {
    networkId: string;
    provider: string;
    marketAddress: string;
    reserveAddress: string;
    collateralReserveAddress: string;
    accountId: string;
    expectedAccountAddress?: string;
  }) {
    return loadBorrowActionServiceUtils().then((utils) =>
      utils.borrowBuildSetupLutTransaction(this, params),
    );
  }

  @backgroundMethod()
  async waitForSolTxFinalized(params: {
    networkId: string;
    txId: string;
    maxAttempts?: number;
    intervalMs?: number;
    requireFinalizedFailure?: boolean;
  }): Promise<'finalized' | 'failed' | 'timeout'> {
    const {
      networkId,
      txId,
      maxAttempts = 40,
      intervalMs = 3000,
      requireFinalizedFailure,
    } = params;
    const vault = await vaultFactory.getChainOnlyVault({ networkId });

    return pollSolTxFinalization({
      txId,
      maxAttempts,
      intervalMs,
      requireFinalizedFailure,
      getSignatureStatuses: async (signatures) => {
        const statuses = await vault.getSignatureStatuses(signatures);
        return statuses?.map((status) =>
          status
            ? {
                ...status,
                confirmationStatus: status.confirmationStatus ?? undefined,
              }
            : status,
        );
      },
      onStatusError: (error) => {
        defaultLogger.app.error.log(
          `[waitForSolTxFinalized] getSignatureStatuses failed: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      },
    });
  }

  @backgroundMethod()
  borrowBuildClaimTransaction(params: {
    networkId: string;
    provider: string;
    marketAddress: string;
    accountId: string;
    expectedAccountAddress?: string;
    ids: string[];
  }) {
    return loadBorrowActionServiceUtils().then((utils) =>
      utils.borrowBuildClaimTransaction(this, params),
    );
  }

  @backgroundMethod()
  getBorrowManagePage(params: {
    networkId: string;
    provider: string;
    marketAddress: string;
    reserveAddress: string;
    accountId: string;
    expectedAccountAddress?: string;
    type: 'supply' | 'withdraw' | 'borrow' | 'repay';
  }) {
    return loadBorrowActionServiceUtils().then((utils) =>
      utils.getBorrowManagePage(this, params),
    );
  }

  @backgroundMethod()
  getBorrowHealthFactor(params: {
    networkId: string;
    provider: string;
    marketAddress: string;
    accountId: string;
    expectedAccountAddress?: string;
  }) {
    return loadBorrowActionServiceUtils().then((utils) =>
      utils.getBorrowHealthFactor(this, params),
    );
  }

  @backgroundMethod()
  getBorrowEModeStatus(params: {
    networkId: string;
    provider: string;
    marketAddress: string;
    accountId: string;
    expectedAccountAddress?: string;
  }) {
    return loadBorrowActionServiceUtils().then((utils) =>
      utils.getBorrowEModeStatus(this, params),
    );
  }

  @backgroundMethod()
  borrowSwitchCheckEMode(params: {
    networkId: string;
    provider: string;
    marketAddress: string;
    accountId: string;
    expectedAccountAddress?: string;
    targetEModeId: number;
    autoHandleError?: boolean;
  }) {
    return loadBorrowActionServiceUtils().then((utils) =>
      utils.borrowSwitchCheckEMode(this, params),
    );
  }

  @backgroundMethod()
  borrowBuildSetEModeTransaction(params: {
    networkId: string;
    provider: string;
    marketAddress: string;
    accountId: string;
    expectedAccountAddress?: string;
    eModeId: number;
  }) {
    return loadBorrowActionServiceUtils().then((utils) =>
      utils.borrowBuildSetEModeTransaction(this, params),
    );
  }

  @backgroundMethod()
  borrowBuildSetCollateralTransaction(params: {
    networkId: string;
    provider: string;
    marketAddress: string;
    accountId: string;
    expectedAccountAddress?: string;
    reserveAddress: string;
    useAsCollateral: boolean;
    eModeId?: number;
  }) {
    return loadBorrowActionServiceUtils().then((utils) =>
      utils.borrowBuildSetCollateralTransaction(this, params),
    );
  }

  @backgroundMethod()
  getBorrowCheckAmount(params: {
    networkId: string;
    provider: string;
    marketAddress: string;
    reserveAddress: string;
    accountId: string;
    expectedAccountAddress?: string;
    action: 'supply' | 'withdraw' | 'borrow' | 'repay' | 'repayWithCollateral';
    amount: string;
    repayAll?: boolean;
    collateralReserveAddress?: string;
  }) {
    return loadBorrowActionServiceUtils().then((utils) =>
      utils.getBorrowCheckAmount(this, params),
    );
  }

  @backgroundMethod()
  getBorrowEstimateFee(params: {
    networkId: string;
    provider: string;
    marketAddress: string;
    reserveAddress: string;
    accountId: string;
    action: 'supply' | 'withdraw' | 'borrow' | 'repay';
    amount: string;
    withdrawAll?: boolean;
    repayAll?: boolean;
  }) {
    return loadBorrowActionServiceUtils()
      .then((utils) => utils.getBorrowEstimateFee(this, params))
      .then((fee) => (fee ? withParsedEarnSponsor(fee) : fee));
  }

  @backgroundMethod()
  async getBorrowRewardsBatch({
    accountId,
    indexedAccountId,
  }: {
    accountId: string;
    indexedAccountId?: string;
  }) {
    const resolved = await this.getEarnAvailableAccountsParams({
      accountId,
      indexedAccountId,
      networkId: getNetworkIdsMap().onekeyall,
      requireComplete: true,
    });
    const accounts = toEarnBatchAccounts(resolved);
    if (!accounts.length) return { items: [], errors: [] };
    const client = await this.getClient(EServiceEndpointEnum.Earn);
    const batches = [];
    for (let offset = 0; offset < accounts.length; offset += 200) {
      const response = await client.post<{ data: unknown }>(
        '/earn/v1/borrow/rewards/batch',
        { accounts: accounts.slice(offset, offset + 200) },
      );
      batches.push(parseBorrowRewardsBatch(response.data.data));
    }
    return {
      items: batches.flatMap((batch) => batch.items),
      errors: batches.flatMap((batch) => batch.errors),
    };
  }

  @backgroundMethod()
  getBorrowRewards(params: {
    networkId: string;
    provider: string;
    marketAddress: string;
    accountId: string;
    expectedAccountAddress?: string;
  }) {
    return loadBorrowActionServiceUtils().then((utils) =>
      utils.getBorrowRewards(this, params),
    );
  }

  _getBorrowAssetsList = memoizee(
    async (params: {
      networkId: string;
      provider: string;
      marketAddress: string;
      accountId: string;
      action: EBorrowActionsEnum;
    }) => {
      const { accountId, ...rest } = params;

      const accountAddress =
        await this.backgroundApi.serviceAccount.getAccountAddressForApi({
          networkId: params.networkId,
          accountId,
        });

      const client = await this.getClient(EServiceEndpointEnum.Earn);
      const response = await client.get<{
        data: IBorrowAssetsList;
      }>('/earn/v1/borrow/asset-list', {
        params: {
          ...rest,
          accountAddress,
        },
      });
      return response.data.data;
    },
    {
      promise: true,
      maxAge: timerUtils.getTimeDurationMs({ minute: 1 }),
    },
  );

  @backgroundMethod()
  async getBorrowAssetsList(params: {
    networkId: string;
    provider: string;
    marketAddress: string;
    accountId: string;
    action: EBorrowActionsEnum;
  }) {
    return this._getBorrowAssetsList(
      earnUtils.normalizeBorrowAddressParams(params),
    );
  }

  @backgroundMethod()
  async getBorrowFaqList(params: {
    networkId: string;
    provider: string;
    marketAddress: string;
    reserveAddress: string;
  }) {
    const client = await this.getClient(EServiceEndpointEnum.Earn);
    const response = await client.get<{
      data: IBorrowFaqList;
    }>('/earn/v1/borrow/faq/list', {
      params: earnUtils.normalizeBorrowAddressParams(params),
    });
    return response.data.data;
  }

  @backgroundMethod()
  async getBorrowInterestRateCurve(params: {
    networkId: string;
    provider: string;
    marketAddress: string;
    reserveAddress: string;
  }) {
    const client = await this.getClient(EServiceEndpointEnum.Earn);
    const response = await client.get<{
      data: {
        borrowCurve: [number, string][];
        supplyCurve: [number, string][];
      };
    }>('/earn/v1/borrow/interest-rate/curve', {
      params: earnUtils.normalizeBorrowAddressParams(params),
    });
    return response.data.data;
  }
}

export default ServiceStaking;
