import type { IServerNetwork } from '@onekeyhq/shared/types';
import type { IBrowserBookmark } from '@onekeyhq/shared/types/discovery';
import type { ICloudSyncCustomToken } from '@onekeyhq/shared/types/token';

import {
  CLOUD_SYNC_MAX_BOOKMARK_TITLE_LENGTH,
  CLOUD_SYNC_MAX_LOGO_URL_LENGTH,
  buildMinimalAddressBookTombstone,
  buildMinimalBrowserBookmarkTombstone,
  buildMinimalCustomNetworkTombstone,
  buildMinimalCustomTokenTombstone,
  buildMinimalMarketWatchListTombstone,
  isUnsanitizedCloudSyncLogoUrl,
  sanitizeBrowserBookmarkForCloudSync,
  sanitizeCloudSyncLogoUrl,
  sanitizeCustomNetworkForCloudSync,
  sanitizeCustomTokenForCloudSync,
} from './cloudSyncPayloadSanitizer';

describe('cloudSyncPayloadSanitizer', () => {
  it('strips inline data: base64 images and oversized URLs while keeping valid https URLs', () => {
    expect(
      sanitizeCloudSyncLogoUrl(
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==',
      ),
    ).toBeUndefined();
    expect(
      sanitizeCloudSyncLogoUrl('DATA:image/svg+xml;base64,PHN2Zz4='),
    ).toBeUndefined();
    expect(
      sanitizeCloudSyncLogoUrl(
        `https://example.com/${'a'.repeat(CLOUD_SYNC_MAX_LOGO_URL_LENGTH)}`,
      ),
    ).toBeUndefined();
    expect(sanitizeCloudSyncLogoUrl('  https://example.com/icon.png  ')).toBe(
      'https://example.com/icon.png',
    );
    expect(sanitizeCloudSyncLogoUrl('')).toBeUndefined();
    expect(sanitizeCloudSyncLogoUrl(undefined)).toBeUndefined();
  });

  it('sanitizes browser bookmark logo while preserving full title', () => {
    const longTitle = 'U'.repeat(CLOUD_SYNC_MAX_BOOKMARK_TITLE_LENGTH + 50);
    const bookmark: IBrowserBookmark = {
      url: 'https://app.uniswap.org',
      title: longTitle,
      logo: 'data:image/png;base64,AAAA',
      sortIndex: 1,
    };
    const sanitized = sanitizeBrowserBookmarkForCloudSync(bookmark);
    expect(sanitized.url).toBe('https://app.uniswap.org');
    expect(sanitized.logo).toBeUndefined();
    expect(sanitized.title).toBe(longTitle);
    expect(sanitized.sortIndex).toBe(1);
  });

  it('sanitizes custom token logoURI', () => {
    const token = {
      networkId: 'evm--1',
      address: '0x1234',
      name: 'Test',
      symbol: 'TST',
      decimals: 18,
      logoURI: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
      accountXpubOrAddress: '0xabcd',
    } as unknown as ICloudSyncCustomToken;
    const sanitized = sanitizeCustomTokenForCloudSync(token);
    expect(sanitized.logoURI).toBe('');
    expect(sanitized.symbol).toBe('TST');
  });

  it('prunes custom network payload to allowlisted fields and strips inline logoURI', () => {
    const network = {
      id: 'evm--99999',
      name: 'My Custom Net',
      impl: 'evm',
      symbol: 'MCN',
      logoURI: 'data:image/png;base64,HUGE_PAYLOAD',
      enabled: true,
      isTestnet: false,
      isCustom: true,
      chainId: '99999',
      decimals: 18,
      explorers: [
        {
          name: 'Explorer 1',
          address: 'https://scan.example/address/{address}',
          transaction: 'https://scan.example/tx/{transaction}',
          block: 'https://scan.example/block/{block}',
          extraHugeField: 'should-be-stripped',
        },
      ],
      hugeUnknownBlob: 'x'.repeat(100_000),
    } as unknown as IServerNetwork;

    const sanitized = sanitizeCustomNetworkForCloudSync(
      network,
    ) as unknown as Record<string, unknown>;
    expect(sanitized.id).toBe('evm--99999');
    expect(sanitized.logoURI).toBe('');
    expect(sanitized.hugeUnknownBlob).toBeUndefined();
    expect(sanitized.explorers).toEqual([
      {
        name: 'Explorer 1',
        address: 'https://scan.example/address/{address}',
        transaction: 'https://scan.example/tx/{transaction}',
        block: 'https://scan.example/block/{block}',
      },
    ]);
  });

  it('builds minimal global tombstones stripping bulky fields while keeping locator keys', () => {
    expect(isUnsanitizedCloudSyncLogoUrl('data:image/png;base64,AAAA')).toBe(
      true,
    );
    expect(
      isUnsanitizedCloudSyncLogoUrl('https://cdn.example.com/icon.png'),
    ).toBe(false);

    expect(
      buildMinimalBrowserBookmarkTombstone({
        url: 'https://app.uniswap.org',
        title: 'Uniswap',
        logo: 'data:image/png;base64,HUGE',
        sortIndex: 3,
      }),
    ).toEqual({
      url: 'https://app.uniswap.org',
      title: '',
      logo: undefined,
      sortIndex: 3,
    });

    expect(
      buildMinimalAddressBookTombstone('evm', {
        id: 'local-uuid',
        name: 'Alice',
        address: '0x1234',
        networkId: 'evm--1',
      }),
    ).toEqual({
      networkImpl: 'evm',
      addressBookItem: {
        id: '',
        name: '',
        address: '0x1234',
        networkId: 'evm--1',
      },
    });

    expect(
      buildMinimalMarketWatchListTombstone({
        chainId: 'evm--1',
        contractAddress: '0xabc',
        isNative: true,
        assetId: 'coingecko-eth',
        coingeckoId: 'ethereum',
      } as any),
    ).toEqual({
      chainId: 'evm--1',
      contractAddress: '0xabc',
      isNative: true,
      assetId: 'coingecko-eth',
    });

    const tokenTombstone = buildMinimalCustomTokenTombstone({
      networkId: 'evm--1',
      address: '0xtoken',
      accountXpubOrAddress: '0xacct',
      tokenStatus: 'custom',
      name: 'Big Token Name',
      symbol: 'BIG',
      decimals: 18,
      logoURI: 'data:image/png;base64,HUGE',
    } as any);
    expect(tokenTombstone.logoURI).toBe('');
    expect(tokenTombstone.name).toBe('');
    expect(tokenTombstone.address).toBe('0xtoken');

    const netTombstone = buildMinimalCustomNetworkTombstone(
      {
        id: 'evm--999',
        impl: 'evm',
        name: 'Huge Custom Net',
        logoURI: 'data:image/png;base64,HUGE',
        explorers: [{ name: 'exp' }],
      } as any,
      { id: 'evm--999', rpc: 'https://huge.rpc' } as any,
    );
    expect(netTombstone.customNetwork.id).toBe('evm--999');
    expect(netTombstone.customNetwork.logoURI).toBe('');
    expect(netTombstone.customRpc.rpc).toBe('');
  });

  it('preserves isCustomNetwork, explorerURL, shortcode, and backendIndex on custom networks', () => {
    const cleaned = sanitizeCustomNetworkForCloudSync({
      id: 'evm--4242',
      impl: 'evm',
      name: 'My Private EVM',
      symbol: 'PEVM',
      code: 'My Private EVM',
      shortcode: 'My Private EVM',
      shortname: 'My Private EVM',
      decimals: 18,
      backendIndex: false,
      explorerURL: 'https://explorer.private.local',
      isCustomNetwork: true,
      rpcURLs: [{ url: 'https://bloated-preset.example' }],
      logoURI: 'https://cdn.example.com/icon.png',
    } as any);
    expect(cleaned.isCustomNetwork).toBe(true);
    expect(cleaned.explorerURL).toBe('https://explorer.private.local');
    expect(cleaned.shortcode).toBe('My Private EVM');
    expect(cleaned.backendIndex).toBe(false);
    expect((cleaned as any).rpcURLs).toBeUndefined();

    // Legacy payloads missing isCustomNetwork still get marked custom on restore.
    const legacyRestored = sanitizeCustomNetworkForCloudSync({
      id: 'evm--4243',
      impl: 'evm',
      name: 'Legacy Custom Net',
    } as any);
    expect(legacyRestored.isCustomNetwork).toBe(true);
  });
});
