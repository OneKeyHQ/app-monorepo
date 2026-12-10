import type { IDateRange } from '@onekeyhq/components';

// Named after the history row titles, so a row is found by what it says.
export type IHistoryFilterCategory =
  | 'all'
  | 'receive'
  | 'send'
  | 'swap'
  | 'approve'
  | 'other';

export type IHistoryFilterConditions = {
  category: IHistoryFilterCategory;
  tokenKey: string | undefined;
  // The picked token's name, for the chip when the token drops out of the
  // menu (for example once risky tokens are hidden) while still filtering.
  tokenSymbol?: string;
  range: IDateRange | undefined;
  search: string;
};

export type IHistoryFilterToken = {
  key: string;
  networkId: string;
  // '' is the network's native coin, the value the token page sends too.
  tokenIdOnNetwork: string;
  symbol: string;
  icon: string;
  networkLogoURI?: string;
  networkName?: string;
  count: number;
  // Fiat moved in the loaded rows; for a held token with no loaded rows, its
  // balance in fiat.
  value: number;
};

export type IHistoryFilterDerived = {
  tokens: IHistoryFilterToken[];
};

export type IHistoryFilterNetworkInfo = Map<
  string,
  { name: string; logoURI: string }
>;
