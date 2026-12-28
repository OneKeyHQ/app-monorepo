import axios from 'axios';

import { ethers } from '@onekeyhq/core/src/chains/evm/sdkEvm/ethers';
import {
  assertPQAddress,
  assertPQFixedHexBytes,
  type parseSepoliaPQTransfer,
} from '@onekeyhq/core/src/chains/evm/sdkEvm/pqSepolia';
import type { ISignedTxPro } from '@onekeyhq/core/src/types';
import {
  PQ_ALGORITHM,
  PQ_EIP712_NAME,
  PQ_ETH_LIMIT,
  PQ_MOCK_USDC_LIMIT,
  PQ_PAYMENT_ADDRESS,
  PQ_PUBLIC_KEY_BYTES,
  PQ_SEPOLIA,
  PQ_SEPOLIA_CHAIN_ID,
  PQ_SIGNATURE_BYTES,
} from '@onekeyhq/shared/src/config/pqSepolia';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { convertDeviceResponse } from '@onekeyhq/shared/src/errors/utils/deviceErrorUtils';

import type { CommonParams, CoreApi } from '@onekeyfe/hd-core';

// Independent, shared test allowance. A one-use key cannot authorize a debit
// from the selected EOA or a previous PQ account.
export const PQ_PAYMENT_GAS = '1200000';
const runtimeHash =
  '0x9dc3bfb8aff12005e635659f961534c8af6fc7ab0a425c330e475fad0ec307a3';
export const PQ_SPONSOR = PQ_SEPOLIA.relayerAddress;
const endpoint =
  'https://pq-v2-pro2-pq-relayer.onekey-pro2-pq.workers.dev/v2/sign';
const api = new ethers.utils.Interface([
  'function digest(bytes32,address,address,uint256,uint256) view returns (bytes32)',
  'function execute(bytes,address,address,uint256,uint256,bytes) payable',
  'function paymentsRemaining() view returns (uint256)',
  'function ethRemaining() view returns (uint256)',
  'function musdcRemaining() view returns (uint256)',
]);

type ITransfer = NonNullable<ReturnType<typeof parseSepoliaPQTransfer>>;

export function sponsoredPayment(transfer: ITransfer) {
  const recipient = assertPQAddress(transfer.recipientAddress, 'recipient');
  const asset = transfer.isNativeTransfer
    ? ethers.constants.AddressZero
    : assertPQAddress(transfer.tokenAddress ?? '', 'token');
  const amount = ethers.BigNumber.from(transfer.amount);
  if (
    recipient === PQ_PAYMENT_ADDRESS ||
    !amount.gt(0) ||
    (!transfer.isNativeTransfer && asset !== PQ_SEPOLIA.tokenAddress)
  ) {
    throw new OneKeyLocalError('Invalid Sepolia test payment');
  }
  if (
    amount.gt(
      transfer.isNativeTransfer
        ? ethers.utils.parseEther(PQ_ETH_LIMIT)
        : ethers.utils.parseUnits(PQ_MOCK_USDC_LIMIT, 6),
    )
  ) {
    throw new OneKeyLocalError(
      'Sepolia PQ limit per payment: 0.001 ETH or 10 mUSDC',
    );
  }
  return { asset, recipient, amount: amount.toString() };
}

type IPayment = ReturnType<typeof sponsoredPayment> & {
  key: string;
  deadline: number;
};

export function sponsoredDigest({
  key,
  asset,
  recipient,
  amount,
  deadline,
}: IPayment) {
  return ethers.utils._TypedDataEncoder.hash(
    {
      name: PQ_EIP712_NAME,
      version: '2',
      chainId: PQ_SEPOLIA_CHAIN_ID,
      verifyingContract: PQ_PAYMENT_ADDRESS,
    },
    {
      Payment: [
        { name: 'keyHash', type: 'bytes32' },
        { name: 'asset', type: 'address' },
        { name: 'recipient', type: 'address' },
        { name: 'amount', type: 'uint256' },
        { name: 'deadline', type: 'uint256' },
      ],
    },
    {
      keyHash: ethers.utils.keccak256(key),
      asset,
      recipient,
      amount,
      deadline,
    },
  );
}

async function requestEnvelope(payment: IPayment, signature: string) {
  const response = await axios
    .post<{ rawTx: string }>(
      endpoint,
      { ...payment, signature },
      {
        timeout: 25_000,
        validateStatus: () => true,
      },
    )
    .catch(() => {
      throw new OneKeyLocalError('Sepolia PQ relayer unavailable');
    });
  if (response.status === 409)
    throw new OneKeyLocalError('Sepolia sponsor busy or test quota exhausted');
  if (response.status !== 200 || typeof response.data?.rawTx !== 'string') {
    throw new OneKeyLocalError(
      'Sepolia PQ relayer could not validate this payment',
    );
  }
  return response.data.rawTx;
}

