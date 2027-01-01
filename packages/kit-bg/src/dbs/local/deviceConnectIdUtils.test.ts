import {
  hasConflictingDeviceIdForConnectId,
  isSynthesizedOneKeyConnectIdConflicting,
  resolveOneKeyDeviceConnectIdFallback,
  resolveOneKeyDeviceConnectIdWithMeta,
  resolveSafeDeviceConnectIdBackfill,
} from '@onekeyhq/shared/src/utils/deviceUtils';
import { EHardwareVendor } from '@onekeyhq/shared/types/device';

describe('resolveSafeDeviceConnectIdBackfill', () => {
  it('returns undefined when connectId is already populated', () => {
    expect(
      resolveSafeDeviceConnectIdBackfill({
        item: {
          connectId: 'C1S_SERIAL',
          usbConnectId: 'C1S_SERIAL',
          bleConnectId: undefined,
        },
        serialNo: 'C1S_SERIAL',
        eventConnectId: 'C1S_SERIAL',
        isNative: false,
      }),
    ).toBeUndefined();
  });

  it('backfills from usbConnectId or valid serialNo on desktop without using eventConnectId', () => {
    expect(
      resolveSafeDeviceConnectIdBackfill({
        item: {
          connectId: '',
          usbConnectId: 'C1S_USB_SERIAL',
          bleConnectId: undefined,
        },
        serialNo: 'C1S_EVENT_SERIAL',
        eventConnectId: '714D4C59EF4AF3DF00D92885755C4A58',
        isNative: false,
      }),
    ).toBe('C1S_USB_SERIAL');

    expect(
      resolveSafeDeviceConnectIdBackfill({
        item: {
          connectId: '',
          usbConnectId: undefined,
          bleConnectId: '714D4C59EF4AF3DF00D92885755C4A58',
        },
        serialNo: 'PRB09B0058A',
        eventConnectId: '714D4C59EF4AF3DF00D92885755C4A58',
        isNative: false,
      }),
    ).toBe('PRB09B0058A');

    // Never copy a desktop BLE peripheral UUID from eventConnectId into connectId.
    expect(
      resolveSafeDeviceConnectIdBackfill({
        item: {
          connectId: '',
          usbConnectId: undefined,
          bleConnectId: '714D4C59EF4AF3DF00D92885755C4A58',
        },
        serialNo: '00000000',
        eventConnectId: '714D4C59EF4AF3DF00D92885755C4A58',
        isNative: false,
      }),
    ).toBeUndefined();
  });

  it('refuses to backfill a desktop value that collides with bleConnectId', () => {
    expect(
      resolveSafeDeviceConnectIdBackfill({
        item: {
          connectId: '',
          usbConnectId: undefined,
          bleConnectId: 'prb09b0058a',
        },
        serialNo: 'PRB09B0058A',
        eventConnectId: 'PRB09B0058A',
        isNative: false,
      }),
    ).toBeUndefined();
  });

  it('backfills from bleConnectId or non-serial eventConnectId on native', () => {
    expect(
      resolveSafeDeviceConnectIdBackfill({
        item: {
          connectId: '',
          usbConnectId: 'C1S_SERIAL',
          bleConnectId: 'F7E44000-1D2C-1C79-509D-55DFDC8201FF',
        },
        serialNo: 'C1S_SERIAL',
        eventConnectId: 'OTHER_EVENT_ID',
        isNative: true,
      }),
    ).toBe('F7E44000-1D2C-1C79-509D-55DFDC8201FF');

    expect(
      resolveSafeDeviceConnectIdBackfill({
        item: {
          connectId: '',
          usbConnectId: undefined,
          bleConnectId: undefined,
        },
        serialNo: 'C1S_SERIAL',
        eventConnectId: 'AA:BB:CC:DD:EE:FF',
        isNative: true,
      }),
    ).toBe('AA:BB:CC:DD:EE:FF');

    // Never backfill a USB serial as native BLE connectId.
    expect(
      resolveSafeDeviceConnectIdBackfill({
        item: {
          connectId: '',
          usbConnectId: 'C1S_SERIAL',
          bleConnectId: undefined,
        },
        serialNo: 'C1S_SERIAL',
        eventConnectId: 'C1S_SERIAL',
        isNative: true,
      }),
    ).toBeUndefined();
  });
});

