import BigNumber from 'bignumber.js';

import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import {
  backgroundClass,
  backgroundMethod,
} from '@onekeyhq/shared/src/background/backgroundDecorators';
import { isKeylessMigrationNetworkSupported } from '@onekeyhq/shared/src/config/keylessMigration';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import { presetNetworksMap } from '@onekeyhq/shared/src/config/presetNetworks';
import { WALLET_TYPE_IMPORTED } from '@onekeyhq/shared/src/consts/dbConsts';
import {
  IMPL_ADA,
  IMPL_APTOS,
  IMPL_DOT,
  IMPL_NEAR,
  IMPL_STELLAR,
  IMPL_SUI,
  IMPL_TON,
  IMPL_ZCASH,
} from '@onekeyhq/shared/src/engine/engineConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import {
  buildKeylessMigrationLogError,
  capLoggedNetworkIds,
} from '@onekeyhq/shared/src/logger/scopes/wallet/scenes/keylessMigration';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import {
  computeApprovedMaxFee,
  migrationFundingKey,
  migrationSelfPay,
  migrationSpendable,
} from '@onekeyhq/shared/src/utils/keylessMigrationFees';
import { getMigrationFeeOrder } from '@onekeyhq/shared/src/utils/keylessMigrationOrder';
import {
  isLocalMigrationSourceId,
  isLocalMigrationSourceWallet,
  resolveMigrationWalletType,
} from '@onekeyhq/shared/src/utils/keylessMigrationUtils';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { promiseAllSettledSlidingWindow } from '@onekeyhq/shared/src/utils/promiseAllSettledSlidingWindow';
import { PROMISE_CONCURRENCY_LIMIT } from '@onekeyhq/shared/src/utils/promiseUtils';
import { isSharedBalanceMarkedToken } from '@onekeyhq/shared/src/utils/sharedBalanceUtils';
import type { IFeeInfoUnit } from '@onekeyhq/shared/types/fee';
import {
  EKeylessMigrationItemStatus,
  EKeylessMigrationPhase,
  type IKeylessMigrationAccountOption,
  type IKeylessMigrationAssetItem,
  type IKeylessMigrationCompleteWalletAddressesResult,
  type IKeylessMigrationFailedScan,
  type IKeylessMigrationFilteredToken,
  type IKeylessMigrationMissingAddressesSummary,
  type IKeylessMigrationNetworkIssue,
  type IKeylessMigrationNetworkOption,
  type IKeylessMigrationPlan,
  type IKeylessMigrationProgress,
  type IKeylessMigrationScanResult,
  type IKeylessMigrationTargetRecipient,
  type IKeylessMigrationWalletMissingAddresses,
  type IKeylessNonDirectHoldingsSummary,
  type IMigrationExecutionRequest,
  type IMigrationNativeReview,
  type IMigrationScanScope,
  KEYLESS_MIGRATION_SUBSIDY_SCENARIO,
} from '@onekeyhq/shared/types/keylessMigration';
import type {
  IAccountToken,
  IFetchAccountTokensResp,
  ITokenData,
  ITokenFiat,
} from '@onekeyhq/shared/types/token';

import { EDBAccountType } from '../../dbs/local/consts';
import {
  INITIAL_KEYLESS_MIGRATION_PROGRESS,
  keylessMigrationProgressAtom,
} from '../../states/jotai/atoms/keyless';
import ServiceBase from '../ServiceBase';

import { readEvmFundingBalance } from './evmSweepConfirmation';
import {
  buildMigrationReview,
  computeNativeMaxSweepAmount,
  computeRequiredEmergencyNativeGasAmount,
  createEmptyNonDirectHoldingsSummary,
  estimateNativeFeeFromUnit,
  extractDefaultFeeInfoUnit,
  flattenChainPlans,
  isUtxoMigrationNetwork,
  nearTokenDeposit,
  prepareMigrationChains,
  readBtcSweepAmounts,
  splNetworkFee,
  suiNetworkFee,
  sumTotalFiatValue,
  summarizeProgressCounts,
  tonTokenDeposit,
} from './keylessMigrationHelpers';
import {
  type IMigrationFeeQuote,
  type IStoredMigrationPlanState,
  beginMigrationBatch,
  captureMigrationSelection,
  getBatchSnapshot,
  migrationLedgerView,
  nativeSelection,
  prepareNativeTransfers,
  sessionFor,
} from './migrationBatch';
import { type INativeSweep, MigrationExecution } from './migrationExecution';
import {
  type IMigrationFeePass,
  type IMigrationPlanInput,
  createFeePass,
  migrationFeeRefresh,
  runMigrationFeeQueue,
} from './migrationFeeQueue';
import {
  getMigrationNativeToken,
  needsFundingRefresh,
  refreshMigrationFunding,
  scanTokenFiat,
} from './migrationFunding';
import { checkNativeScope, nativePreview } from './migrationNativeScope';
import {
  createMigrationHistory,
  resetMigrationQuote,
  reviewNativeAmount,
  snapshotAsset,
  snapshotPlan,
  subsidyExpiration,
} from './migrationSession';
import {
  getPostSweepHold,
  reviewSweepSources,
  verifyRescannedBalance,
} from './migrationSweepChecks';

import type {
  IDBAccount,
  IDBIndexedAccount,
  IDBWallet,
  IDBWalletIdSingleton,
} from '../../dbs/local/types';
import type {
  IAccountDeriveInfo,
  IAccountDeriveTypes,
  ITransferInfo,
} from '../../vaults/types';

type IMissingNetworkDeriveTarget = {
  networkId: string;
  deriveType: IAccountDeriveTypes;
  indexes: Set<number>;
};

type IMigrationTargetParams = Pick<
  IMigrationPlanInput,
  | 'sourceAssets'
  | 'targetWalletId'
  | 'targetIndexedAccountId'
  | 'skipAutoCreateMissingAccounts'
>;

function buildNetworkDeriveKey(
  networkId: string,
  deriveType: IAccountDeriveTypes = 'default',
): string {
  return `${networkId}::${deriveType}`;
}

function addMissingNetworkDeriveIndex(
  map: Map<string, IMissingNetworkDeriveTarget>,
  networkId: string,
  deriveType: IAccountDeriveTypes,
  accountIndex: number,
): void {
  const key = buildNetworkDeriveKey(networkId, deriveType);
  let target = map.get(key);
  if (!target) {
    target = {
      networkId,
      deriveType,
      indexes: new Set<number>(),
    };
    map.set(key, target);
  }
  target.indexes.add(accountIndex);
}

// Only Bitcoin-family vaults with multiple address formats expose a badge.
// A default derivation can have a human-readable label (e.g. Nested SegWit).
function getScanDeriveLabel(
  deriveType: IAccountDeriveTypes,
  label: string | undefined,
  isMergeDeriveNetwork: boolean,
) {
  return isMergeDeriveNetwork &&
    ['BIP44', 'BIP84', 'BIP86'].includes(deriveType)
    ? label?.trim() || undefined
    : undefined;
}

// Keep coverage in the background only. Network IDs alone cannot tell which
// accounts were already checked, including successful scans with zero balance.
type IHoldingsEntry = Pick<
  IScanAccountEntry,
  'networkId' | 'accountId' | 'indexedAccountId' | 'address'
>;

type IStoredMigrationScan = IKeylessMigrationScanResult & {
  entries: Map<
    string,
    | { networkId: string; completed: false }
    | (IHoldingsEntry & { completed: true })
  >;
  filteredByEntry: Map<string, IKeylessMigrationFilteredToken[]>;
};

type IScanAccountEntry = {
  deriveLabel?: string;
  indexedAccountId?: string;
  accountIdHash?: string;
  accountId: string;
  accountName: string;
  dbAccount?: IDBAccount;
  networkId: string;
  networkName: string;
  networkLogoURI?: string;
  address: string;
};

type IScanBalance = { key: string; token: IAccountToken; info: ITokenFiat };

function hasScanValuation({ price, fiatValue }: ITokenFiat) {
  const value = new BigNumber(fiatValue ?? '');
  return Number.isFinite(price) && price > 0 && value.isFinite() && value.gt(0);
}

// Shared interfaces can have different raw units. Only the valuation may
// come from the other interface, never its balance or transfer metadata.
function mergeScanBalance(
  group: string,
  prior: IScanBalance,
  next: IScanBalance,
) {
  if (prior.key === next.key) return prior;
  const [transfer, other] = next.key === group ? [next, prior] : [prior, next];
  if (hasScanValuation(transfer.info) || !hasScanValuation(other.info))
    return transfer;
  const { price, fiatValue } = other.info;
  return { ...transfer, info: { ...transfer.info, price, fiatValue } };
}

// A risk-feed token can also appear in the ordinary or small-balance list
// without a riskLevel. Resolve identity across all three lists first.
function resolveScanBalances(
  entry: IScanAccountEntry,
  resp: IFetchAccountTokensResp,
) {
  // Even a malformed balance response may contain a usable risk list.
  const hasTokenList = Array.isArray(resp?.tokens?.data);
  const candidates = [
    ...(hasTokenList ? resp.tokens.data : []),
    ...(resp?.smallBalanceTokens?.data ?? []),
  ];
  const riskTokens = resp?.riskTokens?.data ?? [];
  // Normalize identity only. Keep the original contract address for metadata
  // lookups and transaction construction, including on case-sensitive chains.
  const isEvm = networkUtils.isEvmNetwork(entry);
  const addressKey = (address: string) =>
    isEvm ? address.toLowerCase() : address;
  const tokenKey = (token: IAccountToken) => addressKey(token.address || '');
  const riskyAddresses = new Set(riskTokens.map(tokenKey));
  const sharedWith = new Map<string, string>();
  for (const token of candidates) {
    const key = tokenKey(token);
    if ((token.riskLevel ?? 0) > 2) riskyAddresses.add(key);
    if (isSharedBalanceMarkedToken(token))
      sharedWith.set(key, addressKey(token.sharedBalanceWith!));
  }

  // Resolve one balance per source before creating any transfer rows. A
  // funded primary wins even without a price. On Arc its address is ''.
  const spendable = new Map<string, IScanBalance>();
  const excluded = new Map<string, IScanBalance>();
  const missing = new Set<string>();
  const groupKey = (key: string) => sharedWith.get(key) ?? key;
  for (const token of candidates) {
    const key = tokenKey(token);
    if (!riskyAddresses.has(key)) missing.add(groupKey(key));
  }
  const collect = (token: IAccountToken, map?: ITokenData['map']) => {
    if (!map) return;
    const key = tokenKey(token);
    const info = scanTokenFiat(token, map) ?? map[key];
    if (!info) return;
    const balance = new BigNumber(info.balanceParsed ?? '');
    if (!balance.isFinite() || balance.isNegative()) return;
    const risky = riskyAddresses.has(key);
    const group = risky ? key : groupKey(key);
    if (!risky) missing.delete(group);
    if (!balance.gt(0)) return;
    const rows = risky ? excluded : spendable;
    const prior = rows.get(group);
    const row = { key, token, info };
    rows.set(group, prior ? mergeScanBalance(group, prior, row) : row);
  };
  for (const token of riskTokens) collect(token, resp.riskTokens.map);
  // Merging maps first can overwrite a valid duplicate with a malformed row.
  for (const token of candidates) {
    collect(token, resp?.tokens?.map);
    collect(token, resp?.smallBalanceTokens?.map);
  }
  let balanceError: string | undefined;
  if (!hasTokenList) balanceError = 'Missing token balance response';
  else if (missing.size) balanceError = 'Token balance unavailable';
  return {
    spendable,
    excluded,
    balanceError,
    // Risk blocks a transfer even when there is no positive balance to display.
    isRiskyAddress: (address: string) =>
      riskyAddresses.has(addressKey(address)),
  };
}

function collectScanTokens(
  sourceWalletId: string,
  entry: IScanAccountEntry,
  resp: IFetchAccountTokensResp,
) {
  const { spendable, excluded, balanceError, isRiskyAddress } =
    resolveScanBalances(entry, resp);
  const display = ({ key, token, info }: IScanBalance) => ({
    id: `${entry.networkId}::${entry.accountId}::${key || 'native'}`,
    networkId: entry.networkId,
    networkName: entry.networkName,
    networkLogoURI: entry.networkLogoURI,
    sourceAccountId: entry.accountId,
    sourceAccountName: entry.accountName,
    sourceDeriveLabel: entry.deriveLabel,
    sourceAddress: entry.address,
    tokenAddress: token.address || '',
    symbol: token.symbol || '',
    name: token.name || token.symbol || '',
    logoURI: token.logoURI,
    balanceParsed: info.balanceParsed,
  });
  const filtered = Array.from(excluded.values(), (row) => ({
    ...display(row),
    fiatValue: row.info.fiatValue || undefined,
  }));
  const assets = Array.from(
    spendable.values(),
    (row): IKeylessMigrationAssetItem => {
      const { token, info } = row;
      const isNative = Boolean(token.isNative || !token.address);
      return {
        ...display(row),
        sourceWalletId,
        sourceIndexedAccountId: entry.indexedAccountId,
        decimals: token.decimals ?? 18,
        balance: info.balance || info.balanceParsed,
        fiatValue: info.fiatValue || '0',
        isNative,
        isNativeMaxSweep: isNative,
        status: EKeylessMigrationItemStatus.Ready,
        payer: 'user',
      };
    },
  );
  return { assets, filtered, balanceError, isRiskyAddress };
}

function scanEntryKey(accountId: string, networkId: string) {
  return `${accountId}::${networkId}`;
}

function isTransferActive(state?: IStoredMigrationPlanState) {
  return Boolean(state?.isExecuting || state?.pauseRequested);
}

function nativeSweepImpl(item: IKeylessMigrationAssetItem) {
  return item.isNative && item.isNativeMaxSweep
    ? networkUtils.getNetworkImpl(item)
    : undefined;
}

function isBtcMaxSweep(item: IKeylessMigrationAssetItem) {
  return item.isNativeMaxSweep && isUtxoMigrationNetwork(item.networkId);
}

function nativeFeeSession(
  state: IStoredMigrationPlanState | undefined,
  session: ReturnType<typeof sessionFor>,
  item: IKeylessMigrationAssetItem,
) {
  // A standalone native review has no retained-token scope. Its subsequent
  // quote refresh still has to verify a previously swept source.
  if (
    state?.nativeScope?.excludedItemIds ||
    (state?.plan.isFeeEstimated &&
      item.isNative &&
      item.isNativeMaxSweep &&
      session.broadcasts.confirmedSweep(item))
  )
    return session;
}

function setNativeQuoteBalance(
  item: IKeylessMigrationAssetItem,
  balance: BigNumber,
) {
  const price = new BigNumber(item.fiatValue).div(item.balanceParsed);
  item.balanceParsed = balance.toFixed();
  item.approvedGrossBalance = item.balanceParsed;
  item.fiatValue =
    price.isFinite() && price.gt(0) ? price.times(balance).toFixed() : '0';
}

function buildMigrationTransferInfo(
  item: IKeylessMigrationAssetItem,
  amount: string,
  address = item.tokenAddress,
): ITransferInfo {
  if (!item.targetAddress) {
    throw new OneKeyLocalError('Missing migration target address');
  }
  return {
    from: item.sourceAddress,
    to: item.targetAddress,
    amount,
    tokenInfo: {
      address,
      symbol: item.symbol,
      name: item.name,
      decimals: item.decimals,
      logoURI: item.logoURI,
      isNative: item.isNative,
    },
  };
}

const SLOW_OPERATION_WARNING_MS = 20_000;
const SCAN_ENTRY_FAIL_LOG_CAP = 8;
const VARIANT_SHARED_PUB_IMPLS = new Set(['cosmos', 'dot']);

const QUOTE_REFRESH_ABORTED_SYMBOL = Symbol('QuoteRefreshAborted');

function createQuoteRefreshAbortedError(): Error {
  const err = new Error('Migration background quote refresh aborted');
  Object.defineProperty(err, QUOTE_REFRESH_ABORTED_SYMBOL, { value: true });
  return err;
}

function isQuoteRefreshAbortedError(error: unknown): boolean {
  return Boolean(
    typeof error === 'object' &&
    error !== null &&
    QUOTE_REFRESH_ABORTED_SYMBOL in error,
  );
}

function isSolanaToken(item: IKeylessMigrationAssetItem) {
  return (
    !item.isNative && networkUtils.isSolanaNetworkByNetworkId(item.networkId)
  );
}

function hasTokenDeposit(item: IKeylessMigrationAssetItem) {
  const impl = networkUtils.getNetworkImpl(item);
  return !item.isNative && (impl === IMPL_NEAR || impl === IMPL_TON);
}

function migrationFeeFiat(amount: string, feeInfo?: IFeeInfoUnit) {
  const fiat = new BigNumber(amount).times(
    feeInfo?.common.nativeTokenPrice ?? 0,
  );
  return fiat.isFinite() && fiat.gt(0) ? fiat.toFixed() : undefined;
}

// The user's approval and the sponsor's fresh quote have different payers.
// Use the quote that will be sent to ServiceSend, never the display estimate.
function migrationSponsorLimit(
  item: IKeylessMigrationAssetItem,
  quote: IMigrationFeeQuote,
) {
  if (quote.item.payer !== 'gasAccount') return undefined;
  const sponsor = quote.gasAccountUiState?.gasAccountQuote;
  const limit = new BigNumber(sponsor?.maxFee ?? '');
  if (
    !sponsor?.quoteId?.trim() ||
    sponsor.quoteId !== quote.item.gasAccountQuote?.quoteId ||
    quote.gasAccountUiState?.selectedPayer !== 'gasAccount' ||
    (subsidyExpiration(quote.item) ?? 0) <= Date.now() ||
    !limit.isFinite() ||
    !limit.gt(0)
  ) {
    item.failureReason = 'subsidy';
    throw new OneKeyLocalError('Invalid migration subsidy quote');
  }
  return limit;
}

async function withSlowOperationWatchdog<T>(
  params: {
    stage: 'batchCreateAccounts' | 'scanFetchTokens' | 'signAndSend';
    networkId?: string;
    planId?: string;
    budget?: { remaining: number };
  },
  fn: () => Promise<T>,
): Promise<T> {
  const startedAt = Date.now();
  const timer = setTimeout(() => {
    if (params.budget) {
      if (params.budget.remaining <= 0) {
        return;
      }
      params.budget.remaining -= 1;
    }
    defaultLogger.wallet.keylessMigration.operationSlowWarning({
      stage: params.stage,
      networkId: params.networkId,
      planId: params.planId,
      elapsedMs: Date.now() - startedAt,
    });
  }, SLOW_OPERATION_WARNING_MS);
  if (typeof timer === 'object' && timer && 'unref' in timer) {
    (timer as { unref?: () => void }).unref?.();
  }
  try {
    return await fn();
  } finally {
    clearTimeout(timer);
  }
}

function resolveDbAccountAddressForNetwork(
  acc: IDBAccount | undefined,
  networkId: string,
): string | undefined {
  if (!acc) return undefined;
  if (acc.type === EDBAccountType.VARIANT) {
    return acc.addresses?.[networkId] || acc.address || undefined;
  }
  return acc.address || undefined;
}

function hasDbAccountAddressForNetwork(
  acc: IDBAccount | undefined,
  networkId: string,
): boolean {
  if (!acc?.id) return false;
  if (acc.type === EDBAccountType.VARIANT) {
    return Boolean(('pub' in acc && acc.pub) || acc.addresses?.[networkId]);
  }
  return Boolean(acc.address || ('xpub' in acc && acc.xpub));
}

function defaultMigrationSourceName(walletId: string) {
  return accountUtils.isKeylessWallet({ walletId })
    ? 'Keyless Wallet'
    : 'Software Wallet';
}

function assertMigrationSource({
  sourceWalletId,
  targetWalletId,
  sourceAssets,
}: {
  sourceWalletId: string;
  targetWalletId?: string;
  sourceAssets?: IKeylessMigrationAssetItem[];
}) {
  if (
    !accountUtils.isKeylessWallet({ walletId: sourceWalletId }) &&
    !isLocalMigrationSourceId(sourceWalletId)
  ) {
    throw new OneKeyLocalError('Source wallet must be a Keyless wallet.');
  }
  if (sourceWalletId === targetWalletId) {
    throw new OneKeyLocalError('Source and target wallets must be different.');
  }
  if (
    sourceAssets?.some(
      (asset) =>
        asset.sourceWalletId !== sourceWalletId ||
        accountUtils.getWalletIdFromAccountId({
          accountId: asset.sourceAccountId,
        }) !== sourceWalletId,
    )
  ) {
    throw new OneKeyLocalError('Assets must belong to the source wallet.');
  }
}

// Validate the full input, including any stale scan passed in by the UI,
// before filtering it for recipient lookup, preview and fee estimation.
function getValidatedMigrationAssets(params: {
  sourceWalletId: string;
  targetWalletId: string;
  sourceAssets: IKeylessMigrationAssetItem[];
}) {
  assertMigrationSource(params);
  return params.sourceAssets.filter((item) =>
    isKeylessMigrationNetworkSupported(item.networkId),
  );
}

function isAllowedMigrationTargetWallet(wallet: IDBWallet): boolean {
  const { id: walletId } = wallet;
  if (
    !walletId ||
    wallet.isTemp ||
    wallet.isMocked ||
    wallet.deprecated ||
    ('hideImmediately' in wallet && wallet.hideImmediately)
  )
    return false;
  if (accountUtils.isKeylessWallet({ walletId })) return false;
  if (accountUtils.isBotWallet({ walletId })) return false;
  if (accountUtils.isOthersWallet({ walletId })) return false;
  return (
    accountUtils.isHdWallet({ walletId }) ||
    accountUtils.isHwWallet({ walletId }) ||
    accountUtils.isQrWallet({ walletId })
  );
}

@backgroundClass()
export default class ServiceKeylessMigration extends ServiceBase {
  constructor({ backgroundApi }: { backgroundApi: any }) {
    super({ backgroundApi });
  }

  private activeScanController: AbortController | null = null;

  private activeScanStopPartial: (() => void) | null = null;

  private lastScanResult: IStoredMigrationScan | null = null;

  private activeFeeEstimate?: IMigrationFeePass;

  private activeQuoteRefresh?: {
    planId: string;
    controller: AbortController;
  };

  private plans = new Map<string, IStoredMigrationPlanState>();
  private readonly migrationHistory = createMigrationHistory();

  private abortQuoteRefresh(planId?: string) {
    if (
      this.activeQuoteRefresh &&
      (!planId || this.activeQuoteRefresh.planId === planId)
    ) {
      this.activeQuoteRefresh.controller.abort();
      this.activeQuoteRefresh = undefined;
    }
  }

  private async getMigrationSourceWallet(walletId: string) {
    const wallet = await this.backgroundApi.serviceAccount.getWallet({
      walletId,
    });
    if (
      !accountUtils.isKeylessWallet({ walletId }) &&
      (wallet?.id !== walletId || !isLocalMigrationSourceWallet(wallet))
    ) {
      throw new OneKeyLocalError('Invalid migration source wallet.');
    }
    return wallet;
  }

  private pruneInactivePlans(keepPlanId?: string) {
    for (const [id, state] of this.plans.entries()) {
      if (!isTransferActive(state) && id !== keepPlanId) {
        state.checkingNative?.controller.abort();
        if (state.preview) this.migrationHistory.keep(state.preview, state);
        this.plans.delete(id);
      }
    }
  }

  private async publishProgress(
    progress: IKeylessMigrationProgress,
  ): Promise<void> {
    if (progress.phase !== EKeylessMigrationPhase.Estimating) {
      this.releaseFeeEstimate();
    }
    await keylessMigrationProgressAtom.set(progress);
  }

  private async publishExecutionProgress(
    state: IStoredMigrationPlanState,
    progress: IKeylessMigrationProgress,
  ): Promise<IKeylessMigrationProgress> {
    const finished =
      progress.phase === EKeylessMigrationPhase.Completed ||
      progress.phase === EKeylessMigrationPhase.Cancelled ||
      progress.phase === EKeylessMigrationPhase.Failed;
    const review = finished ? buildMigrationReview(state) : undefined;
    const snapshot = { ...progress, scanScope: state.plan.scanScope, review };
    await this.publishProgress(snapshot);
    return snapshot;
  }

  @backgroundMethod()
  async resetIdleProgressIfNotExecuting(): Promise<void> {
    const hasExecutingPlan = Array.from(this.plans.values()).some(
      isTransferActive,
    );
    if (hasExecutingPlan) {
      return;
    }
    this.abortQuoteRefresh();
    this.pruneInactivePlans();
    this.migrationHistory.clear();
    await this.publishProgress(INITIAL_KEYLESS_MIGRATION_PROGRESS);
  }

  @backgroundMethod()
  async getEligibleTargetWallets(): Promise<IDBWallet[]> {
    const { wallets } = await this.backgroundApi.serviceAccount.getWallets({
      ignoreEmptySingletonWalletAccounts: true,
    });
    return wallets.filter(isAllowedMigrationTargetWallet);
  }

