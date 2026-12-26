import { createContext, useContext } from 'react';

import type { IFetchTokenDetailItem } from '@onekeyhq/shared/types/token';

// The `tokenDetails` key. An aggregate token can have two members on one
// network, such as Arc's native and ERC-20 USDC, so the address is part of it.
export const buildTokenDetailsKey = ({
  accountId,
  networkId,
  tokenAddress,
}: {
  accountId: string;
  networkId: string;
  tokenAddress: string;
}) => `${accountId}_${networkId}_${tokenAddress}`;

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
    tokenAddress,
    isInit,
    data,
  }: {
    accountId: string;
    networkId: string;
    tokenAddress: string;
    isInit: boolean;
    data: IFetchTokenDetailItem;
  }) => void;
  batchUpdateTokenDetails: (
    details: {
      accountId: string;
      networkId: string;
      tokenAddress: string;
      isInit: boolean;
      data: IFetchTokenDetailItem;
    }[],
  ) => void;
  tokenAccountMap: Record<string, string>;
  setTokenAccountMap: React.Dispatch<
    React.SetStateAction<Record<string, string>>
  >;
  // How many times a fresh balance was asked for, per account and network.
  // A header reads its balance again when its own count moves, and the
  // Overview when the count of any member does.
  balanceRefreshSeq: Record<string, number>;
  requestBalanceRefresh: (params: {
    accountId: string;
    networkId: string;
  }) => void;
  // Reads a token's details and stores them in `tokenDetails`. The header and
  // the Overview read the same tokens, so a response that a later-started read
  // has already been stored over is dropped and reported as `isStale`.
  readTokenDetails: (params: {
    accountId: string;
    networkId: string;
    tokenAddress: string;
  }) => Promise<{ data?: IFetchTokenDetailItem; isStale?: boolean }>;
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
  readTokenDetails: async () => ({}),
});

export const useTokenDetailsContext = () => useContext(TokenDetailsContext);
