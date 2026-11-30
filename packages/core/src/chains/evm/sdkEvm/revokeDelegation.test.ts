import { Wallet } from '@ethersproject/wallet';
import { parseTransaction, recoverTransactionAddress } from 'viem';
import { recoverAuthorizationAddress } from 'viem/utils';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import { ZERO_DELEGATE, signDelegationRevocation } from './revokeDelegation';

import type { IEncodedTxEvm } from '../types';

const wallet = Wallet.createRandom();
const tx: IEncodedTxEvm = {
  txType: 4,
  nonce: 1044,
  from: wallet.address,
  to: wallet.address,
  data: '0x',
  value: '0x0',
  chainId: '1',
  gas: '0x10000',
  maxFeePerGas: '0x2',
  maxPriorityFeePerGas: '0x1',
  authorizationList: [{ chainId: '1', nonce: '0x415', address: ZERO_DELEGATE }],
};

const signer = {
  async sign(this: void, digest: Buffer): Promise<[Buffer, number]> {
    const sig = wallet._signingKey().signDigest(digest);
    return [
      Buffer.from(sig.r.slice(2) + sig.s.slice(2), 'hex'),
      sig.recoveryParam,
    ];
  },
};

it('recovers both signers from the final type-4 self transaction', async () => {
  const { rawTx } = await signDelegationRevocation(
    tx,
    wallet.address,
    '1',
    signer,
  );
  const signed = parseTransaction(rawTx);
  expect(signed).toMatchObject({
    type: 'eip7702',
    nonce: 1044,
    authorizationList: [{ address: ZERO_DELEGATE, nonce: 1045, chainId: 1 }],
  });
  if (signed.type !== 'eip7702')
    throw new OneKeyLocalError('Wrong transaction type');
  expect(
    await recoverAuthorizationAddress({
      authorization: signed.authorizationList[0],
    }),
  ).toEqual(wallet.address);
  expect(
    await recoverTransactionAddress({ serializedTransaction: rawTx }),
  ).toEqual(wallet.address);
});

it.each([
  { to: ZERO_DELEGATE },
  { nonce: 1045 },
  { gas: '0x5208' },
  { data: '0x01' },
  {
    authorizationList: [
      { chainId: '0', nonce: '0x415', address: ZERO_DELEGATE },
    ],
  },
  {
    authorizationList: [
      { chainId: '1', nonce: '0x415', address: wallet.address },
    ],
  },
])('rejects a changed revocation before signing', async (change) => {
  const sign = jest.fn(signer.sign);
  await expect(
    signDelegationRevocation({ ...tx, ...change }, wallet.address, '1', {
      sign,
    }),
  ).rejects.toThrow();
  expect(sign).not.toHaveBeenCalled();
});
