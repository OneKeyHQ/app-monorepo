import { Wallet } from '@ethersproject/wallet';
import {
  keccak256,
  parseTransaction,
  recoverTransactionAddress,
  serializeTransaction,
} from 'viem';
import { hashAuthorization, recoverAuthorizationAddress } from 'viem/utils';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import {
  ZERO_DELEGATE,
  buildHardwareRevocation,
  buildRevocationEnvelope,
  finishHardwareRevocation,
  signDelegationRevocation,
} from './revokeDelegation';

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
  ['1', 46_000],
  ['11155111', 19_816],
] as const)(
  'enforces the revocation gas floor for chain %s before signing',
  async (chainId, minimum) => {
    const revocation = {
      ...tx,
      chainId,
      authorizationList: [{ ...tx.authorizationList![0], chainId }],
    };
    const build = (gas: number) =>
      buildRevocationEnvelope(
        { ...revocation, gas: String(gas) },
        wallet.address,
        chainId,
      );
    await expect(build(minimum)).resolves.toMatchObject({
      transaction: { gas: BigInt(minimum) },
    });
    await expect(build(minimum - 1)).rejects.toThrow(
      'Invalid EIP-7702 transaction fee',
    );
  },
);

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

describe('hardware revocation', () => {
  const addressN = [0x80_00_00_2c, 0x80_00_00_3c, 0x80_00_00_00, 0, 0];
  // Signs what a device that follows the request would sign, and returns it
  // in the shape hd-core reports.
  const signLikeDevice = async (
    revocation: Awaited<ReturnType<typeof buildHardwareRevocation>>,
    authSigner = wallet,
  ) => {
    const authSig = authSigner
      ._signingKey()
      .signDigest(hashAuthorization(revocation.auth));
    const authorization = {
      ...revocation.auth,
      r: authSig.r as `0x${string}`,
      s: authSig.s as `0x${string}`,
      yParity: authSig.recoveryParam,
    };
    const txSig = wallet._signingKey().signDigest(
      keccak256(
        serializeTransaction({
          ...revocation.transaction,
          authorizationList: [authorization],
        }),
      ),
    );
    return {
      v: `0x${txSig.recoveryParam.toString(16)}`,
      r: txSig.r,
      s: txSig.s,
      authorizationSignatures: [
        {
          yParity: authSig.recoveryParam,
          r: authSig.r.slice(2),
          s: authSig.s.slice(2),
        },
      ],
    };
  };

  it('asks the device to sign the authorization with the transaction path', async () => {
    const { hwTransaction } = await buildHardwareRevocation(
      tx,
      wallet.address,
      '1',
      addressN,
    );
    expect(hwTransaction).toEqual({
      to: wallet.address,
      value: '0x0',
      data: '0x',
      chainId: 1,
      nonce: '0x414',
      gasLimit: '0x10000',
      maxFeePerGas: '0x2',
      maxPriorityFeePerGas: '0x1',
      authorizationList: [
        { chainId: 1, address: ZERO_DELEGATE, nonce: '0x415', addressN },
      ],
    });
  });

  it('assembles the device signatures into a type-4 transaction from the owner', async () => {
    const revocation = await buildHardwareRevocation(
      tx,
      wallet.address,
      '1',
      addressN,
    );
    const { rawTx, txid } = await finishHardwareRevocation(
      tx,
      revocation,
      await signLikeDevice(revocation),
    );
    const signed = parseTransaction(rawTx);
    expect(signed).toMatchObject({
      type: 'eip7702',
      nonce: 1044,
      authorizationList: [{ address: ZERO_DELEGATE, nonce: 1045, chainId: 1 }],
    });
    expect(txid).toEqual(keccak256(rawTx));
    expect(
      await recoverTransactionAddress({ serializedTransaction: rawTx }),
    ).toEqual(wallet.address);
  });

  it('rejects an authorization signed by another key', async () => {
    const revocation = await buildHardwareRevocation(
      tx,
      wallet.address,
      '1',
      addressN,
    );
    await expect(
      finishHardwareRevocation(
        tx,
        revocation,
        await signLikeDevice(revocation, Wallet.createRandom()),
      ),
    ).rejects.toThrow('EIP-7702 signature account mismatch');
  });

  it('rejects a response without the authorization signature', async () => {
    const revocation = await buildHardwareRevocation(
      tx,
      wallet.address,
      '1',
      addressN,
    );
    const { authorizationSignatures, ...signature } =
      await signLikeDevice(revocation);
    await expect(
      finishHardwareRevocation(tx, revocation, signature),
    ).rejects.toThrow('Invalid EIP-7702 signature');
  });
});
