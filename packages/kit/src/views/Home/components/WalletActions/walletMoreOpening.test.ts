import { getWalletMoreOpening } from './walletMoreOpening';

import type { IWalletMoreOpening } from './walletMoreOpening';

it('shares answers between renders of the same account and network only', () => {
  const ref: { current: IWalletMoreOpening } = { current: {} };
  const allNetworks = ['onekeyall--0', 'imported--60', undefined, true];
  const ethereum = ['evm--1', 'imported--60', undefined, true];

  const first = getWalletMoreOpening(ref, allNetworks);
  first.hasSignAccounts = Promise.resolve(false);
  expect(getWalletMoreOpening(ref, allNetworks)).toBe(first);

  // The network changes while the menu is open: the old answer must not stay.
  const second = getWalletMoreOpening(ref, ethereum);
  expect(second.hasSignAccounts).toBeUndefined();

  // A render still waiting on the old network writes to its own answers.
  first.hasSignAccounts = Promise.resolve(false);
  expect(getWalletMoreOpening(ref, ethereum).hasSignAccounts).toBeUndefined();
});