  private async getIndexedSourceAccounts(
    walletId: string,
    selectedIds?: string[],
  ) {
    const { accounts } =
      await this.backgroundApi.serviceAccount.getIndexedAccountsOfWallet({
        walletId,
      });
    if (!selectedIds?.length) return accounts;
    const selected = new Set(selectedIds);
    return accounts.filter((account) => selected.has(account.id));
  }

  private async getImportedAccounts(
    selectedIds?: string[],
  ): Promise<IDBAccount[]> {
    const { accounts } =
      await this.backgroundApi.serviceAccount.getSingletonAccountsOfWallet({
        walletId: WALLET_TYPE_IMPORTED,
        activeNetworkId: getNetworkIdsMap().onekeyall,
      });
    const selected = selectedIds?.length ? new Set(selectedIds) : undefined;
    return (accounts ?? []).filter(
      (account) =>
        accountUtils.isImportedAccount({ accountId: account.id }) &&
        (!selected || selected.has(account.id)),
    );
  }

  @backgroundMethod()
  async getWalletAccountOptions(params: {
    walletId: string;
  }): Promise<IKeylessMigrationAccountOption[]> {
    const { walletId } = params;
    if (!walletId) return [];

    const accountValueRaw = await this.backgroundApi.simpleDb?.accountValue
      ?.getRawData?.()
      .catch(() => undefined);
    const allByAddress = accountValueRaw?.allByAddress;

    const sumCachedTotalUsd = (
      dbAccounts: Array<{
        address?: string;
        type?: EDBAccountType;
        addresses?: Record<string, string>;
        extraAddresses?: string[];
        xpub?: string;
      }>,
    ): string | undefined => {
      if (!allByAddress || dbAccounts.length === 0) {
        return undefined;
      }
      const seenKeys = new Set<string>();
      let totalUsd = new BigNumber(0);
      let hasAnyCachedEntry = false;
      const accumulateForKey = (keyParams: {
        accountAddress?: string;
        xpub?: string;
      }) => {
        if (!keyParams.accountAddress && !keyParams.xpub) {
          return;
        }
        const key = accountUtils.buildAccountLocalAssetsKey(keyParams);
        if (!key || seenKeys.has(key)) {
          return;
        }
        seenKeys.add(key);
        const entry = allByAddress[key];
        if (!entry?.value) {
          return;
        }
        for (const valStr of Object.values(entry.value)) {
          const valBN = new BigNumber(valStr || '0');
          if (valBN.isFinite() && valBN.gte(0)) {
            hasAnyCachedEntry = true;
            totalUsd = totalUsd.plus(valBN);
          }
        }
      };
      for (const acc of dbAccounts) {
        if (acc.type === EDBAccountType.VARIANT && acc.addresses) {
          for (const addr of Object.values(acc.addresses)) {
            if (addr) {
              accumulateForKey({ accountAddress: addr });
            }
          }
        }
        if (acc.extraAddresses?.length) {
          for (const addr of acc.extraAddresses) {
            if (addr) {
              accumulateForKey({ accountAddress: addr });
            }
          }
        }
        accumulateForKey({
          accountAddress: acc.address || undefined,
          xpub: acc.xpub || undefined,
        });
      }
      return hasAnyCachedEntry ? totalUsd.toFixed() : undefined;
    };

    const hasAddrInfoForApi =
      typeof this.backgroundApi.serviceAccount?.getAccountAddressInfoForApi ===
      'function';
    let enabledNetworkIdsByImplPromise:
      | Promise<Map<string, string[]>>
      | undefined;
    const ensureEnabledNetworksByImpl = () => {
      if (!enabledNetworkIdsByImplPromise) {
        enabledNetworkIdsByImplPromise = (async () => {
          const map = new Map<string, string[]>();
          const enabledNetworks = await this.backgroundApi.serviceAllNetwork
            ?.getEnabledNetworksCompatibleWithWalletId?.({ walletId })
            .catch(() => []);
          for (const net of enabledNetworks ?? []) {
            if (!net?.id || net.isTestnet) {
              // eslint-disable-next-line no-continue
              continue;
            }
            const impl = networkUtils.getNetworkImpl({ networkId: net.id });
            if (!impl) {
              // eslint-disable-next-line no-continue
              continue;
            }
            let list = map.get(impl);
            if (!list) {
              list = [];
              map.set(impl, list);
            }
            list.push(net.id);
          }
          return map;
        })();
      }
      return enabledNetworkIdsByImplPromise;
    };

    const resolveExtraVariantAddresses = async (
      acc: IDBAccount,
    ): Promise<string[] | undefined> => {
      if (
        acc.type !== EDBAccountType.VARIANT ||
        !hasAddrInfoForApi ||
        !acc.impl ||
        !('pub' in acc && acc.pub)
      ) {
        return undefined;
      }
      const byImpl = await ensureEnabledNetworksByImpl();
      const netIds = byImpl.get(acc.impl);
      if (!netIds?.length) {
        return undefined;
      }
      const resolved = await Promise.all(
        netIds.map((networkId) =>
          this.resolveVariantNetworkAddress({ dbAccount: acc, networkId }),
        ),
      );
      return resolved.filter((addr): addr is string => Boolean(addr));
    };

    if (accountUtils.isImportedWallet({ walletId })) {
      const accounts = await this.getImportedAccounts();
      return Promise.all(
        accounts.map(async (acc) => ({
          id: acc.id,
          name: acc.name || 'Account',
          addressPreview: acc.address || undefined,
          existingNetworkCount: acc.address ? 1 : 0,
          cachedTotalFiatValueUsd: sumCachedTotalUsd([
            {
              address: acc.address,
              type: acc.type,
              addresses: 'addresses' in acc ? acc.addresses : undefined,
              extraAddresses: allByAddress
                ? await resolveExtraVariantAddresses(acc)
                : undefined,
              xpub: accountUtils.pickXpubFromDBAccount(acc),
            },
          ]),
          isIndexedAccount: false,
        })),
      );
    }

    const { accounts: indexedAccounts } =
      await this.backgroundApi.serviceAccount.getIndexedAccountsOfWallet({
        walletId,
      });

    const hasDbAccountsFast =
      typeof this.backgroundApi.serviceAccount
        ?.getAccountsInSameIndexedAccountId === 'function';

    const cachedValueByIndexedId = new Map<string, string | undefined>();
    if (allByAddress && hasDbAccountsFast && indexedAccounts?.length) {
      await Promise.all(
        indexedAccounts.map(async (indexedAccount) => {
          try {
            const res =
              await this.backgroundApi.serviceAccount.getAccountsInSameIndexedAccountId(
                { indexedAccountId: indexedAccount.id },
              );
            const dbAccounts = await Promise.all(
              (res?.accounts ?? []).map(async (acc) => ({
                address: acc.address,
                type: acc.type,
                addresses: 'addresses' in acc ? acc.addresses : undefined,
                extraAddresses: await resolveExtraVariantAddresses(acc),
                xpub: accountUtils.pickXpubFromDBAccount(acc),
              })),
            );
            cachedValueByIndexedId.set(
              indexedAccount.id,
              sumCachedTotalUsd(dbAccounts),
            );
          } catch {
            // Non-blocking: omit cached value if local lookup fails.
          }
        }),
      );
    }

    return (indexedAccounts ?? []).map((indexedAccount) => ({
      id: indexedAccount.id,
      idHash: indexedAccount.idHash,
      name: indexedAccount.name || `Account #${indexedAccount.index + 1}`,
      cachedTotalFiatValueUsd: cachedValueByIndexedId.get(indexedAccount.id),
      isIndexedAccount: true,
    }));
  }

  @backgroundMethod()
  async getMigrationProgress(): Promise<IKeylessMigrationProgress> {
    return keylessMigrationProgressAtom.get();
  }

  @backgroundMethod()
  async getMigrationPlan(params: {
    planId: string;
    forPreview?: boolean;
    nativeReviewId?: string;
    signOnly?: boolean;
  }): Promise<IKeylessMigrationPlan | undefined> {
    const state = this.plans.get(params.planId);
    if (!state) return undefined;
    const fullPlan = params.forPreview
      ? (state.preview ?? state.plan)
      : state.plan;
    const plan = params.nativeReviewId
      ? nativePreview(state, params.nativeReviewId)
      : fullPlan;
    if (!plan) return undefined;
    return {
      ...snapshotPlan(plan),
      ...migrationLedgerView(
        state.sessions,
        params.nativeReviewId
          ? plan.signOnly
          : (params.signOnly ??
              state.previewSignOnly ??
              state.execution?.signOnly),
      ),
    };
  }

  @backgroundMethod()
  async rememberMigrationFeeChoices(params: {
    planId: string;
    signOnly: boolean;
    ids: string[];
    checked: boolean;
  }) {
    const state = this.plans.get(params.planId);
    if (!state || isTransferActive(state)) return;
    state.previewSignOnly = params.signOnly;
    const session = sessionFor(state, params.signOnly);
    const ids = new Set(params.ids);
    for (const row of state.plan.items) {
      if (ids.has(row.id) && !session.completed(row))
        session.feeChoices.set(row.id, params.checked);
    }
  }

  @backgroundMethod()
  async selectMigrationItems(params: {
    planId: string;
    nativeConfirmation?: IMigrationExecutionRequest['nativeConfirmation'];
    skipSubsidy?: boolean;
    signOnly?: boolean;
    selectedItemIds: string[];
  }): Promise<void> {
    const state = this.plans.get(params.planId);
    const preview =
      state && params.nativeConfirmation
        ? nativePreview(state, params.nativeConfirmation.reviewId)
        : state?.preview;
    if (!state || isTransferActive(state) || !preview) {
      throw new OneKeyLocalError('Migration preview unavailable');
    }
    this.abortQuoteRefresh(params.planId);
    const selectedItemIds = new Set(params.selectedItemIds);
    const signOnly =
      params.signOnly ??
      state.previewSignOnly ??
      state.execution?.signOnly ??
      false;
    const nativeScope = params.nativeConfirmation
      ? checkNativeScope(state.nativeScope, params.nativeConfirmation, signOnly)
      : undefined;
    const session = signOnly ? state.sessions.simulation : state.sessions.live;
    const chains = preview.chains
      .map((chain) => ({
        ...chain,
        items: chain.items.filter(
          (item) =>
            item.status === EKeylessMigrationItemStatus.Ready &&
            !session.completed(item) &&
            selectedItemIds.has(item.id),
        ),
      }))
      .filter((chain) => chain.items.length > 0);
    const items = flattenChainPlans(chains);
    if (
      !items.length ||
      items.length !== selectedItemIds.size ||
      params.selectedItemIds.length !== selectedItemIds.size
    ) {
      throw new OneKeyLocalError('Invalid migration selection');
    }
    const excludedItemIds = preview.items
      .filter(
        (item) =>
          item.status === EKeylessMigrationItemStatus.Ready &&
          !selectedItemIds.has(item.id),
      )
      .map((item) => item.id);
    state.checkingNative?.controller.abort();
    state.checkingNative = undefined;
    // Discard any old quotes and encoded transactions when selection changes.
    this.plans.set(params.planId, {
      ...state,
      preview: nativeScope ? state.preview : { ...preview, excludedItemIds },
      nativeScope: nativeScope
        ? { ...nativeScope, excludedItemIds }
        : undefined,
      selectedItemIds,
      execution: undefined,
      review: undefined,
      previewSignOnly: signOnly,
      plan: {
        ...preview,
        chains,
        items,
        signOnly,
        excludedItemIds,
        // Self-payment belongs to this batch, not the reusable asset preview.
        skipSubsidy: params.skipSubsidy,
        hasNativeGasItems: items.some((item) => item.isNativeMaxSweep),
        hasNonNativeTokenItems: items.some((item) => !item.isNative),
        totalItemCount: items.length,
        readyItemCount: items.length,
        unsupportedChainCount: 0,
        totalFiatValue: sumTotalFiatValue(items),
        isFeeEstimated: false,
      },
    });
    // Re-selecting assets reuses the plan ID. Clear a previous run's partial
    // results before the new selection can open the fee page.
    if (this.activeFeeEstimate?.planId === params.planId) {
      await this.publishProgress(INITIAL_KEYLESS_MIGRATION_PROGRESS);
    }
  }

  @backgroundMethod()
  async resetMigrationState(): Promise<void> {
    this.cancelScanSync();
    this.lastScanResult = null;
    await this.resetIdleProgressIfNotExecuting();
  }

  private cancelScanSync(): void {
    this.abortQuoteRefresh();
    this.activeScanStopPartial = null;
    if (this.activeScanController) {
      this.activeScanController.abort();
      this.activeScanController = null;
    }
  }

  /**
   * Stops the active scan immediately without waiting for in-flight network
   * requests, returning every chain asset already discovered so far.
   */
  @backgroundMethod()
  async stopScanWithPartialResults(): Promise<void> {
    if (this.activeScanStopPartial) {
      const stop = this.activeScanStopPartial;
      this.activeScanStopPartial = null;
      stop();
    }
  }

  @backgroundMethod()
  async cancelScan(): Promise<void> {
    this.cancelScanSync();
    const current = await keylessMigrationProgressAtom.get();
    if (current.phase === EKeylessMigrationPhase.Scanning) {
      await this.publishProgress({
        ...INITIAL_KEYLESS_MIGRATION_PROGRESS,
        phase: EKeylessMigrationPhase.Idle,
      });
    }
  }

  @backgroundMethod()
  async getScanNetworkOptions(params: {
    sourceWalletId: string;
    sourceIndexedAccountIds?: string[];
  }): Promise<IKeylessMigrationNetworkOption[]> {
    const { sourceWalletId, sourceIndexedAccountIds } = params;
    if (!sourceWalletId) return [];
    assertMigrationSource({ sourceWalletId });

    const [
      compatibleResult,
      enabledNetworks,
      localTokensRaw,
      importedAccounts,
    ] = await Promise.all([
      this.backgroundApi.serviceNetwork
        ?.getChainSelectorNetworksCompatibleWithAccountId?.({
          walletId: sourceWalletId,
          excludeTestNetwork: true,
        })
        .catch(() => undefined),
      this.backgroundApi.serviceAllNetwork
        ?.getEnabledNetworksCompatibleWithWalletId?.({
          walletId: sourceWalletId,
        })
        .catch(() => []),
      this.backgroundApi.simpleDb?.localTokens
        ?.getRawData?.()
        .catch(() => undefined),
      accountUtils.isImportedWallet({ walletId: sourceWalletId })
        ? this.getImportedAccounts(sourceIndexedAccountIds)
        : undefined,
    ]);

    const enabledList = enabledNetworks ?? [];
    const enabledIdSet = new Set(enabledList.map((n) => n.id));
    const mainnetNetworks = (
      compatibleResult?.mainnetItems?.length
        ? compatibleResult.mainnetItems
        : enabledList
    ).filter(
      (net) =>
        net?.id &&
        !net.isTestnet &&
        isKeylessMigrationNetworkSupported(net.id) &&
        (!importedAccounts ||
          importedAccounts.some((account) =>
            accountUtils.isAccountCompatibleWithNetwork({
              account,
              networkId: net.id,
            }),
          )),
    );

    // Build local cached balance hints per network across selected accounts
    // (0 network requests — reads only local DB accounts + simpleDb snapshot).
    const cachedBalanceByNetwork = new Map<string, BigNumber>();
    const hasCachedBalanceSet = new Set<string>();
    if (localTokensRaw) {
      try {
        const targetIndexedAccounts = importedAccounts
          ? []
          : await this.getIndexedSourceAccounts(
              sourceWalletId,
              sourceIndexedAccountIds,
            );

        const recordCachedHint = (paramsHint: {
          networkId: string;
          accountAddress?: string;
          xpub?: string;
        }) => {
          const { networkId, accountAddress, xpub } = paramsHint;
          if (!networkId || (!accountAddress && !xpub)) {
            return;
          }
          const cacheKey = accountUtils.buildAccountLocalAssetsKey({
            networkId,
            accountAddress,
            xpub,
          });
          const valueStr = localTokensRaw.tokenListValue?.[cacheKey];
          const hasAssetsFlag = localTokensRaw.tokenListHasAssets?.[cacheKey];
          const valueBN = new BigNumber(valueStr || '0');
          if (hasAssetsFlag || (valueBN.isFinite() && valueBN.gt(0))) {
            hasCachedBalanceSet.add(networkId);
            if (valueBN.isFinite() && valueBN.gt(0)) {
              const prev =
                cachedBalanceByNetwork.get(networkId) ?? new BigNumber(0);
              cachedBalanceByNetwork.set(networkId, prev.plus(valueBN));
            }
          }
        };

        const hasDbAccountsFast =
          typeof this.backgroundApi.serviceAccount
            ?.getAccountsInSameIndexedAccountId === 'function';

        if (hasDbAccountsFast || importedAccounts) {
          const networkIdsByImpl = new Map<string, string[]>();
          for (const net of mainnetNetworks) {
            const impl = networkUtils.getNetworkImpl({ networkId: net.id });
            if (!impl) {
              // eslint-disable-next-line no-continue
              continue;
            }
            let list = networkIdsByImpl.get(impl);
            if (!list) {
              list = [];
              networkIdsByImpl.set(impl, list);
            }
            list.push(net.id);
          }

          const allAccountDbLists = importedAccounts
            ? [importedAccounts]
            : await Promise.all(
                targetIndexedAccounts.map((indexedAccount) =>
                  this.backgroundApi.serviceAccount
                    .getAccountsInSameIndexedAccountId({
                      indexedAccountId: indexedAccount.id,
                    })
                    .then((res) => res?.accounts ?? [])
                    .catch(() => [] as IDBAccount[]),
                ),
              );

          const variantLookupTasks: Array<{
            dbAccount: IDBAccount;
            networkId: string;
            xpub?: string;
          }> = [];
          for (const dbAccounts of allAccountDbLists) {
            for (const dbAccount of dbAccounts) {
              if (!dbAccount?.impl) {
                // eslint-disable-next-line no-continue
                continue;
              }
              const implNetworkIds = networkIdsByImpl.get(dbAccount.impl);
              if (!implNetworkIds?.length) {
                // eslint-disable-next-line no-continue
                continue;
              }
              const xpub = accountUtils.pickXpubFromDBAccount(dbAccount);
              for (const networkId of implNetworkIds) {
                if (
                  importedAccounts &&
                  !accountUtils.isAccountCompatibleWithNetwork({
                    account: dbAccount,
                    networkId,
                  })
                ) {
                  // eslint-disable-next-line no-continue
                  continue;
                }
                if (dbAccount.type === EDBAccountType.VARIANT) {
                  variantLookupTasks.push({ dbAccount, networkId, xpub });
                } else {
                  recordCachedHint({
                    networkId,
                    accountAddress: dbAccount.address,
                    xpub,
                  });
                }
              }
            }
          }
          if (variantLookupTasks.length > 0) {
            await Promise.all(
              variantLookupTasks.map(async ({ dbAccount, networkId, xpub }) => {
                const accountAddress = await this.resolveVariantNetworkAddress({
                  dbAccount,
                  networkId,
                });
                recordCachedHint({
                  networkId,
                  accountAddress,
                  xpub,
                });
              }),
            );
          }
        } else {
          // Fallback for test environments where getAccountsInSameIndexedAccountId is not mocked.
          const allAccountsRes = await Promise.all(
            targetIndexedAccounts.map((indexedAccount) =>
              this.backgroundApi.serviceAllNetwork?.getAllNetworkAccounts
                ? this.backgroundApi.serviceAllNetwork
                    .getAllNetworkAccounts({
                      accountId: indexedAccount.id,
                      networkId: getNetworkIdsMap().onekeyall,
                      excludeTestNetwork: true,
                      networksEnabledOnly: false,
                    })
                    .catch(() => undefined)
                : this.backgroundApi.serviceAllNetwork
                    ?.getAllNetworkAccountsWithEnabledNetworks?.({
                      accountId: indexedAccount.id,
                      networkId: getNetworkIdsMap().onekeyall,
                      excludeTestNetwork: true,
                    })
                    .catch(() => undefined),
            ),
          );

          for (const accountsRes of allAccountsRes) {
            for (const info of accountsRes?.accountsInfo ?? []) {
              if (!info?.networkId) {
                // eslint-disable-next-line no-continue
                continue;
              }
              const accountAddress =
                info.apiAddress ||
                resolveDbAccountAddressForNetwork(
                  info.dbAccount,
                  info.networkId,
                );
              const xpub = accountUtils.pickXpubFromDBAccount(info.dbAccount);
              recordCachedHint({
                networkId: info.networkId,
                accountAddress,
                xpub,
              });
            }
          }
        }
      } catch {
        // Non-blocking: fall back to default enabled ordering if cache lookup fails.
      }
    }

    const deduped = new Map<string, IKeylessMigrationNetworkOption>();
    for (const network of mainnetNetworks) {
      if (deduped.has(network.id)) {
        // eslint-disable-next-line no-continue
        continue;
      }
      const cachedBN = cachedBalanceByNetwork.get(network.id);
      const hasCachedBalance = hasCachedBalanceSet.has(network.id);
      deduped.set(network.id, {
        id: network.id,
        name: network.name || network.shortname || network.id,
        shortName: network.shortname || network.name || network.id,
        logoURI: network.logoURI,
        enabledByDefault: enabledIdSet.has(network.id) || hasCachedBalance,
        hasCachedBalance,
        cachedFiatValue:
          cachedBN && cachedBN.gt(0) ? cachedBN.toFixed(2) : undefined,
      });
    }

    const cachedOptions: IKeylessMigrationNetworkOption[] = [];
    const enabledOptions: IKeylessMigrationNetworkOption[] = [];
    const otherOptions: IKeylessMigrationNetworkOption[] = [];
    for (const option of deduped.values()) {
      if (option.hasCachedBalance) {
        cachedOptions.push(option);
      } else if (option.enabledByDefault) {
        enabledOptions.push(option);
      } else {
        otherOptions.push(option);
      }
    }
    cachedOptions.sort((a, b) =>
      new BigNumber(b.cachedFiatValue || '0').comparedTo(
        new BigNumber(a.cachedFiatValue || '0'),
      ),
    );
    return [...cachedOptions, ...enabledOptions, ...otherOptions];
  }

  private async getMergeDeriveEntriesForNetwork(networkId: string): Promise<
    | {
        impl: string;
        isUtxo: boolean;
        softwareAccountDisabled?: boolean;
        hardwareAccountEnabled?: boolean;
        qrAccountEnabled?: boolean;
        entries: Array<{
          deriveType: IAccountDeriveTypes;
          deriveInfo: IAccountDeriveInfo;
        }>;
      }
    | undefined
  > {
    if (
      typeof this.backgroundApi.serviceNetwork?.getVaultSettings !== 'function'
    ) {
      return undefined;
    }
    try {
      const settings = await this.backgroundApi.serviceNetwork.getVaultSettings(
        { networkId },
      );
      if (!settings?.impl || !settings.mergeDeriveAssetsEnabled) {
        return undefined;
      }
      const deriveInfoMap =
        typeof this.backgroundApi.serviceNetwork?.getDeriveInfoMapOfNetwork ===
        'function'
          ? await this.backgroundApi.serviceNetwork.getDeriveInfoMapOfNetwork({
              networkId,
            })
          : settings.accountDeriveInfo;
      if (!deriveInfoMap) {
        return undefined;
      }
      const entries: Array<{
        deriveType: IAccountDeriveTypes;
        deriveInfo: IAccountDeriveInfo;
      }> = [];
      for (const [rawType, info] of Object.entries(deriveInfoMap)) {
        if (info?.template) {
          entries.push({
            deriveType: rawType as IAccountDeriveTypes,
            deriveInfo: info,
          });
        }
      }
      if (entries.length === 0) {
        return undefined;
      }
      return {
        impl: settings.impl,
        isUtxo: Boolean(settings.isUtxo),
        softwareAccountDisabled: settings.softwareAccountDisabled,
        hardwareAccountEnabled: settings.hardwareAccountEnabled,
        qrAccountEnabled: settings.qrAccountEnabled,
        entries,
      };
    } catch {
      return undefined;
    }
  }

