/* oxlint-disable @cspell/spellchecker */
import {
  type IPQDemoProtocolMode,
  PQ_DEMO_ACCOUNT_NONCE,
  PQ_DEMO_ALGORITHM,
  PQ_DEMO_AMOUNT,
  PQ_DEMO_CHAIN_ID,
  PQ_DEMO_DEFAULT_DEPLOYER_PRIVATE_KEY,
  PQ_DEMO_DEFAULT_RPC_URL,
  PQ_DEMO_EIP712_NAME,
  PQ_DEMO_EIP712_VERSION,
  PQ_DEMO_GAS_LIMIT,
  PQ_DEMO_MAX_FEE_PER_GAS,
  PQ_DEMO_MAX_PRIORITY_FEE_PER_GAS,
  PQ_DEMO_MIN_GAS_LIMIT,
  PQ_DEMO_NETWORK_ID,
  PQ_DEMO_NETWORK_NAME,
  PQ_DEMO_PATH,
  PQ_DEMO_PUBLIC_KEY_BYTES,
  PQ_DEMO_SIGNATURE_BYTES,
  PQ_SEPOLIA_CHAIN_ID,
  getPqDemoPresetDeployment,
  resolvePQHardwarePath,
} from '@onekeyhq/shared/src/config/pqDemo';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import { ethers } from './ethers';
import {
  PQ_DEMO_LEAN_ACCOUNT_ABI,
  PQ_DEMO_MOCK_USDC_ABI,
} from './pqDemoArtifacts';

import type { IEncodedTxEvm } from '../types';

export {
  type IPQDemoProtocolMode,
  PQ_DEMO_ACCOUNT_NONCE,
  PQ_DEMO_ALGORITHM,
  PQ_DEMO_AMOUNT,
  PQ_DEMO_CHAIN_ID,
  PQ_DEMO_DEFAULT_DEPLOYER_PRIVATE_KEY,
  PQ_DEMO_DEFAULT_RPC_URL,
  PQ_DEMO_EIP712_NAME,
  PQ_DEMO_EIP712_VERSION,
  PQ_DEMO_GAS_LIMIT,
  PQ_DEMO_MAX_FEE_PER_GAS,
  PQ_DEMO_MAX_PRIORITY_FEE_PER_GAS,
  PQ_DEMO_MIN_GAS_LIMIT,
  PQ_DEMO_NETWORK_ID,
  PQ_DEMO_NETWORK_NAME,
  PQ_DEMO_PATH,
  PQ_DEMO_PUBLIC_KEY_BYTES,
  PQ_DEMO_SIGNATURE_BYTES,
  resolvePQHardwarePath,
};

const erc20Interface = new ethers.utils.Interface(PQ_DEMO_MOCK_USDC_ABI);
const leanAccountInterface = new ethers.utils.Interface(
  PQ_DEMO_LEAN_ACCOUNT_ABI,
);

const EIP712_DOMAIN_TYPEHASH = ethers.utils.id(
  'EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)',
);
const EXECUTE_TYPEHASH = ethers.utils.id(
  'Execute(address to,uint256 value,bytes data,uint256 nonce)',
);

