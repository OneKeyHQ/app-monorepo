/** @jest-environment jsdom */

import { act, renderHook, waitFor } from '@testing-library/react';
import { AppState } from 'react-native';

import { HardwareTotpError } from '@onekeyhq/kit-bg/src/services/ServiceHardware/ServiceHardwareTotpManager';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import {
  encodeGoogleAuthenticatorMigrationUri,
  parseTotpMigrationQr,
} from '@onekeyhq/shared/src/utils/totpMigrationUtils';

import {
  EXPORT_SESSION_TTL_MS,
  useAuthenticatorSession,
} from './useAuthenticatorSession';

import type { IAuthenticatorHardwareClient } from './useAuthenticatorSession';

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
      useAuthenticatorSession({ connectId: 'pro2-1', client }),
    );

    await waitFor(() => expect(result.current.state.status?.isFull).toBe(true));

    await act(async () => {
      await result.current.actions.startImportFlow();
    });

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
      useAuthenticatorSession({ connectId: 'pro2-1', client }),
    );
    await waitFor(() =>
      expect(result.current.state.status?.usedCount).toBe(49),
    );

    await act(async () => {
      await result.current.actions.startImportFlow();
    });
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
      useAuthenticatorSession({ connectId: 'pro2-1', client }),
    );
    await waitFor(() =>
      expect(result.current.state.status?.usedCount).toBe(47),
    );

    await act(async () => {
      await result.current.actions.startImportFlow();
    });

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
        useAuthenticatorSession({ connectId: 'pro2-1', client }),
      );
      await waitFor(() =>
        expect(result.current.state.status?.usedCount).toBe(47),
      );

      // Before user initiates export, zero export call occurred
      expect(client.exportDeviceTotpAccounts).not.toHaveBeenCalled();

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

      // Moving app to background immediately wipes export QR and transient secret session
      act(() => {
        appStateListener?.('background');
      });
      expect(result.current.state.exportQrUri).toBeNull();
      expect(result.current.state.exportSessionActive).toBe(false);
      expect(result.current.state.exportAccounts).toHaveLength(0);
      expect(result.current.state.step).toBe('home');
    } finally {
      (
        AppState as unknown as {
          addEventListener: typeof originalAddEventListener;
        }
      ).addEventListener = originalAddEventListener;
    }
  });

  it('surfaces timeout error clearly and wipes active flow on hardware disconnect', async () => {
    const client = createMockClient({
      syncDeviceTime: jest.fn(async () => {
        throw new HardwareTotpError({
          kind: 'timeout',
          message: 'Device confirmation timed out.',
        });
      }),
      isHardwareDeviceConnected: jest.fn(async () => false),
    });

    const { result } = renderHook(() =>
      useAuthenticatorSession({ connectId: 'pro2-1', client }),
    );
    await waitFor(() => expect(result.current.state.status).not.toBeNull());

    await act(async () => {
      await result.current.actions.startManualSyncTime();
    });
    expect(result.current.state.step).toBe('error');
    expect(result.current.state.errorInfo?.kind).toBe('timeout');

    // Start export then simulate hardware disconnect event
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

    await waitFor(() => {
      expect(result.current.state.step).toBe('error');
      expect(result.current.state.errorInfo?.kind).toBe('disconnected');
      expect(result.current.state.exportSessionActive).toBe(false);
    });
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
      useAuthenticatorSession({ connectId: 'pro2-1', client }),
    );
    await waitFor(() => expect(result.current.state.status).not.toBeNull());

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

  it('reads cold-boot BLE RTC state via getDeviceTime and updates hasSynced after manual sync', async () => {
    const client = createMockClient();
    const { result } = renderHook(() =>
      useAuthenticatorSession({ connectId: 'pro2-1', client }),
    );
    await waitFor(() =>
      expect(result.current.state.deviceTime).toEqual({
        unixSecond: 1_796_000_000,
        lastSyncSecond: 0,
        hasSynced: false,
      }),
    );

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
      useAuthenticatorSession({ connectId: 'pro2-1', client }),
    );
    await waitFor(() => expect(result.current.state.status).not.toBeNull());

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
    expect(result.current.state.step).toBe('error');
    expect(result.current.state.errorInfo?.kind).toBe('session_expired');
  });
});
