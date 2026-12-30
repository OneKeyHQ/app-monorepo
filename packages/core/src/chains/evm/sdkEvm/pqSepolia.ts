import {
  PQ_SEPOLIA,
  PQ_SEPOLIA_CHAIN_ID,
} from '@onekeyhq/shared/src/config/pqSepolia';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import { ethers } from './ethers';

import type { IEncodedTxEvm } from '../types';

const erc20Interface = new ethers.utils.Interface([
  'function transfer(address,uint256)',
]);

export function isPQEligiblePath(path?: string): boolean {
  if (!path) return false;
  const normalized = path.trim().replace(/h/gi, "'");
  return /^m(?:\/\d+'?){1,5}$/i.test(normalized);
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

export function computePQTokenTransferData({
  recipient,
  amount,
}: {
  recipient: string;
  amount: ethers.BigNumberish;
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
  const preset = PQ_SEPOLIA;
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
      tx.to.toLowerCase() === preset.relayerAddress.toLowerCase()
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
    tx.to.toLowerCase() !== preset.tokenAddress.toLowerCase()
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