export function isPQDemoEligiblePath(path?: string): boolean {
  if (!path) return true;
  const normalized = path.trim().replace(/h/gi, "'");
  return /^m(?:\/\d+'?){1,5}$/i.test(normalized);
}

export function isPQDemoChainId(chainId?: number | string | null): boolean {
  if (chainId === null || chainId === undefined || chainId === '') return false;
  const numeric = Number(chainId);
  return Number.isSafeInteger(numeric) && numeric > 0;
}

export function assertPQAddress(
  value: string,
  label: string,
  { nonZero = true }: { nonZero?: boolean } = {},
): string {
  if (!value || !ethers.utils.isAddress(value)) {
    throw new OneKeyLocalError(`${label} is not a valid EVM address`);
  }
  const normalized = ethers.utils.getAddress(value);
  if (nonZero && normalized === ethers.constants.AddressZero) {
    throw new OneKeyLocalError(`${label} must be non-zero`);
  }
  return normalized;
}

export function assertPQFixedHexBytes(
  value: string,
  expectedBytes: number,
  label: string,
): string {
  if (typeof value !== 'string') {
    throw new OneKeyLocalError(`${label} must be a hex string`);
  }
  const clean = value.replace(/^0x/i, '');
  if (!/^[0-9a-fA-F]+$/.test(clean) || clean.length !== expectedBytes * 2) {
    throw new OneKeyLocalError(
      `${label} must be exactly ${expectedBytes} bytes`,
    );
  }
  return `0x${clean.toLowerCase()}`;
}

export function predictCreateAddress(
  deployerAddress: string,
  nonce: number,
): string {
  const from = assertPQAddress(deployerAddress, 'deployerAddress');
  if (!Number.isSafeInteger(nonce) || nonce < 0) {
    throw new OneKeyLocalError('deployer nonce must be a non-negative integer');
  }
  return ethers.utils.getContractAddress({ from, nonce });
}

export function computePQTokenTransferData({
  recipient,
  amount = PQ_DEMO_AMOUNT,
}: {
  recipient: string;
  amount?: ethers.BigNumberish;
}): string {
  const normalizedRecipient = assertPQAddress(recipient, 'recipient', {
    nonZero: false,
  });
  return erc20Interface.encodeFunctionData('transfer', [
    normalizedRecipient,
    ethers.BigNumber.from(amount),
  ]);
}

export function parseSepoliaPQTransfer(tx: IEncodedTxEvm) {
  const preset = getPqDemoPresetDeployment(PQ_SEPOLIA_CHAIN_ID);
  if (
    !tx?.to ||
    tx.txType === 4 ||
    (tx.chainId !== undefined && Number(tx.chainId) !== PQ_SEPOLIA_CHAIN_ID)
  )
    return undefined;
  const value = ethers.BigNumber.from(tx.value || '0');
  if (!tx.data || tx.data === '0x') {
    if (
      !value.gt(0) ||
      tx.to.toLowerCase() === preset?.relayerAddress?.toLowerCase()
    )
      return undefined;
    return {
      isNativeTransfer: true,
      recipientAddress: tx.to,
      amount: value.toString(),
      tokenAddress: undefined,
    };
  }
  if (
    !value.isZero() ||
    tx.to.toLowerCase() !== preset?.tokenAddress?.toLowerCase()
  )
    return undefined;
  const transfer = decodePQERC20TransferData(tx.data);
  if (!transfer || transfer.amount === '0') return undefined;
  return {
    isNativeTransfer: false,
    recipientAddress: transfer.recipient,
    amount: transfer.amount,
    tokenAddress: tx.to,
  };
}

export function decodePQERC20TransferData(data?: string):
  | {
      recipient: string;
      amount: string;
    }
  | undefined {
  if (!data || typeof data !== 'string') {
    return undefined;
  }
  const normalized = data.trim();
  if (!/^0xa9059cbb[0-9a-fA-F]{128}$/i.test(normalized)) {
    return undefined;
  }
  try {
    const decoded = erc20Interface.decodeFunctionData('transfer', normalized);
    const recipient = assertPQAddress(String(decoded[0]), 'recipient', {
      nonZero: false,
    });
    const amount = ethers.BigNumber.from(
      decoded[1] as ethers.BigNumberish,
    ).toString();
    return { recipient, amount };
  } catch {
    return undefined;
  }
}

export function computePQAccountExecuteData({
  to,
  token,
  value = 0,
  data,
  transferData,
  pqSignature,
}: {
  to?: string;
  token?: string;
  value?: ethers.BigNumberish;
  data?: string;
  transferData?: string;
  pqSignature: string;
}): string {
  const target = to ?? token ?? '';
  const normalizedTarget = assertPQAddress(target, to ? 'to' : 'token', {
    nonZero: !to,
  });
  const callData = data ?? transferData ?? '0x';
  const normalizedSig = assertPQFixedHexBytes(
    pqSignature,
    PQ_DEMO_SIGNATURE_BYTES,
    'pqSignature',
  );
  return leanAccountInterface.encodeFunctionData('execute', [
    normalizedTarget,
    ethers.BigNumber.from(value),
    callData,
    normalizedSig,
  ]);
}

export function computePQInnerDigest({
  account,
  to,
  token,
  recipient,
  value = 0,
  data,
  amount = PQ_DEMO_AMOUNT,
  accountNonce = PQ_DEMO_ACCOUNT_NONCE,
  chainId = PQ_DEMO_CHAIN_ID,
}: {
  account: string;
  to?: string;
  token?: string;
  recipient?: string;
  value?: ethers.BigNumberish;
  data?: string;
  amount?: ethers.BigNumberish;
  accountNonce?: ethers.BigNumberish;
  chainId?: number;
}): string {
  const normalizedAccount = assertPQAddress(account, 'account');
  let targetAddress: string;
  let callData: string;
  if (to !== undefined) {
    targetAddress = assertPQAddress(to, 'to', { nonZero: false });
    callData = data ?? '0x';
  } else {
    targetAddress = assertPQAddress(token ?? '', 'token');
    callData =
      data ??
      computePQTokenTransferData({
        recipient: recipient ?? '',
        amount,
      });
  }

  const domainSeparator = ethers.utils.keccak256(
    ethers.utils.defaultAbiCoder.encode(
      ['bytes32', 'bytes32', 'bytes32', 'uint256', 'address'],
      [
        EIP712_DOMAIN_TYPEHASH,
        ethers.utils.id(PQ_DEMO_EIP712_NAME),
        ethers.utils.id(PQ_DEMO_EIP712_VERSION),
        chainId,
        normalizedAccount,
      ],
    ),
  );

  const structHash = ethers.utils.keccak256(
    ethers.utils.defaultAbiCoder.encode(
      ['bytes32', 'address', 'uint256', 'bytes32', 'uint256'],
      [
        EXECUTE_TYPEHASH,
        targetAddress,
        ethers.BigNumber.from(value),
        ethers.utils.keccak256(callData),
        ethers.BigNumber.from(accountNonce),
      ],
    ),
  );

  return ethers.utils.keccak256(
    ethers.utils.solidityPack(
      ['bytes2', 'bytes32', 'bytes32'],
      ['0x1901', domainSeparator, structHash],
    ),
  );
}

export function buildPQUnsignedEip1559Tx({
  account,
  nonce,
  executeData,
  chainId = PQ_DEMO_CHAIN_ID,
  gasLimit = PQ_DEMO_GAS_LIMIT,
  maxFeePerGas = PQ_DEMO_MAX_FEE_PER_GAS,
  maxPriorityFeePerGas = PQ_DEMO_MAX_PRIORITY_FEE_PER_GAS,
}: {
  account: string;
  nonce: number;
  executeData: string;
  chainId?: number;
  gasLimit?: ethers.BigNumberish;
  maxFeePerGas?: ethers.BigNumberish;
  maxPriorityFeePerGas?: ethers.BigNumberish;
}): ethers.utils.UnsignedTransaction {
  if (!Number.isSafeInteger(nonce) || nonce < 0) {
    throw new OneKeyLocalError('EOA nonce must be a non-negative integer');
  }
  return {
    type: 2,
    chainId,
    nonce,
    maxPriorityFeePerGas: ethers.BigNumber.from(maxPriorityFeePerGas),
    maxFeePerGas: ethers.BigNumber.from(maxFeePerGas),
    gasLimit: ethers.BigNumber.from(gasLimit),
    to: assertPQAddress(account, 'account'),
    value: 0,
    data: executeData,
    accessList: [],
  };
}

export function computePQUnsignedEip1559Hash(
  unsignedTx: ethers.utils.UnsignedTransaction,
): string {
  return ethers.utils.keccak256(ethers.utils.serializeTransaction(unsignedTx));
}

export function finalizePQSignedEip1559Tx({
  unsignedTx,
  expectedOwner,
  expectedUnsignedHash,
  r,
  s,
  yParity,
}: {
  unsignedTx: ethers.utils.UnsignedTransaction;
  expectedOwner: string;
  expectedUnsignedHash: string;
  r: string;
  s: string;
  yParity: number;
}): {
  rawTx: string;
  txid: string;
  unsignedHash: string;
} {
  const normalizedOwner = assertPQAddress(expectedOwner, 'expectedOwner');
  const normalizedHash = assertPQFixedHexBytes(
    expectedUnsignedHash,
    32,
    'unsignedHash',
  );
  const normalizedR = assertPQFixedHexBytes(r, 32, 'r');
  const normalizedS = assertPQFixedHexBytes(s, 32, 's');
  if (yParity !== 0 && yParity !== 1) {
    throw new OneKeyLocalError(`Invalid yParity: ${String(yParity)}`);
  }

  const recomputedHash = computePQUnsignedEip1559Hash(unsignedTx);
  if (recomputedHash.toLowerCase() !== normalizedHash) {
    throw new OneKeyLocalError(
      'Hardware unsigned_hash does not match locally reconstructed EIP-1559 payload',
    );
  }

  const recoveredAddress = ethers.utils.recoverAddress(recomputedHash, {
    r: normalizedR,
    s: normalizedS,
    recoveryParam: yParity,
  });
  if (recoveredAddress.toLowerCase() !== normalizedOwner.toLowerCase()) {
    throw new OneKeyLocalError(
      'Hardware ECDSA signature did not recover expected owner address',
    );
  }

  const rawTx = ethers.utils.serializeTransaction(unsignedTx, {
    r: normalizedR,
    s: normalizedS,
    recoveryParam: yParity,
  });
  const txid = ethers.utils.keccak256(rawTx);
  return {
    rawTx,
    txid,
    unsignedHash: recomputedHash,
  };
}
