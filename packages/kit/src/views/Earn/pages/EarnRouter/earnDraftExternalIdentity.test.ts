import type { IDBAccount } from '@onekeyhq/kit-bg/src/dbs/local/types';

import { getEarnDraftExternalIdentity } from './earnDraftExternalIdentity';

const mockIdentity = jest.fn<string | undefined, [unknown, string]>();
jest.mock('../../hooks/externalWalletOwnerRegistry', () => ({
  getExternalAccountIdentity: (account: unknown, accountId: string) =>
    mockIdentity(account, accountId),
}));

// The draft names its external owner on every platform now (native too)
it("names the draft's external owner as the selector does", () => {
  const account = { id: 'external--wc--a--0' } as IDBAccount;
  mockIdentity.mockReturnValue('identity-a');
  expect(getEarnDraftExternalIdentity(account, 'external--wc--a--0')).toBe(
    'identity-a',
  );
  expect(mockIdentity).toHaveBeenCalledWith(account, 'external--wc--a--0');
  mockIdentity.mockReturnValue(undefined);
  expect(
    getEarnDraftExternalIdentity(undefined, 'external--wc--a--0'),
  ).toBeUndefined();
});
