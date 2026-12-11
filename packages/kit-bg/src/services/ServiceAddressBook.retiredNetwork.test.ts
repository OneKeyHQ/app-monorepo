import ServiceAddressBook from './ServiceAddressBook';

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => (target: unknown) => target,
  backgroundMethod:
    () => (_target: unknown, _key: unknown, descriptor: PropertyDescriptor) =>
      descriptor,
  toastIfError:
    () => (_target: unknown, _key: unknown, descriptor: PropertyDescriptor) =>
      descriptor,
}));

jest.mock('./ServiceBase', () => ({
  __esModule: true,
  default: class ServiceBase {
    backgroundApi: unknown;

    constructor({ backgroundApi }: { backgroundApi: unknown }) {
      this.backgroundApi = backgroundApi;
    }
  },
}));

function setup() {
  const item = {
    id: 'old-contact',
    name: 'Atlantic contact',
    networkId: 'dot--manta',
    address: 'fixture-address',
  };
  const localValidateAddress = jest.fn(async () => ({ isValid: true }));
  const service = new ServiceAddressBook({
    backgroundApi: {
      simpleDb: { addressBook: { getItems: async () => [item] } },
      serviceNetwork: { getNetworkSafe: async () => undefined },
      serviceValidator: { localValidateAddress },
    },
  });
  const updateItem = jest
    .spyOn(service, 'updateItemFn')
    .mockResolvedValue(undefined);
  return { service, item, localValidateAddress, updateItem };
}

test('shows retired contacts in management and keeps them out of recipient pickers', async () => {
  const { service, item } = setup();

  await expect(
    service.getNetworkItems({ includeRetiredNetworks: true }),
  ).resolves.toEqual({
    items: [
      {
        ...item,
        isPortfolioSupported: false,
        network: expect.objectContaining({ name: 'Manta Atlantic' }),
      },
    ],
  });
  await expect(
    service.getNetworkItems({ networkId: 'dot--polkadot' }),
  ).resolves.toEqual({ items: [] });
  await expect(service.getNetworkItems()).resolves.toEqual({ items: [] });
});

test('allows renaming a saved retired contact after local validation', async () => {
  const { service, item, localValidateAddress, updateItem } = setup();
  const renamed = { ...item, name: 'Renamed contact' };

  await service.updateItem(renamed);

  expect(localValidateAddress).toHaveBeenCalledWith({
    networkId: item.networkId,
    address: item.address,
  });
  expect(updateItem).toHaveBeenCalledWith(renamed, expect.anything());
  await expect(
    service.updateItem({ ...renamed, address: 'different-address' }),
  ).rejects.toThrow('Invalid address');
  await expect(
    service.addItem({ ...renamed, id: undefined, address: 'new-address' }),
  ).rejects.toThrow('Invalid address');
  expect(updateItem).toHaveBeenCalledTimes(1);
});