  /**
   * Batch-derives missing network accounts for the given wallet and
   * (networkId, deriveType -> account indexes) map using a single multi-network
   * flow so password/hardware verification happens at most once.
   */
  private async ensureMissingNetworkAccounts(params: {
    walletId: string;
    role: 'source' | 'target';
    missingByNetwork: Map<string, IMissingNetworkDeriveTarget>;
    showUIProgress?: boolean;
    rethrowOnError?: boolean;
  }): Promise<{
    addedCount: number;
    failedCount: number;
    failedNetworkIds?: string[];
    firstErrorMessage?: string;
  }> {
    const {
      walletId,
      missingByNetwork,
      showUIProgress = false,
      rethrowOnError = false,
    } = params;
    if (missingByNetwork.size === 0) {
      return { addedCount: 0, failedCount: 0 };
    }
    const supportsDerivation =
      accountUtils.isHdWallet({ walletId }) ||
      accountUtils.isHwWallet({ walletId }) ||
      accountUtils.isQrWallet({ walletId });
    if (!supportsDerivation) {
      return { addedCount: 0, failedCount: 0 };
    }
    const batchCreate = this.backgroundApi.serviceBatchCreateAccount;
    if (!batchCreate?.startBatchCreateAccountsFlowForAllNetwork) {
      return { addedCount: 0, failedCount: 0 };
    }

    let compatibleNetworkSet: Set<string> | undefined;
    try {
      if (
        this.backgroundApi.serviceNetwork?.getNetworkIdsCompatibleWithWalletId
      ) {
        const res =
          await this.backgroundApi.serviceNetwork.getNetworkIdsCompatibleWithWalletId(
            { walletId },
          );
        if (res?.networkIdsCompatible?.length) {
          compatibleNetworkSet = new Set(res.networkIdsCompatible);
        }
      }
    } catch {
      // Fall back to attempting all requested networks if compatibility lookup fails.
    }

    const allIndexesSet = new Set<number>();
    const customNetworks: Array<{
      networkId: string;
      deriveType: IAccountDeriveTypes;
      indexes: number[];
    }> = [];
    const sharedImplEntryMap = new Map<
      string,
      {
        networkId: string;
        deriveType: IAccountDeriveTypes;
        indexSet: Set<number>;
      }
    >();

    for (const target of missingByNetwork.values()) {
      const { networkId, deriveType, indexes: indexSet } = target;
      if (compatibleNetworkSet && !compatibleNetworkSet.has(networkId)) {
        // eslint-disable-next-line no-continue
        continue;
      }
      const sortedIndexes = Array.from(indexSet)
        .filter((idx) => Number.isInteger(idx) && idx >= 0)
        .toSorted((a, b) => a - b);
      if (sortedIndexes.length === 0) {
        // eslint-disable-next-line no-continue
        continue;
      }
      for (const idx of sortedIndexes) {
        allIndexesSet.add(idx);
      }
      const impl = networkUtils.getNetworkImpl({ networkId });
      if (impl && VARIANT_SHARED_PUB_IMPLS.has(impl)) {
        const sharedKey = `${impl}::${deriveType}`;
        const existing = sharedImplEntryMap.get(sharedKey);
        if (existing) {
          for (const idx of sortedIndexes) {
            existing.indexSet.add(idx);
          }
        } else {
          sharedImplEntryMap.set(sharedKey, {
            networkId,
            deriveType,
            indexSet: new Set(sortedIndexes),
          });
        }
      } else {
        customNetworks.push({
          networkId,
          deriveType,
          indexes: sortedIndexes,
        });
      }
    }

    for (const sharedEntry of sharedImplEntryMap.values()) {
      customNetworks.push({
        networkId: sharedEntry.networkId,
        deriveType: sharedEntry.deriveType,
        indexes: Array.from(sharedEntry.indexSet).toSorted((a, b) => a - b),
      });
    }

    if (customNetworks.length === 0 || allIndexesSet.size === 0) {
      return { addedCount: 0, failedCount: 0 };
    }

    const allIndexes = Array.from(allIndexesSet);
    const fromIndex = Math.min(...allIndexes);
    const toIndex = Math.max(...allIndexes);
    const excludedIndexes: { [index: number]: true } = {};
    for (let idx = fromIndex; idx <= toIndex; idx += 1) {
      if (!allIndexesSet.has(idx)) {
        excludedIndexes[idx] = true;
      }
    }

    try {
      const res = await withSlowOperationWatchdog(
        { stage: 'batchCreateAccounts' },
        () =>
          batchCreate.startBatchCreateAccountsFlowForAllNetwork({
            walletId,
            fromIndex,
            toIndex,
            excludedIndexes,
            saveToDb: true,
            includingDefaultNetworks: false,
            isAutoCreateMultiNetwork: true,
            showUIProgress,
            customNetworks,
          }),
      );
      const addedCount = res?.addedAccounts?.length ?? 0;
      const failedAccounts = res?.failedAccounts ?? [];
      const failedCount = failedAccounts.length;
      const firstFailed = failedAccounts[0];
      const firstErr = firstFailed?.error;
      let rawErrMsg: string | undefined;
      if (firstErr instanceof Error) {
        rawErrMsg = firstErr.message;
      } else if (typeof firstErr === 'object' && firstErr) {
        const errObj = firstErr as {
          message?: unknown;
          key?: unknown;
          className?: unknown;
        };
        const msg =
          typeof errObj.message === 'string' &&
          errObj.message.trim() &&
          errObj.message !== 'No error message'
            ? errObj.message.trim()
            : undefined;
        const key =
          typeof errObj.key === 'string' && errObj.key.trim()
            ? errObj.key.trim()
            : undefined;
        const cls =
          typeof errObj.className === 'string' && errObj.className.trim()
            ? errObj.className.trim()
            : undefined;
        rawErrMsg = msg ?? key ?? cls;
      }
      const failedNetworkIds = failedAccounts
        .map((f) => f.networkId)
        .filter(Boolean);
      let firstErrorMessage: string | undefined;
      if (failedNetworkIds.length > 0) {
        const previewIds = failedNetworkIds.slice(0, 3).join(', ');
        const moreSuffix =
          failedNetworkIds.length > 3
            ? ` (+${failedNetworkIds.length - 3})`
            : '';
        firstErrorMessage = rawErrMsg
          ? `${previewIds}${moreSuffix}: ${rawErrMsg}`
          : `${previewIds}${moreSuffix}`;
      } else {
        firstErrorMessage = rawErrMsg;
      }
      return {
        addedCount,
        failedCount,
        failedNetworkIds,
        firstErrorMessage: firstErrorMessage || undefined,
      };
    } catch (error) {
      if (rethrowOnError) {
        throw error;
      }
      defaultLogger.wallet.keylessMigration.missingAddressesCreatePartial({
        role: params.role,
        walletType: resolveMigrationWalletType(walletId),
        durationMs: 0,
        addedCount: 0,
        failedCount: customNetworks.length,
        remainingMissingNetworks: capLoggedNetworkIds(
          customNetworks.map((n) => n.networkId),
        ),
        failedNetworks: capLoggedNetworkIds(
          customNetworks.map((n) => n.networkId),
        ),
        ...buildKeylessMigrationLogError(error),
      });
      return {
        addedCount: 0,
        failedCount: customNetworks.length,
        failedNetworkIds: customNetworks.map((n) => n.networkId),
        firstErrorMessage:
          error instanceof Error ? error.message : String(error),
      };
    }
  }

  private async collectWalletMissingNetworks(params: {
    walletId: string;
    role: 'source' | 'target';
    indexedAccountIds?: string[];
    networkIds: string[];
  }): Promise<{
    summary?: IKeylessMigrationWalletMissingAddresses;
    missingByNetwork: Map<string, IMissingNetworkDeriveTarget>;
    filteredOutCount: number;
  }> {
    const { walletId, role, indexedAccountIds, networkIds } = params;
    const missingByNetwork = new Map<string, IMissingNetworkDeriveTarget>();
    const inputUniqueCount = new Set(networkIds.filter(Boolean)).size;
    const supportsDerivation =
      accountUtils.isHdWallet({ walletId }) ||
      accountUtils.isHwWallet({ walletId }) ||
      accountUtils.isQrWallet({ walletId });
    if (!walletId || inputUniqueCount === 0) {
      return {
        missingByNetwork,
        filteredOutCount: 0,
      };
    }

    const [wallet, indexedAccountsRes] = await Promise.all([
      role === 'source' && isLocalMigrationSourceId(walletId)
        ? this.getMigrationSourceWallet(walletId)
        : this.backgroundApi.serviceAccount
            .getWalletSafe({ walletId })
            .catch(() => undefined),
      supportsDerivation
        ? this.backgroundApi.serviceAccount
            .getIndexedAccountsOfWallet({ walletId })
            .catch(() => ({ accounts: [] as IDBIndexedAccount[] }))
        : Promise.resolve({ accounts: [] as IDBIndexedAccount[] }),
    ]);
    const allIndexedAccounts = indexedAccountsRes?.accounts ?? [];

    const selectedIdSet =
      indexedAccountIds && indexedAccountIds.length > 0
        ? new Set(indexedAccountIds)
        : undefined;
    let targetIndexedAccounts = selectedIdSet
      ? allIndexedAccounts.filter((acc) => selectedIdSet.has(acc.id))
      : allIndexedAccounts;
    if (
      role === 'target' &&
      !selectedIdSet &&
      targetIndexedAccounts.length > 1
    ) {
      targetIndexedAccounts = [targetIndexedAccounts[0]];
    }

    // Count the same network/derivation pairs that are checked for creation.
    // Reused EVM addresses cover one pair per network, and BTC can have several.
    let existingAddressCount = 0;
    const existingNetworkIds = new Set<string>();
    const countExistingAddress = (networkId: string) => {
      existingAddressCount += 1;
      existingNetworkIds.add(networkId);
    };
    const uniqueNetworkIds = Array.from(
      new Set(networkIds.filter(isKeylessMigrationNetworkSupported)),
    );
    const importedAccounts = accountUtils.isImportedWallet({ walletId })
      ? await this.getImportedAccounts(indexedAccountIds)
      : undefined;
    const buildWalletSummary = (paramsSummary: {
      missingAccountIds: string[];
      missingNetworkIds: string[];
      missingPairCount: number;
    }): IKeylessMigrationWalletMissingAddresses => {
      const fallbackName =
        role === 'source'
          ? defaultMigrationSourceName(walletId)
          : 'Destination Wallet';
      const singleIndexedAccount =
        targetIndexedAccounts.length === 1
          ? targetIndexedAccounts[0]
          : undefined;
      const singleAccountIndex = singleIndexedAccount
        ? this.resolveIndexedAccountIndex(singleIndexedAccount)
        : undefined;
      const singleAccountName = singleIndexedAccount
        ? singleIndexedAccount.name ||
          (singleAccountIndex !== undefined
            ? `Account #${singleAccountIndex + 1}`
            : undefined)
        : undefined;

      return {
        walletId,
        walletName: wallet?.name || fallbackName,
        role,
        isHwWallet: accountUtils.isHwWallet({ walletId }),
        isQrWallet: accountUtils.isQrWallet({ walletId }),
        indexedAccountIds: paramsSummary.missingAccountIds,
        missingAccountCount: paramsSummary.missingAccountIds.length,
        missingNetworkIds: paramsSummary.missingNetworkIds,
        missingPairCount: paramsSummary.missingPairCount,
        existingAddressCount,
        existingNetworkCount: existingNetworkIds.size,
        selectedAccountCount:
          importedAccounts?.length ?? targetIndexedAccounts.length,
        ...(singleIndexedAccount
          ? {
              targetAccountId: singleIndexedAccount.id,
              accountName: singleAccountName,
              accountIdHash: singleIndexedAccount.idHash,
            }
          : undefined),
      };
    };

    if (!supportsDerivation) {
      // Imported accounts can cover multiple compatible networks but cannot
      // create addresses for any missing ones.
      for (const account of importedAccounts ?? []) {
        for (const networkId of uniqueNetworkIds) {
          if (
            accountUtils.isAccountCompatibleWithNetwork({
              account,
              networkId,
            }) &&
            hasDbAccountAddressForNetwork(account, networkId)
          ) {
            countExistingAddress(networkId);
          }
        }
      }
      return {
        missingByNetwork,
        filteredOutCount: inputUniqueCount,
        summary: buildWalletSummary({
          missingAccountIds: [],
          missingNetworkIds: [],
          missingPairCount: 0,
        }),
      };
    }

    let candidateNetworkIds = uniqueNetworkIds;
    try {
      if (
        this.backgroundApi.serviceNetwork?.getNetworkIdsCompatibleWithWalletId
      ) {
        const res =
          await this.backgroundApi.serviceNetwork.getNetworkIdsCompatibleWithWalletId(
            { walletId },
          );
        if (res?.networkIdsCompatible?.length) {
          const compatibleSet = new Set(res.networkIdsCompatible);
          candidateNetworkIds = uniqueNetworkIds.filter((id) =>
            compatibleSet.has(id),
          );
        }
      }
    } catch {
      // Fall back to checking all requested networks if compatibility lookup fails.
    }

    if (candidateNetworkIds.length === 0) {
      return {
        missingByNetwork,
        filteredOutCount: inputUniqueCount,
        summary: buildWalletSummary({
          missingAccountIds: [],
          missingNetworkIds: [],
          missingPairCount: 0,
        }),
      };
    }

    const missingAccountIdSet = new Set<string>();
    const missingNetworkIdSet = new Set<string>();
    let missingPairCount = 0;
    let filteredOutCount = Math.max(
      0,
      inputUniqueCount - candidateNetworkIds.length,
    );

    const hasDbAccountsFast =
      typeof this.backgroundApi.serviceAccount
        ?.getAccountsInSameIndexedAccountId === 'function';
    const hasVaultSettingsFast =
      typeof this.backgroundApi.serviceNetwork?.getVaultSettings === 'function';
    const hasDeriveInfoFast =
      typeof this.backgroundApi.serviceNetwork?.getDeriveInfoOfNetwork ===
      'function';

    const isHd = accountUtils.isHdWallet({ walletId });
    const isHw = accountUtils.isHwWallet({ walletId });
    const isQr = accountUtils.isQrWallet({ walletId });

    if (hasDbAccountsFast && hasVaultSettingsFast && hasDeriveInfoFast) {
      // Fast O(1) path: resolve per-network derive templates once + read local
      // DB accounts per indexedAccount in parallel, then match by exact HD ID.
      // For `role === 'source'`, networks with `mergeDeriveAssetsEnabled` (e.g.
      // BTC / LTC) expand all valid deriveTypes; `role === 'target'` stays on
      // `'default'` so all source UTXOs consolidate into one target address.
      const [networkTemplateGroups, dbAccountMaps] = await Promise.all([
        Promise.all(
          candidateNetworkIds.map(async (networkId) => {
            try {
              const settings =
                await this.backgroundApi.serviceNetwork.getVaultSettings({
                  networkId,
                });
              if (!settings?.impl) {
                return [];
              }
              if (isHd && settings.softwareAccountDisabled) {
                return [];
              }
              if (isHw && !settings.hardwareAccountEnabled) {
                return [];
              }
              if (isQr && !settings.qrAccountEnabled) {
                return [];
              }
              if (role === 'source' && settings.mergeDeriveAssetsEnabled) {
                const deriveInfoMap =
                  typeof this.backgroundApi.serviceNetwork
                    ?.getDeriveInfoMapOfNetwork === 'function'
                    ? await this.backgroundApi.serviceNetwork.getDeriveInfoMapOfNetwork(
                        { networkId },
                      )
                    : settings.accountDeriveInfo;
                const expanded = Object.entries(deriveInfoMap ?? {})
                  .filter(([, info]) => Boolean(info?.template))
                  .map(([rawType, info]) => ({
                    networkId,
                    deriveType: rawType as IAccountDeriveTypes,
                    impl: settings.impl,
                    isUtxo: Boolean(settings.isUtxo),
                    template: info.template,
                    idSuffix: info.idSuffix,
                  }));
                if (expanded.length > 0) {
                  return expanded;
                }
              }
              const deriveInfo =
                await this.backgroundApi.serviceNetwork.getDeriveInfoOfNetwork({
                  networkId,
                  deriveType: 'default',
                });
              if (!deriveInfo?.template) {
                return [];
              }
              return [
                {
                  networkId,
                  deriveType: 'default' as IAccountDeriveTypes,
                  impl: settings.impl,
                  isUtxo: Boolean(settings.isUtxo),
                  template: deriveInfo.template,
                  idSuffix: deriveInfo.idSuffix,
                },
              ];
            } catch {
              return [];
            }
          }),
        ),
        Promise.all(
          targetIndexedAccounts.map(async (indexedAccount) => {
            try {
              const res =
                await this.backgroundApi.serviceAccount.getAccountsInSameIndexedAccountId(
                  { indexedAccountId: indexedAccount.id },
                );
              const accountMap = new Map<string, IDBAccount>();
              for (const acc of res?.accounts ?? []) {
                if (acc?.id) {
                  accountMap.set(acc.id, acc);
                }
              }
              return { indexedAccount, accountMap };
            } catch {
              return {
                indexedAccount,
                accountMap: new Map<string, IDBAccount>(),
              };
            }
          }),
        ),
      ]);

      const validTemplates = networkTemplateGroups.flat();
      const validNetworkIds = new Set(validTemplates.map((t) => t.networkId));
      filteredOutCount = Math.max(0, inputUniqueCount - validNetworkIds.size);

      for (const { indexedAccount, accountMap } of dbAccountMaps) {
        const accountIndex = this.resolveIndexedAccountIndex(indexedAccount);
        if (accountIndex === undefined) {
          // eslint-disable-next-line no-continue
          continue;
        }
        for (const tpl of validTemplates) {
          const expectedDbAccountId = accountUtils.buildHDAccountId({
            walletId,
            networkImpl: tpl.impl,
            index: accountIndex,
            template: tpl.template,
            idSuffix: tpl.idSuffix,
            isUtxo: tpl.isUtxo,
          });
          const existingAccount = accountMap.get(expectedDbAccountId);
          if (hasDbAccountAddressForNetwork(existingAccount, tpl.networkId)) {
            countExistingAddress(tpl.networkId);
          } else {
            addMissingNetworkDeriveIndex(
              missingByNetwork,
              tpl.networkId,
              tpl.deriveType,
              accountIndex,
            );
            missingAccountIdSet.add(indexedAccount.id);
            missingNetworkIdSet.add(tpl.networkId);
            missingPairCount += 1;
          }
        }
      }
    } else {
      // Fallback path when fast helpers are unavailable (e.g. partial unit-test mocks).
      const deriveTypesByNetwork = new Map<string, IAccountDeriveTypes[]>();
      if (role === 'source') {
        await Promise.all(
          candidateNetworkIds.map(async (networkId) => {
            const mergeInfo =
              await this.getMergeDeriveEntriesForNetwork(networkId);
            if (mergeInfo?.entries.length) {
              deriveTypesByNetwork.set(
                networkId,
                mergeInfo.entries.map((e) => e.deriveType),
              );
            }
          }),
        );
      }

      for (const indexedAccount of targetIndexedAccounts) {
        const accountIndex = this.resolveIndexedAccountIndex(indexedAccount);
        if (accountIndex === undefined) {
          // eslint-disable-next-line no-continue
          continue;
        }
        const existingDeriveKeys = new Set<string>();
        try {
          // eslint-disable-next-line no-await-in-loop
          const accountsRes = this.backgroundApi.serviceAllNetwork
            ?.getAllNetworkAccounts
            ? await this.backgroundApi.serviceAllNetwork.getAllNetworkAccounts({
                accountId: indexedAccount.id,
                networkId: getNetworkIdsMap().onekeyall,
                excludeTestNetwork: true,
                networksEnabledOnly: false,
                includingNotEqualGlobalDeriveTypeAccount: role === 'source',
              })
            : await this.backgroundApi.serviceAllNetwork.getAllNetworkAccountsWithEnabledNetworks(
                {
                  accountId: indexedAccount.id,
                  networkId: getNetworkIdsMap().onekeyall,
                  excludeTestNetwork: true,
                },
              );
          for (const info of accountsRes?.accountsInfo ?? []) {
            const addr =
              info?.apiAddress ||
              resolveDbAccountAddressForNetwork(
                info?.dbAccount,
                info?.networkId,
              );
            if (info?.accountId && info?.networkId && addr) {
              const infoDeriveType = (info.deriveType ??
                'default') as IAccountDeriveTypes;
              existingDeriveKeys.add(
                buildNetworkDeriveKey(info.networkId, infoDeriveType),
              );
            }
          }
        } catch {
          // Continue with direct getNetworkAccount fallback below.
        }

        for (const networkId of candidateNetworkIds) {
          const targetDeriveTypes = deriveTypesByNetwork.get(networkId) ?? [
            'default',
          ];
          for (const deriveType of targetDeriveTypes) {
            const deriveKey = buildNetworkDeriveKey(networkId, deriveType);
            if (existingDeriveKeys.has(deriveKey)) {
              countExistingAddress(networkId);
              // eslint-disable-next-line no-continue
              continue;
            }
            let foundExisting = false;
            try {
              // eslint-disable-next-line no-await-in-loop
              const existing =
                await this.backgroundApi.serviceAccount.getNetworkAccount({
                  accountId: undefined,
                  indexedAccountId: indexedAccount.id,
                  deriveType,
                  networkId,
                });
              if (
                existing?.id &&
                (existing.address ||
                  (existing.type === EDBAccountType.VARIANT &&
                    existing.addresses?.[networkId]))
              ) {
                foundExisting = true;
              }
            } catch {
              // Missing in local DB.
            }
            if (foundExisting) {
              countExistingAddress(networkId);
            } else {
              addMissingNetworkDeriveIndex(
                missingByNetwork,
                networkId,
                deriveType,
                accountIndex,
              );
              missingAccountIdSet.add(indexedAccount.id);
              missingNetworkIdSet.add(networkId);
              missingPairCount += 1;
            }
          }
        }
      }
    }

    return {
      missingByNetwork,
      filteredOutCount,
      summary: buildWalletSummary({
        missingAccountIds: Array.from(missingAccountIdSet),
        missingNetworkIds: Array.from(missingNetworkIdSet),
        missingPairCount,
      }),
    };
  }

  /**
   * Checks local DB for missing network addresses across both the selected
   * source accounts and the target account before starting the asset scan.
   * Performs 0 remote network requests.
   */
  @backgroundMethod()
  async checkMissingMigrationAddresses(params: {
    sourceWalletId: string;
    sourceIndexedAccountIds?: string[];
    targetWalletId: string;
    targetIndexedAccountId?: string;
    networkIds: string[];
  }): Promise<IKeylessMigrationMissingAddressesSummary> {
    const {
      sourceWalletId,
      sourceIndexedAccountIds,
      targetWalletId,
      targetIndexedAccountId,
      networkIds,
    } = params;
    assertMigrationSource({ sourceWalletId, targetWalletId });
    const startedAt = Date.now();
    const usedFastPath =
      typeof this.backgroundApi.serviceAccount
        ?.getAccountsInSameIndexedAccountId === 'function' &&
      typeof this.backgroundApi.serviceNetwork?.getVaultSettings ===
        'function' &&
      typeof this.backgroundApi.serviceNetwork?.getDeriveInfoOfNetwork ===
        'function';
    const [sourceRes, targetRes] = await Promise.all([
      this.collectWalletMissingNetworks({
        walletId: sourceWalletId,
        role: 'source',
        indexedAccountIds: sourceIndexedAccountIds,
        networkIds,
      }),
      this.collectWalletMissingNetworks({
        walletId: targetWalletId,
        role: 'target',
        indexedAccountIds: targetIndexedAccountId
          ? [targetIndexedAccountId]
          : undefined,
        networkIds,
      }),
    ]);

    const totalMissingPairCount =
      (sourceRes.summary?.missingPairCount ?? 0) +
      (targetRes.summary?.missingPairCount ?? 0);

    const uniqueInputCount = new Set(networkIds.filter(Boolean)).size;
    defaultLogger.wallet.keylessMigration.missingAddressesChecked({
      durationMs: Date.now() - startedAt,
      usedFastPath,
      inputNetworkCount: uniqueInputCount,
      filteredOutCount: Math.max(
        sourceRes.filteredOutCount,
        targetRes.filteredOutCount,
      ),
      sourceFilteredOutCount: sourceRes.filteredOutCount,
      targetFilteredOutCount: targetRes.filteredOutCount,
      sourceMissingPairs: sourceRes.summary?.missingPairCount ?? 0,
      sourceMissingNetworks: capLoggedNetworkIds(
        sourceRes.summary?.missingNetworkIds ?? [],
      ),
      targetMissingPairs: targetRes.summary?.missingPairCount ?? 0,
      targetMissingNetworks: capLoggedNetworkIds(
        targetRes.summary?.missingNetworkIds ?? [],
      ),
    });

    return {
      hasMissing: totalMissingPairCount > 0,
      source: sourceRes.summary,
      target: targetRes.summary,
      totalMissingPairCount,
    };
  }

