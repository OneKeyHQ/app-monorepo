import ServiceNameResolver from './ServiceNameResolver';

/*
yarn jest packages/kit-bg/src/services/ServiceNameResolver.test.ts
*/

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => (target: unknown) => target,
  backgroundMethod:
    () => (_target: unknown, _key: string, descriptor: PropertyDescriptor) =>
      descriptor,
}));

const mockGet = jest.fn();

jest.mock('./ServiceBase', () => ({
  __esModule: true,
  default: class {
    async getClient() {
      return { get: mockGet };
    }
  },
}));

describe('ServiceNameResolver.resolveName search text guard', () => {
  const HEX_32 = `0x${'0'.repeat(63)}1`;

  beforeEach(() => {
    mockGet.mockReset();
  });

  it.each([
    `${'abandon '.repeat(11)}about`,
    'KwDiBf89QgGbjEhKnhXJuH7LrciVrZi3qYjgd9M7rFU73sVHnoWn',
    'mykey.KwDiBf89QgGbjEhKnhXJuH7LrciVrZi3qYjgd9M7rFU73sVHnoWn',
    HEX_32,
    HEX_32.slice(2),
    `${HEX_32}.eth`,
    '4'.repeat(87),
    'legal.winner.thank.year.wave.sausagge.worth.useful.legal.winner.thank.yellow',
  ])('requests nothing for unsearchable input %s', async (name) => {
    const service = new ServiceNameResolver({ backgroundApi: {} });
    await expect(
      service.resolveName({ name, networkId: 'evm--1' }),
    ).resolves.toBeUndefined();
    expect(mockGet).not.toHaveBeenCalled();
  });

  it.each(['vitalik.eth', '元宇宙.bnb', 'vitalik.x'])(
    'resolves valid domain name %s',
    async (name) => {
      const expected = {
        names: [
          {
            subtype: 'ens',
            value: '0x1111111111111111111111111111111111111111',
          },
        ],
      };
      mockGet.mockResolvedValueOnce({ data: { data: expected } });
      const service = new ServiceNameResolver({ backgroundApi: {} });

      await expect(
        service.resolveName({ name, networkId: 'evm--1' }),
      ).resolves.toEqual(expected);
      expect(mockGet).toHaveBeenCalledWith('/wallet/v1/account/resolve-name', {
        params: { name, networkId: 'evm--1' },
      });
    },
  );
});
