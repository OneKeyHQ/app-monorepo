import { EDeviceType } from '@onekeyfe/hd-shared';

import type { IOneKeyDeviceFeatures } from '@onekeyhq/shared/types/device';

import {
  isSameBleConnectId,
  resolveFirmwareReconnectDevice,
  selectFirmwareReconnectDevice,
} from './firmwareReconnectUtils';

import type { SearchDevice } from '@onekeyfe/hd-core';

const createDevice = (
  overrides: Partial<SearchDevice> & {
    mode?: string;
    features?: IOneKeyDeviceFeatures;
  } = {},
) =>
  ({
    connectId: 'CLA45F0023',
    serialNo: 'CLA45F0023',
    uuid: 'CLA45F0023',
    deviceId: 'device-id',
    deviceType: 'classic1s',
    name: 'OneKey Classic 1S',
    commType: 'webusb',
    mode: 'normal',
    ...overrides,
  }) as SearchDevice;

describe('firmwareReconnectUtils', () => {
  const bootloaderDevice = createDevice({
    connectId: '000000000000000000000000',
    serialNo: '',
    uuid: '',
    deviceId: null,
    mode: 'bootloader',
    features: { bootloader_mode: true } as IOneKeyDeviceFeatures,
  });
  const normalDevice = createDevice();

  it('selects the unique normal device after a bootloader identity change', () => {
    expect(
      selectFirmwareReconnectDevice({
        previousDevice: bootloaderDevice,
        devices: [bootloaderDevice, normalDevice],
      }),
    ).toBe(normalDevice);
  });

  it('reads fresh features with the newly enumerated connectId', async () => {
    const features = {
      bootloader_mode: null,
      device_id: 'device-id',
    } as IOneKeyDeviceFeatures;
    const getFeatures = jest.fn().mockResolvedValue(features);
    const onConnectId = jest.fn();

    await expect(
      resolveFirmwareReconnectDevice({
        previousDevice: bootloaderDevice,
        devices: [normalDevice],
        getFeatures,
        onConnectId,
      }),
    ).resolves.toEqual({ device: normalDevice, features });
    expect(onConnectId).toHaveBeenCalledWith('CLA45F0023');
    expect(getFeatures).toHaveBeenCalledWith('CLA45F0023');
    expect(getFeatures).not.toHaveBeenCalledWith('000000000000000000000000');
  });

  it('uses stable identity when more than one same-model device is present', () => {
    const previousNormalDevice = createDevice();
    const otherNormalDevice = createDevice({
      connectId: 'CLA45F0099',
      serialNo: 'CLA45F0099',
      uuid: 'CLA45F0099',
      deviceId: 'other-device-id',
    });

    expect(
      selectFirmwareReconnectDevice({
        previousDevice: previousNormalDevice,
        devices: [otherNormalDevice, normalDevice],
      }),
    ).toBe(normalDevice);
  });

  it('keeps retrying while the only device is still in bootloader mode', async () => {
    const getFeatures = jest.fn().mockResolvedValue({
      bootloader_mode: true,
    } as IOneKeyDeviceFeatures);

    await expect(
      resolveFirmwareReconnectDevice({
        previousDevice: bootloaderDevice,
        devices: [bootloaderDevice],
        getFeatures,
      }),
    ).rejects.toThrow('Firmware device is still in bootloader mode');
  });

  it('fails closed when multiple same-model devices cannot be distinguished', () => {
    const secondNormalDevice = createDevice({
      connectId: 'CLA45F0099',
      serialNo: 'CLA45F0099',
      uuid: 'CLA45F0099',
      deviceId: 'other-device-id',
    });

    expect(
      selectFirmwareReconnectDevice({
        previousDevice: bootloaderDevice,
        devices: [normalDevice, secondNormalDevice],
      }),
    ).toBeUndefined();
  });

  it('returns a confirmed bootloader only when recovery is explicitly allowed', async () => {
    const features = {
      bootloader_mode: true,
      device_id: normalDevice.deviceId,
    } as IOneKeyDeviceFeatures;
    const getFeatures = jest.fn().mockResolvedValue(features);
    await expect(
      resolveFirmwareReconnectDevice({
        previousDevice: normalDevice,
        devices: [normalDevice],
        getFeatures,
      }),
    ).rejects.toThrow('still in bootloader');
    await expect(
      resolveFirmwareReconnectDevice({
        previousDevice: normalDevice,
        devices: [normalDevice],
        getFeatures,
        allowBootloaderRecovery: true,
      }),
    ).resolves.toEqual({ device: normalDevice, features });
  });

  it.each([true, false])(
    'rejects a fresh identity mismatch in bootloader=%s',
    async (bootloaderMode) => {
      await expect(
        resolveFirmwareReconnectDevice({
          previousDevice: normalDevice,
          devices: [normalDevice],
          getFeatures: jest.fn().mockResolvedValue({
            bootloader_mode: bootloaderMode,
            device_id: 'other-device-id',
          }),
          allowBootloaderRecovery: true,
        }),
      ).rejects.toThrow('identity changed');
    },
  );

  it('accepts stable search identity when bootloader omits device_id', async () => {
    const device = createDevice({ deviceId: null, mode: 'bootloader' });
    const features = { bootloader_mode: true } as IOneKeyDeviceFeatures;
    await expect(
      resolveFirmwareReconnectDevice({
        previousDevice: normalDevice,
        devices: [device],
        getFeatures: jest.fn().mockResolvedValue(features),
        allowBootloaderRecovery: true,
      }),
    ).resolves.toEqual({ device, features });
  });

  it('supports a unique bootloader with only zero-filled identity placeholders', async () => {
    const features = { bootloader_mode: true } as IOneKeyDeviceFeatures;
    await expect(
      resolveFirmwareReconnectDevice({
        previousDevice: normalDevice,
        devices: [bootloaderDevice],
        getFeatures: jest.fn().mockResolvedValue(features),
        allowBootloaderRecovery: true,
      }),
    ).resolves.toEqual({ device: bootloaderDevice, features });
  });

  it('rejects a bootloader with conflicting search identity when device_id is unavailable', async () => {
    await expect(
      resolveFirmwareReconnectDevice({
        previousDevice: normalDevice,
        devices: [
          createDevice({
            mode: 'bootloader',
            deviceId: null,
            connectId: 'other-connect-id',
            serialNo: 'other-serial',
            uuid: 'other-uuid',
          }),
        ],
        getFeatures: jest.fn().mockResolvedValue({ bootloader_mode: true }),
        allowBootloaderRecovery: true,
      }),
    ).rejects.toThrow('bootloader identity was not confirmed');
  });

  it('fails closed for ambiguous bootloaders even when recovery is allowed', async () => {
    await expect(
      resolveFirmwareReconnectDevice({
        previousDevice: normalDevice,
        devices: [bootloaderDevice, { ...bootloaderDevice, connectId: '0000' }],
        getFeatures: jest.fn(),
        allowBootloaderRecovery: true,
      }),
    ).rejects.toThrow('not uniquely identified');
  });

  it('prefers the identified bootloader over another same-model application device for recovery', async () => {
    const device = createDevice({ mode: 'bootloader' });
    const otherDevice = createDevice({
      deviceId: 'other-device-id',
      serialNo: 'other-serial',
      uuid: 'other-uuid',
      connectId: 'other-connect-id',
    });
    const features = {
      bootloader_mode: true,
      device_id: normalDevice.deviceId,
    } as IOneKeyDeviceFeatures;
    await expect(
      resolveFirmwareReconnectDevice({
        previousDevice: normalDevice,
        devices: [otherDevice, device],
        getFeatures: jest.fn().mockResolvedValue(features),
        allowBootloaderRecovery: true,
      }),
    ).resolves.toEqual({ device, features });
  });

  it('propagates a failed connection instead of returning a recovery device', async () => {
    await expect(
      resolveFirmwareReconnectDevice({
        previousDevice: normalDevice,
        devices: [normalDevice],
        getFeatures: jest.fn().mockRejectedValue(new Error('Disconnected')),
        allowBootloaderRecovery: true,
      }),
    ).rejects.toThrow('Disconnected');
  });

  describe('BLE connectId case-insensitive reconnect matching', () => {
    const createBleNeoDevice = (
      overrides: Partial<SearchDevice> & {
        mode?: string;
        features?: IOneKeyDeviceFeatures;
      } = {},
    ) =>
      createDevice({
        connectId: 'BF0BB072-1234-5678-9ABC-DEF01234C554',
        serialNo: null,
        uuid: '',
        deviceId: null,
        deviceType: EDeviceType.Neo,
        name: 'OneKey Neo',
        commType: 'ble',
        mode: 'normal',
        ...overrides,
      });

    it('matches the target Neo among multiple nearby Neo devices when BLE connectId changes case', async () => {
      const preUpdateNeo = createBleNeoDevice({
        connectId: 'BF0BB072-1234-5678-9ABC-DEF01234C554',
      });
      const postUpdateTargetNeo = createBleNeoDevice({
        connectId: 'bf0bb072-1234-5678-9abc-def01234c554',
      });
      const nearbyNeoDevices = [
        createBleNeoDevice({
          connectId: '11111111-1234-5678-9abc-def012340001',
        }),
        postUpdateTargetNeo,
        createBleNeoDevice({
          connectId: '22222222-1234-5678-9abc-def012340002',
        }),
        createBleNeoDevice({
          connectId: '33333333-1234-5678-9abc-def012340003',
        }),
      ];

      expect(
        selectFirmwareReconnectDevice({
          previousDevice: preUpdateNeo,
          devices: nearbyNeoDevices,
        }),
      ).toBe(postUpdateTargetNeo);

      const features = {
        bootloader_mode: false,
        device_id: 'neo-device-id',
      } as IOneKeyDeviceFeatures;
      const getFeatures = jest.fn().mockResolvedValue(features);
      const onConnectId = jest.fn();

      await expect(
        resolveFirmwareReconnectDevice({
          previousDevice: preUpdateNeo,
          devices: nearbyNeoDevices,
          getFeatures,
          onConnectId,
        }),
      ).resolves.toEqual({ device: postUpdateTargetNeo, features });

      // Preserves scanned connectId casing rather than mutating to lowercase/uppercase.
      expect(postUpdateTargetNeo.connectId).toBe(
        'bf0bb072-1234-5678-9abc-def01234c554',
      );
      expect(preUpdateNeo.connectId).toBe(
        'BF0BB072-1234-5678-9ABC-DEF01234C554',
      );
      expect(onConnectId).toHaveBeenCalledWith(
        'bf0bb072-1234-5678-9abc-def01234c554',
      );
      expect(getFeatures).toHaveBeenCalledWith(
        'bf0bb072-1234-5678-9abc-def01234c554',
      );
    });

    it.each(['ble', 'electron-ble'] as const)(
      'confirms bootloader recovery when %s connectId changes case',
      async (commType) => {
        const preUpdateNeo = createBleNeoDevice({
          commType,
          connectId: 'BF0BB072-1234-5678-9ABC-DEF01234C554',
        });
        const bootloaderTargetNeo = createBleNeoDevice({
          commType,
          connectId: 'bf0bb072-1234-5678-9abc-def01234c554',
          mode: 'bootloader',
        });
        const features = { bootloader_mode: true } as IOneKeyDeviceFeatures;

        await expect(
          resolveFirmwareReconnectDevice({
            previousDevice: preUpdateNeo,
            devices: [
              bootloaderTargetNeo,
              createBleNeoDevice({
                commType,
                connectId: '22222222-1234-5678-9abc-def012340002',
              }),
            ],
            getFeatures: jest.fn().mockResolvedValue(features),
            allowBootloaderRecovery: true,
          }),
        ).resolves.toEqual({ device: bootloaderTargetNeo, features });
      },
    );

    it.each([
      {
        label: 'colon-separated MAC',
        commType: 'ble' as const,
        before: 'AA:BB:CC:DD:EE:FF',
        after: 'aa:bb:cc:dd:ee:ff',
        other: '11:22:33:44:55:66',
      },
      {
        label: 'compact hex locator',
        commType: 'electron-ble' as const,
        before: 'BF0BB072123456789ABCDEF01234C554',
        after: 'bf0bb072123456789abcdef01234c554',
        other: '11111111123456789abcdef012340001',
      },
    ])(
      'matches $label BLE connectIds case-insensitively',
      ({ commType, before, after, other }) => {
        const preUpdateNeo = createBleNeoDevice({
          commType,
          connectId: before,
        });
        const postUpdateNeo = createBleNeoDevice({
          commType,
          connectId: after,
        });
        const otherNeo = createBleNeoDevice({ commType, connectId: other });

        expect(isSameBleConnectId(preUpdateNeo, postUpdateNeo)).toBe(true);
        expect(
          selectFirmwareReconnectDevice({
            previousDevice: preUpdateNeo,
            devices: [otherNeo, postUpdateNeo],
          }),
        ).toBe(postUpdateNeo);
      },
    );

    it('keeps webble Base64 connectIds strictly case-sensitive', () => {
      const preUpdateWebBle = createBleNeoDevice({
        commType: 'webble',
        connectId: 'AbCdEf1234567890==',
      });
      const differentCaseWebBle = createBleNeoDevice({
        commType: 'webble',
        connectId: 'abcdef1234567890==',
      });
      const exactCaseWebBle = createBleNeoDevice({
        commType: 'webble',
        connectId: 'AbCdEf1234567890==',
      });
      const otherWebBle = createBleNeoDevice({
        commType: 'webble',
        connectId: 'ZyXwVu0987654321==',
      });

      expect(isSameBleConnectId(preUpdateWebBle, differentCaseWebBle)).toBe(
        false,
      );
      expect(
        selectFirmwareReconnectDevice({
          previousDevice: preUpdateWebBle,
          devices: [differentCaseWebBle, otherWebBle],
        }),
      ).toBeUndefined();
      expect(
        selectFirmwareReconnectDevice({
          previousDevice: preUpdateWebBle,
          devices: [differentCaseWebBle, exactCaseWebBle],
        }),
      ).toBe(exactCaseWebBle);
    });

    it('keeps non-hex ble connectIds and cross-transport BLE pairs case-sensitive', () => {
      const previousCustomBle = createBleNeoDevice({
        commType: 'ble',
        connectId: 'Neo-Custom-ID',
      });
      const lowercaseCustomBle = createBleNeoDevice({
        commType: 'ble',
        connectId: 'neo-custom-id',
      });
      const otherCustomBle = createBleNeoDevice({
        commType: 'ble',
        connectId: 'Neo-Other-ID',
      });
      const desktopBleSameUuid = createBleNeoDevice({
        commType: 'electron-ble',
        connectId: 'bf0bb072-1234-5678-9abc-def01234c554',
      });

      expect(isSameBleConnectId(previousCustomBle, lowercaseCustomBle)).toBe(
        false,
      );
      expect(
        selectFirmwareReconnectDevice({
          previousDevice: previousCustomBle,
          devices: [lowercaseCustomBle, otherCustomBle],
        }),
      ).toBeUndefined();
      expect(
        isSameBleConnectId(
          createBleNeoDevice({
            commType: 'ble',
            connectId: 'BF0BB072-1234-5678-9ABC-DEF01234C554',
          }),
          desktopBleSameUuid,
        ),
      ).toBe(false);
    });

    it('does not false-match nearby Neo devices with different BLE UUIDs', () => {
      const preUpdateNeo = createBleNeoDevice({
        connectId: 'BF0BB072-1234-5678-9ABC-DEF01234C554',
      });
      const otherNeoDevices = [
        createBleNeoDevice({
          connectId: '11111111-1234-5678-9abc-def012340001',
        }),
        createBleNeoDevice({
          connectId: '22222222-1234-5678-9abc-def012340002',
        }),
        createBleNeoDevice({
          connectId: '33333333-1234-5678-9abc-def012340003',
        }),
      ];

      expect(
        selectFirmwareReconnectDevice({
          previousDevice: preUpdateNeo,
          devices: otherNeoDevices,
        }),
      ).toBeUndefined();
    });

    it('ignores empty, whitespace-only, and zero-filled BLE connectIds', () => {
      const whitespaceNeo = createBleNeoDevice({ connectId: '   ' });
      const emptyNeo = createBleNeoDevice({ connectId: '' });
      const zeroNeo = createBleNeoDevice({
        connectId: '000000000000000000000000',
      });
      const validNeo1 = createBleNeoDevice({
        connectId: '11111111-1234-5678-9abc-def012340001',
      });
      const validNeo2 = createBleNeoDevice({
        connectId: '22222222-1234-5678-9abc-def012340002',
      });

      expect(isSameBleConnectId(whitespaceNeo, whitespaceNeo)).toBe(false);
      expect(isSameBleConnectId(emptyNeo, emptyNeo)).toBe(false);
      expect(isSameBleConnectId(zeroNeo, zeroNeo)).toBe(false);
      expect(
        selectFirmwareReconnectDevice({
          previousDevice: whitespaceNeo,
          devices: [whitespaceNeo, emptyNeo],
        }),
      ).toBeUndefined();
      expect(
        selectFirmwareReconnectDevice({
          previousDevice: whitespaceNeo,
          devices: [validNeo1, validNeo2],
        }),
      ).toBeUndefined();
    });

    it('keeps non-BLE connectId matching case-sensitive', () => {
      const previousUsbDevice = createDevice({
        commType: 'webusb',
        connectId: 'USB-DEVICE-A',
        serialNo: '',
        uuid: '',
        deviceId: null,
      });
      const lowercaseUsbDevice = createDevice({
        commType: 'webusb',
        connectId: 'usb-device-a',
        serialNo: '',
        uuid: '',
        deviceId: null,
      });
      const otherUsbDevice = createDevice({
        commType: 'webusb',
        connectId: 'USB-DEVICE-B',
        serialNo: '',
        uuid: '',
        deviceId: null,
      });

      expect(isSameBleConnectId(previousUsbDevice, lowercaseUsbDevice)).toBe(
        false,
      );
      expect(
        selectFirmwareReconnectDevice({
          previousDevice: previousUsbDevice,
          devices: [lowercaseUsbDevice, otherUsbDevice],
        }),
      ).toBeUndefined();
    });
  });
});
