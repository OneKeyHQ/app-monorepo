import type {
  IMarketStockDetailInitialSection,
  IMarketTokenDetailRouteParams,
} from '@onekeyhq/shared/src/routes';
import type { IMarketAssetDetailData } from '@onekeyhq/shared/types/market';

import type { IMarketDetailShownChart } from '../utils/marketDetailChartOpenTiming';

export interface IMarketDetailResponsiveLayoutProps {
  // False while a Desktop/Web route is retained but no longer owns the shared
  // detail state. Polls have to stop there: focus checks cannot express this, so
  // ownership is passed down the same way `useAutoRefreshTokenDetail` takes it.
  active?: boolean;
  isDesktopLayout: boolean;
  isLayoutPending?: boolean;
  pendingMarketAsset?: IMarketTokenDetailRouteParams['pendingMarketAsset'];
  retryMarketAsset?: () => void;
  isInitialContentPending?: boolean;
  isTokenDetailRequestPending?: boolean;
  disablePerpsBanner?: boolean;
  isChartFullscreen: boolean;
  isTradingViewNative: boolean;
  onChartSwitch: () => void;
  onChartFullscreenChange: (isFullscreen: boolean) => void;
  // Native only.
  onChartShown?: (chart: IMarketDetailShownChart) => void;
  isNative: boolean;
  networkId: string;
  tokenAddress: string;
  marketTokenId?: string;
  marketAssetDetail?: IMarketAssetDetailData;
  isMarketAssetDetailLoading?: boolean;
  marketTokenCategory?: string;
  showFavoriteButton?: boolean;
  disableTrade?: boolean;
  initialSection?: IMarketStockDetailInitialSection;
  onInitialSectionShown?: () => void;
}
