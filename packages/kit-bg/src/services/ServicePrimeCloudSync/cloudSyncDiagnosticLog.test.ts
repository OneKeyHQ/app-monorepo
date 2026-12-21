import { EPrimeCloudSyncDataType } from '@onekeyhq/shared/src/consts/primeConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { EOneKeyErrorClassNames } from '@onekeyhq/shared/src/errors/types/errorTypes';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type { ICloudSyncCheckServerStatusResult } from '@onekeyhq/shared/types/prime/primeCloudSyncTypes';

import {
  extractSafeAccountSnapshotMetadata,
  extractSafeCloudSyncErrorInfo,
  extractSafeReconciliationContractFields,
  logCloudSyncAccountSnapshotUnsupported,
  logCloudSyncApplyTiming,
  logCloudSyncCheckSummary,
  logCloudSyncLegacyCleanup,
  logCloudSyncReconciliationFinished,
  resetCloudSyncDiagnosticLogBudgetForTest,
  summarizeCloudSyncCheckResponse,
} from './cloudSyncDiagnosticLog';

describe('cloudSyncDiagnosticLog', () => {
  beforeEach(() => {
    resetCloudSyncDiagnosticLogBudgetForTest();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('aggregates check response counts, tombstones, and ciphertext bytes by dataType without leaking raw fields', () => {
    const response: ICloudSyncCheckServerStatusResult = {
      pwdHash: 'keyless-secret-hash',
      serverTime: 1_700_000_000_000,
      deleted: ['deleted-key-1'],
      obsoleted: ['obsoleted-key-1', 'obsoleted-key-2'],
      diff: [
        {
          key: 'account-key-1',
          dataType: EPrimeCloudSyncDataType.Account,
          data: 'a'.repeat(1200),
          dataTimestamp: 1,
          isDeleted: false,
          pwdHash: 'keyless-secret-hash',
        },
        {
          key: 'account-key-2',
          dataType: EPrimeCloudSyncDataType.Account,
          data: 'b'.repeat(300),
          dataTimestamp: 2,
          isDeleted: true,
          pwdHash: 'keyless-secret-hash',
        },
      ],
      updated: [
        {
          key: 'qr-key-1',
          dataType: EPrimeCloudSyncDataType.QrWallet,
          data: 'c'.repeat(500),
          dataTimestamp: 3,
          isDeleted: false,
          pwdHash: 'keyless-secret-hash',
        },
        {
          key: 'unknown-key-1',
          dataType: 'CustomSensitiveType' as EPrimeCloudSyncDataType,
          data: 'd'.repeat(100),
          dataTimestamp: 4,
          isDeleted: false,
          pwdHash: 'keyless-secret-hash',
        },
      ],
    };

    const summary = summarizeCloudSyncCheckResponse(response);

    expect(summary).toEqual({
      diffCount: 2,
      updatedCount: 2,
      deletedCount: 1,
      obsoletedCount: 2,
      responseDataBytes: 2100,
      responseDeletedItemCount: 1,
      byType: {
        [EPrimeCloudSyncDataType.Account]: {
          count: 2,
          deleted: 1,
          bytes: 1500,
        },
        [EPrimeCloudSyncDataType.QrWallet]: {
          count: 1,
          deleted: 0,
          bytes: 500,
        },
        Unknown: {
          count: 1,
          deleted: 0,
          bytes: 100,
        },
      },
    });
    const serialized = JSON.stringify(summary);
    expect(serialized).not.toContain('keyless-secret-hash');
    expect(serialized).not.toContain('account-key-1');
    expect(serialized).not.toContain('CustomSensitiveType');
  });

  it('extracts safe error metadata without leaking raw message text', () => {
    expect(
      extractSafeCloudSyncErrorInfo({
        className: EOneKeyErrorClassNames.AxiosNetworkError,
        code: 'ECONNABORTED',
        response: { status: 504 },
        message: 'secret payload 0xdeadbeef',
      }),
    ).toEqual({
      httpStatus: 504,
      errorClass: EOneKeyErrorClassNames.AxiosNetworkError,
      errorCode: 'ECONNABORTED',
      timeout: true,
    });

    expect(
      extractSafeCloudSyncErrorInfo({
        className: EOneKeyErrorClassNames.AxiosNetworkError,
        code: 'ERR_NETWORK',
        message: 'Network Error',
      }),
    ).toEqual({
      errorClass: EOneKeyErrorClassNames.AxiosNetworkError,
      errorCode: 'ERR_NETWORK',
      timeout: false,
    });

    expect(
      extractSafeCloudSyncErrorInfo({
        name: 'Error with spaces and secret',
        code: 'unsafe-code-with-secret',
        httpStatusCode: 999,
      }),
    ).toEqual({
      timeout: false,
    });
  });

  it('validates and bounds server reconciliation contract fields before logging', () => {
    expect(
      extractSafeReconciliationContractFields({
        hasMore: true,
        maxItems: 500,
        maxBytes: 1024 * 1024,
      }),
    ).toEqual({
      serverHasMore: true,
      serverMaxItems: 500,
      serverMaxBytes: 1024 * 1024,
    });

    expect(
      extractSafeReconciliationContractFields({
        hasMore: 'wallet-secret-token',
        maxItems: 999_999,
        maxBytes: 'echoed-credential',
      }),
    ).toEqual({});

    expect(
      extractSafeReconciliationContractFields({
        hasMore: false,
        maxItems: 0,
        maxBytes: 4 * 1024 * 1024 + 1,
      }),
    ).toEqual({
      serverHasMore: false,
    });
  });

  it('skips routine small fast logs and rate-limits repeated diagnostic bursts with suppressedCount', () => {
    let now = 1_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    const checkSpy = jest
      .spyOn(defaultLogger.cloudSync.reconciliation, 'checkSummary')
      .mockImplementation((params) => params);
    const applySpy = jest
      .spyOn(defaultLogger.cloudSync.reconciliation, 'applyTiming')
      .mockImplementation((params) => params);
    const finishedSpy = jest
      .spyOn(defaultLogger.cloudSync.reconciliation, 'reconciliationFinished')
      .mockImplementation((params) => params);

    // Routine small fast check/apply/reconciliation should not emit logs.
    logCloudSyncCheckSummary({
      isFullDBChecking: false,
      isKeylessCheck: true,
      reconciliationRequested: false,
      hasServerReconciliationContract: false,
      durationMs: 120,
      localItemCount: 2,
      onlyCheckLocalDataTypeCount: 12,
      diffCount: 1,
      updatedCount: 0,
      deletedCount: 0,
      obsoletedCount: 0,
      responseDataBytes: 512,
      responseDeletedItemCount: 0,
      byType: {},
    });
    logCloudSyncApplyTiming({
      incomingCount: 2,
      deletedCount: 0,
      incomingDataBytes: 1024,
      totalDurationMs: 40,
      applied: 2,
      skipped: 0,
      skippedAccountCount: 0,
      aborted: false,
      failed: false,
    });
    logCloudSyncReconciliationFinished({
      status: 'complete',
      reason: 'finished',
      durationMs: 200,
      requests: 1,
      rounds: 1,
      received: 3,
      applied: 3,
      uploaded: 0,
      failures: 0,
      progress: true,
      lastSummaryBytes: 1024,
      localPoolTotalCount: 10,
      activeSpaceItemCount: 10,
      foreignDeletionCount: 0,
      foreignLiveProbeCount: 0,
      boundedCheckUnsupported: false,
      manualSync: false,
    });
    expect(checkSpy).not.toHaveBeenCalled();
    expect(applySpy).not.toHaveBeenCalled();
    expect(finishedSpy).not.toHaveBeenCalled();

    // Large payload bursts are capped at 10 per 5-minute window.
    for (let i = 0; i < 15; i += 1) {
      logCloudSyncCheckSummary({
        isFullDBChecking: true,
        isKeylessCheck: true,
        reconciliationRequested: true,
        hasServerReconciliationContract: false,
        durationMs: 2500,
        localItemCount: 10,
        onlyCheckLocalDataTypeCount: 2,
        diffCount: 80,
        updatedCount: 0,
        deletedCount: 0,
        obsoletedCount: 0,
        responseDataBytes: 2 * 1024 * 1024,
        responseDeletedItemCount: 10,
        byType: {},
      });
    }
    expect(checkSpy).toHaveBeenCalledTimes(10);

    // After the 5-minute window resets, the next log reports suppressedCount.
    now += 5 * 60_000 + 1;
    logCloudSyncCheckSummary({
      isFullDBChecking: true,
      isKeylessCheck: true,
      reconciliationRequested: true,
      hasServerReconciliationContract: false,
      durationMs: 2500,
      localItemCount: 10,
      onlyCheckLocalDataTypeCount: 2,
      diffCount: 80,
      updatedCount: 0,
      deletedCount: 0,
      obsoletedCount: 0,
      responseDataBytes: 2 * 1024 * 1024,
      responseDeletedItemCount: 10,
      byType: {},
    });
    expect(checkSpy).toHaveBeenCalledTimes(11);
    expect(checkSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ suppressedCount: 5 }),
    );
  });

  it('swallows logger failures so diagnostics never interrupt sync', () => {
    const spy = jest
      .spyOn(defaultLogger.cloudSync.reconciliation, 'checkSummary')
      .mockImplementation(() => {
        throw new OneKeyLocalError('logger failed');
      });

    expect(() =>
      logCloudSyncCheckSummary({
        isFullDBChecking: true,
        isKeylessCheck: true,
        reconciliationRequested: true,
        hasServerReconciliationContract: false,
        durationMs: 3000,
        localItemCount: 10,
        onlyCheckLocalDataTypeCount: 2,
        diffCount: 1,
        updatedCount: 0,
        deletedCount: 0,
        obsoletedCount: 0,
        responseDataBytes: 128 * 1024,
        responseDeletedItemCount: 0,
        byType: {},
      }),
    ).not.toThrow();
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('extracts only allowlisted snapshot metadata and redacts sensitive values placed inside metadata fields', () => {
    const metadata = extractSafeAccountSnapshotMetadata({
      dataType: EPrimeCloudSyncDataType.Account,
      rawKey: 'Account >> public-account:secret-key',
      payload: {
        accountId: 'public-account:secret-id',
        name: 'My Secret Account',
        publicAccountSnapshot: {
          schema: 'onekey-public-account',
          version: 5,
          capabilities: ['wallet-accounts-v5', 'extra-cap'],
          z: 'compressed-secret-payload',
          wallet: { kind: 'hardware', xfp: 'deadbeef' },
          account: {
            impl: 'evm',
            address: '0x1234567890abcdef',
            pub: '02abcdef',
            xpub: 'xpub661MyMwAqRbc',
            name: 'Vault #1',
          },
        },
      },
    });

    expect(metadata).toEqual({
      schema: 'onekey-public-account',
      version: 5,
      cap: 'wallet-accounts-v5',
      walletKind: 'hardware',
      impl: 'evm',
    });

    const hostile = extractSafeAccountSnapshotMetadata({
      payload: {
        publicAccountSnapshot: {
          schema: '0x1234567890abcdef1234567890abcdef12345678',
          version: 9,
          capabilities: ['a'.repeat(64)],
          wallet: { kind: 'secret-wallet-name' },
          account: { impl: 'MySavingsAccount' },
        },
      },
    });
    expect(hostile).toEqual({
      schema: 'unknown',
      version: 9,
      cap: 'unknown',
      walletKind: 'other',
      impl: 'unknown',
    });
    const serialized = JSON.stringify({ metadata, hostile });
    expect(serialized).not.toContain('secret');
    expect(serialized).not.toContain('0x1234567890abcdef');
    expect(serialized).not.toContain('a'.repeat(64));
    expect(serialized).not.toContain('MySavingsAccount');
  });

  it('skips legacyCleanup log when idle and emits when cleanup or needsUpdate occurs', () => {
    const cleanupSpy = jest
      .spyOn(defaultLogger.cloudSync.reconciliation, 'legacyCleanup')
      .mockImplementation(() => ({}) as never);
    const unsupportedSpy = jest
      .spyOn(
        defaultLogger.cloudSync.reconciliation,
        'accountSnapshotUnsupported',
      )
      .mockImplementation(() => ({}) as never);

    logCloudSyncLegacyCleanup({
      poolCount: 20,
      obsoleteCount: 0,
      removedCount: 0,
      removeFailed: false,
      spaceMatches: true,
      storedNeedsUpdate: 0,
      atomNeedsUpdate: 0,
      prunedCount: 0,
      prunedNeedsUpdate: 0,
      remainingNeedsUpdate: 0,
    });
    expect(cleanupSpy).not.toHaveBeenCalled();

    logCloudSyncLegacyCleanup({
      poolCount: 20,
      obsoleteCount: 2,
      removedCount: 2,
      removeFailed: false,
      spaceMatches: true,
      storedNeedsUpdate: 2,
      atomNeedsUpdate: 2,
      prunedCount: 2,
      prunedNeedsUpdate: 2,
      remainingNeedsUpdate: 0,
    });
    expect(cleanupSpy).toHaveBeenCalledTimes(1);

    logCloudSyncAccountSnapshotUnsupported({
      source: 'syncToScene',
      schema: 'onekey-public-account',
      version: 5,
      cap: 'wallet-accounts-v5',
      itemFlags: 'up',
    });
    expect(unsupportedSpy).toHaveBeenCalledTimes(1);
  });
});
