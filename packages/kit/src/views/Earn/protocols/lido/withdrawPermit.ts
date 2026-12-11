import BigNumber from 'bignumber.js';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import defiPermitUtils from '@onekeyhq/shared/src/utils/defiPermitUtils';

// stETH and wstETH both use 18 decimals; the Earn service scales the
// human-readable amount by them when it builds the permit.
const LIDO_PERMIT_TOKEN_DECIMALS = 18;
type IFieldList = readonly (readonly [name: string, type: string])[];
// The EIP-2612 struct that stETH and wstETH verify, in type-hash order.
const LIDO_PERMIT_FIELDS: IFieldList = [
  ['owner', 'address'],
  ['spender', 'address'],
  ['value', 'uint256'],
  ['nonce', 'uint256'],
  ['deadline', 'uint256'],
];
// Both tokens hash this domain, so a signature over it only verifies on the
// token contract and chain that the shared validator has already checked.
const LIDO_PERMIT_DOMAIN_FIELDS: IFieldList = [
  ['name', 'string'],
  ['version', 'string'],
  ['chainId', 'uint256'],
  ['verifyingContract', 'address'],
];

type IRecord = Record<string, unknown>;

function asRecord(value: unknown): IRecord | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return undefined;
  return value as IRecord;
}

function parseUint(value: unknown): BigNumber | undefined {
  if (typeof value === 'number')
    return Number.isSafeInteger(value) && value >= 0
      ? new BigNumber(value)
      : undefined;
  if (
    typeof value === 'string' &&
    (/^\d+$/.test(value) || /^0x[0-9a-fA-F]+$/.test(value))
  )
    return new BigNumber(value);
  return undefined;
}

function hasFields(fields: unknown, expected: IFieldList) {
  return (
    Array.isArray(fields) &&
    fields.length === expected.length &&
    expected.every(([name, type], index) => {
      const field = asRecord(fields[index]);
      return field?.name === name && field.type === type;
    })
  );
}

function isLidoPermitSchema(typedData: IRecord) {
  const types = asRecord(typedData.types);
  return (
    typedData.primaryType === 'Permit' &&
    hasFields(types?.EIP712Domain, LIDO_PERMIT_DOMAIN_FIELDS) &&
    hasFields(types?.Permit, LIDO_PERMIT_FIELDS)
  );
}

/**
 * Binds the Earn service's Lido permit to the withdrawal being signed: owner,
 * token and withdrawal queue spender, the exact raw amount, and the deadline
 * that is later sent with the permit.
 */
export function assertLidoWithdrawPermit({
  message,
  deadline,
  accountAddress,
  networkId,
  tokenAddress,
  amount,
}: {
  message: string;
  deadline: number;
  accountAddress: string;
  networkId: string;
  tokenAddress?: string;
  amount: string;
}) {
  defiPermitUtils.validateLidoWithdrawPermitTypedData({
    message,
    accountAddress,
    networkId,
    selectedAsset: { tokenAddress: tokenAddress ?? '' },
  });
  // The validator above has already parsed this message as an object.
  const typedData = asRecord(JSON.parse(message) as unknown);
  const permit = asRecord(typedData?.message);
  if (!typedData || !permit || !isLidoPermitSchema(typedData))
    throw new OneKeyLocalError('Invalid DeFi permit type');

  const expectedValue = new BigNumber(amount).shiftedBy(
    LIDO_PERMIT_TOKEN_DECIMALS,
  );
  const value = parseUint(permit.value);
  if (
    !expectedValue.isInteger() ||
    expectedValue.isNegative() ||
    !value?.isEqualTo(expectedValue)
  )
    throw new OneKeyLocalError('Invalid DeFi permit value');

  const expectedDeadline = parseUint(deadline);
  const permitDeadline = parseUint(permit.deadline);
  if (
    !expectedDeadline ||
    !permitDeadline ||
    !permitDeadline.isEqualTo(expectedDeadline) ||
    !permitDeadline.isGreaterThan(Math.floor(Date.now() / 1000))
  )
    throw new OneKeyLocalError('Invalid DeFi permit deadline');
}
