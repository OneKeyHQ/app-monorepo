import type { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type { IAccountDeriveTypes } from '@onekeyhq/kit-bg/src/vaults/types';
import type { IDustSweepRouteParams } from '@onekeyhq/shared/types/swap/dustSweep';
import type {
  ISwapTwapLocalOrder,
  ISwapTwapOrderFunding,
} from '@onekeyhq/shared/types/swap/twapTypes';
import type {
  EProtocolOfExchange,
  ESwapDirectionType,
  ESwapSource,
  ESwapTabSwitchType,
  IFetchLimitOrderRes,
  IFetchQuoteResult,
  IMarketPresetTokenContext,
  ISwapInitParams,
  ISwapNetwork,
  ISwapToken,
  ISwapTxHistory,
} from '@onekeyhq/shared/types/swap/types';

import type { EEnterWay } from '../logger/scopes/dex';

export enum EModalSwapRoutes {
  SwapMainLand = 'SwapMainLand',
  SwapStockFunding = 'SwapStockFunding',
  SwapTokenSelect = 'SwapTokenSelect',
  SwapProSelectToken = 'SwapProSelectToken',
  SwapNetworkSelect = 'SwapNetworkSelect',
  SwapProviderSelect = 'SwapProviderSelect',
  SwapHistoryList = 'SwapHistoryList',
  SwapHistoryDetail = 'SwapHistoryDetail',
  SwapToAnotherAddress = 'SwapToAnotherAddress',
  TokenRiskReminder = 'TokenRiskReminder',
  SwapLazyMarketModal = 'SwapLazyMarketModal',
  SwapKLine = 'SwapKLine',
  SwapInviteeReward = 'SwapInviteeReward',
  LimitOrderDetail = 'LimitOrderDetail',
  TwapOrderDetail = 'TwapOrderDetail',
  SwapProMarketDetail = 'SwapProMarketDetail',
  DustSweep = 'DustSweep',
}

export type ISwapHistoryTradeAgainHandler = {
  twapEntry?: {
    mark: (source: 'tab' | 'tradeAgain' | undefined) => void;
    consume: (
      requestId?: string | number,
    ) => 'tab' | 'tradeAgain' | 'default' | undefined;
  };
  storeName?: EJotaiContextStoreNames;
  isAllowed: (params: ISwapInitParams) => boolean;
  refreshEligibility?: (params: ISwapInitParams) => Promise<number | undefined>;
  handle: (params: ISwapInitParams) => boolean;
};

export type IModalSwapParamList = {
  [EModalSwapRoutes.SwapStockFunding]: IModalSwapParamList[EModalSwapRoutes.SwapMainLand] & {
    stockFunding: NonNullable<ISwapInitParams['stockFunding']>;
  };
  [EModalSwapRoutes.DustSweep]: IDustSweepRouteParams | undefined;
  [EModalSwapRoutes.SwapMainLand]: {
    stockFunding?: ISwapInitParams['stockFunding'];
    stockFundingTopUp?: boolean;
    stockFundingBuyToken?: ISwapToken;
    // A single-purpose swap: no way out to the Stocks, Pro or Limit tabs.
    swapBridgeOnly?: boolean;
    marketSwapDirection?: 'from' | 'to';
    marketStockTrade?: boolean;
    marketNonStockTrade?: boolean;
    importFromAccount?: ISwapInitParams['importFromAccount'];
    importFromToken?: ISwapToken;
    importToToken?: ISwapToken;
    importAccountKey?: string;
    fromAmount?: string;
    clearInputAmounts?: boolean;
    importNetworkId?: string;
    swapTabSwitchType?: ESwapTabSwitchType;
    importDeriveType?: IAccountDeriveTypes;
    swapSource?: ESwapSource;
    tradeAgainFromHistory?: boolean;
    marketPresetToken?: IMarketPresetTokenContext;
    closeModalAfterSwapBroadcast?: boolean;
    onSwapBroadcast?: () => void | Promise<void>;
  };
  [EModalSwapRoutes.SwapTokenSelect]: {
    type: ESwapDirectionType;
    storeName: EJotaiContextStoreNames;
    autoSearch?: boolean;
    selectTarget?: 'swapStock';
    defaultNetworkId?: string;
  };
  [EModalSwapRoutes.SwapNetworkSelect]: {
    setCurrentSelectNetwork: (network: ISwapNetwork) => void;
    storeName: EJotaiContextStoreNames;
  };
  [EModalSwapRoutes.SwapProviderSelect]: {
    storeName: EJotaiContextStoreNames;
    providerSelect?: {
      quotes: IFetchQuoteResult[];
      fromToken?: ISwapToken;
      toToken?: ISwapToken;
      fromTokenAmount?: string;
      selectedQuote?: IFetchQuoteResult;
      currencySymbol: string;
      onSelectQuote: (quote: IFetchQuoteResult) => void;
    };
  };
  [EModalSwapRoutes.SwapHistoryList]: {
    type?: EProtocolOfExchange;
    storeName: EJotaiContextStoreNames;
    onTradeAgain?: ISwapHistoryTradeAgainHandler;
  };
  [EModalSwapRoutes.SwapHistoryDetail]: {
    liveActivityOrderKey?: string;
    txHistoryOrderId?: string;
    txHistoryList?: ISwapTxHistory[];
    onTradeAgain?: ISwapHistoryTradeAgainHandler;
    // storeName: EJotaiContextStoreNames;
  };
  [EModalSwapRoutes.LimitOrderDetail]: {
    orderId?: string;
    orderItem?: IFetchLimitOrderRes;
    storeName: EJotaiContextStoreNames;
    onTradeAgain?: ISwapHistoryTradeAgainHandler;
  };
  [EModalSwapRoutes.TwapOrderDetail]: {
    orderId: string;
    orderItem?: ISwapTwapLocalOrder;
    initialFunding?: ISwapTwapOrderFunding;
    onViewHistory?: () => void;
    analyticsSource?: 'desktop' | 'native' | 'historyDialog';
    storeName: EJotaiContextStoreNames;
    onTradeAgain?: (order: ISwapTwapLocalOrder) => void;
    // False where the form the history belongs to takes no TWAP order.
    canTradeAgain?: boolean;
  };
  [EModalSwapRoutes.SwapToAnotherAddress]: {
    storeName: EJotaiContextStoreNames;
  };
  [EModalSwapRoutes.TokenRiskReminder]: {
    storeName: EJotaiContextStoreNames;
    token: ISwapToken;
    onConfirm: (close: () => void) => void;
  };
  [EModalSwapRoutes.SwapLazyMarketModal]: {
    coinGeckoId: string;
  };
  [EModalSwapRoutes.SwapKLine]: {
    storeName: EJotaiContextStoreNames;
  };
  [EModalSwapRoutes.SwapInviteeReward]: {
    accountId?: string;
    currentEvmAddress?: string;
  };
  [EModalSwapRoutes.SwapProSelectToken]: {
    storeName: EJotaiContextStoreNames;
    autoSearch?: boolean;
  };
  [EModalSwapRoutes.SwapProMarketDetail]: {
    tokenAddress: string;
    network: string;
    swapTokenSymbol?: string;
    stockId?: string;
    isNative?: boolean;
    from?: EEnterWay;
    disableTrade?: boolean;
    showFavoriteButton?: boolean;
  };
};
