import { EOneKeyErrorClassNames } from '@onekeyhq/shared/src/errors/types/errorTypes';

import { BaseScene } from '../../../base/baseScene';
import { LogToLocal } from '../../../base/decorators';
import { redactErrorMessageForLocalLog } from '../../../utils/redactErrorMessage';

export type IKeylessMigrationWalletType =
  | 'keyless'
  | 'hd'
  | 'hw'
  | 'qr'
  | 'imported'
  | 'other';

export type IMigrationReconciliationStage =
  | 'readRecord'
  | 'getVault'
  | 'resolveBroadcast';

export type IKeylessMigrationLogError = {
  errorName?: string;
  errorCode?: number | string;
  errorMessage?: string;
};

const MAX_LOGGED_NETWORK_IDS = 10;

// Providers may put credentials or account identifiers in metadata, even
// strings that look like ordinary error names. Only log known categories.
const diagnosticNames = new Set<string>([
  ...Object.values(EOneKeyErrorClassNames),
  'Error',
  'TypeError',
  'RangeError',
  'ReferenceError',
  'SyntaxError',
  'AbortError',
  'AxiosError',
  'CanceledError',
  'TimeoutError',
  'NetworkError',
  'MigrationInterrupted',
]);
const diagnosticCodes = new Set([
  'ECONNABORTED',
  'ECONNRESET',
  'ETIMEDOUT',
  'ERR_BAD_REQUEST',
  'ERR_BAD_RESPONSE',
  'ERR_CANCELED',
  'ERR_NETWORK',
  'INSUFFICIENT_FUNDS',
  'NONCE_EXPIRED',
  'ACTION_REJECTED',
  'CALL_EXCEPTION',
  'NETWORK_ERROR',
  'SERVER_ERROR',
  'TIMEOUT',
]);

function safeErrorLabel(
  value: string | undefined,
  allowed: ReadonlySet<string>,
) {
  if (!value) return undefined;
  return allowed.has(value) ? value : '[redacted]';
}

export function capLoggedNetworkIds(
  networkIds: string[],
  limit = MAX_LOGGED_NETWORK_IDS,
): string[] {
  const unique = Array.from(new Set(networkIds.filter(Boolean)));
  if (unique.length <= limit) {
    return unique;
  }
  return [...unique.slice(0, limit), `...+${unique.length - limit}`];
}

export function buildKeylessMigrationLogError(
  error: unknown,
): IKeylessMigrationLogError {
  if (error === undefined || error === null) {
    return {};
  }
  if (typeof error === 'string') {
    return {
      errorMessage: redactErrorMessageForLocalLog(error),
    };
  }
  const e = error as {
    name?: unknown;
    className?: unknown;
    code?: unknown;
    key?: unknown;
    message?: unknown;
  };
  const pickString = (value: unknown) =>
    typeof value === 'string' && value.trim() ? value.trim() : undefined;
  const rawMessage = pickString(e.message) ?? pickString(e.key);
  const code = pickString(e.code);
  const safeCode =
    code && /^-?\d{1,12}$/.test(code)
      ? code
      : safeErrorLabel(code, diagnosticCodes);
  return {
    errorName: safeErrorLabel(
      pickString(e.className) ?? pickString(e.name),
      diagnosticNames,
    ),
    errorCode: typeof e.code === 'number' ? e.code : safeCode,
    errorMessage: redactErrorMessageForLocalLog(rawMessage),
  };
}

export type IKeylessMigrationCreateFinishedPayload = {
  role: 'source' | 'target';
  walletType: IKeylessMigrationWalletType;
  durationMs: number;
  addedCount: number;
  failedCount: number;
  remainingMissingNetworks: string[];
  failedNetworks: string[];
} & IKeylessMigrationLogError;

export type IKeylessMigrationScanFinishedPayload = {
  status: 'completed' | 'partial' | 'cancelled' | 'failed';
  durationMs: number;
  scannedCount: number;
  scanTotalCount: number;
  assetCount: number;
  filteredRiskyCount: number;
  failedNetworkIds: string[];
  remainingNetworkIds: string[];
  hasNonDirectHoldings: boolean;
} & IKeylessMigrationLogError;

export type IKeylessMigrationPlanBuiltPayload = {
  planId: string;
  durationMs: number;
  chainCount: number;
  totalItemCount: number;
  readyItemCount: number;
  insufficientGasNetworks: string[];
  subsidizedNetworks: string[];
  unsupportedNetworks: string[];
  feeEstimateFailedNetworks: string[];
  requiresLoginForSubsidy: boolean;
};

