import type {
  IPerpsTradeAnalyticsContext,
  IPerpsTradingUiMode,
} from '@onekeyhq/shared/types/hyperliquid/types';

import type { IFill } from '../../types/hyperliquid/sdk';
import type { TPerpDepositEntrySource } from '../logger/scopes/perp/type';

export interface ISetTpslParams extends IPerpsTradeAnalyticsContext {
  coin: string;
  szDecimals: number;
  assetId: number;
  expectedAccountAddress: string;
  isMobile?: boolean;
  // Seed a single trigger field when opened from a chart position context.
  presetTriggerPrice?: string;
  presetTpsl?: 'tp' | 'sl';
}

export enum EModalPerpRoutes {
  PerpTradeHistoryDetails = 'PerpTradeHistoryDetails',
  MobilePerpSimpleMarket = 'MobilePerpSimpleMarket',
  MobilePerpSimpleOrder = 'MobilePerpSimpleOrder',
  PerpTradersHistoryList = 'PerpTradersHistoryList',
  MobilePerpMarket = 'MobilePerpMarket',
  MobileTokenSelector = 'MobileTokenSelector',
  MobileSetTpsl = 'MobileSetTpsl',
  MobileDepositWithdrawModal = 'MobileDepositWithdrawModal',
  MobileDepositSelectToken = 'MobileDepositSelectToken',
  MobileUnifoldDepositTransfer = 'MobileUnifoldDepositTransfer',
  MobileUnifoldDepositTracker = 'MobileUnifoldDepositTracker',
  PerpsInviteeRewardModal = 'PerpsInviteeRewardModal',
  MobilePortfolioPage = 'MobilePortfolioPage',
  PerpGuidePage = 'PerpGuidePage',
}

// Keep this route payload shape duplicated in shared because shared cannot
// import the kit-bg perps token type without breaking package boundaries.
export type IPerpsDepositTokenRouteItem = {
  networkId: string;
  contractAddress: string;
  name: string;
  symbol: string;
  decimals: number;
  networkLogoURI: string;
  price?: string;
  balanceParsed?: string;
  fiatValue?: string;
  isNative?: boolean;
  logoURI?: string;
};

export type IPerpPortfolioParams = {
  initialChartType?: 'accountValue' | 'pnl' | 'funding';
  initialTimePeriod?: 'day' | 'week' | 'month' | 'allTime';
};

export type IPerpHistoryTab = 'Trades' | 'Twap' | 'Funding' | 'Account';

export type IMobilePerpMarketTab = 'orderbook' | 'info' | 'funding';

export type IPerpSimplePortfolioTab = 'positions' | 'orders';

export type IUnifoldSourceSelectorResult =
  | {
      requestId: string;
      mode: 'token';
      assetSymbol: string;
    }
  | {
      requestId: string;
      mode: 'chain';
      assetSymbol: string;
      chainType: string;
      chainId: string;
    };

export type IModalPerpParamList = {
  [EModalPerpRoutes.PerpTradeHistoryDetails]: {
    fill: IFill;
    builderFeeRate?: number;
    pairName?: string;
    sourceSimpleMarketCoin?: string;
  };
  [EModalPerpRoutes.MobilePerpSimpleMarket]: {
    coin: string;
    initialPortfolioTab?: IPerpSimplePortfolioTab;
    // Opened beside the list on iPad landscape without the user asking for it.
    isDefault?: boolean;
  };
  [EModalPerpRoutes.MobilePerpSimpleOrder]: {
    coin: string;
    side: 'long' | 'short';
    addPositionAccountAddress?: string;
  };
  [EModalPerpRoutes.PerpTradersHistoryList]:
    | {
        initialTab?: IPerpHistoryTab;
        coin?: string;
        sourceSimpleMarketCoin?: string;
      }
    | undefined;
  [EModalPerpRoutes.MobilePerpMarket]:
    | { initialTab?: IMobilePerpMarketTab }
    | undefined;
  [EModalPerpRoutes.MobileTokenSelector]: undefined;
  [EModalPerpRoutes.MobileSetTpsl]: ISetTpslParams;
  [EModalPerpRoutes.MobileDepositWithdrawModal]: {
    tradingUiMode?: IPerpsTradingUiMode;
    actionType?: 'deposit' | 'withdraw';
  };
  [EModalPerpRoutes.MobileDepositSelectToken]: {
    depositTokensWithPrice: IPerpsDepositTokenRouteItem[];
    depositTokenListOwnerKey?: string;
    hasLoadedDepositTokenBalances?: boolean;
    symbol: string;
  };
  // expectedRecipient is never trusted directly: the session hook cross-checks
  // it against the live active-account atom and fails closed on mismatch.
  [EModalPerpRoutes.MobileUnifoldDepositTransfer]: {
    expectedRecipient: string;
    sourceSelectorResult?: IUnifoldSourceSelectorResult;
    openSourceSelectorOnReady?: boolean;
    analyticsEntrySource?: TPerpDepositEntrySource;
    tradingUiMode?: IPerpsTradingUiMode;
  };
  [EModalPerpRoutes.MobileUnifoldDepositTracker]: {
    expectedRecipient: string;
    openedFromTransfer?: boolean;
    tradingUiMode?: IPerpsTradingUiMode;
    analyticsEntrySource?: TPerpDepositEntrySource;
  };
  [EModalPerpRoutes.PerpsInviteeRewardModal]: undefined;
  [EModalPerpRoutes.MobilePortfolioPage]: IPerpPortfolioParams | undefined;
  [EModalPerpRoutes.PerpGuidePage]: undefined;
};