  /**
   * Batch-creates missing network addresses for a single wallet (source or
   * target) with UI progress events enabled and explicit error propagation.
   */
  @backgroundMethod()
  async completeMissingAddressesForWallet(params: {
    walletId: string;
    role: 'source' | 'target';
    indexedAccountIds?: string[];
    networkIds: string[];
  }): Promise<IKeylessMigrationCompleteWalletAddressesResult> {
    const { walletId, role, indexedAccountIds, networkIds } = params;
    if (role === 'source') {
      assertMigrationSource({ sourceWalletId: walletId });
    }
    const walletType = resolveMigrationWalletType(walletId);
    const startedAt = Date.now();
    const before = await this.collectWalletMissingNetworks({
      walletId,
      role,
      indexedAccountIds,
      networkIds,
    });
    if (before.missingByNetwork.size === 0) {
      return {
        walletId,
        addedCount: 0,
        failedCount: 0,
        remainingMissingNetworkIds: [],
      };
    }

    defaultLogger.wallet.keylessMigration.missingAddressesCreateStarted({
      role,
      walletType,
      networkCount:
        before.summary?.missingNetworkIds.length ??
        before.missingByNetwork.size,
      pairCount: before.summary?.missingPairCount ?? 0,
      accountCount: before.summary?.missingAccountCount ?? 0,
    });

    let deriveResult: Awaited<
      ReturnType<ServiceKeylessMigration['ensureMissingNetworkAccounts']>
    >;
    try {
      deriveResult = await this.ensureMissingNetworkAccounts({
        walletId,
        role,
        missingByNetwork: before.missingByNetwork,
        showUIProgress: true,
        rethrowOnError: true,
      });
    } catch (error) {
      defaultLogger.wallet.keylessMigration.missingAddressesCreatePartial({
        role,
        walletType,
        durationMs: Date.now() - startedAt,
        addedCount: 0,
        failedCount: before.summary?.missingPairCount ?? 0,
        remainingMissingNetworks: capLoggedNetworkIds(
          before.summary?.missingNetworkIds ?? [],
        ),
        failedNetworks: capLoggedNetworkIds(
          before.summary?.missingNetworkIds ?? [],
        ),
        ...buildKeylessMigrationLogError(error),
      });
      throw error;
    }

    const after = await this.collectWalletMissingNetworks({
      walletId,
      role,
      indexedAccountIds,
      networkIds,
    });
    const remainingMissingNetworkIds = after.summary?.missingNetworkIds ?? [];
    const failedNetworks = deriveResult.failedNetworkIds ?? [];
    const finishPayload = {
      role,
      walletType,
      durationMs: Date.now() - startedAt,
      addedCount: deriveResult.addedCount,
      failedCount: deriveResult.failedCount,
      remainingMissingNetworks: capLoggedNetworkIds(remainingMissingNetworkIds),
      failedNetworks: capLoggedNetworkIds(failedNetworks),
      ...(deriveResult.firstErrorMessage
        ? buildKeylessMigrationLogError(deriveResult.firstErrorMessage)
        : undefined),
    };
    if (deriveResult.failedCount > 0 || remainingMissingNetworkIds.length > 0) {
      defaultLogger.wallet.keylessMigration.missingAddressesCreatePartial(
        finishPayload,
      );
    } else {
      defaultLogger.wallet.keylessMigration.missingAddressesCreateFinished(
        finishPayload,
      );
    }

    return {
      walletId,
      addedCount: deriveResult.addedCount,
      failedCount: deriveResult.failedCount,
      remainingMissingNetworkIds,
      errorMessage: deriveResult.firstErrorMessage,
    };
  }

  private async resolveVariantNetworkAddress(params: {
    dbAccount: IDBAccount;
    networkId: string;
  }): Promise<string | undefined> {
    const { dbAccount, networkId } = params;
    if (
      typeof this.backgroundApi.serviceAccount?.getAccountAddressInfoForApi ===
        'function' &&
      dbAccount.id
    ) {
      try {
        const info =
          await this.backgroundApi.serviceAccount.getAccountAddressInfoForApi({
            dbAccount,
            accountId: dbAccount.id,
            networkId,
          });
        if (info?.address) {
          return info.address;
        }
      } catch {
        // Fallback to stored addresses map below.
      }
    }
    return resolveDbAccountAddressForNetwork(dbAccount, networkId);
  }

  private resolveIndexedAccountIndex(
    indexedAccount: Pick<IDBIndexedAccount, 'id' | 'index'>,
  ): number | undefined {
    if (
      typeof indexedAccount.index === 'number' &&
      Number.isInteger(indexedAccount.index) &&
      indexedAccount.index >= 0
    ) {
      return indexedAccount.index;
    }
    try {
      const parsed = accountUtils.parseIndexedAccountId({
        indexedAccountId: indexedAccount.id,
      }).index;
      return Number.isInteger(parsed) && parsed >= 0 ? parsed : undefined;
    } catch {
      return undefined;
    }
  }

  /**
   * On-demand chain scan for a migration source, aligned with Home's
   * single-account `fetchAccountTokens` pipeline:
   * - Accounts are scanned strictly one by one (all selected networks for
   *   Account A complete before Account B begins).
   * - Includes both primary `tokens` and `smallBalanceTokens` and resolves
   *   fiat/balance entries by `token.$key` first (matching `ServiceToken`).
   * NEVER invoked automatically on startup, account switch, or home render.
   */
  @backgroundMethod()
  async scanSourceWalletAssets(params: {
    sourceWalletId: string;
    sourceIndexedAccountIds?: string[];
    networkIds?: string[];
    skipAutoCreateMissingAccounts?: boolean;
    mergeWithPreviousScan?: boolean;
    scanMode?: 'remaining' | 'retry';
  }): Promise<IKeylessMigrationScanResult> {
    const {
      sourceWalletId,
      sourceIndexedAccountIds,
      networkIds,
      skipAutoCreateMissingAccounts = false,
      mergeWithPreviousScan = false,
      scanMode,
    } = params;
    assertMigrationSource({ sourceWalletId });
    if (Array.from(this.plans.values()).some(isTransferActive))
      throw new OneKeyLocalError('Migration already in progress');

    this.cancelScanSync();
    const controller = new AbortController();
    this.activeScanController = controller;

    let stopPartialRequested = false;
    let resolveStopPartial: (() => void) | undefined;
    const stopPartialPromise = new Promise<'stopped'>((resolve) => {
      resolveStopPartial = () => resolve('stopped');
    });
    const triggerStopPartial = () => {
      if (stopPartialRequested) return;
      stopPartialRequested = true;
      resolveStopPartial?.();
    };
    this.activeScanStopPartial = triggerStopPartial;

    const assertNotAborted = () => {
      if (controller.signal.aborted) {
        throw new OneKeyLocalError({
          message: 'Keyless asset scan cancelled',
          autoToast: false,
        });
      }
    };

    const scanStartedAt = Date.now();
    let addressLookupFailed = false;
    let scanTotalCount = 0;
    // After a transfer we still need the original coverage, but previously
    // discovered balances must never be added to the new preview.
    const previous =
      (mergeWithPreviousScan || scanMode) &&
      this.lastScanResult?.sourceWalletId === sourceWalletId
        ? this.lastScanResult
        : null;
    const prevScan = mergeWithPreviousScan ? previous : null;
    const entries = new Map(previous?.entries);
    // Read-only exclusions survive incremental checks even when a post-transfer
    // scan must not merge earlier spendable balances.
    const filteredByEntry = new Map(previous?.filteredByEntry);
    const snapshotFiltered = () => Array.from(filteredByEntry.values()).flat();
    const assetsByEntry = new Map<string, IKeylessMigrationAssetItem[]>();
    const failuresByEntry = new Map<string, IKeylessMigrationFailedScan>();
    for (const asset of prevScan?.assets ?? []) {
      const key = scanEntryKey(asset.sourceAccountId, asset.networkId);
      const assets = assetsByEntry.get(key) ?? [];
      assets.push(asset);
      assetsByEntry.set(key, assets);
    }
    for (const failure of previous?.failedScans ?? []) {
      failuresByEntry.set(
        scanEntryKey(failure.accountId, failure.networkId),
        failure,
      );
    }
    const snapshotAssets = () => Array.from(assetsByEntry.values()).flat();
    const progressState = {
      attempted: 0,
      processed: previous?.scannedCount ?? 0,
    };
    // Success is cumulative. Stopping is scoped to work still in this batch.
    const scanProgress = () => ({
      scanScannedCount: progressState.processed - failuresByEntry.size,
      scanTotalCount: entries.size,
      scanPendingCount: scanTotalCount - progressState.attempted,
    });
    const loggedScanErrorKeys = new Set<string>();

    try {
      this.pruneInactivePlans();
      const wallet = await this.getMigrationSourceWallet(sourceWalletId);
      const sourceWalletName =
        wallet?.name || defaultMigrationSourceName(sourceWalletId);
      // An imported account is already a single signing account. Never use
      // its ID as a derivation index or create another network address for it.
      const sourceAccounts = accountUtils.isImportedWallet({
        walletId: sourceWalletId,
      })
        ? await this.getImportedAccounts(sourceIndexedAccountIds)
        : await this.getIndexedSourceAccounts(
            sourceWalletId,
            sourceIndexedAccountIds,
          );

      const selectedNetworkIds =
        networkIds && networkIds.length > 0
          ? Array.from(
              new Set(networkIds.filter(isKeylessMigrationNetworkSupported)),
            )
          : undefined;
      const selectedNetworkIdSet = selectedNetworkIds
        ? new Set(selectedNetworkIds)
        : undefined;

      const networkMetaMap = new Map<
        string,
        { name: string; logoURI?: string }
      >();
      try {
        const allNetworksRes =
          await this.backgroundApi.serviceNetwork?.getAllNetworks?.({
            excludeTestNetwork: true,
            excludeAllNetworkItem: true,
          });
        for (const net of allNetworksRes?.networks ?? []) {
          if (net?.id) {
            networkMetaMap.set(net.id, {
              name: net.name || net.shortname || net.id,
              logoURI: net.logoURI,
            });
          }
        }
      } catch {
        // Non-blocking: fall back to networkId if network catalog lookup fails.
      }

      const accountGroups: IScanAccountEntry[][] = [];

      const entriesByIndexedAccountId = new Map<string, IScanAccountEntry[]>();
      const missingByNetwork = new Map<string, IMissingNetworkDeriveTarget>();
      const pendingDerivePairs: Array<{
        indexedAccount: IDBIndexedAccount;
        accountName: string;
        networkId: string;
        deriveType: IAccountDeriveTypes;
        deriveLabel?: string;
        isMergeDeriveNetwork: boolean;
      }> = [];

      // Preload mergeDeriveAssetsEnabled networks (e.g. BTC / LTC) so source
      // scanning covers every valid deriveType and labels cards clearly.
      const mergeDeriveEntriesByNetworkId = new Map<
        string,
        Array<{
          deriveType: IAccountDeriveTypes;
          deriveInfo: IAccountDeriveInfo;
        }>
      >();
      const preloadMergeNetworkIds = selectedNetworkIds ?? [];
      if (preloadMergeNetworkIds.length > 0) {
        await Promise.all(
          preloadMergeNetworkIds.map(async (networkId) => {
            const mergeInfo =
              await this.getMergeDeriveEntriesForNetwork(networkId);
            if (mergeInfo?.entries.length) {
              mergeDeriveEntriesByNetworkId.set(networkId, mergeInfo.entries);
            }
          }),
        );
      }

      for (const indexedAccount of sourceAccounts) {
        assertNotAborted();
        const accountName = indexedAccount.name || 'Account';
        const seenNetworkDeriveKeysForAccount = new Set<string>();
        const seenAccountKeysForAccount = new Set<string>();
        const entriesForAccount: IScanAccountEntry[] = [];
        entriesByIndexedAccountId.set(indexedAccount.id, entriesForAccount);
        try {
          // eslint-disable-next-line no-await-in-loop
          const accountsResult =
            selectedNetworkIdSet &&
            this.backgroundApi.serviceAllNetwork.getAllNetworkAccounts
              ? await this.backgroundApi.serviceAllNetwork.getAllNetworkAccounts(
                  {
                    accountId: indexedAccount.id,
                    networkId: getNetworkIdsMap().onekeyall,
                    excludeTestNetwork: true,
                    networksEnabledOnly: false,
                    includingNotEqualGlobalDeriveTypeAccount: true,
                  },
                )
              : await this.backgroundApi.serviceAllNetwork.getAllNetworkAccountsWithEnabledNetworks(
                  {
                    accountId: indexedAccount.id,
                    networkId: getNetworkIdsMap().onekeyall,
                    excludeTestNetwork: true,
                    includingNotEqualGlobalDeriveTypeAccount: true,
                  },
                );

          for (const info of accountsResult?.accountsInfo ?? []) {
            if (
              !info?.accountId ||
              !isKeylessMigrationNetworkSupported(info.networkId) ||
              ('impl' in indexedAccount &&
                (info.accountId !== indexedAccount.id ||
                  !accountUtils.isAccountCompatibleWithNetwork({
                    account: indexedAccount,
                    networkId: info.networkId,
                  }))) ||
              (selectedNetworkIdSet &&
                !selectedNetworkIdSet.has(info.networkId))
            ) {
              // eslint-disable-next-line no-continue
              continue;
            }
            const addr =
              info.apiAddress ||
              resolveDbAccountAddressForNetwork(info.dbAccount, info.networkId);
            if (!addr) {
              // eslint-disable-next-line no-continue
              continue;
            }
            const accountKey = `${info.networkId}::${info.accountId}`;
            if (seenAccountKeysForAccount.has(accountKey)) {
              // eslint-disable-next-line no-continue
              continue;
            }
            if (
              !selectedNetworkIdSet &&
              !mergeDeriveEntriesByNetworkId.has(info.networkId)
            ) {
              // eslint-disable-next-line no-await-in-loop
              const mergeInfo = await this.getMergeDeriveEntriesForNetwork(
                info.networkId,
              );
              if (mergeInfo?.entries.length) {
                mergeDeriveEntriesByNetworkId.set(
                  info.networkId,
                  mergeInfo.entries,
                );
              }
            }
            const deriveType = (info.deriveType ??
              'default') as IAccountDeriveTypes;
            const mergeEntries = mergeDeriveEntriesByNetworkId.get(
              info.networkId,
            );
            const isMergeDeriveNetwork = Boolean(mergeEntries?.length);
            const deriveLabel =
              info.deriveInfo?.label ??
              mergeEntries?.find((e) => e.deriveType === deriveType)?.deriveInfo
                .label;
            const meta = networkMetaMap.get(info.networkId);
            seenNetworkDeriveKeysForAccount.add(
              buildNetworkDeriveKey(info.networkId, deriveType),
            );
            seenAccountKeysForAccount.add(accountKey);
            const entry: IScanAccountEntry = {
              indexedAccountId:
                'impl' in indexedAccount ? undefined : indexedAccount.id,
              accountIdHash:
                'impl' in indexedAccount ? undefined : indexedAccount.idHash,
              accountId: info.accountId,
              accountName:
                indexedAccount.name || info.dbAccount?.name || accountName,
              deriveLabel: getScanDeriveLabel(
                deriveType,
                deriveLabel,
                isMergeDeriveNetwork,
              ),
              dbAccount: info.dbAccount,
              networkId: info.networkId,
              networkName: meta?.name || info.networkId,
              networkLogoURI: meta?.logoURI,
              address: addr,
            };
            entriesForAccount.push(entry);
          }

          // If the user explicitly selected networks that do not yet have a
          // cached entry in `accountsInfo`, first try resolving via
          // `getNetworkAccount`; collect genuinely missing ones to batch-create
          // once across all selected accounts.
          if (selectedNetworkIds && !('impl' in indexedAccount)) {
            const accountIndex =
              this.resolveIndexedAccountIndex(indexedAccount);
            for (const targetNetworkId of selectedNetworkIds) {
              const mergeEntries =
                mergeDeriveEntriesByNetworkId.get(targetNetworkId);
              const isMergeDeriveNetwork = Boolean(mergeEntries?.length);
              const targetDeriveItems: Array<{
                deriveType: IAccountDeriveTypes;
                deriveLabel?: string;
              }> = mergeEntries?.length
                ? mergeEntries.map((e) => ({
                    deriveType: e.deriveType,
                    deriveLabel: e.deriveInfo.label,
                  }))
                : [{ deriveType: 'default' }];

              for (const { deriveType, deriveLabel } of targetDeriveItems) {
                const deriveKey = buildNetworkDeriveKey(
                  targetNetworkId,
                  deriveType,
                );
                if (seenNetworkDeriveKeysForAccount.has(deriveKey)) {
                  // eslint-disable-next-line no-continue
                  continue;
                }
                assertNotAborted();
                let foundExisting = false;
                try {
                  // eslint-disable-next-line no-await-in-loop
                  const existing =
                    await this.backgroundApi.serviceAccount.getNetworkAccount({
                      accountId: undefined,
                      indexedAccountId: indexedAccount.id,
                      deriveType,
                      networkId: targetNetworkId,
                    });
                  if (existing?.id && existing?.address) {
                    const accountKey = `${targetNetworkId}::${existing.id}`;
                    seenNetworkDeriveKeysForAccount.add(deriveKey);
                    if (!seenAccountKeysForAccount.has(accountKey)) {
                      const meta = networkMetaMap.get(targetNetworkId);
                      seenAccountKeysForAccount.add(accountKey);
                      entriesForAccount.push({
                        indexedAccountId: indexedAccount.id,
                        accountIdHash: indexedAccount.idHash,
                        accountId: existing.id,
                        accountName:
                          indexedAccount.name || existing.name || accountName,
                        deriveLabel: getScanDeriveLabel(
                          deriveType,
                          deriveLabel,
                          isMergeDeriveNetwork,
                        ),
                        dbAccount: existing,
                        networkId: targetNetworkId,
                        networkName: meta?.name || targetNetworkId,
                        networkLogoURI: meta?.logoURI,
                        address: existing.address,
                      });
                    }
                    foundExisting = true;
                  }
                } catch {
                  // Not yet derived in local DB; queue for batch creation below.
                }
                if (!foundExisting && accountIndex !== undefined) {
                  addMissingNetworkDeriveIndex(
                    missingByNetwork,
                    targetNetworkId,
                    deriveType,
                    accountIndex,
                  );
                  pendingDerivePairs.push({
                    indexedAccount,
                    accountName,
                    networkId: targetNetworkId,
                    deriveType,
                    deriveLabel,
                    isMergeDeriveNetwork,
                  });
                }
              }
            }
          }
        } catch (error) {
          addressLookupFailed = true;
          const logErr = buildKeylessMigrationLogError(error);
          const dedupeKey = `all-networks::${logErr.errorCode ?? logErr.errorName ?? ''}`;
          if (
            !loggedScanErrorKeys.has(dedupeKey) &&
            loggedScanErrorKeys.size < SCAN_ENTRY_FAIL_LOG_CAP
          ) {
            loggedScanErrorKeys.add(dedupeKey);
            defaultLogger.wallet.keylessMigration.scanEntryFailed({
              networkId: 'all-networks',
              durationMs: 0,
              ...logErr,
            });
          }
        }
      }

      if (missingByNetwork.size > 0 && !skipAutoCreateMissingAccounts) {
        assertNotAborted();
        await this.ensureMissingNetworkAccounts({
          walletId: sourceWalletId,
          role: 'source',
          missingByNetwork,
        });
        assertNotAborted();
        for (const pair of pendingDerivePairs) {
          assertNotAborted();
          try {
            // eslint-disable-next-line no-await-in-loop
            const derived =
              await this.backgroundApi.serviceAccount.getNetworkAccount({
                accountId: undefined,
                indexedAccountId: pair.indexedAccount.id,
                deriveType: pair.deriveType,
                networkId: pair.networkId,
              });
            if (derived?.id && derived?.address) {
              const meta = networkMetaMap.get(pair.networkId);
              const list = entriesByIndexedAccountId.get(
                pair.indexedAccount.id,
              );
              const alreadyAdded = list?.some(
                (item) =>
                  item.networkId === pair.networkId &&
                  item.accountId === derived.id,
              );
              if (!alreadyAdded) {
                list?.push({
                  indexedAccountId: pair.indexedAccount.id,
                  accountIdHash: pair.indexedAccount.idHash,
                  accountId: derived.id,
                  accountName:
                    pair.indexedAccount.name ||
                    derived.name ||
                    pair.accountName,
                  deriveLabel: getScanDeriveLabel(
                    pair.deriveType,
                    pair.deriveLabel,
                    pair.isMergeDeriveNetwork,
                  ),
                  dbAccount: derived,
                  networkId: pair.networkId,
                  networkName: meta?.name || pair.networkId,
                  networkLogoURI: meta?.logoURI,
                  address: derived.address,
                });
              }
            }
          } catch {
            // Skip networks that cannot be derived for this account.
          }
        }
      }

      for (const indexedAccount of sourceAccounts) {
        const candidates =
          entriesByIndexedAccountId.get(indexedAccount.id) ?? [];
        // A single network can have successful, failed and unprocessed checks
        // across different accounts or address formats.
        const entriesForAccount = candidates.filter(
          ({ accountId, networkId }) => {
            const key = scanEntryKey(accountId, networkId);
            if (scanMode === 'remaining' && previous) {
              return entries.get(key)?.completed === false;
            }
            if (scanMode === 'retry') return failuresByEntry.has(key);
            if (!entries.has(key)) {
              entries.set(key, { networkId, completed: false });
            }
            return true;
          },
        );
        if (entriesForAccount.length > 0) {
          accountGroups.push(entriesForAccount);
          scanTotalCount += entriesForAccount.length;
        }
      }

      // An address lookup exception must not look like a successful empty scan.
      if (addressLookupFailed && !scanTotalCount) {
        throw new OneKeyLocalError({
          message: 'Migration address lookup failed',
          autoToast: false,
        });
      }
      defaultLogger.wallet.keylessMigration.scanStarted({
        accountCount: sourceAccounts.length,
        selectedNetworkCount: selectedNetworkIds?.length ?? 0,
        totalEntries: scanTotalCount,
        skipAutoCreate: skipAutoCreateMissingAccounts,
      });
      const publishScanProgress = (entry?: IScanAccountEntry) => {
        const items = snapshotAssets();
        return this.publishProgress({
          ...INITIAL_KEYLESS_MIGRATION_PROGRESS,
          phase: EKeylessMigrationPhase.Scanning,
          sourceWalletId,
          ...scanProgress(),
          scanCurrentAccountName: entry?.accountName,
          scanCurrentIndexedAccountId: entry?.indexedAccountId,
          scanCurrentAccountIdHash: entry?.accountIdHash,
          ...(entry && sourceWalletId === WALLET_TYPE_IMPORTED
            ? {
                scanCurrentImportedAddress:
                  entry.dbAccount?.address || entry.address,
              }
            : undefined),
          scanCurrentNetworkId: entry?.networkId,
          scanCurrentNetworkName: entry?.networkName,
          scanCurrentNetworkLogoURI: entry?.networkLogoURI,
          items,
          ...summarizeProgressCounts(items),
        });
      };
      if (!accountGroups.length) await publishScanProgress();

      const scanSlowWatchdogBudget = { remaining: 2 };

      const scanSingleEntry = async (
        entry: IScanAccountEntry,
        pending: Set<IScanAccountEntry>,
      ) => {
        if (controller.signal.aborted || stopPartialRequested) {
          return;
        }
        const entryKey = scanEntryKey(entry.accountId, entry.networkId);
        const entryStartedAt = Date.now();
        try {
          const resp = await withSlowOperationWatchdog(
            {
              stage: 'scanFetchTokens',
              networkId: entry.networkId,
              budget: scanSlowWatchdogBudget,
            },
            () =>
              this.backgroundApi.serviceToken.fetchAccountTokens({
                dbAccount: entry.dbAccount,
                accountId: entry.accountId,
                networkId: entry.networkId,
                indexedAccountId: entry.indexedAccountId,
                expectedAccountAddress: entry.address,
                saveToLocal: false,
                mergeTokens: true,
                flag: 'keyless-migration-scan',
              }),
          );
          if (controller.signal.aborted || stopPartialRequested) {
            return;
          }
          const {
            assets: discoveredAssets,
            filtered,
            balanceError,
            isRiskyAddress,
          } = collectScanTokens(sourceWalletId, entry, resp);
          if (balanceError) {
            // Exclude newly flagged contracts independently of their balance.
            const prior = assetsByEntry.get(entryKey);
            if (prior) {
              assetsByEntry.set(
                entryKey,
                prior.filter((asset) => !isRiskyAddress(asset.tokenAddress)),
              );
            }
            // Merge only confirmed positive balances into the read-only list.
            if (filtered.length) {
              const exclusions = new Map(
                filteredByEntry
                  .get(entryKey)
                  ?.map((token) => [token.id, token]),
              );
              for (const token of filtered) exclusions.set(token.id, token);
              filteredByEntry.set(entryKey, Array.from(exclusions.values()));
            }
            throw new OneKeyLocalError({
              message: balanceError,
              autoToast: false,
            });
          }
          const native = discoveredAssets.find((asset) => asset.isNative);
          if (native) {
            await verifyRescannedBalance(
              this.backgroundApi,
              this.migrationHistory.broadcasts,
              native,
              controller.signal,
            );
            if (controller.signal.aborted || stopPartialRequested) return;
          }
          // Only replace a previous balance after the whole entry succeeds.
          // Stopping or failing a retry keeps the last known assets intact.
          if (discoveredAssets.length) {
            assetsByEntry.set(entryKey, discoveredAssets);
          } else {
            assetsByEntry.delete(entryKey);
          }
          if (filtered.length) {
            filteredByEntry.set(entryKey, filtered);
          } else {
            filteredByEntry.delete(entryKey);
          }
          failuresByEntry.delete(entryKey);
        } catch (error) {
          if (!controller.signal.aborted && !stopPartialRequested) {
            failuresByEntry.set(entryKey, {
              accountId: entry.accountId,
              accountName: entry.accountName,
              networkId: entry.networkId,
              networkName: entry.networkName,
              errorMessage:
                error instanceof Error ? error.message : String(error),
            });
            const logErr = buildKeylessMigrationLogError(error);
            const dedupeKey = `${entry.networkId}::${logErr.errorCode ?? logErr.errorName ?? ''}`;
            if (
              !loggedScanErrorKeys.has(dedupeKey) &&
              loggedScanErrorKeys.size < SCAN_ENTRY_FAIL_LOG_CAP
            ) {
              loggedScanErrorKeys.add(dedupeKey);
              defaultLogger.wallet.keylessMigration.scanEntryFailed({
                networkId: entry.networkId,
                durationMs: Date.now() - entryStartedAt,
                ...logErr,
              });
            }
          }
        } finally {
          if (!controller.signal.aborted && !stopPartialRequested) {
            if (!entries.get(entryKey)?.completed) {
              progressState.processed += 1;
            }
            entries.set(entryKey, {
              networkId: entry.networkId,
              accountId: entry.accountId,
              indexedAccountId: entry.indexedAccountId,
              address: entry.address,
              completed: true,
            });
            progressState.attempted += 1;
            // Keep the title on an outstanding check while other networks finish.
            pending.delete(entry);
            await publishScanProgress(pending.values().next().value ?? entry);
          }
        }
      };

      // Scan accounts strictly one by one (Account A finishes all selected
      // chains before Account B starts), while fanning out networks within the
      // current account via the same sliding-window pool Home uses.
      // Racing against `stopPartialPromise` lets the user stop immediately and
      // keep every chain asset already discovered without waiting for slow RPCs.
      const runAccountGroups = async () => {
        for (const group of accountGroups) {
          if (controller.signal.aborted || stopPartialRequested) {
            break;
          }
          const pending = new Set(group);
          // eslint-disable-next-line no-await-in-loop
          await publishScanProgress(group[0]);

          const factories = group.map(
            (entry) => () => scanSingleEntry(entry, pending),
          );

          // eslint-disable-next-line no-await-in-loop
          await promiseAllSettledSlidingWindow(factories, {
            concurrency: PROMISE_CONCURRENCY_LIMIT,
            continueOnError: true,
          });
          if (controller.signal.aborted || stopPartialRequested) {
            break;
          }
        }
      };

      await Promise.race([runAccountGroups(), stopPartialPromise]);

      assertNotAborted();
      const isPartial =
        stopPartialRequested && progressState.attempted < scanTotalCount;
      const currentNonDirectHoldings = isPartial
        ? createEmptyNonDirectHoldingsSummary()
        : await this.scanNonDirectHoldings({
            // Early stops skip this check. The remaining request omits
            // finished networks, including accounts with no token balance.
            accountEntries:
              scanMode === 'remaining' && previous
                ? Array.from(entries.values()).flatMap((entry) =>
                    entry.completed ? [entry] : [],
                  )
                : accountGroups.flat(),
            isCancelled: () =>
              controller.signal.aborted || stopPartialRequested,
          });

      assertNotAborted();
      const pendingEntries = Array.from(entries.values()).filter(
        (entry) => !entry.completed,
      );
      const finalRemainingNetworkIds = Array.from(
        new Set(pendingEntries.map((entry) => entry.networkId)),
      );
      const finalScanTotalCount = entries.size;
      const finalCompletedScanCount =
        finalScanTotalCount - pendingEntries.length;
      const finalIsPartial = pendingEntries.length > 0;
      const finalAssets = snapshotAssets();
      const filteredRiskyTokens = snapshotFiltered();
      const finalFailedScans = Array.from(failuresByEntry.values());
      let finalNonDirectHoldings = currentNonDirectHoldings;
      if (prevScan) {
        const mergedDefi = BigNumber.max(
          new BigNumber(prevScan.nonDirectHoldings.defiFiatValue || '0'),
          new BigNumber(currentNonDirectHoldings.defiFiatValue || '0'),
        ).toFixed(2);
        const mergedPerps = BigNumber.max(
          new BigNumber(prevScan.nonDirectHoldings.perpsEquityUsd || '0'),
          new BigNumber(currentNonDirectHoldings.perpsEquityUsd || '0'),
        ).toFixed(2);
        const mergedDefiPos = Math.max(
          prevScan.nonDirectHoldings.defiPositionCount,
          currentNonDirectHoldings.defiPositionCount,
        );
        const mergedNft = Math.max(
          prevScan.nonDirectHoldings.nftCount,
          currentNonDirectHoldings.nftCount,
        );
        finalNonDirectHoldings = {
          defiFiatValue: mergedDefi,
          defiPositionCount: mergedDefiPos,
          perpsEquityUsd: mergedPerps,
          nftCount: mergedNft,
          hasAny:
            prevScan.nonDirectHoldings.hasAny ||
            currentNonDirectHoldings.hasAny ||
            new BigNumber(mergedDefi).gt(0) ||
            mergedDefiPos > 0 ||
            new BigNumber(mergedPerps).gt(0) ||
            mergedNft > 0,
        };
      }

      const totalFiatValue = sumTotalFiatValue(finalAssets);
      await this.publishProgress({
        ...INITIAL_KEYLESS_MIGRATION_PROGRESS,
        phase: EKeylessMigrationPhase.Ready,
        sourceWalletId,
        scanScannedCount: finalCompletedScanCount - finalFailedScans.length,
        scanTotalCount: finalScanTotalCount,
        items: finalAssets,
        ...summarizeProgressCounts(finalAssets),
      });
      assertNotAborted();

      const failedNetworkIds = Array.from(
        new Set(finalFailedScans.map((f) => f.networkId)),
      );
      const scanFinishPayload = {
        status: finalIsPartial ? ('partial' as const) : ('completed' as const),
        durationMs: Date.now() - scanStartedAt,
        scannedCount: finalCompletedScanCount,
        scanTotalCount: finalScanTotalCount,
        assetCount: finalAssets.length,
        filteredRiskyCount: filteredRiskyTokens.length,
        failedNetworkIds: capLoggedNetworkIds(failedNetworkIds),
        remainingNetworkIds: capLoggedNetworkIds(finalRemainingNetworkIds),
        hasNonDirectHoldings: finalNonDirectHoldings.hasAny,
      };
      if (finalIsPartial || failedNetworkIds.length > 0) {
        defaultLogger.wallet.keylessMigration.scanFinishedWithIssues(
          scanFinishPayload,
        );
      } else {
        defaultLogger.wallet.keylessMigration.scanFinished(scanFinishPayload);
      }

      const failedNetworks = new Map(
        finalFailedScans.map(({ networkId, networkName }) => [
          networkId,
          networkName,
        ]),
      );
      const remaining = new Set(finalRemainingNetworkIds);
      const networkIssues = Array.from(
        new Set([...failedNetworks.keys(), ...remaining]),
        (networkId) => {
          const meta = networkMetaMap.get(networkId);
          return {
            networkId,
            networkName:
              meta?.name ?? failedNetworks.get(networkId) ?? networkId,
            networkLogoURI: meta?.logoURI,
            failed: failedNetworks.has(networkId),
            remaining: remaining.has(networkId),
          };
        },
      );
      const finalResult: IKeylessMigrationScanResult = {
        sourceWalletId,
        sourceWalletName,
        assets: finalAssets,
        nonDirectHoldings: finalNonDirectHoldings,
        totalFiatValue,
        scannedAt: Date.now(),
        isPartial: finalIsPartial,
        scannedCount: finalCompletedScanCount,
        scanTotalCount: finalScanTotalCount,
        filteredRiskyCount: scanFinishPayload.filteredRiskyCount,
        filteredRiskyTokens,
        failedScans: finalFailedScans,
        remainingNetworkIds: finalRemainingNetworkIds,
        networkIssues,
      };
      this.lastScanResult = { ...finalResult, entries, filteredByEntry };
      return finalResult;
    } catch (error) {
      const isCancelled = controller.signal.aborted;
      const failedNetworkIds = Array.from(
        new Set(Array.from(failuresByEntry.values(), (f) => f.networkId)),
      );
      defaultLogger.wallet.keylessMigration.scanFinishedWithIssues({
        status: isCancelled ? 'cancelled' : 'failed',
        durationMs: Date.now() - scanStartedAt,
        scannedCount: progressState.attempted,
        scanTotalCount,
        assetCount: snapshotAssets().length,
        filteredRiskyCount: snapshotFiltered().length,
        failedNetworkIds: capLoggedNetworkIds(failedNetworkIds),
        remainingNetworkIds: [],
        hasNonDirectHoldings: false,
        ...buildKeylessMigrationLogError(error),
      });
      throw error;
    } finally {
      if (this.activeScanStopPartial === triggerStopPartial) {
        this.activeScanStopPartial = null;
      }
      if (this.activeScanController === controller) {
        this.activeScanController = null;
      }
    }
  }