describe('resolveOneKeyDeviceConnectIdFallback', () => {
  it('returns the persisted connectId unchanged when non-empty', () => {
    expect(
      resolveOneKeyDeviceConnectIdFallback({
        device: {
          connectId: 'C1S_DIRECT',
          usbConnectId: 'C1S_USB',
          bleConnectId: 'BLE_UUID',
          uuid: 'C1S_UUID',
        },
        isNative: false,
      }),
    ).toBe('C1S_DIRECT');
  });

  it('falls back through usbConnectId, serialNo, features serial, uuid, then bleConnectId on desktop', () => {
    expect(
      resolveOneKeyDeviceConnectIdFallback({
        device: {
          connectId: '',
          usbConnectId: 'C1S_USB',
          bleConnectId: 'BLE_UUID',
          uuid: 'C1S_UUID',
        },
        isNative: false,
      }),
    ).toBe('C1S_USB');

    expect(
      resolveOneKeyDeviceConnectIdFallback({
        device: {
          connectId: '',
          usbConnectId: undefined,
          bleConnectId: 'BLE_UUID',
          uuid: 'C1S_UUID',
          deviceStateInfo: {
            identity: { serialNo: 'C1S_STATE_SERIAL' },
          } as never,
        },
        isNative: false,
      }),
    ).toBe('C1S_STATE_SERIAL');

    expect(
      resolveOneKeyDeviceConnectIdFallback({
        device: {
          connectId: '',
          usbConnectId: undefined,
          bleConnectId: 'BLE_UUID',
          uuid: 'C1S_UUID',
          featuresInfo: { onekey_serial_no: 'C1S_FEATURES_SERIAL' } as never,
        },
        isNative: false,
      }),
    ).toBe('C1S_FEATURES_SERIAL');

    expect(
      resolveOneKeyDeviceConnectIdFallback({
        device: {
          connectId: '',
          usbConnectId: undefined,
          bleConnectId: 'BLE_UUID',
          uuid: 'C1S_UUID',
        },
        isNative: false,
      }),
    ).toBe('C1S_UUID');

    expect(
      resolveOneKeyDeviceConnectIdFallback({
        device: {
          connectId: '',
          usbConnectId: undefined,
          bleConnectId: 'BLE_UUID',
          uuid: '000000',
        },
        isNative: false,
      }),
    ).toBe('BLE_UUID');
  });

  it('prefers bleConnectId over usbConnectId on native and never falls back to uuid', () => {
    expect(
      resolveOneKeyDeviceConnectIdFallback({
        device: {
          connectId: '',
          usbConnectId: 'C1S_USB',
          bleConnectId: 'F7E44000-1D2C-1C79-509D-55DFDC8201FF',
          uuid: 'C1S_UUID',
        },
        isNative: true,
      }),
    ).toBe('F7E44000-1D2C-1C79-509D-55DFDC8201FF');

    expect(
      resolveOneKeyDeviceConnectIdFallback({
        device: {
          connectId: '',
          usbConnectId: undefined,
          bleConnectId: undefined,
          uuid: 'C1S_UUID',
        },
        isNative: true,
      }),
    ).toBe('');
  });
});

describe('resolveOneKeyDeviceConnectIdWithMeta & synthesized serial conflict detection', () => {
  it('distinguishes persisted transport handles from synthesized serial fallbacks', () => {
    expect(
      resolveOneKeyDeviceConnectIdWithMeta({
        device: {
          connectId: 'DIRECT_ID',
          uuid: 'SN-1',
        },
        isNative: false,
      }),
    ).toEqual({ connectId: 'DIRECT_ID', isSynthesized: false });

    expect(
      resolveOneKeyDeviceConnectIdWithMeta({
        device: {
          connectId: '',
          usbConnectId: 'SN-1',
          uuid: 'SN-1',
        },
        isNative: false,
      }),
    ).toEqual({ connectId: 'SN-1', isSynthesized: false });

    expect(
      resolveOneKeyDeviceConnectIdWithMeta({
        device: {
          connectId: '',
          usbConnectId: undefined,
          bleConnectId: undefined,
          uuid: 'SN-1',
        },
        isNative: false,
      }),
    ).toEqual({ connectId: 'SN-1', isSynthesized: true });

    expect(
      resolveOneKeyDeviceConnectIdWithMeta({
        device: {
          connectId: '',
          usbConnectId: undefined,
          bleConnectId: 'BLE-1',
          uuid: '',
        },
        isNative: false,
      }),
    ).toEqual({ connectId: 'BLE-1', isSynthesized: false });
  });

  it('detects when a synthesized serial is already claimed by a different deviceId of the same vendor', async () => {
    const devices = [
      {
        id: 'db-stale',
        vendor: EHardwareVendor.onekey,
        deviceId: 'old-id',
        connectId: '',
        usbConnectId: undefined,
        bleConnectId: undefined,
        uuid: 'SN-1',
      },
      {
        id: 'db-live',
        vendor: EHardwareVendor.onekey,
        deviceId: 'new-id',
        connectId: 'SN-1',
        usbConnectId: 'SN-1',
        bleConnectId: 'BLE-NEW',
        uuid: 'SN-1',
      },
    ];

    expect(
      hasConflictingDeviceIdForConnectId({
        devices,
        connectId: 'sn-1',
        expectedDeviceId: 'old-id',
      }),
    ).toBe(true);

    expect(
      hasConflictingDeviceIdForConnectId({
        devices,
        connectId: 'SN-1',
        expectedDeviceId: 'new-id',
      }),
    ).toBe(false);

    // Unclaimed serial on a single corrupted row has no conflicting owner.
    expect(
      hasConflictingDeviceIdForConnectId({
        devices: [devices[0]],
        connectId: 'SN-1',
        expectedDeviceId: 'old-id',
      }),
    ).toBe(false);

    // Different vendor claiming the same string is not a OneKey conflict.
    expect(
      hasConflictingDeviceIdForConnectId({
        devices: [
          devices[0],
          { ...devices[1], vendor: EHardwareVendor.trezor },
        ],
        connectId: 'SN-1',
        expectedDeviceId: 'old-id',
      }),
    ).toBe(false);

    await expect(
      isSynthesizedOneKeyConnectIdConflicting({
        connectId: 'SN-1',
        expectedDeviceId: 'old-id',
        getAllDevices: async () => ({ devices: devices as never }),
      }),
    ).resolves.toBe(true);

    await expect(
      isSynthesizedOneKeyConnectIdConflicting({
        connectId: 'SN-1',
        expectedDeviceId: 'old-id',
        getDeviceByQuery: async () => devices[1] as never,
      }),
    ).resolves.toBe(true);
  });
});
