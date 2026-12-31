/* cspell:ignore Fundings */

import BigNumber from 'bignumber.js';
import { isEqual, isNil, isUndefined, omit, omitBy } from 'lodash';
import pTimeout from 'p-timeout';

import type { ICoreHyperLiquidAgentCredential } from '@onekeyhq/core/src/types';
import { appApiClient } from '@onekeyhq/shared/src/appApiClient/appApiClient';
import { getPbkdf2KdfParamsForNonDbTxNoCache } from '@onekeyhq/shared/src/appCrypto/modules/pbkdf2';
import {
  backgroundClass,
  backgroundMethod,
  toastIfError,
} from '@onekeyhq/shared/src/background/backgroundDecorators';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import {
  EHyperLiquidAgentName,
  FALLBACK_BUILDER_ADDRESS,
  FALLBACK_MAX_BUILDER_FEE,
  HYPERLIQUID_AGENT_TTL_DEFAULT,
  HYPERLIQUID_REFERRAL_CODE,
  HYPER_LIQUID_CUSTOM_LOCAL_STORAGE_V2_PRESET,
  PERPS_FILTERED_LEDGER_TYPES,
  PERPS_NETWORK_ID,
} from '@onekeyhq/shared/src/consts/perp';
import {
  PERPS_HL_PORTFOLIO_ACTIVE_MAX_AGE_MS,
  PERPS_HL_PORTFOLIO_STALE_SERVE_MAX_AGE_MS,
} from '@onekeyhq/shared/src/consts/perpCache';
import { FIRST_EVM_ADDRESS_PATH } from '@onekeyhq/shared/src/engine/engineConsts';
import {
  OneKeyLocalError,
  WatchedAccountTradeError,
} from '@onekeyhq/shared/src/errors';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import {
  markPerpsColdStartPerf,
  markPerpsColdStartPerfOnce,
} from '@onekeyhq/shared/src/performance/perpsColdStartPerf';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import bufferUtils from '@onekeyhq/shared/src/utils/bufferUtils';
import cacheUtils from '@onekeyhq/shared/src/utils/cacheUtils';
import perfUtils from '@onekeyhq/shared/src/utils/debug/perfUtils';
import { hyperLiquidErrorResolver } from '@onekeyhq/shared/src/utils/hyperLiquidErrorResolver';
import {
  aggregateClearinghouseStates,
  assembleHyperliquidSnapshot,
  buildSpotPriceMap,
  getActivePerpPositionsUnrealizedPnl,
  getIsolatedPerpPositionsMarginUsed,
  hasSpotOutcomeBalances,
  isHyperliquidPortfolioSnapshotFresh,
  isUnifiedPortfolioMode,
  spotBalancesNeedPriceRefresh,
  spotNeedsPrices,
} from '@onekeyhq/shared/src/utils/hyperliquidPortfolioUtils';
import {
  getDexIndexByCoin,
  toAssetId,
} from '@onekeyhq/shared/src/utils/perpsDexUtils';
import type {
  IResolvedTokenSelectorFavoriteAction,
  ITokenSelectorFavoriteAction,
  ITokenSelectorFavoriteMode,
} from '@onekeyhq/shared/src/utils/perpsTokenSelectorFavorites';
import {
  dedupeTokenSelectorFavoriteCoins,
  isSameFavoritesOrderSequence,
  isSameStringArray,
  reconcileTokenSelectorFavoritesOrder,
  updateTokenSelectorFavoriteCoins,
} from '@onekeyhq/shared/src/utils/perpsTokenSelectorFavorites';
import perpsUtils, {
  buildPerpsCrossMarginByDex,
  buildTokenAvailableAfterMaintenanceMap,
  calculateSpotBalancesTotalUsd,
  isHyperLiquidAbstractionModeEnabled,
  parseDexCoin,
} from '@onekeyhq/shared/src/utils/perpsUtils';
import { getSafeErrorIdentifiers } from '@onekeyhq/shared/src/utils/sensitiveErrorMessageUtils';
import timerUtils, {
  resolveBeforeTimeout,
} from '@onekeyhq/shared/src/utils/timerUtils';
import type { IApiClientResponse } from '@onekeyhq/shared/types/endpoint';
import { EServiceEndpointEnum } from '@onekeyhq/shared/types/endpoint';
import type {
  EHyperLiquidAbstractionMode,
  IPerpLiquidationMapBackendResponse,
} from '@onekeyhq/shared/types/hyperliquid';
import { EPerpLiquidationMapErrorCode } from '@onekeyhq/shared/types/hyperliquid/liquidationMap';
import {
  CACHE_TIME_QUANTIZE_MS,
  DEX_PREFIXES,
  PERPS_ASSET_TYPE_VERSION,
  SPOT_ASSET_ID_OFFSET,
} from '@onekeyhq/shared/types/hyperliquid/perp.constants';
import type { IHyperliquidPortfolioSnapshot } from '@onekeyhq/shared/types/hyperliquid/portfolio';
import type {
  IActiveAssetData,
  IApiRequestError,
  IApiRequestResult,
  IBook,
  IEventWebData2Parameters,
  IFill,
  IFundingHistoryRecord,
  IHex,
  IL2BookResponse,
  IMarginTable,
  IMarginTableMap,
  IPerpAnnotation,
  IPerpContractInfo,
  IPerpMarketOverview,
  IPerpPredictedFundingVenue,
  IPerpsActiveAssetDataRaw,
  IPerpsUniverse,
  IRecentTrade,
  ISpotBalance,
  ISpotMetaAndAssetCtxsResponse,
  ISpotToken,
  ISpotUniverse,
  ITwapHistoryParameters,
  ITwapHistoryRecord,
  ITwapSliceFill,
  IUserFillsByTimeParameters,
  IUserFillsParameters,
  IUserFunding,
  IUserNonFundingLedgerUpdate,
  IUserTwapSliceFillsByTimeParameters,
  IUserTwapSliceFillsParameters,
  IWsActiveAssetCtx,
  IWsActiveSpotAssetCtx,
  IWsAllDexsClearinghouseState,
  IWsSpotAssetCtxs,
  IWsSpotStateWithAvailability,
  IWsWebData2,
} from '@onekeyhq/shared/types/hyperliquid/sdk';
import type { IHyperLiquidSignatureRSV } from '@onekeyhq/shared/types/hyperliquid/webview';
import type { IMarketTokenChart } from '@onekeyhq/shared/types/market';
import type { IMarketPerpsInfo } from '@onekeyhq/shared/types/marketV2';

import localDb from '../../dbs/local/localDb';
import {
  getPerpsSpotDustingNextState,
  perpTokenFavoritesPersistAtom,
  perpTokenSelectorTabsAtom,
  perpsAbstractionModeAtom,
  perpsAccountLoadingInfoAtom,
  perpsActiveAccountAtom,
  perpsActiveAccountRefreshHookAtom,
  perpsActiveAccountStatusAtom,
  perpsActiveAccountStatusInfoAtom,
  perpsActiveAccountSummaryAtom,
  perpsActiveAssetAtom,
  perpsActiveAssetCtxAtom,
  perpsActiveAssetCtxDisplayAtom,
  perpsActiveAssetDataAtom,
  perpsActiveOrderBookOptionsAtom,
  perpsCommonConfigPersistAtom,
  perpsCustomSettingsAtom,
  perpsDepositNetworksAtom,
  perpsDepositTokensAtom,
  perpsFavoritesOrderPersistAtom,
  perpsLastUsedLeverageAtom,
  perpsLiquidationRiskInputsAtom,
  perpsSpotBalancesAtom,
  perpsSpotDustingAtom,
  perpsTradesHistoryDataAtom,
  perpsTradesHistoryRefreshHookAtom,
  perpsUnifoldActiveRecipientAtom,
  perpsUserConfigPersistAtom,
  spotActiveAssetAtom,
  spotActiveAssetCtxAtom,
  spotActiveOpenOrdersAtom,
  spotAssetCtxsMapAtom,
  spotBalancesAtom,
  spotExternalMarketCapsAtom,
  spotPairDisplayMapAtom,
  spotPairDisplayNameMapAtom,
  spotTokenFavoritesPersistAtom,
  tradingModeAtom,
} from '../../states/jotai/atoms';
import { jotaiDefaultStore } from '../../states/jotai/utils/jotaiDefaultStore';
import ServiceBase from '../ServiceBase';
import { resolvePerpsDepositSelectedToken } from '../ServiceWebviewPerp/utils/depositTokenListUtils';

import { hyperLiquidApiClients } from './hyperLiquidApiClients';
import hyperLiquidCache from './hyperLiquidCache';
import {
  getLiquidationRiskGeneration,
  invalidatePerpsLiquidationRiskInputs,
  setPerpsAbstractionModeWithRiskInvalidation,
  updatePerpsLiquidationRiskInputs,
} from './liquidationRiskInputs';
import { shouldRefreshMarketPerpsUniverse } from './marketPerpsUniverse';
import {
  createStaleReferrerBindingError,
  scheduleReferrerCodeBinding,
} from './referrerCodeBinding';
import {
  createFetchUserAbstractionRawWithCache,
  invalidateUserAbstractionRawCache,
} from './userAbstractionCache';
import { shouldPreserveConfirmedUserAbstractionMode } from './userAbstractionMode';
import { buildDepositConfigFromTokensByNetwork } from './utils/depositConfigUtils';
import { buildL2BookByCoinRequest } from './utils/l2Book';
import { resolveMarketOrderReferencePrice } from './utils/marketOrderReferencePrice';
import {
  mergePerpDexSlots,
  selectPerpMetasByDex,
} from './utils/perpMetaSelection';
import {
  buildPerpsAccountStatusCheckInitialDetails,
  canApplyPerpsNotActivatedZeroState,
} from './utils/perpsAccountStatusCheckUtils';

import type ServiceHyperliquidCache from './ServiceHyperliquidCache';
import type { IPerpsActiveAssetCtxSnapshotCacheHydration } from './ServiceHyperliquidCache';
import type ServiceHyperliquidExchange from './ServiceHyperliquidExchange';
import type ServiceHyperliquidWallet from './ServiceHyperliquidWallet';
import type { IConfirmedUserAbstractionMode } from './userAbstractionMode';
import type { ISimpleDbPerpData } from '../../dbs/simple/entity/SimpleDbEntityPerp';
import type {
  IPerpsAccountLoadingInfo,
  IPerpsActiveAccountAtom,
  IPerpsActiveAccountStatusDetails,
  IPerpsActiveAccountStatusInfoAtom,
  IPerpsActiveAccountSummaryAtom,
  IPerpsActiveAssetCtxAtom,
  IPerpsActiveOrderBookOptionsAtom,
  IPerpsCommonConfigPersistAtom,
  IPerpsCustomSettings,
  IPerpsDepositNetworksAtom,
  IPerpsDepositToken,
  IPerpsDepositTokensAtom,
  IPerpsSigningMode,
  IPerpsTradesHistoryDataAtom,
  ISpotBalanceItem,
  ITradingMode,
} from '../../states/jotai/atoms';
import type {
  ISpotActiveAssetAtom,
  ISpotActiveAssetCtxAtom,
  ISpotAssetCtxEntry,
} from '../../states/jotai/atoms/spot';
import type { IAccountDeriveTypes } from '../../vaults/types';
import type { IHyperliquidMaxBuilderFee } from '../ServiceWebviewPerp';
import type {
  IPerpServerConfigResponse,
  IPerpServerDepositConfig,
  IPerpServerDepositTokensByNetworkConfig,
} from '../ServiceWebviewPerp/ServiceWebviewPerp';

type IHyperLiquidAgentCredentialInfo = Omit<
  ICoreHyperLiquidAgentCredential,
  'privateKey'
>;

type IAgentManagementAccount = { accountId: string; accountAddress: IHex };
type ISigningSelection = IAgentManagementAccount & {
  mode: IPerpsSigningMode;
  requireCurrentMode?: true;
};
type IAccountStatusCheckOptions = {
  isEnableTradingTrigger?: boolean;
  preserveFundedBalances?: boolean;
  signing?: ISigningSelection;
  refreshAgentOnly?: boolean;
};
type IAgentReadParams = IAgentManagementAccount & { forceRefresh?: boolean };
type IAgentManagementTarget = IAgentManagementAccount & {
  agentName: string;
  agentAddress: string;
};
type IAgentRotationPreview = { token: string; nextAgentAddress: IHex };
type IAgentRotationParams = IAgentManagementTarget & IAgentRotationPreview;
type IPendingAgentRotation = IAgentRotationPreview &
  Pick<IAgentManagementTarget, 'agentName' | 'agentAddress'> & {
    privateKeyHex: string;
    createdAt: number;
  };

const AGENT_ROTATION_PREVIEW_TTL_MS = 15 * 60_000;
const AGENT_REMOVAL_RETRY_DELAY_MS = 500;
const AGENT_REMOVAL_MAX_ATTEMPTS = 5;
const LIQUIDATION_MAP_TIMEOUT_MS = 15_000;

function extractAxiosResponseStatus(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null) {
    return undefined;
  }
  if ('response' in error) {
    const { response } = error as { response?: unknown };
    if (
      typeof response === 'object' &&
      response !== null &&
      'status' in response
    ) {
      const { status } = response as { status?: unknown };
      if (typeof status === 'number' && Number.isFinite(status)) {
        return status;
      }
    }
  }
  if ('httpStatusCode' in error) {
    const { httpStatusCode } = error as { httpStatusCode?: unknown };
    if (typeof httpStatusCode === 'number' && Number.isFinite(httpStatusCode)) {
      return httpStatusCode;
    }
  }
  return undefined;
}

function buildLiquidationMapStatusError(status: number): OneKeyLocalError {
  if (status === 0) {
    return new OneKeyLocalError({
      code: EPerpLiquidationMapErrorCode.Network,
      message: 'Perps liquidation map network error',
      autoToast: false,
    });
  }
  return new OneKeyLocalError({
    code: EPerpLiquidationMapErrorCode.HttpStatus,
    message: `Perps liquidation map request failed with status ${status}`,
    httpStatusCode: status,
    autoToast: false,
  });
}

function isPendingAgentRemoval(error: unknown) {
  const response = (error as IApiRequestError | undefined)?.response;
  return (
    typeof response === 'object' &&
    response !== null &&
    'status' in response &&
    response.status === 'err' &&
    'response' in response &&
    response.response === 'User has pending agent removal'
  );
}

function canAutoRetryPendingAgentRemoval(accountId?: string | null) {
  return Boolean(
    accountId &&
    (accountUtils.isHdAccount({ accountId }) ||
      accountUtils.isImportedAccount({ accountId })),
  );
}

function agentRotationKey({
  accountId,
  accountAddress,
}: IAgentManagementAccount) {
  return `${accountId}:${accountAddress.toLowerCase()}`;
}

function generateAgentPrivateKey() {
  const privateKeyBytes = crypto.getRandomValues(new Uint8Array(32));
  const privateKeyHex = bufferUtils.bytesToHex(privateKeyBytes);
  privateKeyBytes.fill(0);
  return privateKeyHex;
}

type ILoadTradesHistoryOptions = {
  force?: boolean;
};

type ITradesHistoryRequest = {
  refresh: boolean;
  timeBucket: number;
  refreshHook: number;
  superseded?: boolean;
  request?: Promise<IFill[]>;
};

type ITradesHistoryRecovery = {
  stale: boolean;
  latest?: ITradesHistoryRequest;
  pending: Set<ITradesHistoryRequest>;
  pendingFills?: IFill[];
};

type IChangeActiveAssetResult = {
  coin: string;
  assetId: number | undefined;
  universe: IPerpsUniverse | undefined;
  margin: IMarginTable | undefined;
};

// An asset with its trading metadata, as opposed to a coin named ahead of it.
function isLoadedActiveAsset(
  activeAsset: IChangeActiveAssetResult | undefined,
): activeAsset is IChangeActiveAssetResult {
  return Boolean(
    activeAsset?.coin &&
    activeAsset.assetId !== undefined &&
    activeAsset.universe,
  );
}

type ITradingUniverseSnapshot = {
  universesByDex: IPerpsUniverse[][];
  marginTablesMapByDex: Array<IMarginTableMap | undefined>;
  updatedAt?: number;
};

type ISpotMetaSnapshot = {
  tokens: ISpotToken[];
  universes: ISpotUniverse[];
};

type IPerpsAccountSelection = {
  accountId: string | null;
  walletId: string | null;
  indexedAccountId: string | null;
  deriveType: IAccountDeriveTypes;
};

const SPOT_CONTEXTS_REFRESH_TIMEOUT_MS = timerUtils.getTimeDurationMs({
  seconds: 3,
});
const PERPS_ACTIVE_ASSET_CTX_DISPLAY_THROTTLE_MS = 500;

let perpsActiveAssetCtxDisplayLastSetAt = 0;
let perpsActiveAssetCtxDisplayTimer: ReturnType<typeof setTimeout> | undefined;
let perpsActiveAssetCtxDisplayPending: IPerpsActiveAssetCtxAtom | undefined;

async function setPerpsActiveAssetCtxDisplay(
  nextValue: IPerpsActiveAssetCtxAtom,
) {
  const prevValue = await perpsActiveAssetCtxDisplayAtom.get();
  if (
    prevValue?.coin === nextValue?.coin &&
    prevValue?.assetId === nextValue?.assetId &&
    isEqual(prevValue?.ctx, nextValue?.ctx)
  ) {
    return;
  }
  await perpsActiveAssetCtxDisplayAtom.set(nextValue);
}

function clearPerpsActiveAssetCtxDisplayTimer() {
  if (perpsActiveAssetCtxDisplayTimer) {
    clearTimeout(perpsActiveAssetCtxDisplayTimer);
    perpsActiveAssetCtxDisplayTimer = undefined;
  }
}

function schedulePerpsActiveAssetCtxDisplayUpdate({
  nextValue,
  immediate,
}: {
  nextValue: IPerpsActiveAssetCtxAtom;
  immediate?: boolean;
}) {
  if (!nextValue || immediate) {
    clearPerpsActiveAssetCtxDisplayTimer();
    perpsActiveAssetCtxDisplayPending = undefined;
    perpsActiveAssetCtxDisplayLastSetAt = Date.now();
    void setPerpsActiveAssetCtxDisplay(nextValue);
    return;
  }

  const now = Date.now();
  const elapsed = now - perpsActiveAssetCtxDisplayLastSetAt;
  if (
    !perpsActiveAssetCtxDisplayTimer &&
    elapsed >= PERPS_ACTIVE_ASSET_CTX_DISPLAY_THROTTLE_MS
  ) {
    perpsActiveAssetCtxDisplayPending = undefined;
    perpsActiveAssetCtxDisplayLastSetAt = now;
    void setPerpsActiveAssetCtxDisplay(nextValue);
    return;
  }

  perpsActiveAssetCtxDisplayPending = nextValue;
  if (perpsActiveAssetCtxDisplayTimer) {
    return;
  }

  perpsActiveAssetCtxDisplayTimer = setTimeout(
    () => {
      perpsActiveAssetCtxDisplayTimer = undefined;
      const pending = perpsActiveAssetCtxDisplayPending;
      perpsActiveAssetCtxDisplayPending = undefined;
      if (!pending) {
        return;
      }
      perpsActiveAssetCtxDisplayLastSetAt = Date.now();
      void setPerpsActiveAssetCtxDisplay(pending);
    },
    Math.max(0, PERPS_ACTIVE_ASSET_CTX_DISPLAY_THROTTLE_MS - elapsed),
  );
}

function filterSupportedTradeHistoryFills(fills: IFill[]): IFill[] {
  return fills.filter(
    (fill) => !perpsUtils.isPredictionMarketInstrument(fill.coin),
  );
}

// Requests of failed switches are asked about right after they were made, so
// only the latest matter.
const ACTIVE_ASSET_CHANGE_WRITES_KEPT = 32;
// Switches that published an order book target in a row without landing.
const ORDER_BOOK_OPTIONS_REPLACED_KEPT = 4;

@backgroundClass()
export default class ServiceHyperliquid extends ServiceBase {
  private runtimeTradingUniverse: ITradingUniverseSnapshot | undefined;

  private collateralTokensByDex = new Map<string, number>([['', 0]]);

  private runtimeSpotMeta: ISpotMetaSnapshot | undefined;

  private usingPersistedSpotMeta = false;

  public builderAddress: IHex = FALLBACK_BUILDER_ADDRESS;

  public maxBuilderFee: number = FALLBACK_MAX_BUILDER_FEE;

  // Pages keep the id of their latest switch across a restart of this
  // runtime, e.g. the extension's service worker, so the ids start where none
  // of theirs can be.
  private activeAssetChangeRequestId = Date.now();

  // A focus switch can be cancelled after the BG write, before the UI sees its reply.
  private activeRestorationRollback: IChangeActiveAssetResult | undefined;

  private activeAssetLoadCancelled = false;

  private lastCommittedActiveAsset: IChangeActiveAssetResult | undefined;

  // The requests whose switches wrote a mode, an asset or the contexts since
  // the market was last on a token for good, noted where the write takes
  // effect: also one whose call the page saw fail. A failed switch has the
  // market put back only when one of its page's is among them. A switch that
  // completed since, on any page, wrote over the ones before it, and the
  // market is that page's; one that only began leaves them to be put back.
  private activeAssetChangeWrites = new Set<number>();

  // The order book target the current switch published, which a page does
  // for a token as soon as it shows it, and the targets it replaced, latest
  // first: what goes back when the switch fails before it wrote anything
  // else, while its own is still the one in place. The one it found can be
  // the target of a switch before it that never landed either, so the ones
  // that one replaced are kept behind it.
  private orderBookOptionsBeforeChange:
    | {
        requestId: number;
        replaced: IPerpsActiveOrderBookOptionsAtom[];
        published: NonNullable<IPerpsActiveOrderBookOptionsAtom>;
      }
    | undefined;

  private activePerpsAccountChangeRequestId = 0;

  // The old account remains published while we hydrate its replacement.
  private retiringAccount?: IPerpsActiveAccountAtom;

  private tokenSelectorFavoriteUpdateQueue = Promise.resolve();

  // Cuts short the change on its way, and returns the request id of the
  // switch that asked. Every page's switches take theirs from here, so the id
  // tells whether a switch still holds the market, also across extension tabs.
  @backgroundMethod()
  async cancelPendingActiveAssetChange(params?: {
    requestId: number;
  }): Promise<number> {
    if (params) {
      // Stop the asset load but keep the request's ownership of rollback.
      if (this.isActiveAssetChangeCurrent(params.requestId))
        this.activeAssetLoadCancelled = true;
      return this.activeAssetChangeRequestId;
    }
    return this.beginActiveAssetChange();
  }

  private beginActiveAssetChange(): number {
    this.activeRestorationRollback = undefined;
    this.activeAssetLoadCancelled = false;
    this.activeAssetChangeRequestId += 1;
    return this.activeAssetChangeRequestId;
  }

  private isActiveAssetChangeCurrent(requestId: number): boolean {
    return requestId === this.activeAssetChangeRequestId;
  }

  private noteActiveAssetChangeWrite(requestId: number): void {
    const writes = this.activeAssetChangeWrites;
    writes.add(requestId);
    if (writes.size > ACTIVE_ASSET_CHANGE_WRITES_KEPT) {
      const [oldest] = writes;
      writes.delete(oldest);
    }
  }

  // The market is on a token for good as far as this runtime can tell: a
  // perp asset loaded, or a loaded spot token with its mode. What the
  // switches before wrote is over; the one that got it there can still fail
  // in its page, and is put back then. Called as the write that completes
  // the market takes effect, before its save to storage is through, so that
  // what another switch writes meanwhile comes after it and stays.
  private settleActiveAssetChangeWrites(requestId: number): Set<number> {
    const before = this.activeAssetChangeWrites;
    this.activeAssetChangeWrites = new Set([requestId]);
    return before;
  }

  // The write that completed the market did not stay, e.g. its save failed
  // and the asset went back: the writes before it are in the market again,
  // ahead of the ones noted since.
  private reopenActiveAssetChangeWrites(before: Set<number>): void {
    this.activeAssetChangeWrites = new Set([
      ...before,
      ...this.activeAssetChangeWrites,
    ]);
  }

  // The order book target for the token the market is on: the latest of the
  // targets given that is that token's, or else the token's without any
  // aggregation, which its page replaces when it publishes next.
  private async getOrderBookOptionsOfMarket(
    targets: IPerpsActiveOrderBookOptionsAtom[],
  ): Promise<IPerpsActiveOrderBookOptionsAtom> {
    const [mode, spotAsset, perpAsset] = await Promise.all([
      tradingModeAtom.get(),
      spotActiveAssetAtom.get(),
      perpsActiveAssetAtom.get(),
    ]);
    const asset = mode === 'spot' ? spotAsset : perpAsset;
    if (!asset?.coin) return targets[0];
    return (
      targets.find((target) => target?.coin === asset.coin) ?? {
        coin: asset.coin,
        assetId: asset.assetId,
        nSigFigs: null,
        mantissa: null,
      }
    );
  }

  // main only mirrors these atoms and its copy is refreshed by a broadcast whose
  // delivery is not confirmed, so a resync that reads the mirror can converge on
  // a mode and coin this runtime never chose. Reading them here keeps the
  // authoritative side as the source for that decision.
  @backgroundMethod()
  async getActiveTradeInstrumentTarget(): Promise<{
    mode: ITradingMode;
    spotAsset: { coin: string; universe?: ISpotUniverse } | undefined;
    perpAsset: { coin: string } | undefined;
  }> {
    const [mode, spotAsset, perpAsset] = await Promise.all([
      tradingModeAtom.get(),
      spotActiveAssetAtom.get(),
      perpsActiveAssetAtom.get(),
    ]);
    return {
      mode: mode ?? 'perp',
      spotAsset: spotAsset?.coin
        ? { coin: spotAsset.coin, universe: spotAsset.universe }
        : undefined,
      perpAsset: perpAsset?.coin ? { coin: perpAsset.coin } : undefined,
    };
  }

  private rememberCommittedActiveAsset(
    activeAsset: IChangeActiveAssetResult | undefined,
  ): void {
    if (isLoadedActiveAsset(activeAsset)) {
      this.lastCommittedActiveAsset = activeAsset;
    }
  }