  private async scanNonDirectHoldings(params: {
    accountEntries: IHoldingsEntry[];
    isCancelled?: () => boolean;
  }): Promise<IKeylessNonDirectHoldingsSummary> {
    const summary = createEmptyNonDirectHoldingsSummary();
    const { accountEntries, isCancelled = () => false } = params;
    if (!accountEntries.length || isCancelled()) {
      return summary;
    }

    // 1. DeFi: prefer live batched DeFi position queries grouped by
    //    (account, address) across DeFi-supported networks; fall back to
    //    local cached total net worth with `onekeyall` when batch API is
    //    unavailable.
    try {
      const networkIdsMap = getNetworkIdsMap();
      const defiSupportedNetworkIds = new Set<string>(
        [
          networkIdsMap.eth,
          networkIdsMap.base,
          networkIdsMap.optimism,
          networkIdsMap.bsc,
          networkIdsMap.polygon,
          networkIdsMap.arbitrum,
          networkIdsMap.avalanche,
          networkIdsMap.sol,
        ].filter(Boolean),
      );
      if (
        typeof this.backgroundApi.serviceDeFi
          ?.fetchAccountDeFiPositionsBatch === 'function'
      ) {
        const defiBatchGroups = new Map<
          string,
          {
            accountId: string;
            indexedAccountId?: string;
            address: string;
            networkIds: Set<string>;
          }
        >();
        for (const entry of accountEntries) {
          if (!defiSupportedNetworkIds.has(entry.networkId) || !entry.address) {
            // eslint-disable-next-line no-continue
            continue;
          }
          const groupKey = `${entry.indexedAccountId || entry.accountId}::${entry.address.toLowerCase()}`;
          let group = defiBatchGroups.get(groupKey);
          if (!group) {
            group = {
              accountId: entry.accountId,
              indexedAccountId: entry.indexedAccountId,
              address: entry.address,
              networkIds: new Set<string>(),
            };
            defiBatchGroups.set(groupKey, group);
          }
          group.networkIds.add(entry.networkId);
        }

        let defiTotal = new BigNumber(0);
        let defiFirstError: unknown;
        const defiTasks = Array.from(defiBatchGroups.values()).map(
          (group) => async () => {
            if (isCancelled()) return;
            try {
              const results =
                await this.backgroundApi.serviceDeFi.fetchAccountDeFiPositionsBatch(
                  {
                    accountId: group.accountId,
                    indexedAccountId: group.indexedAccountId,
                    accountAddress: group.address,
                    networkIds: Array.from(group.networkIds).toSorted(),
                    saveToLocal: false,
                    abortable: false,
                  },
                );
              for (const res of results ?? []) {
                if (!res) {
                  // eslint-disable-next-line no-continue
                  continue;
                }
                const bn = new BigNumber(res.overview?.netWorth ?? 0);
                if (bn.isFinite() && bn.gt(0)) {
                  defiTotal = defiTotal.plus(bn);
                }
                const posCount =
                  res.overview?.positionCount ?? res.protocols?.length ?? 0;
                if (posCount > 0) {
                  summary.defiPositionCount += posCount;
                }
              }
            } catch (error) {
              if (!defiFirstError) {
                defiFirstError = error;
              }
            }
          },
        );
        await promiseAllSettledSlidingWindow(defiTasks, {
          concurrency: PROMISE_CONCURRENCY_LIMIT,
          continueOnError: true,
        });
        summary.defiFiatValue = defiTotal.toFixed(2);
        if (defiFirstError && !isCancelled()) {
          defaultLogger.wallet.keylessMigration.nonDirectHoldingsProbeFailed({
            category: 'defi',
            ...buildKeylessMigrationLogError(defiFirstError),
          });
        }
      } else if (
        typeof this.backgroundApi.serviceDeFi?.getAccountTotalDeFiNetWorth ===
        'function'
      ) {
        const defiAccountIds = new Set<string>();
        for (const entry of accountEntries) {
          const key = entry.indexedAccountId || entry.accountId;
          if (key) {
            defiAccountIds.add(key);
          }
        }
        let defiTotal = new BigNumber(0);
        let defiFirstError: unknown;
        const defiTasks = Array.from(defiAccountIds).map(
          (accountId) => async () => {
            if (isCancelled()) return;
            try {
              const res =
                await this.backgroundApi.serviceDeFi.getAccountTotalDeFiNetWorth(
                  {
                    accountId,
                    networkId: networkIdsMap.onekeyall,
                    targetCurrency: 'usd',
                  },
                );
              if (res?.netWorth) {
                const bn = new BigNumber(res.netWorth || '0');
                if (bn.isFinite() && bn.gt(0)) {
                  defiTotal = defiTotal.plus(bn);
                }
              }
            } catch (error) {
              if (!defiFirstError) {
                defiFirstError = error;
              }
            }
          },
        );
        await promiseAllSettledSlidingWindow(defiTasks, {
          concurrency: PROMISE_CONCURRENCY_LIMIT,
          continueOnError: true,
        });
        summary.defiFiatValue = defiTotal.toFixed(2);
        if (defiFirstError && !isCancelled()) {
          defaultLogger.wallet.keylessMigration.nonDirectHoldingsProbeFailed({
            category: 'defi',
            ...buildKeylessMigrationLogError(defiFirstError),
          });
        }
      }
    } catch (error) {
      if (!isCancelled()) {
        defaultLogger.wallet.keylessMigration.nonDirectHoldingsProbeFailed({
          category: 'defi',
          ...buildKeylessMigrationLogError(error),
        });
      }
    }

    if (isCancelled()) {
      return summary;
    }

    // 2. Hyperliquid Perps: deduplicate EVM addresses across all selected
    //    source accounts with bounded concurrency.
    try {
      const hlService = this.backgroundApi.serviceHyperliquid as unknown as
        | {
            fetchAccountEquity?: (p: {
              address: string;
            }) => Promise<{ accountValue?: string } | string>;
          }
        | undefined;
      if (hlService?.fetchAccountEquity) {
        const fetchEquity = hlService.fetchAccountEquity.bind(hlService);
        const evmAddresses = new Map<string, string>();
        for (const entry of accountEntries) {
          if (entry.networkId.startsWith('evm--') && entry.address) {
            const key = entry.address.toLowerCase();
            if (!evmAddresses.has(key)) {
              evmAddresses.set(key, entry.address);
            }
          }
        }
        let perpsTotal = new BigNumber(0);
        let perpsFirstError: unknown;
        const perpsTasks = Array.from(evmAddresses.values()).map(
          (address) => async () => {
            if (isCancelled()) return;
            try {
              const res = await fetchEquity({ address });
              const val = typeof res === 'string' ? res : res?.accountValue;
              const bn = new BigNumber(val || '0');
              if (bn.isFinite() && bn.gt(0)) {
                perpsTotal = perpsTotal.plus(bn);
              }
            } catch (error) {
              if (!perpsFirstError) {
                perpsFirstError = error;
              }
            }
          },
        );
        await promiseAllSettledSlidingWindow(perpsTasks, {
          concurrency: PROMISE_CONCURRENCY_LIMIT,
          continueOnError: true,
        });
        summary.perpsEquityUsd = perpsTotal.toFixed(2);
        if (perpsFirstError && !isCancelled()) {
          defaultLogger.wallet.keylessMigration.nonDirectHoldingsProbeFailed({
            category: 'perps',
            ...buildKeylessMigrationLogError(perpsFirstError),
          });
        }
      }
    } catch (error) {
      if (!isCancelled()) {
        defaultLogger.wallet.keylessMigration.nonDirectHoldingsProbeFailed({
          category: 'perps',
          ...buildKeylessMigrationLogError(error),
        });
      }
    }

    if (isCancelled()) {
      return summary;
    }

    // 3. NFT: filter selected entries to NFT-enabled networks and cover all
    //    selected source accounts with bounded concurrency.
    try {
      if (
        typeof this.backgroundApi.serviceNFT?.fetchAccountNFTs === 'function'
      ) {
        const enabledNftNetworkIdSet = new Set(
          networkUtils.getEnabledNFTNetworkIds?.() ?? [],
        );
        const nftTargets = new Map<
          string,
          { accountId: string; networkId: string }
        >();
        for (const entry of accountEntries) {
          if (
            enabledNftNetworkIdSet.size > 0 &&
            !enabledNftNetworkIdSet.has(entry.networkId)
          ) {
            // eslint-disable-next-line no-continue
            continue;
          }
          const key = `${entry.accountId}::${entry.networkId}`;
          if (!nftTargets.has(key)) {
            nftTargets.set(key, {
              accountId: entry.accountId,
              networkId: entry.networkId,
            });
          }
        }
        let nftFirstError: unknown;
        const nftTasks = Array.from(nftTargets.values()).map(
          (target) => async () => {
            if (isCancelled()) return;
            try {
              const res = await this.backgroundApi.serviceNFT.fetchAccountNFTs({
                accountId: target.accountId,
                networkId: target.networkId,
                saveToLocal: false,
              });
              if (Array.isArray(res?.data)) {
                summary.nftCount += res.data.length;
              }
            } catch (error) {
              if (!nftFirstError) {
                nftFirstError = error;
              }
            }
          },
        );
        await promiseAllSettledSlidingWindow(nftTasks, {
          concurrency: PROMISE_CONCURRENCY_LIMIT,
          continueOnError: true,
        });
        if (nftFirstError && !isCancelled()) {
          defaultLogger.wallet.keylessMigration.nonDirectHoldingsProbeFailed({
            category: 'nft',
            ...buildKeylessMigrationLogError(nftFirstError),
          });
        }
      }
    } catch (error) {
      if (!isCancelled()) {
        defaultLogger.wallet.keylessMigration.nonDirectHoldingsProbeFailed({
          category: 'nft',
          ...buildKeylessMigrationLogError(error),
        });
      }
    }

    summary.hasAny =
      new BigNumber(summary.defiFiatValue).gt(0) ||
      summary.defiPositionCount > 0 ||
      new BigNumber(summary.perpsEquityUsd).gt(0) ||
      summary.nftCount > 0;

    return summary;
  }

  /**
   * Validates the destination wallet and resolves (or derives) a receiving
   * address for each chain present in `sourceAssets`.
   */
  @backgroundMethod()
  async resolveTargetRecipients(params: IMigrationTargetParams) {
    const { recipients } = await this.resolveMigrationTarget(params);
    return recipients;
  }

  private async resolveMigrationTarget(
    params: IMigrationTargetParams,
    cachedRecipients?: Record<string, IKeylessMigrationTargetRecipient>,
  ) {
    const {
      sourceAssets,
      targetWalletId,
      targetIndexedAccountId,
      skipAutoCreateMissingAccounts = false,
    } = params;

    // The selected wallet may have been hidden since the picker opened.
    const targets = await this.getEligibleTargetWallets();
    const wallet = targets.find((w) => w.id === targetWalletId);
    if (!wallet) throw new OneKeyLocalError('Invalid target wallet');

    // Derive addresses and plan metadata from the same wallet-scoped lookup.
    const isImported = accountUtils.isImportedWallet({
      walletId: targetWalletId,
    });
    const { accounts: indexedAccounts } = isImported
      ? { accounts: [] }
      : await this.backgroundApi.serviceAccount.getIndexedAccountsOfWallet({
          walletId: targetWalletId,
        });
    const account =
      targetIndexedAccountId === undefined
        ? indexedAccounts[0]
        : indexedAccounts.find((a) => a.id === targetIndexedAccountId);
    if (targetIndexedAccountId !== undefined && !account)
      throw new OneKeyLocalError('Invalid target wallet');
    const resolvedIndexedAccountId = account?.id;
    const targetIndex = account
      ? this.resolveIndexedAccountIndex(account)
      : undefined;
    const target = {
      targetWalletName: wallet.name || 'Target Wallet',
      targetIndexedAccountId: resolvedIndexedAccountId,
      targetAccountId: resolvedIndexedAccountId,
      targetAccountName:
        account?.name ||
        (targetIndex !== undefined ? `Account #${targetIndex + 1}` : undefined),
      targetAccountIdHash: account?.idHash,
    };
    if (cachedRecipients) return { target, recipients: cachedRecipients };

    const uniqueNetworkIds = Array.from(
      new Set(
        sourceAssets
          .map((item) => item.networkId)
          .filter(isKeylessMigrationNetworkSupported),
      ),
    );
    const recipients: Record<string, IKeylessMigrationTargetRecipient> = {};

    const targetWalletType = resolveMigrationWalletType(targetWalletId);
    const missingTargetNetworkIds: string[] = [];

    for (const networkId of uniqueNetworkIds) {
      let resolved: IKeylessMigrationTargetRecipient | undefined;
      let resolveErr: unknown;
      try {
        if (!isImported && resolvedIndexedAccountId) {
          // eslint-disable-next-line no-await-in-loop
          const networkAccount =
            await this.backgroundApi.serviceAccount.getNetworkAccount({
              accountId: undefined,
              indexedAccountId: resolvedIndexedAccountId,
              deriveType: 'default',
              networkId,
            });
          if (networkAccount?.address) {
            resolved = {
              networkId,
              accountId: networkAccount.id,
              address: networkAccount.address,
              unsupported: false,
            };
          }
        } else if (isImported) {
          // eslint-disable-next-line no-await-in-loop
          const { accounts } =
            await this.backgroundApi.serviceAccount.getSingletonAccountsOfWallet(
              {
                walletId: targetWalletId as IDBWalletIdSingleton,
                activeNetworkId: networkId,
              },
            );
          const matched = accounts?.[0];
          if (matched?.address) {
            resolved = {
              networkId,
              accountId: matched.id,
              address: matched.address,
              unsupported: false,
            };
          }
        }
      } catch (error) {
        resolveErr = error;
        // Not yet derived in local DB; will attempt batch creation below.
      }
      if (resolved) {
        recipients[networkId] = resolved;
      } else if (!isImported && resolvedIndexedAccountId) {
        missingTargetNetworkIds.push(networkId);
      } else {
        const reason = isImported
          ? 'importedWalletAccountNotFound'
          : 'missingTargetIndexedAccount';
        defaultLogger.wallet.keylessMigration.targetRecipientUnsupported({
          targetWalletType,
          networkId,
          reason,
          ...buildKeylessMigrationLogError(resolveErr),
        });
        recipients[networkId] = {
          networkId,
          unsupported: true,
          unsupportedTargetReason: reason,
        };
      }
    }

    if (
      !isImported &&
      resolvedIndexedAccountId &&
      missingTargetNetworkIds.length > 0 &&
      !skipAutoCreateMissingAccounts
    ) {
      if (targetIndex !== undefined) {
        const missingByNetwork = new Map<string, IMissingNetworkDeriveTarget>();
        for (const networkId of missingTargetNetworkIds) {
          addMissingNetworkDeriveIndex(
            missingByNetwork,
            networkId,
            'default',
            targetIndex,
          );
        }
        await this.ensureMissingNetworkAccounts({
          walletId: targetWalletId,
          role: 'target',
          missingByNetwork,
        });
      }

      for (const networkId of missingTargetNetworkIds) {
        let resolved: IKeylessMigrationTargetRecipient | undefined;
        let retryErr: unknown;
        try {
          // eslint-disable-next-line no-await-in-loop
          const networkAccount =
            await this.backgroundApi.serviceAccount.getNetworkAccount({
              accountId: undefined,
              indexedAccountId: resolvedIndexedAccountId,
              deriveType: 'default',
              networkId,
            });
          if (networkAccount?.address) {
            resolved = {
              networkId,
              accountId: networkAccount.id,
              address: networkAccount.address,
              unsupported: false,
            };
          }
        } catch (error) {
          retryErr = error;
          // Still unavailable after derivation attempt -> unsupported target.
        }
        if (!resolved) {
          defaultLogger.wallet.keylessMigration.targetRecipientUnsupported({
            targetWalletType,
            networkId,
            reason: 'unavailableAfterDerivation',
            ...buildKeylessMigrationLogError(retryErr),
          });
        }
        recipients[networkId] = resolved ?? {
          networkId,
          unsupported: true,
          unsupportedTargetReason: 'unavailableAfterDerivation',
        };
      }
    } else if (missingTargetNetworkIds.length > 0) {
      for (const networkId of missingTargetNetworkIds) {
        defaultLogger.wallet.keylessMigration.targetRecipientUnsupported({
          targetWalletType,
          networkId,
          reason: 'skippedAutoCreateMissingAccounts',
        });
        recipients[networkId] = {
          networkId,
          unsupported: true,
          unsupportedTargetReason: 'skippedAutoCreateMissingAccounts',
        };
      }
    }

    // Only an explicit incompatibility explains a missing address as an
    // unsupported network. This lookup must not change transfer eligibility.
    const unresolved = missingTargetNetworkIds.filter(
      (id) => recipients[id]?.unsupported,
    );
    if (unresolved.length) {
      const compatibility = await this.backgroundApi.serviceNetwork
        ?.getNetworkIdsCompatibleWithWalletId?.({
          walletId: targetWalletId,
          networkIds: unresolved,
        })
        .catch(() => undefined);
      for (const id of compatibility?.networkIdsIncompatible ?? []) {
        if (recipients[id]?.unsupported) {
          recipients[id].unsupportedTargetReason = 'incompatibleNetwork';
        }
      }
    }
    return { target, recipients };
  }

