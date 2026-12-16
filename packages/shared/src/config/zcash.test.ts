import {
  ZCASH_SPAM_REGION_END_MAINNET,
  ZCASH_SPAM_REGION_START_MAINNET,
  ZCASH_SYNC_PROFILES,
  getZcashSyncProfile,
  isZcashSpamRegionHeight,
  resolveZcashSyncProfileTarget,
} from './zcash';

describe('isZcashSpamRegionHeight', () => {
  it('includes both ends of the measured range', () => {
    expect(isZcashSpamRegionHeight(ZCASH_SPAM_REGION_START_MAINNET)).toBe(true);
    expect(isZcashSpamRegionHeight(ZCASH_SPAM_REGION_END_MAINNET)).toBe(true);
  });

  it('excludes heights on either side of it', () => {
    expect(isZcashSpamRegionHeight(ZCASH_SPAM_REGION_START_MAINNET - 1)).toBe(
      false,
    );
    expect(isZcashSpamRegionHeight(ZCASH_SPAM_REGION_END_MAINNET + 1)).toBe(
      false,
    );
  });

  it('says nothing about a height that was never read', () => {
    expect(isZcashSpamRegionHeight(null)).toBe(false);
    expect(isZcashSpamRegionHeight(undefined)).toBe(false);
  });
});

describe('ZCASH_SYNC_PROFILES', () => {
  it('resolves distinct profiles for desktop, mobile, and extension/WASM', () => {
    expect(
      resolveZcashSyncProfileTarget({
        isDesktop: true,
        isNative: false,
        useNativeBridge: true,
      }),
    ).toBe('desktop');
    expect(
      resolveZcashSyncProfileTarget({
        isDesktop: false,
        isNative: true,
        useNativeBridge: true,
      }),
    ).toBe('mobile');
    expect(
      resolveZcashSyncProfileTarget({
        isDesktop: false,
        isNative: false,
        useNativeBridge: false,
      }),
    ).toBe('extension');
    // Fallback without native bridge always stays on conservative WASM profile.
    expect(
      resolveZcashSyncProfileTarget({
        isDesktop: true,
        isNative: false,
        useNativeBridge: false,
      }),
    ).toBe('extension');
  });

  it('returns the expected pacing parameters for each target', () => {
    expect(
      getZcashSyncProfile({
        isDesktop: true,
        isNative: false,
        useNativeBridge: true,
      }),
    ).toEqual(ZCASH_SYNC_PROFILES.desktop);
    expect(
      getZcashSyncProfile({
        isDesktop: false,
        isNative: true,
        useNativeBridge: true,
      }),
    ).toEqual(ZCASH_SYNC_PROFILES.mobile);
    expect(
      getZcashSyncProfile({
        isDesktop: false,
        isNative: false,
        useNativeBridge: false,
      }),
    ).toEqual(ZCASH_SYNC_PROFILES.extension);
  });
});
