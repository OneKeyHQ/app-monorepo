import type { IExportKeyType } from '@onekeyhq/core/src/types';
// oxlint-disable-next-line no-restricted-imports -- legacy upward import; do not add new @onekeyhq/kit imports
import type { IAccountSelectorRouteParams } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import type {
  IDBAccount,
  IDBDevice,
  IDBIndexedAccount,
  IDBWallet,
} from '@onekeyhq/kit-bg/src/dbs/local/types';
import type { IAccountDeriveTypes } from '@onekeyhq/kit-bg/src/vaults/types';

export enum EAccountManagerStacksRoutes {
  AccountSelectorStack = 'AccountSelectorStack',
  ExportPrivateKeysPage = 'ExportPrivateKeysPage',
  BatchCreateAccountForm = 'BatchCreateAccountForm',
  BatchCreateAccountPreview = 'BatchCreateAccountPreview',
  HardwareHomeScreenModal = 'HardwareHomeScreenModal',
  HardwareThemeDemoModal = 'HardwareThemeDemoModal',
  PageResolveSameWallets = 'PageResolveSameWallets',
  BotWalletManager = 'BotWalletManager',
  PrivacyNetworks = 'PrivacyNetworks',
}

export type IAccountSelectorRouteParamsExtraConfig = {
  linkNetwork?: boolean; // if true, the account selector will link the network of the selected account
  linkNetworkId?: string;
  linkNetworkDeriveType?: IAccountDeriveTypes;
  editable?: boolean;
  hideNonBackedUpWallet?: boolean;
  keepAllOtherAccounts?: boolean;
  allowSelectEmptyAccount?: boolean;
  hideAddress?: boolean;
  // Opened from a window (Earn's), it dims that window as a window over a page
  // does, instead of shrinking it back behind itself
  dimWindowUnder?: boolean;
};

export type IExportAccountSecretKeysRouteParams = {
  indexedAccount?: IDBIndexedAccount;
  account?: IDBAccount;
  accountName?: string;
  title?: string;
  exportType: IExportKeyType;
};
export type IAccountManagerStacksParamList = {
  [EAccountManagerStacksRoutes.AccountSelectorStack]: IAccountSelectorRouteParams &
    IAccountSelectorRouteParamsExtraConfig;
  [EAccountManagerStacksRoutes.ExportPrivateKeysPage]: IExportAccountSecretKeysRouteParams;
  [EAccountManagerStacksRoutes.BatchCreateAccountForm]: {
    walletId: string;
    networkId: string | undefined;
  };
  [EAccountManagerStacksRoutes.BatchCreateAccountPreview]: {
    walletId: string;
    networkId: string;
    from: string;
    count: string;
  };
  [EAccountManagerStacksRoutes.HardwareThemeDemoModal]:
    | {
        device?: IDBDevice;
      }
    | undefined;
  [EAccountManagerStacksRoutes.HardwareHomeScreenModal]: {
    device: IDBDevice;
  };
  [EAccountManagerStacksRoutes.PageResolveSameWallets]: {
    sameWallets: {
      walletHash: string;
      wallets: IDBWallet[];
    }[];
  };
  [EAccountManagerStacksRoutes.BotWalletManager]: {
    parentKeylessWalletId: string;
  };
  [EAccountManagerStacksRoutes.PrivacyNetworks]: {
    walletId: string;
    // Set when opened from one chain's token page: show only that chain.
    networkId?: string;
  };
};
