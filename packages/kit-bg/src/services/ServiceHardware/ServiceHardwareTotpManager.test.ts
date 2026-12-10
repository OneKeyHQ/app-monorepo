import { HardwareErrorCode } from '@onekeyfe/hd-shared';

import { isHardwareErrorByCode } from '@onekeyhq/shared/src/errors/utils/deviceErrorUtils';
import type { IOneKeyError } from '@onekeyhq/shared/src/errors/types/errorTypes';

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
  it('routes getTotpStatus, importTotpAccounts, exportTotpAccounts, syncDeviceTime, and getDeviceTime', async () => {
    const sdk: IHardwareTotpSdkBridge = {
      deviceTotpGetStatus: jest.fn(async () => ({
        success: true as const,
        payload: {
          usedCount: 3,
          maxCount: 50,
          remainingCount: 47,
          isFull: false,
        },
      })),
      deviceTotpImport: jest.fn(async () => ({
        success: true as const,
        payload: {
          importedCount: 2,
          nextUnknown: false,
          usedCount: 5,
          maxCount: 50,
          batchId: 1,
        },
      })),
      deviceTotpExport: jest.fn(async () => ({
        success: true as const,
        payload: {
          total: 1,
          batchId: 2,
          accounts: [
            {
              recordId: 0,
              issuer: 'Google',
              account: 'alex@example.com',
              secretHex: '112233445566778899aa',
              algorithm: 'SHA1' as const,
              digits: 6 as const,
              period: 30,
            },
          ],
        },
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
    expect(host.resolveSdkForConnectId).toHaveBeenLastCalledWith({
      connectId: 'pro2-1',
      callMode: 'interactive_no_ble_dialog',
    });

    const interactiveStatus = await manager.getTotpStatus({
      connectId: 'pro2-1',
      interactive: true,
    });
    expect(interactiveStatus.usedCount).toBe(3);
    expect(host.resolveSdkForConnectId).toHaveBeenLastCalledWith({
      connectId: 'pro2-1',
      callMode: 'interactive',
    });
    expect(host.convertHardwareResponse).toHaveBeenLastCalledWith(
      expect.any(Function),
      { silentMode: false },
    );

    const capturedSdkImports: Array<{
      connectId: string;
      accounts: Array<{ issuer: string; account: string; secret: string }>;
    }> = [];
    const originalImportMock = sdk.deviceTotpImport;
    sdk.deviceTotpImport = jest.fn(async (cid, params) => {
      capturedSdkImports.push({
        connectId: cid,
        accounts: params.accounts.map((item) => ({
          issuer: item.issuer,
          account: item.account,
          secret: item.secret,
        })),
      });
      return originalImportMock!(cid, params);
    });

    const imported = await manager.importTotpAccounts({
      connectId: 'pro2-1',
      accounts: [
        {
          issuer: 'Google',
          account: '',
          secretHex: '112233445566778899aa',
          algorithm: 'SHA1',
          digits: 6,
          period: 30,
        },
      ],
    });
    expect(imported).toEqual({
      importedCount: 2,
      nextUnknown: false,
      usedCount: 5,
      maxCount: 50,
      batchId: 1,
    });
    // Empty account falls back to issuer so firmware TotpRecord.account requirement is met.
    expect(capturedSdkImports).toEqual([
      {
        connectId: 'resolved-pro2-1',
        accounts: [
          {
            issuer: 'Google',
            account: 'Google',
            secret: '112233445566778899aa',
          },
        ],
      },
    ]);
    // Verify transient SDK payload array was zeroed immediately in finally.
    expect(sdk.deviceTotpImport).toHaveBeenCalledWith(
      'resolved-pro2-1',
      expect.objectContaining({ accounts: [] }),
    );

    const exported = await manager.exportTotpAccounts({ connectId: 'pro2-1' });
    expect(exported.total).toBe(1);
    expect(exported.batchId).toBe(2);
    expect(exported.accounts).toHaveLength(1);

    const synced = await manager.syncDeviceTime({
      connectId: 'pro2-1',
      mode: 'background_silent',
      unixSecond: 1_796_200_999,
    });
    expect(host.resolveSdkForConnectId).toHaveBeenLastCalledWith({
      connectId: 'pro2-1',
      callMode: 'background_silent',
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
    expect(host.resolveSdkForConnectId).toHaveBeenLastCalledWith({
      connectId: 'pro2-1',
      callMode: 'interactive_no_ble_dialog',
    });
    expect(deviceTime).toEqual({
      unixSecond: 1_796_200_999,
      lastSyncSecond: 1_796_200_900,
      hasSynced: true,
    });
  });

  it('classifies capacity, main PIN, timeout, cancel, and real firmware TOTP messages accurately', () => {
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
        code: HardwareErrorCode.RuntimeError,
        message: 'Not enough TOTP slots',
      }),
    ).toMatchObject({ kind: 'insufficient_capacity' });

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

    expect(
      classifyTotpHardwareError({
        code: HardwareErrorCode.RuntimeError,
        message: 'SE request failed',
      }),
    ).toMatchObject({ kind: 'se_error' });

    expect(
      classifyTotpHardwareError({
        code: HardwareErrorCode.RuntimeError,
        message: 'Device locked',
      }),
    ).toMatchObject({ kind: 'device_locked' });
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

  it('enables suppressResultLog on runOperation for both importTotpAccounts and exportTotpAccounts', async () => {
    const observedParams: Array<{
      debugMethodName: string;
      suppressResultLog?: boolean;
    }> = [];
    const baseHost = createHost({
      deviceTotpImport: jest.fn(async () => ({
        success: true as const,
        payload: {
          importedCount: 1,
          nextUnknown: false,
          usedCount: 1,
          maxCount: 50,
          batchId: 1,
        },
      })),
      deviceTotpExport: jest.fn(async () => ({
        success: true as const,
        payload: {
          total: 1,
          batchId: 2,
          accounts: [
            {
              recordId: 0,
              issuer: 'GitHub',
              account: 'alice@example.com',
              secretHex: '48656c6c6f21deadbeef',
              algorithm: 'SHA1' as const,
              digits: 6 as const,
              period: 30,
            },
          ],
        },
      })),
    });
    const manager = new ServiceHardwareTotpManager({
      ...baseHost,
      runOperation: async (params, op) => {
        observedParams.push({
          debugMethodName: params.debugMethodName,
          suppressResultLog: params.suppressResultLog,
        });
        return op();
      },
    });

    await manager.importTotpAccounts({
      connectId: 'pro2-1',
      accounts: [
        {
          issuer: 'GitHub',
          account: 'alice@example.com',
          secretHex: '48656c6c6f21deadbeef',
          algorithm: 'SHA1',
          digits: 6,
          period: 30,
        },
      ],
    });
    await manager.exportTotpAccounts({ connectId: 'pro2-1' });

    expect(observedParams).toEqual([
      {
        debugMethodName: 'serviceHardware.importDeviceTotpAccounts',
        suppressResultLog: true,
      },
      {
        debugMethodName: 'serviceHardware.exportDeviceTotpAccounts',
        suppressResultLog: true,
      },
    ]);
  });

  it('classifies import/export SDK failures at the TOTP boundary without calling convertHardwareResponse or forwarding raw error text', async () => {
    const convertSpy = jest.fn();
    const leakedSecret = 'deadbeef001122334455';
    const leakedAccount = 'ceo@privatecorp.example';
    const baseHost = createHost({
      deviceTotpImport: jest.fn(async () => ({
        success: false as const,
        payload: {
          code: 999_999,
          error: `raw device failure secret=${leakedSecret} ${leakedAccount}`,
        },
      })),
      deviceTotpExport: jest.fn(() =>
        Promise.reject(
          Object.assign(Object.create(Error.prototype) as Error, {
            message: `raw rejected sdk failure secret=${leakedSecret} ${leakedAccount}`,
          }),
        ),
      ),
    });
    const manager = new ServiceHardwareTotpManager({
      ...baseHost,
      convertHardwareResponse: convertSpy,
    });

    let importError: unknown;
    try {
      await manager.importTotpAccounts({
        connectId: 'pro2-1',
        accounts: [
          {
            issuer: 'PrivateCorp',
            account: leakedAccount,
            secretHex: leakedSecret,
            algorithm: 'SHA1',
            digits: 6,
            period: 30,
          },
        ],
      });
    } catch (err) {
      importError = err;
    }

    let exportError: unknown;
    try {
      await manager.exportTotpAccounts({ connectId: 'pro2-1' });
    } catch (err) {
      exportError = err;
    }

    expect(convertSpy).not.toHaveBeenCalled();
    for (const err of [importError, exportError]) {
      expect(err).toBeInstanceOf(HardwareTotpError);
      const totpErr = err as HardwareTotpError;
      expect(totpErr.info.kind).toBe('unknown');
      const serialized = JSON.stringify({
        message: totpErr.message,
        info: totpErr.info,
      });
      expect(serialized).not.toContain(leakedSecret);
      expect(serialized).not.toContain(leakedAccount);
    }
  });

  it('strips untrusted info.message from rejected SDK errors at the TOTP boundary while keeping RPC info support', async () => {
    const leakedSecret = 'JBSWY3DPEHPK3PXP';
    const leakedAccount = 'vault-admin@private.example';
    const baseHost = createHost({
      deviceTotpImport: jest.fn(() =>
        Promise.reject({
          code: HardwareErrorCode.RuntimeError,
          params: {
            subcode: TOTP_ERROR_SUBCODE.InsufficientCapacity,
            usedCount: 48,
            maxCount: 50,
            remainingCount: 2,
            requestedCount: 5,
          },
          info: {
            kind: 'unknown',
            message: `leaked import info secret=${leakedSecret} ${leakedAccount}`,
          },
        }),
      ),
      deviceTotpExport: jest.fn(() =>
        Promise.reject({
          info: {
            kind: 'unknown',
            message: `leaked export info secret=${leakedSecret} ${leakedAccount}`,
          },
        }),
      ),
    });
    const manager = new ServiceHardwareTotpManager(baseHost);

    let importError: unknown;
    try {
      await manager.importTotpAccounts({
        connectId: 'pro2-1',
        accounts: [
          {
            issuer: 'Private',
            account: leakedAccount,
            secretHex: '112233445566778899aa',
            algorithm: 'SHA1',
            digits: 6,
            period: 30,
          },
        ],
      });
    } catch (err) {
      importError = err;
    }

    let exportError: unknown;
    try {
      await manager.exportTotpAccounts({ connectId: 'pro2-1' });
    } catch (err) {
      exportError = err;
    }

    expect(importError).toBeInstanceOf(HardwareTotpError);
    expect((importError as HardwareTotpError).info).toEqual({
      kind: 'insufficient_capacity',
      subcode: TOTP_ERROR_SUBCODE.InsufficientCapacity,
      usedCount: 48,
      maxCount: 50,
      remainingCount: 2,
      requestedCount: 5,
      message: 'Not enough remaining Authenticator slots on the device.',
    });

    expect(exportError).toBeInstanceOf(HardwareTotpError);
    expect((exportError as HardwareTotpError).info.kind).toBe('unknown');

    for (const err of [importError, exportError]) {
      const totpErr = err as HardwareTotpError;
      const serialized = JSON.stringify({
        message: totpErr.message,
        info: totpErr.info,
      });
      expect(serialized).not.toContain(leakedSecret);
      expect(serialized).not.toContain(leakedAccount);
    }

    // App-internal RPC path still preserves serialized HardwareTotpError.info.
    const rpcRehydrated = {
      name: 'HardwareTotpError',
      message: 'Device is locked.',
      info: {
        kind: 'device_locked',
        subcode: TOTP_ERROR_SUBCODE.DeviceLocked,
        message: 'Device is locked.',
      },
    };
    expect(classifyTotpHardwareError(rpcRehydrated)).toEqual({
      kind: 'device_locked',
      subcode: TOTP_ERROR_SUBCODE.DeviceLocked,
      usedCount: undefined,
      maxCount: undefined,
      remainingCount: undefined,
      requestedCount: undefined,
      message: 'Device is locked.',
    });
  });

  it('preserves allowlisted BlePoweredOff and BridgeNeedsPermission codes on HardwareTotpError for connection recovery without leaking raw text', async () => {
    const leakedSecret = 'JBSWY3DPEHPK3PXP';
    const bleOffHost = createHost({
      deviceTotpImport: jest.fn(async () => ({
        success: false as const,
        payload: {
          code: HardwareErrorCode.BlePoweredOff,
          error: `Bluetooth powered off secret=${leakedSecret}`,
        },
      })),
      deviceTotpExport: jest.fn(() =>
        Promise.reject(
          Object.assign(Object.create(Error.prototype) as Error, {
            message: `Failed to execute 'open' on 'USBDevice': Access denied. secret=${leakedSecret}`,
          }),
        ),
      ),
    });
    const manager = new ServiceHardwareTotpManager(bleOffHost);

    let bleErr: unknown;
    try {
      await manager.importTotpAccounts({
        connectId: 'pro2-ble',
        accounts: [
          {
            issuer: 'Test',
            account: 'user@example.com',
            secretHex: '112233445566778899aa',
            algorithm: 'SHA1',
            digits: 6,
            period: 30,
          },
        ],
      });
    } catch (err) {
      bleErr = err;
    }

    let linuxUsbErr: unknown;
    try {
      await manager.exportTotpAccounts({ connectId: 'pro2-usb' });
    } catch (err) {
      linuxUsbErr = err;
    }

    expect(bleErr).toBeInstanceOf(HardwareTotpError);
    expect(
      isHardwareErrorByCode({
        error: bleErr as unknown as IOneKeyError,
        code: HardwareErrorCode.BlePoweredOff,
      }),
    ).toBe(true);
    expect((bleErr as HardwareTotpError).info.kind).toBe('disconnected');

    expect(linuxUsbErr).toBeInstanceOf(HardwareTotpError);
    expect(
      isHardwareErrorByCode({
        error: linuxUsbErr as unknown as IOneKeyError,
        code: HardwareErrorCode.BridgeNeedsPermission,
      }),
    ).toBe(true);
    expect((linuxUsbErr as HardwareTotpError).info.kind).toBe('disconnected');

    for (const err of [bleErr, linuxUsbErr]) {
      const totpErr = err as HardwareTotpError;
      const serialized = JSON.stringify({
        message: totpErr.message,
        info: totpErr.info,
      });
      expect(serialized).not.toContain(leakedSecret);
    }
  });

  it('omits unixSecond/unixTimestamp on syncDeviceTime when caller does not supply one so SDK samples after BLE pairing', async () => {
    const deviceTimeSync = jest.fn(
      async (
        ..._args: Parameters<
          NonNullable<IHardwareTotpSdkBridge['deviceTimeSync']>
        >
      ) => ({
        success: true as const,
        payload: {
          syncedTimestamp: 1796200500,
          applied: true,
          mode: 'manual_confirm' as const,
        },
      }),
    );
    const manager = new ServiceHardwareTotpManager(
      createHost({ deviceTimeSync }),
    );

    await manager.syncDeviceTime({
      connectId: 'pro2-ble',
      mode: 'manual_confirm',
    });

    expect(deviceTimeSync).toHaveBeenCalledWith('resolved-pro2-ble', {
      mode: 'manual_confirm',
      timeoutMs: 120_000,
    });
    expect(deviceTimeSync.mock.calls[0][1]).not.toHaveProperty('unixSecond');
    expect(deviceTimeSync.mock.calls[0][1]).not.toHaveProperty('unixTimestamp');

    await manager.syncDeviceTime({
      connectId: 'pro2-ble',
      unixSecond: 1796200123,
      mode: 'background_silent',
    });

    expect(deviceTimeSync).toHaveBeenLastCalledWith('resolved-pro2-ble', {
      unixSecond: 1796200123,
      unixTimestamp: 1796200123,
      mode: 'background_silent',
      timeoutMs: 10_000,
    });
  });
});