export async function signSponsoredPayment({
  sdk,
  connectId,
  deviceId,
  expectedOwnerAddress,
  accountPath,
  transfer,
  deviceCommonParams,
}: {
  sdk: CoreApi;
  connectId: string;
  deviceId: string;
  expectedOwnerAddress: string;
  accountPath: string;
  transfer: ITransfer;
  deviceCommonParams?: CommonParams;
}): Promise<ISignedTxPro> {
  const intent = sponsoredPayment(transfer);
  const chainId = PQ_SEPOLIA_CHAIN_ID;
  const to = PQ_PAYMENT_ADDRESS;
  const provider = new ethers.providers.JsonRpcProvider({
    url: PQ_SEPOLIA.rpcUrl,
  });
  if ((await provider.getNetwork()).chainId !== chainId)
    throw new OneKeyLocalError('Invalid Sepolia network');
  const [code, slots, remaining] = await Promise.all([
    provider.getCode(to),
    provider.call({ to, data: api.encodeFunctionData('paymentsRemaining') }),
    provider.call({
      to,
      data: api.encodeFunctionData(
        transfer.isNativeTransfer ? 'ethRemaining' : 'musdcRemaining',
      ),
    }),
  ]);
  if (ethers.utils.keccak256(code) !== runtimeHash)
    throw new OneKeyLocalError('Invalid Sepolia payment contract');
  if (
    ethers.BigNumber.from(slots).isZero() ||
    ethers.BigNumber.from(remaining).lt(intent.amount)
  ) {
    throw new OneKeyLocalError('Insufficient shared Sepolia test quota');
  }
  const owner = await convertDeviceResponse(async () =>
    sdk.evmGetAddress(connectId, deviceId, {
      ...deviceCommonParams,
      path: accountPath,
      chainId,
      showOnOneKey: false,
    }),
  );
  if (
    assertPQAddress(owner.address, 'owner') !==
    assertPQAddress(expectedOwnerAddress, 'account')
  ) {
    throw new OneKeyLocalError('Check the Pro 2 account before sending');
  }
  const deadline = (await provider.getBlock('latest')).timestamp + 300;
  const signed = await convertDeviceResponse(async () =>
    sdk.evmSignPQPayment(connectId, deviceId, {
      ...deviceCommonParams,
      chainId,
      verifyingContract: to,
      ...intent,
      deadline,
    }),
  );
  if (signed.algorithm !== PQ_ALGORITHM)
    throw new OneKeyLocalError('Unsupported Pro 2 PQ algorithm');
  const key = assertPQFixedHexBytes(
    signed.publicKey,
    PQ_PUBLIC_KEY_BYTES,
    'publicKey',
  );
  const payment = { ...intent, key, deadline };
  const digest = sponsoredDigest(payment);
  const args = [intent.asset, intent.recipient, intent.amount, deadline];
  const onChainDigest = await provider.call({
    to,
    data: api.encodeFunctionData('digest', [
      ethers.utils.keccak256(key),
      ...args,
    ]),
  });
  if (digest !== signed.digest || digest !== onChainDigest)
    throw new OneKeyLocalError('Sepolia PQ digest mismatch');
  const signature = assertPQFixedHexBytes(
    signed.signature,
    PQ_SIGNATURE_BYTES,
    'signature',
  );
  const data = api.encodeFunctionData('execute', [key, ...args, signature]);
  const value = transfer.isNativeTransfer ? intent.amount : '0';
  const rawTx = await requestEnvelope(payment, signature);
  const tx = ethers.utils.parseTransaction(rawTx);
  if (
    tx.type !== 2 ||
    tx.chainId !== chainId ||
    tx.from !== PQ_SPONSOR ||
    tx.to !== to ||
    !tx.value.eq(value) ||
    tx.data !== data ||
    !tx.gasLimit.eq(PQ_PAYMENT_GAS) ||
    !tx.maxFeePerGas?.eq(8_000_000) ||
    !tx.maxPriorityFeePerGas?.eq(2_000_000) ||
    tx.accessList?.length
  ) {
    throw new OneKeyLocalError('Unexpected Sepolia relayer transaction');
  }
  const encodedTx = {
    from: PQ_SPONSOR,
    to,
    chainId,
    nonce: tx.nonce,
    data,
    value,
    gasLimit: PQ_PAYMENT_GAS,
    maxFeePerGas: tx.maxFeePerGas.toString(),
    maxPriorityFeePerGas: tx.maxPriorityFeePerGas.toString(),
  };
  if ((await provider.call(encodedTx)) !== '0x')
    throw new OneKeyLocalError('Sepolia test payment simulation failed');
  return { rawTx, txid: ethers.utils.keccak256(rawTx), encodedTx };
}
