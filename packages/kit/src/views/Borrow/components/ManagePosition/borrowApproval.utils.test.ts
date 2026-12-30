import { EApproveType } from '@onekeyhq/shared/types/staking';
import type { IToken } from '@onekeyhq/shared/types/token';

import {
  buildBorrowTokenApproveTarget,
  buildMorphoDelegationApproveTarget,
  isBorrowDelegationApprovalEnabled,
  resolveBorrowApprovalActionStep,
  resolveBorrowApprovalType,
} from './borrowApproval.utils';

const token = {
  address: '0xweth',
  decimals: 18,
  isNative: false,
  networkId: 'evm--8453',
  symbol: 'WETH',
} as IToken;

describe('buildBorrowTokenApproveTarget', () => {
  it('uses the resolved spender passed down by the manage-page owner', () => {
    expect(
      buildBorrowTokenApproveTarget({
        accountId: 'account-id',
        networkId: 'evm--8453',
        spenderAddress: '0xaave-pool',
        token,
      }),
    ).toEqual({
      accountId: 'account-id',
      networkId: 'evm--8453',
      spenderAddress: '0xaave-pool',
      token,
    });
  });

  it('does not create an approval target for a native token', () => {
    expect(
      buildBorrowTokenApproveTarget({
        accountId: 'account-id',
        networkId: 'evm--8453',
        spenderAddress: '0xaave-pool',
        token: { ...token, isNative: true },
      }),
    ).toBeUndefined();
  });
});

describe('buildMorphoDelegationApproveTarget', () => {
  const market = {
    accountId: 'account-id',
    networkId: 'evm--8453',
    marketAddress: '0xmarket',
    reserveAddress: '0xusdc',
  };

  // All of it out needs an allowance without an end
  it.each([
    ['borrow', true, 'submit'],
    ['borrow', false, 'approve'],
    ['withdraw', true, 'submit'],
    ['withdraw', false, 'approve'],
  ] as const)(
    'to %s, its router allowed %s, leads to %s',
    (action, isAllowed, step) => {
      const target = buildMorphoDelegationApproveTarget({
        ...market,
        action,
        provider: 'morpho-market',
        isAllowed,
      });
      expect(target).toMatchObject({ ...market, provider: 'morpho-market' });
      expect(
        resolveBorrowApprovalActionStep({
          enabled: isBorrowDelegationApprovalEnabled({
            action,
            approveTarget: target,
          }),
          amount: '5',
          allowance: target?.allowance ?? '',
          shouldResetUSDT: false,
          requiresMaxApproval: action === 'withdraw',
        }),
      ).toBe(step);
    },
  );

  it.each([
    ['morpho-market', 'supply'],
    ['morpho-market', 'repay'],
    ['aave', 'borrow'],
    ['kamino', 'withdraw'],
  ] as const)('names nothing on %s to %s', (provider, action) => {
    expect(
      buildMorphoDelegationApproveTarget({
        ...market,
        action,
        provider,
        isAllowed: false,
      }),
    ).toBeUndefined();
  });
});

describe('resolveBorrowApprovalType', () => {
  it('normalizes unsupported Permit metadata to the Borrow ERC20 path', () => {
    expect(resolveBorrowApprovalType(EApproveType.Permit)).toBe(
      EApproveType.Legacy,
    );
  });

  it('preserves Legacy and absent approval metadata', () => {
    expect(resolveBorrowApprovalType(EApproveType.Legacy)).toBe(
      EApproveType.Legacy,
    );
    expect(resolveBorrowApprovalType(undefined)).toBeUndefined();
  });
});
