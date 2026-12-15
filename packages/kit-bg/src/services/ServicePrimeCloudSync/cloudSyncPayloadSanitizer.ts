import type { IServerNetwork } from '@onekeyhq/shared/types';
import type { IAddressItem } from '@onekeyhq/shared/types/addressBook';
import type { IDBCustomRpc } from '@onekeyhq/shared/types/customRpc';
import type { IBrowserBookmark } from '@onekeyhq/shared/types/discovery';
import type { IMarketWatchListItemV2 } from '@onekeyhq/shared/types/market';
import type { ICloudSyncCustomToken } from '@onekeyhq/shared/types/token';

export const CLOUD_SYNC_MAX_LOGO_URL_LENGTH = 2048;
export const CLOUD_SYNC_MAX_BOOKMARK_TITLE_LENGTH = 512;

export function isUnsanitizedCloudSyncLogoUrl(
  url: string | undefined | null,
): boolean {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  return (
    /^data:/i.test(trimmed) || trimmed.length > CLOUD_SYNC_MAX_LOGO_URL_LENGTH
  );
}

/**
 * Strip inline `data:` URIs (e.g. Base64 images) and oversized URLs from synced
 * metadata logos to prevent multi-kilobyte payload bloat in Cloud Sync.
 * Normal https://... URLs are preserved verbatim.
 */
export function sanitizeCloudSyncLogoUrl(
  url: string | undefined | null,
): string | undefined {
  if (typeof url !== 'string') return undefined;
  const trimmed = url.trim();
  if (!trimmed) return undefined;
  if (isUnsanitizedCloudSyncLogoUrl(trimmed)) return undefined;
  return trimmed;
}

export function sanitizeBrowserBookmarkForCloudSync(
  bookmark: IBrowserBookmark,
): IBrowserBookmark {
  const sanitizedLogo = sanitizeCloudSyncLogoUrl(bookmark.logo);
  const title =
    typeof bookmark.title === 'string' &&
    bookmark.title.length > CLOUD_SYNC_MAX_BOOKMARK_TITLE_LENGTH
      ? bookmark.title.slice(0, CLOUD_SYNC_MAX_BOOKMARK_TITLE_LENGTH)
      : bookmark.title;
  return {
    ...bookmark,
    title,
    logo: sanitizedLogo,
  };
}

export function buildMinimalBrowserBookmarkTombstone(
  bookmark: IBrowserBookmark,
): IBrowserBookmark {
  return {
    url: bookmark.url,
    title: '',
    logo: undefined,
    sortIndex: bookmark.sortIndex ?? 0,
  };
}

export function buildMinimalAddressBookTombstone(
  networkImpl: string,
  addressBookItem: IAddressItem,
): { networkImpl: string; addressBookItem: IAddressItem & { id: '' } } {
  return {
    networkImpl,
    addressBookItem: {
      id: '',
      name: '',
      address: addressBookItem.address,
      networkId: addressBookItem.networkId,
    },
  };
}

export function buildMinimalMarketWatchListTombstone(
  item: IMarketWatchListItemV2,
): IMarketWatchListItemV2 {
  return {
    chainId: item.chainId,
    contractAddress: item.contractAddress,
    ...(item.assetId ? { assetId: item.assetId } : {}),
    ...(item.stockId ? { stockId: item.stockId } : {}),
    ...(item.perpsCoin ? { perpsCoin: item.perpsCoin } : {}),
  };
}

export function buildMinimalCustomTokenTombstone(
  customToken: ICloudSyncCustomToken,
): ICloudSyncCustomToken {
  return {
    networkId: customToken.networkId,
    address: customToken.address,
    accountXpubOrAddress: customToken.accountXpubOrAddress,
    tokenStatus: customToken.tokenStatus,
    ...(customToken.isNative ? { isNative: true } : {}),
    name: '',
    symbol: '',
    decimals: customToken.decimals,
    logoURI: '',
  } as ICloudSyncCustomToken;
}

export function buildMinimalCustomNetworkTombstone(
  customNetwork: IServerNetwork,
  customRpc: IDBCustomRpc,
): { customNetwork: IServerNetwork; customRpc: IDBCustomRpc } {
  return {
    customNetwork: {
      id: customNetwork.id,
      impl: customNetwork.impl,
      name: '',
      symbol: '',
      logoURI: '',
      isCustom: true,
    } as unknown as IServerNetwork,
    customRpc: {
      networkId: customRpc?.networkId || customNetwork.id,
      rpc: '',
      enabled: false,
      updatedAt: 0,
      isCustomNetwork: true,
    } as unknown as IDBCustomRpc,
  };
}

export function sanitizeCustomTokenForCloudSync(
  customToken: ICloudSyncCustomToken,
): ICloudSyncCustomToken {
  const sanitizedLogoURI = sanitizeCloudSyncLogoUrl(customToken.logoURI);
  return {
    ...customToken,
    ...(sanitizedLogoURI !== undefined
      ? { logoURI: sanitizedLogoURI }
      : { logoURI: '' }),
  };
}

const CUSTOM_NETWORK_ALLOWED_FIELDS = [
  'id',
  'name',
  'impl',
  'symbol',
  'logoURI',
  'enabled',
  'isTestnet',
  'isCustom',
  'isCustomNetwork',
  'chainId',
  'code',
  'shortcode',
  'shortname',
  'decimals',
  'feeMeta',
  'defaultEnabled',
  'backendIndex',
  'explorerURL',
  'priceConfigs',
  'explorers',
  'status',
  'extensions',
] as const;

export function sanitizeCustomNetworkForCloudSync(
  customNetwork: IServerNetwork,
): IServerNetwork {
  const result: Record<string, unknown> = {};
  const source = customNetwork as unknown as Record<string, unknown>;
  for (const field of CUSTOM_NETWORK_ALLOWED_FIELDS) {
    if (source[field] !== undefined) {
      result[field] = source[field];
    }
  }
  // Ensure restored custom networks keep their custom-network routing marker
  // even when legacy cloud payloads omitted the field.
  result.isCustomNetwork = true;
  const sanitizedLogoURI = sanitizeCloudSyncLogoUrl(customNetwork.logoURI);
  result.logoURI = sanitizedLogoURI ?? '';
  const rawExplorers = source.explorers;
  if (Array.isArray(rawExplorers)) {
    const explorers = rawExplorers as Array<{
      name?: string;
      address?: string;
      transaction?: string;
      block?: string;
    }>;
    result.explorers = explorers.slice(0, 4).map((explorer) => ({
      name: explorer.name,
      address: explorer.address,
      transaction: explorer.transaction,
      block: explorer.block,
    }));
  }
  return result as unknown as IServerNetwork;
}
