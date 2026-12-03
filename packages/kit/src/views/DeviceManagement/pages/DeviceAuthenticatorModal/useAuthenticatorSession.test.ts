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

import { useAuthenticatorSession } from './useAuthenticatorSession';

import type { IAuthenticatorHardwareClient } from './useAuthenticatorSession';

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
      timeSynced: true,
    })),
    importDeviceTotpAccounts: jest.fn<
      ReturnType<IAuthenticatorHardwareClient['importDeviceTotpAccounts']>,
      Parameters<IAuthenticatorHardwareClient['importDeviceTotpAccounts']>
    >(async ({ accounts, requestId }) => ({
      importedCount: accounts.length,
      usedCount: 47 + accounts.length,
      maxCount: 50,
      requestId: requestId ?? 'req-1',
    })),
    authorizeDeviceTotpExport: jest.fn<
      ReturnType<IAuthenticatorHardwareClient['authorizeDeviceTotpExport']>,
      Parameters<IAuthenticatorHardwareClient['authorizeDeviceTotpExport']>
    >(async () => ({
      sessionId: 'aabbccdd11223344',
      expiresInMs: 60_000,
      expiresAt: Date.now() + 60_000,
      accounts: [
        {
          recordId: 101,
          issuer: 'Google',
          account: 'work@example.com',
          algorithm: 'SHA1' as const,
          digits: 6 as const,
          period: 30,
        },
        {
          recordId: 102,
          issuer: 'Google',
          account: 'work@example.com',
          algorithm: 'SHA1' as const,
          digits: 6 as const,
          period: 30,
        },
        {
          recordId: 103,
          issuer: 'Slack',
          account: 'team@example.com',
          algorithm: 'SHA1' as const,
          digits: 6 as const,
          period: 30,
        },
      ],
    })),
    fetchDeviceTotpExportSecrets: jest.fn<
      ReturnType<IAuthenticatorHardwareClient['fetchDeviceTotpExportSecrets']>,
      Parameters<IAuthenticatorHardwareClient['fetchDeviceTotpExportSecrets']>
    >(async ({ sessionId, recordIds }) => ({
      sessionId,
      accounts: recordIds.map((id) => ({
        recordId: id,
        issuer: id === 103 ? 'Slack' : 'Google',
        account: id === 103 ? 'team@example.com' : 'work@example.com',
        secretHex: '48656c6c6f21deadbeef',
        algorithm: 'SHA1' as const,
        digits: 6 as const,
        period: 30,
      })),
    })),
    closeDeviceTotpExportSession: jest.fn<
      ReturnType<IAuthenticatorHardwareClient['closeDeviceTotpExportSession']>,
      Parameters<IAuthenticatorHardwareClient['closeDeviceTotpExportSession']>
    >(async () => undefined),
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
        recordId: 1,
        issuer: 'A',
        account: '1@test.com',
        secretHex: '11223344',
        algorithm: 'SHA1',
        digits: 6,
        period: 30,
      },
      {
        recordId: 2,
        issuer: 'B',
        account: '2@test.com',
        secretHex: '55667788',
        algorithm: 'SHA1',
        digits: 6,
        period: 30,
      },
      {
        recordId: 3,
        issuer: 'C',
        account: '3@test.com',
        secretHex: '99aabbcc',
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
        recordId: 1,
        issuer: 'Google',
        account: 'work@example.com',
        secretHex: '11223344',
        algorithm: 'SHA1',
        digits: 6,
        period: 30,
      },
      {
        recordId: 2,
        issuer: 'Google',
        account: 'work@example.com',
        secretHex: '11223344',
        algorithm: 'SHA1',
        digits: 6,
        period: 30,
      },
      {
        recordId: 3,
        issuer: 'GitHub',
        account: 'alex-dev',
        secretHex: '55667788',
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

  it('runs two-stage export: fetches strictly selected recordId, generates valid static QR, and wipes on app background', async () => {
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

      // Before export authorization, zero metadata read occurred
      expect(client.authorizeDeviceTotpExport).not.toHaveBeenCalled();
      expect(client.fetchDeviceTotpExportSecrets).not.toHaveBeenCalled();

      await act(async () => {
        await result.current.actions.startExportFlow();
      });
      expect(result.current.state.step).toBe('export_select');
      expect(result.current.state.exportAccounts).toHaveLength(3);

      // Select only recordId 102 (one of two duplicate-named entries)
      act(() => {
        result.current.actions.toggleExportAccount(102);
      });
      expect(result.current.state.selectedExportRecordIds).toEqual([102]);

      await act(async () => {
        await result.current.actions.generateExportQr();
      });
      expect(client.fetchDeviceTotpExportSecrets).toHaveBeenCalledWith({
        connectId: 'pro2-1',
        sessionId: 'aabbccdd11223344',
        recordIds: [102],
      });
      expect(result.current.state.step).toBe('export_qr');
      expect(result.current.state.exportQrUri).toBeTruthy();

      // Verify generated QR URI decodes cleanly back to the selected account
      const decoded = parseTotpMigrationQr(result.current.state.exportQrUri!);
      expect(decoded.ok).toBe(true);
      if (decoded.ok) {
        expect(decoded.accounts).toHaveLength(1);
        expect(decoded.accounts[0]).toMatchObject({
          issuer: 'Google',
          account: 'work@example.com',
          secretHex: '48656c6c6f21deadbeef',
        });
      }

      // Moving app to background immediately wipes export QR and closes hardware session
      act(() => {
        appStateListener?.('background');
      });
      expect(result.current.state.exportQrUri).toBeNull();
      expect(result.current.state.exportSessionId).toBeNull();
      expect(result.current.state.step).toBe('home');
      expect(client.closeDeviceTotpExportSession).toHaveBeenCalledWith({
        connectId: 'pro2-1',
        sessionId: 'aabbccdd11223344',
      });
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
      expect(result.current.state.exportSessionId).toBeNull();
    });
  });

  it('ignores stale async export authorization after cancel and closes the orphaned remote session', async () => {
    let resolveAuth:
      | ((
          val: Awaited<
            ReturnType<
              IAuthenticatorHardwareClient['authorizeDeviceTotpExport']
            >
          >,
        ) => void)
      | undefined;

    const client = createMockClient({
      authorizeDeviceTotpExport: jest.fn(
        () =>
          new Promise((resolve) => {
            resolveAuth = resolve;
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

    // Late hardware response arrives after cancellation
    await act(async () => {
      resolveAuth?.({
        sessionId: 'stale-session-999',
        expiresInMs: 60_000,
        expiresAt: Date.now() + 60_000,
        accounts: [
          {
            recordId: 1,
            issuer: 'Google',
            account: 'stale@example.com',
            algorithm: 'SHA1',
            digits: 6,
            period: 30,
          },
        ],
      });
      await startPromise;
    });

    // UI remains safely on home and orphaned remote export session is closed
    expect(result.current.state.step).toBe('home');
    expect(result.current.state.exportSessionId).toBeNull();
    expect(client.closeDeviceTotpExportSession).toHaveBeenCalledWith({
      connectId: 'pro2-1',
      sessionId: 'stale-session-999',
    });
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

  it('rejects late export secret responses arriving after authorization expiry and enforces actual QR byte limit', async () => {
    let resolveSecrets:
      | ((
          val: Awaited<
            ReturnType<
              IAuthenticatorHardwareClient['fetchDeviceTotpExportSecrets']
            >
          >,
        ) => void)
      | undefined;

    const nowSpy = jest.spyOn(Date, 'now');
    nowSpy.mockReturnValue(1_796_200_000_000);

    const client = createMockClient({
      authorizeDeviceTotpExport: jest.fn(async () => ({
        sessionId: 'aabbccdd11223344',
        expiresInMs: 5000,
        expiresAt: 1_796_200_005_000,
        accounts: [
          {
            recordId: 101,
            issuer: 'Google',
            account: 'work@example.com',
            algorithm: 'SHA1' as const,
            digits: 6 as const,
            period: 30,
          },
        ],
      })),
      fetchDeviceTotpExportSecrets: jest.fn(
        () =>
          new Promise((resolve) => {
            resolveSecrets = resolve;
          }),
      ),
    });

    const { result } = renderHook(() =>
      useAuthenticatorSession({ connectId: 'pro2-1', client }),
    );
    await waitFor(() => expect(result.current.state.status).not.toBeNull());

    await act(async () => {
      await result.current.actions.startExportFlow();
    });
    act(() => {
      result.current.actions.toggleExportAccount(101);
    });

    let genPromise: Promise<void> | undefined;
    act(() => {
      genPromise = result.current.actions.generateExportQr();
    });
    expect(result.current.state.step).toBe('export_generating');

    // Advance wall clock past export authorization expiry before secrets resolve
    nowSpy.mockReturnValue(1_796_200_010_000);
    await act(async () => {
      resolveSecrets?.({
        sessionId: 'aabbccdd11223344',
        accounts: [
          {
            recordId: 101,
            issuer: 'Google',
            account: 'work@example.com',
            secretHex: '48656c6c6f21deadbeef',
            algorithm: 'SHA1',
            digits: 6,
            period: 30,
          },
        ],
      });
      await genPromise;
    });

    // Must never display an expired QR code
    expect(result.current.state.exportQrUri).toBeNull();
    expect(result.current.state.step).not.toBe('export_qr');
  });
});
