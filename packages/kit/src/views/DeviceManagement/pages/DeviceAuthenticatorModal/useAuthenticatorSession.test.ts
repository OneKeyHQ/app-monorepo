/** @jest-environment jsdom */

import { act, renderHook, waitFor } from '@testing-library/react';
import { AppState } from 'react-native';

import { HardwareTotpError } from '@onekeyhq/kit-bg/src/services/ServiceHardware/ServiceHardwareTotpManager';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import {
  MAX_EXPORT_QR_URI_BYTES,
  TOTP_MAX_SECRET_BYTES,
  encodeGoogleAuthenticatorMigrationUri,
  measureExportQrUriBytes,
  parseTotpMigrationQr,
} from '@onekeyhq/shared/src/utils/totpMigrationUtils';

import {
  EXPORT_SESSION_TTL_MS,
  useAuthenticatorSession,
} from './useAuthenticatorSession';

import type {
  IAuthenticatorHardwareClient,
  IAuthenticatorSnapshotStorage,
} from './useAuthenticatorSession';

function createMemoryStorage(): IAuthenticatorSnapshotStorage & {
  store: Map<string, string>;
} {
  const store = new Map<string, string>();
  return {
    store,
    getItem: jest.fn(async (key: string) => store.get(key) ?? null),
    setItem: jest.fn(async (key: string, value: string) => {
      store.set(key, value);
    }),
  };
}

const SECRET_HEX_A = '11223344556677889900';
const SECRET_HEX_B = '5566778899aabbccdde0';
const SECRET_HEX_C = '99aabbccddeeff001122';
const SECRET_HEX_HELLO = '48656c6c6f21deadbeef';

function createMockClient(overrides?: Partial<IAuthenticatorHardwareClient>) {
  return {
    getDeviceTotpStatus: jest.fn<
      ReturnType<IAuthenticatorHardwareClient['getDeviceTotpStatus']>,
      Parameters<IAuthenticatorHardwareClient['getDeviceTotpStatus']>
    >(async () => ({
      usedCount: 47,
      maxCount: 50,
      remainingCount: 3,
      isFull: false,
    })),
    importDeviceTotpAccounts: jest.fn<
      ReturnType<IAuthenticatorHardwareClient['importDeviceTotpAccounts']>,
      Parameters<IAuthenticatorHardwareClient['importDeviceTotpAccounts']>
    >(async ({ accounts }) => ({
      importedCount: accounts.length,
      nextUnknown: false,
      usedCount: 47 + accounts.length,
      maxCount: 50,
      batchId: 1,
    })),
    exportDeviceTotpAccounts: jest.fn<
      ReturnType<IAuthenticatorHardwareClient['exportDeviceTotpAccounts']>,
      Parameters<IAuthenticatorHardwareClient['exportDeviceTotpAccounts']>
    >(async () => ({
      total: 3,
      batchId: 2,
      accounts: [
        {
          recordId: 0,
          issuer: 'Google',
          account: 'work@example.com',
          secretHex: SECRET_HEX_A,
          algorithm: 'SHA1' as const,
          digits: 6 as const,
          period: 30,
        },
        {
          recordId: 1,
          issuer: 'Google',
          account: 'work@example.com',
          secretHex: SECRET_HEX_HELLO,
          algorithm: 'SHA1' as const,
          digits: 6 as const,
          period: 30,
        },
        {
          recordId: 2,
          issuer: 'Slack',
          account: 'team@example.com',
          secretHex: SECRET_HEX_C,
          algorithm: 'SHA1' as const,
          digits: 6 as const,
          period: 30,
        },
      ],
    })),
    syncDeviceTime: jest.fn<
      ReturnType<IAuthenticatorHardwareClient['syncDeviceTime']>,
      Parameters<IAuthenticatorHardwareClient['syncDeviceTime']>
    >(async () => ({
      syncedTimestamp: 1_796_200_555,
      applied: true,
      mode: 'manual_confirm' as const,
    })),
    getDeviceTime: jest.fn(async () => ({
      unixSecond: 1_796_000_000,
      lastSyncSecond: 0,
      hasSynced: false,
    })),
    cancel: jest.fn(async () => undefined),
    isHardwareDeviceConnected: jest.fn(async () => true),
    ...overrides,
  };
}

