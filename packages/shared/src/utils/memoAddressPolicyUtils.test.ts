import { ETranslations } from '../locale/enum/translations';

import {
  getUnsupportedMemoAddressMessageKey,
  isMemoSupportedForAddress,
} from './memoAddressPolicyUtils';

describe('memoAddressPolicyUtils', () => {
  const zcashLikeSettings = {
    withMemo: true,
    memoAddressPolicy: {
      supportedAddressPrefixes: ['u1', 'zs1'],
      unsupportedMessageKey: ETranslations.privacy_memo_shielded_only__msg,
    },
  };

  it('returns false when the chain does not support memos', () => {
    expect(
      isMemoSupportedForAddress({
        vaultSettings: { withMemo: false },
        address: 'u1abc',
      }),
    ).toBe(false);
    expect(isMemoSupportedForAddress({ address: 'u1abc' })).toBe(false);
  });

  it('allows memos for any address when withMemo has no address policy', () => {
    expect(
      isMemoSupportedForAddress({
        vaultSettings: { withMemo: true },
        address: '',
      }),
    ).toBe(true);
    expect(
      isMemoSupportedForAddress({
        vaultSettings: { withMemo: true },
        address: 'rDestinationTagAddress',
      }),
    ).toBe(true);
    expect(
      getUnsupportedMemoAddressMessageKey({
        vaultSettings: { withMemo: true },
        address: 'rDestinationTagAddress',
        memo: '12345',
      }),
    ).toBeUndefined();
  });

  it('restricts memos to configured prefixes when memoAddressPolicy is set', () => {
    expect(
      isMemoSupportedForAddress({
        vaultSettings: zcashLikeSettings,
        address: '',
      }),
    ).toBe(false);
    expect(
      isMemoSupportedForAddress({
        vaultSettings: zcashLikeSettings,
        address: 't1transparent',
      }),
    ).toBe(false);
    expect(
      isMemoSupportedForAddress({
        vaultSettings: zcashLikeSettings,
        address: ' u1shielded ',
      }),
    ).toBe(true);
    expect(
      isMemoSupportedForAddress({
        vaultSettings: zcashLikeSettings,
        address: 'zs1sapling',
      }),
    ).toBe(true);
  });

  it('returns the configured message key only for non-empty memos on unsupported addresses', () => {
    expect(
      getUnsupportedMemoAddressMessageKey({
        vaultSettings: zcashLikeSettings,
        address: 't1transparent',
        memo: 'hello',
      }),
    ).toBe(ETranslations.privacy_memo_shielded_only__msg);

    expect(
      getUnsupportedMemoAddressMessageKey({
        vaultSettings: zcashLikeSettings,
        address: 't1transparent',
        memo: '',
      }),
    ).toBeUndefined();

    expect(
      getUnsupportedMemoAddressMessageKey({
        vaultSettings: zcashLikeSettings,
        address: 'u1shielded',
        memo: 'hello',
      }),
    ).toBeUndefined();
  });
});
