import BigNumber from 'bignumber.js';

import {
  EthereumStETH,
  EthereumStETHWithdrawalQueue,
  EthereumWstETH,
} from '@onekeyhq/shared/src/consts/addresses';

import { assertLidoWithdrawPermit } from './withdrawPermit';

const owner = '0x92bAA173828d55B2F1ed611352Aa0627AB825178';
const deadline = 4_102_444_800;
const value = '1250000000000000000';

const domainFields = [
  { name: 'name', type: 'string' },
  { name: 'version', type: 'string' },
  { name: 'chainId', type: 'uint256' },
  { name: 'verifyingContract', type: 'address' },
];

function typedData({
  primaryType = 'Permit',
  eip712Domain = domainFields,
  permitFields = [
    { name: 'owner', type: 'address' },
    { name: 'spender', type: 'address' },
    { name: 'value', type: 'uint256' },
    { name: 'nonce', type: 'uint256' },
    { name: 'deadline', type: 'uint256' },
  ],
  verifyingContract = EthereumStETH,
  message = {},
}: {
  primaryType?: string;
  // null omits the domain type from the typed data.
  eip712Domain?: { name: string; type: string }[] | null;
  permitFields?: { name: string; type: string }[];
  verifyingContract?: string;
  message?: Record<string, unknown>;
} = {}) {
  return JSON.stringify({
    types: {
      ...(eip712Domain ? { EIP712Domain: eip712Domain } : undefined),
      Permit: permitFields,
    },
    domain: {
      name: 'Liquid staked Ether 2.0',
      version: '2',
      chainId: 1,
      verifyingContract,
    },
    primaryType,
    message: {
      owner,
      spender: EthereumStETHWithdrawalQueue,
      value,
      nonce: 0,
      deadline,
      ...message,
    },
  });
}

function check(
  overrides: Partial<Parameters<typeof assertLidoWithdrawPermit>[0]> = {},
) {
  assertLidoWithdrawPermit({
    message: typedData(),
    deadline,
    accountAddress: owner,
    networkId: 'evm--1',
    tokenAddress: '',
    amount: '1.25',
    ...overrides,
  });
}

describe('assertLidoWithdrawPermit', () => {
  it('accepts the permit the Earn service builds for the exact withdrawal', () => {
    expect(() => check()).not.toThrow();
    expect(() =>
      check({
        accountAddress: owner.toLowerCase(),
        tokenAddress: EthereumStETH,
      }),
    ).not.toThrow();
  });

  it('accepts uint256 fields encoded as hexadecimal or decimal strings', () => {
    expect(() =>
      check({
        message: typedData({
          message: {
            value: `0x${new BigNumber(value).toString(16)}`,
            deadline: String(deadline),
          },
        }),
      }),
    ).not.toThrow();
  });

  it.each([
    ['stETH', '', EthereumStETH],
    ['wstETH', EthereumWstETH, EthereumWstETH],
  ])(
    'binds a full-precision %s amount to its exact token units',
    (_name, tokenAddress, verifyingContract) => {
      const amount = '1234.567890123456789012';
      const permit = (permitValue: string) =>
        typedData({ verifyingContract, message: { value: permitValue } });
      expect(() =>
        check({
          tokenAddress,
          amount,
          message: permit('1234567890123456789012'),
        }),
      ).not.toThrow();
      // What a floating-point conversion of the same amount produces.
      expect(() =>
        check({
          tokenAddress,
          amount,
          message: permit('1234567890123456800000'),
        }),
      ).toThrow('Invalid DeFi permit value');
    },
  );

  it.each([
    // A Max withdrawal sends the displayed balance string unchanged.
    ['1.250000000000000000', value],
    ['0.000000000000000001', '1'],
  ])('accepts the exact token units of amount %s', (amount, permitValue) => {
    expect(() =>
      check({
        amount,
        message: typedData({ message: { value: permitValue } }),
      }),
    ).not.toThrow();
  });

  it('accepts a wstETH permit only for a wstETH withdrawal', () => {
    const message = typedData({ verifyingContract: EthereumWstETH });
    expect(() =>
      check({ message, tokenAddress: EthereumWstETH }),
    ).not.toThrow();
    expect(() => check({ message })).toThrow(
      'Invalid DeFi permit verifyingContract',
    );
  });

  it.each([
    ['a different spender', { spender: owner }, 'Invalid DeFi permit spender'],
    [
      'a different owner',
      { owner: EthereumStETH },
      'Invalid DeFi permit owner',
    ],
    [
      'a larger amount',
      { value: '1250000000000000001' },
      'Invalid DeFi permit value',
    ],
    ['a smaller amount', { value: '1' }, 'Invalid DeFi permit value'],
    [
      'an amount in scientific notation',
      { value: '1.25e18' },
      'Invalid DeFi permit value',
    ],
    [
      'an amount with surrounding spaces',
      { value: ` ${value}` },
      'Invalid DeFi permit value',
    ],
    [
      'an amount beyond the safe JSON number range',
      { value: 1_250_000_000_000_000_000 },
      'Invalid DeFi permit value',
    ],
    ['a missing amount', { value: undefined }, 'Invalid DeFi permit value'],
    [
      'a deadline different from the one sent with the permit',
      { deadline: deadline + 1 },
      'Invalid DeFi permit deadline',
    ],
  ])('rejects %s', (_name, message, error) => {
    expect(() => check({ message: typedData({ message }) })).toThrow(error);
  });

  it('rejects an expired permit even when both deadlines match', () => {
    const expired = Math.floor(Date.now() / 1000) - 60;
    expect(() =>
      check({
        message: typedData({ message: { deadline: expired } }),
        deadline: expired,
      }),
    ).toThrow('Invalid DeFi permit deadline');
  });

  it.each([deadline + 0.5, -1])(
    'rejects a deadline that is not a uint256 even when both match: %p',
    (invalid) => {
      expect(() =>
        check({
          message: typedData({ message: { deadline: invalid } }),
          deadline: invalid,
        }),
      ).toThrow('Invalid DeFi permit deadline');
    },
  );

  it('rejects an amount that cannot be represented in token units', () => {
    expect(() => check({ amount: '0.0000000000000000001' })).toThrow(
      'Invalid DeFi permit value',
    );
    expect(() => check({ amount: 'not-a-number' })).toThrow(
      'Invalid DeFi permit value',
    );
  });

  it.each([
    ['another primary type', typedData({ primaryType: 'Approval' })],
    [
      'a domain that does not bind the token contract',
      typedData({ eip712Domain: domainFields.slice(0, 3) }),
    ],
    ['a domain without a declared type', typedData({ eip712Domain: null })],
    [
      'reordered permit fields',
      typedData({
        permitFields: [
          { name: 'spender', type: 'address' },
          { name: 'owner', type: 'address' },
          { name: 'value', type: 'uint256' },
          { name: 'nonce', type: 'uint256' },
          { name: 'deadline', type: 'uint256' },
        ],
      }),
    ],
    [
      'an extra permit field',
      typedData({
        permitFields: [
          { name: 'owner', type: 'address' },
          { name: 'spender', type: 'address' },
          { name: 'value', type: 'uint256' },
          { name: 'nonce', type: 'uint256' },
          { name: 'deadline', type: 'uint256' },
          { name: 'token', type: 'address' },
        ],
      }),
    ],
  ])('rejects %s', (_name, message) => {
    expect(() => check({ message })).toThrow('Invalid DeFi permit type');
  });

  it('rejects typed data for another network', () => {
    expect(() => check({ networkId: 'evm--17000' })).toThrow(
      'Invalid DeFi permit network',
    );
  });
});
