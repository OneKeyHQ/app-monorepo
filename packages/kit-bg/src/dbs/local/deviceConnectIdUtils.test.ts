import {
  resolveOneKeyDeviceConnectIdFallback,
  resolveSafeDeviceConnectIdBackfill,
} from '@onekeyhq/shared/src/utils/deviceUtils';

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
