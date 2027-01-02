import type { IGasAccountQuote, IGasPayer } from './fee';

export const KEYLESS_MIGRATION_SUBSIDY_SCENARIO = 'keylessMigration' as const;

export enum EKeylessMigrationPhase {
  Idle = 'idle',
  Scanning = 'scanning',
  Estimating = 'estimating',
  Ready = 'ready',
  Executing = 'executing',
  Paused = 'paused',
  Completed = 'completed',
  Cancelled = 'cancelled',
  Failed = 'failed',
}

export enum EKeylessMigrationItemStatus {
  Ready = 'ready',
  FeeEstimateFailed = 'fee_estimate_failed',
  NativeGasReserved = 'native_gas_reserved',
  InsufficientGas = 'insufficient_gas',
  UnsupportedTarget = 'unsupported_target',
  /** Waiting for a previous transfer from the same account on this network. */
  Confirming = 'confirming',
  Building = 'building',
  Signing = 'signing',
  Broadcasting = 'broadcasting',
  Signed = 'signed',
  Succeeded = 'succeeded',
  Skipped = 'skipped',
  Failed = 'failed',
}

export enum EKeylessMigrationConfirmationError {
  NativePending = 'Prior native transfer pending',
  NativeUnresolved = 'Prior native transfer unverified',
  Timeout = 'Token confirmation timed out',
  Unavailable = 'Token confirmation unavailable',
  BalanceUnavailable = 'Confirmed balance unavailable',
  Reverted = 'Token transaction reverted',
}

export type IMigrationSweepHold =
  | 'priorNativePending'
  | 'priorNativeUnresolved'
  | 'priorTokenTransferFailed'
  | 'priorTokenPending'
  | 'priorTokenUnavailable'
  | 'priorTokenUnresolved'
  | 'nativeBalanceUnavailable';

export type IKeylessMigrationTargetIssue =
  | 'incompatibleNetwork'
  | 'missingTargetIndexedAccount'
  | 'importedWalletAccountNotFound'
  | 'skippedAutoCreateMissingAccounts'
  | 'unavailableAfterDerivation';

export type IMigrationFeeRisk = 'assetUnpriced' | 'feeUnpriced' | 'uneconomic';
export type IMigrationFailure =
  | IMigrationFeeRisk
  | 'quote'
  | 'subsidy'
  | 'higher'
  | 'balance'
  | 'amountChanged'
  | 'priorTokenPending'
  | 'uncertain';
export type IMigrationNativeCheck =
  | 'omitted'
  | 'failed'
  | 'external'
  | 'networkFee';

export type IMigrationNativeReview = {
  id: string;
  send: IKeylessMigrationAssetItem[];
  blocked: IKeylessMigrationAssetItem[];
  reconciled?: IKeylessMigrationAssetItem[];
  omitted: IKeylessMigrationAssetItem[];
  failed: IKeylessMigrationAssetItem[];
  required: IMigrationNativeCheck[];
  feeEstimatedAt?: number;
};

export type IMigrationApprovedFeeCap = {
  maxFeeNative: string;
  sponsored: boolean;
};

export type IMigrationExecutionRequest = {
  planId: string;
  /** Correlates the review page with its own start. Never grants permission. */
  startRequestId?: string;
  selectedItemIds?: string[];
  includeNativeGasSweep: boolean;
  signOnly?: boolean;
  approvedRiskIds?: string[];
  approvedFeeCaps?: Record<string, IMigrationApprovedFeeCap>;
  nativeConfirmation?: { reviewId: string; checks: IMigrationNativeCheck[] };
};

export type IKeylessMigrationAssetItem = {
  id: string;
  networkId: string;
  networkName: string;
  networkLogoURI?: string;
  sourceWalletId: string;
  sourceIndexedAccountId?: string;
  sourceDeriveLabel?: string;
  sourceAccountId: string;
  sourceAccountName: string;
  sourceAddress: string;
  tokenAddress: string;
  symbol: string;
  name: string;
  logoURI?: string;
  decimals: number;
  // Raw/parsed full balance on chain (always 100% sweep for non-native tokens).
  balance: string;
  balanceParsed: string;
  fiatValue: string;
  isNative: boolean;
  isNativeMaxSweep: boolean;
  /** Review and submitted rows already contain the native amount after fees. */
  isNetAmount?: boolean;
  targetWalletId?: string;
  targetAccountId?: string;
  targetAddress?: string;
  status: EKeylessMigrationItemStatus;
  unsupportedTargetReason?: IKeylessMigrationTargetIssue;
  payer: IGasPayer;
  gasAccountQuote?: IGasAccountQuote;
  usesTronEnergySubsidy?: boolean;
  estimatedFeeNative?: string;
  estimatedFeeSymbol?: string;
  estimatedFeeFiat?: string;
  fixedFeeNative?: string;
  approvedMaxFeeNative?: string;
  approvedMaxFeeFiat?: string;
  approvedGrossBalance?: string;
  feeEstimatedAt?: number;
  // For display only. The fee before sponsorship can differ from the actual
  // network charge (e.g. TRON energy), and never contributes to gas checks.
  sponsoredFee?: { native: string; fiat?: string };
  // Populated ONLY when a chain has non-native token balance + insufficient
  // native gas + neither Gas Account nor TRON energy subsidy is available.
  requiredEmergencyNativeGasAmount?: string;
  txid?: string;
  failureReason?: IMigrationFailure;
  excludedFromRun?: boolean;
  // The UI localizes planned skips separately from transaction errors.
  nativeSkipReason?:
    | 'keptByUser'
    | IMigrationSweepHold
    | 'nativeBalanceBelowFee';
  errorMessage?: string;
};

