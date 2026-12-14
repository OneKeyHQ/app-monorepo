import { EApproveType, EDecodedTxActionType } from '@onekeyhq/shared/types/tx';
import type { IDecodedTx } from '@onekeyhq/shared/types/tx';

import {
  getLocalParseType,
  getLocalTransactionTitle,
} from './localTransactionRead';

type IActions = IDecodedTx['actions'];
type IUnsignedTx = NonNullable<
  Parameters<typeof getLocalParseType>[0]['unsignedTx']
>;

const approve = (amount: string, approveType?: EApproveType) => ({
  actions: [
    {
      type: EDecodedTxActionType.TOKEN_APPROVE,
      tokenApprove: { amount, approveType },
    },
  ] as IActions,
});
const transfer = (hasReceive: boolean) => ({
  actions: [
    {
      type: EDecodedTxActionType.ASSET_TRANSFER,
      assetTransfer: {
        sends: [{ amount: '1' }],
        receives: hasReceive ? [{ amount: '2' }] : [],
      },
    },
  ] as IActions,
});
const call = {
  actions: [{ type: EDecodedTxActionType.FUNCTION_CALL }] as IActions,
};
const swapTx = { swapInfo: {} } as IUnsignedTx;
const stakingTx = { stakingInfo: {} } as IUnsignedTx;

describe('getLocalParseType', () => {
  it('reads a transfer as a send, an approval as an approval', () => {
    expect(getLocalParseType({ decodedTx: transfer(false) })).toBe('send');
    expect(getLocalParseType({ decodedTx: approve('1000') })).toBe(
      'approveToken',
    );
    expect(getLocalParseType({ decodedTx: call })).toBeUndefined();
  });

  it('does not read the wallet’s swap or staking as a send: its address is the contract it calls, not who is paid', () => {
    expect(
      getLocalParseType({ decodedTx: transfer(true), unsignedTx: swapTx }),
    ).toBe('swap');
    expect(
      getLocalParseType({ decodedTx: transfer(true), unsignedTx: stakingTx }),
    ).toBe('stake');
  });
});

describe('getLocalTransactionTitle', () => {
  it('names an approval ahead of a swap as an approval, and the swap by what the group is for', () => {
    // On the device only the first of several carries a title, and it names them all.
    const groupTitle = 'Swap';
    expect(
      getLocalTransactionTitle({ decodedTx: approve('1000'), groupTitle }),
    ).toEqual({ source: 'client', key: 'approval' });
    expect(
      getLocalTransactionTitle({
        decodedTx: transfer(true),
        unsignedTx: swapTx,
        groupTitle,
      }),
    ).toEqual({ source: 'server', text: 'Swap' });
    expect(
      getLocalTransactionTitle({
        decodedTx: transfer(true),
        unsignedTx: stakingTx,
        groupTitle: 'Stake',
      }),
    ).toEqual({ source: 'server', text: 'Stake' });
  });

  it('names the reset of an allowance ahead of a new one as a revoke', () => {
    expect(getLocalTransactionTitle({ decodedTx: approve('0') })).toEqual({
      source: 'client',
      key: 'revoke',
    });
    expect(
      getLocalTransactionTitle({
        decodedTx: approve('0', EApproveType.Approve),
      }),
    ).toEqual({ source: 'client', key: 'revoke' });
    // Raising an allowance by nothing takes none away.
    expect(
      getLocalTransactionTitle({
        decodedTx: approve('0', EApproveType.IncreaseAllowance),
      }),
    ).toEqual({ source: 'client', key: 'approval' });
  });

  it('names what only sends as a send and anything else as a contract interaction', () => {
    expect(getLocalTransactionTitle({ decodedTx: transfer(false) })).toEqual({
      source: 'client',
      key: 'send',
    });
    expect(getLocalTransactionTitle({ decodedTx: transfer(true) })).toEqual({
      source: 'client',
      key: 'contractInteraction',
    });
    expect(getLocalTransactionTitle({ decodedTx: call })).toEqual({
      source: 'client',
      key: 'contractInteraction',
    });
    // A swap whose group has no title falls back to what it does.
    expect(
      getLocalTransactionTitle({
        decodedTx: transfer(true),
        unsignedTx: swapTx,
      }),
    ).toEqual({ source: 'client', key: 'contractInteraction' });
  });
});
