import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';
import { ESwapTabSwitchType } from '@onekeyhq/shared/types/swap/types';

import {
  buildSwapBalanceAccountIdentity,
  buildSwapBalanceOwner,
  isSameSwapBalanceOwner,
  isSwapBalanceScaleUnknown,
  resolveVerifiedSwapBalance,
} from './swapBalanceOwnerUtils';

const ethToken: ISwapToken = {
  networkId: 'evm--1',
  contractAddress: '',
  symbol: 'ETH',
  decimals: 18,
  isNative: true,
};
const uniToken: ISwapToken = {
  networkId: 'evm--1',
  contractAddress: '0xuni',
  symbol: 'UNI',
  decimals: 18,
  isNative: false,
};

describe('buildSwapBalanceAccountIdentity', () => {
  it('prefers the indexed account and ignores the network context', () => {
    expect(
      buildSwapBalanceAccountIdentity({
        wallet: { id: 'wallet-1' },
        indexedAccount: { id: 'indexed-1' },
        account: { id: 'hd-1--evm--1' },
      }),
    ).toBe('wallet-1|indexed-1');
  });

  it('falls back to the db account and then the network account', () => {
    expect(
      buildSwapBalanceAccountIdentity({
        wallet: { id: 'wallet-1' },
        dbAccount: { id: 'db-1' },
      }),
    ).toBe('wallet-1|db-1');
    expect(buildSwapBalanceAccountIdentity({ account: { id: 'a-1' } })).toBe(
      'a-1',
    );
  });

  it('has no identity without an account', () => {
    expect(buildSwapBalanceAccountIdentity(undefined)).toBeUndefined();
    expect(buildSwapBalanceAccountIdentity({})).toBeUndefined();
  });
});

describe('buildSwapBalanceOwner', () => {
  it('pairs the token identity with a lower-cased address', () => {
    expect(
      buildSwapBalanceOwner({ token: ethToken, accountAddress: '0xABC' }),
    ).toEqual({ tokenKey: 'evm--1::native', accountAddress: '0xabc' });
  });

  it('carries the account identity when there is one', () => {
    expect(
      buildSwapBalanceOwner({
        token: ethToken,
        accountAddress: '0xABC',
        accountIdentity: 'wallet-1|indexed-1',
      }),
    ).toEqual({
      tokenKey: 'evm--1::native',
      accountAddress: '0xabc',
      accountIdentity: 'wallet-1|indexed-1',
    });
  });

  it('has no owner without a token or an address', () => {
    expect(
      buildSwapBalanceOwner({ token: undefined, accountAddress: '0xabc' }),
    ).toBeUndefined();
    expect(
      buildSwapBalanceOwner({ token: ethToken, accountAddress: undefined }),
    ).toBeUndefined();
  });
});

describe('isSameSwapBalanceOwner', () => {
  const stored = { tokenKey: 'evm--1::native', accountAddress: '0xabc' };

  it('matches the same token and address only', () => {
    expect(
      isSameSwapBalanceOwner(
        stored,
        buildSwapBalanceOwner({ token: ethToken, accountAddress: '0xAbC' }),
      ),
    ).toBe(true);
    expect(
      isSameSwapBalanceOwner(
        stored,
        buildSwapBalanceOwner({ token: uniToken, accountAddress: '0xabc' }),
      ),
    ).toBe(false);
    expect(
      isSameSwapBalanceOwner(
        stored,
        buildSwapBalanceOwner({ token: ethToken, accountAddress: '0xdef' }),
      ),
    ).toBe(false);
  });

  it('never matches an unknown owner', () => {
    expect(isSameSwapBalanceOwner(stored, undefined)).toBe(false);
    expect(isSameSwapBalanceOwner({}, undefined)).toBe(false);
  });

  it('never matches another account identity', () => {
    expect(
      isSameSwapBalanceOwner(
        { ...stored, accountIdentity: 'wallet-1|indexed-1' },
        {
          tokenKey: 'evm--1::native',
          accountAddress: '0xabc',
          accountIdentity: 'wallet-1|indexed-2',
        },
      ),
    ).toBe(false);
    expect(
      isSameSwapBalanceOwner(
        { ...stored, accountIdentity: 'wallet-1|indexed-1' },
        {
          tokenKey: 'evm--1::native',
          accountAddress: '0xabc',
          accountIdentity: 'wallet-1|indexed-1',
        },
      ),
    ).toBe(true);
  });
});