  // After a switch that failed or could not load its token, while that switch
  // still holds the market: an active asset without trading metadata, e.g. a
  // coin named for a switch that never landed, goes back to the last one
  // loaded, and the trading mode to the spot token given or else perp. A
  // switch begun since, on any page, owns the market, so nothing goes back.
  // The perp asset is returned as held here, since the UI's copy of the atom
  // follows a broadcast that can still be on its way.
  //
  // Nothing of that goes back unless the switch wrote to the market since a
  // switch last completed, or an earlier one of its page did, which the page
  // names in `unsettledRequestIds`. Otherwise the market is the one the
  // switch found, e.g. another extension tab's, also where that tab completed
  // a switch after a write of this page, and must not move to this page's
  // token.
  // Only the order book target the switch published goes back, to the one of
  // the token the market is on, and the request ends here, so a write of it
  // still on its way is dropped. That page goes back alone, as after losing
  // the market.
  @backgroundMethod()
  async restoreActiveAssetAfterFailedChange(params: {
    requestId: number;
    spotAsset?: ISpotActiveAssetAtom;
    unsettledRequestIds?: readonly number[];
  }): Promise<{
    restored: boolean;
    perpAsset: IChangeActiveAssetResult | undefined;
  }> {
    const notRestored = { restored: false, perpAsset: undefined };
    const isCurrent = () => this.isActiveAssetChangeCurrent(params.requestId);
    if (!isCurrent()) return notRestored;
    const wroteMarket = [
      params.requestId,
      ...(params.unsettledRequestIds ?? []),
    ].some((requestId) => this.activeAssetChangeWrites.has(requestId));
    if (!wroteMarket) {
      const target = this.orderBookOptionsBeforeChange;
      this.beginActiveAssetChange();
      if (
        target?.requestId === params.requestId &&
        isEqual(await perpsActiveOrderBookOptionsAtom.get(), target.published)
      ) {
        await perpsActiveOrderBookOptionsAtom.set(
          await this.getOrderBookOptionsOfMarket(target.replaced),
        );
      }
      return notRestored;
    }
    let perpAsset = await perpsActiveAssetAtom.get();
    if (!isCurrent()) return notRestored;
    const rollbackAsset =
      this.activeRestorationRollback ??
      (isLoadedActiveAsset(perpAsset)
        ? undefined
        : this.lastCommittedActiveAsset);
    if (rollbackAsset && !isEqual(perpAsset, rollbackAsset)) {
      await perpsActiveAssetAtom.set(rollbackAsset);
      perpAsset = rollbackAsset;
      if (!isCurrent()) return notRestored;
    }
    if (!(await this.setTradingModeWhileCurrent(params)) || !isCurrent()) {
      return notRestored;
    }
    this.activeRestorationRollback = undefined;
    // Back on a token for good, with nothing left to put back.
    this.activeAssetChangeWrites.clear();
    return { restored: true, perpAsset };
  }

  // Sets the trading mode a UI switch goes to, perp or else the spot token
  // given, while that switch holds the market: one begun since on another
  // page, e.g. an extension tab, owns them, so this one writes nothing more
  // and learns it lost the market.
  @backgroundMethod()
  async setTradingModeForActiveAssetChange(params: {
    requestId: number;
    spotAsset?: ISpotActiveAssetAtom;
  }): Promise<boolean> {
    if (!this.isActiveAssetChangeCurrent(params.requestId)) return false;
    return this.setTradingModeWhileCurrent(params);
  }

  // Resolves to whether the request still holds the market after the writes.
  private async setTradingModeWhileCurrent(params: {
    requestId: number;
    spotAsset?: ISpotActiveAssetAtom;
  }): Promise<boolean> {
    const isCurrent = () => this.isActiveAssetChangeCurrent(params.requestId);
    this.noteActiveAssetChangeWrite(params.requestId);
    if (params.spotAsset) {
      await spotActiveAssetAtom.set(params.spotAsset);
      if (!isCurrent()) return false;
    }
    // A loaded spot token with its mode is all of a spot market; a perp one
    // still needs its asset loaded, and a spot token named before the spot
    // markets have loaded is no market yet.
    const writesBefore =
      params.spotAsset?.universe && params.spotAsset.assetId !== undefined
        ? this.settleActiveAssetChangeWrites(params.requestId)
        : undefined;
    try {
      await tradingModeAtom.set(params.spotAsset ? 'spot' : 'perp');
    } catch (error) {
      if (writesBefore) this.reopenActiveAssetChangeWrites(writesBefore);
      throw error;
    }
    return isCurrent();
  }

  // Clears the active asset's contexts for a UI switch, which the
  // subscriptions fill in again, while that switch holds the market: one
  // begun since on another page, e.g. an extension tab, has its own contexts
  // in by then. A spot switch gives the context it shows meanwhile. Resolves
  // to whether the switch still holds the market.
  @backgroundMethod()
  async clearActiveAssetCtxForActiveAssetChange(params: {
    requestId: number;
    spotAssetCtx?: ISpotActiveAssetCtxAtom;
  }): Promise<boolean> {
    const isCurrent = () => this.isActiveAssetChangeCurrent(params.requestId);
    if (!isCurrent()) return false;
    this.noteActiveAssetChangeWrite(params.requestId);
    await perpsActiveAssetCtxAtom.set(undefined);
    if (!isCurrent()) return false;
    // Also drops a display update still waiting for its turn.
    schedulePerpsActiveAssetCtxDisplayUpdate({
      nextValue: undefined,
      immediate: true,
    });
    await perpsActiveAssetDataAtom.set(undefined);
    if (!isCurrent()) return false;
    await spotActiveAssetCtxAtom.set(params.spotAssetCtx);
    return isCurrent();
  }

  // Sets what the order book subscription is for. The subscriptions stop
  // while it names another token than the market, so it is taken only from
  // the switch that holds the market, e.g. for a token still loading, or for
  // the token the market is on, e.g. as its tick size changes. Any other
  // comes from a page another one took the market from, e.g. an extension
  // tab. Resolves to whether it was taken.
  @backgroundMethod()
  async setActiveOrderBookOptions(params: {
    /** The page's latest switch; none for a page that has not switched. */
    requestId?: number;
    options: NonNullable<IPerpsActiveOrderBookOptionsAtom>;
  }): Promise<boolean> {
    const holdsMarket =
      params.requestId !== undefined &&
      this.isActiveAssetChangeCurrent(params.requestId);
    if (!holdsMarket) {
      const { mode, spotAsset, perpAsset } =
        await this.getActiveTradeInstrumentTarget();
      const marketCoin = mode === 'spot' ? spotAsset?.coin : perpAsset?.coin;
      if (!marketCoin || marketCoin !== params.options.coin) return false;
    }
    const previous = await perpsActiveOrderBookOptionsAtom.get();
    // Kept for the switch that holds the market: the one it published last,
    // and what was there before its first.
    if (holdsMarket && params.requestId !== undefined) {
      const kept = this.orderBookOptionsBeforeChange;
      if (kept?.requestId === params.requestId) {
        kept.published = params.options;
      } else {
        this.orderBookOptionsBeforeChange = {
          requestId: params.requestId,
          replaced: [
            previous,
            ...(kept && isEqual(previous, kept.published) ? kept.replaced : []),
          ].slice(0, ORDER_BOOK_OPTIONS_REPLACED_KEPT),
          published: params.options,
        };
      }
    }
    if (!isEqual(previous, params.options)) {
      await perpsActiveOrderBookOptionsAtom.set(params.options);
    }
    return true;
  }

  // An external wallet lookup may keep the same binding. Only retire it
  // once we start hydrating a different account, before it is published.
  isCurrentAccountBinding(account: IPerpsActiveAccountAtom) {
    return (
      account !== this.retiringAccount &&
      jotaiDefaultStore.get(perpsActiveAccountAtom.atom()) === account
    );
  }

  private async getAccountFrameScope() {
    const requestId = this.activePerpsAccountChangeRequestId;
    const activeAccount = await perpsActiveAccountAtom.get();
    // A subscription handler may resume after another account is selected,
    // even after a round trip back to the same address.
    const isCurrent = () =>
      requestId === this.activePerpsAccountChangeRequestId &&
      this.isCurrentAccountBinding(activeAccount);
    return { activeAccount, isCurrent };
  }

  private async updateTokenSelectorFavoriteInBg({
    mode,
    coin,
    action,
  }: {
    mode: ITokenSelectorFavoriteMode;
    coin: string;
    action: ITokenSelectorFavoriteAction;
  }) {
    let result: {
      favorites: string[];
      action: IResolvedTokenSelectorFavoriteAction;
    };
    if (mode === 'perp' && action === 'remove') {
      await this.backgroundApi.serviceMarketV2.syncToMarketWatchList({
        coin,
        action,
      });
    }
    const [currentPerpFavorites, currentSpotFavorites] = await Promise.all([
      perpTokenFavoritesPersistAtom.get(),
      spotTokenFavoritesPersistAtom.get(),
    ]);
    let nextPerpFavorites = dedupeTokenSelectorFavoriteCoins(
      currentPerpFavorites.favorites,
    );
    let nextSpotFavorites = dedupeTokenSelectorFavoriteCoins(
      currentSpotFavorites.favorites,
    );
    if (mode === 'spot') {
      result = updateTokenSelectorFavoriteCoins({
        favorites: currentSpotFavorites.favorites,
        coin,
        action,
      });
      nextSpotFavorites = result.favorites;
      if (
        !isSameStringArray(result.favorites, currentSpotFavorites.favorites)
      ) {
        await spotTokenFavoritesPersistAtom.set({
          ...currentSpotFavorites,
          favorites: result.favorites,
        });
      }
    } else {
      result = updateTokenSelectorFavoriteCoins({
        favorites: currentPerpFavorites.favorites,
        coin,
        action,
      });
      nextPerpFavorites = result.favorites;
      if (
        !isSameStringArray(result.favorites, currentPerpFavorites.favorites)
      ) {
        await perpTokenFavoritesPersistAtom.set({
          ...currentPerpFavorites,
          favorites: result.favorites,
        });
      }
    }

    const currentOrder = await perpsFavoritesOrderPersistAtom.get();
    const nextSequence = reconcileTokenSelectorFavoritesOrder({
      sequence: currentOrder.sequence,
      perpFavorites: nextPerpFavorites,
      spotFavorites: nextSpotFavorites,
    });
    if (!isSameFavoritesOrderSequence(nextSequence, currentOrder.sequence)) {
      await perpsFavoritesOrderPersistAtom.set({
        sequence: nextSequence,
      });
    }

    const watchListAction = action === 'toggle' ? result.action : action;
    if (mode === 'perp' && watchListAction !== 'none' && action !== 'remove') {
      await this.backgroundApi.serviceMarketV2.syncToMarketWatchList({
        coin,
        action: watchListAction,
      });
    }

    return result;
  }

  @backgroundMethod()
  async updateTokenSelectorFavorite({
    mode,
    coin,
    action = 'toggle',
  }: {
    mode: ITokenSelectorFavoriteMode;
    coin: string;
    action?: ITokenSelectorFavoriteAction;
  }) {
    const task = this.tokenSelectorFavoriteUpdateQueue
      .catch(() => undefined)
      .then(() =>
        this.updateTokenSelectorFavoriteInBg({
          mode,
          coin,
          action,
        }),
      );
    this.tokenSelectorFavoriteUpdateQueue = task.then(
      () => undefined,
      () => undefined,
    );
    return task;
  }

  // Avoids async atom reads in the hot path — written to atom on a throttled schedule
  private _spotPriceCache: Record<string, ISpotAssetCtxEntry> = {};

  // The price cache also holds mids, so track which marks came from contexts.
  private _spotContextPriceCoins = new Set<string>();

  private _spotPriceDirty = false;

  private _spotPriceFlushTimer: ReturnType<typeof setTimeout> | null = null;

  private spotValuationPrices: Record<string, string> | undefined;

  private latestSpotContexts?: IWsSpotAssetCtxs;

  private spotContextsReceivedAt = 0;

  private fallbackOutcomeIds?: ReadonlySet<number>;

  private spotBalanceSequence = 0;

  private getFallbackOutcomes = cacheUtils.memoizee(
    async () => {
      const { questions } =
        await hyperLiquidApiClients.infoClient.outcomeMeta();
      this.fallbackOutcomeIds = new Set(
        questions.map((question) => question.fallbackOutcome),
      );
      return this.fallbackOutcomeIds;
    },
    {
      max: 1,
      maxAge: timerUtils.getTimeDurationMs({ seconds: 30 }),
      promise: true,
      dispose: () => {
        this.fallbackOutcomeIds = undefined;
      },
    },
  );

  private _fetchSpotExternalMarketCaps = cacheUtils.memoizee(
    async (): Promise<Record<string, string>> => {
      const idToSymbol =
        perpsUtils.SPOT_EXTERNAL_MARKET_CAP_COINGECKO_ID_SYMBOL_MAP;
      const tokens = await this.backgroundApi.serviceMarket.fetchCategory(
        'all',
        Object.keys(idToSymbol),
        false,
      );
      const marketCaps: Record<string, string> = {};
      for (const token of tokens) {
        const symbol = idToSymbol[token.coingeckoId];
        const marketCap = new BigNumber(token.marketCap ?? 0);
        if (symbol && marketCap.isFinite() && marketCap.gt(0)) {
          marketCaps[symbol] = marketCap.toFixed();
        }
      }
      return marketCaps;
    },
    {
      promise: true,
      maxAge: timerUtils.getTimeDurationMs({ hour: 1 }),
    },
  );

  private _flushSpotPrices(map: Record<string, ISpotAssetCtxEntry>) {
    // allMids only sets markPx, spotAssetCtxs sets full entry — merge so neither overwrites the other
    for (const [key, entry] of Object.entries(map)) {
      const existing = this._spotPriceCache[key];
      if (existing) {
        this._spotPriceCache[key] = { ...existing, ...entry };
      } else {
        this._spotPriceCache[key] = entry;
      }
    }
    this._spotPriceDirty = true;

    if (!this._spotPriceFlushTimer) {
      void spotAssetCtxsMapAtom.set({ ...this._spotPriceCache });
      this._spotPriceDirty = false;
      this._spotPriceFlushTimer = setTimeout(() => {
        this._spotPriceFlushTimer = null;
        if (this._spotPriceDirty) {
          void spotAssetCtxsMapAtom.set({ ...this._spotPriceCache });
          this._spotPriceDirty = false;
        }
      }, 1000);
    }
  }

  // Cached in-memory so WS handlers don't need async SimpleDb reads on the hot path
  private _spotMappings: {
    pairToBaseName: Record<string, string>;
    baseNameToAssetId: Record<string, number>;
    baseNameToSzDecimals: Record<string, number>;
    baseNameToPairName: Record<string, string>;
  } = {
    pairToBaseName: {},
    baseNameToAssetId: {},
    baseNameToSzDecimals: {},
    baseNameToPairName: {},
  };

  // OK-53208: survives Perp tab detach/remount; component refs reset on
  // unmount and would otherwise repeat refreshTradingMeta + changeActiveAsset
  // on every modal push.
  private _initialSymbolSelectClaimed = false;

  // A context-less caller picks the market before the Perp page mounts, so the
  // switch event it emits has no listener yet and the cold-start restore would
  // replay the previous session's instrument over the user's choice.
  private _pendingInitialTradeInstrument:
    | { coin: string; mode: ITradingMode }
    | undefined;

  private _pendingInitialTradeInstrumentRequestId: string | undefined;

  constructor({ backgroundApi }: { backgroundApi: any }) {
    super({ backgroundApi });
    void this.init();
  }

  @backgroundMethod()
  async tryClaimInitialSymbolSelect(): Promise<boolean> {
    if (this._initialSymbolSelectClaimed) {
      return false;
    }
    this._initialSymbolSelectClaimed = true;
    return true;
  }

  // Ignored once the latch is taken: from then on the Perp page is live and
  // switches through the event bus, so a value recorded here could only
  // override a market the user picked afterwards. That makes "first mount
  // only" a property of the store rather than a rule every caller upholds.
  @backgroundMethod()
  async setPendingInitialTradeInstrument(params: {
    coin: string;
    mode: ITradingMode;
    requestId?: string;
  }): Promise<void> {
    if (!params.coin || this._initialSymbolSelectClaimed) {
      return;
    }
    this._pendingInitialTradeInstrument = {
      coin: params.coin,
      mode: params.mode,
    };
    this._pendingInitialTradeInstrumentRequestId = params.requestId;
  }

  @backgroundMethod()
  async clearPendingInitialTradeInstrument({
    requestId,
  }: {
    requestId: string;
  }): Promise<void> {
    if (this._pendingInitialTradeInstrumentRequestId === requestId) {
      this._pendingInitialTradeInstrument = undefined;
      this._pendingInitialTradeInstrumentRequestId = undefined;
    }
  }

  // Three sequential proxy hops used to sit between the first Perp frame and
  // the symbol it should show. Each is cheap when the background is idle and
  // ~220ms when it is not, which is exactly the cold start the user waits on.
  // The universe read stays behind `claimed` so a non-claiming run does no more
  // work than before.
  @backgroundMethod()
  async prepareInitialSymbolSelect(): Promise<{
    claimed: boolean;
    pendingInitialTradeInstrument:
      | { coin: string; mode: ITradingMode }
      | undefined;
    instrumentTarget: Awaited<
      ReturnType<ServiceHyperliquid['getActiveTradeInstrumentTarget']>
    >;
    tradingUniverse:
      | Awaited<ReturnType<ServiceHyperliquid['getTradingUniverse']>>
      | undefined;
  }> {
    const claimed = await this.tryClaimInitialSymbolSelect();
    // Taking it here rather than in the setter keeps the two halves of "first
    // mount only" next to each other; a call that lost the race is already
    // a no-op by the line above.
    const pendingInitialTradeInstrument = claimed
      ? this._pendingInitialTradeInstrument
      : undefined;
    this._pendingInitialTradeInstrument = undefined;
    this._pendingInitialTradeInstrumentRequestId = undefined;
    const instrumentTarget = await this.getActiveTradeInstrumentTarget();
    const tradingUniverse = claimed
      ? await this.getTradingUniverse()
      : undefined;
    return {
      claimed,
      pendingInitialTradeInstrument,
      instrumentTarget,
      tradingUniverse,
    };
  }

  private get exchangeService(): ServiceHyperliquidExchange {
    return this.backgroundApi.serviceHyperliquidExchange;
  }

  private get cacheService(): ServiceHyperliquidCache {
    return this.backgroundApi.serviceHyperliquidCache;
  }

  private get walletService(): ServiceHyperliquidWallet {
    return this.backgroundApi.serviceHyperliquidWallet;
  }

  private resolveInfoRequestCoin(coin: string) {
    const { dexLabel } = parseDexCoin(coin);
    return {
      apiCoin: coin,
      dex: dexLabel,
    };
  }

  private async getAssetCtxByCoin(coin: string) {
    const { infoClient } = hyperLiquidApiClients;
    const { apiCoin, dex } = this.resolveInfoRequestCoin(coin);
    const [meta, assetCtxs] = dex
      ? await infoClient.metaAndAssetCtxs({ dex })
      : await infoClient.metaAndAssetCtxs();
    const ctxIndex = meta.universe.findIndex((item) => item.name === apiCoin);
    if (ctxIndex < 0) {
      return undefined;
    }
    return assetCtxs[ctxIndex];
  }

  private async init() {
    // Register the locale provider so we can fall back when needed.
    hyperLiquidErrorResolver.setLocaleProvider(async () => {
      const config = await this.backgroundApi.simpleDb.perp.getPerpData();
      return config.hyperliquidErrorLocales;
    });

    void this.backgroundApi.simpleDb.perp
      .getPerpData()
      .then(async (config) => {
        this.builderAddress = (config.hyperliquidBuilderAddress ||
          FALLBACK_BUILDER_ADDRESS) as IHex;
        this.maxBuilderFee =
          config.hyperliquidMaxBuilderFee || FALLBACK_MAX_BUILDER_FEE;

        // Initialize the error resolver with locale data.
        hyperLiquidErrorResolver.updateLocales(config.hyperliquidErrorLocales);
        const cachedTabs = config.tokenSelectorTabs;
        if (cachedTabs) {
          // A faster server response, including an empty list, wins.
          await perpTokenSelectorTabsAtom.set(
            (current) => current ?? cachedTabs,
          );
        }
      })
      .catch((error) => {
        console.error('Failed to load perp config:', error);
      });
  }

  async parseDepositConfig({
    depositTokenConfig,
    depositTokensByNetwork,
  }: {
    depositTokenConfig?: IPerpServerDepositConfig[];
    depositTokensByNetwork?: IPerpServerDepositTokensByNetworkConfig;
  }) {
    if (!isNil(depositTokensByNetwork)) {
      const { networks, tokensMap, defaultTokens } =
        await buildDepositConfigFromTokensByNetwork({
          tokensByNetwork: depositTokensByNetwork,
          getNetworkSafe: ({ networkId }) =>
            this.backgroundApi.serviceNetwork.getNetworkSafe({ networkId }),
        });

      await perpsDepositNetworksAtom.set((prev): IPerpsDepositNetworksAtom => {
        return {
          ...prev,
          networks,
        };
      });
      await perpsDepositTokensAtom.set((prev): IPerpsDepositTokensAtom => {
        const tokens = Object.values(tokensMap).flat();
        const selectedToken = resolvePerpsDepositSelectedToken({
          tokens,
          currentToken: prev.currentPerpsDepositSelectedToken,
          defaultTokens,
        });
        return {
          ...prev,
          tokens: tokensMap,
          serverTokens: tokens,
          defaultTokens,
          currentPerpsDepositSelectedToken: selectedToken,
          depositTokenListSource: 'serverConfig',
        };
      });
      return;
    }

    if (isNil(depositTokenConfig)) {
      return;
    }
    const networks = depositTokenConfig.map((item) => item.network);
    const tokens = depositTokenConfig.flatMap((item) => item.tokens);
    const defaultTokens = tokens.filter((token) => token.isDefault);
    await perpsDepositNetworksAtom.set((prev): IPerpsDepositNetworksAtom => {
      return {
        ...prev,
        networks,
      };
    });
    const tokensMap: Record<string, IPerpsDepositToken[]> = {};
    networks.forEach((network) => {
      const networkTokens = tokens.filter(
        (token) => token.networkId === network.networkId,
      );
      tokensMap[network.networkId] = networkTokens;
    });
    await perpsDepositTokensAtom.set((prev): IPerpsDepositTokensAtom => {
      const selectedToken = resolvePerpsDepositSelectedToken({
        tokens,
        currentToken: prev.currentPerpsDepositSelectedToken,
        defaultTokens,
      });
      return {
        ...prev,
        tokens: tokensMap,
        serverTokens: tokens,
        defaultTokens,
        currentPerpsDepositSelectedToken: selectedToken,
        depositTokenListSource: 'serverConfig',
      };
    });
  }

  @backgroundMethod()
  async updatePerpConfig(
    {
      referrerConfig,
      customSettings,
      customLocalStorage,
      customLocalStorageV2,
      commonConfig,
      bannerConfig,
      depositTokenConfig,
      depositTokensByNetwork,
      hyperLiquidErrorLocales,
      tokenSearchAliases,
      tokenSelectorTabs,
      perpsAssetMetaMap,
      activityCards,
    }: IPerpServerConfigResponse,
    options?: { fromServerConfig?: boolean },
  ) {
    const nextTabs =
      tokenSelectorTabs ?? (options?.fromServerConfig ? [] : undefined);
    let shouldNotifyToDapp = false;

    // Check configVersion change before updating
    const prevConfig = await this.backgroundApi.simpleDb.perp.getPerpData();
    const prevConfigVersion = prevConfig.configVersion;
    const newConfigVersion = referrerConfig?.configVersion;
    const isConfigVersionChanged =
      !isNil(newConfigVersion) && prevConfigVersion !== newConfigVersion;

    // If configVersion changed, remove all agent credentials
    if (isConfigVersionChanged) {
      defaultLogger.perp.agentLifeCycle.trackReason({
        reason: 'config_version_changed_reset',
        statusDetails: {
          configVersionOld: prevConfigVersion,
          configVersionNew: newConfigVersion,
        },
      });
      try {
        await this.removeAllAgentCredentialsAndResetStatus();
      } catch (error) {
        // Do not block trading if cleanup fails
        console.error(
          '[ServiceHyperliquid] Failed to remove agent credentials:',
          error,
        );
      }
    }

    await perpsCommonConfigPersistAtom.set(
      (prev): IPerpsCommonConfigPersistAtom => {
        const newVal = perfUtils.buildNewValueIfChanged(prev, {
          ...prev,
          ...(options?.fromServerConfig && { perpConfigLoaded: true }),
          perpConfigCommon: {
            ...prev.perpConfigCommon,
            ...(commonConfig && {
              usePerpWeb: commonConfig.usePerpWeb === true,
              disablePerp: commonConfig.disablePerp === true,
              disablePerpActionPerp:
                commonConfig.disablePerpActionPerp === true,
              ipDisablePerp: commonConfig.ipDisablePerp === true,
              unifoldDepositEnabled:
                commonConfig.unifoldDepositEnabled === true,
              withdrawChannel:
                commonConfig.withdrawChannel === 'legacy' ? 'legacy' : 'cctp',
            }),
            perpBannerConfig: options?.fromServerConfig
              ? bannerConfig
              : (bannerConfig ?? prev.perpConfigCommon.perpBannerConfig),
            activityCards: options?.fromServerConfig
              ? (activityCards ?? [])
              : (activityCards ?? prev.perpConfigCommon.activityCards),
          },
        });
        return newVal;
      },
    );
    await this.parseDepositConfig({
      depositTokenConfig,
      depositTokensByNetwork,
    });
    await this.backgroundApi.simpleDb.perp.setPerpData(
      (prev): ISimpleDbPerpData => {
        const newConfig: ISimpleDbPerpData = {
          ...prev,
          hyperliquidBuilderAddress:
            referrerConfig?.referrerAddress || prev?.hyperliquidBuilderAddress,
          hyperliquidMaxBuilderFee: isNil(referrerConfig?.referrerRate)
            ? prev?.hyperliquidMaxBuilderFee
            : referrerConfig?.referrerRate,
          agentTTL: referrerConfig.agentTTL ?? prev?.agentTTL,
          serverReferralCode:
            referrerConfig.referralCode || prev?.serverReferralCode,
          configVersion: referrerConfig.configVersion ?? prev?.configVersion,
          hyperliquidCustomSettings:
            customSettings || prev?.hyperliquidCustomSettings,
          hyperliquidCustomLocalStorage:
            customLocalStorage || prev?.hyperliquidCustomLocalStorage,
          hyperliquidCustomLocalStorageV2:
            customLocalStorageV2 || prev?.hyperliquidCustomLocalStorageV2,
          hyperliquidErrorLocales:
            hyperLiquidErrorLocales || prev?.hyperliquidErrorLocales,
          tokenSearchAliases: tokenSearchAliases || prev?.tokenSearchAliases,
          tokenSelectorTabs: nextTabs ?? prev?.tokenSelectorTabs,
          perpsAssetMetaMap: perpsAssetMetaMap || prev?.perpsAssetMetaMap,
        };
        if (
          prev &&
          isEqual(omitBy(newConfig, isUndefined), omitBy(prev, isUndefined))
        ) {
          return prev;
        }
        shouldNotifyToDapp = true;
        return newConfig;
      },
    );

    // Update the error resolver locale data.
    hyperLiquidErrorResolver.updateLocales(hyperLiquidErrorLocales);

    if (nextTabs) {
      await perpTokenSelectorTabsAtom.set(nextTabs);
    }

    if (shouldNotifyToDapp) {
      const config = await this.backgroundApi.simpleDb.perp.getPerpData();
      await this.backgroundApi.serviceDApp.notifyHyperliquidPerpConfigChanged({
        hyperliquidBuilderAddress: config.hyperliquidBuilderAddress,
        hyperliquidMaxBuilderFee: config.hyperliquidMaxBuilderFee,
      });
    }
  }