describe('useAuthenticatorSession', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('does not poll hardware automatically on mount and hydrates persisted non-sensitive metadata', async () => {
    const client = createMockClient();
    const storage = createMemoryStorage();

    // First session: mount should make zero hardware calls until user initiates an action.
    const first = renderHook(() =>
      useAuthenticatorSession({ connectId: 'pro2-1', client, storage }),
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(client.getDeviceTotpStatus).not.toHaveBeenCalled();
    expect(client.getDeviceTime).not.toHaveBeenCalled();
    expect(first.result.current.state.status).toBeNull();

    // User manually refreshes status: fetches live quota & time and persists snapshot.
    await act(async () => {
      await first.result.current.actions.refreshStatus({ interactive: true });
    });
    expect(client.getDeviceTotpStatus).toHaveBeenCalledTimes(1);
    expect(client.getDeviceTime).toHaveBeenCalledTimes(1);
    expect(first.result.current.state.status?.usedCount).toBe(47);
    expect(first.result.current.state.deviceTime?.hasSynced).toBe(false);
    expect(storage.setItem).toHaveBeenCalled();

    // Ensure no secret material is ever stored in persistence.
    const persistedValues = Array.from(storage.store.values()).join('');
    expect(persistedValues).not.toContain(SECRET_HEX_A);
    expect(persistedValues).not.toContain(SECRET_HEX_HELLO);

    first.unmount();

    // Second session: mounts with cached status & time immediately, still zero hardware calls.
    const secondClient = createMockClient();
    const second = renderHook(() =>
      useAuthenticatorSession({
        connectId: 'pro2-1',
        client: secondClient,
        storage,
      }),
    );
    await waitFor(() =>
      expect(second.result.current.state.status?.usedCount).toBe(47),
    );
    expect(second.result.current.state.deviceTime).toEqual({
      unixSecond: 1_796_000_000,
      lastSyncSecond: 0,
      hasSynced: false,
    });
    expect(secondClient.getDeviceTotpStatus).not.toHaveBeenCalled();
    expect(secondClient.getDeviceTime).not.toHaveBeenCalled();

    // Returning home also does not trigger unsolicited hardware polling.
    act(() => {
      second.result.current.actions.returnHome();
    });
    expect(secondClient.getDeviceTotpStatus).not.toHaveBeenCalled();
  });

  it('blocks opening camera when device already holds 50/50 accounts', async () => {
    const client = createMockClient({
      getDeviceTotpStatus: jest.fn(async () => ({
        usedCount: 50,
        maxCount: 50,
        remainingCount: 0,
        isFull: true,
      })),
    });

    const { result } = renderHook(() =>
      useAuthenticatorSession({
        connectId: 'pro2-1',
        client,
        storage: createMemoryStorage(),
      }),
    );

    expect(client.getDeviceTotpStatus).not.toHaveBeenCalled();

    await act(async () => {
      await result.current.actions.startImportFlow();
    });

    expect(result.current.state.status?.isFull).toBe(true);
    expect(result.current.state.step).toBe('import_full');
  });

  it('blocks 49 + 3 batch before requesting hardware confirmation (zero accounts written)', async () => {
    const client = createMockClient({
      getDeviceTotpStatus: jest.fn(async () => ({
        usedCount: 49,
        maxCount: 50,
        remainingCount: 1,
        isFull: false,
      })),
    });

    const { result } = renderHook(() =>
      useAuthenticatorSession({
        connectId: 'pro2-1',
        client,
        storage: createMemoryStorage(),
      }),
    );

    await act(async () => {
      await result.current.actions.startImportFlow();
    });
    expect(result.current.state.status?.usedCount).toBe(49);
    expect(result.current.state.step).toBe('import_scan');

    const threeAccountsQr = encodeGoogleAuthenticatorMigrationUri([
      {
        recordId: 0,
        issuer: 'A',
        account: '1@test.com',
        secretHex: SECRET_HEX_A,
        algorithm: 'SHA1',
        digits: 6,
        period: 30,
      },
      {
        recordId: 1,
        issuer: 'B',
        account: '2@test.com',
        secretHex: SECRET_HEX_B,
        algorithm: 'SHA1',
        digits: 6,
        period: 30,
      },
      {
        recordId: 2,
        issuer: 'C',
        account: '3@test.com',
        secretHex: SECRET_HEX_C,
        algorithm: 'SHA1',
        digits: 6,
        period: 30,
      },
    ]);

    await act(async () => {
      await result.current.actions.handleScannedQr(threeAccountsQr);
    });

    expect(result.current.state.step).toBe('import_insufficient');
    expect(result.current.state.importInsufficient).toEqual({
      requestedCount: 3,
      remainingCount: 1,
      usedCount: 49,
      maxCount: 50,
    });
    expect(client.importDeviceTotpAccounts).not.toHaveBeenCalled();
  });

  it('imports 47 + 3 without deduplication and clears transient secrets after commit', async () => {
    const client = createMockClient();
    const { result } = renderHook(() =>
      useAuthenticatorSession({
        connectId: 'pro2-1',
        client,
        storage: createMemoryStorage(),
      }),
    );

    await act(async () => {
      await result.current.actions.startImportFlow();
    });
    expect(result.current.state.status?.usedCount).toBe(47);

    const dupBatchQr = encodeGoogleAuthenticatorMigrationUri([
      {
        recordId: 0,
        issuer: 'Google',
        account: 'work@example.com',
        secretHex: SECRET_HEX_A,
        algorithm: 'SHA1',
        digits: 6,
        period: 30,
      },
      {
        recordId: 1,
        issuer: 'Google',
        account: 'work@example.com',
        secretHex: SECRET_HEX_A,
        algorithm: 'SHA1',
        digits: 6,
        period: 30,
      },
      {
        recordId: 2,
        issuer: 'GitHub',
        account: 'alex-dev',
        secretHex: SECRET_HEX_B,
        algorithm: 'SHA256',
        digits: 8,
        period: 30,
      },
    ]);

    await act(async () => {
      await result.current.actions.handleScannedQr(dupBatchQr);
    });

    expect(result.current.state.step).toBe('import_review');
    expect(result.current.state.importAccounts).toHaveLength(3);
    const firstSecretBytesRef =
      result.current.state.importAccounts[0].secretBytes;

    await act(async () => {
      await result.current.actions.confirmImportToDevice();
    });

    expect(client.importDeviceTotpAccounts).toHaveBeenCalledTimes(1);
    expect(
      (client.importDeviceTotpAccounts as jest.Mock).mock.calls[0][0].accounts,
    ).toHaveLength(3);
    expect(result.current.state.step).toBe('import_success');
    expect(result.current.state.importResult?.usedCount).toBe(50);
    expect(result.current.state.importAccounts).toHaveLength(0);
    // Secret bytes zeroed out after commit
    expect(Array.from(firstSecretBytesRef).every((b) => b === 0)).toBe(true);
  });

  it('exports via TotpExport, encodes strictly selected recordId into a valid static QR, and wipes on app background', async () => {
    let appStateListener: ((state: string) => void) | undefined;
    const originalAddEventListener = AppState.addEventListener;
    (AppState as unknown as { addEventListener: jest.Mock }).addEventListener =
      jest.fn((_type: string, fn: (state: string) => void) => {
        appStateListener = fn;
        return { remove: jest.fn() };
      });

    try {
      const client = createMockClient();
      const { result } = renderHook(() =>
        useAuthenticatorSession({
          connectId: 'pro2-1',
          client,
          storage: createMemoryStorage(),
        }),
      );

      // Before user initiates export, zero hardware calls occurred
      expect(client.exportDeviceTotpAccounts).not.toHaveBeenCalled();
      expect(client.getDeviceTotpStatus).not.toHaveBeenCalled();

      await act(async () => {
        await result.current.actions.startExportFlow();
      });
      expect(client.exportDeviceTotpAccounts).toHaveBeenCalledWith({
        connectId: 'pro2-1',
      });
      expect(result.current.state.step).toBe('export_select');
      expect(result.current.state.exportAccounts).toHaveLength(3);
      // Rendered state holds metadata only (no secretHex property)
      expect(
        'secretHex' in (result.current.state.exportAccounts[0] as object),
      ).toBe(false);

      // Select only recordId 1 (one of two duplicate-named entries)
      act(() => {
        result.current.actions.toggleExportAccount(1);
      });
      expect(result.current.state.selectedExportRecordIds).toEqual([1]);

      await act(async () => {
        await result.current.actions.generateExportQr();
      });
      expect(result.current.state.step).toBe('export_qr');
      expect(result.current.state.exportQrUri).toBeTruthy();

      // Verify generated QR URI decodes cleanly back to the selected account only
      const decoded = parseTotpMigrationQr(result.current.state.exportQrUri!);
      expect(decoded.ok).toBe(true);
      if (decoded.ok) {
        expect(decoded.accounts).toHaveLength(1);
        expect(decoded.accounts[0]).toMatchObject({
          issuer: 'Google',
          account: 'work@example.com',
          secretHex: SECRET_HEX_HELLO,
        });
      }

      // Moving app to background immediately wipes export QR and transient secret session,
      // and transitions to a persistent export_expired screen instead of silently dumping to home.
      act(() => {
        appStateListener?.('background');
      });
      expect(result.current.state.exportQrUri).toBeNull();
      expect(result.current.state.exportSessionActive).toBe(false);
      expect(result.current.state.exportAccounts).toHaveLength(0);
      expect(result.current.state.step).toBe('export_expired');
      expect(result.current.state.exportExpiredReason).toBe('background');
    } finally {
      (
        AppState as unknown as {
          addEventListener: typeof originalAddEventListener;
        }
      ).addEventListener = originalAddEventListener;
    }
  });

  it('ignores hardware disconnect during offline steps and interrupts only active hardware communication', async () => {
    let resolvePendingExport:
      | ((
          val: Awaited<
            ReturnType<IAuthenticatorHardwareClient['exportDeviceTotpAccounts']>
          >,
        ) => void)
      | undefined;

    const exportMock = jest
      .fn<
        ReturnType<IAuthenticatorHardwareClient['exportDeviceTotpAccounts']>,
        Parameters<IAuthenticatorHardwareClient['exportDeviceTotpAccounts']>
      >()
      // First call resolves immediately to enter export_select
      .mockResolvedValueOnce({
        total: 1,
        batchId: 1,
        accounts: [
          {
            recordId: 0,
            issuer: 'GitHub',
            account: 'alice@example.com',
            secretHex: SECRET_HEX_HELLO,
            algorithm: 'SHA1',
            digits: 6,
            period: 30,
          },
        ],
      })
      // Second call stays pending on export_confirm
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolvePendingExport = resolve;
          }),
      );

    const client = createMockClient({
      syncDeviceTime: jest.fn(async () => {
        throw new HardwareTotpError({
          kind: 'timeout',
          message: 'Device confirmation timed out.',
        });
      }),
      exportDeviceTotpAccounts: exportMock,
      isHardwareDeviceConnected: jest.fn(async () => false),
    });

    const { result } = renderHook(() =>
      useAuthenticatorSession({
        connectId: 'pro2-1',
        client,
        storage: createMemoryStorage(),
      }),
    );

    await act(async () => {
      await result.current.actions.startManualSyncTime();
    });
    expect(result.current.state.step).toBe('error');
    expect(result.current.state.errorInfo?.kind).toBe('timeout');

    // Enter import_scan and scan 1/2 multi-QR shard -> disconnect MUST NOT interrupt or wipe shard!
    await act(async () => {
      await result.current.actions.startImportFlow();
    });
    expect(result.current.state.step).toBe('import_scan');

    const shard0 = encodeGoogleAuthenticatorMigrationUri(
      [
        {
          recordId: 0,
          issuer: 'MultiA',
          account: 'a@example.com',
          secretHex: SECRET_HEX_A,
          algorithm: 'SHA1',
          digits: 6,
          period: 30,
        },
      ],
      { batchId: 888, batchSize: 2, batchIndex: 0 },
    );
    await act(async () => {
      await result.current.actions.handleScannedQr(shard0);
    });
    expect(result.current.state.importBatchProgress?.scannedIndices).toEqual([
      0,
    ]);

    act(() => {
      appEventBus.emit(
        EAppEventBusNames.HardwareConnectionStateUpdate,
        undefined,
      );
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.state.step).toBe('import_scan');
    expect(result.current.state.importBatchProgress?.scannedIndices).toEqual([
      0,
    ]);

    // Enter export_select -> disconnect MUST NOT interrupt selecting or viewing export QR codes!
    await act(async () => {
      await result.current.actions.startExportFlow();
    });
    expect(result.current.state.step).toBe('export_select');

    act(() => {
      appEventBus.emit(
        EAppEventBusNames.HardwareConnectionStateUpdate,
        undefined,
      );
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.state.step).toBe('export_select');
    expect(result.current.state.exportSessionActive).toBe(true);

    // Start second export (stays on export_confirm) -> disconnect DOES interrupt active RPC!
    let pendingPromise: Promise<void> | undefined;
    act(() => {
      pendingPromise = result.current.actions.startExportFlow();
    });
    expect(result.current.state.step).toBe('export_confirm');

    act(() => {
      appEventBus.emit(
        EAppEventBusNames.HardwareConnectionStateUpdate,
        undefined,
      );
    });

    await waitFor(() => {
      expect(result.current.state.step).toBe('error');
      expect(result.current.state.errorInfo?.kind).toBe('disconnected');
      expect(result.current.state.exportSessionActive).toBe(false);
    });

    // Cleanly settle the orphaned promise
    await act(async () => {
      resolvePendingExport?.({ total: 0, batchId: 2, accounts: [] });
      await pendingPromise;
    });
  });

  it('tracks independent statusUpdatedAt and deviceTimeUpdatedAt timestamps across manual sync and hydration', async () => {
    const storage = createMemoryStorage();
    const client = createMockClient();

    const { result, unmount } = renderHook(() =>
      useAuthenticatorSession({
        connectId: 'pro2-ts',
        client,
        storage,
      }),
    );

    expect(result.current.state.statusUpdatedAt).toBeNull();
    expect(result.current.state.deviceTimeUpdatedAt).toBeNull();

    await act(async () => {
      await result.current.actions.refreshStatus({ interactive: true });
    });

    const recordedStatusAt = result.current.state.statusUpdatedAt;
    const recordedTimeAt = result.current.state.deviceTimeUpdatedAt;
    expect(typeof recordedStatusAt).toBe('number');
    expect(typeof recordedTimeAt).toBe('number');

    unmount();

    // Reopen page: timestamps hydrate from storage without polling hardware
    const client2 = createMockClient();
    const { result: result2 } = renderHook(() =>
      useAuthenticatorSession({
        connectId: 'pro2-ts',
        client: client2,
        storage,
      }),
    );
    await waitFor(() => {
      expect(result2.current.state.statusUpdatedAt).toBe(recordedStatusAt);
      expect(result2.current.state.deviceTimeUpdatedAt).toBe(recordedTimeAt);
    });
    expect(client2.getDeviceTotpStatus).not.toHaveBeenCalled();
  });

  it('preserves scanned accounts when import commit hits a recoverable disconnect so Retry submits directly', async () => {
    const importMock = jest
      .fn<
        ReturnType<IAuthenticatorHardwareClient['importDeviceTotpAccounts']>,
        Parameters<IAuthenticatorHardwareClient['importDeviceTotpAccounts']>
      >()
      .mockRejectedValueOnce(
        new HardwareTotpError({
          kind: 'disconnected',
          message: 'Device disconnected.',
        }),
      )
      .mockResolvedValueOnce({
        importedCount: 1,
        usedCount: 3,
        maxCount: 50,
        nextUnknown: false,
        batchId: 1,
      });

    const client = createMockClient({
      importDeviceTotpAccounts: importMock,
    });

    const { result } = renderHook(() =>
      useAuthenticatorSession({
        connectId: 'pro2-1',
        client,
        storage: createMemoryStorage(),
      }),
    );

    await act(async () => {
      await result.current.actions.startImportFlow();
    });
    await act(async () => {
      await result.current.actions.handleScannedQr(
        'otpauth://totp/GitHub:alice@example.com?secret=JBSWY3DPEHPK3PXP&issuer=GitHub',
      );
    });
    expect(result.current.state.step).toBe('import_review');

    // First submit hits disconnect -> goes to error but retains importAccounts in RAM
    await act(async () => {
      await result.current.actions.confirmImportToDevice();
    });
    expect(result.current.state.step).toBe('error');
    expect(result.current.state.errorInfo?.kind).toBe('disconnected');
    expect(result.current.state.importAccounts).toHaveLength(1);

    // Retry submits directly without re-scanning!
    await act(async () => {
      await result.current.actions.confirmImportToDevice();
    });
    expect(result.current.state.step).toBe('import_success');
    expect(result.current.state.importAccounts).toHaveLength(0);
    expect(importMock).toHaveBeenCalledTimes(2);
  });

  it('ignores stale async export responses after cancel and wipes late-arriving secrets', async () => {
    let resolveExport:
      | ((
          val: Awaited<
            ReturnType<IAuthenticatorHardwareClient['exportDeviceTotpAccounts']>
          >,
        ) => void)
      | undefined;

    const client = createMockClient({
      exportDeviceTotpAccounts: jest.fn(
        () =>
          new Promise((resolve) => {
            resolveExport = resolve;
          }),
      ),
    });

    const { result } = renderHook(() =>
      useAuthenticatorSession({
        connectId: 'pro2-1',
        client,
        storage: createMemoryStorage(),
      }),
    );

    let startPromise: Promise<void> | undefined;
    act(() => {
      startPromise = result.current.actions.startExportFlow();
    });
    expect(result.current.state.step).toBe('export_confirm');

    await act(async () => {
      await result.current.actions.cancelPendingDeviceOperation();
    });
    expect(result.current.state.step).toBe('home');
    expect(client.cancel).toHaveBeenCalledWith('pro2-1');

    const lateRecord = {
      recordId: 0,
      issuer: 'Google',
      account: 'stale@example.com',
      secretHex: SECRET_HEX_HELLO,
      algorithm: 'SHA1' as const,
      digits: 6 as const,
      period: 30,
    };

    // Late hardware response arrives after cancellation
    await act(async () => {
      resolveExport?.({
        total: 1,
        batchId: 9,
        accounts: [lateRecord],
      });
      await startPromise;
    });

    expect(result.current.state.step).toBe('home');
    expect(result.current.state.exportSessionActive).toBe(false);
    expect(lateRecord.secretHex).toBe('');
  });

  it('reads cold-boot BLE RTC state on manual refresh and persists hasSynced after manual sync', async () => {
    const client = createMockClient();
    const storage = createMemoryStorage();
    const { result } = renderHook(() =>
      useAuthenticatorSession({ connectId: 'pro2-1', client, storage }),
    );
    await act(async () => {
      await result.current.actions.refreshStatus({ interactive: true });
    });
    expect(result.current.state.deviceTime).toEqual({
      unixSecond: 1_796_000_000,
      lastSyncSecond: 0,
      hasSynced: false,
    });

    await act(async () => {
      await result.current.actions.startManualSyncTime();
    });

    expect(result.current.state.step).toBe('sync_time_success');
    expect(result.current.state.deviceTime).toEqual({
      unixSecond: 1_796_200_555,
      lastSyncSecond: 1_796_200_555,
      hasSynced: true,
    });
  });

  it('rejects QR generation once the export session TTL has expired', async () => {
    const nowSpy = jest.spyOn(Date, 'now');
    nowSpy.mockReturnValue(1_796_200_000_000);

    const client = createMockClient();
    const { result } = renderHook(() =>
      useAuthenticatorSession({
        connectId: 'pro2-1',
        client,
        storage: createMemoryStorage(),
      }),
    );

    await act(async () => {
      await result.current.actions.startExportFlow();
    });
    act(() => {
      result.current.actions.toggleExportAccount(0);
    });

    // Advance wall clock past EXPORT_SESSION_TTL_MS before generating QR
    nowSpy.mockReturnValue(1_796_200_000_000 + EXPORT_SESSION_TTL_MS + 1000);
    await act(async () => {
      await result.current.actions.generateExportQr();
    });

    expect(result.current.state.exportQrUri).toBeNull();
    expect(result.current.state.step).toBe('export_expired');
    expect(result.current.state.exportExpiredReason).toBe('timeout');
  });

  it('supports step-level back navigation and returns home gracefully when import pre-check is cancelled', async () => {
    const client = createMockClient();
    const { result } = renderHook(() =>
      useAuthenticatorSession({
        connectId: 'pro2-1',
        client,
        storage: createMemoryStorage(),
      }),
    );

    // On home, stepBack returns false so the nav header exits the modal.
    expect(result.current.actions.stepBack()).toBe(false);

    // Export flow: export_qr -> stepBack -> export_select (session kept active).
    await act(async () => {
      await result.current.actions.startExportFlow();
    });
    act(() => {
      result.current.actions.toggleExportAccount(0);
    });
    await act(async () => {
      await result.current.actions.generateExportQr();
    });
    expect(result.current.state.step).toBe('export_qr');

    let handled = false;
    act(() => {
      handled = result.current.actions.stepBack();
    });
    expect(handled).toBe(true);
    expect(result.current.state.step).toBe('export_select');
    expect(result.current.state.exportQrUri).toBeNull();
    expect(result.current.state.exportSessionActive).toBe(true);

    // Import pre-check uses interactive=true and returns to home if user cancels PIN.
    (client.getDeviceTotpStatus as jest.Mock).mockRejectedValueOnce(
      new HardwareTotpError({
        kind: 'cancelled',
        message: 'Cancelled on device.',
      }),
    );
    await act(async () => {
      await result.current.actions.startImportFlow();
    });
    expect(client.getDeviceTotpStatus).toHaveBeenLastCalledWith({
      connectId: 'pro2-1',
      interactive: true,
    });
    expect(result.current.state.step).toBe('home');
  });

  it('collects multi-QR migration shards in any scan order, ignores duplicate shard scans, and merges in batch_index order', async () => {
    const client = createMockClient({
      getDeviceTotpStatus: jest.fn(async () => ({
        usedCount: 0,
        maxCount: 50,
        remainingCount: 50,
        isFull: false,
      })),
    });
    const { result } = renderHook(() =>
      useAuthenticatorSession({
        connectId: 'pro2-1',
        client,
        storage: createMemoryStorage(),
      }),
    );

    await act(async () => {
      await result.current.actions.startImportFlow();
    });
    expect(result.current.state.step).toBe('import_scan');

    const shard0 = encodeGoogleAuthenticatorMigrationUri(
      [
        {
          recordId: 0,
          issuer: 'ShardOne',
          account: 'first@example.com',
          secretHex: SECRET_HEX_A,
          algorithm: 'SHA1',
          digits: 6,
          period: 30,
        },
      ],
      { batchId: 555, batchSize: 2, batchIndex: 0 },
    );
    const shard1 = encodeGoogleAuthenticatorMigrationUri(
      [
        {
          recordId: 1,
          issuer: 'ShardTwo',
          account: 'second@example.com',
          secretHex: SECRET_HEX_B,
          algorithm: 'SHA256',
          digits: 8,
          period: 30,
        },
      ],
      { batchId: 555, batchSize: 2, batchIndex: 1 },
    );

    // Scan shard 1 first (out of order) -> stays on import_scan with 1/2 progress
    let res1: { retry?: boolean } = {};
    await act(async () => {
      res1 = await result.current.actions.handleScannedQr(shard1);
    });
    expect(res1.retry).toBe(true);
    expect(result.current.state.step).toBe('import_scan');
    expect(result.current.state.importBatchProgress).toMatchObject({
      batchId: 555,
      batchSize: 2,
      scannedIndices: [1],
      collectedAccountCount: 1,
      lastScanNotice: 'shard_added',
    });

    // Re-scan shard 1 -> duplicate notice, still 1/2
    await act(async () => {
      await result.current.actions.handleScannedQr(shard1);
    });
    expect(result.current.state.importBatchProgress).toMatchObject({
      scannedIndices: [1],
      collectedAccountCount: 1,
      lastScanNotice: 'shard_duplicate',
    });

    // Scan shard 0 -> completes batch, merges [shard0, shard1] in exact order -> import_review
    await act(async () => {
      await result.current.actions.handleScannedQr(shard0);
    });
    expect(result.current.state.step).toBe('import_review');
    expect(result.current.state.importBatchProgress).toBeNull();
    // Verify React state exposes metadata only and never leaks secretHex into render state.
    expect('secretHex' in result.current.state.importAccounts[0]).toBe(false);
    expect(result.current.state.importAccounts.map((a) => a.issuer)).toEqual([
      'ShardOne',
      'ShardTwo',
    ]);
  });

  it('splits large export selections into multiple migration QR codes with pagination', async () => {
    const manyAccounts = Array.from({ length: 25 }, (_, idx) => ({
      recordId: idx,
      issuer: `Service-${String(idx).padStart(2, '0')}-EnterpriseAuth`,
      account: `user.${idx}.authenticator@organization.example.com`,
      secretHex: SECRET_HEX_HELLO.repeat(4),
      algorithm: 'SHA1' as const,
      digits: 6 as const,
      period: 30,
    }));

    const client = createMockClient({
      exportDeviceTotpAccounts: jest.fn(async () => ({
        total: manyAccounts.length,
        batchId: 77,
        accounts: manyAccounts,
      })),
    });

    const { result } = renderHook(() =>
      useAuthenticatorSession({
        connectId: 'pro2-1',
        client,
        storage: createMemoryStorage(),
      }),
    );

    await act(async () => {
      await result.current.actions.startExportFlow();
    });
    expect(result.current.state.step).toBe('export_select');

    act(() => {
      result.current.actions.toggleSelectAllExportAccounts();
    });
    expect(
      result.current.state.exportQrBudget.estimatedQrCount,
    ).toBeGreaterThan(1);

    await act(async () => {
      await result.current.actions.generateExportQr();
    });
    expect(result.current.state.step).toBe('export_qr');
    expect(result.current.state.exportQrUris.length).toBeGreaterThan(1);
    expect(result.current.state.exportQrIndex).toBe(0);
    expect(result.current.state.exportQrUri).toBe(
      result.current.state.exportQrUris[0],
    );

    act(() => {
      result.current.actions.setExportQrIndex(1);
    });
    expect(result.current.state.exportQrIndex).toBe(1);
    expect(result.current.state.exportQrUri).toBe(
      result.current.state.exportQrUris[1],
    );
  });

  it('wipes export session immediately on foreground LockApp event and isAppLocked transition', async () => {
    const client = createMockClient();
    const storage = createMemoryStorage();

    // 1. Foreground LockApp event bus trigger
    const { result } = renderHook(
      ({ isAppLocked }: { isAppLocked: boolean }) =>
        useAuthenticatorSession({
          connectId: 'pro2-lock',
          client,
          storage,
          isAppLocked,
        }),
      { initialProps: { isAppLocked: false } },
    );

    await act(async () => {
      await result.current.actions.startExportFlow();
    });
    expect(result.current.state.step).toBe('export_select');
    act(() => {
      result.current.actions.toggleSelectAllExportAccounts();
    });
    await act(async () => {
      await result.current.actions.generateExportQr();
    });
    expect(result.current.state.step).toBe('export_qr');
    expect(result.current.state.exportQrUri).toBeTruthy();

    act(() => {
      appEventBus.emit(EAppEventBusNames.LockApp, undefined);
    });
    expect(result.current.state.step).toBe('export_expired');
    expect(result.current.state.exportExpiredReason).toBe('background');
    expect(result.current.state.exportQrUri).toBeNull();
    expect(result.current.state.exportAccounts).toEqual([]);
    expect(result.current.state.exportSessionActive).toBe(false);

    // 2. Authoritative isAppLocked atom transition (Desktop / Extension foreground overlay)
    const { result: result2, rerender } = renderHook(
      ({ isAppLocked }: { isAppLocked: boolean }) =>
        useAuthenticatorSession({
          connectId: 'pro2-lock-2',
          client,
          storage,
          isAppLocked,
        }),
      { initialProps: { isAppLocked: false } },
    );

    await act(async () => {
      await result2.current.actions.startExportFlow();
    });
    expect(result2.current.state.step).toBe('export_select');

    rerender({ isAppLocked: true });
    expect(result2.current.state.step).toBe('export_expired');
    expect(result2.current.state.exportExpiredReason).toBe('background');
    expect(result2.current.state.exportAccounts).toEqual([]);
    expect(result2.current.state.exportSessionActive).toBe(false);
  });

  it('retains scanned import accounts in import_review when cancelling import_confirm before RPC rejects', async () => {
    let rejectPendingImport: ((reason?: unknown) => void) | undefined;
    const importMock = jest.fn<
      ReturnType<IAuthenticatorHardwareClient['importDeviceTotpAccounts']>,
      Parameters<IAuthenticatorHardwareClient['importDeviceTotpAccounts']>
    >(
      () =>
        new Promise((_resolve, reject) => {
          rejectPendingImport = reject;
        }),
    );

    const client = createMockClient({
      importDeviceTotpAccounts: importMock,
    });

    const { result } = renderHook(() =>
      useAuthenticatorSession({
        connectId: 'pro2-cancel-review',
        client,
        storage: createMemoryStorage(),
      }),
    );

    await act(async () => {
      await result.current.actions.startImportFlow();
    });
    await act(async () => {
      await result.current.actions.handleScannedQr(
        'otpauth://totp/GitHub:alice%40example.com?secret=JBSWY3DPEHPK3PXP&issuer=GitHub',
      );
    });
    expect(result.current.state.step).toBe('import_review');
    expect(result.current.state.importAccounts).toHaveLength(1);

    let pendingCommit: Promise<void> | undefined;
    act(() => {
      pendingCommit = result.current.actions.confirmImportToDevice();
    });
    expect(result.current.state.step).toBe('import_confirm');

    // User taps Cancel in the App -> immediately returns to import_review
    await act(async () => {
      await result.current.actions.cancelPendingDeviceOperation();
    });
    expect(result.current.state.step).toBe('import_review');
    expect(result.current.state.importAccounts).toHaveLength(1);

    // Late rejection of the cancelled RPC must NOT wipe import_review accounts!
    await act(async () => {
      rejectPendingImport?.(
        new HardwareTotpError({
          kind: 'cancelled',
          message: 'Action cancelled on device.',
        }),
      );
      await pendingCommit;
    });

    expect(result.current.state.step).toBe('import_review');
    expect(result.current.state.importAccounts).toHaveLength(1);
    expect(result.current.state.importAccounts[0].issuer).toBe('GitHub');
  });

  it('estimates and shards 128-byte SHA512 export secrets accurately and rejects oversized single-entry QR', async () => {
    const sixteenMaxSecretAccounts = Array.from({ length: 16 }, (_, idx) => ({
      recordId: idx,
      issuer: 'A',
      account: 'a',
      secretHex: 'ab'.repeat(TOTP_MAX_SECRET_BYTES),
      algorithm: 'SHA512' as const,
      digits: 6 as const,
      period: 30,
    }));

    const client = createMockClient({
      exportDeviceTotpAccounts: jest.fn(async () => ({
        total: sixteenMaxSecretAccounts.length,
        batchId: 88,
        accounts: sixteenMaxSecretAccounts,
      })),
    });

    const { result } = renderHook(() =>
      useAuthenticatorSession({
        connectId: 'pro2-128b',
        client,
        storage: createMemoryStorage(),
      }),
    );

    await act(async () => {
      await result.current.actions.startExportFlow();
    });
    act(() => {
      result.current.actions.toggleSelectAllExportAccounts();
    });
    expect(result.current.state.exportQrBudget.exceedsLimit).toBe(true);
    expect(
      result.current.state.exportQrBudget.estimatedQrCount,
    ).toBeGreaterThan(1);

    await act(async () => {
      await result.current.actions.generateExportQr();
    });
    expect(result.current.state.step).toBe('export_qr');
    expect(result.current.state.exportQrUris.length).toBeGreaterThan(1);
    for (const uri of result.current.state.exportQrUris) {
      expect(measureExportQrUriBytes(uri)).toBeLessThanOrEqual(
        MAX_EXPORT_QR_URI_BYTES,
      );
    }

    // A single account whose encoded migration URI alone exceeds MAX_EXPORT_QR_URI_BYTES
    // must be rejected after encoding and remain on export_select.
    const oversizedClient = createMockClient({
      exportDeviceTotpAccounts: jest.fn(async () => ({
        total: 1,
        batchId: 89,
        accounts: [
          {
            recordId: 1,
            issuer: 'X'.repeat(800),
            account: 'y'.repeat(800),
            secretHex: 'ab'.repeat(TOTP_MAX_SECRET_BYTES),
            algorithm: 'SHA512' as const,
            digits: 6 as const,
            period: 30,
          },
        ],
      })),
    });

    const { result: oversizedResult } = renderHook(() =>
      useAuthenticatorSession({
        connectId: 'pro2-oversized',
        client: oversizedClient,
        storage: createMemoryStorage(),
      }),
    );

    await act(async () => {
      await oversizedResult.current.actions.startExportFlow();
    });
    act(() => {
      oversizedResult.current.actions.toggleSelectAllExportAccounts();
    });
    await act(async () => {
      await oversizedResult.current.actions.generateExportQr();
    });
    expect(oversizedResult.current.state.step).toBe('export_select');
    expect(oversizedResult.current.state.exportValidationError).toBe(
      'oversized',
    );
    expect(oversizedResult.current.state.exportQrUris).toEqual([]);
  });
});