describe('resolveVerifiedSwapBalance', () => {
  const ethOwner = {
    tokenKey: 'evm--1::native',
    accountAddress: '0xabc',
    accountIdentity: 'wallet-1|indexed-1',
    unverified: false,
  };
  const current = {
    balance: '0',
    balanceMeta: ethOwner,
    token: ethToken,
    accountAddress: '0xABC',
    accountIdentity: 'wallet-1|indexed-1',
    isAddressInfoReady: true,
  };

  it('returns the balance for the token and account it was fetched for', () => {
    expect(resolveVerifiedSwapBalance(current)).toBe('0');
  });

  it('drops a fallback figure', () => {
    expect(
      resolveVerifiedSwapBalance({
        ...current,
        balanceMeta: { ...ethOwner, unverified: true },
      }),
    ).toBeUndefined();
  });

  it('drops the previous token balance after a new token is selected', () => {
    expect(
      resolveVerifiedSwapBalance({ ...current, token: uniToken }),
    ).toBeUndefined();
    expect(
      resolveVerifiedSwapBalance({ ...current, token: undefined }),
    ).toBeUndefined();
  });

  it('drops a balance that belongs to another account once the address is known', () => {
    expect(
      resolveVerifiedSwapBalance({ ...current, accountAddress: '0xdef' }),
    ).toBeUndefined();
    expect(
      resolveVerifiedSwapBalance({ ...current, accountAddress: undefined }),
    ).toBeUndefined();
  });

  it('keeps the same-token balance while the account lookup is pending', () => {
    expect(
      resolveVerifiedSwapBalance({
        ...current,
        accountAddress: undefined,
        isAddressInfoReady: false,
      }),
    ).toBe('0');
    expect(
      resolveVerifiedSwapBalance({
        ...current,
        token: uniToken,
        accountAddress: undefined,
        isAddressInfoReady: false,
      }),
    ).toBeUndefined();
  });

  it('drops a balance while the explicitly selected address is unresolved', () => {
    expect(
      resolveVerifiedSwapBalance({
        ...current,
        accountAddress: undefined,
        isAddressInfoReady: false,
        isSourceAccountUnresolved: true,
      }),
    ).toBeUndefined();
  });

  it('drops another account figure while the address lookup is pending', () => {
    // Switching account only clears the address once its cross-network lookup
    // resolves; the stored identity decides in the meantime so the previous
    // account's zero can never light up the new account's deposit entry.
    expect(
      resolveVerifiedSwapBalance({
        ...current,
        accountAddress: undefined,
        accountIdentity: 'wallet-1|indexed-2',
        isAddressInfoReady: false,
      }),
    ).toBeUndefined();
    expect(
      resolveVerifiedSwapBalance({
        ...current,
        accountAddress: '0xabc',
        accountIdentity: 'wallet-1|indexed-2',
        isAddressInfoReady: true,
      }),
    ).toBeUndefined();
  });

  it('treats a balance without an owner as not loaded', () => {
    expect(
      resolveVerifiedSwapBalance({
        ...current,
        balanceMeta: { unverified: false },
      }),
    ).toBeUndefined();
  });
});

describe('isSwapBalanceScaleUnknown', () => {
  const solToken = {
    networkId: 'sol--101',
    contractAddress: 'mint',
    balanceMultiplier: undefined as string | undefined,
  };
  const { SWAP, BRIDGE, LIMIT, PRIVATE_SEND } = ESwapTabSwitchType;

  it.each([
    ['a Solana token without a multiplier', solToken, SWAP, true],
    [
      'a TON token without a multiplier, on Bridge',
      { ...solToken, networkId: 'ton--mainnet' },
      BRIDGE,
      true,
    ],
    [
      'a multiplier Wallet cannot have sent',
      { ...solToken, balanceMultiplier: '0' },
      SWAP,
      true,
    ],
    [
      'a confirmed unit multiplier',
      { ...solToken, balanceMultiplier: '1' },
      SWAP,
      false,
    ],
    [
      'a confirmed scaling multiplier',
      { ...solToken, balanceMultiplier: '1.5' },
      SWAP,
      false,
    ],
    ['native SOL', { ...solToken, contractAddress: '' }, SWAP, false],
    ['an EVM token', uniToken, SWAP, false],
    ['a tab that quotes without the Wallet check', solToken, LIMIT, false],
    ['Private Send, which never looks it up', solToken, PRIVATE_SEND, false],
    ['no token', undefined, SWAP, false],
  ] as const)('%s', (_case, token, swapType, expected) => {
    expect(isSwapBalanceScaleUnknown(token, swapType)).toBe(expected);
  });
});