  /**
   * Builds a zero-RPC, zero-fee-estimation asset preview right after scanning
   * (Step 6a -> Step 6b). Only resolves target wallet support locally so the
   * user immediately sees their discovered assets without waiting for fee or
   * subsidy quotes.
   */
  @backgroundMethod()
  async prepareScannedAssetPreview(
    params: IMigrationScanScope & {
      sourceWalletId: string;
      networkIssues?: IKeylessMigrationNetworkIssue[];
      sourceWalletName?: string;
      sourceAccountCount?: number;
      sourceAssets?: IKeylessMigrationAssetItem[];
      targetWalletId: string;
      targetIndexedAccountId?: string;
      nonDirectHoldings?: IKeylessNonDirectHoldingsSummary;
      reusePlanId?: string;
      excludedItemIds?: string[];
    },
  ): Promise<IKeylessMigrationPlan> {
    const {
      sourceWalletId,
      targetWalletId,
      targetIndexedAccountId,
      nonDirectHoldings = this.lastScanResult?.sourceWalletId === sourceWalletId
        ? this.lastScanResult.nonDirectHoldings
        : createEmptyNonDirectHoldingsSummary(),
      skipAutoCreateMissingAccounts = false,
    } = params;
    const sourceAssets = getValidatedMigrationAssets({
      sourceWalletId,
      targetWalletId,
      sourceAssets:
        params.sourceAssets ??
        (this.lastScanResult?.sourceWalletId === sourceWalletId
          ? this.lastScanResult.assets
          : []),
    });
    const sourceWallet = await this.getMigrationSourceWallet(sourceWalletId);

    const { target, recipients } = await this.resolveMigrationTarget({
      sourceAssets,
      targetWalletId,
      targetIndexedAccountId,
      skipAutoCreateMissingAccounts,
    });

    const derivedSourceAccountCount =
      params.sourceAccountCount ??
      (new Set(
        sourceAssets
          .map((a) => a.sourceIndexedAccountId || a.sourceAccountId)
          .filter(Boolean),
      ).size ||
        undefined);

    const { chains: chainPlans } = prepareMigrationChains({
      sourceAssets,
      targetWalletId,
      recipients,
    });
    const allItems = flattenChainPlans(chainPlans);
    const planId = params.reusePlanId || generateUUID();
    const plan: IKeylessMigrationPlan = {
      planId,
      scanScope: params.remainingNetworkIds?.length
        ? {
            networkIds: params.networkIds?.slice(),
            remainingNetworkIds: params.remainingNetworkIds.slice(),
            sourceIndexedAccountIds: params.sourceIndexedAccountIds?.slice(),
            skipAutoCreateMissingAccounts,
          }
        : undefined,
      sourceWalletId,
      sourceWalletName:
        params.sourceWalletName ||
        sourceWallet?.name ||
        defaultMigrationSourceName(sourceWalletId),
      sourceAccountCount: derivedSourceAccountCount,
      targetWalletId,
      ...target,
      chains: chainPlans,
      items: allItems,
      nonDirectHoldings,
      requiresOneKeyIdLoginForSubsidy: false,
      hasNativeGasItems: allItems.some(
        (i) =>
          i.isNativeMaxSweep &&
          i.status !== EKeylessMigrationItemStatus.UnsupportedTarget,
      ),
      hasNonNativeTokenItems: allItems.some(
        (i) =>
          !i.isNative &&
          i.status !== EKeylessMigrationItemStatus.UnsupportedTarget,
      ),
      totalItemCount: allItems.length,
      readyItemCount: allItems.filter(
        (i) => i.status === EKeylessMigrationItemStatus.Ready,
      ).length,
      insufficientGasChainCount: 0,
      unsupportedChainCount: chainPlans.filter((c) => c.unsupportedTarget)
        .length,
      totalFiatValue: sumTotalFiatValue(allItems),
      createdAt: Date.now(),
      isFeeEstimated: false,
      excludedItemIds: params.excludedItemIds,
    };

    const excluded = new Set(params.excludedItemIds);
    this.pruneInactivePlans();
    if (Array.from(this.plans.values()).some(isTransferActive))
      throw new OneKeyLocalError('Migration already in progress');
    this.plans.set(planId, {
      plan,
      preview: plan,
      ...this.migrationHistory.restore(plan),
      networkIssues: params.networkIssues,
      selectedItemIds: excluded.size
        ? new Set(
            allItems
              .filter((item) => !excluded.has(item.id))
              .map((item) => item.id),
          )
        : undefined,
      sourceAssets: sourceAssets.map((a) => ({ ...a })),
      isExecuting: false,
      cancelRequested: false,
    });

    await this.publishProgress({
      ...INITIAL_KEYLESS_MIGRATION_PROGRESS,
      phase: EKeylessMigrationPhase.Ready,
      planId,
      sourceWalletId,
      targetWalletId,
      targetIndexedAccountId,
      items: allItems,
      ...summarizeProgressCounts(allItems),
    });

    return plan;
  }

  private async buildMigrationTransfer(
    item: IKeylessMigrationAssetItem,
    assertCurrent: () => void,
    amount = item.balanceParsed,
    prevNonce?: number,
    feeInfo?: IFeeInfoUnit,
  ) {
    const { networkId, sourceAccountId: accountId } = item;
    const impl = nativeSweepImpl(item);
    const isEvm = networkUtils.isEvmNetwork(item);
    const needsAddress = impl === IMPL_SUI && !item.tokenAddress;
    const settings =
      !isEvm && (!feeInfo || needsAddress)
        ? await this.backgroundApi.serviceNetwork.getVaultSettings({
            networkId,
          })
        : undefined;
    assertCurrent();
    const address = needsAddress
      ? settings?.networkInfo[networkId]?.nativeTokenAddress ||
        settings?.networkInfo.default.nativeTokenAddress
      : item.tokenAddress;
    if (needsAddress && !address)
      throw new OneKeyLocalError('Missing native coin type');
    const info = buildMigrationTransferInfo(
      item,
      amount,
      impl === IMPL_ADA ? '' : address,
    );
    const transfer = { networkId, accountId, transfersInfo: [info] };
    const { serviceSend } = this.backgroundApi;
    const unsignedTx = await serviceSend.buildUnsignedTx({
      ...transfer,
      ...(impl === IMPL_ADA || impl === IMPL_ZCASH || impl === IMPL_SUI
        ? {
            transferPayload: {
              isMaxSend: true,
              amountToSend: amount,
              isNFT: false,
              originalRecipient: info.to,
            },
          }
        : undefined),
      ...(!isEvm && prevNonce !== undefined ? { prevNonce } : undefined),
      ...(feeInfo ? { feeInfo } : undefined),
    });
    if (!unsignedTx.encodedTx)
      throw new OneKeyLocalError('Missing unsigned migration transaction');
    assertCurrent();
    // Sui's Max update rebuilds the transfer and returns before applying fees.
    // Estimate that transaction, then attach the fee budget in a separate update.
    const prepared =
      impl === IMPL_SUI
        ? await serviceSend.updateUnsignedTx({
            networkId,
            accountId,
            unsignedTx,
            nativeAmountInfo: { maxSendAmount: amount },
          })
        : unsignedTx;
    return {
      transfer,
      unsignedTx: prepared,
      nonceRequired: settings?.nonceRequired,
    };
  }

  private async getMigrationFeeAmount(
    item: IKeylessMigrationAssetItem,
    unsignedTx: IUnsignedTxPro,
    feeInfo: IFeeInfoUnit | undefined,
    stage: 'estimate' | 'final' = 'estimate',
  ): Promise<{
    feeNative: string;
    maxSendAmount?: string;
    fixedFeeNative?: string;
  }> {
    if (
      !feeInfo ||
      (networkUtils.isEvmNetwork(item) && !feeInfo.gas && !feeInfo.gasEIP1559)
    ) {
      throw new OneKeyLocalError('Missing migration gas quote');
    }
    if (isBtcMaxSweep(item)) {
      // The vault selects inputs at feeRate. Its updated outputs include
      // rounding and change that the optional server feeValue may omit.
      return readBtcSweepAmounts(item, unsignedTx.encodedTx);
    }
    const impl = networkUtils.getNetworkImpl(item);
    // Passing feeInfo to ServiceSend would overwrite the decoded fee.
    const decode = () =>
      this.backgroundApi.serviceSend.buildDecodedTx({
        accountId: item.sourceAccountId,
        networkId: item.networkId,
        unsignedTx,
      });
    if (stage === 'final' && impl === IMPL_STELLAR) {
      // Rebuilding XDR can refresh both inclusion and Soroban resource fees.
      const fee = new BigNumber((await decode()).totalFeeInNative ?? '');
      if (!fee.isFinite() || !fee.gt(0))
        throw new OneKeyLocalError('Invalid migration fee amount');
      return { feeNative: fee.toFixed() };
    }
    // A sponsor can quote a base fee alone. The final SPL instructions
    // still carry a priority price that must fit the sponsor's limit.
    const inspectSolana =
      !!feeInfo.feeSol || (isSolanaToken(item) && stage === 'final');
    const solana = inspectSolana
      ? await this.backgroundApi.serviceGas.buildEstimateFeeParams({
          accountId: item.sourceAccountId,
          networkId: item.networkId,
          encodedTx: unsignedTx.encodedTx,
        })
      : undefined;
    const baseFeeNative =
      isSolanaToken(item) && inspectSolana
        ? splNetworkFee(feeInfo, solana?.estimateFeeParams, stage === 'final')
        : estimateNativeFeeFromUnit(
            feeInfo,
            unsignedTx.txSize,
            solana?.estimateFeeParams,
          );
    if (item.isNativeMaxSweep && (impl === IMPL_ADA || impl === IMPL_ZCASH)) {
      // Max can leave change (ADA) or use only one pool (ZEC). Read the
      // actual output and fixed fee without overriding them with the quote.
      const decoded = await decode();
      const amount = new BigNumber(decoded.nativeAmount ?? '');
      const fee = new BigNumber(decoded.totalFeeInNative ?? '');
      if (
        !amount.isFinite() ||
        !amount.gt(0) ||
        !fee.isFinite() ||
        fee.isNegative()
      )
        throw new OneKeyLocalError('Invalid native Max transaction');
      return { feeNative: fee.toFixed(), maxSendAmount: amount.toFixed() };
    }
    if (impl === IMPL_SUI) {
      return {
        feeNative: await suiNetworkFee(
          baseFeeNative,
          feeInfo.feeBudget,
          stage === 'final' ? unsignedTx.encodedTx : undefined,
        ),
      };
    }
    let fixed: BigNumber | undefined;
    if (isSolanaToken(item)) {
      // Only an explicit '0' means the recipient already has an ATA.
      const rent = unsignedTx.solanaCreateTokenAccountRent;
      if (rent !== '0') {
        fixed = new BigNumber(rent ?? '');
        if (!fixed.isFinite() || !fixed.gt(0)) {
          item.failureReason = 'quote';
          throw new OneKeyLocalError('Missing token account rent.');
        }
      }
    } else if (!item.isNative && impl === IMPL_NEAR) {
      fixed = await nearTokenDeposit(unsignedTx.encodedTx);
    } else if (!item.isNative && impl === IMPL_TON) {
      fixed = tonTokenDeposit(await decode());
    }
    if (!fixed) return { feeNative: baseFeeNative };
    return {
      feeNative: new BigNumber(baseFeeNative).plus(fixed).toFixed(),
      fixedFeeNative: fixed.toFixed(),
    };
  }

  private async estimateMigrationItem(
    item: IKeylessMigrationAssetItem,
    useSubsidy: boolean,
    assertCurrentEstimate: () => void,
    options?: {
      amount?: string;
      prevNonce?: number;
      refreshNonce?: boolean;
      nonceCache?: Map<string, Promise<number>>;
      nativeSession?: ReturnType<typeof sessionFor>;
      signal?: AbortSignal;
      signOnly?: boolean;
    },
  ): Promise<IMigrationFeeQuote> {
    if (!item.targetAddress) return { item };
    const nativeSession = options?.nativeSession;
    if (nativeSession) {
      if (!item.isNative || !item.isNativeMaxSweep)
        throw new OneKeyLocalError('Invalid native transfer');
      if (
        nativeSession.isUncertain(item) &&
        (await nativeSession.reconcile(item, this.backgroundApi.serviceSend))
      )
        return { item };
      assertCurrentEstimate();
      const balance = await this.readMigrationNativeBalance(item);
      assertCurrentEstimate();
      const held =
        !options.signOnly &&
        (await getPostSweepHold(
          this.backgroundApi,
          nativeSession.broadcasts,
          item,
          balance,
          options.signal,
        ));
      assertCurrentEstimate();
      if (held) {
        Object.assign(item, held);
        throw new OneKeyLocalError('Stale migration native balance');
      }
      const available = options.signOnly
        ? nativeSession.available(item, balance.toFixed())
        : balance;
      setNativeQuoteBalance(item, available);
      if (available.isZero()) {
        item.status = EKeylessMigrationItemStatus.NativeGasReserved;
        item.nativeSkipReason = 'nativeBalanceBelowFee';
        return { item };
      }
    }
    const isEvm = networkUtils.isEvmNetwork({ networkId: item.networkId });
    const { transfer, unsignedTx, nonceRequired } =
      await this.buildMigrationTransfer(
        item,
        assertCurrentEstimate,
        options?.amount,
        options?.prevNonce,
      );
    assertCurrentEstimate();
    // Preview rows may share a nonce lookup, never a quote or a signing nonce.
    // Pre-sign estimates pin their own nonce to the transaction being sent.
    let nonce: number | undefined;
    if (nonceRequired || (useSubsidy && isEvm)) {
      const key = migrationFundingKey(item);
      const pending =
        options?.nonceCache?.get(key) ??
        this.resolveMigrationNonce(
          item,
          options?.prevNonce ?? nativeSession?.lastNonceByGroup.get(key),
          options?.refreshNonce,
        );
      options?.nonceCache?.set(key, pending);
      nonce = nonceRequired
        ? await pending
        : await pending.catch(() => undefined);
      assertCurrentEstimate();
    }
    const subsidyNonce = isEvm ? nonce : undefined;
    const prepared = await this.prepareMigrationTxUpdate(
      item,
      unsignedTx,
      isEvm ? undefined : nonce,
    );
    assertCurrentEstimate();
    const { encodedTx } = prepared.unsignedTx;
    const feeParams = {
      ...transfer,
      accountAddress: item.sourceAddress,
      encodedTx,
    };
    let trySubsidy = useSubsidy;
    // Only an exception warrants a second request. A declined subsidy
    // already includes the self-pay rates in the same response.
    let feeResp: Awaited<
      ReturnType<typeof this.backgroundApi.serviceGas.estimateFee>
    >;
    if (trySubsidy) {
      try {
        feeResp = await this.backgroundApi.serviceGas.estimateFee({
          ...feeParams,
          gasAccountEnabled: true,
          scenario: KEYLESS_MIGRATION_SUBSIDY_SCENARIO,
          ...(subsidyNonce !== undefined
            ? { lockedUserNonce: subsidyNonce }
            : undefined),
        });
        if (
          feeResp?.payer === 'gasAccount' &&
          (!feeResp.gasAccountQuote?.quoteId ||
            // A gas sponsor cannot cover a transfer's attached native value.
            hasTokenDeposit(item) ||
            (isEvm && subsidyNonce === undefined))
        ) {
          throw new OneKeyLocalError('Unbound migration subsidy quote');
        }
      } catch {
        assertCurrentEstimate();
        trySubsidy = false;
        feeResp = await this.backgroundApi.serviceGas.estimateFee({
          ...feeParams,
          gasAccountEnabled: false,
        });
      }
    } else {
      feeResp = await this.backgroundApi.serviceGas.estimateFee({
        ...feeParams,
        gasAccountEnabled: false,
      });
    }
    assertCurrentEstimate();
    const quote =
      trySubsidy && feeResp?.payer === 'gasAccount'
        ? feeResp.gasAccountQuote
        : undefined;
    if (feeResp?.payer === 'gasAccount' && !quote?.quoteId) {
      throw new OneKeyLocalError('Missing migration subsidy quote');
    }
    const feeInfoUnit = extractDefaultFeeInfoUnit(feeResp, {
      sponsored: Boolean(quote),
    });
    if (isSolanaToken(item) && !quote && !feeInfoUnit?.feeSol)
      throw new OneKeyLocalError('Missing migration gas quote');
    // The BTC vault needs the rate to apply the approved fee during selection.
    if (isBtcMaxSweep(item)) {
      const rate = new BigNumber(feeInfoUnit?.feeUTXO?.feeRate ?? '');
      if (!rate.isFinite() || !rate.gt(0))
        throw new OneKeyLocalError('Missing migration fee quote');
    }
    // Use the network's APT precision even if the gas quote reports a different scale.
    if (feeInfoUnit && networkUtils.getNetworkImpl(item) === IMPL_APTOS) {
      feeInfoUnit.common = {
        ...feeInfoUnit.common,
        nativeDecimals: presetNetworksMap.aptos.decimals,
      };
    }
    const pricedTx =
      !isEvm && feeInfoUnit
        ? await this.backgroundApi.serviceSend.updateUnsignedTx({
            ...prepared,
            feeInfo: feeInfoUnit,
          })
        : unsignedTx;
    assertCurrentEstimate();
    const fees = await this.getMigrationFeeAmount(item, pricedTx, feeInfoUnit);
    assertCurrentEstimate();
    const { feeNative, fixedFeeNative } = fees;
    if (fees.maxSendAmount && (nativeSession || options?.amount)) {
      // Exclude change and unselected pools from the approved debit.
      const debit = new BigNumber(fees.maxSendAmount).plus(feeNative);
      if (debit.gt(options?.amount ?? item.balanceParsed))
        throw new OneKeyLocalError(
          'Review the available balance and network fee again.',
        );
      setNativeQuoteBalance(item, debit);
    }
    const execution: IMigrationFeeQuote = {
      item,
      feeInfoUnit,
      lockedUserNonce: nonce,
    };
    if (
      item.isNativeMaxSweep &&
      feeInfoUnit?.feeUTXO &&
      typeof encodedTx === 'object' &&
      'inputs' in encodedTx
    ) {
      execution.utxoMaxGrossAmount = options?.amount ?? item.balanceParsed;
    }
    item.estimatedFeeNative = feeNative;
    item.estimatedFeeSymbol = feeInfoUnit?.common.nativeSymbol;
    item.fixedFeeNative = fixedFeeNative;
    item.feeEstimatedAt = Date.now();
    const feeFiat = migrationFeeFiat(feeNative, feeInfoUnit);
    if (quote) {
      item.sponsoredFee = { native: feeNative, fiat: feeFiat };
      item.payer = 'gasAccount';
      item.gasAccountQuote = quote;
      execution.gasAccountUiState = {
        payer: 'gasAccount',
        selectedPayer: 'gasAccount',
        gasAccountEligible: true,
        gasAccountQuote: quote,
        lockedUserNonce: subsidyNonce,
        idempotencyKey: `gas-account:${quote.quoteId}`,
      };
    } else {
      item.estimatedFeeFiat = feeFiat;
    }
    const approvedCap = computeApprovedMaxFee(item, {
      fixedFeeNative,
      feeDecimals: feeInfoUnit?.common.nativeDecimals,
      nativeTokenPrice: feeInfoUnit?.common.nativeTokenPrice,
    });
    item.approvedMaxFeeNative = approvedCap?.approvedMaxFeeNative;
    item.approvedMaxFeeFiat = approvedCap?.approvedMaxFeeFiat;
    return execution;
  }

  private releaseFeeEstimate() {
    this.activeFeeEstimate?.resume();
    this.activeFeeEstimate = undefined;
  }

  @backgroundMethod()
  async controlMigrationEstimate({
    planId,
    estimateId,
    action,
  }: {
    planId: string;
    estimateId: string;
    action: 'pause' | 'resume' | 'cancel';
  }): Promise<void> {
    const pass = this.activeFeeEstimate;
    if (!pass || pass.planId !== planId || pass.estimateId !== estimateId)
      return;
    if (action === 'pause') pass.pause();
    else if (action === 'resume') pass.resume();
    else if (action === 'cancel')
      await this.publishProgress(INITIAL_KEYLESS_MIGRATION_PROGRESS);
  }

  @backgroundMethod()
  async buildMigrationPlan(
    params: IMigrationPlanInput,
  ): Promise<IKeylessMigrationPlan> {
    return this.runMigrationEstimate(params);
  }

  private async runMigrationEstimate(
    params: IMigrationPlanInput,
    refresh?: ReturnType<typeof migrationFeeRefresh>,
    fundingGroups?: Set<string>,
  ): Promise<IKeylessMigrationPlan> {
    this.abortQuoteRefresh(params.reusePlanId);
    const sourceAssets = getValidatedMigrationAssets(params);
    if (
      this.activeScanController ||
      Array.from(this.plans.values()).some(isTransferActive)
    )
      throw new OneKeyLocalError('Migration already in progress');
    const estimate = createFeePass(params.reusePlanId || generateUUID());
    this.releaseFeeEstimate();
    this.activeFeeEstimate = estimate;
    try {
      return await this.estimateSelectedAssets(
        params,
        sourceAssets,
        estimate,
        refresh,
        fundingGroups,
      );
    } finally {
      if (this.activeFeeEstimate === estimate) this.releaseFeeEstimate();
    }
  }