export type IKeylessMigrationChainPlan = {
  groupKey: string;
  networkId: string;
  networkName: string;
  networkLogoURI?: string;
  sourceAccountId: string;
  sourceAccountName: string;
  sourceAddress: string;
  targetAccountId?: string;
  targetAddress?: string;
  nativeSymbol: string;
  nativeBalance: string;
  estimatedTotalGasNative: string;
  usesSubsidy: boolean;
  insufficientGas: boolean;
  requiredEmergencyNativeGasAmount?: string;
  unsupportedTarget: boolean;
  items: IKeylessMigrationAssetItem[];
};

export type IKeylessNonDirectHoldingsSummary = {
  defiFiatValue: string;
  defiPositionCount: number;
  perpsEquityUsd: string;
  nftCount: number;
  hasAny: boolean;
};

export type IKeylessMigrationAccountOption = {
  id: string;
  idHash?: string;
  name: string;
  addressPreview?: string;
  existingNetworkCount?: number;
  cachedTotalFiatValueUsd?: string;
  isIndexedAccount: boolean;
};

export type IKeylessMigrationNetworkOption = {
  id: string;
  name: string;
  shortName: string;
  logoURI?: string;
  enabledByDefault: boolean;
  hasCachedBalance?: boolean;
  cachedFiatValue?: string;
};

export type IKeylessMigrationFailedScan = {
  accountId: string;
  accountName: string;
  networkId: string;
  networkName: string;
  errorMessage: string;
};

/** Account checks on the same network may be both unfinished and unsuccessful. */
export type IKeylessMigrationNetworkIssue = {
  networkId: string;
  networkName: string;
  networkLogoURI?: string;
  failed: boolean;
  remaining: boolean;
  /** Display-only errors for the accounts that failed on this network. */
  failedScans?: IKeylessMigrationFailedScan[];
};

/** Display-only information outside the transaction queue. */
export type IKeylessMigrationReview = {
  networks: IKeylessMigrationNetworkIssue[];
  holdings?: IKeylessNonDirectHoldingsSummary;
  assets: Pick<
    IKeylessMigrationAssetItem,
    | 'id'
    | 'networkId'
    | 'networkName'
    | 'networkLogoURI'
    | 'sourceAccountName'
    | 'sourceAddress'
    | 'sourceDeriveLabel'
    | 'symbol'
    | 'balanceParsed'
    | 'fiatValue'
    | 'status'
    | 'unsupportedTargetReason'
  >[];
};

/** Read-only scan details. Filtered tokens must never enter a transfer plan. */
export type IKeylessMigrationFilteredToken = Pick<
  IKeylessMigrationAssetItem,
  | 'id'
  | 'networkId'
  | 'networkName'
  | 'networkLogoURI'
  | 'sourceAccountId'
  | 'sourceAccountName'
  | 'sourceAddress'
  | 'sourceDeriveLabel'
  | 'tokenAddress'
  | 'symbol'
  | 'name'
  | 'logoURI'
  | 'balanceParsed'
> & { fiatValue?: string };

export type IKeylessMigrationScanResult = {
  sourceWalletId: string;
  sourceWalletName: string;
  assets: IKeylessMigrationAssetItem[];
  nonDirectHoldings: IKeylessNonDirectHoldingsSummary;
  totalFiatValue: string;
  scannedAt: number;
  isPartial?: boolean;
  /** Unique positive-balance tokens excluded by risk filtering, across checked addresses. */
  filteredRiskyCount?: number;
  filteredRiskyTokens?: IKeylessMigrationFilteredToken[];
  /** Processed account/network checks, including those in failedScans. */
  scannedCount?: number;
  scanTotalCount?: number;
  failedScans?: IKeylessMigrationFailedScan[];
  remainingNetworkIds?: string[];
  networkIssues?: IKeylessMigrationNetworkIssue[];
};

