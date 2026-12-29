import { MobileLayout } from './MobileLayout';

import type { IMarketDetailResponsiveLayoutProps } from './MarketDetailResponsiveLayout.types';

export function MarketDetailResponsiveLayout({
  active,
  isLayoutPending,
  pendingMarketAsset,
  retryMarketAsset,
  isInitialContentPending,
  isTokenDetailRequestPending,
  disablePerpsBanner,
  disableTrade,
  isChartFullscreen,
  isTradingViewNative,
  onChartFullscreenChange,
  onChartShown,
  onChartSwitch,
  isNative,
  networkId,
  tokenAddress,
  marketTokenId,
  marketAssetDetail,
  isMarketAssetDetailLoading,
  marketTokenCategory,
}: IMarketDetailResponsiveLayoutProps) {
  return (
    <MobileLayout
      active={active}
      isLayoutPending={isLayoutPending}
      pendingMarketAsset={pendingMarketAsset}
      retryMarketAsset={retryMarketAsset}
      isInitialContentPending={isInitialContentPending}
      isTokenDetailRequestPending={isTokenDetailRequestPending}
      disablePerpsBanner={disablePerpsBanner}
      disableTrade={disableTrade}
      isChartFullscreen={isChartFullscreen}
      isTradingViewNative={isTradingViewNative}
      onChartFullscreenChange={onChartFullscreenChange}
      onChartShown={onChartShown}
      onChartSwitch={onChartSwitch}
      isNative={isNative}
      networkId={networkId}
      tokenAddress={tokenAddress}
      marketTokenId={marketTokenId}
      marketAssetDetail={marketAssetDetail}
      isMarketAssetDetailLoading={isMarketAssetDetailLoading}
      marketTokenCategory={marketTokenCategory}
    />
  );
}