  private async estimateSelectedAssets(
    params: IMigrationPlanInput,
    sourceAssets: IKeylessMigrationAssetItem[],
    estimate: IMigrationFeePass,
    refresh?: ReturnType<typeof migrationFeeRefresh>,
    fundingGroups?: Set<string>,
  ) {
    const { planId } = estimate;
    const {
      sourceWalletId,
      targetWalletId,
      targetIndexedAccountId,
      nonDirectHoldings = createEmptyNonDirectHoldingsSummary(),
      skipAutoCreateMissingAccounts = false,
    } = params;

    const previousState = params.reusePlanId
      ? this.plans.get(params.reusePlanId)
      : undefined;
    const selectedItemIds = refresh
      ? new Set(previousState?.plan.items.map((item) => item.id))
      : previousState?.selectedItemIds;
    const signOnly = params.signOnly ?? previousState?.previewSignOnly;
    const approvedScope = previousState?.nativeScope?.excludedItemIds
      ? previousState.nativeScope
      : undefined;
    if (approvedScope && approvedScope.signOnly !== signOnly)
      throw new OneKeyLocalError('Migration mode changed');
    const sessions =
      previousState?.sessions ?? this.migrationHistory.freshSessions();
    const session = signOnly ? sessions.simulation : sessions.live;
    // A native review can span multiple scans. Quote the unpriced inventory
    // and keep the ordinary scan intact for Back and token funding.
    const feeAssets =
      approvedScope && previousState
        ? session.nativeAssets(previousState)
        : sourceAssets;
    const selectedAssets = selectedItemIds
      ? feeAssets.filter((item) => selectedItemIds.has(item.id))
      : feeAssets;
    const assertCurrentEstimate = () => {
      if (
        this.activeFeeEstimate !== estimate ||
        this.plans.get(planId) !== previousState ||
        this.activeScanController ||
        isTransferActive(previousState)
      ) {
        throw new OneKeyLocalError({
          message: 'Migration selection changed',
          autoToast: false,
        });
      }
    };
    const publishEstimate = async (
      activeItemIds: string[],
      items: IKeylessMigrationAssetItem[],
    ) => {
      assertCurrentEstimate();
      const { failedCount, skippedCount } = summarizeProgressCounts(items, {
        estimating: true,
      });
      await this.publishProgress({
        ...INITIAL_KEYLESS_MIGRATION_PROGRESS,
        phase: EKeylessMigrationPhase.Estimating,
        planId,
        sourceWalletId,
        targetWalletId,
        targetIndexedAccountId,
        totalCount: refresh?.selected.size ?? selectedAssets.length,
        completedCount: items.length,
        succeededCount: items.length - failedCount - skippedCount,
        failedCount,
        skippedCount,
        activeItemIds,
        currentItemId: activeItemIds[0],
        estimateId: estimate.estimateId,
        items,
      });
      assertCurrentEstimate();
    };
    const sourceWallet = await this.getMigrationSourceWallet(sourceWalletId);
    // Source eligibility is checked before planning. Let the server decide
    // sponsorship for the actual wallet type, including local test sources.
    const skipSubsidy = Boolean(params.skipSubsidy);

    const planBuildStartedAt = Date.now();
    const feeEstimateFailedNetworkSet = new Set<string>();

    const { target, recipients } = await this.resolveMigrationTarget(
      {
        sourceAssets: selectedAssets,
        targetWalletId,
        targetIndexedAccountId,
        skipAutoCreateMissingAccounts,
      },
      refresh?.recipients,
    );

    const derivedSourceAccountCount =
      params.sourceAccountCount ??
      (new Set(
        sourceAssets
          .map((a) => a.sourceIndexedAccountId || a.sourceAccountId)
          .filter(Boolean),
      ).size ||
        undefined);

    const { chains: chainPlans, nativeDecimals } = prepareMigrationChains({
      sourceAssets: feeAssets,
      targetWalletId,
      recipients,
      selectedItemIds,
    });
    const isPrimeLoggedIn = skipSubsidy
      ? false
      : await this.backgroundApi.servicePrime.isLoggedIn().catch(() => false);
    const allItems = flattenChainPlans(chainPlans);
    const queue = getMigrationFeeOrder(
      refresh ? refresh.prepareQueue(allItems) : allItems,
    );
    const nonceCache = new Map<string, Promise<number>>();
    const feeDecimals = await runMigrationFeeQueue({
      queue,
      pass: estimate,
      quote: (item) =>
        this.estimateMigrationItem(
          item,
          !skipSubsidy && isPrimeLoggedIn,
          assertCurrentEstimate,
          {
            nonceCache,
            nativeSession: nativeFeeSession(previousState, session, item),
            signOnly,
          },
        ),
      assertCurrentEstimate,
      publishEstimate,
    });

    // Refresh only the selected sources that cannot cover this new batch.
    // The first quote uses the scan. A manual top-up targets its source even
    // if prices have since fallen enough to make the old balance sufficient.
    const fundingTargets = chainPlans.filter((chain) => {
      if (approvedScope) return false;
      if (fundingGroups) return fundingGroups.has(chain.groupKey);
      if (
        !previousState?.hasPriorEstimate &&
        !session.history.size &&
        !session.fundingDebit(chain.items[0])
      )
        return false;
      if (refresh && !chain.items.some((item) => refresh.selected.has(item.id)))
        return false;
      return needsFundingRefresh(chain, session);
    });
    const settled = fundingTargets.length
      ? await refreshMigrationFunding({
          api: this.backgroundApi,
          chains: fundingTargets,
          sourceAssets,
          live: sessions.live,
          check: assertCurrentEstimate,
        })
      : undefined;
    assertCurrentEstimate();

    // Fee requests finish out of order. Resolve group-level decisions once in
    // execution order, with every token's fee and subsidy outcome available.
    let requiresOneKeyIdLoginForSubsidy = false;
    for (const chain of chainPlans) {
      if (chain.unsupportedTarget) {
        // eslint-disable-next-line no-continue
        continue;
      }
      let decimals = nativeDecimals.get(chain.groupKey);
      let reserveNativeGas = false;
      let totalSelfPay = new BigNumber(0);
      const selfPaidTokens: IKeylessMigrationAssetItem[] = [];
      for (const item of chain.items) {
        if (item.status === EKeylessMigrationItemStatus.FeeEstimateFailed) {
          feeEstimateFailedNetworkSet.add(item.networkId);
          if (!item.isNative) reserveNativeGas = true;
          // eslint-disable-next-line no-continue
          continue;
        }
        decimals ??= feeDecimals.get(item.id);
        chain.nativeSymbol ||= item.estimatedFeeSymbol ?? '';
        if (item.payer === 'gasAccount' || item.usesTronEnergySubsidy) {
          chain.usesSubsidy = true;
        } else if (!item.isNative) {
          totalSelfPay = totalSelfPay.plus(item.estimatedFeeNative ?? '0');
          selfPaidTokens.push(item);
        }
      }
      if (
        (decimals === undefined || !chain.nativeSymbol) &&
        typeof this.backgroundApi.serviceNetwork?.getNetwork === 'function'
      ) {
        try {
          // eslint-disable-next-line no-await-in-loop
          const network = await this.backgroundApi.serviceNetwork.getNetwork({
            networkId: chain.networkId,
          });
          decimals ??= network?.decimals;
          chain.nativeSymbol ||= network?.symbol ?? '';
        } catch {
          // Non-blocking: fall back to defaults below.
        }
      }
      if (chain.items.length) {
        // Simulated fees never reach the chain. A fresh, settled live balance
        // already includes real debits; pending ones remain reserved.
        if (approvedScope) {
          chain.nativeBalance = chain.items[0].balanceParsed;
        } else if (signOnly || !settled?.has(chain.groupKey)) {
          chain.nativeBalance = session
            .available(chain.items[0], chain.nativeBalance)
            .toFixed();
        }
        const native = chain.items.find((row) => row.isNative);
        if (
          native &&
          new BigNumber(native.balanceParsed).gt(chain.nativeBalance)
        ) {
          native.fiatValue = new BigNumber(native.fiatValue)
            .div(native.balanceParsed)
            .times(chain.nativeBalance)
            .toFixed();
          native.balanceParsed = chain.nativeBalance;
        }
      }
      chain.estimatedTotalGasNative = totalSelfPay.toFixed();
      if (
        selfPaidTokens.length &&
        new BigNumber(chain.nativeBalance || '0').lt(totalSelfPay)
      ) {
        chain.insufficientGas = true;
        reserveNativeGas = true;
        if (!isPrimeLoggedIn) {
          requiresOneKeyIdLoginForSubsidy = true;
        }
        chain.requiredEmergencyNativeGasAmount =
          computeRequiredEmergencyNativeGasAmount({
            estimatedTotalGasNative: chain.estimatedTotalGasNative,
            currentNativeBalance: chain.nativeBalance,
            decimals: decimals ?? 8,
          });
        for (const token of selfPaidTokens) {
          if (
            new BigNumber(chain.nativeBalance).lt(
              token.estimatedFeeNative ?? '0',
            )
          ) {
            token.status = EKeylessMigrationItemStatus.InsufficientGas;
          }
          token.requiredEmergencyNativeGasAmount =
            chain.requiredEmergencyNativeGasAmount;
        }
      }
      for (const item of chain.items) {
        if (item.status !== EKeylessMigrationItemStatus.FeeEstimateFailed) {
          item.estimatedFeeSymbol ||= chain.nativeSymbol;
        }
        if (
          (reserveNativeGas || !migrationSpendable(item)) &&
          item.isNativeMaxSweep &&
          item.status === EKeylessMigrationItemStatus.Ready
        ) {
          item.status = EKeylessMigrationItemStatus.NativeGasReserved;
          if (!migrationSpendable(item))
            item.nativeSkipReason = 'nativeBalanceBelowFee';
        }
      }
    }
    await publishEstimate([], queue.map(snapshotAsset));
    const plan: IKeylessMigrationPlan = {
      planId,
      scanScope: previousState?.plan.scanScope,
      sourceWalletId,
      sourceWalletName:
        params.sourceWalletName ||
        sourceWallet?.name ||
        defaultMigrationSourceName(sourceWalletId),
      sourceAccountCount: derivedSourceAccountCount,
      targetWalletId,
      ...target,
      chains: chainPlans,
      items: allItems,
      nonDirectHoldings,
      requiresOneKeyIdLoginForSubsidy,
      hasNativeGasItems: allItems.some(
        (i) =>
          i.isNativeMaxSweep && i.status === EKeylessMigrationItemStatus.Ready,
      ),
      hasNonNativeTokenItems: allItems.some(
        (i) =>
          !i.isNative &&
          i.status !== EKeylessMigrationItemStatus.UnsupportedTarget,
      ),
      totalItemCount: allItems.length,
      readyItemCount: allItems.filter(
        (i) => i.status === EKeylessMigrationItemStatus.Ready,
      ).length,
      insufficientGasChainCount: chainPlans.filter((c) => c.insufficientGas)
        .length,
      unsupportedChainCount: chainPlans.filter((c) => c.unsupportedTarget)
        .length,
      totalFiatValue: sumTotalFiatValue(allItems),
      createdAt: Date.now(),
      feeEstimatedAt: Date.now(),
      isFeeEstimated: true,
      ...migrationLedgerView(sessions, signOnly),
      skipSubsidy,
    };

    await estimate.wait();
    assertCurrentEstimate();
    for (const chain of fundingTargets) {
      const verifyAgain = settled?.get(chain.groupKey);
      if (verifyAgain !== undefined)
        sessions.live.refreshBalance(chain.items[0], verifyAgain);
    }
    if (
      fundingTargets.length &&
      this.lastScanResult?.sourceWalletId === sourceWalletId
    ) {
      this.lastScanResult = {
        ...this.lastScanResult,
        assets: sourceAssets,
        totalFiatValue: sumTotalFiatValue(sourceAssets),
      };
    }
    this.pruneInactivePlans();
    this.plans.set(planId, {
      plan,
      preview: previousState?.preview,
      nativeScope: approvedScope,
      sessions,
      previewSignOnly: signOnly,
      networkIssues: previousState?.networkIssues,
      hasPriorEstimate: true,
      selectedItemIds:
        selectedItemIds ?? new Set(allItems.map((item) => item.id)),
      sourceAssets: sourceAssets.map((a) => ({ ...a })),
      isExecuting: false,
      cancelRequested: false,
    });

    await this.publishProgress({
      ...INITIAL_KEYLESS_MIGRATION_PROGRESS,
      phase: EKeylessMigrationPhase.Ready,
      planId,
      sourceWalletId,
      targetWalletId,
      targetIndexedAccountId,
      items: allItems.map(snapshotAsset),
      ...summarizeProgressCounts(allItems),
    });

    const insufficientGasNetworks = Array.from(
      new Set(
        chainPlans.filter((c) => c.insufficientGas).map((c) => c.networkId),
      ),
    );
    const subsidizedNetworks = Array.from(
      new Set(chainPlans.filter((c) => c.usesSubsidy).map((c) => c.networkId)),
    );
    const unsupportedNetworks = Array.from(
      new Set(
        chainPlans.filter((c) => c.unsupportedTarget).map((c) => c.networkId),
      ),
    );
    const feeEstimateFailedNetworks = Array.from(feeEstimateFailedNetworkSet);
    const planLogPayload = {
      planId,
      durationMs: Date.now() - planBuildStartedAt,
      chainCount: chainPlans.length,
      totalItemCount: plan.totalItemCount,
      readyItemCount: plan.readyItemCount,
      insufficientGasNetworks: capLoggedNetworkIds(insufficientGasNetworks),
      subsidizedNetworks: capLoggedNetworkIds(subsidizedNetworks),
      unsupportedNetworks: capLoggedNetworkIds(unsupportedNetworks),
      feeEstimateFailedNetworks: capLoggedNetworkIds(feeEstimateFailedNetworks),
      requiresLoginForSubsidy: requiresOneKeyIdLoginForSubsidy,
    };
    if (
      insufficientGasNetworks.length > 0 ||
      unsupportedNetworks.length > 0 ||
      feeEstimateFailedNetworks.length > 0
    ) {
      defaultLogger.wallet.keylessMigration.planBuiltWithIssues(planLogPayload);
    } else {
      defaultLogger.wallet.keylessMigration.planBuilt(planLogPayload);
    }

    return snapshotPlan(plan);
  }

  /**
   * Runs a single fee + subsidy estimation pass on an existing preview/plan
   * (Step 7) reusing its already-scanned assets and planId.
   */
  @backgroundMethod()
  async estimateMigrationPlanFees(params: {
    planId: string;
    retryItemIds?: string[];
    signOnly?: boolean;
    skipSubsidy?: boolean;
  }): Promise<IKeylessMigrationPlan | undefined> {
    const existingState = this.plans.get(params.planId);
    if (!existingState) {
      return undefined;
    }
    const existing = existingState.plan;
    let refresh: ReturnType<typeof migrationFeeRefresh> | undefined;
    if (params.retryItemIds !== undefined) {
      const signOnly = !!existing.signOnly;
      const session = sessionFor(existingState, signOnly);
      refresh = migrationFeeRefresh(existing, params.retryItemIds);
      if (
        this.activeFeeEstimate ||
        existingState.execution ||
        (params.signOnly !== undefined && params.signOnly !== signOnly) ||
        (params.skipSubsidy !== undefined &&
          params.skipSubsidy !== !!existing.skipSubsidy) ||
        existing.items.some(
          (row) =>
            refresh?.selected.has(row.id) &&
            (row.status !== EKeylessMigrationItemStatus.FeeEstimateFailed ||
              session.completed(row)),
        )
      ) {
        throw new OneKeyLocalError('Invalid migration fee retry');
      }
    }
    return this.estimateFromPlan(existingState, params, refresh);
  }

  private estimateFromPlan(
    existingState: IStoredMigrationPlanState,
    params: { planId: string; signOnly?: boolean; skipSubsidy?: boolean },
    refresh?: ReturnType<typeof migrationFeeRefresh>,
  ) {
    const existing = existingState.plan;
    const baseAssets =
      existingState.sourceAssets.length > 0
        ? existingState.sourceAssets
        : existing.items;
    return this.runMigrationEstimate(
      {
        sourceWalletId: existing.sourceWalletId,
        sourceWalletName: existing.sourceWalletName,
        sourceAccountCount: existing.sourceAccountCount,
        sourceAssets: baseAssets,
        targetWalletId: existing.targetWalletId,
        targetIndexedAccountId: existing.targetIndexedAccountId,
        nonDirectHoldings: existing.nonDirectHoldings,
        skipAutoCreateMissingAccounts: true,
        reusePlanId: params.planId,
        signOnly: params.signOnly,
        skipSubsidy: refresh
          ? existing.skipSubsidy
          : (params.skipSubsidy ?? existing.skipSubsidy ?? false),
      },
      refresh,
    );
  }

  /**
   * Re-evaluates Gas Account subsidy quotes on an existing
   * migration plan using its already-scanned assets (e.g. right after OneKey
   * ID sign-in on Step 7) without re-scanning on-chain balances.
   */
  @backgroundMethod()
  async refreshMigrationPlanSubsidy(params: {
    planId: string;
  }): Promise<IKeylessMigrationPlan | undefined> {
    return this.estimateMigrationPlanFees({
      planId: params.planId,
      skipSubsidy: false,
    });
  }

  @backgroundMethod()
  async cancelMigrationQuoteRefresh(params: { planId: string }): Promise<void> {
    this.abortQuoteRefresh(params.planId);
  }

  /**
   * Foreground updates run silently and can be cancelled. An explicit refresh
   * uses the regular estimate queue for progress and pause/resume.
   */
  @backgroundMethod()
  async refreshMigrationPlanQuotes(params: {
    planId: string;
    showProgress?: boolean;
    itemIds?: string[];
    signOnly?: boolean;
  }): Promise<IKeylessMigrationPlan | undefined> {
    const { planId } = params;
    const state = this.plans.get(planId);
    if (
      !state ||
      !state.plan.isFeeEstimated ||
      isTransferActive(state) ||
      this.activeFeeEstimate ||
      this.activeScanController ||
      state.checkingNative
    ) {
      return undefined;
    }
    this.abortQuoteRefresh(planId);
    const signOnly =
      params.signOnly ?? state.previewSignOnly ?? state.plan.signOnly ?? false;
    const approvedScope = state.nativeScope?.excludedItemIds
      ? state.nativeScope
      : undefined;
    if (approvedScope && approvedScope.signOnly !== signOnly) return undefined;
    const session = sessionFor(state, signOnly);
    const requested = params.itemIds ? new Set(params.itemIds) : undefined;
    const targetIds = state.plan.items
      .filter(
        (row) =>
          !!row.targetAddress &&
          !session.completed(row) &&
          (!requested || requested.has(row.id)),
      )
      .map((row) => row.id);
    if (!targetIds.length) {
      return {
        ...snapshotPlan(state.plan),
        ...migrationLedgerView(state.sessions, signOnly),
      };
    }

    if (params.showProgress) {
      return this.estimateFromPlan(
        state,
        { planId, signOnly },
        migrationFeeRefresh(state.plan, targetIds),
      );
    }

    const controller = new AbortController();
    const refreshHandle = { planId, controller };
    this.activeQuoteRefresh = refreshHandle;
    let onAbort: (() => void) | undefined;
    const abortedPromise = new Promise<undefined>((resolve) => {
      onAbort = () => resolve(undefined);
      if (controller.signal.aborted) {
        resolve(undefined);
      } else {
        controller.signal.addEventListener('abort', onAbort, { once: true });
      }
    });
    const assertActive = () => {
      if (
        controller.signal.aborted ||
        this.activeQuoteRefresh !== refreshHandle ||
        this.plans.get(planId) !== state ||
        isTransferActive(state) ||
        this.activeFeeEstimate ||
        this.activeScanController ||
        state.checkingNative
      ) {
        throw createQuoteRefreshAbortedError();
      }
    };

    const runSilentRefresh = async (): Promise<
      IKeylessMigrationPlan | undefined
    > => {
      const existing = state.plan;
      const sourceAssets =
        state.sourceAssets.length > 0
          ? state.sourceAssets.map((a) => ({ ...a }))
          : existing.items.map((a) => ({ ...a }));
      const refresh = migrationFeeRefresh(existing, targetIds);
      const selectedItemIds = new Set(existing.items.map((item) => item.id));
      const { chains: chainPlans, nativeDecimals } = prepareMigrationChains({
        sourceAssets: approvedScope
          ? session.nativeAssets(state)
          : sourceAssets,
        targetWalletId: existing.targetWalletId,
        recipients: refresh.recipients,
        selectedItemIds,
      });
      const skipSubsidy = Boolean(existing.skipSubsidy);
      const isPrimeLoggedIn = skipSubsidy
        ? false
        : await this.backgroundApi.servicePrime.isLoggedIn().catch(() => false);
      assertActive();

      const allItems = flattenChainPlans(chainPlans);
      const queue = getMigrationFeeOrder(refresh.prepareQueue(allItems));
      const nonceCache = new Map<string, Promise<number>>();
      const feeDecimals = new Map<string, number>();
      await promiseAllSettledSlidingWindow(
        queue.map((item) => async () => {
          assertActive();
          try {
            const quoteRes = await this.estimateMigrationItem(
              item,
              !skipSubsidy && isPrimeLoggedIn,
              assertActive,
              {
                nonceCache,
                nativeSession: nativeFeeSession(state, session, item),
                signal: controller.signal,
                signOnly,
              },
            );
            item.gasAccountQuote = undefined;
            const precision = quoteRes.feeInfoUnit?.common.nativeDecimals;
            if (precision !== undefined) feeDecimals.set(item.id, precision);
          } catch (error) {
            if (isQuoteRefreshAbortedError(error)) throw error;
            assertActive();
            item.status = EKeylessMigrationItemStatus.FeeEstimateFailed;
          }
        }),
        { concurrency: PROMISE_CONCURRENCY_LIMIT },
      );
      assertActive();

      const fundingTargets = chainPlans.filter(
        (chain) =>
          !approvedScope &&
          chain.items.some((item) => refresh.selected.has(item.id)) &&
          needsFundingRefresh(chain, session),
      );
      const settled = fundingTargets.length
        ? await refreshMigrationFunding({
            api: this.backgroundApi,
            chains: fundingTargets,
            sourceAssets,
            live: state.sessions.live,
            check: assertActive,
          })
        : undefined;
      assertActive();

      let requiresOneKeyIdLoginForSubsidy = false;
      for (const chain of chainPlans) {
        if (chain.unsupportedTarget) {
          // eslint-disable-next-line no-continue
          continue;
        }
        let decimals = nativeDecimals.get(chain.groupKey);
        let reserveNativeGas = false;
        let totalSelfPay = new BigNumber(0);
        const selfPaidTokens: IKeylessMigrationAssetItem[] = [];
        for (const item of chain.items) {
          if (item.status === EKeylessMigrationItemStatus.FeeEstimateFailed) {
            if (!item.isNative) reserveNativeGas = true;
            // eslint-disable-next-line no-continue
            continue;
          }
          decimals ??= feeDecimals.get(item.id);
          chain.nativeSymbol ||= item.estimatedFeeSymbol ?? '';
          if (item.payer === 'gasAccount' || item.usesTronEnergySubsidy) {
            chain.usesSubsidy = true;
          } else if (!item.isNative) {
            totalSelfPay = totalSelfPay.plus(item.estimatedFeeNative ?? '0');
            selfPaidTokens.push(item);
          }
        }
        if (
          (decimals === undefined || !chain.nativeSymbol) &&
          typeof this.backgroundApi.serviceNetwork?.getNetwork === 'function'
        ) {
          try {
            // eslint-disable-next-line no-await-in-loop
            const network = await this.backgroundApi.serviceNetwork.getNetwork({
              networkId: chain.networkId,
            });
            decimals ??= network?.decimals;
            chain.nativeSymbol ||= network?.symbol ?? '';
          } catch {
            // Non-blocking: fall back to defaults below.
          }
        }
        if (chain.items.length) {
          if (approvedScope) {
            chain.nativeBalance = chain.items[0].balanceParsed;
          } else if (signOnly || !settled?.has(chain.groupKey)) {
            chain.nativeBalance = session
              .available(chain.items[0], chain.nativeBalance)
              .toFixed();
          }
          const native = chain.items.find((row) => row.isNative);
          if (
            native &&
            new BigNumber(native.balanceParsed).gt(chain.nativeBalance)
          ) {
            native.fiatValue = new BigNumber(native.fiatValue)
              .div(native.balanceParsed)
              .times(chain.nativeBalance)
              .toFixed();
            native.balanceParsed = chain.nativeBalance;
          }
        }
        chain.estimatedTotalGasNative = totalSelfPay.toFixed();
        if (
          selfPaidTokens.length &&
          new BigNumber(chain.nativeBalance || '0').lt(totalSelfPay)
        ) {
          chain.insufficientGas = true;
          reserveNativeGas = true;
          if (!isPrimeLoggedIn) {
            requiresOneKeyIdLoginForSubsidy = true;
          }
          chain.requiredEmergencyNativeGasAmount =
            computeRequiredEmergencyNativeGasAmount({
              estimatedTotalGasNative: chain.estimatedTotalGasNative,
              currentNativeBalance: chain.nativeBalance,
              decimals: decimals ?? 8,
            });
          for (const token of selfPaidTokens) {
            if (
              new BigNumber(chain.nativeBalance).lt(
                token.estimatedFeeNative ?? '0',
              )
            ) {
              token.status = EKeylessMigrationItemStatus.InsufficientGas;
            }
            token.requiredEmergencyNativeGasAmount =
              chain.requiredEmergencyNativeGasAmount;
          }
        }
        for (const item of chain.items) {
          if (item.status !== EKeylessMigrationItemStatus.FeeEstimateFailed) {
            item.estimatedFeeSymbol ||= chain.nativeSymbol;
          }
          if (
            (reserveNativeGas || !migrationSpendable(item)) &&
            item.isNativeMaxSweep &&
            item.status === EKeylessMigrationItemStatus.Ready
          ) {
            item.status = EKeylessMigrationItemStatus.NativeGasReserved;
            if (!migrationSpendable(item))
              item.nativeSkipReason = 'nativeBalanceBelowFee';
          }
        }
      }

      assertActive();
      for (const chain of fundingTargets) {
        const verifyAgain = settled?.get(chain.groupKey);
        if (verifyAgain !== undefined)
          state.sessions.live.refreshBalance(chain.items[0], verifyAgain);
      }
      if (
        fundingTargets.length &&
        this.lastScanResult?.sourceWalletId === existing.sourceWalletId
      ) {
        this.lastScanResult = {
          ...this.lastScanResult,
          assets: sourceAssets,
          totalFiatValue: sumTotalFiatValue(sourceAssets),
        };
      }
      const now = Date.now();
      const updatedPlan: IKeylessMigrationPlan = {
        ...existing,
        chains: chainPlans,
        items: allItems,
        requiresOneKeyIdLoginForSubsidy,
        hasNativeGasItems: allItems.some(
          (i) =>
            i.isNativeMaxSweep &&
            i.status === EKeylessMigrationItemStatus.Ready,
        ),
        hasNonNativeTokenItems: allItems.some(
          (i) =>
            !i.isNative &&
            i.status !== EKeylessMigrationItemStatus.UnsupportedTarget,
        ),
        totalItemCount: allItems.length,
        readyItemCount: allItems.filter(
          (i) => i.status === EKeylessMigrationItemStatus.Ready,
        ).length,
        insufficientGasChainCount: chainPlans.filter((c) => c.insufficientGas)
          .length,
        unsupportedChainCount: chainPlans.filter((c) => c.unsupportedTarget)
          .length,
        totalFiatValue: sumTotalFiatValue(allItems),
        feeEstimatedAt: now,
        isFeeEstimated: true,
        ...migrationLedgerView(state.sessions, signOnly),
        skipSubsidy,
      };

      state.plan = updatedPlan;
      state.previewSignOnly = signOnly;
      state.sourceAssets = sourceAssets.map((a) => ({ ...a }));
      return {
        ...snapshotPlan(updatedPlan),
        ...migrationLedgerView(state.sessions, signOnly),
      };
    };

    try {
      return await Promise.race([
        runSilentRefresh().catch((error: unknown) => {
          if (isQuoteRefreshAbortedError(error)) return undefined;
          throw error;
        }),
        abortedPromise,
      ]);
    } finally {
      if (onAbort) {
        controller.signal.removeEventListener('abort', onAbort);
      }
      if (this.activeQuoteRefresh === refreshHandle) {
        this.activeQuoteRefresh = undefined;
      }
    }
  }

