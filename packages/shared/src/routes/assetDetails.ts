import type { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import type { IAccountHistoryTx } from '@onekeyhq/shared/types/history';
import type { IKytRiskDetail } from '@onekeyhq/shared/types/kyt';
import type { IAccountToken, ITokenFiat } from '@onekeyhq/shared/types/token';

import type {
  IDeFiAsset,
  IDeFiProtocol,
  IDeFiSupportedProtocolAction,
  IProtocolSummary,
  IResolvedDeFiPositionAction,
} from '../../types/defi';
import type { IMarketPreferredToken } from '../../types/market';
import type { ISendTxOnSuccessData, IUtxoAddressInfo } from '../../types/tx';

export enum EModalAssetDetailRoutes {
  TokenDetails = 'AssetDetail_TokenDetails',
  DeFiProtocolDetails = 'AssetDetail_DeFiProtocolDetails',
  DeFiProtocolAction = 'AssetDetail_DeFiProtocolAction',
  NFTDetails = 'AssetDetail_NFTDetails',
  HistoryDetails = 'AssetDetail_HistoryDetails',
  UTXODetails = 'AssetDetail_UTXODetails',
  MarketDetail = 'AssetDetail_MarketDetail',
  MarketChart = 'AssetDetail_MarketChart',
  KytRiskDetail = 'AssetDetail_KytRiskDetail',
  HistoryFilter = 'AssetDetail_HistoryFilter',
  HistoryFilterTokens = 'AssetDetail_HistoryFilterTokens',
}

export type IDeFiProtocolActionSuccessParams = {
  accountId: string;
  networkId: string;
  data: ISendTxOnSuccessData[];
};

export type IDeFiProtocolLendingActionType = 'withdraw' | 'repay';

export type IDeFiProtocolLendingActionSource =
  | { type: 'defi'; action: IResolvedDeFiPositionAction }
  | {
      type: 'borrow';
      provider: string;
      marketAddress: string;
      reserveAddress: string;
      symbol: string;
      debtAmount?: string;
      logoURI?: string;
      providerDisplayName?: string;
      providerLogoURI?: string;
      indexedAccountId?: string;
      selectable: boolean;
    };

export type IModalAssetDetailsParamList = {
  [EModalAssetDetailRoutes.TokenDetails]: {
    accountId: string;
    networkId: string;
    walletId: string;
    isBlocked?: boolean;
    riskyTokens?: string[];
    isAllNetworks?: boolean;
    indexedAccountId: string;
    tokenInfo: IAccountToken;
    aggregateTokens?: IAccountToken[];
    tokenMap?: Record<string, ITokenFiat>;
    accountAddress?: string;
  };
  [EModalAssetDetailRoutes.MarketDetail]: {
    token: string;
    tokenImageUri?: string;
    tokenSymbol?: string;
    /**
     * The wallet asset the caller launched Market from. Lets the trade
     * actions resolve the network and contract address even when market
     * data has not mapped that platform; entries that only know the
     * CoinGecko id omit it. The legacy route forwards this identity to
     * the V2 detail page.
     */
    preferredToken?: IMarketPreferredToken;
  };
  [EModalAssetDetailRoutes.MarketChart]: {
    isNative: boolean;
    networkId: string;
    networkName?: string;
    symbol: string;
    tokenAddress: string;
    tokenImageUri?: string;
  };
  [EModalAssetDetailRoutes.NFTDetails]: {
    networkId: string;
    accountId: string;
    walletId: string;
    collectionAddress: string;
    itemId: string;
  };
  // `owner` identifies the home page the filter belongs to; its account comes
  // from `sceneName`.
  [EModalAssetDetailRoutes.HistoryFilter]: {
    owner: string;
    sceneName: EAccountSelectorSceneName;
  };
  // The pick goes back to the filter page, which applies it on confirm.
  [EModalAssetDetailRoutes.HistoryFilterTokens]: {
    owner: string;
    selectedToken?: { key: string; symbol: string };
    onPick: (token?: { key: string; symbol: string }) => void;
  };
  [EModalAssetDetailRoutes.HistoryDetails]: {
    accountId: string;
    networkId: string;
    transactionHash?: string;
    accountAddress?: string;
    notificationId?: string;
    notificationAccountId?: string;
    historyTx: IAccountHistoryTx | undefined;
    // Which pool tab this was opened from, for chains whose public and private
    // history come from different sources.
    privacyChainPoolId?: number;
    isAllNetworks?: boolean;
    checkIsFocused?: boolean;
    allowClickAccountNameSwitch?: boolean;
  };
  [EModalAssetDetailRoutes.UTXODetails]: {
    accountId: string;
    networkId: string;
    txId: string;
    privacyChainPoolId?: number;
    inputs?: IUtxoAddressInfo[];
    outputs?: IUtxoAddressInfo[];
  };
  [EModalAssetDetailRoutes.DeFiProtocolDetails]: {
    protocol: IDeFiProtocol;
    protocolInfo?: IProtocolSummary;
    accountId?: string;
    indexedAccountId?: string;
    // Passed from the DeFi list so the detail page renders action buttons on
    // the first paint (alongside the positions) instead of after its own async
    // fetch resolves — avoids the layout jump. Falls back to fetching when
    // absent (e.g. deep-linked without the list loaded).
    supportedActions?: IDeFiSupportedProtocolAction[];
  };
  [EModalAssetDetailRoutes.DeFiProtocolAction]:
    | {
        mode: 'position';
        accountId: string;
        networkId: string;
        action: IResolvedDeFiPositionAction;
        hasRewards?: boolean;
        hasDebts?: boolean;
        rewardAssets?: IDeFiAsset[];
        onSuccess?: (
          params: IDeFiProtocolActionSuccessParams,
        ) => void | Promise<void>;
      }
    | {
        mode: 'lending';
        accountId: string;
        networkId: string;
        actionType: IDeFiProtocolLendingActionType;
        source: IDeFiProtocolLendingActionSource;
        hasDebts?: boolean;
        onSuccess?: (
          params: IDeFiProtocolActionSuccessParams,
        ) => void | Promise<void>;
      };
  [EModalAssetDetailRoutes.KytRiskDetail]: {
    riskDetail: IKytRiskDetail;
  };
};