  async removeAllAgentCredentialsAndResetStatus() {
    // Remove all agent credentials from local db
    await localDb.removeAllHyperLiquidAgentCredentials();

    // Clear related caches
    this.fetchExtraAgentsWithCache.clear();
    this.getUserApprovedMaxBuilderFeeWithCache.clear();
    hyperLiquidCache.activatedUser = {};
    hyperLiquidCache.referrerCodeSetDone = {};
    hyperLiquidCache.referrerCodeSetInFlight = {};

    // Dispose exchange client and reset account status
    await this.disposeExchangeClients();
  }

  private _perpsConfigRequest:
    | Promise<IApiClientResponse<IPerpServerConfigResponse>>
    | undefined;

  @backgroundMethod()
  async updatePerpsConfigByServer() {
    // Focus, modal open and submission must share one request so an older
    // response cannot overwrite a newer emergency withdrawal policy.
    if (!this._perpsConfigRequest) {
      this._perpsConfigRequest = this._fetchPerpsConfigByServer().finally(
        () => {
          this._perpsConfigRequest = undefined;
        },
      );
    }
    return this._perpsConfigRequest;
  }

  private async _fetchPerpsConfigByServer() {
    const client = await this.getClient(EServiceEndpointEnum.Utility);
    const resp = await client.get<
      IApiClientResponse<IPerpServerConfigResponse>
    >('/utility/v1/perp-config', {
      params: { assetTypeVersion: PERPS_ASSET_TYPE_VERSION },
    });
    const resData = resp.data;

    if (!resData?.data?.referrerConfig) {
      throw new OneKeyLocalError('Invalid Perps configuration response');
    }

    if (process.env.NODE_ENV !== 'production') {
      // TODO devSettings ignore server config 11
      // TODO remove
      // resData.data.referrerRate = 65;
    }
    await this.updatePerpConfig(
      {
        referrerConfig: resData?.data?.referrerConfig,
        customSettings: resData?.data?.customSettings,
        customLocalStorage: resData?.data?.customLocalStorage,
        customLocalStorageV2: {
          ...HYPER_LIQUID_CUSTOM_LOCAL_STORAGE_V2_PRESET,
          ...resData?.data?.customLocalStorageV2,
        },
        commonConfig: resData?.data?.commonConfig ?? {},
        bannerConfig: resData?.data?.bannerConfig,
        depositTokenConfig: resData?.data?.depositTokenConfig,
        depositTokensByNetwork: resData?.data?.depositTokensByNetwork,
        hyperLiquidErrorLocales: resData?.data?.hyperLiquidErrorLocales,
        tokenSearchAliases: resData?.data?.tokenSearchAliases,
        tokenSelectorTabs: resData?.data?.tokenSelectorTabs,
        perpsAssetMetaMap: resData?.data?.perpsAssetMetaMap,
        activityCards: resData?.data?.activityCards,
      },
      { fromServerConfig: true },
    );
    return resData;
  }

  @backgroundMethod()
  async updatePerpsConfigByServerWithCache() {
    return this._updatePerpsConfigByServerWithCache();
  }

  @backgroundMethod()
  async updatePerpsConfigByServerSilently({
    ignoreCache = false,
  }: { ignoreCache?: boolean } = {}) {
    try {
      if (ignoreCache) {
        await this._updatePerpsConfigByServerWithCache.clear();
      }
      return await this.updatePerpsConfigByServerWithCache();
    } catch (error) {
      errorToastUtils.toastIfErrorDisable(error);
      console.warn('[ServiceHyperliquid] Failed to update perp config', error);
      return undefined;
    }
  }

  _updatePerpsConfigByServerWithCache = cacheUtils.memoizee(
    async () => {
      return this.updatePerpsConfigByServer();
    },
    {
      max: 20,
      // 5 min: fast enough to propagate hot/newList and server-side perp disable / builder
      // config changes, while still deduping redundant focus-driven fetches.
      maxAge: timerUtils.getTimeDurationMs({ minute: 5 }),
      promise: true,
    },
  );

  @backgroundMethod()
  async getTokenSearchAliases() {
    // Ensure config is loaded (uses memoizee cache)
    void this.updatePerpsConfigByServerSilently();
    const config = await this.backgroundApi.simpleDb.perp.getPerpData();
    return config.tokenSearchAliases;
  }

  @backgroundMethod()
  async getPerpsAssetMetaMap() {
    try {
      await this.updatePerpsConfigByServerWithCache();
    } catch {
      // Use the persisted config if the refresh fails.
    }
    const config = await this.backgroundApi.simpleDb.perp.getPerpData();
    return config.perpsAssetMetaMap;
  }

  private _getFillKey(fill: IFill): string {
    if (typeof fill.tid === 'number' && fill.tid !== 0) {
      return `tid:${fill.tid}`;
    }
    return `${fill.hash}-${fill.oid}-${fill.time}-${fill.coin}-${fill.side}-${fill.px}-${fill.sz}`;
  }

  private _sortAndDedupeFills(fills: IFill[]): IFill[] {
    const fillMap = new Map<string, IFill>();
    for (const fill of fills) {
      const key = this._getFillKey(fill);
      const existing = fillMap.get(key);
      if (!existing || fill.time >= existing.time) {
        fillMap.set(key, fill);
      }
    }
    return Array.from(fillMap.values()).toSorted(
      (a, b) => b.time - a.time || (b.tid ?? 0) - (a.tid ?? 0),
    );
  }

  _getUserFillsByTimeMemo = cacheUtils.memoizee(
    async (params: IUserFillsByTimeParameters) => {
      const { infoClient } = hyperLiquidApiClients;
      const fills = await infoClient.userFillsByTime({
        ...params,
        aggregateByTime: true,
      });
      return fills;
    },
    {
      max: 1,
      maxAge: timerUtils.getTimeDurationMs({ minute: 1 }),
      promise: true,
    },
  );

  @backgroundMethod()
  async getUserFillsByTime(
    params: IUserFillsByTimeParameters,
  ): Promise<IFill[]> {
    const { infoClient } = hyperLiquidApiClients;
    const fills = await infoClient.userFillsByTime({
      ...params,
      aggregateByTime: true,
    });
    return fills;
  }

  @backgroundMethod()
  async getUserFillsByTimeWithCache(
    params: IUserFillsByTimeParameters,
  ): Promise<IFill[]> {
    return this._getUserFillsByTimeMemo(params);
  }

  private spotMarketsRequest?: Promise<ISpotMetaAndAssetCtxsResponse>;

  private loadSpotMarkets() {
    if (!this.spotMarketsRequest) {
      const previousContexts = this.latestSpotContexts;
      this.spotMarketsRequest = hyperLiquidApiClients.infoClient
        .spotMetaAndAssetCtxs()
        .then(async (result) => {
          await this._applySpotMetaAndAssetCtxsResult(result, previousContexts);
          return result;
        })
        .finally(() => {
          this.spotMarketsRequest = undefined;
        });
    }
    return this.spotMarketsRequest;
  }

  // Per-dex REST snapshot that must not feed the shared cache: a main-dex-only
  // result would wipe the sub-dex prices the WebSocket stream delivers.
  _getMarketOrderAllMidsMemo = cacheUtils.memoizee(
    async (dex: string) =>
      dex
        ? hyperLiquidApiClients.infoClient.allMids({ dex })
        : hyperLiquidApiClients.infoClient.allMids(),
    {
      max: 8,
      maxAge: timerUtils.getTimeDurationMs({ seconds: 1 }),
      promise: true,
    },
  );

  private async _getPortfolioAbstractionMode(
    user: IHex,
  ): Promise<EHyperLiquidAbstractionMode | string | undefined> {
    try {
      const mode = await this.fetchUserAbstractionRawWithCache({
        accountAddress: user,
      });
      if (mode) {
        await this.backgroundApi.simpleDb.perp.setUserAbstractionMode(
          user,
          mode,
        );
        return mode;
      }
    } catch {
      // Home portfolio snapshots are address-scoped and should still render when
      // the mode endpoint is temporarily unavailable; fall back to the persisted
      // mode cache below.
    }
    return this.backgroundApi.simpleDb.perp.getUserAbstractionMode(user);
  }

  private async _fetchAllDexsClearinghouseStates(user: IHex) {
    const { infoClient } = hyperLiquidApiClients;
    const dexes = ['', ...DEX_PREFIXES];
    return Promise.all(
      dexes.map(async (dex) => {
        try {
          return {
            dex,
            state: await infoClient.clearinghouseState({ user, dex }),
          };
        } catch (error) {
          if (!dex) {
            throw error;
          }
          return { dex, state: undefined };
        }
      }),
    );
  }

  private lastPortfolioRequestAt = 0;

  _fetchHlPortfolioMemo = cacheUtils.memoizee(
    async (address: string): Promise<IHyperliquidPortfolioSnapshot> => {
      const { infoClient } = hyperLiquidApiClients;
      const user = address.toLowerCase() as IHex;
      // Both the panel and SimpleDB order snapshots by fetchedAt. A slow price
      // or metadata request must not make older balances look newer.
      const fetchedAt = Math.max(Date.now(), this.lastPortfolioRequestAt + 1);
      this.lastPortfolioRequestAt = fetchedAt;
      // The abstraction mode request only depends on the address, so run it
      // alongside the clearinghouse fetches instead of as a second serial wave.
      const abstractionModePromise = this._getPortfolioAbstractionMode(
        user,
      ).catch((): undefined => undefined);
      const [clearinghouseStates, spot] = await Promise.all([
        this._fetchAllDexsClearinghouseStates(user),
        infoClient.spotClearinghouseState({ user }).catch(() => undefined),
      ]);
      const hasMissingSpotState = !spot;
      const hasMainDexState = clearinghouseStates.some(
        ({ dex, state }) => !dex && Boolean(state),
      );
      const hasMissingSubDexState = clearinghouseStates.some(
        ({ dex, state }) => Boolean(dex) && !state,
      );
      if (!hasMainDexState) {
        throw new OneKeyLocalError(
          'Hyperliquid portfolio main clearinghouse state unavailable',
        );
      }
      const clearinghouse = aggregateClearinghouseStates(clearinghouseStates);
      if (!clearinghouse) {
        throw new OneKeyLocalError(
          'Hyperliquid portfolio clearinghouse state unavailable',
        );
      }
      const [abstractionMode, fallbackOutcomes] = await Promise.all([
        abstractionModePromise,
        hasSpotOutcomeBalances(spot?.balances)
          ? this.getFallbackOutcomes()
          : undefined,
        spot && spotNeedsPrices(spot)
          ? this.ensureSpotValuationPrices(spot.balances)
          : undefined,
      ]);
      if (!abstractionMode) {
        throw new OneKeyLocalError(
          'Hyperliquid portfolio abstraction mode unavailable',
        );
      }
      if (hasMissingSpotState && isUnifiedPortfolioMode(abstractionMode)) {
        throw new OneKeyLocalError(
          'Hyperliquid portfolio spot state unavailable for unified account',
        );
      }
      return assembleHyperliquidSnapshot({
        address: user,
        clearinghouse,
        spot,
        priceMap: this.spotValuationPrices ?? { USDC: '1' },
        fallbackOutcomes,
        getSpotUniverseName: (coin) =>
          this._spotMappings.baseNameToPairName[coin],
        abstractionMode,
        isDegraded: hasMissingSubDexState || hasMissingSpotState,
        now: fetchedAt,
      });
    },
    {
      max: 16,
      maxAge: timerUtils.getTimeDurationMs({ seconds: 5 }),
      normalizer: ([a]: [string]) => a.toLowerCase(),
      promise: true,
    },
  );

  @backgroundMethod()
  async fetchHyperliquidPortfolioByAddress(
    address: string,
  ): Promise<IHyperliquidPortfolioSnapshot> {
    return this._fetchHlPortfolioMemo(address);
  }

  @backgroundMethod()
  async getHyperliquidPortfolioSnapshot({
    address,
    force,
    requireFresh,
    allowStale = true,
    skipCacheWriteIfEmpty,
  }: {
    address: string;
    force?: boolean;
    requireFresh?: boolean;
    allowStale?: boolean;
    skipCacheWriteIfEmpty?: boolean;
  }): Promise<IHyperliquidPortfolioSnapshot | undefined> {
    const normalized = address?.toLowerCase();
    if (!normalized) {
      return undefined;
    }
    const cached =
      await this.backgroundApi.simpleDb.perp.getHyperliquidPortfolioSnapshot(
        normalized,
      );
    let allowCachedFallback = true;
    if (cached) {
      const persistedAbstractionMode =
        await this.backgroundApi.simpleDb.perp.getUserAbstractionMode(
          normalized,
        );
      const isCachedModeStale = Boolean(
        persistedAbstractionMode &&
        cached.abstractionMode !== persistedAbstractionMode,
      );
      allowCachedFallback = !isCachedModeStale;
    }
    if (!force && !requireFresh && cached && allowCachedFallback) {
      if (isHyperliquidPortfolioSnapshotFresh(cached)) {
        return cached;
      }
      if (
        allowStale &&
        !cached.isDegraded &&
        Date.now() - cached.fetchedAt <=
          PERPS_HL_PORTFOLIO_STALE_SERVE_MAX_AGE_MS
      ) {
        // Stale-while-revalidate: account switches render the last snapshot
        // immediately instead of blocking on the network; pollers pick up the
        // refreshed snapshot on their next tick. Degraded snapshots hold
        // incomplete dex aggregates, so they never serve stale.
        void this.fetchHyperliquidPortfolioByAddress(normalized)
          .then((fresh) =>
            this.backgroundApi.simpleDb.perp.setHyperliquidPortfolioSnapshot(
              fresh,
            ),
          )
          .catch(() => {
            void this._fetchHlPortfolioMemo.delete(normalized);
          });
        return cached;
      }
    }
    if (force || requireFresh) {
      // force must hit the network, so drop the 5s in-flight micro-cache too.
      void this._fetchHlPortfolioMemo.delete(normalized);
    }
    try {
      const fresh = await this.fetchHyperliquidPortfolioByAddress(normalized);
      if (!skipCacheWriteIfEmpty || !fresh.isEmpty) {
        await this.backgroundApi.simpleDb.perp.setHyperliquidPortfolioSnapshot(
          fresh,
        );
      }
      return fresh;
    } catch {
      // Don't cache the failure; fall back only while the snapshot is still fresh.
      void this._fetchHlPortfolioMemo.delete(normalized);
      return !requireFresh &&
        allowCachedFallback &&
        cached &&
        isHyperliquidPortfolioSnapshotFresh(cached)
        ? cached
        : undefined;
    }
  }

  @backgroundMethod()
  async invalidateHyperliquidPortfolio(address?: string): Promise<void> {
    if (address) {
      void this._fetchHlPortfolioMemo.delete(address.toLowerCase());
    } else {
      this._fetchHlPortfolioMemo.clear();
    }
    await this.backgroundApi.simpleDb.perp.clearHyperliquidPortfolioSnapshot(
      address,
    );
  }

  private readonly _tradesHistoryRecoveries = new Map<
    string,
    ITradesHistoryRecovery
  >();

  markTradesHistoryStale(accountAddress: IHex) {
    this._tradesHistoryRecoveries.set(accountAddress.toLowerCase(), {
      stale: true,
      pending: new Set(),
    });
  }

  @backgroundMethod()
  async loadTradesHistory(
    accountAddress: IHex,
    options: ILoadTradesHistoryOptions = {},
  ): Promise<IFill[]> {
    // Network recovery can force all panels to refresh before the socket marks
    // history stale. Share only a pending request for this account and range.
    const key = accountAddress.toLowerCase();
    const timeBucket =
      Math.floor(Date.now() / CACHE_TIME_QUANTIZE_MS) * CACHE_TIME_QUANTIZE_MS;
    const current = this._tradesHistoryRecoveries.get(key);
    if (!options.force && !current?.stale) {
      const cached = jotaiDefaultStore.get(perpsTradesHistoryDataAtom.atom());
      if (cached.isLoaded && cached.accountAddress?.toLowerCase() === key) {
        return cached.fills;
      }
    }
    // Resuming after missed fills can require another refresh in the same range.
    const { refreshHook } = jotaiDefaultStore.get(
      perpsTradesHistoryRefreshHookAtom.atom(),
    );
    const refresh = Boolean(options.force || current?.stale);
    const shared =
      current &&
      Array.from(current.pending).findLast(
        (item) =>
          !item.superseded &&
          (!refresh || item.refresh) &&
          item.timeBucket === timeBucket &&
          item.refreshHook === refreshHook,
      );
    if (shared?.request) return shared.request;
    const recovery: ITradesHistoryRecovery = current ?? {
      stale: false,
      pending: new Set<ITradesHistoryRequest>(),
    };
    // A disconnect replaces the recovery. Within it, an earlier range may
    // still be our only good response if a newer refresh fails.
    const item: ITradesHistoryRequest = { timeBucket, refreshHook, refresh };
    recovery.latest = item;
    recovery.pending.add(item);
    this._tradesHistoryRecoveries.set(key, recovery);
    item.request = this._loadTradesHistory(accountAddress, item).finally(() => {
      recovery.pending.delete(item);
      if (recovery.latest === item) recovery.latest = undefined;
      if (!recovery.pending.size) {
        recovery.pendingFills = undefined;
        if (
          !recovery.stale &&
          this._tradesHistoryRecoveries.get(key) === recovery
        ) {
          this._tradesHistoryRecoveries.delete(key);
        }
      }
    });
    return item.request;
  }

  private async _loadTradesHistory(
    accountAddress: IHex,
    request: ITradesHistoryRequest,
  ): Promise<IFill[]> {
    const normalizedAccountAddress = accountAddress.toLowerCase() as IHex;

    // Hyperliquid defaults the omitted end time to its current time.
    const historyDuration = timerUtils.getTimeDurationMs({ year: 2 });
    const twoYearsAgo = request.timeBucket - historyDuration;

    const params = {
      user: normalizedAccountAddress,
      startTime: twoYearsAgo,
      aggregateByTime: true,
      // HL caps userFillsByTime at 2000 rows; reverse to keep the latest fills.
      reversed: true,
    };

    if (request.refresh) {
      void this._getUserFillsByTimeMemo.delete(params);
    }
    const fillsRaw = request.refresh
      ? await this.getUserFillsByTime(params)
      : await this._getUserFillsByTimeMemo(params);
    const fills = filterSupportedTradeHistoryFills(fillsRaw);

    let storedFills: IFill[] | undefined;
    await perpsTradesHistoryDataAtom.set(
      (latest: IPerpsTradesHistoryDataAtom) => {
        const activeAccount: IPerpsActiveAccountAtom = jotaiDefaultStore.get(
          perpsActiveAccountAtom.atom(),
        );
        // A concurrent force refresh alone must not discard the first good load.
        const activeRecovery = this._tradesHistoryRecoveries.get(
          normalizedAccountAddress,
        );
        if (
          activeAccount.accountAddress?.toLowerCase() !==
            normalizedAccountAddress ||
          !activeRecovery?.pending.has(request)
        ) {
          return latest;
        }
        const sameAccount =
          latest.accountAddress?.toLowerCase() === normalizedAccountAddress;
        // Chart callers consume the promise directly. If a newer load already
        // won in this recovery, return its history including subsequent fills.
        if (request.superseded) {
          if (sameAccount && latest.isLoaded) storedFills = latest.fills;
          return latest;
        }
        // Keep WebSocket fills that arrived while the history request was running.
        const sorted = this._sortAndDedupeFills([
          ...(activeRecovery.pendingFills ?? []),
          ...(sameAccount ? latest.fills : []),
          ...fills,
        ]);
        activeRecovery.pendingFills = undefined;
        storedFills = sorted;
        // Retire older requests only after a successful merge. A newer
        // failed refresh must not discard the first usable response.
        if (activeRecovery.latest === request) activeRecovery.stale = false;
        for (const pending of activeRecovery.pending) {
          if (pending === request) break;
          pending.superseded = true;
        }
        return {
          fills: sorted,
          isLoaded: true,
          latestTime: sorted[0]?.time ?? 0,
          accountAddress: normalizedAccountAddress,
        };
      },
    );

    return storedFills ?? this._sortAndDedupeFills(fills);
  }

  @backgroundMethod()
  async appendTradesHistory(
    newFills: IFill[],
    userAddress?: string,
  ): Promise<void> {
    if (!newFills.length) return;

    await perpsTradesHistoryDataAtom.set(
      (current: IPerpsTradesHistoryDataAtom) => {
        const key = userAddress?.toLowerCase();
        if (
          !current.isLoaded ||
          (key &&
            current.accountAddress &&
            key !== current.accountAddress.toLowerCase())
        ) {
          // Keep live fills private until this account's first history is ready.
          const recovery = key
            ? this._tradesHistoryRecoveries.get(key)
            : undefined;
          if (
            recovery?.pending.size &&
            jotaiDefaultStore
              .get(perpsActiveAccountAtom.atom())
              .accountAddress?.toLowerCase() === key
          ) {
            recovery.pendingFills ??= [];
            recovery.pendingFills.push(
              ...filterSupportedTradeHistoryFills(newFills),
            );
          }
          return current;
        }

        const currentFillKeys = new Set(
          current.fills.map((fill) => this._getFillKey(fill)),
        );
        const hasNewFill = newFills.some(
          (fill) => !currentFillKeys.has(this._getFillKey(fill)),
        );
        if (!hasNewFill) {
          return current;
        }

        const fills = this._sortAndDedupeFills([
          ...filterSupportedTradeHistoryFills(newFills),
          ...current.fills,
        ]);

        return {
          ...current,
          fills,
          latestTime: fills[0]?.time ?? current.latestTime,
        };
      },
    );
  }

  @backgroundMethod()
  async resetTradesHistory(): Promise<void> {
    this._tradesHistoryRecoveries.clear();
    this._getUserFillsByTimeMemo.clear();
    await perpsTradesHistoryDataAtom.set({
      fills: [],
      isLoaded: false,
      latestTime: 0,
      accountAddress: undefined,
    });
  }

  @backgroundMethod()
  async getUserFills(params: IUserFillsParameters): Promise<IFill[]> {
    const { infoClient } = hyperLiquidApiClients;

    return infoClient.userFills(params);
  }

  @backgroundMethod()
  async getWebData2(params: IEventWebData2Parameters): Promise<IWsWebData2> {
    const { infoClient } = hyperLiquidApiClients;
    return infoClient.webData2(params);
  }

  @backgroundMethod()
  async getTwapStates(
    params: IEventWebData2Parameters,
  ): Promise<Pick<IWsWebData2, 'user' | 'twapStates'>> {
    const { infoClient } = hyperLiquidApiClients;
    const data = await infoClient.webData2(params);
    // TWAP loading does not consume the market/account snapshot. Project it
    // before transport so main never deserializes those unrelated fields.
    return data ? { user: data.user, twapStates: data.twapStates } : data;
  }

  @backgroundMethod()
  async getTwapHistory(
    params: ITwapHistoryParameters,
  ): Promise<ITwapHistoryRecord[]> {
    const { infoClient } = hyperLiquidApiClients;
    return infoClient.twapHistory(params);
  }

  @backgroundMethod()
  async getUserTwapSliceFills(
    params: IUserTwapSliceFillsParameters,
  ): Promise<ITwapSliceFill[]> {
    const { infoClient } = hyperLiquidApiClients;
    return infoClient.userTwapSliceFills(params);
  }

  @backgroundMethod()
  async getUserTwapSliceFillsByTime(
    params: IUserTwapSliceFillsByTimeParameters,
  ): Promise<ITwapSliceFill[]> {
    const { infoClient } = hyperLiquidApiClients;
    return infoClient.userTwapSliceFillsByTime(params);
  }

  @backgroundMethod()
  async getUserNonFundingLedgerUpdates(
    accountAddress: IHex,
  ): Promise<IUserNonFundingLedgerUpdate[]> {
    const { infoClient } = hyperLiquidApiClients;
    const now =
      Math.floor(Date.now() / CACHE_TIME_QUANTIZE_MS) * CACHE_TIME_QUANTIZE_MS;
    const twoYearsAgo = now - timerUtils.getTimeDurationMs({ year: 2 });
    const updates = await infoClient.userNonFundingLedgerUpdates({
      user: accountAddress,
      startTime: twoYearsAgo,
      endTime: now,
    });
    return updates
      .filter((update) => !PERPS_FILTERED_LEDGER_TYPES.has(update.delta.type))
      .toSorted((a, b) => b.time - a.time)
      .slice(0, 200);
  }

  @backgroundMethod()
  async refreshTradingMeta() {
    // read-merge-write on the positional cache is not atomic, and independent
    // main-runtime hooks do call this in parallel.
    if (!this.refreshTradingMetaPromise) {
      this.refreshTradingMetaPromise = this._refreshTradingMeta().finally(
        () => {
          this.refreshTradingMetaPromise = undefined;
        },
      );
    }
    return this.refreshTradingMetaPromise;
  }

  private refreshTradingMetaPromise: Promise<void> | undefined = undefined;

  private async _refreshTradingMeta() {
    const { infoClient } = hyperLiquidApiClients;
    markPerpsColdStartPerf('service_refresh_trading_meta_start');

    // oxlint-disable-next-line @cspell/spellchecker
    const allPerpMetas = await infoClient.allPerpMetas();
    markPerpsColdStartPerf('service_refresh_trading_meta_response', {
      dexCount: allPerpMetas?.length ?? 0,
    });
    allPerpMetas.forEach((meta, index) => {
      if (meta?.collateralToken === undefined) {
        return;
      }
      const dex =
        index === 0
          ? ''
          : parseDexCoin(meta.universe?.[0]?.name ?? '').dexLabel;
      if (dex !== undefined) {
        this.collateralTokensByDex.set(dex, meta.collateralToken);
      }
    });
    const perpMetaByDex = selectPerpMetasByDex(allPerpMetas);
    if (perpMetaByDex.length) {
      const {
        universesByDex: prevUniversesByDex,
        marginTablesMapByDex: prevMarginTablesMapByDex,
      } = await this.getTradingUniverse();
      const universes = mergePerpDexSlots(
        perpMetaByDex.map((meta, dexIndex) => {
          const universe = meta?.universe;
          if (!universe?.length) {
            return undefined;
          }
          return universe.map((item, index) => ({
            ...item,
            assetId: toAssetId({ dexIndex, index }),
          }));
        }),
        prevUniversesByDex,
      ).map((items) => items ?? []);
      const marginTablesMapList = mergePerpDexSlots(
        perpMetaByDex.map((meta) => {
          if (!meta?.marginTables?.length) {
            return undefined;
          }
          return meta.marginTables.reduce((acc, item) => {
            acc[item[0]] = item[1];
            return acc;
          }, {} as IMarginTableMap);
        }),
        prevMarginTablesMapByDex,
      );
      this.runtimeTradingUniverse = {
        universesByDex: universes,
        marginTablesMapByDex: marginTablesMapList,
        updatedAt: Date.now(),
      };
      await this.backgroundApi.simpleDb.perp.setTradingUniverse({
        universes,
        marginTablesMapList,
      });
      // Any caller can discover a new listing, including after an offline start.
      if (
        universes.some((items, dex) =>
          items.some(
            (item, index) =>
              item.name !== prevUniversesByDex[dex]?.[index]?.name,
          ),
        )
      ) {
        appEventBus.emit(
          EAppEventBusNames.PerpsTradingUniverseUpdated,
          undefined,
        );
      }
      markPerpsColdStartPerf('service_refresh_trading_meta_persisted', {
        universeCounts: universes.map((items) => items.length),
      });
    }
    markPerpsColdStartPerf('service_refresh_trading_meta_end');
  }

