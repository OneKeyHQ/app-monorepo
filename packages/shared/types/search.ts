import type {
  IDBIndexedAccount,
  IDBWallet,
} from '@onekeyhq/kit-bg/src/dbs/local/types';

import type { IServerNetwork } from '.';
import type { INetworkAccount } from './account';
import type { IAddressValidation } from './address';
import type { IDApp } from './discovery';
import type { IMarketSearchV2Token, IMarketToken } from './market';
import type { IAccountToken, ITokenFiat } from './token';
import type {
  EModalSettingRoutes,
  ESettingsTabNames,
} from '../src/routes/setting';

export enum EUniversalSearchType {
  Address = 'Address',
  MarketToken = 'MarketToken',
  V2MarketToken = 'V2MarketToken',
  MarketStock = 'MarketStock',
  AccountAssets = 'AccountAssets',
  Dapp = 'Dapp',
  Perp = 'Perp',
  Settings = 'Settings',
  HelpCenter = 'HelpCenter',
  CustomerSupport = 'CustomerSupport',
}

export enum EUniversalSearchSource {
  Wallet = 'wallet',
  Market = 'market',
  Swap = 'swap',
  Perps = 'perps',
  Earn = 'earn',
  Browser = 'browser',
  DeviceManagement = 'deviceManagement',
  ReferFriends = 'referFriends',
  Developer = 'developer',
  Unknown = 'unknown',
}

export enum ESearchStatus {
  init = 'init',
  loading = 'loading',
  done = 'done',
}

export type IUniversalSearchAccountInfo = {
  accountId: string;
  formattedName: string;
  accountName?: string;
};

export type IUniversalSearchAddress = {
  type: EUniversalSearchType.Address;
  payload: {
    wallet: IDBWallet | undefined;
    account?: INetworkAccount;
    indexedAccount?: IDBIndexedAccount;
    network?: IServerNetwork;
    addressInfo?: IAddressValidation;
    accountInfo?: IUniversalSearchAccountInfo;
    accountsValue?: {
      accountId: string;
      value: Record<string, string> | string | undefined;
      currency: string | undefined;
    };
    isSearchedByAccountName?: boolean;
    accountsDeFiOverview?: {
      overview: Record<
        string,
        {
          totalValue: number;
          totalDebt: number;
          totalReward: number;
          netWorth: number;
          currency: string;
        }
      >;
    };
  };
};

export type IUniversalSearchSingleResult = {
  items: IUniversalSearchAddress[];
};

export type IUniversalSearchMarketToken = {
  type: EUniversalSearchType.MarketToken;
  payload: IMarketToken;
};

export type IUniversalSearchV2MarketToken = {
  type: EUniversalSearchType.V2MarketToken;
  payload: IMarketSearchV2Token;
};

export type IUniversalSearchMarketStock = {
  type: EUniversalSearchType.MarketStock;
  payload: IMarketSearchV2Token;
};

export type IUniversalSearchAccountAssets = {
  type: EUniversalSearchType.AccountAssets;
  payload: {
    token: IAccountToken;
    tokenFiat: ITokenFiat;
  };
};

export type IUniversalSearchDapp = {
  type: EUniversalSearchType.Dapp;
  payload: IDApp;
};

export type IUniversalSearchPerp = {
  type: EUniversalSearchType.Perp;
  payload: {
    assetType: string; // 'perps' or other (e.g. xyz)
    logoUrl: string;
    name: string;
    maxLeverage: number;
    midPx: string;
    dayNtlVlm: string;
    subtitle?: string;
  };
};

export type IUniversalSearchSettings = {
  type: EUniversalSearchType.Settings;
  payload: {
    /** Stable item identity for analytics and recent-search records. */
    id?: string;
    title: string;
    icon: string;
    sectionName?: ESettingsTabNames;
    sectionTitle: string;
    sectionIcon: string;
    keywords?: string[];
    settingRoute?: EModalSettingRoutes;
    /** Settings sidebar tab hosting this item on tab-navigator layouts. */
    settingsTab?: ESettingsTabNames;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    onPress?: (navigation?: any) => void;
  };
};

export type IUniversalSearchHelpCenterArticle = {
  id: string;
  title: string;
  summary: string;
  url: string;
};

export type IUniversalSearchHelpCenter = {
  type: EUniversalSearchType.HelpCenter;
  payload: IUniversalSearchHelpCenterArticle;
};

export type IUniversalSearchCustomerSupport = {
  type: EUniversalSearchType.CustomerSupport;
  payload: {
    title: string;
  };
};

export type IUniversalSearchResultItem =
  | IUniversalSearchAddress
  | IUniversalSearchMarketToken
  | IUniversalSearchV2MarketToken
  | IUniversalSearchMarketStock
  | IUniversalSearchAccountAssets
  | IUniversalSearchDapp
  | IUniversalSearchPerp
  | IUniversalSearchSettings
  | IUniversalSearchHelpCenter
  | IUniversalSearchCustomerSupport;

export type IUniversalSearchMarketTokenResult = {
  items: IUniversalSearchMarketToken[];
};

export type IUniversalSearchV2MarketTokenResult = {
  items: IUniversalSearchV2MarketToken[];
};

export type IUniversalSearchMarketStockResult = {
  items: IUniversalSearchMarketStock[];
};

export type IUniversalSearchAccountAssetsResult = {
  items: IUniversalSearchAccountAssets[];
};

export type IUniversalSearchDappResult = {
  items: IUniversalSearchDapp[];
};

export type IUniversalSearchPerpResult = {
  items: IUniversalSearchPerp[];
};

export type IUniversalSearchSettingsResult = {
  items: IUniversalSearchSettings[];
};

export type IUniversalSearchHelpCenterResult = {
  items: IUniversalSearchHelpCenter[];
};

export type IUniversalSearchBatchResult = {
  [EUniversalSearchType.Address]?: IUniversalSearchSingleResult;
  [EUniversalSearchType.MarketToken]?: IUniversalSearchMarketTokenResult;
  [EUniversalSearchType.V2MarketToken]?: IUniversalSearchV2MarketTokenResult;
  [EUniversalSearchType.MarketStock]?: IUniversalSearchMarketStockResult;
  [EUniversalSearchType.AccountAssets]?: IUniversalSearchAccountAssetsResult;
  [EUniversalSearchType.Dapp]?: IUniversalSearchDappResult;
  [EUniversalSearchType.Perp]?: IUniversalSearchPerpResult;
  [EUniversalSearchType.Settings]?: IUniversalSearchSettingsResult;
  [EUniversalSearchType.HelpCenter]?: IUniversalSearchHelpCenterResult;
};

export interface IIUniversalRecentSearchItem {
  id: string;
  text: string;
  timestamp: number;
  type: EUniversalSearchType;
  extra?: Record<string, string | boolean>;
}

export type IUniversalSearchAtomData = {
  recentSearch: IIUniversalRecentSearchItem[];
};
