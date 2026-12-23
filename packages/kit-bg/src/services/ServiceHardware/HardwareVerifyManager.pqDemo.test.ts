import { EDeviceType } from '@onekeyfe/hd-shared';

import { pqDemoSettingsPersistAtom } from '../../states/jotai/atoms';

import { HardwareVerifyManager } from './HardwareVerifyManager';

jest.mock('../../states/jotai/atoms', () => ({
  settingsPersistAtom: {
    get: jest.fn().mockResolvedValue({}),
  },
  pqDemoSettingsPersistAtom: {
    get: jest.fn().mockResolvedValue({ enabled: false }),
  },
}));

jest.mock('../../dbs/local/localDb', () => ({
  __esModule: true,
  default: {
    getExistingDevice: jest.fn().mockResolvedValue(undefined),
  },
}));

describe('HardwareVerifyManager PQ Demo onboarding bypass', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  test('skips Pro 2 genuine check and firmware hash checks only when PQ Demo is enabled', async () => {
    const manager = new HardwareVerifyManager({
      backgroundApi: {} as never,
    });

    const pro2Device = {
      connectId: 'PR2-01',
      deviceId: 'dev-pro2',
      deviceType: EDeviceType.Pro2,
      uuid: 'PR2-01',
      serialNo: 'PR2-01',
      name: 'OneKey Pro 2',
      features: { onekey_serial_no: 'PR2-01' },
    } as never;

    const proDevice = {
      connectId: 'PRO-01',
      deviceId: 'dev-pro',
      deviceType: EDeviceType.Pro,
      uuid: 'PRO-01',
      serialNo: 'PRO-01',
      name: 'OneKey Pro',
      features: { onekey_serial_no: 'PRO-01' },
    } as never;

    jest
      .mocked(pqDemoSettingsPersistAtom.get)
      .mockResolvedValue({ enabled: false } as never);
    await expect(
      manager.shouldAuthenticateFirmware({ device: pro2Device }),
    ).resolves.toBe(true);

    jest
      .mocked(pqDemoSettingsPersistAtom.get)
      .mockResolvedValue({ enabled: true } as never);
    await expect(
      manager.shouldAuthenticateFirmware({ device: pro2Device }),
    ).resolves.toBe(false);
    await expect(
      manager.firmwareAuthenticate({ device: pro2Device }),
    ).resolves.toMatchObject({
      verified: false,
      skipVerification: true,
    });
    await expect(
      manager.fetchFirmwareVerifyHash({
        deviceType: EDeviceType.Pro2,
        onekeyFeatures: undefined,
      } as never),
    ).resolves.toEqual([]);
    await expect(
      manager.shouldAuthenticateFirmwareByHash({
        features: { onekey_device_type: 'pro2' } as never,
      }),
    ).resolves.toBe(false);
    await expect(
      manager.verifyFirmwareHash({
        deviceType: EDeviceType.Pro2,
        onekeyFeatures: { onekey_serial_no: 'PR2-01' } as never,
      }),
    ).resolves.toMatchObject({
      certificate: { isMatch: false, format: 'PR2-01' },
      firmware: { isMatch: false },
      bootloader: { isMatch: false },
    });

    // Non-Pro2 devices still go through normal verification even when PQ Demo is on.
    await expect(
      manager.shouldAuthenticateFirmware({ device: proDevice }),
    ).resolves.toBe(true);
  });
});
