import { createContext, useContext } from 'react';

import type { IFetchTokenDetailItem } from '@onekeyhq/shared/types/token';

export interface ITokenDetailsContextValue {
  tokenMetadata?: {
    price?: number;
    priceChange24h?: number;
    coingeckoId?: string;
    networkId?: string;
    tokenAddress?: string;
    // Source currency of `price` — 'usd' for new data (post-normalize),
    // user's then-active display currency for pre-migration hydrate.
    currency?: string;
  };
  updateTokenMetadata: (
    data: Partial<ITokenDetailsContextValue['tokenMetadata']>,
  ) => void;

  tokenDetails: Record<
    string,
    {
      init: boolean;
      data?: IFetchTokenDetailItem;
    }
  >;
  isLoadingTokenDetails?: Record<string, boolean>;
  updateIsLoadingTokenDetails: ({
    accountId,
    isLoading,
  }: {
    accountId: string;
    isLoading: boolean;
  }) => void;
  updateTokenDetails: ({
    accountId,
    networkId,
    isInit,
    data,
  }: {
    accountId: string;
    networkId: string;
    isInit: boolean;
    data: IFetchTokenDetailItem;
  }) => void;
  batchUpdateTokenDetails: (
    details: {
      accountId: string;
      networkId: string;
      isInit: boolean;
      data: IFetchTokenDetailItem;
    }[],
  ) => void;
  tokenAccountMap: Record<string, string>;
  setTokenAccountMap: React.Dispatch<
    React.SetStateAction<Record<string, string>>
  >;
  // How many times a fresh balance was asked for, per `${accountId}_${networkId}`
  // (the `tokenDetails` key). A header reads its balance again when its own
  // count moves.
  balanceRefreshSeq: Record<string, number>;
  requestBalanceRefresh: (params: {
    accountId: string;
    networkId: string;
  }) => void;
}

export const TokenDetailsContext = createContext<ITokenDetailsContextValue>({
  tokenMetadata: undefined,
  updateTokenMetadata: () => {},
  isLoadingTokenDetails: {},
  updateIsLoadingTokenDetails: () => {},
  tokenDetails: {},
  updateTokenDetails: () => {},
  batchUpdateTokenDetails: () => {},
  tokenAccountMap: {},
  setTokenAccountMap: () => {},
  balanceRefreshSeq: {},
  requestBalanceRefresh: () => {},
});

export const useTokenDetailsContext = () => useContext(TokenDetailsContext);
