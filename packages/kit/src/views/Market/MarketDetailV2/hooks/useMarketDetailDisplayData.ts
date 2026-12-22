import { useMemo, useState } from 'react';

import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';
import type {
  IMarketStockDetailPreview,
  IMarketStockTokenVariant,
  IMarketTokenDetail,
  IMarketTokenDetailPreview,
} from '@onekeyhq/shared/types/marketV2';

import { uniqueImageUris } from '../utils/marketDetailPreview';
import { isMatchingMarketTokenIdentity } from '../utils/marketTokenIdentity';
import { resolveIsStockToken } from '../utils/resolveIsStockToken';

import { useStockDetail } from './StockDetailContext';
import { useTokenDetail } from './useTokenDetail';

function toDisplayNumber(value: number | undefined) {
  return typeof value === 'number' && Number.isFinite(value)
    ? String(value)
    : undefined;
}

function buildPreviewTokenDetail(
  tokenDetailPreview?: IMarketTokenDetailPreview,
): IMarketTokenDetail | undefined {
  if (!tokenDetailPreview) return undefined;

  return {
    firstTradeTime: tokenDetailPreview.firstTradeTime,
    address: tokenDetailPreview.address,
    networkId: tokenDetailPreview.networkId,
    isNative: tokenDetailPreview.isNative,
    logoUrl: tokenDetailPreview.tokenImageUri ?? '',
    logoUrls: tokenDetailPreview.tokenImageUris,
    name: tokenDetailPreview.name,
    symbol: tokenDetailPreview.symbol,
    decimals: tokenDetailPreview.decimals,
    price: toDisplayNumber(tokenDetailPreview.price),
    priceChange24hPercent: toDisplayNumber(tokenDetailPreview.change24h),
    marketCap: toDisplayNumber(tokenDetailPreview.marketCap),
    liquidity: toDisplayNumber(tokenDetailPreview.liquidity),
    holders: tokenDetailPreview.holders,
    volume24h: toDisplayNumber(tokenDetailPreview.turnover),
    communityRecognized: tokenDetailPreview.communityRecognized,
    stock: tokenDetailPreview.stock,
    lastUpdated: tokenDetailPreview.selectedAt,
  };
}

function buildStockPreviewTokenDetail({
  networkId,
  stockPreview,
  tokenAddress,
  tokenVariant,
}: {
  networkId: string;
  stockPreview?: IMarketStockDetailPreview;
  tokenAddress: string;
  tokenVariant?: IMarketStockTokenVariant;
}): IMarketTokenDetail | undefined {
  if (!stockPreview) return undefined;
  // Once the variant is known the page shows that token, so preview its
  // identity instead of the underlying stock's. Its quote stays out: the
  // variant list and the detail endpoint report different 24h changes.
  const variant =
    tokenVariant &&
    equalTokenNoCaseSensitive({
      token1: {
        networkId: tokenVariant.networkId,
        contractAddress: tokenVariant.contractAddress,
      },
      token2: { networkId, contractAddress: tokenAddress },
    })
      ? tokenVariant
      : undefined;

  return {
    address: tokenAddress,
    networkId,
    logoUrl: variant?.logoUrl || stockPreview.logoUrl,
    name: variant?.name || stockPreview.name,
    symbol: variant?.symbol || stockPreview.symbol,
    decimals: 0,
    decimalsResolved: false,
  };
}

function isSameTokenIdentity({
  previewTokenDetail,
  tokenDetail,
}: {
  previewTokenDetail?: IMarketTokenDetail;
  tokenDetail?: IMarketTokenDetail;
}) {
  if (!previewTokenDetail || !tokenDetail) {
    return false;
  }
  return isMatchingMarketTokenIdentity(previewTokenDetail, {
    tokenAddress: tokenDetail.address ?? '',
    networkId: tokenDetail.networkId ?? '',
    isNative: Boolean(tokenDetail.isNative),
  });
}

export function preserveMarketDetailPreviewImage({
  previewTokenDetail,
  tokenDetail,
}: {
  previewTokenDetail?: IMarketTokenDetail;
  tokenDetail?: IMarketTokenDetail;
}): IMarketTokenDetail | undefined {
  const previewLogoUrls = uniqueImageUris(previewTokenDetail?.logoUrls ?? []);
  const previewImageUris =
    previewLogoUrls.length > 0
      ? previewLogoUrls
      : uniqueImageUris([previewTokenDetail?.logoUrl]);
  const fullImageUris = uniqueImageUris([
    tokenDetail?.logoUrl,
    ...(tokenDetail?.logoUrls ?? []),
  ]);
  if (
    !tokenDetail ||
    previewImageUris.length === 0 ||
    !isSameTokenIdentity({ previewTokenDetail, tokenDetail })
  ) {
    return tokenDetail;
  }

  const extraFullImageUris = fullImageUris.filter(
    (uri) => !previewImageUris.includes(uri),
  );
  const nextLogoUrl = previewImageUris[0] ?? '';
  let nextLogoUrls: string[] | undefined;
  if (extraFullImageUris.length > 0) {
    nextLogoUrls = [...previewImageUris, ...extraFullImageUris];
  } else if (previewLogoUrls.length > 0) {
    nextLogoUrls = previewLogoUrls;
  }
  const hasSameLogoUrls =
    nextLogoUrls === tokenDetail.logoUrls ||
    (Array.isArray(nextLogoUrls) &&
      Array.isArray(tokenDetail.logoUrls) &&
      nextLogoUrls.length === tokenDetail.logoUrls.length &&
      nextLogoUrls.every(
        (uri, index) => uri === tokenDetail.logoUrls?.[index],
      ));

  if (tokenDetail.logoUrl === nextLogoUrl && hasSameLogoUrls) {
    return tokenDetail;
  }

  // Keep the already-visible preview source first so detail responses from a
  // different host or cache-busted URL do not reset the native image view and
  // flash blank, while appending full-detail URLs as fallbacks if the preview
  // source fails to load.
  return {
    ...tokenDetail,
    logoUrl: nextLogoUrl,
    logoUrls: nextLogoUrls,
  };
}