  @backgroundMethod()
  async getTradingUniverse() {
    const persisted =
      await this.backgroundApi.simpleDb.perp.getTradingUniverse();
    return persisted.universesByDex.length > 0
      ? persisted
      : (this.runtimeTradingUniverse ?? persisted);
  }

  @backgroundMethod()
  async getSymbolsMetaMap({ coins }: { coins: string[] }) {
    const { universesByDex, marginTablesMapByDex } =
      await this.getTradingUniverse();
    const { universes: spotUniverses } = await this.getSpotMeta();
    const map: Partial<{
      [coin: string]: {
        coin: string;
        assetId: number;
        universe: IPerpsUniverse | undefined;
        marginTable: IMarginTable | undefined;
        isSpot?: boolean;
        spotUniverse?: ISpotUniverse;
      };
    }> = {};
    coins.forEach((coin) => {
      if (perpsUtils.isSpotInstrument(coin)) {
        const spotUni = spotUniverses.find(
          (item: ISpotUniverse) => item.name === coin,
        );
        if (isNil(spotUni?.assetId)) {
          throw new OneKeyLocalError(`Asset id not found for coin: ${coin}`);
        }
        map[coin] = {
          assetId: spotUni.assetId,
          coin,
          universe: undefined,
          marginTable: undefined,
          isSpot: true,
          spotUniverse: spotUni,
        };
        return;
      }
      const dexIndex = getDexIndexByCoin(coin);
      const universes = universesByDex?.[dexIndex];
      const marginTables = marginTablesMapByDex?.[dexIndex];
      const universe = universes?.find((item) => item.name === coin);
      if (isNil(universe?.assetId)) {
        throw new OneKeyLocalError(`Asset id not found for coin: ${coin}`);
      }
      map[coin] = {
        assetId: universe.assetId,
        coin,
        universe,
        marginTable: isNil(universe.marginTableId)
          ? undefined
          : marginTables?.[universe.marginTableId],
      };
    });
    return map;
  }

  @backgroundMethod()
  async getSymbolMeta({ coin }: { coin: string }) {
    const map = await this.getSymbolsMetaMap({ coins: [coin] });
    const meta = map[coin];
    return meta;
  }

  // Top Coins detail data comes from the self-maintained asset API, which
  // carries no perps field. Resolve the Hyperliquid counterpart from the
  // main-DEX universe so the market page can still offer a perps entry.
  @backgroundMethod()
  async resolveMarketPerpsInfoBySymbol({
    symbol,
  }: {
    symbol: string;
  }): Promise<IMarketPerpsInfo | undefined> {
    const coin = symbol?.trim().toUpperCase();
    if (!coin) {
      return undefined;
    }
    const findMainDexAsset = (universesByDex: IPerpsUniverse[][]) =>
      universesByDex[0]?.find((item) => !item.isDelisted && item.name === coin);

    const cached = await this.getTradingUniverse();
    let { universesByDex } = cached;
    if (
      shouldRefreshMarketPerpsUniverse({
        universesByDex,
        updatedAt: cached.updatedAt,
      })
    ) {
      try {
        await this.refreshTradingMeta();
        ({ universesByDex } = await this.getTradingUniverse());
      } catch (error) {
        // A stale universe still answers most symbols, and the caller reads a
        // miss as "no perps entry" — losing that to a network blip would be
        // worse than the staleness this was guarding against.
        defaultLogger.app.error.log(
          `Failed to refresh perps trading meta for market: ${String(error)}`,
        );
      }
    }
    const asset = findMainDexAsset(universesByDex);
    return asset ? { hlTicker: asset.name } : undefined;
  }

  @backgroundMethod()
  async getPerpMarketOverview({
    coin,
  }: {
    coin: string;
  }): Promise<IPerpMarketOverview | undefined> {
    const [symbolMeta, assetCtx] = await Promise.all([
      this.getSymbolMeta({ coin }),
      this.getAssetCtxByCoin(coin),
    ]);

    if (!assetCtx) {
      return undefined;
    }

    const ctx = perpsUtils.formatAssetCtx(assetCtx);
    const openInterestNotionalBN = new BigNumber(
      assetCtx.openInterest || 0,
    ).multipliedBy(assetCtx.markPx || 0);

    return {
      coin,
      assetId: symbolMeta?.assetId,
      ctx,
      premium: assetCtx.premium ?? null,
      dayBaseVolume: assetCtx.dayBaseVlm || '0',
      openInterestNotional: openInterestNotionalBN.isFinite()
        ? openInterestNotionalBN.toFixed()
        : null,
    };
  }

  @backgroundMethod()
  async getActiveAssetDataByCoin({
    coin,
    user,
  }: {
    coin: string;
    user: IHex;
  }): Promise<IActiveAssetData> {
    const { infoClient } = hyperLiquidApiClients;
    const { apiCoin } = this.resolveInfoRequestCoin(coin);
    return infoClient.activeAssetData({ coin: apiCoin, user });
  }

  private orderLeverageRequestTimes: number[] = [];

  private _getOrderDisplayLeverage = cacheUtils.memoizee(
    async (user: IHex, coin: string): Promise<number | null> => {
      const now = Date.now();
      this.orderLeverageRequestTimes = this.orderLeverageRequestTimes.filter(
        (time) => now - time < timerUtils.getTimeDurationMs({ minute: 1 }),
      );
      // Each activeAssetData read costs 20 weight. Cap optional badge reads
      // at 120 weight per rolling minute across accounts in this service.
      if (this.orderLeverageRequestTimes.length >= 6) return null;
      this.orderLeverageRequestTimes.push(now);
      const data = await this.getActiveAssetDataByCoin({ user, coin });
      return data.leverage.value;
    },
    {
      promise: true,
      maxAge: timerUtils.getTimeDurationMs({ minute: 1 }),
      max: 256,
    },
  );

  @backgroundMethod()
  async getOrderDisplayLeverage({ user, coin }: { user: IHex; coin: string }) {
    return this._getOrderDisplayLeverage(user.toLowerCase() as IHex, coin);
  }

  @backgroundMethod()
  async getPerpContractInfo({
    coin,
  }: {
    coin: string;
  }): Promise<IPerpContractInfo | undefined> {
    const { infoClient } = hyperLiquidApiClients;
    const { apiCoin, dex } = this.resolveInfoRequestCoin(coin);
    const [symbolMeta, perpsAtCap] = await Promise.all([
      this.getSymbolMeta({ coin }),
      (dex
        ? infoClient.perpsAtOpenInterestCap({ dex })
        : infoClient.perpsAtOpenInterestCap()
      ).catch((): string[] => []),
    ]);

    if (!symbolMeta) {
      return undefined;
    }

    return {
      coin,
      assetId: symbolMeta.assetId,
      szDecimals: symbolMeta.universe?.szDecimals,
      maxLeverage: symbolMeta.universe?.maxLeverage,
      marginMode: symbolMeta.universe?.marginMode,
      onlyIsolated: symbolMeta.universe?.onlyIsolated === true,
      marginTable: symbolMeta.marginTable,
      isAtOpenInterestCap:
        perpsAtCap.includes(apiCoin) || perpsAtCap.includes(coin),
    };
  }

  @backgroundMethod()
  async getPerpOiHistory({
    expectedEndpoint,
    ...params
  }: {
    expectedEndpoint: string;
    coin: string;
    interval: '5m' | '1h';
    startTime: number;
    endTime: number;
  }): Promise<IMarketTokenChart> {
    const info = await this.getClientEndpointInfo(EServiceEndpointEnum.Utility);
    if (info.endpoint !== expectedEndpoint) {
      throw new OneKeyLocalError('Utility endpoint changed during OI request');
    }
    const client = await appApiClient.getBasicClient({
      ...info,
      autoHandleError: false,
    });
    const { data } = await client
      .post<IApiClientResponse<{ t: number; oiUsd: string | number | null }[]>>(
        '/utility/v2/market/perps/open-interest-history',
        { ...params, type: 'openInterestHistory', limit: 5000 },
        { timeout: 15_000 },
      )
      .catch((error: unknown) => {
        errorToastUtils.toastIfErrorDisable(error);
        throw error;
      });
    if (data.code !== 0 || !Array.isArray(data.data)) {
      throw new OneKeyLocalError('Invalid Perps OI history response');
    }

    const points = new Map<number, number>();
    for (const { t, oiUsd } of data.data) {
      const usd =
        typeof oiUsd === 'string' && oiUsd.trim() ? Number(oiUsd) : oiUsd;
      if (
        Number.isFinite(t) &&
        t > 0 &&
        typeof usd === 'number' &&
        Number.isFinite(usd) &&
        usd >= 0
      ) {
        points.set(Math.floor(t / 1000), usd);
      }
    }
    return [...points].toSorted(([left], [right]) => left - right);
  }

  @backgroundMethod()
  async getPerpLiquidationMap({
    coin,
    includePrevious = false,
    expectedEndpoint,
  }: {
    coin: string;
    includePrevious?: boolean;
    expectedEndpoint: string;
  }): Promise<IPerpLiquidationMapBackendResponse> {
    const controller =
      typeof AbortController === 'function' ? new AbortController() : undefined;
    let deadlineTimer: ReturnType<typeof setTimeout> | undefined;
    const deadlinePromise = new Promise<never>((_resolve, reject) => {
      deadlineTimer = setTimeout(() => {
        controller?.abort();
        reject(
          new OneKeyLocalError({
            code: EPerpLiquidationMapErrorCode.Timeout,
            message: 'Perps liquidation map request timeout',
            autoToast: false,
          }),
        );
      }, LIQUIDATION_MAP_TIMEOUT_MS);
    });

    const requestPromise = (async () => {
      const info = await this.getClientEndpointInfo(
        EServiceEndpointEnum.Utility,
      );
      if (info.endpoint !== expectedEndpoint) {
        throw new OneKeyLocalError({
          code: EPerpLiquidationMapErrorCode.EndpointChanged,
          message: 'Utility endpoint changed during liquidation map request',
          autoToast: false,
        });
      }
      const client = await appApiClient.getBasicClient({
        ...info,
        autoHandleError: false,
      });
      if (controller?.signal.aborted) {
        throw new OneKeyLocalError({
          code: EPerpLiquidationMapErrorCode.Timeout,
          message: 'Perps liquidation map request timeout',
          autoToast: false,
        });
      }
      return client
        .get<IApiClientResponse<IPerpLiquidationMapBackendResponse>>(
          '/utility/v2/market/perps/liquidation-map',
          {
            params: { coin, includePrevious },
            timeout: LIQUIDATION_MAP_TIMEOUT_MS,
            ...(controller ? { signal: controller.signal } : {}),
          },
        )
        .catch((error: unknown) => {
          if (controller?.signal.aborted) {
            throw new OneKeyLocalError({
              code: EPerpLiquidationMapErrorCode.Timeout,
              message: 'Perps liquidation map request timeout',
              autoToast: false,
            });
          }
          errorToastUtils.toastIfErrorDisable(error);
          const responseStatus = extractAxiosResponseStatus(error);
          if (responseStatus !== undefined) {
            throw buildLiquidationMapStatusError(responseStatus);
          }
          throw error;
        });
    })();
    // Prevent unhandled rejection if the outer deadline rejects first.
    void requestPromise.catch(() => undefined);

    let data: IApiClientResponse<IPerpLiquidationMapBackendResponse>;
    let status: number | undefined;
    try {
      ({ data, status } = await Promise.race([
        requestPromise,
        deadlinePromise,
      ]));
    } finally {
      if (deadlineTimer !== undefined) {
        clearTimeout(deadlineTimer);
      }
    }

    if (typeof status === 'number' && (status < 200 || status >= 300)) {
      throw buildLiquidationMapStatusError(status);
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new OneKeyLocalError({
        code: EPerpLiquidationMapErrorCode.InvalidResponse,
        message: 'Invalid Perps liquidation map response',
        autoToast: false,
      });
    }
    if (data.code === 30_010) {
      throw new OneKeyLocalError({
        code: EPerpLiquidationMapErrorCode.UpstreamUnavailable,
        message: 'Perps liquidation map upstream unavailable',
        autoToast: false,
      });
    }
    if (
      data.code !== 0 ||
      !data.data ||
      typeof data.data !== 'object' ||
      Array.isArray(data.data)
    ) {
      throw new OneKeyLocalError({
        code: EPerpLiquidationMapErrorCode.InvalidResponse,
        message: 'Invalid Perps liquidation map response',
        autoToast: false,
      });
    }
    return data.data;
  }

  @backgroundMethod()
  async getPerpFundingHistory({
    coin,
    startTime,
    endTime,
  }: {
    coin: string;
    startTime: number;
    endTime?: number;
  }): Promise<IFundingHistoryRecord[]> {
    const { infoClient } = hyperLiquidApiClients;
    const { apiCoin } = this.resolveInfoRequestCoin(coin);
    const resolvedEndTime = endTime ?? Date.now();
    const { fetchPerpFundingHistoryPages } =
      await import('./utils/fundingHistory');
    return fetchPerpFundingHistoryPages({
      startTime,
      endTime: resolvedEndTime,
      fetchPage: (page) =>
        infoClient.fundingHistory({
          coin: apiCoin,
          ...page,
        }),
    });
  }

  @backgroundMethod()
  async getUserFundingHistory({
    accountAddress,
    force = false,
  }: {
    accountAddress: IHex;
    force?: boolean;
  }): Promise<IUserFunding[]> {
    const user = accountAddress.toLowerCase() as IHex;
    if (force && !this._fundingHistoryRequestsInFlight.has(user)) {
      void this._getUserFundingHistoryMemo.delete(user);
    }
    return this._getUserFundingHistoryMemo(user);
  }

  @backgroundMethod()
  async getFundingHistoryPaymentTokens({ coins }: { coins: string[] }) {
    const { infoClient } = hyperLiquidApiClients;
    const dexNames = [
      ...new Set(coins.map((coin) => parseDexCoin(coin).dexLabel ?? '')),
    ];
    const [spotMeta, dexMetas] = await Promise.all([
      infoClient.spotMeta(),
      Promise.all(dexNames.map((dex) => infoClient.meta({ dex }))),
    ]);
    const tokensByDex = new Map<string, string>();
    dexMetas.forEach((meta, index) => {
      const token = spotMeta.tokens.find(
        (item) => item.index === meta.collateralToken,
      );
      if (!token?.name) {
        throw new OneKeyLocalError(
          'Funding payment token metadata is unavailable',
        );
      }
      tokensByDex.set(dexNames[index], token.name);
    });
    const paymentTokens: Partial<Record<string, string>> = {};
    coins.forEach((coin) => {
      paymentTokens[coin] = tokensByDex.get(parseDexCoin(coin).dexLabel ?? '');
    });
    return paymentTokens;
  }

  private _fundingHistoryRequestsInFlight = new Set<IHex>();

  private _getUserFundingHistoryMemo = cacheUtils.memoizee(
    async (user: IHex): Promise<IUserFunding[]> => {
      const { infoClient } = hyperLiquidApiClients;
      this._fundingHistoryRequestsInFlight.add(user);
      try {
        const { fetchRecentUserFundingHistory } =
          await import('./utils/fundingHistory');
        return await fetchRecentUserFundingHistory(() =>
          infoClient.userFunding({ user }),
        );
      } finally {
        this._fundingHistoryRequestsInFlight.delete(user);
      }
    },
    {
      // Share in-flight requests and completed history across UI consumers.
      promise: true,
      maxAge: timerUtils.getTimeDurationMs({ minute: 5 }),
      max: 3,
    },
  );

  @backgroundMethod()
  async getPerpRecentTrades({
    coin,
  }: {
    coin: string;
  }): Promise<IRecentTrade[]> {
    const { infoClient } = hyperLiquidApiClients;
    const { apiCoin } = this.resolveInfoRequestCoin(coin);
    return infoClient.recentTrades({
      coin: apiCoin,
    });
  }

  @backgroundMethod()
  async getL2BookSnapshotCache({
    coin,
    nSigFigs,
    mantissa,
  }: {
    coin: string;
    nSigFigs?: number | null;
    mantissa?: number | null;
  }): Promise<IBook | undefined> {
    return this.cacheService.getL2BookSnapshotCache({
      coin,
      nSigFigs,
      mantissa,
    });
  }

  @backgroundMethod()
  async fetchL2BookByCoin({
    coin,
  }: {
    coin: string;
  }): Promise<IL2BookResponse> {
    const { infoClient } = hyperLiquidApiClients;
    const { apiCoin } = this.resolveInfoRequestCoin(coin);
    return infoClient.l2Book(buildL2BookByCoinRequest(apiCoin));
  }

  @backgroundMethod()
  async getPerpPredictedFundings({
    coin,
  }: {
    coin: string;
  }): Promise<IPerpPredictedFundingVenue[]> {
    const { infoClient } = hyperLiquidApiClients;
    const { apiCoin } = this.resolveInfoRequestCoin(coin);
    const items = await infoClient.predictedFundings();
    const matched = items.find(([asset]) => asset === apiCoin);
    if (!matched) {
      return [];
    }
    return matched[1].map(([exchange, data]) => ({
      exchange,
      fundingRate: data?.fundingRate ?? null,
      nextFundingTime: data?.nextFundingTime ?? null,
      fundingIntervalHours: data?.fundingIntervalHours,
    }));
  }

  @backgroundMethod()
  async getPerpAnnotation({
    coin,
  }: {
    coin: string;
  }): Promise<IPerpAnnotation> {
    const { infoClient } = hyperLiquidApiClients;
    const { apiCoin } = this.resolveInfoRequestCoin(coin);
    return infoClient.perpAnnotation({
      coin: apiCoin,
    });
  }

  async updateActiveAssetCtx(data: IWsActiveAssetCtx | undefined) {
    const activeAsset = await perpsActiveAssetAtom.get();
    if (activeAsset?.coin === data?.coin && data?.coin) {
      const nextCtx = perpsUtils.formatAssetCtx(data?.ctx);
      const activeAssetCtx = await perpsActiveAssetCtxAtom.get();
      const nextActiveAssetCtx: NonNullable<IPerpsActiveAssetCtxAtom> = {
        coin: data.coin,
        assetId: activeAsset?.assetId,
        ctx: nextCtx,
      };
      const shouldUpdateDisplayImmediately =
        activeAssetCtx?.coin !== data.coin ||
        activeAssetCtx?.assetId !== activeAsset?.assetId;
      if (
        activeAssetCtx?.coin === data.coin &&
        activeAssetCtx.assetId === activeAsset?.assetId &&
        isEqual(activeAssetCtx.ctx, nextCtx)
      ) {
        schedulePerpsActiveAssetCtxDisplayUpdate({
          nextValue: nextActiveAssetCtx,
          immediate: shouldUpdateDisplayImmediately,
        });
        return;
      }
      markPerpsColdStartPerfOnce('service_active_asset_ctx_atom_set_first', {
        coin: data.coin,
        markPx: data.ctx?.markPx,
      });
      await perpsActiveAssetCtxAtom.set(
        (_prev): IPerpsActiveAssetCtxAtom => nextActiveAssetCtx,
      );
      schedulePerpsActiveAssetCtxDisplayUpdate({
        nextValue: nextActiveAssetCtx,
        immediate: shouldUpdateDisplayImmediately,
      });
    } else {
      const activeAssetCtx = await perpsActiveAssetCtxAtom.get();
      if (activeAssetCtx?.coin !== activeAsset?.coin) {
        await perpsActiveAssetCtxAtom.set(undefined);
        schedulePerpsActiveAssetCtxDisplayUpdate({
          nextValue: undefined,
          immediate: true,
        });
      }
    }
  }

  @backgroundMethod()
  async refreshActiveAssetCtxSnapshot({
    coin,
  }: {
    coin: string;
  }): Promise<IWsActiveAssetCtx | undefined> {
    markPerpsColdStartPerf('service_active_asset_ctx_snapshot_start', {
      coin,
    });
    const ctx = await this.getAssetCtxByCoin(coin);
    if (!ctx) {
      markPerpsColdStartPerf('service_active_asset_ctx_snapshot_empty', {
        coin,
      });
      return undefined;
    }
    const data: IWsActiveAssetCtx = {
      coin,
      ctx,
    };
    await this.updateActiveAssetCtx(data);
    markPerpsColdStartPerf('service_active_asset_ctx_snapshot_end', {
      coin,
      markPx: ctx.markPx,
    });
    this.cacheService.writeActiveAssetCtxSnapshotCache(data);
    return data;
  }

  @backgroundMethod()
  async hydrateActiveAssetCtxSnapshotCache({
    coin,
  }: {
    coin: string;
  }): Promise<IPerpsActiveAssetCtxSnapshotCacheHydration | undefined> {
    return this.cacheService.hydrateActiveAssetCtxSnapshotCache({ coin });
  }

  async updateActiveSpotAssetCtx(data: IWsActiveSpotAssetCtx | undefined) {
    const activeSpotAsset = await spotActiveAssetAtom.get();
    if (activeSpotAsset?.coin === data?.coin && data?.coin && data?.ctx) {
      await spotActiveAssetCtxAtom.set(
        (_prev): ISpotActiveAssetCtxAtom => ({
          coin: data.coin,
          assetId: activeSpotAsset?.assetId,
          baseName: activeSpotAsset?.universe?.baseName,
          ctx: perpsUtils.formatSpotAssetCtx(data.ctx),
        }),
      );
    } else {
      const activeSpotAssetCtx = await spotActiveAssetCtxAtom.get();
      if (activeSpotAssetCtx?.coin !== activeSpotAsset?.coin) {
        await spotActiveAssetCtxAtom.set(undefined);
      }
    }
  }

  private rebuildSpotValuationPrices(data: IWsSpotAssetCtxs) {
    this.spotValuationPrices = buildSpotPriceMap([
      {
        tokens: this.runtimeSpotMeta?.tokens ?? [],
        universe: this.runtimeSpotMeta?.universes ?? [],
      },
      data,
    ]);
  }

  async updateSpotAssetCtxsMap(data: IWsSpotAssetCtxs) {
    if (!Array.isArray(data)) return;
    const previous = this.latestSpotContexts;
    this.latestSpotContexts = data;
    this.spotContextsReceivedAt = Date.now();
    this.rebuildSpotValuationPrices(data);
    const map: Record<string, ISpotAssetCtxEntry> = {};
    data.forEach((ctx) => {
      if (ctx?.coin && ctx?.markPx) {
        map[ctx.coin] = {
          markPx: ctx.markPx,
          valuationMarkPx: ctx.markPx,
          prevDayPx: ctx.prevDayPx,
          dayNtlVlm: ctx.dayNtlVlm,
          circulatingSupply: ctx.circulatingSupply,
          totalSupply: ctx.totalSupply,
        };
      }
    });
    // Keep trading fallback prices while dropping valuation marks missing from this frame.
    for (const { coin } of previous ?? []) {
      const cached = this._spotPriceCache[coin];
      if (cached && !map[coin])
        this._spotPriceCache[coin] = { ...cached, valuationMarkPx: undefined };
    }
    Object.keys(map).forEach((coin) => this._spotContextPriceCoins.add(coin));
    this._flushSpotPrices(map);
    await this.recalculateSpotTotalUsd({ force: true });
  }

  async extractSpotPricesFromAllMids(
    mids: Record<string, string>,
    preferSpotContextPrices = false,
  ) {
    const map: Record<string, ISpotAssetCtxEntry> = {};
    for (const [coin, price] of Object.entries(mids)) {
      // While contexts are wanted, mids only fill coins without a context mark.
      if (
        perpsUtils.isSpotInstrument(coin) &&
        price &&
        !(preferSpotContextPrices && this._spotContextPriceCoins.has(coin))
      ) {
        this._spotContextPriceCoins.delete(coin);
        map[coin] = { markPx: price };
      }
    }
    if (Object.keys(map).length > 0) {
      this._flushSpotPrices(map);
    }
  }

  async updateActiveAssetData(data: IPerpsActiveAssetDataRaw) {
    const { activeAccount, isCurrent } = await this.getAccountFrameScope();
    const activeAsset = jotaiDefaultStore.get(perpsActiveAssetAtom.atom());
    if (!isCurrent()) return;
    if (
      data?.user &&
      data?.coin &&
      activeAsset?.coin === data?.coin &&
      activeAccount?.accountAddress?.toLowerCase() === data?.user?.toLowerCase()
    ) {
      await perpsActiveAssetDataAtom.set((prev) =>
        isCurrent() &&
        jotaiDefaultStore.get(perpsActiveAssetAtom.atom()).coin === data.coin
          ? {
              ...omit(data, 'user'),
              accountAddress:
                activeAccount.accountAddress?.toLowerCase() as IHex,
              coin: data.coin,
              assetId: activeAsset.assetId,
            }
          : prev,
      );
      void this.cacheService
        .writePerpsAccountDisplaySnapshot({
          accountAddress: activeAccount.accountAddress,
        })
        .catch((error: unknown) => {
          console.warn(
            '[updateActiveAssetData] failed to persist display snapshot:',
            error,
          );
        });

      if (data.coin && data.leverage?.value) {
        const lastUsedLeverage = await perpsLastUsedLeverageAtom.get();
        if (lastUsedLeverage?.[data.coin] !== data.leverage.value) {
          await perpsLastUsedLeverageAtom.set({
            ...lastUsedLeverage,
            [data.coin]: data.leverage.value,
          });
        }
      }
    }
  }

  async updateSpotDustingOptOutStatus(params: {
    accountAddress: IHex | string | null | undefined;
    optOut: boolean;
    source: 'live' | 'local';
  }) {
    if (!params.accountAddress) {
      return;
    }
    const accountAddress = params.accountAddress.toLowerCase() as IHex;
    const activeAccount = await perpsActiveAccountAtom.get();
    if (activeAccount.accountAddress?.toLowerCase() !== accountAddress) {
      return;
    }

    const updatedAt = Date.now();
    await perpsSpotDustingAtom.set((prev) =>
      getPerpsSpotDustingNextState({
        prev,
        accountAddress,
        optOut: params.optOut,
        source: params.source,
        updatedAt,
      }),
    );
  }

