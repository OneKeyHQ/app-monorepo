import { resolveHasSignAccounts } from './WalletActionSignAndVerify';

const mockGetSignAccounts = jest.fn<Promise<unknown[]>, unknown[]>();

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceInternalSignAndVerify: {
      getSignAccounts: (...args: unknown[]) => mockGetSignAccounts(...args),
    },
  },
}));

const params = {
  networkId: 'evm--1',
  accountId: 'account',
  indexedAccountId: 'indexed',
  isOthersWallet: false,
};

it('shows the entry only when an account can sign', async () => {
  mockGetSignAccounts.mockResolvedValueOnce([{}]);
  expect(await resolveHasSignAccounts(params)).toBe(true);
  mockGetSignAccounts.mockResolvedValueOnce([]);
  expect(await resolveHasSignAccounts(params)).toBe(false);
});

it('does not hold the menu when the lookup fails or never ends', async () => {
  mockGetSignAccounts.mockRejectedValueOnce(new Error('failed'));
  expect(await resolveHasSignAccounts(params)).toBe(false);
  mockGetSignAccounts.mockReturnValueOnce(new Promise(() => {}));
  expect(await resolveHasSignAccounts(params)).toBe(false);
});
