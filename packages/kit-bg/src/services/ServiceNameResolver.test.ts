import ServiceNameResolver from './ServiceNameResolver';

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => () => undefined,
  backgroundMethod:
    () => (_target: unknown, _key: unknown, descriptor: PropertyDescriptor) =>
      descriptor,
}));
jest.mock('./ServiceBase', () => ({
  __esModule: true,
  default: class {},
}));

const RESOLVED = {
  names: [
    { subtype: 'eth', value: '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045' },
  ],
  showSymbol: 'ETH',
};

function setup() {
  const get = jest.fn(async () => ({ data: { data: RESOLVED } }));
  const context = { getClient: async () => ({ get }) };
  const run = (name: string) =>
    ServiceNameResolver.prototype.resolveName.call(
      context as unknown as ServiceNameResolver,
      { name, networkId: 'evm--1' },
    );
  return { get, run };
}

describe('ServiceNameResolver.resolveName', () => {
  it.each(['vitalik.eth', '元宇宙.bnb'])('looks up %s', async (name) => {
    const { get, run } = setup();
    await expect(run(name)).resolves.toEqual(RESOLVED);
    expect(get).toHaveBeenCalledWith('/wallet/v1/account/resolve-name', {
      params: { name, networkId: 'evm--1' },
    });
  });

  it('does not look up text that the batch address check answers locally', async () => {
    const { get, run } = setup();
    await expect(
      run([...Array<string>(11).fill('abandon'), 'about'].join('.')),
    ).resolves.toBeUndefined();
    expect(get).not.toHaveBeenCalled();
  });
});