  async updateActiveAccountSummary(webData2: IWsWebData2) {
    const { activeAccount, isCurrent } = await this.getAccountFrameScope();
    if (!isCurrent()) return;
    if (
      activeAccount?.accountAddress &&
      activeAccount?.accountAddress?.toLowerCase() ===
        webData2?.user?.toLowerCase()
    ) {
      await this.updateSpotDustingOptOutStatus({
        accountAddress: webData2.user,
        optOut: webData2.optOutOfSpotDusting === true,
        source: 'live',
      });

      // Note: Deep compare not suitable here due to real-time data requirements
      const positions = webData2.clearinghouseState?.assetPositions || [];
      const totalUnrealizedPnl = getActivePerpPositionsUnrealizedPnl(positions);

      const summary: IPerpsActiveAccountSummaryAtom = {
        accountAddress: activeAccount?.accountAddress?.toLowerCase() as IHex,
        accountValue: webData2.clearinghouseState?.marginSummary?.accountValue,
        totalMarginUsed:
          webData2.clearinghouseState?.marginSummary?.totalMarginUsed,
        crossAccountValue:
          webData2.clearinghouseState?.crossMarginSummary.accountValue,
        crossMaintenanceMarginUsed:
          webData2.clearinghouseState?.crossMaintenanceMarginUsed,
        isolatedMarginUsed: getIsolatedPerpPositionsMarginUsed(positions),
        totalNtlPos: webData2.clearinghouseState?.marginSummary?.totalNtlPos,
        totalRawUsd: webData2.clearinghouseState?.marginSummary?.totalRawUsd,
        withdrawable: webData2.clearinghouseState?.withdrawable,
        // webData2 reports only the default (USDC) clearinghouse.
        usdcWithdrawable: webData2.clearinghouseState?.withdrawable,
        mainDexWithdrawable: webData2.clearinghouseState?.withdrawable,
        totalUnrealizedPnl,
      };
      await perpsActiveAccountSummaryAtom.set((prev) =>
        isCurrent() ? summary : prev,
      );
      if (!isCurrent()) return;
      void this.cacheService
        .writePerpsAccountDisplaySummary(summary)
        .catch((error: unknown) => {
          console.warn(
            '[updateActiveAccountSummary] failed to persist display cache:',
            error,
          );
        });
      if (summary.accountAddress) {
        void this.cacheService
          .writePerpsAccountDisplaySnapshot({
            accountAddress: summary.accountAddress,
          })
          .catch((error: unknown) => {
            console.warn(
              '[updateActiveAccountSummary] failed to persist display snapshot:',
              error,
            );
          });
      }
    } else {
      await perpsActiveAccountSummaryAtom.set((prev) =>
        isCurrent() &&
        prev?.accountAddress?.toLowerCase() !==
          activeAccount.accountAddress?.toLowerCase()
          ? undefined
          : prev,
      );
    }
  }

  async updateActiveAccountSummaryFromClearinghouseState(
    data: IWsAllDexsClearinghouseState,
  ) {
    const generation = getLiquidationRiskGeneration();
    const { activeAccount, isCurrent } = await this.getAccountFrameScope();
    if (!isCurrent()) return;
    const activeAddress = activeAccount?.accountAddress?.toLowerCase();
    const dataUser = data?.user?.toLowerCase();

    if (!activeAddress || activeAddress !== dataUser) {
      await perpsActiveAccountSummaryAtom.set((prev) =>
        isCurrent() && prev?.accountAddress?.toLowerCase() !== activeAddress
          ? undefined
          : prev,
      );
      return;
    }

    const clearinghouseStates = data.clearinghouseStates || [];
    if (clearinghouseStates.length === 0) {
      return;
    }

    const crossMarginByDex = buildPerpsCrossMarginByDex(clearinghouseStates);
    await updatePerpsLiquidationRiskInputs({
      generation,
      accountAddress: activeAddress as IHex,
      crossMarginByDex,
    });

    // Aggregate all DEXs (HL perps + xyz) using BigNumber
    const aggregated = clearinghouseStates.reduce(
      (acc, [, state]) => {
        if (!state) return acc;

        const { marginSummary, crossMarginSummary, assetPositions } = state;

        // Aggregate margin summary values
        acc.accountValue = acc.accountValue.plus(
          marginSummary?.accountValue || '0',
        );
        acc.totalMarginUsed = acc.totalMarginUsed.plus(
          marginSummary?.totalMarginUsed || '0',
        );
        acc.totalNtlPos = acc.totalNtlPos.plus(
          marginSummary?.totalNtlPos || '0',
        );
        acc.totalRawUsd = acc.totalRawUsd.plus(
          marginSummary?.totalRawUsd || '0',
        );

        // Aggregate cross margin values
        acc.crossAccountValue = acc.crossAccountValue.plus(
          crossMarginSummary?.accountValue || '0',
        );
        acc.crossMaintenanceMarginUsed = acc.crossMaintenanceMarginUsed.plus(
          state.crossMaintenanceMarginUsed || '0',
        );

        // Aggregate withdrawable
        acc.withdrawable = acc.withdrawable.plus(state.withdrawable || '0');

        // Aggregate unrealized PnL from active positions
        const positions = assetPositions || [];
        acc.totalUnrealizedPnl = acc.totalUnrealizedPnl.plus(
          getActivePerpPositionsUnrealizedPnl(positions),
        );
        acc.isolatedMarginUsed = acc.isolatedMarginUsed.plus(
          getIsolatedPerpPositionsMarginUsed(positions),
        );

        return acc;
      },
      {
        accountValue: new BigNumber(0),
        totalMarginUsed: new BigNumber(0),
        crossAccountValue: new BigNumber(0),
        crossMaintenanceMarginUsed: new BigNumber(0),
        isolatedMarginUsed: new BigNumber(0),
        totalNtlPos: new BigNumber(0),
        totalRawUsd: new BigNumber(0),
        withdrawable: new BigNumber(0),
        totalUnrealizedPnl: new BigNumber(0),
      },
    );

    // Count each DEX once. A missing collateral mapping makes the total
    // incomplete, but does not invalidate USDC identified in this frame.
    const statesByDex = new Map(clearinghouseStates);
    let usdcWithdrawable = new BigNumber(0);
    let hasUnknownCollateral = false;
    statesByDex.forEach((state, dex) => {
      if (!state) return;
      const amount = new BigNumber(state.withdrawable || '0');
      const collateralToken = this.collateralTokensByDex.get(dex);
      if (collateralToken === 0)
        usdcWithdrawable = usdcWithdrawable.plus(amount);
      else if (collateralToken === undefined && !amount.isZero())
        hasUnknownCollateral = true;
    });
    const mainDex = statesByDex.get('')?.withdrawable;
    const summary: IPerpsActiveAccountSummaryAtom = {
      accountAddress: activeAddress as IHex,
      usdcWithdrawable: hasUnknownCollateral
        ? undefined
        : usdcWithdrawable.toFixed(),
      mainDexWithdrawable: mainDex,
      partialUsdcWithdrawable:
        hasUnknownCollateral && mainDex
          ? usdcWithdrawable.toFixed()
          : undefined,
      accountValue: aggregated.accountValue.toFixed(),
      totalMarginUsed: aggregated.totalMarginUsed.toFixed(),
      crossAccountValue: aggregated.crossAccountValue.toFixed(),
      crossMaintenanceMarginUsed:
        aggregated.crossMaintenanceMarginUsed.toFixed(),
      isolatedMarginUsed: aggregated.isolatedMarginUsed.toFixed(),
      totalNtlPos: aggregated.totalNtlPos.toFixed(),
      totalRawUsd: aggregated.totalRawUsd.toFixed(),
      withdrawable: aggregated.withdrawable.toFixed(),
      totalUnrealizedPnl: aggregated.totalUnrealizedPnl.toFixed(),
    };
    await perpsActiveAccountSummaryAtom.set((prev) =>
      isCurrent() ? summary : prev,
    );
    if (!isCurrent()) return;
    void this.cacheService
      .writePerpsAccountDisplaySummary(summary)
      .catch((error: unknown) => {
        console.warn(
          '[updateActiveAccountSummaryFromClearinghouseState] failed to persist display cache:',
          error,
        );
      });
    if (summary.accountAddress) {
      void this.cacheService
        .writePerpsAccountDisplaySnapshot({
          accountAddress: summary.accountAddress,
        })
        .catch((error: unknown) => {
          console.warn(
            '[updateActiveAccountSummaryFromClearinghouseState] failed to persist display snapshot:',
            error,
          );
        });
    }
  }

  async updateSpotBalances(spotStateData: IWsSpotStateWithAvailability) {
    const generation = getLiquidationRiskGeneration();
    const { activeAccount, isCurrent } = await this.getAccountFrameScope();
    if (!isCurrent()) return;
    const activeAddress = activeAccount?.accountAddress?.toLowerCase();
    const dataUser = spotStateData?.user?.toLowerCase();

    // Active-account alignment: only process data for current account
    if (!activeAddress || activeAddress !== dataUser) return;

    this.spotBalanceSequence += 1;
    const sequence = this.spotBalanceSequence;
    const tokenToAvailableAfterMaintenance =
      buildTokenAvailableAfterMaintenanceMap(
        spotStateData.spotState?.tokenToAvailableAfterMaintenance,
      );
    await updatePerpsLiquidationRiskInputs({
      generation,
      accountAddress: activeAddress as IHex,
      tokenToAvailableAfterMaintenance,
    });

    const allBalances = spotStateData?.spotState?.balances || [];
    const balances = allBalances.filter(
      (balance): balance is ISpotBalance => 'token' in balance,
    );
    if (sequence !== this.spotBalanceSequence) return;
    // Every bg write is broadcast to main as a new object, so skip the
    // spot state pushes that carry the same balances.
    const prevSpotBalances = await spotBalancesAtom.get();
    // The read above yields; an account switch or a newer frame during it
    // makes this frame stale, so check again right before publishing.
    if (sequence !== this.spotBalanceSequence) return;
    if (
      !prevSpotBalances.isLoaded ||
      !isEqual(prevSpotBalances.balances, balances)
    ) {
      await spotBalancesAtom.set((prev) =>
        sequence === this.spotBalanceSequence && isCurrent()
          ? { balances, isLoaded: true }
          : prev,
      );
    }

    const holdings: ISpotBalanceItem[] = allBalances.map((balance) => ({
      coin: balance.coin,
      ...('token' in balance && { token: balance.token }),
      total: balance.total,
      hold: balance.hold,
      entryNtl: balance.entryNtl,
    }));
    if (sequence !== this.spotBalanceSequence || !isCurrent()) return;
    await perpsSpotBalancesAtom.set((prev) => {
      if (sequence !== this.spotBalanceSequence || !isCurrent()) return prev;
      const { spotTotalUsd, spotTokenTotalUsd } =
        this.getMarkedSpotTotals(holdings);
      return {
        accountAddress: activeAddress as IHex,
        balances: holdings,
        spotTotalUsd:
          spotTotalUsd === undefined &&
          spotTokenTotalUsd !== undefined &&
          prev?.accountAddress?.toLowerCase() === activeAddress
            ? prev.spotTotalUsd
            : spotTotalUsd,
        spotTokenTotalUsd,
      };
    });
    await this.recalculateSpotTotalUsd({ force: true, balancesChanged: true });
  }

  private needsSpotTokenPrices(balances: ISpotBalanceItem[]) {
    if (
      this.spotValuationPrices &&
      this.runtimeSpotMeta &&
      !this.usingPersistedSpotMeta
    )
      return false;
    return spotBalancesNeedPriceRefresh(
      balances.filter(
        ({ coin }) =>
          !coin.startsWith('+') &&
          (!this.spotValuationPrices ||
            !this.usingPersistedSpotMeta ||
            !this._spotMappings.baseNameToPairName[coin]),
      ),
    );
  }

  private async ensureSpotValuationPrices(balances: ISpotBalanceItem[]) {
    if (
      this.latestSpotContexts &&
      !this.runtimeSpotMeta &&
      this.needsSpotTokenPrices(balances)
    ) {
      const meta = await this.getSpotMeta().catch(() => undefined);
      // A concurrent REST request may already have installed newer metadata.
      if (
        !this.runtimeSpotMeta &&
        meta?.tokens.length &&
        meta.universes.length
      ) {
        this.runtimeSpotMeta = meta;
        this.usingPersistedSpotMeta = true;
        this._rebuildSpotMappings(meta.universes);
        this.rebuildSpotValuationPrices(this.latestSpotContexts);
      }
    }
    const hasFreshPrices = () =>
      this.latestSpotContexts !== undefined &&
      Date.now() - this.spotContextsReceivedAt <
        PERPS_HL_PORTFOLIO_ACTIVE_MAX_AGE_MS &&
      !this.needsSpotTokenPrices(balances);
    if (!hasFreshPrices()) {
      try {
        await this.loadSpotMarkets();
      } catch (error) {
        // A full WS frame can arrive while the REST request is in flight.
        if (!hasFreshPrices()) throw error;
      }
    }
  }

  private getMarkedSpotTotals(balances: ISpotBalanceItem[]) {
    if (this.needsSpotTokenPrices(balances)) {
      return { spotTotalUsd: undefined, spotTokenTotalUsd: undefined };
    }
    const { totalUsd, spotTokenTotalUsd, missingPriceCoins } =
      calculateSpotBalancesTotalUsd({
        balances,
        getMarkPrice: (coin) => this.spotValuationPrices?.[coin],
        fallbackOutcomes: this.fallbackOutcomeIds,
      });
    const awaitingOutcomes =
      ((!this.spotValuationPrices || !this.fallbackOutcomeIds) &&
        hasSpotOutcomeBalances(balances)) ||
      missingPriceCoins.some((coin) => coin.startsWith('+'));
    return {
      spotTotalUsd: awaitingOutcomes ? undefined : totalUsd,
      spotTokenTotalUsd,
    };
  }

  async recalculateSpotTotalUsd({
    force = false,
    balancesChanged = false,
  } = {}) {
    const data = await perpsSpotBalancesAtom.get();
    if (
      !data?.accountAddress ||
      (!force &&
        data.spotTokenTotalUsd !== undefined &&
        data.spotTotalUsd !== undefined)
    )
      return;
    const { accountAddress, balances } = data;
    const outcomeMeta = hasSpotOutcomeBalances(balances)
      ? this.getFallbackOutcomes().catch(() => undefined)
      : undefined;
    if (this.needsSpotTokenPrices(balances)) {
      await this.ensureSpotValuationPrices(balances).catch(() => undefined);
    }
    if (
      outcomeMeta &&
      (!this.spotValuationPrices || !this.fallbackOutcomeIds)
    ) {
      // Ordinary marks can arrive while the independent outcome request is pending.
      const { spotTokenTotalUsd } = this.getMarkedSpotTotals(balances);
      if (spotTokenTotalUsd !== undefined) {
        await perpsSpotBalancesAtom.set((prev) =>
          prev?.balances === balances &&
          prev.spotTokenTotalUsd !== spotTokenTotalUsd
            ? { ...prev, spotTokenTotalUsd }
            : prev,
        );
      }
    }
    await outcomeMeta;
    if (
      (await perpsActiveAccountAtom.get())?.accountAddress?.toLowerCase() !==
      accountAddress.toLowerCase()
    )
      return;
    let cacheTotals:
      | { spotTotalUsd: string; spotTokenTotalUsd: string }
      | undefined;
    await perpsSpotBalancesAtom.set((prev) => {
      if (prev?.balances !== balances || prev.accountAddress !== accountAddress)
        return prev;
      const { spotTotalUsd, spotTokenTotalUsd } =
        this.getMarkedSpotTotals(balances);
      if (spotTokenTotalUsd === undefined) return prev;
      const nextSpotTotalUsd = spotTotalUsd ?? prev.spotTotalUsd;
      const changed =
        spotTokenTotalUsd !== prev.spotTokenTotalUsd ||
        nextSpotTotalUsd !== prev.spotTotalUsd;
      if (spotTotalUsd !== undefined && (balancesChanged || changed))
        cacheTotals = { spotTotalUsd, spotTokenTotalUsd };
      return changed
        ? { ...prev, spotTotalUsd: nextSpotTotalUsd, spotTokenTotalUsd }
        : prev;
    });
    if (cacheTotals) {
      await Promise.all([
        this.cacheService.writePerpsAccountDisplaySnapshot({ accountAddress }),
        this.cacheService.writePerpsAccountDisplaySpotBalances({
          accountAddress,
          balances,
          ...cacheTotals,
        }),
      ]).catch((error: unknown) => {
        console.warn(
          '[recalculateSpotTotalUsd] failed to persist display cache:',
          error,
        );
      });
    }
  }

  private _buildSpotMetaFromResponse(result: ISpotMetaAndAssetCtxsResponse) {
    const meta = result[0];
    if (!meta?.tokens || !meta?.universe) {
      return undefined;
    }

    const tokens = meta.tokens;
    // Look up by token `index`, not array position: newer tokens have an
    // index beyond the array length, so positional access yields an empty
    // baseName ("/USDC").
    const tokenByIndex = new Map(tokens.map((token) => [token.index, token]));
    const universes: ISpotUniverse[] = meta.universe.map((item) => {
      const baseTokenIdx = item.tokens[0];
      const quoteTokenIdx = item.tokens[1];
      const baseToken = tokenByIndex.get(baseTokenIdx);
      const quoteToken = tokenByIndex.get(quoteTokenIdx);
      const baseName = baseToken?.name ?? '';
      const quoteName = quoteToken?.name ?? 'USDC';
      return {
        ...item,
        assetId: SPOT_ASSET_ID_OFFSET + item.index,
        baseName,
        quoteName,
        displayName: perpsUtils.getSpotTokenDisplayName(baseName),
        baseSzDecimals: baseToken?.szDecimals ?? 0,
      };
    });
    return { tokens, universes };
  }

  private async _applySpotMetaAndAssetCtxsResult(
    result: ISpotMetaAndAssetCtxsResponse,
    previousContexts: IWsSpotAssetCtxs | undefined,
  ) {
    const spotMeta = this._buildSpotMetaFromResponse(result);
    if (spotMeta) {
      this.runtimeSpotMeta = spotMeta;
      this.usingPersistedSpotMeta = false;
      this._rebuildSpotMappings(spotMeta.universes);
    }

    // A full WS frame received during the REST request is already newer.
    if (
      this.latestSpotContexts &&
      this.latestSpotContexts !== previousContexts
    ) {
      this.rebuildSpotValuationPrices(this.latestSpotContexts);
      void this.recalculateSpotTotalUsd({ force: true });
    } else if (result[1]) {
      void this.updateSpotAssetCtxsMap(result[1]);
    }
    if (spotMeta) await this.backgroundApi.simpleDb.perp.setSpotMeta(spotMeta);
  }

  private _rebuildSpotMappings(universes: ISpotUniverse[]) {
    const pairToBaseName: Record<string, string> = {};
    const baseNameToAssetId: Record<string, number> = {};
    const baseNameToSzDecimals: Record<string, number> = {};
    const baseNameToPairName: Record<string, string> = {};
    const preferredUniverseByBaseName =
      perpsUtils.buildPreferredSpotUniverseByBaseNameMap(universes);

    for (const u of universes) {
      pairToBaseName[u.name] = u.baseName;
    }

    for (const u of Object.values(preferredUniverseByBaseName)) {
      baseNameToAssetId[u.baseName] = u.assetId;
      baseNameToSzDecimals[u.baseName] = u.baseSzDecimals;
      baseNameToPairName[u.baseName] = u.name;
    }

    this._spotMappings = {
      pairToBaseName,
      baseNameToAssetId,
      baseNameToSzDecimals,
      baseNameToPairName,
    };

    // UI needs synchronous @N → display name resolution (no async SimpleDb lookup)
    const displayMap: Record<string, string> = {};
    const pairDisplayNameMap: Record<string, string> = {};
    for (const u of universes) {
      displayMap[u.name] = perpsUtils.getSpotTokenDisplayName(u.baseName);
      displayMap[u.baseName] = perpsUtils.getSpotTokenDisplayName(u.baseName);
      pairDisplayNameMap[u.name] = perpsUtils.formatSpotPairDisplayName(
        u.baseName,
        u.quoteName,
      );
    }
    void spotPairDisplayMapAtom.set(displayMap);
    void spotPairDisplayNameMapAtom.set(pairDisplayNameMap);
  }

  // Service may restart without refreshSpotMeta — rebuild from SimpleDb on first access
  private async _ensureSpotMappings() {
    if (Object.keys(this._spotMappings.pairToBaseName).length > 0) return;
    const { universes } = await this.getSpotMeta();
    if (universes.length > 0) {
      this._rebuildSpotMappings(universes);
    }
  }

  @backgroundMethod()
  async getSpotAssetId(tokenName: string): Promise<number | undefined> {
    await this._ensureSpotMappings();
    return this._spotMappings.baseNameToAssetId[tokenName];
  }

  @backgroundMethod()
  async getSpotSzDecimals(tokenName: string): Promise<number | undefined> {
    await this._ensureSpotMappings();
    return this._spotMappings.baseNameToSzDecimals[tokenName];
  }

  @backgroundMethod()
  async getSpotPairName(tokenName: string): Promise<string | undefined> {
    await this._ensureSpotMappings();
    return this._spotMappings.baseNameToPairName[tokenName];
  }

  @backgroundMethod()
  async getSpotMeta() {
    // Mappings are published before the asynchronous database write completes.
    if (
      !this.usingPersistedSpotMeta &&
      this.runtimeSpotMeta?.universes.length
    ) {
      return this.runtimeSpotMeta;
    }
    const persisted = await this.backgroundApi.simpleDb.perp.getSpotMeta();
    return persisted.tokens.length > 0 || persisted.universes.length > 0
      ? persisted
      : (this.runtimeSpotMeta ?? persisted);
  }