export function useMarketDetailDisplayData() {
  const tokenDetailData = useTokenDetail();
  const { stockPreview, selectedTokenVariant } = useStockDetail();
  const { networkId, tokenAddress, isNative, tokenDetail, tokenDetailPreview } =
    tokenDetailData;

  const previewTokenDetail = useMemo(
    () => buildPreviewTokenDetail(tokenDetailPreview),
    [tokenDetailPreview],
  );
  // Requests clear the preview atom when full detail arrives. Retain it only
  // for image continuity, never as a fallback for quotes or trading metadata.
  const [previewImage, setPreviewImage] = useState(previewTokenDetail);
  const nextPreviewImage =
    previewTokenDetail ??
    (previewImage &&
    isMatchingMarketTokenIdentity(previewImage, {
      tokenAddress,
      networkId,
      isNative,
    })
      ? previewImage
      : undefined);
  if (nextPreviewImage !== previewImage) {
    setPreviewImage(nextPreviewImage);
  }
  const stockPreviewTokenDetail = useMemo(
    () =>
      buildStockPreviewTokenDetail({
        networkId,
        stockPreview,
        tokenAddress,
        tokenVariant: selectedTokenVariant,
      }),
    [networkId, selectedTokenVariant, stockPreview, tokenAddress],
  );

  const { displayTokenDetail, isPreviewTokenDetail } = useMemo(() => {
    // The stock route has no token preview, only a stock one, and its image is
    // just as worth preserving across the swap to the full detail.
    const previewDisplay = previewTokenDetail ?? stockPreviewTokenDetail;
    const matchesPreview =
      !previewTokenDetail ||
      isSameTokenIdentity({ previewTokenDetail, tokenDetail });
    if (
      tokenDetail &&
      matchesPreview &&
      isMatchingMarketTokenIdentity(tokenDetail, {
        tokenAddress,
        networkId,
        isNative,
      })
    ) {
      return {
        displayTokenDetail: preserveMarketDetailPreviewImage({
          previewTokenDetail: previewDisplay ?? previewImage,
          tokenDetail,
        }),
        isPreviewTokenDetail: false,
      };
    }
    return {
      displayTokenDetail: previewDisplay,
      isPreviewTokenDetail: Boolean(previewDisplay),
    };
  }, [
    isNative,
    networkId,
    previewImage,
    previewTokenDetail,
    stockPreviewTokenDetail,
    tokenAddress,
    tokenDetail,
  ]);

  return useMemo(() => {
    // Preview and cached metadata can reach trading before the detail refresh.
    const nativeDecimals = displayTokenDetail?.isNative
      ? networkUtils.getLocalNetworkInfo(displayTokenDetail.networkId ?? '')
          ?.decimals
      : undefined;
    const resolvedTokenDetail =
      displayTokenDetail &&
      nativeDecimals !== undefined &&
      (displayTokenDetail.decimals !== nativeDecimals ||
        displayTokenDetail.decimalsResolved === false)
        ? {
            ...displayTokenDetail,
            decimals: nativeDecimals,
            decimalsResolved: true,
          }
        : displayTokenDetail;

    // Token and stock previews use the same image component as full details,
    // including when the first response adds fallback sources.
    const tokenDetailWithImageSources =
      resolvedTokenDetail?.logoUrl && !resolvedTokenDetail.logoUrls?.length
        ? { ...resolvedTokenDetail, logoUrls: [resolvedTokenDetail.logoUrl] }
        : resolvedTokenDetail;

    return {
      ...tokenDetailData,
      tokenDetail: tokenDetailWithImageSources,
      fullTokenDetail: tokenDetail,
      isPreviewTokenDetail,
      isStockToken:
        tokenDetailData.isStockToken ||
        resolveIsStockToken(resolvedTokenDetail),
    };
  }, [displayTokenDetail, isPreviewTokenDetail, tokenDetail, tokenDetailData]);
}

export const useMarketDetailHeaderDisplayData = useMarketDetailDisplayData;