/** Original scan selection and outstanding work, independent of transfer selection. */
export type IMigrationScanScope = {
  networkIds?: string[];
  remainingNetworkIds?: string[];
  sourceIndexedAccountIds?: string[];
  skipAutoCreateMissingAccounts?: boolean;
};

export type IKeylessMigrationPlan = {
  planId: string;
  scanScope?: IMigrationScanScope;
  sourceWalletId: string;
  sourceWalletName: string;
  sourceAccountCount?: number;
  targetWalletId: string;
  targetWalletName: string;
  targetIndexedAccountId?: string;
  targetAccountId?: string;
  targetAccountName?: string;
  targetAccountIdHash?: string;
  chains: IKeylessMigrationChainPlan[];
  items: IKeylessMigrationAssetItem[];
  nonDirectHoldings: IKeylessNonDirectHoldingsSummary;
  requiresOneKeyIdLoginForSubsidy: boolean;
  hasNativeGasItems: boolean;
  hasNonNativeTokenItems: boolean;
  totalItemCount: number;
  readyItemCount: number;
  insufficientGasChainCount: number;
  unsupportedChainCount: number;
  totalFiatValue: string;
  createdAt: number;
  feeEstimatedAt?: number;
  isFeeEstimated?: boolean;
  excludedItemIds?: string[];
  skipSubsidy?: boolean;
  // Snapshots for display. Never a source of executable transfer data.
  previousItems?: IKeylessMigrationAssetItem[];
  feeChoices?: { id: string; checked: boolean }[];
  /** Switching development modes can change the available fee budget. */
  hasModeHistory?: boolean;
  signOnly?: boolean;
  retainedNative?: IKeylessMigrationAssetItem[];
};

export type IKeylessMigrationProgress = {
  phase: EKeylessMigrationPhase;
  planId?: string;
  scanScope?: IMigrationScanScope;
  sourceWalletId?: string;
  targetWalletId?: string;
  targetIndexedAccountId?: string;
  /** Successful account/network checks across the entire scan. */
  scanScannedCount: number;
  scanTotalCount: number;
  /** Checks still in flight or queued in this run, excluding other failures. */
  scanPendingCount?: number;
  scanCurrentAccountName?: string;
  scanCurrentIndexedAccountId?: string;
  scanCurrentAccountIdHash?: string;
  /** Local imported accounts use the source picker's address-based avatar. */
  scanCurrentImportedAddress?: string;
  scanCurrentNetworkName?: string;
  scanCurrentNetworkId?: string;
  scanCurrentNetworkLogoURI?: string;
  /** During estimation, counts the selected assets, including failures and skips. */
  totalCount: number;
  completedCount: number;
  succeededCount: number;
  failedCount: number;
  skippedCount: number;
  currentItemId?: string;
  /** Fee estimates in flight, in the order shown on the fee page. */
  activeItemIds?: string[];
  estimateId?: string;
  /** Present only after the background verified this start request. */
  authorizedRequestId?: string;
  runItemIds?: string[];
  reservedHintCounts?: { reason: 'unselected' | 'failed'; count: number }[];
  retainedNative?: IKeylessMigrationAssetItem[];
  includeNativeGasSweep?: boolean;
  /** This execution signs locally without broadcasting, including retries. */
  signOnly?: boolean;
  /** During estimation, only items already processed for this plan. */
  items: IKeylessMigrationAssetItem[];
  /** Only present after execution ends. Never used for signing, counts or retries. */
  review?: IKeylessMigrationReview;
  errorMessage?: string;
};

export type IKeylessMigrationTargetRecipient = {
  networkId: string;
  accountId?: string;
  address?: string;
  unsupported: boolean;
  unsupportedTargetReason?: IKeylessMigrationTargetIssue;
};

export type IKeylessMigrationWalletMissingAddresses = {
  walletId: string;
  walletName: string;
  role: 'source' | 'target';
  isHwWallet: boolean;
  isQrWallet: boolean;
  indexedAccountIds: string[];
  missingAccountCount: number;
  missingNetworkIds: string[];
  missingPairCount: number;
  // Available account/network/derivation pairs within this migration.
  existingAddressCount: number;
  // Distinct networks covered by at least one of those pairs in this wallet.
  existingNetworkCount?: number;
  selectedAccountCount?: number;
  targetAccountId?: string;
  accountName?: string;
  accountIdHash?: string;
};

export type IKeylessMigrationMissingAddressesSummary = {
  hasMissing: boolean;
  source?: IKeylessMigrationWalletMissingAddresses;
  target?: IKeylessMigrationWalletMissingAddresses;
  totalMissingPairCount: number;
};

export type IKeylessMigrationCompleteWalletAddressesResult = {
  walletId: string;
  addedCount: number;
  failedCount: number;
  remainingMissingNetworkIds: string[];
  errorMessage?: string;
};
