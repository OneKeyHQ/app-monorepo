import type { ISendTxOnSuccessData } from '@onekeyhq/shared/types/tx';
import { EDecodedTxStatus } from '@onekeyhq/shared/types/tx';

import {
  buildEarnDepositSubmitted,
  matchesEarnDepositOffer,
} from './guideDepositSubmitted';

const base = {
  accountId: 'account',
  accountAddress: '0xowner',
  networkId: 'evm--8453',
  provider: 'morpho',
  vault: '0xvault',
  tokenAddress: '0xtoken',
  tokenIsNative: false,
  symbol: 'USDC',
  amount: '2',
};
const sent = [
  {
    signedTx: { txid: '0xtx' },
    decodedTx: {
      status: EDecodedTxStatus.Pending,
      accountId: base.accountId,
      networkId: base.networkId,
    },
  },
] as ISendTxOnSuccessData[];

it('builds a fact only for a positive amount and the final submitted transaction', () => {
  expect(buildEarnDepositSubmitted({ ...base, data: sent })).toEqual({
    ...base,
    txid: '0xtx',
  });
  expect(
    buildEarnDepositSubmitted({
      ...base,
      data: [
        {
          ...sent[0],
          decodedTx: {
            ...sent[0].decodedTx,
            status: EDecodedTxStatus.Confirmed,
          },
        },
      ],
    }),
  ).toEqual({ ...base, txid: '0xtx' });
  expect(buildEarnDepositSubmitted({ ...base, data: [] })).toBeUndefined();
  expect(
    buildEarnDepositSubmitted({
      ...base,
      data: [{ ...sent[0] }, {}] as ISendTxOnSuccessData[],
    }),
  ).toBeUndefined();
});

it('does not attach the current amount to a replayed or differently scoped transaction', () => {
  expect(
    buildEarnDepositSubmitted({
      ...base,
      data: [
        {
          ...sent[0],
          signedTx: { ...sent[0].signedTx, isReplayedPayload: true },
        },
      ],
    }),
  ).toBeUndefined();
  expect(
    buildEarnDepositSubmitted({
      ...base,
      data: [
        { ...sent[0], decodedTx: { ...sent[0].decodedTx, accountId: 'other' } },
      ],
    }),
  ).toBeUndefined();
  expect(
    buildEarnDepositSubmitted({
      ...base,
      data: [
        {
          ...sent[0],
          decodedTx: { ...sent[0].decodedTx, networkId: 'evm--1' },
        },
      ],
    }),
  ).toBeUndefined();
});

it.each([
  EDecodedTxStatus.Failed,
  EDecodedTxStatus.Dropped,
  EDecodedTxStatus.Removed,
  EDecodedTxStatus.Offline,
])('does not report a transaction with status %s', (status) => {
  expect(
    buildEarnDepositSubmitted({
      ...base,
      data: [{ ...sent[0], decodedTx: { ...sent[0].decodedTx, status } }],
    }),
  ).toBeUndefined();
});

it.each([
  { accountId: '' },
  { accountAddress: '' },
  { networkId: '' },
  { provider: '' },
  { symbol: '' },
  { tokenAddress: '' },
  { amount: '0' },
  { amount: '-1' },
  { amount: 'NaN' },
])('rejects incomplete or invalid identity: %j', (invalid) => {
  expect(
    buildEarnDepositSubmitted({ ...base, ...invalid, data: sent }),
  ).toBeUndefined();
});

it('binds the submitted vault and lending market to the selected offer', () => {
  const event = { ...base, txid: '0xtx' };
  const offer = {
    networkId: base.networkId,
    provider: 'MORPHO',
    symbol: 'usdc',
    vault: '0xVAULT',
  };
  expect(matchesEarnDepositOffer(event, offer)).toBe(true);
  expect(matchesEarnDepositOffer(event, { ...offer, vault: '0xother' })).toBe(
    false,
  );
  expect(
    matchesEarnDepositOffer(event, { ...offer, networkId: 'evm--1' }),
  ).toBe(false);
  expect(matchesEarnDepositOffer(event, { ...offer, symbol: 'ETH' })).toBe(
    false,
  );
  const lending = {
    ...event,
    vault: undefined,
    marketAddress: '0xmarket',
    reserveAddress: '0xreserve',
  };
  const market = {
    ...offer,
    vault: undefined,
    marketAddress: '0xmarket',
    reserveAddress: '0xreserve',
  };
  expect(matchesEarnDepositOffer(lending, market)).toBe(true);
  expect(
    matchesEarnDepositOffer(lending, { ...market, marketAddress: '0xother' }),
  ).toBe(false);
  expect(
    matchesEarnDepositOffer(lending, { ...market, reserveAddress: '0xother' }),
  ).toBe(false);
});
