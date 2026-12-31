import type { IConnectionAccountInfoWithNum } from '@onekeyhq/shared/types/dappConnection';

import { isWallets } from './relation';

import type { IWalletAccount } from './relation';

jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('../../../states/jotai/contexts/accountSelector', () => ({}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/settings', () => ({}));

const isSame = (
  site: Partial<IConnectionAccountInfoWithNum>,
  home: Partial<IWalletAccount['selectedAccount']>,
) =>
  isWallets(
    {
      walletId: 'hd-1',
      indexedAccountId: 'hd-1--0',
      networkId: 'evm--1',
      deriveType: 'ledgerLegacy',
      ...site,
    } as IConnectionAccountInfoWithNum,
    {
      selectedAccount: {
        walletId: 'hd-1',
        indexedAccountId: 'hd-1--0',
        networkId: 'evm--1',
        deriveType: 'default',
        ...home,
      },
    } as IWalletAccount,
  );

describe('isWallets', () => {
  it('goes by the kind of address only where both are on one network', () => {
    expect(isSame({}, {})).toBe(false);
    expect(isSame({}, { deriveType: 'ledgerLegacy' })).toBe(true);
    expect(isSame({}, { networkId: 'onekeyall--0' })).toBe(true);
    expect(isSame({}, { networkId: 'btc--0', deriveType: 'BIP86' })).toBe(true);
  });

  it('is never another account', () => {
    expect(
      isSame({}, { networkId: 'onekeyall--0', indexedAccountId: 'hd-1--1' }),
    ).toBe(false);
  });
});
