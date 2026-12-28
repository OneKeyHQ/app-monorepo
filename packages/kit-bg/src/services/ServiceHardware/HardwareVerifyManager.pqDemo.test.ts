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

describe('HardwareVerifyManager with legacy PQ settings', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  test('keeps firmware checks enabled even with the old PQ switch on', async () => {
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
    ).resolves.toBe(true);
    const fetchHashes = jest
      .spyOn(manager, 'fetchFirmwareVerifyHashWithCache')
      .mockResolvedValue([]);
    await manager.fetchFirmwareVerifyHash({
      deviceType: EDeviceType.Pro2,
    } as never);
    expect(fetchHashes).toHaveBeenCalledTimes(1);
    await expect(
      manager.shouldAuthenticateFirmware({ device: proDevice }),
    ).resolves.toBe(true);
  });
});