  /**
   * Re-read balances for the reviewed sources, including a single low
   * native coin. Re-quote only the requested items, never a hidden sibling.
   */
  @backgroundMethod()
  async refreshMigrationPlanAfterGasTopUp(params: {
    planId: string;
    itemIds?: string[];
    signOnly?: boolean;
    networkId?: string;
    sourceAccountId?: string;
    sourceAddress?: string;
  }): Promise<IKeylessMigrationPlan | undefined> {
    this.abortQuoteRefresh(params.planId);
    const existingState = this.plans.get(params.planId);
    if (!existingState) {
      return undefined;
    }
    if (isTransferActive(existingState))
      throw new OneKeyLocalError('Migration already in progress');
    const existing = existingState.plan;
    const requested = params.itemIds && new Set(params.itemIds);
    const targetChains = existing.chains.filter((chain) => {
      if (params.networkId && chain.networkId !== params.networkId) {
        return false;
      }
      if (
        params.sourceAccountId &&
        chain.sourceAccountId !== params.sourceAccountId
      ) {
        return false;
      }
      if (
        params.sourceAddress !== undefined &&
        chain.sourceAddress !== params.sourceAddress
      )
        return false;
      return (
        !!(
          params.networkId ||
          params.sourceAccountId ||
          params.sourceAddress
        ) ||
        (requested
          ? chain.items.some((row) => requested.has(row.id))
          : chain.insufficientGas)
      );
    });

    const ids = targetChains.flatMap((chain) =>
      chain.items
        .filter(
          (item) =>
            !!item.targetAddress && (!requested || requested.has(item.id)),
        )
        .map((item) => item.id),
    );
    if (requested && ids.length !== requested.size)
      throw new OneKeyLocalError('Migration selection changed');
    if (!ids.length) return snapshotPlan(existing);
    // A new preview selection has no quotes to reuse yet.
    const refresh = existing.isFeeEstimated
      ? migrationFeeRefresh(existing, ids)
      : undefined;
    return this.runMigrationEstimate(
      {
        sourceWalletId: existing.sourceWalletId,
        sourceWalletName: existing.sourceWalletName,
        sourceAccountCount: existing.sourceAccountCount,
        sourceAssets: existingState.sourceAssets,
        targetWalletId: existing.targetWalletId,
        targetIndexedAccountId: existing.targetIndexedAccountId,
        nonDirectHoldings: existing.nonDirectHoldings,
        skipAutoCreateMissingAccounts: true,
        reusePlanId: params.planId,
        signOnly: params.signOnly,
        skipSubsidy: existing.skipSubsidy ?? false,
      },
      refresh,
      new Set(targetChains.map((chain) => chain.groupKey)),
    );
  }

  @backgroundMethod()
  async prepareMigrationNativeReview(params: {
    planId: string;
    reviewRequestId?: string;
    risksOnly?: boolean;
    signOnly: boolean;
    selectedItemIds: string[];
  }): Promise<IMigrationNativeReview> {
    const { planId, signOnly } = params;
    this.abortQuoteRefresh(planId);
    const state = this.plans.get(planId);
    if (
      !state ||
      !state.plan.isFeeEstimated ||
      isTransferActive(state) ||
      this.activeFeeEstimate
    ) {
      throw new OneKeyLocalError('Migration review unavailable');
    }
    const selected = nativeSelection(state, signOnly, params.selectedItemIds);
    const session = sessionFor(state, signOnly);
    if (
      params.risksOnly &&
      (!state.preview ||
        state.execution?.signOnly !== signOnly ||
        selected.some((row) => !session.retained.has(row.id)))
    ) {
      throw new OneKeyLocalError('Invalid reserved native selection');
    }
    state.checkingNative?.controller.abort();
    const checking = new AbortController();
    state.checkingNative = {
      controller: checking,
      requestId: params.reviewRequestId,
    };
    state.review = undefined;
    state.nativeScope = undefined;
    const assertCurrent = () => {
      if (
        this.plans.get(planId) !== state ||
        state.checkingNative?.controller !== checking ||
        checking.signal.aborted ||
        isTransferActive(state)
      )
        throw new OneKeyLocalError('Migration selection changed');
    };
    try {
      const assets = session.nativeAssets(state);
      const sources = signOnly
        ? { allowed: selected, blocked: [], reconciled: [] }
        : await reviewSweepSources(
            {
              session,
              assets,
              api: this.backgroundApi,
              signal: checking.signal,
              planId,
              stage: 'review',
              reviewRequestId: params.reviewRequestId,
            },
            selected,
            assertCurrent,
          );
      assertCurrent();
      const native = await prepareNativeTransfers({
        session,
        selected: sources.allowed,
        signal: checking.signal,
        api: this.backgroundApi,
        risksOnly: params.risksOnly,
        assets,
        assertCurrent,
        readNativeBalance: (item) => this.readMigrationNativeBalance(item),
        prepare: (item, confirmedBalance) =>
          this.prepareNativeSweep(item, {
            assertCurrent,
            confirmedBalance,
            skipSubsidy: state.plan.skipSubsidy,
            prevNonce: session.lastNonceByGroup.get(migrationFundingKey(item)),
            simulation: signOnly ? session : undefined,
          }),
      });
      native.blocked.push(...sources.blocked);
      if (sources.reconciled.length)
        native.reconciled = [
          ...(native.reconciled ?? []),
          ...sources.reconciled,
        ];
      if (
        (native.reconciled?.length ||
          params.risksOnly ||
          sources.blocked.length) &&
        state.execution
      ) {
        const snapshot = getBatchSnapshot(state, state.execution);
        const previous = await this.getMigrationProgress();
        assertCurrent();
        if (previous.planId === planId)
          await this.publishExecutionProgress(state, {
            ...previous,
            ...snapshot,
            ...summarizeProgressCounts(snapshot.items),
          });
      }
      assertCurrent();
      const reviewedFailures = session.reviewedFailures(native);
      if (params.risksOnly) {
        if (native.send.length) {
          state.nativeScope = {
            id: native.id,
            signOnly,
            required: [...native.required],
            reviewedFailures,
            coins: new Map(
              native.send.map((row) => [row.id, snapshotAsset(row)]),
            ),
          };
        }
      } else state.review = { native, signOnly, reviewedFailures };
      return {
        ...native,
        send: native.send.map(snapshotAsset),
        required: [...native.required],
      };
    } finally {
      checking.abort();
      if (state.checkingNative?.controller === checking)
        state.checkingNative = undefined;
    }
  }

  @backgroundMethod()
  async executeMigrationPlan(
    params: IMigrationExecutionRequest,
  ): Promise<IKeylessMigrationProgress> {
    return this.runMigrationBatch(params, false);
  }

  @backgroundMethod()
  async retryFailedItems(
    params: IMigrationExecutionRequest,
  ): Promise<IKeylessMigrationProgress> {
    return this.runMigrationBatch(params, true);
  }

  private async runMigrationBatch(
    params: IMigrationExecutionRequest,
    retry: boolean,
  ) {
    const { planId } = params;
    this.abortQuoteRefresh(planId);
    const state = this.plans.get(planId);
    if (!state) throw new OneKeyLocalError('Migration plan not found');
    if (
      state.isExecuting ||
      state.checkingNative ||
      this.activeScanController ||
      this.activeFeeEstimate ||
      (state.pauseRequested && (retry || params.startRequestId)) ||
      Array.from(this.plans.values()).some(
        (other) => other !== state && isTransferActive(other),
      )
    ) {
      throw new OneKeyLocalError('Migration plan is already executing');
    }
    const restoreSelection =
      params.startRequestId && !retry
        ? captureMigrationSelection(state, params.signOnly !== false)
        : undefined;
    let execution: NonNullable<IStoredMigrationPlanState['execution']>;
    try {
      execution = beginMigrationBatch(state, params, retry);
    } catch (error) {
      restoreSelection?.();
      // End an invalid first attempt without overwriting an earlier result
      // when validating a retry or a resume.
      if (!retry && !state.execution) {
        const signOnly = params.signOnly !== false;
        const items = sessionFor(state, signOnly).submitted.map(snapshotAsset);
        await this.publishExecutionProgress(state, {
          ...INITIAL_KEYLESS_MIGRATION_PROGRESS,
          phase: EKeylessMigrationPhase.Failed,
          planId,
          signOnly,
          items,
          ...summarizeProgressCounts(items),
        });
      }
      throw error;
    }
    state.checkingNative = undefined;
    state.execution = execution;
    state.isExecuting = true;
    state.cancelRequested = false;
    state.pauseRequested = false;
    if (retry)
      defaultLogger.wallet.keylessMigration.executionRetryStarted({
        planId,
        retryCount: execution.items.length,
      });
    const budget = { remaining: 3 };
    const batch = new MigrationExecution({
      state,
      execution,
      api: this.backgroundApi,
      publish: (progress) => this.publishExecutionProgress(state, progress),
      quote: (...args) => this.estimateMigrationItem(...args),
      readNativeBalance: (item) => this.readMigrationNativeBalance(item),
      native: (item, options) =>
        this.prepareNativeSweep(item, {
          ...options,
          skipSubsidy: state.plan.skipSubsidy,
          simulation: execution.signOnly ? sessionFor(state, true) : undefined,
        }),
      recheckTokenFunding: (item, nativeAsset) =>
        this.recheckLiveTokenFunding(state, item, nativeAsset),
      build: (args) => this.buildMigrationUnsignedTx(args),
      watch: (item, run) =>
        withSlowOperationWatchdog(
          { stage: 'signAndSend', networkId: item.networkId, planId, budget },
          run,
        ),
    });
    try {
      return await batch.run();
    } finally {
      if (
        !execution.authorized &&
        !state.pauseRequested &&
        state.execution === execution
      ) {
        restoreSelection?.();
      }
    }
  }

  private async recheckLiveTokenFunding(
    state: IStoredMigrationPlanState,
    item: IKeylessMigrationAssetItem,
    nativeAsset?: IKeylessMigrationAssetItem,
  ): Promise<BigNumber | undefined> {
    if (
      !nativeAsset ||
      !networkUtils.isEvmNetwork({ networkId: item.networkId })
    ) {
      return undefined;
    }
    const liveSession = state.sessions.live;
    const debit = liveSession.fundingDebit(item);
    if (!debit || !debit.amount.gt(0)) {
      return undefined;
    }
    const prevParsed = new BigNumber(nativeAsset.balanceParsed || '0');
    if (!prevParsed.isFinite() || !prevParsed.gt(0)) {
      return undefined;
    }
    const confirmed = await readEvmFundingBalance(
      this.backgroundApi,
      nativeAsset,
      debit.last,
    ).catch(() => undefined);
    // Only release over-reserved maxFee estimates when the confirmed balance
    // after the last debit is strictly below the pre-batch snapshot (proving
    // real fees were deducted on-chain without pulling unapproved deposits).
    if (!confirmed || !confirmed.lt(prevParsed)) {
      return undefined;
    }
    nativeAsset.fiatValue = confirmed
      .times(nativeAsset.fiatValue || '0')
      .div(prevParsed)
      .toFixed();
    nativeAsset.balanceParsed = confirmed.toFixed();
    nativeAsset.balance = confirmed.shiftedBy(nativeAsset.decimals).toFixed();
    liveSession.refreshBalance(item, true);
    return confirmed;
  }

  private async resolveMigrationNonce(
    item: IKeylessMigrationAssetItem,
    prevNonce?: number,
    refreshNonce = true,
  ) {
    // Refresh before each broadcast and on simulation start/resume. A retry
    // can precede another successful row in display order, so also respect
    // the last nonce used by this plan, even if local history is behind.
    let nonce = prevNonce === undefined ? 0 : prevNonce + 1;
    if (refreshNonce || prevNonce === undefined) {
      const suggested = await this.backgroundApi.serviceSend.getNextNonce({
        networkId: item.networkId,
        accountId: item.sourceAccountId,
        accountAddress: item.sourceAddress,
      });
      if (!Number.isSafeInteger(suggested) || suggested < 0) {
        throw new OneKeyLocalError('Invalid migration nonce');
      }
      nonce = Math.max(nonce, suggested);
    }
    if (!Number.isSafeInteger(nonce)) {
      throw new OneKeyLocalError('Invalid migration nonce');
    }
    return nonce;
  }

  private async prepareMigrationTxUpdate(
    item: IKeylessMigrationAssetItem,
    unsignedTx: IUnsignedTxPro,
    nonce?: number,
    feeInfo?: IFeeInfoUnit,
  ) {
    const account = {
      networkId: item.networkId,
      accountId: item.sourceAccountId,
    };
    const nonceInfo = nonce === undefined ? undefined : { nonce };
    // Prepare the nonce before estimation. A rebuild can set both fields
    // together except on DOT, which refreshes its era only without nonceInfo.
    const separateNonce = networkUtils.getNetworkImpl(item) === IMPL_DOT;
    const prepared =
      nonceInfo && (!feeInfo || separateNonce)
        ? await this.backgroundApi.serviceSend.updateUnsignedTx({
            ...account,
            unsignedTx,
            nonceInfo,
          })
        : unsignedTx;
    return {
      ...account,
      unsignedTx: prepared,
      nonceInfo: separateNonce ? undefined : nonceInfo,
    };
  }

  private async buildMigrationUnsignedTx({
    item,
    assertCurrent,
    transferAmount,
    quote,
    prevNonce,
    isEvm,
    refreshNonce,
  }: {
    item: IKeylessMigrationAssetItem;
    assertCurrent: () => void;
    transferAmount: string;
    quote: IMigrationFeeQuote;
    prevNonce?: number;
    isEvm: boolean;
    refreshNonce: boolean;
  }) {
    const { feeInfoUnit: feeInfo, lockedUserNonce, utxoMaxGrossAmount } = quote;
    if (!feeInfo) {
      throw new OneKeyLocalError('Missing migration fee quote');
    }
    const effectiveAmount =
      !isEvm && item.isNativeMaxSweep && utxoMaxGrossAmount
        ? utxoMaxGrossAmount
        : transferAmount;
    const { unsignedTx } = await this.buildMigrationTransfer(
      item,
      assertCurrent,
      effectiveAmount,
      prevNonce,
      feeInfo,
    );
    assertCurrent();
    const nonce =
      lockedUserNonce ??
      (isEvm
        ? await this.resolveMigrationNonce(item, prevNonce, refreshNonce)
        : undefined);
    assertCurrent();
    const prepared = await this.prepareMigrationTxUpdate(
      item,
      unsignedTx,
      nonce,
      feeInfo,
    );
    assertCurrent();
    const impl = networkUtils.getNetworkImpl(item);
    const updated = await this.backgroundApi.serviceSend.updateUnsignedTx({
      ...prepared,
      feeInfo,
      ...(item.isNativeMaxSweep && impl === IMPL_SUI
        ? { approvedGrossBalance: item.approvedGrossBalance ?? '' }
        : undefined),
    });
    assertCurrent();
    const selectsInputs =
      isBtcMaxSweep(item) ||
      (item.isNativeMaxSweep && (impl === IMPL_ADA || impl === IMPL_ZCASH));
    const checkSponsoredFee =
      impl === IMPL_STELLAR || impl === IMPL_SUI || isSolanaToken(item);
    if (!selectsInputs && !checkSponsoredFee && !hasTokenDeposit(item))
      return { unsignedTx: updated };

    if (!updated.encodedTx) {
      item.failureReason = 'quote';
      throw new OneKeyLocalError('Missing unsigned migration transaction');
    }
    // The last vault update may rebuild the transaction. Compare its actual
    // debit against the frozen approval, never the refreshed quote's new cap.
    const fees = await this.getMigrationFeeAmount(
      item,
      updated,
      feeInfo,
      'final',
    ).catch((error: unknown) => {
      if (
        error instanceof OneKeyLocalError &&
        error.data?.failureReason === 'amountChanged'
      )
        throw error;
      return undefined;
    });
    assertCurrent();
    const fee = new BigNumber(fees?.feeNative ?? '');
    const deposit = new BigNumber(fees?.fixedFeeNative ?? '0');
    const networkFee = fee.minus(deposit);
    const sponsorLimit = checkSponsoredFee
      ? migrationSponsorLimit(item, quote)
      : undefined;
    const selfPay = sponsorLimit ? deposit : fee;
    const cap = new BigNumber(item.approvedMaxFeeNative ?? '');
    if (
      !fees ||
      !networkFee.isFinite() ||
      networkFee.isNegative() ||
      deposit.isNegative() ||
      !cap.isFinite() ||
      selfPay.gt(cap) ||
      (sponsorLimit && networkFee.gt(sponsorLimit)) ||
      (selectsInputs && !fee.eq(item.estimatedFeeNative ?? ''))
    ) {
      item.failureReason = !fees && !isSolanaToken(item) ? 'quote' : 'higher';
      throw new OneKeyLocalError('Review the new network fee.');
    }
    const actualFees = {
      estimatedFeeNative: fees.feeNative,
      fixedFeeNative: fees.fixedFeeNative,
      estimatedFeeFiat: migrationFeeFiat(selfPay.toFixed(), feeInfo),
      sponsoredFee: sponsorLimit
        ? {
            native: networkFee.toFixed(),
            fiat: migrationFeeFiat(networkFee.toFixed(), feeInfo),
          }
        : undefined,
    };
    if (item.isNative) {
      const amount = new BigNumber(
        selectsInputs ? (fees.maxSendAmount ?? '') : item.balanceParsed,
      );
      const gross = new BigNumber(item.approvedGrossBalance ?? '');
      if (
        !amount.eq(item.balanceParsed) ||
        !gross.isFinite() ||
        amount.plus(selfPay).gt(gross)
      ) {
        item.failureReason = 'amountChanged';
        throw new OneKeyLocalError(
          'Review the available balance and network fee again.',
        );
      }
      if (item.estimatedFeeNative !== fees.feeNative)
        Object.assign(item, actualFees);
      return { unsignedTx: updated };
    }
    // MigrationExecution rechecks token economics, available balance and
    // reserved fees with this exact cost before entering the signer.
    return {
      unsignedTx: updated,
      finalQuote: { ...quote.item, ...actualFees },
    };
  }

  private async readMigrationNativeBalance(item: IKeylessMigrationAssetItem) {
    // Previous transfers can change the spendable balance. A stale scan
    // balance is not a safe fallback for a max transfer.
    const resp = await this.backgroundApi.serviceToken.fetchAccountTokens({
      networkId: item.networkId,
      accountId: item.sourceAccountId,
      expectedAccountAddress: item.sourceAddress,
      mergeTokens: true,
      saveToLocal: false,
      isManualRefresh: true,
      flag: 'keyless-migration-native-recheck',
    });
    const balance = new BigNumber(
      getMigrationNativeToken(resp)?.fiatInfo?.balanceParsed ?? '',
    );
    if (!balance.isFinite() || balance.isNegative()) {
      throw new OneKeyLocalError('Missing or invalid migration native balance');
    }
    return balance;
  }

  private async prepareNativeSweep(
    item: IKeylessMigrationAssetItem,
    options: {
      prevNonce?: number;
      confirmedBalance?: BigNumber;
      refreshNonce?: boolean;
      assertCurrent: () => void;
      skipSubsidy?: boolean;
      simulation?: ReturnType<typeof sessionFor>;
    },
  ): Promise<INativeSweep> {
    const liveBalance =
      options.confirmedBalance ?? (await this.readMigrationNativeBalance(item));
    options.assertCurrent();
    const balance =
      options.simulation?.available(item, liveBalance.toFixed()) ?? liveBalance;
    const fresh = resetMigrationQuote(item);
    if (balance.isZero())
      return { item: fresh, amount: '0', grossBalance: '0' };
    const useSubsidy =
      !options.skipSubsidy &&
      (await this.backgroundApi.servicePrime.isLoggedIn().catch(() => false));
    options.assertCurrent();
    const quote = await this.estimateMigrationItem(
      fresh,
      useSubsidy,
      options.assertCurrent,
      {
        amount: balance.toFixed(),
        prevNonce: options.prevNonce,
        refreshNonce: options.refreshNonce,
      },
    );
    options.assertCurrent();
    const fee = migrationSelfPay(fresh);
    if (!fee) throw new OneKeyLocalError('Missing migration fee quote');
    const grossBalance = fresh.approvedGrossBalance ?? balance.toFixed();
    const amount = computeNativeMaxSweepAmount({
      latestNativeBalance: grossBalance,
      estimatedFeeNative: fee.toFixed(),
      decimals: item.decimals,
      networkId: item.networkId,
      isUtxo: !!quote.feeInfoUnit?.feeUTXO,
    });
    const reviewed =
      amount === '0'
        ? fresh
        : reviewNativeAmount(
            fresh,
            amount,
            fresh.estimatedFeeNative,
            quote.feeInfoUnit?.common.nativeTokenPrice,
            {
              grossBalance,
              feeDecimals: quote.feeInfoUnit?.common.nativeDecimals,
            },
          );
    return { ...quote, item: reviewed, amount, grossBalance };
  }

  @backgroundMethod()
  async pauseMigration(params: {
    planId: string;
    reviewRequestId?: string;
  }): Promise<void> {
    const state = this.plans.get(params.planId);
    // A delayed Step 7 cleanup must not pause a newer review or transfer.
    if (params.reviewRequestId !== undefined) {
      if (state?.checkingNative?.requestId === params.reviewRequestId)
        state.checkingNative.controller.abort();
      return;
    }
    state?.checkingNative?.controller.abort();
    if (state?.isExecuting && !state.cancelRequested) {
      state.pauseRequested = true;
      state.confirmationController?.abort();
    }
  }

  @backgroundMethod()
  async cancelMigration(params: {
    planId: string;
    startRequestId?: string;
  }): Promise<void> {
    const state = this.plans.get(params.planId);
    // A delayed cleanup from a dismissed password prompt must not cancel a later run.
    if (
      params.startRequestId &&
      (!state?.isExecuting ||
        state.execution?.startRequestId !== params.startRequestId)
    )
      return;
    this.abortQuoteRefresh(params.planId);
    if (!state) return;
    state.pauseRequested = false;
    state.cancelRequested = true;
    state.confirmationController?.abort();
    defaultLogger.wallet.keylessMigration.executionCancelled({
      planId: params.planId,
    });
    state.checkingNative?.controller.abort();
    state.checkingNative = undefined;
    state.review = undefined;
    if (!state.execution) return;
    const snapshot = getBatchSnapshot(state, state.execution);
    await this.publishExecutionProgress(state, {
      ...INITIAL_KEYLESS_MIGRATION_PROGRESS,
      phase:
        state.isExecuting && state.execution.authorized
          ? EKeylessMigrationPhase.Executing
          : EKeylessMigrationPhase.Cancelled,
      planId: params.planId,
      sourceWalletId: state.plan.sourceWalletId,
      targetWalletId: state.plan.targetWalletId,
      targetIndexedAccountId: state.plan.targetIndexedAccountId,
      signOnly: state.execution?.signOnly,
      includeNativeGasSweep: state.execution?.includeNativeGasSweep,
      ...snapshot,
      ...summarizeProgressCounts(snapshot.items),
    });
  }
}
