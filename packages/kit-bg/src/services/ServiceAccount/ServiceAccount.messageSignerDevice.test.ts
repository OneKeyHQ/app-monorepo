import { EHardwareVendor } from '@onekeyhq/shared/types/device';

import { ELocalDBStoreNames } from '../../dbs/local/localDBStoreNames';

import ServiceAccount from './ServiceAccount';

import type localDb from '../../dbs/local/localDb';

type IReadRecords = typeof localDb.getRecordsByIds;
type IRefillDevice = typeof localDb.refillDeviceInfo;
const mockRead = jest.fn<ReturnType<IReadRecords>, Parameters<IReadRecords>>();
const mockRefill = jest.fn<
  ReturnType<IRefillDevice>,
  Parameters<IRefillDevice>
>();

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => (target: unknown) => target,
  backgroundMethod: () => () => undefined,
  backgroundMethodForDev: () => () => undefined,
  toastIfError: () => () => undefined,
}));

jest.mock('../../dbs/local/localDb', () => ({
  __esModule: true,
  default: {
    getRecordsByIds: (...args: Parameters<IReadRecords>) => mockRead(...args),
    refillDeviceInfo: (...args: Parameters<IRefillDevice>) =>
      mockRefill(...args),
  },
}));

describe('getMessageSignerDevice', () => {
  const service = Object.create(ServiceAccount.prototype) as ServiceAccount;
  const request = { accountId: 'hw-1--0' };

  beforeEach(() => jest.resetAllMocks());

  it.each([
    ['missing wallet', undefined],
    ['wallet without a device', { id: 'hw-1' }],
    ['missing associated device', { id: 'hw-1', associatedDevice: 'device-1' }],
  ])('classifies a %s without exposing IDs', async (_name, wallet) => {
    mockRead
      .mockResolvedValueOnce({ records: [wallet as never] })
      .mockResolvedValueOnce({ records: [null] });

    await expect(service.getMessageSignerDevice(request)).resolves.toEqual({
      status: 'missing_device',
    });
    expect(mockRead).toHaveBeenCalledTimes(
      wallet && 'associatedDevice' in wallet ? 2 : 1,
    );
    expect(mockRefill).not.toHaveBeenCalled();
  });

  it.each(['wallet', 'device'])(
    'classifies a %s read failure without exposing the error',
    async (stage) => {
      if (stage === 'device') {
        mockRead.mockResolvedValueOnce({
          records: [{ associatedDevice: 'device-1' } as never],
        });
      }
      mockRead.mockRejectedValueOnce(
        new Error('synthetic private lookup details'),
      );
      await expect(service.getMessageSignerDevice(request)).resolves.toEqual({
        status: 'read_failed',
      });
    },
  );

  it.each([
    [EHardwareVendor.trezor, EHardwareVendor.trezor],
    [undefined, EHardwareVendor.onekey],
  ])(
    'returns only the vendor (%s) across the runtime boundary',
    async (storedVendor, vendor) => {
      const device = { id: 'device-1' };
      mockRead
        .mockResolvedValueOnce({
          records: [{ associatedDevice: device.id } as never],
        })
        .mockResolvedValueOnce({ records: [device as never] });
      mockRefill.mockReturnValue({ ...device, vendor: storedVendor } as never);
      const result = await service.getMessageSignerDevice(request);
      expect(JSON.parse(JSON.stringify(result))).toEqual({
        status: 'resolved',
        vendor,
      });
      expect(mockRead.mock.calls).toEqual([
        [{ name: ELocalDBStoreNames.Wallet, ids: ['hw-1'] }],
        [{ name: ELocalDBStoreNames.Device, ids: [device.id] }],
      ]);
      expect(mockRefill).toHaveBeenCalledWith({ device });
    },
  );
});
