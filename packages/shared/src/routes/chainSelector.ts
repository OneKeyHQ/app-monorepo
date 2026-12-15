// oxlint-disable-next-line no-restricted-imports -- legacy upward import; do not add new @onekeyhq/kit imports
import type {
  IAccountSelectorAvailableNetworks,
  IAccountSelectorRouteParams,
} from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import type { IServerNetwork } from '@onekeyhq/shared/types';

import type { ITokenSelectorParamList } from './assetSelector';

export enum EChainSelectorPages {
  AccountChainSelector = 'AccountChainSelector',
  ChainSelector = 'ChainSelector',
  AddCustomNetwork = 'AddCustomNetwork',
  ChainListSearch = 'ChainListSearch',
  AllNetworksManager = 'AllNetworksManager',
  MultiNetworkSelector = 'MultiNetworkSelector',
  TokenSelector = 'TokenSelector',
  UnifiedNetworkSelector = 'UnifiedNetworkSelector',
}
export type IAccountChainSelectorRouteParams = IAccountSelectorRouteParams &
  IAccountSelectorAvailableNetworks & {
    editable?: boolean;
    recentNetworksEnabled?: boolean;
    recordNetworkHistoryEnabled?: boolean;
  };

export type IUnifiedNetworkSelectorRouteParams = IAccountSelectorRouteParams &
  IAccountSelectorAvailableNetworks & {
    editable?: boolean;
    recordNetworkHistoryEnabled?: boolean;
    // From AllNetworksManager
    onNetworksChanged?: () => Promise<void>;
    // New
    defaultTab?: 'portfolio' | 'network';
  };

export type IChainSelectorParams = {
  defaultNetworkId?: string;
  networkIds?: string[];
  title?: string;
  onSelect?: (network: IServerNetwork) => void;
  disableNetworkIds?: string[];
  grouped?: boolean;
  excludeAllNetworkItem?: boolean;
  closeAfterSelect?: boolean;
  showNetworkValues?: boolean;
  hideLowValueNetworkValue?: boolean;
  indexedAccountId?: string;
  accountId?: string;
  // Per-network values the caller already holds (e.g. Dust sweep's balances),
  // shown and sorted like account values without reading the account cache.
  networkValues?: Record<string, string>;
  // Values the caller is still loading when the page opens; the page shows
  // them once this settles with them.
  networkValuesRequest?: Promise<Record<string, string> | undefined>;
  networkValueCurrency?: string;
  // Grouped list only: lift valued networks into a top "Networks with assets"
  // section like the wallet network selector, instead of A-Z only. Rows in
  // the A-Z sections keep the order of `networkIds`.
  groupByNetworkValue?: boolean;
  recentNetworksEnabled?: boolean;
  // Grouped list only: mark the current network with a row background, like
  // the wallet network selector, instead of a check mark.
  highlightSelected?: boolean;
  // Grouped list only: listed first with a badge (Swap's same-chain network)
  // and left out of the sections below. It stays listed even when it is in
  // `disableNetworkIds`; set `disabled` to dim its row.
  featuredNetwork?: {
    networkId: string;
    badgeText: string;
    disabled?: boolean;
  };
};

export type IMultiNetworkSelectorAlert = {
  title: string;
};

export type IMultiNetworkSelectorRouteParams = {
  title?: string;
  searchPlaceholder?: string;
  selectAllLabel?: string;
  cancelButtonText?: string;
  confirmButtonText?: string;
  emptyText?: string;
  networkIds: string[];
  selectedNetworkIds: string[];
  networkSubtitleMap?: Record<string, string | undefined>;
  topAlert?: IMultiNetworkSelectorAlert;
  onSelectedNetworkIdsChange?: (networkIds: string[]) => void;
};

export type IChainSelectorParamList = {
  [EChainSelectorPages.TokenSelector]: ITokenSelectorParamList;
  [EChainSelectorPages.AccountChainSelector]: IAccountChainSelectorRouteParams;
  [EChainSelectorPages.ChainSelector]?: IChainSelectorParams;
  [EChainSelectorPages.MultiNetworkSelector]: IMultiNetworkSelectorRouteParams;
  [EChainSelectorPages.UnifiedNetworkSelector]: IUnifiedNetworkSelectorRouteParams;
  [EChainSelectorPages.ChainListSearch]: {
    onSuccess?: (network: IServerNetwork) => void;
  };
  [EChainSelectorPages.AddCustomNetwork]: {
    state: 'add' | 'edit';
    networkId?: string;
    networkName?: string;
    rpcUrl?: string;
    chainId?: number;
    symbol?: string;
    blockExplorerUrl?: string;
    onSuccess?: (network: IServerNetwork) => void;
    onDeleteSuccess?: () => void;
  };
  [EChainSelectorPages.AllNetworksManager]: {
    walletId: string;
    accountId?: string;
    indexedAccountId?: string;
    onNetworksChanged?: () => Promise<void>;
  };
};