export type IKeylessMigrationExecutionFinishedPayload = {
  planId: string;
  signOnly: boolean;
  phase: string;
  durationMs: number;
  succeededCount: number;
  failedCount: number;
  skippedCount: number;
};

export class KeylessMigrationScene extends BaseScene {
  @LogToLocal({ level: 'info' })
  public flowOpened(
    params: {
      resumedExecuting: boolean;
      isPrimeLoggedIn?: boolean;
      autoLoginStatus?: 'skipped' | 'succeeded' | 'failed';
    } & IKeylessMigrationLogError,
  ) {
    return params;
  }

  @LogToLocal({ level: 'info' })
  public stepLoaded(params: {
    step: 1 | 2 | 3 | 4;
    walletType?: IKeylessMigrationWalletType;
    count: number;
    cachedHitCount?: number;
    durationMs: number;
  }) {
    return params;
  }

  @LogToLocal({ level: 'error' })
  public stepLoadFailed(
    params: {
      step: 1 | 2 | 3 | 4;
      walletType?: IKeylessMigrationWalletType;
      durationMs?: number;
    } & IKeylessMigrationLogError,
  ) {
    return params;
  }

  @LogToLocal({ level: 'info' })
  public missingAddressesChecked(params: {
    durationMs: number;
    usedFastPath: boolean;
    inputNetworkCount: number;
    filteredOutCount: number;
    sourceFilteredOutCount: number;
    targetFilteredOutCount: number;
    sourceMissingPairs: number;
    sourceMissingNetworks: string[];
    targetMissingPairs: number;
    targetMissingNetworks: string[];
  }) {
    return params;
  }

  @LogToLocal({ level: 'warn' })
  public missingAddressesCheckFailed(
    params: {
      stage: 'step4Next' | 'step5Load' | 'postCreateRecheck';
      durationMs?: number;
    } & IKeylessMigrationLogError,
  ) {
    return params;
  }

  @LogToLocal({ level: 'info' })
  public missingAddressesCreateStarted(params: {
    role: 'source' | 'target';
    walletType: IKeylessMigrationWalletType;
    networkCount: number;
    pairCount: number;
    accountCount: number;
  }) {
    return params;
  }

  @LogToLocal({ level: 'info' })
  public missingAddressesCreateFinished(
    params: IKeylessMigrationCreateFinishedPayload,
  ) {
    return params;
  }

  @LogToLocal({ level: 'warn' })
  public missingAddressesCreatePartial(
    params: IKeylessMigrationCreateFinishedPayload,
  ) {
    return params;
  }

  @LogToLocal({ level: 'info' })
  public addressSetupUserAction(params: {
    action: 'cancel' | 'retry' | 'continueWithMissing';
    remainingCount?: number;
  }) {
    return params;
  }

  @LogToLocal({ level: 'info' })
  public scanStarted(params: {
    accountCount: number;
    selectedNetworkCount: number;
    totalEntries: number;
    skipAutoCreate: boolean;
  }) {
    return params;
  }

  @LogToLocal({ level: 'warn' })
  public scanEntryFailed(
    params: {
      networkId: string;
      durationMs: number;
    } & IKeylessMigrationLogError,
  ) {
    return params;
  }

  @LogToLocal({ level: 'warn' })
  public nonDirectHoldingsProbeFailed(
    params: {
      category: 'defi' | 'perps' | 'nft';
    } & IKeylessMigrationLogError,
  ) {
    return params;
  }

  @LogToLocal({ level: 'info' })
  public scanFinished(params: IKeylessMigrationScanFinishedPayload) {
    return params;
  }

  @LogToLocal({ level: 'warn' })
  public scanFinishedWithIssues(params: IKeylessMigrationScanFinishedPayload) {
    return params;
  }

  @LogToLocal({ level: 'warn' })
  public targetRecipientUnsupported(
    params: {
      targetWalletType: IKeylessMigrationWalletType;
      networkId: string;
      reason: string;
    } & IKeylessMigrationLogError,
  ) {
    return params;
  }

  @LogToLocal({ level: 'info' })
  public planBuilt(params: IKeylessMigrationPlanBuiltPayload) {
    return params;
  }

  @LogToLocal({ level: 'warn' })
  public planBuiltWithIssues(params: IKeylessMigrationPlanBuiltPayload) {
    return params;
  }

