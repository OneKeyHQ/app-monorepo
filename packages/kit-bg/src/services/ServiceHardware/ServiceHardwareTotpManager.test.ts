import { HardwareErrorCode } from '@onekeyfe/hd-shared';

import {
  DEVICE_CONTROL_ERROR_SUBCODE,
  HardwareTotpError,
  ServiceHardwareTotpManager,
  TOTP_ERROR_SUBCODE,
  classifyTotpHardwareError,
} from './ServiceHardwareTotpManager';

import type { IHardwareTotpSdkBridge } from './ServiceHardwareTotpManager';

function createHost(sdk: IHardwareTotpSdkBridge) {
  return {
    resolveSdkForConnectId: jest.fn(async ({ connectId }) => ({
      compatibleConnectId: `resolved-${connectId}`,
      sdk,
    })),
    convertHardwareResponse: jest.fn(async (fn) => {
      const res = await fn();
      if (!res.success) {
        const err = new Error(
          res.payload.error || 'Hardware error',
        ) as Error & {
          code?: number;
          params?: Record<string, unknown>;
        };
        err.code = res.payload.code;
        err.params = res.payload.params;
        throw err;
      }
      return res.payload;
    }),
  };
}

describe('ServiceHardwareTotpManager', () => {
  it('routes getTotpStatus, importTotpAccounts, export authorize/secrets/close, and syncDeviceTime', async () => {
    const sdk: IHardwareTotpSdkBridge = {
      deviceTotpGetStatus: jest.fn(async () => ({
        success: true as const,
        payload: {
          usedCount: 3,
          maxCount: 50,
          remainingCount: 47,
          isFull: false,
          timeSynced: true,
        },
      })),
      deviceTotpImport: jest.fn(async () => ({
        success: true as const,
        payload: {
          importedCount: 2,
          usedCount: 5,
          maxCount: 50,
          requestId: 'req-1',
        },
      })),
      deviceTotpExportAuthorize: jest.fn(async () => ({
        success: true as const,
        payload: {
          sessionId: 'aabbccdd',
          expiresInMs: 120_000,
          expiresAt: Date.now() + 120_000,
          accounts: [
            {
              recordId: 1,
              issuer: 'Google',
              account: 'alex@example.com',
              algorithm: 'SHA1' as const,
              digits: 6 as const,
              period: 30,
            },
          ],
        },
      })),
      deviceTotpExportSecrets: jest.fn(async () => ({
        success: true as const,
        payload: {
          sessionId: 'aabbccdd',
          accounts: [
            {
              recordId: 1,
              issuer: 'Google',
              account: 'alex@example.com',
              secretHex: '11223344',
              algorithm: 'SHA1' as const,
              digits: 6 as const,
              period: 30,
            },
          ],
        },
      })),
      deviceTotpExportClose: jest.fn(async () => ({
        success: true as const,
        payload: { closed: true as const },
      })),
      deviceTimeSync: jest.fn(async (_cid, params) => ({
        success: true as const,
        payload: {
          syncedTimestamp:
            params?.unixSecond ?? params?.unixTimestamp ?? 1_796_200_000,
          applied: true,
          mode: params?.mode ?? ('manual_confirm' as const),
        },
      })),
      deviceTimeGet: jest.fn(
        async (_cid: string, _params?: { timeoutMs?: number }) => ({
          success: true as const,
          payload: {
            unixSecond: 1_796_200_999,
            lastSyncSecond: 1_796_200_900,
            hasSynced: true,
          },
        }),
      ),
    };

    const host = createHost(sdk);
    const manager = new ServiceHardwareTotpManager(host);

    const status = await manager.getTotpStatus({ connectId: 'pro2-1' });
    expect(status.usedCount).toBe(3);
    expect(status.maxCount).toBe(50);

    const imported = await manager.importTotpAccounts({
      connectId: 'pro2-1',
      requestId: 'req-1',
      accounts: [
        {
          issuer: 'Google',
          account: 'a@b.com',
          secretHex: 'aabb',
          algorithm: 'SHA1',
          digits: 6,
          period: 30,
        },
      ],
    });
    expect(imported.importedCount).toBe(2);

    const auth = await manager.authorizeTotpExport({ connectId: 'pro2-1' });
    expect(auth.sessionId).toBe('aabbccdd');

    const secrets = await manager.fetchTotpExportSecrets({
      connectId: 'pro2-1',
      sessionId: auth.sessionId,
      recordIds: [1],
    });
    expect(secrets.accounts).toHaveLength(1);

    await manager.closeTotpExportSession({
      connectId: 'pro2-1',
      sessionId: auth.sessionId,
    });
    expect(sdk.deviceTotpExportClose).toHaveBeenCalledWith(
      'resolved-pro2-1',
      expect.objectContaining({ sessionId: 'aabbccdd' }),
    );

    const synced = await manager.syncDeviceTime({
      connectId: 'pro2-1',
      mode: 'background_silent',
      unixSecond: 1_796_200_999,
    });
    expect(sdk.deviceTimeSync).toHaveBeenCalledWith(
      'resolved-pro2-1',
      expect.objectContaining({
        unixSecond: 1_796_200_999,
        unixTimestamp: 1_796_200_999,
        mode: 'background_silent',
      }),
    );
    expect(synced).toEqual({
      syncedTimestamp: 1_796_200_999,
      applied: true,
      mode: 'background_silent',
    });

    const deviceTime = await manager.getDeviceTime({ connectId: 'pro2-1' });
    expect(deviceTime).toEqual({
      unixSecond: 1_796_200_999,
      lastSyncSecond: 1_796_200_900,
      hasSynced: true,
    });
  });

  it('classifies capacity, main PIN, timeout, cancel, and session expired errors accurately', () => {
    expect(
      classifyTotpHardwareError({
        code: HardwareErrorCode.RuntimeError,
        params: {
          subcode: TOTP_ERROR_SUBCODE.InsufficientCapacity,
          usedCount: 49,
          maxCount: 50,
          remainingCount: 1,
          requestedCount: 3,
        },
      }),
    ).toMatchObject({
      kind: 'insufficient_capacity',
      usedCount: 49,
      maxCount: 50,
      remainingCount: 1,
      requestedCount: 3,
    });

    expect(
      classifyTotpHardwareError({
        code: HardwareErrorCode.DeviceCheckUnlockTypeError,
        params: { subcode: TOTP_ERROR_SUBCODE.MainPinRequired },
      }),
    ).toMatchObject({ kind: 'main_pin_required' });

    expect(
      classifyTotpHardwareError({
        code: HardwareErrorCode.PollingTimeout,
        params: { subcode: TOTP_ERROR_SUBCODE.Timeout },
      }),
    ).toMatchObject({ kind: 'timeout' });

    expect(
      classifyTotpHardwareError({
        code: HardwareErrorCode.ActionCancelled,
      }),
    ).toMatchObject({ kind: 'cancelled' });

    expect(
      classifyTotpHardwareError({
        code: HardwareErrorCode.RuntimeError,
        params: { subcode: TOTP_ERROR_SUBCODE.SessionExpired },
      }),
    ).toMatchObject({ kind: 'session_expired' });
  });

  it('isolates device_control subcodes from TotpErrorCode so DeviceError_Busy(1) is never misclassified as capacity_full', () => {
    expect(
      classifyTotpHardwareError(
        {
          code: HardwareErrorCode.DeviceBusy,
          message: 'Time sync busy',
          params: { subcode: DEVICE_CONTROL_ERROR_SUBCODE.Busy },
        },
        'device_control',
      ),
    ).toMatchObject({ kind: 'busy' });

    expect(
      classifyTotpHardwareError(
        {
          code: HardwareErrorCode.RuntimeError,
          message: 'Time request unavailable',
          params: { subcode: 0 },
        },
        'device_control',
      ),
    ).toMatchObject({ kind: 'busy' });

    expect(
      classifyTotpHardwareError(
        {
          code: HardwareErrorCode.NotInitialized,
          message: 'Wallet not initialized',
          params: { subcode: DEVICE_CONTROL_ERROR_SUBCODE.NotInitialized },
        },
        'device_control',
      ),
    ).toMatchObject({ kind: 'not_initialized' });
  });

  it('preserves classified info from cross-runtime rehydrated errors and payload.params', () => {
    // Simulates iOS/Android RPC rehydration where instanceof HardwareTotpError is false
    const rehydrated = new Error('Main PIN required') as Error & {
      info?: Record<string, unknown>;
    };
    rehydrated.info = {
      kind: 'main_pin_required',
      subcode: TOTP_ERROR_SUBCODE.MainPinRequired,
      message: 'Main PIN verification is required.',
    };
    expect(classifyTotpHardwareError(rehydrated)).toMatchObject({
      kind: 'main_pin_required',
      subcode: TOTP_ERROR_SUBCODE.MainPinRequired,
    });

    // Simulates convertDeviceResponse error shape carrying payload.params
    expect(
      classifyTotpHardwareError({
        payload: {
          code: HardwareErrorCode.RuntimeError,
          params: {
            subcode: TOTP_ERROR_SUBCODE.SessionExpired,
          },
        },
      }),
    ).toMatchObject({
      kind: 'session_expired',
      subcode: TOTP_ERROR_SUBCODE.SessionExpired,
    });
  });

  it('throws HardwareTotpError(unsupported) when SDK bridge lacks TOTP method', async () => {
    const manager = new ServiceHardwareTotpManager(createHost({}));
    await expect(
      manager.getTotpStatus({ connectId: 'pro2-1' }),
    ).rejects.toBeInstanceOf(HardwareTotpError);
    await expect(
      manager.getTotpStatus({ connectId: 'pro2-1' }),
    ).rejects.toMatchObject({
      info: { kind: 'unsupported' },
    });
  });
});
