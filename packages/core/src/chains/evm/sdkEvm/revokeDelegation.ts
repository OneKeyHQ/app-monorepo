import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { getEip7702RevocationMinGas } from '@onekeyhq/shared/src/utils/evmUtils';

import type { ISigner } from '../../../base/ChainSigner';
import type { IEncodedTxEvm } from '../types';
import type { Hex, Signature, TransactionSerializableEIP7702 } from 'viem';

export const ZERO_DELEGATE = '0x0000000000000000000000000000000000000000';

export function assertDelegationRevocation(
  tx: IEncodedTxEvm,
  owner: string,
  networkChainId: string,
) {
  const auth = tx.authorizationList?.[0];
  const nonce = Number(tx.nonce);
  const chainId = Number(networkChainId);
  if (
    tx.txType !== 4 ||
    !/^0x[\da-f]{40}$/i.test(owner) ||
    tx.from.toLowerCase() !== owner.toLowerCase() ||
    tx.to.toLowerCase() !== owner.toLowerCase() ||
    !Number.isSafeInteger(chainId) ||
    chainId <= 0 ||
    Number(tx.chainId) !== chainId ||
    tx.nonce === undefined ||
    !Number.isSafeInteger(nonce + 1) ||
    nonce < 0 ||
    BigInt(tx.value) !== BigInt(0) ||
    tx.data !== '0x' ||
    tx.accessList?.length ||
    tx.authorizationList?.length !== 1 ||
    auth?.address !== ZERO_DELEGATE ||
    Number(auth.chainId) !== chainId ||
    Number(auth.nonce) !== nonce + 1
  ) {
    throw new OneKeyLocalError('Invalid EIP-7702 delegation revocation');
  }
  return { address: ZERO_DELEGATE, nonce: nonce + 1, chainId } as const;
}

type IRevocationSignature = { r: Hex; s: Hex; yParity: 0 | 1 };

export function parseRevocationSignature(
  r: string,
  s: string,
  parity: number,
): IRevocationSignature {
  const rHex = r.replace(/^0x/, '');
  const sHex = s.replace(/^0x/, '');
  if (
    !/^[0-9a-f]{64}$/i.test(rHex) ||
    !/^[0-9a-f]{64}$/i.test(sHex) ||
    (parity !== 0 && parity !== 1)
  )
    throw new OneKeyLocalError('Invalid EIP-7702 signature');
  return { r: `0x${rHex}`, s: `0x${sHex}`, yParity: parity };
}

export async function buildRevocationEnvelope(
  tx: IEncodedTxEvm,
  owner: string,
  chainId: string,
) {
  const auth = assertDelegationRevocation(tx, owner, chainId);
  const { isAddress } = await import('viem');
  const gas = BigInt(tx.gasLimit ?? tx.gas ?? '0');
  if (
    !isAddress(tx.to, { strict: false }) ||
    !tx.maxFeePerGas ||
    !tx.maxPriorityFeePerGas ||
    tx.gasPrice ||
    gas < BigInt(getEip7702RevocationMinGas(chainId))
  )
    throw new OneKeyLocalError('Invalid EIP-7702 transaction fee');
  const transaction = {
    type: 'eip7702',
    chainId: auth.chainId,
    nonce: auth.nonce - 1,
    to: tx.to,
    data: '0x',
    value: BigInt(0),
    gas,
    maxFeePerGas: BigInt(tx.maxFeePerGas),
    maxPriorityFeePerGas: BigInt(tx.maxPriorityFeePerGas),
  } as const;
  return { transaction, auth };
}

export async function finishSignedRevocation(
  tx: IEncodedTxEvm,
  transaction: TransactionSerializableEIP7702,
  signature: Signature,
) {
  const { keccak256, serializeTransaction, recoverTransactionAddress } =
    await import('viem');
  const { recoverAuthorizationAddress } = await import('viem/utils');
  const rawTx = serializeTransaction(transaction, signature);
  const [authority, sender] = await Promise.all([
    recoverAuthorizationAddress({
      authorization: transaction.authorizationList[0],
    }),
    recoverTransactionAddress({ serializedTransaction: rawTx }),
  ]);
  if (
    [authority, sender].some(
      (address) => address.toLowerCase() !== tx.from.toLowerCase(),
    )
  ) {
    throw new OneKeyLocalError('EIP-7702 signature account mismatch');
  }
  return { encodedTx: tx, rawTx, txid: keccak256(rawTx) };
}