  @LogToLocal({ level: 'info' })
  public previewUserAction(
    params: {
      planId?: string;
      action:
        | 'sweepWithNative'
        | 'keepNativeGas'
        | 'openEmergencyTopUp'
        | 'loginSubsidy'
        | 'loginSubsidyFailed'
        | 'skipSubsidyLogin'
        | 'rescanNetworks'
        | 'planExpired'
        | 'proceedToPreTransfer'
        | 'confirmNonDirectHoldings';
    } & IKeylessMigrationLogError,
  ) {
    return params;
  }

  @LogToLocal({ level: 'info' })
  public executionStarted(params: {
    planId: string;
    signOnly: boolean;
    totalCount: number;
    executableCount: number;
    includeNativeGasSweep: boolean;
    targetWalletType: IKeylessMigrationWalletType;
  }) {
    return params;
  }

  @LogToLocal({ level: 'info' })
  public executionAuthResult(
    params: {
      planId: string;
      status: 'verified' | 'cancelled' | 'failed';
      durationMs: number;
    } & IKeylessMigrationLogError,
  ) {
    return params;
  }

  @LogToLocal({ level: 'warn' })
  public executionAuthFailed(
    params: {
      planId: string;
      status: 'cancelled' | 'failed';
      durationMs: number;
    } & IKeylessMigrationLogError,
  ) {
    return params;
  }

  @LogToLocal({ level: 'info' })
  public executionItemSucceeded(params: {
    planId: string;
    signOnly: boolean;
    networkId: string;
    isNative: boolean;
    isNativeMaxSweep: boolean;
    payer: string;
    usesTronSubsidy: boolean;
    durationMs: number;
    hasTxid: boolean;
  }) {
    return params;
  }

  @LogToLocal({ level: 'warn' })
  public executionItemSkipped(params: {
    planId: string;
    networkId: string;
    isNative: boolean;
    isNativeMaxSweep: boolean;
    skipReason: string;
  }) {
    return params;
  }

  @LogToLocal({ level: 'warn' })
  public broadcastReconciliationFailed(
    params: { stage: IMigrationReconciliationStage } & Pick<
      IKeylessMigrationLogError,
      'errorName' | 'errorCode'
    >,
  ) {
    return params;
  }

  @LogToLocal({ level: 'warn' })
  public evmReceiptRpcFailed(
    params: { networkId: string } & Pick<
      IKeylessMigrationLogError,
      'errorName' | 'errorCode'
    >,
  ) {
    return params;
  }

  @LogToLocal({ level: 'info' })
  public sweepConfirmationFinished(params: {
    planId: string;
    stage: 'review' | 'execution';
    status: 'completed' | 'interrupted' | 'error';
    checked: number;
    held: number;
    reverted: number;
    durationMs: number;
  }) {
    return params;
  }

  @LogToLocal({ level: 'error' })
  public executionItemFailed(
    params: {
      planId: string;
      networkId: string;
      isNative: boolean;
      isNativeMaxSweep: boolean;
      payer: string;
      usesTronSubsidy: boolean;
      failedStage: 'nativeRecheck' | 'buildTx' | 'signAndSend';
      durationMs: number;
    } & IKeylessMigrationLogError,
  ) {
    return params;
  }

  @LogToLocal({ level: 'info' })
  public executionFinished(params: IKeylessMigrationExecutionFinishedPayload) {
    return params;
  }

  @LogToLocal({ level: 'warn' })
  public executionFinishedWithIssues(
    params: IKeylessMigrationExecutionFinishedPayload,
  ) {
    return params;
  }

  @LogToLocal({ level: 'info' })
  public executionRetryStarted(params: { planId: string; retryCount: number }) {
    return params;
  }

  @LogToLocal({ level: 'warn' })
  public executionCancelled(params: { planId: string }) {
    return params;
  }

  @LogToLocal({ level: 'warn' })
  public switchTargetWalletFailed(
    params: {
      targetWalletType: IKeylessMigrationWalletType;
    } & IKeylessMigrationLogError,
  ) {
    return params;
  }

  @LogToLocal({ level: 'info' })
  public flowExitedByUser(params: { stepOrPhase: string; planId?: string }) {
    return params;
  }

  @LogToLocal({ level: 'warn' })
  public operationSlowWarning(params: {
    stage: 'batchCreateAccounts' | 'scanFetchTokens' | 'signAndSend';
    networkId?: string;
    elapsedMs: number;
    planId?: string;
  }) {
    return params;
  }
}
