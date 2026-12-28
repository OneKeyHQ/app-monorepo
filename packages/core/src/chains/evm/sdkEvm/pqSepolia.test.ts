import {
  PQ_SEPOLIA,
  PQ_SEPOLIA_CHAIN_ID,
} from '@onekeyhq/shared/src/config/pqSepolia';

import {
  assertPQFixedHexBytes,
  computePQTokenTransferData,
  isPQEligiblePath,
  parseSepoliaPQTransfer,
} from './pqSepolia';

const recipient = `0x${'02'.repeat(20)}`;
const native = {
  from: `0x${'01'.repeat(20)}`,
  to: recipient,
  value: '0x10',
  chainId: String(PQ_SEPOLIA_CHAIN_ID),
};
const token = {
  ...native,
  to: PQ_SEPOLIA.tokenAddress,
  value: '0',
  data: computePQTokenTransferData({ recipient, amount: '1500000' }),
};

describe('Sepolia sponsored payment input', () => {
  it('preserves the recipient and base units for ETH and mUSDC', () => {
    expect(parseSepoliaPQTransfer(native)).toEqual({
      isNativeTransfer: true,
      recipientAddress: recipient,
      amount: '16',
      tokenAddress: undefined,
    });
    expect(parseSepoliaPQTransfer(token)).toEqual({
      isNativeTransfer: false,
      recipientAddress: recipient,
      amount: '1500000',
      tokenAddress: token.to,
    });
  });

  it.each([
    { ...native, chainId: '1' },
    { ...native, value: '0' },
    { ...native, txType: 4 },
    { ...native, to: PQ_SEPOLIA.relayerAddress },
    { ...native, data: '0x01' },
    { ...token, to: recipient },
    { ...token, value: '1' },
    { ...token, data: token.data.slice(0, -2) },
    { ...token, data: `${token.data}00` },
    { ...token, data: token.data.replace('a9059cbb', '095ea7b3') },
    { ...token, data: computePQTokenTransferData({ recipient, amount: '0' }) },
  ])('leaves unrelated or malformed transfers alone (%#)', (tx) => {
    expect(parseSepoliaPQTransfer(tx)).toBeUndefined();
  });

  it('requires a device path', () => {
    expect(isPQEligiblePath("m/44'/60'/0'/0/0")).toBe(true);
    expect(isPQEligiblePath('m/44h/60h/0h/0/0')).toBe(true);
    expect(isPQEligiblePath()).toBe(false);
    expect(isPQEligiblePath('m/44h/60h/0h/0/0/1')).toBe(false);
    expect(isPQEligiblePath('m/invalid')).toBe(false);
  });

  it('requires exact length hex replies', () => {
    expect(assertPQFixedHexBytes('0xABcd', 2, 'key')).toBe('0xabcd');
    for (const bad of ['abc', '0xGGGG', 'abcd00', '0x'])
      expect(() => assertPQFixedHexBytes(bad, 2, 'key')).toThrow();
  });
});