// Mirrors hd-core's EVMTransactionEIP7702, defined here like the shapes in
// hardwareTx.ts so core does not depend on the SDK's typings.
export type IHardwareRevocationTransaction = {
  to: string;
  value: string;
  data: string;
  chainId: number;
  nonce: string;
  gasLimit: string;
  maxFeePerGas: string;
  maxPriorityFeePerGas: string;
  authorizationList: {
    chainId: number;
    address: string;
    nonce: string;
    addressN: number[];
  }[];
};

export type IHardwareRevocationSignature = {
  v: string | number;
  r: string;
  s: string;
  authorizationSignatures?: { yParity: number; r: string; s: string }[];
};

// The device signs the authorization with the same path as the transaction,
// so one request returns both signatures.
export async function buildHardwareRevocation(
  tx: IEncodedTxEvm,
  owner: string,
  chainId: string,
  addressN: number[],
) {
  const { auth, transaction } = await buildRevocationEnvelope(
    tx,
    owner,
    chainId,
  );
  const toHex = (value: number | bigint) => `0x${value.toString(16)}`;
  const hwTransaction: IHardwareRevocationTransaction = {
    to: transaction.to,
    value: '0x0',
    data: '0x',
    chainId: auth.chainId,
    nonce: toHex(transaction.nonce),
    gasLimit: toHex(transaction.gas),
    maxFeePerGas: toHex(transaction.maxFeePerGas),
    maxPriorityFeePerGas: toHex(transaction.maxPriorityFeePerGas),
    authorizationList: [
      {
        chainId: auth.chainId,
        address: auth.address,
        nonce: toHex(auth.nonce),
        addressN,
      },
    ],
  };
  return { auth, transaction, hwTransaction };
}

export async function finishHardwareRevocation(
  tx: IEncodedTxEvm,
  {
    auth,
    transaction,
  }: Pick<
    Awaited<ReturnType<typeof buildHardwareRevocation>>,
    'auth' | 'transaction'
  >,
  signature: IHardwareRevocationSignature,
) {
  const signatures = signature.authorizationSignatures;
  if (signatures?.length !== 1)
    throw new OneKeyLocalError('Invalid EIP-7702 signature');
  const authorization = {
    ...auth,
    ...parseRevocationSignature(
      signatures[0].r,
      signatures[0].s,
      signatures[0].yParity,
    ),
  };
  // Both signers are recovered from the final transaction before it is
  // returned, so a signature the device made over anything else is rejected.
  return finishSignedRevocation(
    tx,
    { ...transaction, authorizationList: [authorization] },
    parseRevocationSignature(signature.r, signature.s, Number(signature.v)),
  );
}

export async function signDelegationRevocation(
  tx: IEncodedTxEvm,
  owner: string,
  chainId: string,
  signer: Pick<ISigner, 'sign'>,
) {
  const { auth, transaction } = await buildRevocationEnvelope(
    tx,
    owner,
    chainId,
  );
  const { keccak256, serializeTransaction } = await import('viem');
  const { hashAuthorization } = await import('viem/utils');
  const signDigest = async (digest: Hex) => {
    const [sig, parity] = await signer.sign(
      Buffer.from(digest.slice(2), 'hex'),
    );
    return parseRevocationSignature(
      sig.subarray(0, 32).toString('hex'),
      sig.subarray(32).toString('hex'),
      parity,
    );
  };
  const authorization = {
    ...auth,
    ...(await signDigest(hashAuthorization(auth))),
  };
  const envelope = { ...transaction, authorizationList: [authorization] };
  return finishSignedRevocation(
    tx,
    envelope,
    await signDigest(keccak256(serializeTransaction(envelope))),
  );
}
