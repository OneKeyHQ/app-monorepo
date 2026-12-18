import { readEarnSwapAccountAddress } from './earnSwapAccountAddress';

const mockGetAddress = jest.fn<Promise<string>, [unknown]>();
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAccount: {
      getAccountAddressForApi: (params: unknown) => mockGetAddress(params),
    },
  },
}));

const params = { accountId: 'external--wc--1', networkId: 'evm--1' };
const owner = {
  token: 'owner-a',
  revision: '1',
  isCurrent: jest.fn(() => true),
  verifyCurrent: jest.fn(async () => true),
  subscribe: () => () => undefined,
};

beforeEach(() => {
  mockGetAddress.mockReset().mockResolvedValue('0xaaa');
  owner.isCurrent.mockReset().mockReturnValue(true);
  owner.verifyCurrent.mockReset().mockResolvedValue(true);
});

it('returns the current verified external address', async () => {
  await expect(
    readEarnSwapAccountAddress({
      ...params,
      requiresExternalOwner: true,
      owner,
    }),
  ).resolves.toBe('0xaaa');
  expect(mockGetAddress).toHaveBeenCalledWith(params);
  expect(owner.verifyCurrent).toHaveBeenCalledTimes(2);
});

it('does not read an external address before its owner is verified', async () => {
  await expect(
    readEarnSwapAccountAddress({ ...params, requiresExternalOwner: true }),
  ).resolves.toBeUndefined();
  expect(mockGetAddress).not.toHaveBeenCalled();
});

it('discards a delayed address after the captured owner loses eligibility', async () => {
  const pending = Promise.withResolvers<string>();
  mockGetAddress.mockReturnValueOnce(pending.promise);
  const result = readEarnSwapAccountAddress({
    ...params,
    requiresExternalOwner: true,
    owner,
  });
  await Promise.resolve();
  owner.isCurrent.mockReturnValue(false);
  pending.resolve('0xaaa');
  await expect(result).resolves.toBeUndefined();
});

it('keeps the original path for non-external accounts', async () => {
  await expect(readEarnSwapAccountAddress(params)).resolves.toBe('0xaaa');
  expect(mockGetAddress).toHaveBeenCalledWith(params);
});
