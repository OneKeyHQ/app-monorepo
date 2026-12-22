import { EDeviceType } from '@onekeyfe/hd-shared';

import { getPresetNetworks } from '@onekeyhq/shared/src/config/presetNetworks';

import settings from '../../vaults/impls/starknet/settings';

import ServiceNetwork from './ServiceNetwork';

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => (target: unknown) => target,
  backgroundMethod:
    () => (_target: unknown, _key: unknown, descriptor: PropertyDescriptor) =>
      descriptor,
  toastIfError:
    () => (_target: unknown, _key: unknown, descriptor: PropertyDescriptor) =>
      descriptor,
}));
jest.mock('../ServiceBase', () => ({
  __esModule: true,
  default: class ServiceBase {
    backgroundApi: unknown;

    constructor({ backgroundApi }: { backgroundApi: unknown }) {
      this.backgroundApi = backgroundApi;
    }
  },
}));

describe('Starknet hardware network settings', () => {
  it.each([EDeviceType.Pro2, EDeviceType.Neo])(
    'offers Starknet when adding a hardware account on %s',
    async (deviceType) => {
      const networkId = 'starknet--mainnet';
      const service = new ServiceNetwork({
        backgroundApi: {
          serviceAccount: {
            getWalletDeviceSafe: jest.fn(async () => ({ deviceType })),
            getWalletSafe: jest.fn(async () => undefined),
          },
        },
      });
      jest.spyOn(service, 'getAllNetworks').mockResolvedValue({
        networks: getPresetNetworks().filter((item) => item.id === networkId),
      });
      await expect(
        service.getNetworkIdsCompatibleWithWalletId({
          walletId: 'hw-test',
          networkIds: [networkId],
        }),
      ).resolves.toEqual({
        networkIdsCompatible: [networkId],
        networkIdsIncompatible: [],
      });
    },
  );

  it('offers the supported Starknet account types', async () => {
    const service = Object.create(ServiceNetwork.prototype) as ServiceNetwork;
    jest.spyOn(service, 'getVaultSettings').mockResolvedValue(settings);
    const items = await service.getDeriveInfoItemsOfNetwork({
      networkId: 'starknet--mainnet',
    });
    expect(items.map((item) => item.value)).toEqual([
      'default',
      'starknetOpenZeppelin',
    ]);
    jest.restoreAllMocks();
  });

  it('distinguishes allowed wallet contracts that share a derivation path', async () => {
    const service = Object.create(ServiceNetwork.prototype) as ServiceNetwork;
    jest.spyOn(service, 'getVaultSettings').mockResolvedValue(settings);
    const items = await service.getDeriveInfoItemsOfNetwork({
      networkId: 'starknet--mainnet',
      enabledItems: [settings.accountDeriveInfo.starknetOpenZeppelin],
    });
    expect(items.map((item) => item.value)).toEqual(['starknetOpenZeppelin']);
    jest.restoreAllMocks();
  });
});