  @backgroundMethod()
  async refreshSpotExternalMarketCaps() {
    try {
      const marketCaps = await this._fetchSpotExternalMarketCaps();
      await spotExternalMarketCapsAtom.set(marketCaps);
      return marketCaps;
    } catch (error) {
      defaultLogger.app.error.log(
        `Failed to refresh spot external market caps: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return spotExternalMarketCapsAtom.get();
    }
  }

  @backgroundMethod()
  async refreshSpotMeta() {
    if (!this.refreshSpotMetaPromise) {
      this.refreshSpotMetaPromise = this._refreshSpotMeta().finally(() => {
        this.refreshSpotMetaPromise = undefined;
      });
    }
    return this.refreshSpotMetaPromise;
  }

  private refreshSpotMetaPromise: Promise<void> | undefined = undefined;

  // The refresh whose timeout was logged last, so the lists that wait on one
  // refresh log its timeout once.
  private spotContextsRefreshTimedOut: Promise<void> | undefined;

  /**
   * The spot contexts, fetched again first when none came in within
   * `maxAgeMs`: nothing streams them while no spot market is in view, so their
   * 24h volumes can be as old as the page. The cached ones when the fetch
   * fails or is slow.
   */
  @backgroundMethod()
  async getRecentSpotAssetCtxsMap({
    maxAgeMs,
  }: {
    maxAgeMs: number;
  }): Promise<Record<string, ISpotAssetCtxEntry>> {
    if (Date.now() - this.spotContextsReceivedAt > maxAgeMs) {
      const waiting = this.refreshSpotMeta();
      // `refreshSpotMeta` gives each caller its own promise; this is the
      // refresh they share.
      const refresh = this.refreshSpotMetaPromise;
      const settled = await resolveBeforeTimeout(
        waiting
          .catch((error: unknown) => {
            defaultLogger.app.error.log(
              `Failed to refresh spot contexts: ${
                error instanceof Error ? error.message : String(error)
              }`,
            );
          })
          .then(() => true),
        SPOT_CONTEXTS_REFRESH_TIMEOUT_MS,
      );
      if (!settled && this.spotContextsRefreshTimedOut !== refresh) {
        this.spotContextsRefreshTimedOut = refresh;
        const ageMs = this.spotContextsReceivedAt
          ? Date.now() - this.spotContextsReceivedAt
          : 'none';
        const empty = !this.latestSpotContexts?.length;
        defaultLogger.app.error.log(
          `Spot contexts refresh timed out after ${SPOT_CONTEXTS_REFRESH_TIMEOUT_MS} ms; using cached contexts (ageMs=${ageMs}, empty=${empty})`,
        );
      }
    }
    // Not the atom, which takes up to a second to catch up.
    return { ...this._spotPriceCache };
  }

  private async _refreshSpotMeta() {
    markPerpsColdStartPerf('service_refresh_spot_meta_start');
    const result = await this.loadSpotMarkets();
    markPerpsColdStartPerf('service_refresh_spot_meta_response', {
      tokenCount: result[0]?.tokens?.length ?? 0,
      universeCount: result[0]?.universe?.length ?? 0,
      assetCtxCount: result[1]?.length ?? 0,
    });
    void this.refreshSpotExternalMarketCaps();
    markPerpsColdStartPerf('service_refresh_spot_meta_end');
  }

  private pendingSelection?: {
    key: string;
    promise: Promise<IPerpsActiveAccountAtom | undefined>;
  };

  private activeSelectionRefreshHook?: number;

  @backgroundMethod()
  async changeActivePerpsAccount(
    params: IPerpsAccountSelection,
  ): Promise<IPerpsActiveAccountAtom | undefined> {
    const { walletId, indexedAccountId, accountId, deriveType } = params;
    const { refreshHook } = jotaiDefaultStore.get(
      perpsActiveAccountRefreshHookAtom.atom(),
    );
    // Home's accountId can be for another network. Indexed accounts always
    // resolve on PERPS_NETWORK_ID. External IDs can change address in place.
    const external = accountId && accountUtils.isExternalAccount({ accountId });
    const key =
      !external && (indexedAccountId || accountId)
        ? [
            walletId,
            indexedAccountId || accountId,
            deriveType,
            refreshHook,
          ].join('|')
        : undefined;
    if (key && this.pendingSelection?.key === key) {
      return this.pendingSelection.promise;
    }

    const current = jotaiDefaultStore.get(perpsActiveAccountAtom.atom());
    const sameAccount = Boolean(
      key &&
      current.accountAddress &&
      current.deriveType === deriveType &&
      (indexedAccountId
        ? current.indexedAccountId === indexedAccountId
        : current.accountId === accountId),
    );
    // Reuse only the live, uninterrupted software HD binding. Hardware and
    // external selections must recheck device support or the connected address.
    if (
      sameAccount &&
      indexedAccountId &&
      walletId &&
      current.accountId &&
      this.activeSelectionRefreshHook === refreshHook &&
      accountUtils.isHdWallet({ walletId }) &&
      !accountUtils.isKeylessWallet({ walletId }) &&
      accountUtils.getWalletIdFromAccountId({
        accountId: current.accountId,
      }) === walletId
    ) {
      return current;
    }

    this.activeSelectionRefreshHook = undefined;
    this.activePerpsAccountChangeRequestId += 1;
    this.spotBalanceSequence += 1;
    const requestId = this.activePerpsAccountChangeRequestId;
    const isCurrent = () =>
      requestId === this.activePerpsAccountChangeRequestId;
    const promise = this.selectPerpsAccount(params, isCurrent, sameAccount);
    this.pendingSelection = key ? { key, promise } : undefined;
    try {
      const account = await promise;
      if (account?.accountAddress && isCurrent()) {
        this.activeSelectionRefreshHook = refreshHook;
      }
      return account;
    } finally {
      if (this.pendingSelection?.promise === promise) {
        this.pendingSelection = undefined;
      }
    }
  }

  private async selectPerpsAccount(
    params: IPerpsAccountSelection,
    isCurrent: () => boolean,
    sameAccount: boolean,
  ) {
    const setLoading = (selectAccountLoading: boolean) =>
      perpsAccountLoadingInfoAtom.set((prev) =>
        isCurrent() && prev.selectAccountLoading !== selectAccountLoading
          ? { ...prev, selectAccountLoading }
          : prev,
      );
    let account: IPerpsActiveAccountAtom | undefined;
    try {
      if (!sameAccount) {
        await setLoading(true);
        if (!isCurrent()) return undefined;
      }
      account = await this.resolvePerpsAccount(params, isCurrent);
    } finally {
      if (isCurrent()) {
        // If publication failed, the previous account still needs live frames.
        this.retiringAccount = undefined;
        if (
          jotaiDefaultStore.get(perpsAccountLoadingInfoAtom.atom())
            .selectAccountLoading
        ) {
          await setLoading(false);
        }
      }
    }
    return isCurrent() ? account : undefined;
  }

  private async resolvePerpsAccount(
    params: IPerpsAccountSelection,
    isCurrent: () => boolean,
  ) {
    const { indexedAccountId, accountId, deriveType } = params;
    const walletType =
      await this.backgroundApi.serviceAccountProfile._getRequestWalletType({
        walletId: params.walletId ?? undefined,
        accountId: accountId ?? undefined,
      });
    if (!isCurrent()) {
      return undefined;
    }

    const perpsAccount: IPerpsActiveAccountAtom = {
      indexedAccountId: indexedAccountId || null,
      accountId: null,
      accountAddress: null,
      deriveType: deriveType || 'default',
      walletType,
    };

    try {
      if (indexedAccountId || accountId) {
        // Check if Bitcoin Only firmware for hardware wallets
        // Perp trading requires EVM support, so Bitcoin Only firmware is not supported
        const isBtcOnlyFirmware =
          await this.backgroundApi.serviceAccount.isBtcOnlyFirmwareByWalletId({
            walletId: params.walletId || '',
          });
        if (!isCurrent()) {
          return undefined;
        }

        // If Bitcoin Only firmware, mark account as unsupported by clearing indexedAccountId
        if (isBtcOnlyFirmware) {
          perpsAccount.indexedAccountId = null;
          perpsAccount.accountId = null;
          perpsAccount.accountAddress = null;
        } else {
          const ethNetworkId = PERPS_NETWORK_ID;
          const getNetworkAccountParams = {
            indexedAccountId: indexedAccountId ?? undefined,
            accountId: indexedAccountId ? undefined : (accountId ?? undefined),
            networkId: ethNetworkId,
            deriveType: deriveType || 'default',
          };
          const account =
            await this.backgroundApi.serviceAccount.getNetworkAccount(
              getNetworkAccountParams,
            );
          if (!isCurrent()) {
            return undefined;
          }
          perpsAccount.accountAddress =
            (account.address?.toLowerCase() as IHex) || null;
          if (perpsAccount.accountAddress) {
            perpsAccount.accountId = account.id || null;
          }
          void this.backgroundApi.serviceAccount.saveAccountAddresses({
            account,
            networkId: ethNetworkId,
          });
        }
      }
    } catch (error) {
      console.error(error);
    }

    // Distinguish a completed lookup with no Perps address from the initial empty atom.
    if (!perpsAccount.accountAddress) {
      perpsAccount.unavailableForAccountId =
        indexedAccountId ?? accountId ?? undefined;
    }

    // A superseded switch can already have replaced A's display data with B's
    // while A is still published. Returning to A must hydrate it again.
    const previousAccount = await perpsActiveAccountAtom.get();
    if (!isCurrent()) {
      return undefined;
    }
    const previousAddress =
      previousAccount?.accountAddress?.toLowerCase() ?? null;
    const newAddress = perpsAccount.accountAddress?.toLowerCase() ?? null;
    const isSameAddress =
      previousAccount !== this.retiringAccount &&
      newAddress !== null &&
      previousAddress === newAddress;

    if (!isSameAddress) {
      this.retiringAccount = previousAccount;
      await invalidatePerpsLiquidationRiskInputs();
      if (!isCurrent()) {
        return undefined;
      }
      const clearIfCurrent = <T>(prev: T) => (isCurrent() ? undefined : prev);
      await perpsAbstractionModeAtom.set(clearIfCurrent);
      await perpsSpotBalancesAtom.set(clearIfCurrent);
      await perpsActiveAccountSummaryAtom.set(clearIfCurrent);
      await perpsLiquidationRiskInputsAtom.set(clearIfCurrent);
      if (!isCurrent()) return undefined;
      this.fetchUserAbstractionRawWithCache.clear();
      // Also reset the UI-facing spot balances atom so stale balances from
      // the previous account don't flash before the new SPOT_STATE arrives.
      await spotBalancesAtom.set((prev) =>
        isCurrent() ? { balances: [], isLoaded: false } : prev,
      );
      if (!isCurrent()) {
        return undefined;
      }

      // Hydrate display cache for the new address before publishing the new
      // active account. Consumers still need address-aware reads because
      // these atom writes are not a transaction.
      if (perpsAccount.accountAddress) {
        try {
          await this.cacheService.hydratePerpsAccountDisplayCache(
            perpsAccount.accountAddress,
            isCurrent,
          );
        } catch (error) {
          console.warn(
            '[changeActivePerpsAccount] hydrate display cache failed:',
            error,
          );
        }
        if (!isCurrent()) {
          return undefined;
        }
      }
    }

    // Commit the background recipient guard before publishing the account to
    // main. On split-runtime targets the UI must never observe a recipient
    // that the persisted IPC guard has not accepted yet; a failed persistence
    // write therefore leaves the previous active account published.
    if (!isCurrent()) {
      return undefined;
    }
    await perpsUnifoldActiveRecipientAtom.set((prev) => {
      if (
        !isCurrent() ||
        (isSameAddress && prev.accountAddress === newAddress)
      ) {
        return prev;
      }
      return {
        accountAddress: perpsAccount.accountAddress,
      };
    });
    if (!isCurrent()) {
      return undefined;
    }

    // Even a brief switch to an unavailable or same-address watch account
    // ends the previous signing session, before the next setup can run.
    if (
      previousAddress !== newAddress ||
      previousAccount?.accountId !== perpsAccount.accountId
    ) {
      await this.disposeExchangeClients();
      if (!isCurrent()) return undefined;
    }

    // Expose the new active account last. Account-value consumers must still
    // verify address alignment because the other account-data atom resets
    // above remain independently observable.
    await perpsActiveAccountAtom.set((prev): IPerpsActiveAccountAtom => {
      if (!isCurrent()) {
        return prev;
      }
      return isEqual(prev, perpsAccount) ? prev : perpsAccount;
    });
    if (!isCurrent()) {
      return undefined;
    }
    if (!isSameAddress) {
      // Home can select directly without a mounted trading panel. Retire
      // only old frames, preserving any already delivered for this address.
      await perpsActiveAssetDataAtom.set((prev) =>
        isCurrent() && prev?.accountAddress?.toLowerCase() !== newAddress
          ? undefined
          : prev,
      );
      await spotActiveOpenOrdersAtom.set((prev) =>
        isCurrent() &&
        (prev.accountAddress || prev.openOrders.length) &&
        prev.accountAddress?.toLowerCase() !== newAddress
          ? { accountAddress: undefined, openOrders: [] }
          : prev,
      );
    }
    if (perpsAccount.accountAddress && isCurrent()) {
      void this.cacheService
        .writePerpsAccountDisplaySnapshot({
          accountAddress: perpsAccount.accountAddress,
        })
        .catch((error: unknown) => {
          console.warn(
            '[changeActivePerpsAccount] failed to persist display snapshot:',
            error,
          );
        });
    }
    return perpsAccount;
  }

  @backgroundMethod()
  async changeActiveAsset(params: {
    coin: string;
    /**
     * The id a UI switch took from `cancelPendingActiveAssetChange`, so the
     * whole switch holds one request; other callers begin theirs here.
     */
    requestId?: number;
    isRestoration?: boolean;
  }): Promise<IChangeActiveAssetResult> {
    markPerpsColdStartPerf('service_change_active_asset_start', {
      coin: params.coin,
    });
    const requestId = params.requestId ?? this.beginActiveAssetChange();
    const isCurrent = () =>
      this.isActiveAssetChangeCurrent(requestId) &&
      !this.activeAssetLoadCancelled;
    const oldActiveAsset = await perpsActiveAssetAtom.get();
    const oldCoin = oldActiveAsset?.coin;
    const newCoin = params.coin;
    const shouldSeedSubscriptionTarget =
      !params.isRestoration && oldCoin !== newCoin;
    // A failure goes back to the last loaded asset, also from a coin a
    // superseded switch named without its metadata, e.g. when that coin is
    // asked for again.
    const shouldRollBackOnError =
      shouldSeedSubscriptionTarget || !isLoadedActiveAsset(oldActiveAsset);
    // A request a newer one superseded, on any page, did not load its coin:
    // it writes nothing, and its caller gets the coin without metadata.
    const supersededResult = (): IChangeActiveAssetResult => {
      markPerpsColdStartPerf('service_change_active_asset_stale_request', {
        coin: newCoin,
      });
      return {
        coin: newCoin,
        assetId: undefined,
        universe: undefined,
        margin: undefined,
      };
    };

    if (!isCurrent()) return supersededResult();
    this.rememberCommittedActiveAsset(oldActiveAsset);
    const rollbackActiveAsset = this.lastCommittedActiveAsset ?? oldActiveAsset;
    if (params.isRestoration)
      this.activeRestorationRollback = rollbackActiveAsset;

    try {
      this.noteActiveAssetChangeWrite(requestId);
      if (shouldSeedSubscriptionTarget) {
        // The subscription runtime cannot see the UI-only optimistic
        // instrument, so seed the target before trading metadata finishes.
        await perpsActiveAssetAtom.set({
          coin: newCoin,
          assetId: undefined,
          universe: undefined,
          margin: undefined,
        });
      }

      const { universesByDex, marginTablesMapByDex } =
        await this.getTradingUniverse();
      if (!isCurrent()) {
        return supersededResult();
      }

      const targetDexIndex = getDexIndexByCoin(newCoin);
      const dexUniverses: IPerpsUniverse[] | undefined =
        universesByDex?.[targetDexIndex];
      const dexMarginTables: IMarginTableMap | undefined =
        marginTablesMapByDex?.[targetDexIndex];

      // Seed from the first asset only when no coin was requested — substituting
      // it for an absent coin silently opens a different market.
      const selectedUniverse: IPerpsUniverse | undefined = newCoin
        ? dexUniverses?.find((item) => item.name === newCoin)
        : dexUniverses?.[0];
      const isCoinMissingFromDex = Boolean(
        newCoin && dexUniverses?.length && !selectedUniverse,
      );
      if (isCoinMissingFromDex) {
        markPerpsColdStartPerf('service_change_active_asset_coin_not_found', {
          coin: newCoin,
          dexIndex: targetDexIndex,
        });
      }

      // `universesByDex` is `[]` before anything is cached, so the old
      // `?.length === 0` test was never true and `assetId: -1` got committed
      // as a resolved asset. An unresolvable coin takes the same path.
      if (!dexUniverses?.length || isCoinMissingFromDex) {
        // perpsActiveAssetAtom is persisted, so matching on coin alone would
        // hand back an `assetId: -1` left by an older build.
        if (
          !shouldSeedSubscriptionTarget &&
          oldActiveAsset &&
          oldActiveAsset.coin === newCoin &&
          oldActiveAsset.universe &&
          typeof oldActiveAsset.assetId === 'number' &&
          oldActiveAsset.assetId >= 0
        ) {
          markPerpsColdStartPerf('service_change_active_asset_empty_universe', {
            coin: oldActiveAsset.coin,
          });
          return oldActiveAsset;
        }
        const result = {
          coin: newCoin || rollbackActiveAsset?.coin || '',
          assetId: undefined,
          universe: undefined,
          margin: undefined,
        };
        if (requestId === this.activeAssetChangeRequestId) {
          await perpsActiveAssetAtom.set(result);
          // Returning early skips the shared tail that clears this, and
          // perpsActiveAssetCtxMidPriceAtom reads the ctx without a coin
          // guard — the form would seed with the previous coin's mid price.
          if (oldCoin !== newCoin) {
            await perpsActiveAssetCtxAtom.set(undefined);
            schedulePerpsActiveAssetCtxDisplayUpdate({
              nextValue: undefined,
              immediate: true,
            });
          }
        }
        markPerpsColdStartPerf('service_change_active_asset_empty_universe', {
          coin: result.coin,
        });
        return result;
      }

      const assetId =
        selectedUniverse?.assetId ??
        dexUniverses?.findIndex(
          (token) => token.name === selectedUniverse?.name,
        ) ??
        -1;
      const selectedMargin = isNil(selectedUniverse?.marginTableId)
        ? undefined
        : dexMarginTables?.[selectedUniverse.marginTableId];
      const nextActiveAsset = {
        coin: selectedUniverse?.name || newCoin || '',
        assetId,
        universe: selectedUniverse,
        margin: selectedMargin,
      };

      const writesBefore =
        isLoadedActiveAsset(nextActiveAsset) &&
        this.isActiveAssetChangeCurrent(requestId)
          ? this.settleActiveAssetChangeWrites(requestId)
          : undefined;
      try {
        await perpsActiveAssetAtom.set(nextActiveAsset);
      } catch (error) {
        if (writesBefore) this.reopenActiveAssetChangeWrites(writesBefore);
        throw error;
      }
      if (!isCurrent()) return supersededResult();
      if (!params.isRestoration)
        this.rememberCommittedActiveAsset(nextActiveAsset);
      if (oldCoin !== newCoin) {
        await perpsActiveAssetCtxAtom.set(undefined);
        if (!isCurrent()) return supersededResult();
        schedulePerpsActiveAssetCtxDisplayUpdate({
          nextValue: undefined,
          immediate: true,
        });
      }
      markPerpsColdStartPerf('service_change_active_asset_end', {
        coin: nextActiveAsset.coin,
        assetId: nextActiveAsset.assetId,
        hasUniverse: !!nextActiveAsset.universe,
        hasMargin: !!nextActiveAsset.margin,
      });
      return nextActiveAsset;
    } catch (error) {
      if (
        shouldRollBackOnError &&
        requestId === this.activeAssetChangeRequestId
      ) {
        await perpsActiveAssetAtom.set(rollbackActiveAsset);
      }
      throw error;
    }
  }

  @backgroundMethod()
  async getHyperliquidTermsAccepted(): Promise<boolean> {
    const { hyperliquidTermsAccepted } = await perpsUserConfigPersistAtom.get();
    if (hyperliquidTermsAccepted !== undefined) {
      return hyperliquidTermsAccepted === true;
    }

    // Older installs stored consent alongside disposable market snapshots.
    const legacy = await this.backgroundApi.simpleDb.perp.getPerpData();
    if (legacy.hyperliquidTermsAccepted === true) {
      await perpsUserConfigPersistAtom.set((prev) =>
        prev.hyperliquidTermsAccepted === undefined
          ? { ...prev, hyperliquidTermsAccepted: true }
          : prev,
      );
    }
    return (
      (await perpsUserConfigPersistAtom.get()).hyperliquidTermsAccepted === true
    );
  }

  @backgroundMethod()
  async setHyperliquidTermsAccepted(accepted: boolean) {
    await perpsUserConfigPersistAtom.set((prev) => ({
      ...prev,
      hyperliquidTermsAccepted: accepted,
    }));
  }

  @backgroundMethod()
  async setPerpsCustomSettings(settings: IPerpsCustomSettings) {
    await perpsCustomSettingsAtom.set(settings);
  }

  @backgroundMethod()
  @toastIfError()
  async enableTrading(signing?: ISigningSelection) {
    try {
      await this.checkPerpsAccountStatus({
        isEnableTradingTrigger: true,
        signing,
      });
    } catch (error) {
      // Restore the saved mode if the switch failed during setup or persistence.
      if (
        signing &&
        !signing.requireCurrentMode &&
        !this.pendingEnableTrading
      ) {
        await this.checkPerpsAccountStatus().catch(() => {
          defaultLogger.perp.agentLifeCycle.trackReason({
            reason: 'signing_client_restore_failed',
          });
        });
      }
      throw error;
    }
    if (signing) this.assertAgentManagementAccount(signing);
    return perpsActiveAccountStatusAtom.get();
  }

  hideEnableTradingLoadingTimer: ReturnType<typeof setTimeout> | undefined;

  // Monotonic id so concurrent checkPerpsAccountStatus() calls resolving out
  // of order cannot overwrite newer results with stale ones
  private perpsAccountStatusCheckSeq = 0;

  private signingSessionGeneration = 0;

  private pendingEnableTrading?: {
    accountAddress: string;
    accountId: string | null;
    promise: Promise<void>;
  };

  // A successful on-chain approval must finish saving its credential before
  // another check can create or replace an agent for the same user.
  private readonly pendingAgentApprovals = new Map<string, Promise<unknown>>();

  private readonly pendingAgentRotations = new Map<
    string,
    IPendingAgentRotation
  >();

  isAccountStatusCheckCurrent(checkSeq: number): boolean {
    return checkSeq === this.perpsAccountStatusCheckSeq;
  }

  private perpsAccountStatusChecksInFlight = 0;

  private perpsAccountStatusCheckIdleWaiters = new Set<() => void>();

  fetchUserAbstractionRawWithCache = createFetchUserAbstractionRawWithCache(
    async (accountAddress) => {
      const { infoClient } = hyperLiquidApiClients;
      return infoClient.userAbstraction({ user: accountAddress });
    },
  );

  @backgroundMethod()
  async fetchUserAbstraction(
    userAddress: IHex,
    options?: {
      allowCachedFallback?: boolean;
    },
  ): Promise<string | undefined> {
    const lowerUserAddress = userAddress.toLowerCase() as IHex;
    // Active-account alignment check
    const activeAccount = await perpsActiveAccountAtom.get();
    if (activeAccount?.accountAddress?.toLowerCase() !== lowerUserAddress) {
      return undefined;
    }
    const isCurrent = () => this.isCurrentAccountBinding(activeAccount);

    try {
      const mode = await this.fetchUserAbstractionRawWithCache({
        accountAddress: userAddress,
      });

      // Re-check alignment after async call
      const currentAccount = await perpsActiveAccountAtom.get();
      if (currentAccount?.accountAddress?.toLowerCase() !== lowerUserAddress) {
        return undefined;
      }

      if (!mode) {
        await this.backgroundApi.simpleDb.perp.clearUserAbstractionMode(
          userAddress,
        );
        const postClearAccount = await perpsActiveAccountAtom.get();
        if (
          postClearAccount?.accountAddress?.toLowerCase() !== lowerUserAddress
        ) {
          return undefined;
        }
        await setPerpsAbstractionModeWithRiskInvalidation(isCurrent, undefined);
        return undefined;
      }

      await this.backgroundApi.simpleDb.perp.setUserAbstractionMode(
        userAddress,
        mode,
      );
      await setPerpsAbstractionModeWithRiskInvalidation(isCurrent, {
        accountAddress: lowerUserAddress,
        mode: mode as EHyperLiquidAbstractionMode,
        source: 'live',
      });
      void this.cacheService
        .writePerpsAccountDisplaySnapshot({
          accountAddress: lowerUserAddress,
        })
        .catch((error: unknown) => {
          console.warn(
            '[fetchUserAbstraction] failed to persist display snapshot:',
            error,
          );
        });
      return mode;
    } catch (lookupError) {
      // Fallback to SimpleDb cached value — need alignment checks around every await
      const preDbAccount = await perpsActiveAccountAtom.get();
      if (preDbAccount?.accountAddress?.toLowerCase() !== lowerUserAddress) {
        return undefined;
      }
      const cached =
        await this.backgroundApi.simpleDb.perp.getUserAbstractionMode(
          userAddress,
        );
      // Post-async alignment: user could have switched during SimpleDb read
      const postDbAccount = await perpsActiveAccountAtom.get();
      if (postDbAccount?.accountAddress?.toLowerCase() !== lowerUserAddress) {
        return undefined;
      }
      const { errorName, errorCode } = getSafeErrorIdentifiers(lookupError);
      defaultLogger.app.error.log(
        `Perps account mode lookup failed (${errorName ?? errorCode ?? 'unknown'}), fallback=${cached ? 'cache' : 'none'}`,
      );
      if (cached) {
        await setPerpsAbstractionModeWithRiskInvalidation(isCurrent, {
          accountAddress: lowerUserAddress,
          mode: cached as EHyperLiquidAbstractionMode,
          source: 'cache',
        });
        void this.cacheService
          .writePerpsAccountDisplaySnapshot({
            accountAddress: lowerUserAddress,
          })
          .catch((error: unknown) => {
            console.warn(
              '[fetchUserAbstraction] failed to persist cached display snapshot:',
              error,
            );
          });
        return options?.allowCachedFallback ? cached : undefined;
      }
      return undefined; // NOT "default" — unknown is unknown
    }
  }

  private async persistConfirmedUserAbstractionMode(
    userAddress: IHex,
    confirmedMode: IConfirmedUserAbstractionMode,
  ): Promise<boolean> {
    const lowerUserAddress = userAddress.toLowerCase() as IHex;
    const activeAccount = await perpsActiveAccountAtom.get();
    if (activeAccount?.accountAddress?.toLowerCase() !== lowerUserAddress) {
      return false;
    }

    await this.backgroundApi.simpleDb.perp.setUserAbstractionMode(
      lowerUserAddress,
      confirmedMode,
    );
    const isCurrent = () => this.isCurrentAccountBinding(activeAccount);
    await setPerpsAbstractionModeWithRiskInvalidation(isCurrent, {
      accountAddress: lowerUserAddress,
      mode: confirmedMode as EHyperLiquidAbstractionMode,
      source: 'live',
    });
    return true;
  }

  // Bust the cache before re-fetching, else the read returns the pre-switch mode.
  // `confirmedMode` is the mode just switched to on-chain (the switch already
  // succeeded): persist it first so a failed or eventually-consistent refetch —
  // whose error path falls back to SimpleDb, or whose success path still returns
  // the pre-switch mode — can't revert the displayed/cold-start mode. WS
  // (WEB_DATA3) still reconciles afterwards.
  @backgroundMethod()
  async refreshUserAbstractionMode(
    userAddress: IHex,
    confirmedMode?: IConfirmedUserAbstractionMode,
  ): Promise<string | undefined> {
    if (confirmedMode) {
      await this.persistConfirmedUserAbstractionMode(
        userAddress,
        confirmedMode,
      );
    }
    invalidateUserAbstractionRawCache(
      this.fetchUserAbstractionRawWithCache,
      userAddress,
    );
    const refreshedMode = await this.fetchUserAbstraction(userAddress);
    if (
      confirmedMode &&
      shouldPreserveConfirmedUserAbstractionMode({
        confirmedMode,
        refreshedMode,
      })
    ) {
      const didPersistConfirmedMode =
        await this.persistConfirmedUserAbstractionMode(
          userAddress,
          confirmedMode,
        );
      if (didPersistConfirmedMode) {
        return confirmedMode;
      }
    }
    return refreshedMode;
  }

  startPerpsAccountStatusCheckIfIdle(
    params: { preserveFundedBalances?: boolean } = {},
  ): Promise<void> | undefined {
    if (this.perpsAccountStatusChecksInFlight > 0) {
      return undefined;
    }
    return this.checkPerpsAccountStatus(params);
  }

  waitForPerpsAccountStatusCheckIdle(): Promise<void> {
    if (this.perpsAccountStatusChecksInFlight === 0) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.perpsAccountStatusCheckIdleWaiters.add(resolve);
    });
  }

  private async persistSigningMode(
    { accountId, accountAddress, mode }: ISigningSelection,
    checkSeq: number,
  ) {
    const address = accountAddress.toLowerCase();
    let previous: IPerpsSigningMode | undefined;
    let changed = false;
    try {
      await perpsUserConfigPersistAtom.set((prev) => {
        this.exchangeService.assertCurrentAccount(accountId, address, checkSeq);
        previous = prev.signingModeByAddress?.[address];
        changed = previous !== mode;
        return {
          ...prev,
          signingModeByAddress: {
            ...prev.signingModeByAddress,
            [address]: mode,
          },
        };
      });
    } catch (error) {
      // Jotai updates memory before storage settles. Restore just this address
      // before enableTrading re-reads the preference to rebuild the old client.
      if (changed) {
        await perpsUserConfigPersistAtom
          .set((prev) => {
            if (prev.signingModeByAddress?.[address] !== mode) return prev;
            const signingModeByAddress = { ...prev.signingModeByAddress };
            if (previous) signingModeByAddress[address] = previous;
            else delete signingModeByAddress[address];
            return { ...prev, signingModeByAddress };
          })
          .catch(() => {
            defaultLogger.perp.agentLifeCycle.trackReason({
              reason: 'signing_mode_rollback_failed',
            });
          });
      }
      throw error;
    }
  }

  @backgroundMethod()
  async checkPerpsAccountStatus(
    params: IAccountStatusCheckOptions = {},
  ): Promise<void> {
    this.perpsAccountStatusChecksInFlight += 1;
    let check: Promise<void> | undefined;
    try {
      const session = this.signingSessionGeneration;
      const selectedAccount = await perpsActiveAccountAtom.get();
      if (session !== this.signingSessionGeneration) return;
      const accountAddress = selectedAccount.accountAddress?.toLowerCase();
      const { accountId } = selectedAccount;
      if (
        accountId &&
        params.isEnableTradingTrigger &&
        accountUtils.isWatchingAccount({ accountId })
      ) {
        throw new WatchedAccountTradeError();
      }
      if (params.signing) {
        this.assertAgentManagementAccount(params.signing);
      }
      if (
        this.pendingEnableTrading &&
        this.pendingEnableTrading.accountAddress === accountAddress &&
        this.pendingEnableTrading.accountId === accountId
      ) {
        if (params.signing) {
          throw new OneKeyLocalError(
            appLocale.intl.formatMessage({
              id: ETranslations.perp_agent_operation_pending__msg,
            }),
          );
        }
        return this.pendingEnableTrading.promise;
      }

      check = this._checkPerpsAccountStatus(selectedAccount, params);
      this.pendingEnableTrading =
        (params.isEnableTradingTrigger || params.signing) && accountAddress
          ? { accountAddress, accountId, promise: check }
          : undefined;
      await check;
    } finally {
      if (this.pendingEnableTrading?.promise === check) {
        this.pendingEnableTrading = undefined;
      }
      this.perpsAccountStatusChecksInFlight -= 1;
      if (this.perpsAccountStatusChecksInFlight === 0) {
        this.perpsAccountStatusCheckIdleWaiters.forEach((resolve) => resolve());
        this.perpsAccountStatusCheckIdleWaiters.clear();
      }
    }
  }

  private async _checkPerpsAccountStatus(
    selectedAccount: IPerpsActiveAccountAtom,
    {
      isEnableTradingTrigger = false,
      preserveFundedBalances = false,
      signing,
      refreshAgentOnly,
    }: IAccountStatusCheckOptions = {},
  ): Promise<void> {
    const { infoClient } = hyperLiquidApiClients;
    this.perpsAccountStatusCheckSeq += 1;
    const checkSeq = this.perpsAccountStatusCheckSeq;
    const isCurrent = () => this.isAccountStatusCheckCurrent(checkSeq);
    markPerpsColdStartPerf('service_check_account_status_start', {
      isEnableTradingTrigger,
    });
    const statusDetails: IPerpsActiveAccountStatusDetails =
      buildPerpsAccountStatusCheckInitialDetails();

    const accountAddress = selectedAccount.accountAddress?.toLowerCase() as
      | IHex
      | undefined;
    let agentCredential: IHyperLiquidAgentCredentialInfo | undefined;
    let switching = false;

    try {
      clearTimeout(this.hideEnableTradingLoadingTimer);
      await perpsAccountLoadingInfoAtom.set(
        (prev): IPerpsAccountLoadingInfo =>
          isCurrent()
            ? {
                ...prev,
                enableTradingLoading: true,
                enableTradingTriggered: isEnableTradingTrigger,
                enableTradingStatusPending: true,
              }
            : prev,
      );

      if (!accountAddress || !isCurrent()) {
        return;
      }

      const { signingModeByAddress } = await perpsUserConfigPersistAtom.get();
      if (!isCurrent()) return;
      // External wallets reject the fixed L1 chainId, so they always use an
      // agent. Saving it is one-way: the same address in a OneKey wallet then
      // stays on agent until the user switches it back.
      const { accountId } = selectedAccount;
      const isExternal =
        accountId && accountUtils.isExternalAccount({ accountId });
      const savedMode = signingModeByAddress?.[accountAddress] ?? 'agent';
      const activeMode = isExternal ? 'agent' : savedMode;
      if (accountId && activeMode !== savedMode) {
        // The agent list may have been cached while main was active.
        void this.fetchExtraAgentsWithCache.delete({ user: accountAddress });
        await this.persistSigningMode(
          { accountId, accountAddress, mode: activeMode },
          checkSeq,
        );
        if (!isCurrent()) return;
      }
      const mode = signing?.mode ?? activeMode;
      switching = mode !== activeMode;
      // An ordinary enable confirmation must never change the saved signer.
      if (switching && (isExternal || signing?.requireCurrentMode)) {
        throw new OneKeyLocalError(
          appLocale.intl.formatMessage({
            id: isExternal
              ? ETranslations.perp_trade_button_account_unsupported
              : ETranslations.active_trading_account_changed__msg,
          }),
        );
      }
      statusDetails.signingMode = mode;
      const useAgent = mode === 'agent';
      if (signing) this.assertAgentManagementAccount(signing);

      const isActivated =
        hyperLiquidCache?.activatedUser?.[accountAddress] === true ||
        (await infoClient.userRole({ user: accountAddress })).role !==
          'missing';
      if (!isCurrent()) return;
      if (!isActivated) {
        statusDetails.activatedOk = false;
        defaultLogger.perp.agentLifeCycle.trackReason({
          reason: 'account_not_activated',
          accountAddress,
          accountId: selectedAccount.accountId,
          isEnableTradingTrigger,
          statusDetails: { ...statusDetails },
        });
        const latestActiveAccount = await perpsActiveAccountAtom.get();
        if (
          canApplyPerpsNotActivatedZeroState({
            checkSeq,
            latestCheckSeq: this.perpsAccountStatusCheckSeq,
            checkedAddress: accountAddress,
            activeAddress: latestActiveAccount?.accountAddress,
            preserveFundedBalances,
          })
        ) {
          await spotBalancesAtom.set({ balances: [], isLoaded: true });
          await perpsSpotBalancesAtom.set({
            accountAddress,
            balances: [],
            spotTotalUsd: '0',
          });
        }
      } else {
        hyperLiquidCache.activatedUser[accountAddress] = true;
        statusDetails.activatedOk = true;

        // Read abstraction mode early (no signing needed)
        // So account value displays correctly before enable trading
        void this.fetchUserAbstraction(accountAddress);

        // A watched address can also exist in a signing wallet on this device.
        if (
          selectedAccount.accountId &&
          accountUtils.isWatchingAccount({
            accountId: selectedAccount.accountId,
          })
        )
          return;

        // Approvals must never replace the signer serving live orders.
        let approvalExchange: ServiceHyperliquidExchange | undefined;
        if (isEnableTradingTrigger && selectedAccount.accountId) {
          const { default: Exchange } =
            await import('./ServiceHyperliquidExchange');
          if (!isCurrent()) return;
          const userAccountId = selectedAccount.accountId;
          approvalExchange = new Exchange({
            backgroundApi: this.backgroundApi,
          });
          await approvalExchange.setup({
            userAddress: accountAddress,
            userAccountId,
            checkSeq,
            assertBeforeSign: () =>
              this.exchangeService.assertCurrentAccount(
                userAccountId,
                accountAddress,
                checkSeq,
              ),
          });
          if (!isCurrent()) return;
        }
        const approvalParams = {
          accountAddress,
          checkSeq,
          accountId: selectedAccount.accountId,
          approvalExchange,
          statusDetails,
        };
        await this.checkBuilderFeeStatus(approvalParams);

        // Perps no longer gates account status on the legacy rebate batch-check
        // result. Keep bind-wallet reporting in reportAgentApprovalToBackend,
        // but do not issue that request while entering Perps.
        statusDetails.internalRebateBoundOk = true;

        if (!isCurrent()) return;
        if (useAgent) {
          const previousApproval =
            this.pendingAgentApprovals.get(accountAddress);
          if (previousApproval) {
            await previousApproval.catch(() => undefined);
            if (!isCurrent()) return;
          }
          if (approvalExchange || switching || refreshAgentOnly) {
            void this.fetchExtraAgentsWithCache.delete({
              user: accountAddress,
            });
          }
          const agentCheck = this.checkAgentStatus(approvalParams);
          if (approvalExchange)
            this.pendingAgentApprovals.set(accountAddress, agentCheck);
          try {
            agentCredential = await agentCheck;
          } finally {
            if (this.pendingAgentApprovals.get(accountAddress) === agentCheck) {
              this.pendingAgentApprovals.delete(accountAddress);
            }
          }

          if (!isCurrent()) return;
          if (agentCredential) statusDetails.referralCodeOk = true;
        }
        if (!useAgent || agentCredential) {
          // A live abstraction update can override abstractionOk after a lost
          // response. Keep the retry state until the trading client is installed.
          if (selectedAccount.accountId) statusDetails.activatedOk = undefined;
          const currentMode = await this.fetchUserAbstraction(accountAddress);
          if (!isCurrent()) return;
          const isAbstractionCorrect =
            isHyperLiquidAbstractionModeEnabled(currentMode);
          if (isAbstractionCorrect) {
            statusDetails.abstractionOk = true;
          } else if (isEnableTradingTrigger && selectedAccount.accountId) {
            // Only set abstraction when user explicitly clicks Enable Trading
            // User wallet signature required — will prompt user
            await this.exchangeService.setAbstractionWithUserWallet({
              userAccountId: selectedAccount.accountId,
              userAddress: accountAddress,
              abstraction: 'unifiedAccount',
              checkSeq,
            });
            if (!isCurrent()) return;
            invalidateUserAbstractionRawCache(
              this.fetchUserAbstractionRawWithCache,
              accountAddress,
            );
            const verifiedMode =
              await this.fetchUserAbstraction(accountAddress);
            statusDetails.abstractionOk =
              isHyperLiquidAbstractionModeEnabled(verifiedMode);
          }
        }
      }
      if (!isCurrent()) return;
      if (switching && signing) {
        this.assertAgentManagementAccount(signing);
        if (
          isActivated &&
          (!statusDetails.builderFeeOk ||
            !statusDetails.abstractionOk ||
            (useAgent && !agentCredential))
        ) {
          throw new OneKeyLocalError(
            appLocale.intl.formatMessage({
              id: ETranslations.perp_error_enable,
            }),
          );
        }
      }
      if (
        isActivated &&
        selectedAccount.accountId &&
        (!useAgent || agentCredential)
      ) {
        await this.exchangeService.setup({
          userAddress: accountAddress,
          userAccountId: selectedAccount.accountId,
          agentCredential,
          checkSeq,
        });
        statusDetails.activatedOk = true;
      } else {
        await this.exchangeService.dispose();
      }
      if (!isCurrent()) return;
      if (switching && signing) {
        await this.persistSigningMode(signing, checkSeq);
        if (!isCurrent()) return;
        this.signingSessionGeneration += 1;
        switching = false;
      }
    } catch (error) {
      if (isCurrent()) throw error;
      return;
    } finally {
      // A newer check can start while either atom write or the timer is pending.
      if (isCurrent()) {
        await perpsActiveAccountStatusInfoAtom.set((prev) =>
          isCurrent() && !switching
            ? { accountAddress: accountAddress ?? null, details: statusDetails }
            : prev,
        );
        await perpsAccountLoadingInfoAtom.set((prev) =>
          isCurrent() ? { ...prev, enableTradingStatusPending: false } : prev,
        );
      }
      if (isCurrent()) {
        clearTimeout(this.hideEnableTradingLoadingTimer);
        this.hideEnableTradingLoadingTimer = setTimeout(async () => {
          await perpsAccountLoadingInfoAtom.set((prev) =>
            isCurrent()
              ? {
                  ...prev,
                  enableTradingLoading: false,
                  enableTradingTriggered: false,
                  enableTradingStatusPending: false,
                }
              : prev,
          );
        }, 0);
      }
      markPerpsColdStartPerf('service_check_account_status_end', {
        accountAddress: accountAddress ? 'set' : 'empty',
        activatedOk: statusDetails.activatedOk,
        agentOk: statusDetails.agentOk,
        builderFeeOk: statusDetails.builderFeeOk,
        internalRebateBoundOk: statusDetails.internalRebateBoundOk,
        abstractionOk: statusDetails.abstractionOk,
      });
    }

    // Deferred: bind referral code after loading resolves.
    // Non-blocking, non-critical — avoids bandwidth contention during critical path.
    if (
      !refreshAgentOnly &&
      (!signing || isEnableTradingTrigger) &&
      agentCredential &&
      checkSeq === this.perpsAccountStatusCheckSeq
    ) {
      const cacheKey = [
        agentCredential.userAddress.toLowerCase(),
        agentCredential.agentAddress.toLowerCase(),
        agentCredential.agentName,
      ].join('-');
      void scheduleReferrerCodeBinding({
        cache: hyperLiquidCache,
        cacheKey,
        isAlreadyBound: async () => {
          const cached =
            await this.backgroundApi.simpleDb.perp.getReferralBannerCache(
              agentCredential.userAddress,
            );
          return cached?.reason === 'already_has_referrer';
        },
        getReferralCode: () =>
          this.getReferrerCodeToBind({ accountId: selectedAccount.accountId }),
        setReferrerCode: async (code) => {
          if (checkSeq !== this.perpsAccountStatusCheckSeq) {
            throw createStaleReferrerBindingError();
          }
          return this.exchangeService.setReferrerCode(
            { code },
            {
              expectedAccountAddress: agentCredential.userAddress,
              expectedAgentAddress: agentCredential.agentAddress,
            },
          );
        },
        onBound: async () => {
          await this.backgroundApi.serviceHyperliquidReferral.invalidateBannerCache(
            {
              userAddress: agentCredential.userAddress,
            },
          );
        },
        onFailure: async (error) => {
          const { captureException } =
            await import('@onekeyhq/shared/src/modules3rdParty/sentry');
          captureException(error);
        },
      });
    }
  }

  // The code the Perps account check binds for this account: an invite its
  // wallet accepted, then the server config's code, then the OneKey default.
  // The legacy referralCode field is never read: older builds also stored
  // invite link codes there before the user accepted anything.
  async getReferrerCodeToBind({
    accountId,
  }: {
    accountId: string | null | undefined;
  }): Promise<string> {
    const inviteAddress = accountId
      ? await this.getWalletInviteAddress({ accountId })
      : undefined;
    const acceptedCode = inviteAddress
      ? await this.backgroundApi.simpleDb.referralCode.getAcceptedPerpsInviteCode(
          { address: inviteAddress },
        )
      : undefined;
    if (acceptedCode) {
      return acceptedCode;
    }
    const { serverReferralCode } =
      await this.backgroundApi.simpleDb.perp.getPerpData();
    return serverReferralCode || HYPERLIQUID_REFERRAL_CODE;
  }

  // The address a wallet invite is bound with: the first EVM account of the
  // account's wallet, as in the invite dialog. Unlike the local wallet id it
  // survives removing and importing the wallet again. The wallet keeps it in
  // firstEvmAddress even after that account is removed; older wallets without
  // the field fall back to reading the account. Undefined when neither can be
  // read, so no accepted invite applies.
  private async getWalletInviteAddress({
    accountId,
  }: {
    accountId: string;
  }): Promise<string | undefined> {
    const walletId = accountUtils.getWalletIdFromAccountId({ accountId });
    if (
      !accountUtils.isHdWallet({ walletId }) &&
      !accountUtils.isHwWallet({ walletId })
    ) {
      return undefined;
    }
    try {
      const wallet = await this.backgroundApi.serviceAccount.getWalletSafe({
        walletId,
      });
      if (wallet?.firstEvmAddress) {
        return wallet.firstEvmAddress;
      }
    } catch {
      // Fall back to the account below.
    }
    try {
      const account = await this.backgroundApi.serviceAccount.getAccount({
        accountId: `${walletId}--${FIRST_EVM_ADDRESS_PATH}`,
        networkId: getNetworkIdsMap().eth,
      });
      return account?.address || undefined;
    } catch {
      return undefined;
    }
  }

  fetchExtraAgentsWithCache = cacheUtils.memoizee(
    async ({ user }: { user: IHex }) => {
      const { infoClient } = hyperLiquidApiClients;
      return infoClient.extraAgents({
        user,
      });
    },
    {
      max: 20,
      maxAge: timerUtils.getTimeDurationMs({ minute: 2 }),
      promise: true,
    },
  );

  @backgroundMethod()
  async listExtraAgents(params: IAgentReadParams) {
    this.assertAgentManagementAccount(params);
    const key = { user: params.accountAddress.toLowerCase() as IHex };
    if (params.forceRefresh) void this.fetchExtraAgentsWithCache.delete(key);
    const rows = await this.fetchExtraAgentsWithCache(key);
    this.assertAgentManagementAccount(params);
    return (rows ?? [])
      .filter((item) => Boolean(item.address))
      .map((item) => ({
        name: item.name ?? '',
        address: item.address,
        validUntil: item.validUntil ?? null,
      }))
      .toSorted((a, b) => (b.validUntil ?? 0) - (a.validUntil ?? 0));
  }

  @backgroundMethod()
  async getActiveAgentInfo(params: IAgentReadParams) {
    this.assertAgentManagementAccount(params);
    const status = await perpsActiveAccountStatusAtom.get();
    this.assertAgentManagementAccount(params);
    const key = { user: params.accountAddress.toLowerCase() as IHex };
    if (params.forceRefresh) void this.fetchExtraAgentsWithCache.delete(key);
    const credential = await this.checkAgentStatus({
      accountId: params.accountId,
      accountAddress: key.user,
      // Only the current agent can be rotated. Switching back must use the
      // same expiry threshold as enableTrading, including its one-day margin.
      includeExpiringAgent: status.details?.signingMode !== 'main',
      statusDetails: buildPerpsAccountStatusCheckInitialDetails(),
    });
    this.assertAgentManagementAccount(params);
    if (!credential) return null;
    const { agentName, agentAddress, validUntil } = credential;
    return {
      agentName,
      agentAddress,
      validUntil: validUntil === Number.MAX_SAFE_INTEGER ? null : validUntil,
    };
  }

  @backgroundMethod()
  @toastIfError()
  async revokeExtraAgent(params: IAgentManagementTarget): Promise<void> {
    const verifyTarget = async (name: string) => {
      const rows = await this.readFreshAgents(params.accountAddress);
      const row = rows.find((item) => (item.name ?? '') === name);
      this.requireSameRow(
        params,
        row && { agentName: name, agentAddress: row.address },
      );
    };
    await this.withAgentChange(
      params,
      async (exchange) => {
        const maxAttempts = canAutoRetryPendingAgentRemoval(params.accountId)
          ? AGENT_REMOVAL_MAX_ATTEMPTS
          : 1;
        let reply: IApiRequestResult | undefined;
        for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
          // Hyperliquid removes by name, so a retry must never target a replacement.
          this.assertAgentManagementAccount(params);
          await verifyTarget(params.agentName);
          try {
            reply = await exchange.removeAgent({
              agentName: params.agentName || undefined,
            });
            break;
          } catch (error) {
            // The previous removal can leave the list before the next one is accepted.
            if (attempt === maxAttempts || !isPendingAgentRemoval(error)) {
              throw error;
            }
            await timerUtils.wait(AGENT_REMOVAL_RETRY_DELAY_MS);
          }
        }
        if (
          reply?.status !== 'ok' ||
          reply.response.type !== 'default' ||
          !(await this.waitForAgentConfirmation(params, (present) => !present))
        ) {
          throw new OneKeyLocalError(
            appLocale.intl.formatMessage({
              id: ETranslations.perp_agent_revoke_unconfirmed__msg,
            }),
          );
        }
      },
      verifyTarget,
    );
  }

  @backgroundMethod()
  async prepareAgentRotation(
    params: IAgentManagementTarget,
  ): Promise<IAgentRotationPreview> {
    this.assertAgentManagementAccount(params);
    const { ethers } = await import('ethersV6');
    this.assertAgentManagementAccount(params);

    const createdAt = Date.now();
    for (const [key, candidate] of this.pendingAgentRotations) {
      if (createdAt - candidate.createdAt > AGENT_ROTATION_PREVIEW_TTL_MS) {
        this.pendingAgentRotations.delete(key);
      }
    }
    const privateKeyHex = generateAgentPrivateKey();
    const nextAgentAddress = new ethers.Wallet(privateKeyHex).address as IHex;
    const tokenBytes = crypto.getRandomValues(new Uint8Array(16));
    const token = bufferUtils.bytesToHex(tokenBytes);
    tokenBytes.fill(0);
    this.pendingAgentRotations.set(agentRotationKey(params), {
      token,
      agentName: params.agentName,
      agentAddress: params.agentAddress,
      nextAgentAddress,
      privateKeyHex,
      createdAt,
    });
    return { token, nextAgentAddress };
  }

  @backgroundMethod()
  async clearPendingAgentRotation(
    params: IAgentManagementAccount & { token: string },
  ) {
    const key = agentRotationKey(params);
    if (this.pendingAgentRotations.get(key)?.token === params.token) {
      this.pendingAgentRotations.delete(key);
    }
  }

  private takePendingAgentRotation(
    params: IAgentRotationParams,
    current?: IHyperLiquidAgentCredentialInfo,
  ) {
    const key = agentRotationKey(params);
    const candidate = this.pendingAgentRotations.get(key);
    const expired =
      candidate &&
      Date.now() - candidate.createdAt > AGENT_ROTATION_PREVIEW_TTL_MS;
    if (expired) this.pendingAgentRotations.delete(key);
    if (
      !candidate ||
      expired ||
      candidate.token !== params.token ||
      candidate.agentName !== params.agentName ||
      candidate.agentAddress.toLowerCase() !==
        params.agentAddress.toLowerCase() ||
      candidate.nextAgentAddress.toLowerCase() !==
        params.nextAgentAddress?.toLowerCase()
    ) {
      throw new OneKeyLocalError(
        appLocale.intl.formatMessage({
          id: ETranslations.perp_agent_request_expired__msg,
        }),
      );
    }
    this.requireSameRow(params, current);
    this.pendingAgentRotations.delete(key);
    return candidate;
  }

  @backgroundMethod()
  @toastIfError()
  async rotateActiveAgent(params: IAgentRotationParams): Promise<void> {
    const next = await this.withAgentChange(params, (exchange) =>
      this.checkAgentStatus({
        accountId: params.accountId,
        accountAddress: params.accountAddress.toLowerCase() as IHex,
        approvalExchange: exchange,
        replaceAgent: params,
        statusDetails: buildPerpsAccountStatusCheckInitialDetails(),
      }),
    );
    await this.confirmReplacement(
      params,
      next ? params.nextAgentAddress : undefined,
    );
  }

  private assertAgentManagementAccount({
    accountId,
    accountAddress,
  }: IAgentManagementAccount) {
    this.exchangeService.assertCurrentAccount(accountId, accountAddress);
    if (accountUtils.isWatchingAccount({ accountId })) {
      throw new WatchedAccountTradeError();
    }
  }

  private requireSameRow(
    target: IAgentManagementTarget,
    row?: Pick<IAgentManagementTarget, 'agentName' | 'agentAddress'>,
  ) {
    if (
      row?.agentName !== target.agentName ||
      row.agentAddress.toLowerCase() !== target.agentAddress.toLowerCase()
    ) {
      throw new OneKeyLocalError(
        appLocale.intl.formatMessage({
          id: ETranslations.perp_active_agent_changed__msg,
        }),
      );
    }
  }

  private async withAgentChange<T>(
    params: IAgentManagementAccount,
    run: (exchange: ServiceHyperliquidExchange) => Promise<T>,
    verifyAgentApproval?: (name: string) => Promise<void>,
  ): Promise<T> {
    const { perpsAccountStatusCheckSeq: checkSeq, backgroundApi } = this;
    const session = this.signingSessionGeneration;
    this.assertAgentManagementAccount(params);
    const user = params.accountAddress.toLowerCase() as IHex;
    if (this.pendingAgentApprovals.has(user)) {
      throw new OneKeyLocalError(
        appLocale.intl.formatMessage({
          id: ETranslations.perp_agent_operation_pending__msg,
        }),
      );
    }
    const assertSameSession = () => {
      if (session !== this.signingSessionGeneration) {
        throw new OneKeyLocalError(
          appLocale.intl.formatMessage({
            id: ETranslations.active_trading_account_changed__msg,
          }),
        );
      }
    };
    const pending = Promise.resolve().then(async () => {
      const { default: Exchange } =
        await import('./ServiceHyperliquidExchange');
      const { accountId: userAccountId } = params;
      const exchange = new Exchange({ backgroundApi });
      await exchange.setup({
        userAccountId,
        userAddress: user,
        verifyAgentApproval,
        assertBeforeSign: (signerAddress) => {
          exchange.assertCurrentAccount(userAccountId, user);
          assertSameSession();
          if (signerAddress?.toLowerCase() !== user) {
            throw new OneKeyLocalError(
              appLocale.intl.formatMessage({
                id: ETranslations.perp_agent_signer_mismatch__msg,
              }),
            );
          }
        },
      });
      this.assertAgentManagementAccount(params);
      assertSameSession();
      void this.fetchExtraAgentsWithCache.delete({ user });
      return run(exchange);
    });
    this.pendingAgentApprovals.set(user, pending);
    try {
      return await pending;
    } finally {
      if (this.pendingAgentApprovals.get(user) === pending) {
        this.pendingAgentApprovals.delete(user);
      }
      void this.fetchExtraAgentsWithCache.delete({ user });
      try {
        if (this.isAccountStatusCheckCurrent(checkSeq)) {
          this.assertAgentManagementAccount(params);
          await this.checkPerpsAccountStatus();
        }
      } catch {
        // Keep the original operation result if the selection changed or refresh failed.
      }
    }
  }

  private async readFreshAgents(accountAddress: IHex) {
    const user = accountAddress.toLowerCase() as IHex;
    return pTimeout(hyperLiquidApiClients.infoClient.extraAgents({ user }), {
      milliseconds: 3000,
    });
  }

  private async readAgentPresence({
    accountAddress,
    agentName,
    agentAddress,
  }: IAgentManagementTarget): Promise<boolean | undefined> {
    const addressToMatch = agentAddress.toLowerCase();
    const rows = await this.readFreshAgents(accountAddress).catch(
      () => undefined,
    );
    return rows?.some(
      ({ name, address }) =>
        (name ?? '') === agentName && address.toLowerCase() === addressToMatch,
    );
  }

  private async waitForAgentConfirmation(
    target: IAgentManagementTarget,
    isConfirmed: (present: boolean) => boolean,
  ): Promise<boolean> {
    const deadline = Date.now() + 10_000;
    while (Date.now() < deadline) {
      const present = await this.readAgentPresence(target);
      if (present !== undefined && isConfirmed(present)) return true;
      await timerUtils.wait(500);
    }
    return false;
  }

  private async confirmReplacement(
    params: IAgentManagementTarget,
    nextAddress?: string,
  ) {
    // A newer status check may be finishing the client setup after the save.
    if (nextAddress) await this.waitForPerpsAccountStatusCheckIdle();
    const current = nextAddress
      ? await this.getActiveAgentInfo(params).catch(() => null)
      : null;
    const address = current?.agentAddress.toLowerCase();
    if (
      current?.agentName !== params.agentName ||
      address === params.agentAddress.toLowerCase() ||
      address !== nextAddress?.toLowerCase() ||
      (await this.exchangeService.getAccount())?.toLowerCase() !== address
    ) {
      throw new OneKeyLocalError(
        appLocale.intl.formatMessage({
          id: ETranslations.perp_agent_replace_unconfirmed__msg,
        }),
      );
    }
  }

  private async clearLocalAgentCredentials({
    userAddress,
  }: {
    userAddress: string;
  }) {
    try {
      const allCredentials = await localDb.getAllHyperLiquidAgentCredentials();
      const credentialsToDelete = allCredentials.filter((credential) =>
        credential.id.toLowerCase().includes(userAddress.toLowerCase()),
      );

      if (credentialsToDelete.length > 0) {
        await localDb.removeCredentials({ credentials: credentialsToDelete });
        this.fetchExtraAgentsWithCache.clear();
      }
    } catch (error) {
      console.error('[clearLocalAgentCredentials] Error:', error);
    }
  }

  private async checkAgentStatus({
    accountAddress,
    checkSeq,
    accountId,
    approvalExchange,
    statusDetails,
    replaceAgent,
    includeExpiringAgent = Boolean(replaceAgent),
  }: {
    accountAddress: IHex;
    checkSeq?: number;
    accountId: string | null;
    approvalExchange?: ServiceHyperliquidExchange;
    statusDetails: IPerpsActiveAccountStatusDetails;
    includeExpiringAgent?: boolean;
    replaceAgent?: IAgentRotationParams;
  }) {
    const isEnableTradingTrigger = Boolean(approvalExchange);
    const isCurrent = () =>
      checkSeq === undefined || this.isAccountStatusCheckCurrent(checkSeq);
    const signingOptions =
      checkSeq === undefined
        ? undefined
        : { expectedAccountAddress: accountAddress, checkSeq };
    let agentCredential: IHyperLiquidAgentCredentialInfo | undefined;
    const extraAgents = await this.fetchExtraAgentsWithCache({
      user: accountAddress,
    });
    if (!isCurrent()) return undefined;
    const now = Date.now();
    const validThreshold =
      now +
      timerUtils.getTimeDurationMs({
        day: 1,
      });
    if (!extraAgents?.length) {
      defaultLogger.perp.agentLifeCycle.trackReason({
        reason: 'agent_not_found',
        accountAddress,
        accountId,
        isEnableTradingTrigger,
        statusDetails: {
          ...statusDetails,
          stage: 'extra_agents_empty',
        },
      });
    }
    if (extraAgents?.length) {
      const validAgents = (
        await Promise.all(
          extraAgents.map(async (agent) => {
            const credential =
              await this.backgroundApi.serviceAccount.getHyperLiquidAgentCredentialInfo(
                {
                  userAddress: accountAddress,
                  agentName: agent.name as EHyperLiquidAgentName,
                },
              );
            if (!agent.address) {
              defaultLogger.perp.agentLifeCycle.trackReason({
                reason: 'agent_not_found',
                accountAddress,
                accountId,
                isEnableTradingTrigger,
                statusDetails: {
                  ...statusDetails,
                  agentName: agent.name,
                  stage: 'agent_address_missing',
                },
              });
              return null;
            }
            const validUntil = agent.validUntil ?? Number.MAX_SAFE_INTEGER;
            if (!includeExpiringAgent && validUntil <= validThreshold) {
              defaultLogger.perp.agentLifeCycle.trackReason({
                reason: 'agent_near_expiry',
                accountAddress,
                accountId,
                isEnableTradingTrigger,
                statusDetails: {
                  ...statusDetails,
                  agentName: agent.name,
                  agentAddress: agent.address,
                  validUntil: agent.validUntil ?? undefined,
                },
              });
              return null;
            }
            if (!credential) {
              defaultLogger.perp.agentLifeCycle.trackReason({
                reason: 'agent_credential_missing',
                accountAddress,
                accountId,
                isEnableTradingTrigger,
                statusDetails: {
                  ...statusDetails,
                  agentName: agent.name,
                  agentAddress: agent.address,
                  validUntil: agent.validUntil ?? undefined,
                },
              });
              return null;
            }
            if (
              credential.agentAddress?.toLowerCase() !==
              agent.address.toLowerCase()
            ) {
              defaultLogger.perp.agentLifeCycle.trackReason({
                reason: 'agent_address_mismatch',
                accountAddress,
                accountId,
                isEnableTradingTrigger,
                statusDetails: {
                  ...statusDetails,
                  agentName: agent.name,
                  chainAgentAddress: agent.address,
                  localAgentAddress: credential.agentAddress,
                  validUntil: agent.validUntil ?? undefined,
                },
              });
              return null;
            }
            credential.validUntil = validUntil;
            return credential;
          }),
        )
      )
        .filter(Boolean)
        .toSorted((a, b) => b.validUntil - a.validUntil);
      agentCredential = validAgents?.[0];
      if (!agentCredential) {
        defaultLogger.perp.agentLifeCycle.trackReason({
          reason: 'agent_not_found',
          accountAddress,
          accountId,
          isEnableTradingTrigger,
          statusDetails: {
            ...statusDetails,
            extraAgentsCount: extraAgents.length,
            stage: 'no_valid_agent_credential',
          },
        });
      }
    }
    const onekeyAgentNames = [
      EHyperLiquidAgentName.OneKeyAgent1,
      EHyperLiquidAgentName.OneKeyAgent2,
      EHyperLiquidAgentName.OneKeyAgent3,
    ];
    if (!agentCredential && extraAgents?.length === 3) {
      statusDetails.requiresAgentRemovalSignature = extraAgents.some(
        (agent) =>
          !onekeyAgentNames.includes(agent.name as EHyperLiquidAgentName),
      );
    }
    if (!isCurrent()) return undefined;
    if (approvalExchange && (!agentCredential || replaceAgent)) {
      const replacementName = replaceAgent && agentCredential?.agentName;
      await this.backgroundApi.servicePassword.ensureHyperLiquidAgentPasswordSessionReady();
      const { ethers } = await import('ethersV6');
      if (!isCurrent()) return undefined;
      if (replaceAgent) this.assertAgentManagementAccount(replaceAgent);
      else this.fetchExtraAgentsWithCache.clear();
      let approvalSucceeded = false;
      try {
        const candidate =
          replaceAgent &&
          this.takePendingAgentRotation(replaceAgent, agentCredential);
        agentCredential = undefined;
        const privateKeyHex =
          candidate?.privateKeyHex ?? generateAgentPrivateKey();
        const agentAddress =
          candidate?.nextAgentAddress ??
          (new ethers.Wallet(privateKeyHex).address as IHex);

        let agentNameToApprove = replacementName;
        if (!replaceAgent && extraAgents.length === 3) {
          const nonOneKeyAgents = extraAgents.filter(
            (agent) =>
              !onekeyAgentNames.includes(agent.name as EHyperLiquidAgentName),
          );
          const agentToRemove = (
            nonOneKeyAgents.length ? nonOneKeyAgents : extraAgents
          ).toSorted(
            (a, b) =>
              (a.validUntil ?? Number.MAX_SAFE_INTEGER) -
              (b.validUntil ?? Number.MAX_SAFE_INTEGER),
          )?.[0];
          const agentNameToRemove = agentToRemove?.name as
            | EHyperLiquidAgentName
            | undefined;
          if (agentToRemove) {
            if (
              agentNameToRemove &&
              onekeyAgentNames.includes(agentNameToRemove)
            ) {
              agentNameToApprove = agentNameToRemove;
            } else {
              const removeAgentResult = await approvalExchange.removeAgent(
                {
                  agentName: agentNameToRemove || undefined,
                },
                signingOptions,
              );
              if (!isCurrent()) return undefined;
              defaultLogger.perp.agentLifeCycle.trackReason({
                reason: 'agent_removed_for_slot_recovery',
                accountAddress,
                accountId,
                isEnableTradingTrigger,
                statusDetails: {
                  ...statusDetails,
                  agentName: agentNameToRemove,
                  removeResultStatus: removeAgentResult?.status,
                },
              });
              // Poll to verify agent removal instead of fixed delay
              const pollStartTime = Date.now();
              const pollTimeoutMs = 10_000;
              const requestTimeoutMs = 3000;
              const { infoClient } = hyperLiquidApiClients;

              while (Date.now() - pollStartTime < pollTimeoutMs) {
                if (!isCurrent()) return undefined;
                try {
                  const currentExtraAgents = await pTimeout(
                    infoClient.extraAgents({
                      user: accountAddress,
                    }),
                    {
                      milliseconds: requestTimeoutMs,
                    },
                  );

                  if (
                    !currentExtraAgents.some(
                      (agent) => agent.name === agentNameToRemove,
                    )
                  ) {
                    break;
                  }
                } catch {
                  // Transient polling failures are logged by the redacted info client; retry until timeout.
                }

                await timerUtils.wait(AGENT_REMOVAL_RETRY_DELAY_MS);
              }
            }
          }
        }
        if (!agentNameToApprove) {
          for (const agentName of onekeyAgentNames) {
            if (!extraAgents.some((agent) => agent.name === agentName)) {
              agentNameToApprove = agentName;
              break;
            }
          }
        }
        if (!agentNameToApprove) {
          agentNameToApprove = EHyperLiquidAgentName.OneKeyAgent1;
        }

        const { agentTTL = HYPERLIQUID_AGENT_TTL_DEFAULT } =
          await this.backgroundApi.simpleDb.perp.getPerpData();

        const validUntil = Date.now() + agentTTL;
        // {name} valid_until 1765710491688
        const agentNameToApproveWithValidUntil = `${agentNameToApprove} valid_until ${validUntil}`;
        const approveAgentFn = () =>
          approvalExchange.approveAgent(
            {
              agent: agentAddress,
              agentName:
                agentNameToApproveWithValidUntil as EHyperLiquidAgentName,
              // agentName: EHyperLiquidAgentName.Official,
              authorize: true,
            },
            signingOptions,
          );
        // Only software wallets auto-retry pending removal to avoid repeated HW prompts.
        let retryTimes =
          !replaceAgent && canAutoRetryPendingAgentRemoval(accountId)
            ? AGENT_REMOVAL_MAX_ATTEMPTS
            : 0;
        let approveAgentResult: IApiRequestResult | undefined;
        let approvalResponseLost = false;
        while (retryTimes >= 0) {
          if (!isCurrent()) return undefined;
          try {
            retryTimes -= 1;
            approveAgentResult = await approveAgentFn();
            const approveOk =
              approveAgentResult &&
              typeof approveAgentResult === 'object' &&
              'status' in approveAgentResult &&
              (approveAgentResult as { status?: string }).status === 'ok';
            const approveDefaultResponse =
              approveAgentResult &&
              typeof approveAgentResult === 'object' &&
              'response' in approveAgentResult &&
              (approveAgentResult as { response?: { type?: string } }).response
                ?.type === 'default';
            if (approveOk && approveDefaultResponse) {
              approvalSucceeded = true;
              break;
            }
          } catch (error) {
            const requestError = error as
              | (IApiRequestError & {
                  request?: {
                    action?: { type?: string; agentAddress?: string };
                  };
                })
              | undefined;
            // The SDK attaches the signed payload to transport errors, including timeouts.
            if (
              replaceAgent &&
              requestError?.name === 'HttpRequestError' &&
              requestError.request?.action?.type === 'approveAgent' &&
              requestError.request.action.agentAddress?.toLowerCase() ===
                agentAddress.toLowerCase()
            ) {
              approvalResponseLost = true;
              break;
            }
            if (retryTimes <= 0 || !isPendingAgentRemoval(error)) {
              throw error;
            }
          }
          await timerUtils.wait(AGENT_REMOVAL_RETRY_DELAY_MS);
        }

        if (replaceAgent && (approvalSucceeded || approvalResponseLost)) {
          const target = { ...replaceAgent, agentAddress };
          const replacementPresent =
            (await this.waitForAgentConfirmation(
              target,
              (present) => present,
            )) || (await this.readAgentPresence(target)) === true;
          if (approvalResponseLost) approvalSucceeded = replacementPresent;
        }
        if (
          replaceAgent
            ? approvalSucceeded
            : approveAgentResult &&
              approveAgentResult.status === 'ok' &&
              approveAgentResult.response.type === 'default'
        ) {
          const encodedPrivateKey =
            await this.backgroundApi.servicePassword.encodeSensitiveText({
              text: privateKeyHex,
              ...getPbkdf2KdfParamsForNonDbTxNoCache(),
            });

          const { credentialId } =
            await this.backgroundApi.serviceAccount.addOrUpdateHyperLiquidAgentCredential(
              {
                userAddress: accountAddress,
                agentAddress,
                agentName: agentNameToApprove as EHyperLiquidAgentName,
                privateKey: encodedPrivateKey,
                validUntil,
              },
            );

          if (credentialId) {
            const credential =
              await this.backgroundApi.serviceAccount.getHyperLiquidAgentCredentialInfo(
                {
                  userAddress: accountAddress,
                  agentName: agentNameToApprove as EHyperLiquidAgentName,
                },
              );
            if (credential) {
              agentCredential = credential;
            }
          }
          if (agentCredential) {
            defaultLogger.perp.agentLifeCycle.trackReason({
              reason: 'agent_create_success',
              accountAddress,
              accountId,
              isEnableTradingTrigger,
              statusDetails: {
                ...statusDetails,
                agentName: agentNameToApprove,
                agentAddress,
                validUntil,
              },
            });
          } else {
            defaultLogger.perp.agentLifeCycle.trackReason({
              reason: 'agent_credential_missing',
              accountAddress,
              accountId,
              isEnableTradingTrigger,
              statusDetails: {
                ...statusDetails,
                agentName: agentNameToApprove,
                agentAddress,
                validUntil,
                stage: 'created_but_local_credential_missing',
              },
            });
          }
        } else {
          defaultLogger.perp.agentLifeCycle.trackReason({
            reason: 'agent_create_failed',
            accountAddress,
            accountId,
            isEnableTradingTrigger,
            statusDetails: {
              ...statusDetails,
              errorMessage: 'approve_agent_not_ok',
              approveResultStatus: approveAgentResult?.status,
            },
          });
        }
      } catch (error) {
        defaultLogger.perp.agentLifeCycle.trackReason({
          reason: 'agent_create_failed',
          accountAddress,
          accountId,
          isEnableTradingTrigger,
          statusDetails: {
            ...statusDetails,
            errorMessage:
              error instanceof Error ? error.message : String(error),
          },
        });
        if (replaceAgent && approvalSucceeded) return undefined;
        throw error;
      }
    }
    if (agentCredential) {
      statusDetails.agentOk = true;
    }
    return agentCredential;
  }

  private async getRebateBindingReferenceInfo({
    accountId,
    signerAddress,
  }: {
    accountId: string | null;
    signerAddress: string;
  }): Promise<{
    walletId: string;
    referenceAddress: string;
    referenceNetworkId: string;
  } | null> {
    if (!accountId) {
      return null;
    }

    const walletId = accountUtils.getWalletIdFromAccountId({ accountId });

    if (
      !accountUtils.isHdWallet({ walletId }) &&
      !accountUtils.isHwWallet({ walletId })
    ) {
      return null;
    }

    let wallet;
    try {
      wallet = await this.backgroundApi.serviceAccount.getWallet({
        walletId,
      });
      if (accountUtils.isHwHiddenWallet({ wallet })) {
        return null;
      }
    } catch {
      return null;
    }

    const referenceNetworkId = getNetworkIdsMap().arbitrum;
    const referenceAddress = wallet.firstEvmAddress || signerAddress;

    return { walletId, referenceAddress, referenceNetworkId };
  }

  private async checkBuilderFeeStatus({
    accountAddress,
    checkSeq,
    accountId,
    approvalExchange,
    statusDetails,
  }: {
    accountAddress: IHex;
    checkSeq: number;
    accountId: string | null;
    approvalExchange?: ServiceHyperliquidExchange;
    statusDetails: IPerpsActiveAccountStatusDetails;
  }) {
    const signingOptions = { expectedAccountAddress: accountAddress, checkSeq };
    const { expectBuilderAddress, expectMaxBuilderFee } =
      await this.getBuilderFeeConfig();

    if (expectBuilderAddress) {
      const maxBuilderFee = await this.getUserApprovedMaxBuilderFeeWithCache({
        userAddress: accountAddress,
        builderAddress: expectBuilderAddress,
      });
      if (!this.isAccountStatusCheckCurrent(checkSeq)) return;
      if (maxBuilderFee === expectMaxBuilderFee) {
        statusDetails.builderFeeOk = true;
      } else {
        defaultLogger.perp.agentLifeCycle.trackReason({
          reason: 'builder_fee_not_approved',
          accountAddress,
          accountId,
          isEnableTradingTrigger: Boolean(approvalExchange),
          statusDetails: {
            ...statusDetails,
            expectBuilderAddress,
            expectMaxBuilderFee,
            currentMaxBuilderFee: maxBuilderFee,
          },
        });
      }
      if (maxBuilderFee !== expectMaxBuilderFee && approvalExchange) {
        this.getUserApprovedMaxBuilderFeeWithCache.clear();
        const approveBuilderFeeResult =
          await approvalExchange.approveBuilderFee(
            {
              builder: expectBuilderAddress as IHex,
              maxFeeRate: `${new BigNumber(expectMaxBuilderFee)
                .div(1000)
                .toFixed()}%`,
            },
            signingOptions,
          );
        if (
          approveBuilderFeeResult.status === 'ok' &&
          approveBuilderFeeResult.response.type === 'default'
        ) {
          statusDetails.builderFeeOk = true;
        }
      }
    }
  }

  async getUserApprovedMaxBuilderFee({
    userAddress,
    builderAddress,
  }: {
    userAddress: string;
    builderAddress: string;
  }): Promise<IHyperliquidMaxBuilderFee> {
    const { infoClient } = hyperLiquidApiClients;
    return infoClient.maxBuilderFee({
      user: userAddress.toLowerCase() as IHex,
      builder: builderAddress.toLowerCase() as IHex,
    });
  }

  getUserApprovedMaxBuilderFeeWithCache = cacheUtils.memoizee(
    async ({
      userAddress,
      builderAddress,
    }: {
      userAddress: string;
      builderAddress: string;
    }) => {
      return this.getUserApprovedMaxBuilderFee({ userAddress, builderAddress });
    },
    {
      max: 20,
      maxAge: timerUtils.getTimeDurationMs({ minute: 10 }),
      promise: true,
    },
  );

  async reportAgentApprovalToBackend(signatureInfo: {
    action: {
      type: string;
      signatureChainId: string;
      hyperliquidChain: string;
      agentAddress: string;
      agentName: string;
      nonce: number;
    };
    signature: IHyperLiquidSignatureRSV;
    nonce: number;
    signerAddress: string;
    accountId?: string;
  }) {
    try {
      const selectedAccount = signatureInfo.accountId
        ? undefined
        : await perpsActiveAccountAtom.get();
      const accountId =
        signatureInfo.accountId ??
        (selectedAccount?.accountAddress?.toLowerCase() ===
        signatureInfo.signerAddress.toLowerCase()
          ? selectedAccount.accountId
          : null);

      const refInfo = await this.getRebateBindingReferenceInfo({
        accountId,
        signerAddress: signatureInfo.signerAddress,
      });

      if (!refInfo) {
        return;
      }

      await this.backgroundApi.serviceReferralCode.bindPerpsWallet({
        action: signatureInfo.action,
        nonce: signatureInfo.nonce,
        signature: signatureInfo.signature,
        referenceAddress: refInfo.referenceAddress,
        signerAddress: signatureInfo.signerAddress,
      });
    } catch (error) {
      console.error('[reportAgentApprovalToBackend] Error:', error);
    }
  }

  @backgroundMethod()
  async notifyHyperliquidAccountBind({
    accountId: signedAccountId,
    signerAddress,
    action,
    nonce,
    signature,
  }: {
    accountId?: string;
    signerAddress: string;
    action: {
      type: string;
      signatureChainId: string;
      hyperliquidChain: string;
      agentAddress: string;
      agentName: string;
      nonce: number;
    };
    nonce: number;
    signature: IHyperLiquidSignatureRSV;
  }) {
    if (!signerAddress) {
      return;
    }
    try {
      const activeAccount = signedAccountId
        ? undefined
        : await perpsActiveAccountAtom.get();
      const accountId =
        signedAccountId ??
        (activeAccount?.accountAddress?.toLowerCase() ===
        signerAddress.toLowerCase()
          ? (activeAccount.accountId ?? undefined)
          : undefined);
      let accountName: string | undefined;
      if (accountId) {
        const walletId = accountUtils.getWalletIdFromAccountId({
          accountId,
        });
        const [wallet, account] = await Promise.all([
          this.backgroundApi.serviceAccount.getWallet({ walletId }),
          this.backgroundApi.serviceAccount.getDBAccount({
            accountId,
          }),
        ]);
        if (wallet?.name && account?.name) {
          accountName = `${wallet.name} / ${account.name}`;
        } else if (account?.name) {
          accountName = account.name;
        }
      }

      const { serviceNotification } = this.backgroundApi;
      if (serviceNotification?.notifyHyperliquidAccountBind) {
        await serviceNotification.notifyHyperliquidAccountBind({
          signerAddress,
          action,
          nonce,
          signature,
          accountId,
          accountName,
        });
      }
    } catch (error) {
      console.error(
        '[ServiceHyperliquid] Failed to notify hyperliquid account bind:',
        error,
      );
    }
  }

  async getBuilderFeeConfig() {
    void this.updatePerpsConfigByServerSilently();
    let {
      hyperliquidBuilderAddress: expectBuilderAddress,
      hyperliquidMaxBuilderFee: expectMaxBuilderFee,
    } = await this.backgroundApi.simpleDb.perp.getPerpData();
    if (!expectMaxBuilderFee || expectMaxBuilderFee < 0) {
      expectMaxBuilderFee = 0;
    }
    if (!expectBuilderAddress) {
      expectBuilderAddress = '';
    }
    return {
      expectBuilderAddress: expectBuilderAddress.toLowerCase(),
      expectMaxBuilderFee,
    };
  }

  async dispose(): Promise<void> {
    // Cleanup resources if needed
  }

  @backgroundMethod()
  async disposeExchangeClients() {
    this.perpsAccountStatusCheckSeq += 1;
    const checkSeq = this.perpsAccountStatusCheckSeq;
    this.signingSessionGeneration += 1;
    this.pendingEnableTrading = undefined;
    this.pendingAgentRotations.clear();
    clearTimeout(this.hideEnableTradingLoadingTimer);
    await this.exchangeService.dispose();
    // Invalidated checks no longer own their loading flags. Do not clear
    // the next account's flags if its status check has already started.
    await Promise.all([
      perpsActiveAccountStatusInfoAtom.set(
        (prev): IPerpsActiveAccountStatusInfoAtom =>
          this.isAccountStatusCheckCurrent(checkSeq)
            ? {
                accountAddress: null,
                details: buildPerpsAccountStatusCheckInitialDetails(),
              }
            : prev,
      ),
      perpsAccountLoadingInfoAtom.set((prev) =>
        this.isAccountStatusCheckCurrent(checkSeq) &&
        (prev.enableTradingStatusPending ||
          prev.enableTradingLoading ||
          prev.enableTradingTriggered)
          ? {
              ...prev,
              enableTradingLoading: false,
              enableTradingTriggered: false,
              enableTradingStatusPending: false,
            }
          : prev,
      ),
    ]);
  }

  @backgroundMethod()
  async getTradingviewDisplayPriceScale(
    symbol: string,
  ): Promise<number | undefined> {
    return this.backgroundApi.simpleDb.perp.getTradingviewDisplayPriceScale(
      symbol,
    );
  }

  // Concurrent callers (mount prefetch + priceScale fallback/refresh) share
  // one REST allMids request instead of issuing duplicates.
  private allMidsInflightRequest: Promise<
    Awaited<ReturnType<typeof hyperLiquidApiClients.infoClient.allMids>>
  > | null = null;

  @backgroundMethod()
  async getTradingviewMidPrice(symbol: string): Promise<string | undefined> {
    if (!symbol) {
      return undefined;
    }

    const cachedMid = hyperLiquidCache.allMids?.mids?.[symbol];
    if (cachedMid) {
      return cachedMid;
    }
    if (
      hyperLiquidCache.allMids &&
      Date.now() - hyperLiquidCache.allMidsUpdatedAt <
        timerUtils.getTimeDurationMs({ seconds: 1 })
    ) {
      return undefined;
    }

    try {
      if (!this.allMidsInflightRequest) {
        const { infoClient } = hyperLiquidApiClients;
        // Only stream updates can advance the order reference clock. Chart
        // REST snapshots are shared by concurrent display requests only.
        this.allMidsInflightRequest = infoClient.allMids().finally(() => {
          this.allMidsInflightRequest = null;
        });
      }
      const allMids = await this.allMidsInflightRequest;
      const mid = hyperLiquidCache.allMids?.mids?.[symbol] ?? allMids[symbol];
      return typeof mid === 'string' ? mid : undefined;
    } catch (error) {
      console.error(
        '[ServiceHyperliquid] Failed to load tradingview mid price:',
        error,
      );
      return undefined;
    }
  }

  @backgroundMethod()
  async getTradingviewPriceScale({
    symbol,
  }: {
    symbol: string;
  }): Promise<{ priceScale: number | undefined }> {
    if (!symbol) {
      return { priceScale: undefined };
    }

    const cachedMid = hyperLiquidCache.allMids?.mids?.[symbol];
    if (cachedMid) {
      const priceScale = perpsUtils.calculateDisplayPriceScale(cachedMid);
      void this.setTradingviewDisplayPriceScale({ symbol, priceScale }).catch(
        () => undefined,
      );
      return { priceScale };
    }

    // Answer from the persisted scale instead of waiting for the REST
    // fallback; the chart's resolveSymbol blocks first paint on this response.
    const persisted = await this.getTradingviewDisplayPriceScale(symbol);
    if (persisted !== undefined) {
      this.refreshTradingviewPriceScaleOffCriticalPath({
        symbol,
        previousPriceScale: persisted,
      });
      return { priceScale: persisted };
    }

    const midValue = await this.getTradingviewMidPrice(symbol);
    if (!midValue) {
      return { priceScale: undefined };
    }
    const priceScale = perpsUtils.calculateDisplayPriceScale(midValue);
    void this.setTradingviewDisplayPriceScale({ symbol, priceScale }).catch(
      () => undefined,
    );
    return { priceScale };
  }

  private refreshTradingviewPriceScaleOffCriticalPath({
    symbol,
    previousPriceScale,
  }: {
    symbol: string;
    previousPriceScale: number;
  }): void {
    void this.getTradingviewMidPrice(symbol)
      .then(async (midValue) => {
        if (!midValue) {
          return;
        }
        const priceScale = perpsUtils.calculateDisplayPriceScale(midValue);
        await this.setTradingviewDisplayPriceScale({ symbol, priceScale });
        if (priceScale !== previousPriceScale) {
          // The chart may have already resolved with the stale scale; let the
          // UI trigger a re-resolve so precision self-heals in this session.
          appEventBus.emit(EAppEventBusNames.PerpsTvPriceScaleRefreshed, {
            symbol,
            priceScale,
          });
        }
      })
      .catch(() => undefined);
  }

  @backgroundMethod()
  async getMarketOrderReferencePrice(
    coin: string,
  ): Promise<string | undefined> {
    try {
      return await resolveMarketOrderReferencePrice({
        coin,
        cachedAllMids: hyperLiquidCache.allMids,
        cachedAt: hyperLiquidCache.allMidsUpdatedAt,
        loadAllMids: async (dex) => this._getMarketOrderAllMidsMemo(dex),
      });
    } catch (error) {
      console.error(
        '[ServiceHyperliquid] Failed to load market order reference price:',
        error,
      );
      return undefined;
    }
  }

  @backgroundMethod()
  async getPortfolioHistory({ address }: { address: string }) {
    const { infoClient } = hyperLiquidApiClients;
    return infoClient.portfolio({ user: address as IHex });
  }

  @backgroundMethod()
  async getPortfolioNetDeposits({
    address,
    startTime,
  }: {
    address: string;
    startTime: number;
  }) {
    const { infoClient } = hyperLiquidApiClients;
    return infoClient.userNonFundingLedgerUpdates({
      user: address as IHex,
      startTime,
    });
  }

  @backgroundMethod()
  async setTradingviewDisplayPriceScale({
    symbol,
    priceScale,
  }: {
    symbol: string;
    priceScale: number;
  }) {
    if (!symbol || priceScale === undefined || priceScale === null) {
      return;
    }
    const priceScaleBN = new BigNumber(priceScale);
    if (
      priceScaleBN.isNaN() ||
      priceScaleBN.isNegative() ||
      !priceScaleBN.isInteger()
    ) {
      return;
    }
    await this.backgroundApi.simpleDb.perp.updateTradingviewDisplayPriceScale({
      symbol,
      priceScale,
    });
  }
}
