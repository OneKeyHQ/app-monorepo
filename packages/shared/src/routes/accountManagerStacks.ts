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
import type {
  IKeylessMigrationMissingAddressesSummary,
  IMigrationExecutionRequest,
} from '@onekeyhq/shared/types/keylessMigration';

export enum EAccountManagerStacksRoutes {
  AccountSelectorStack = 'AccountSelectorStack',
  ExportPrivateKeysPage = 'ExportPrivateKeysPage',
  BatchCreateAccountForm = 'BatchCreateAccountForm',
  BatchCreateAccountPreview = 'BatchCreateAccountPreview',
  HardwareHomeScreenModal = 'HardwareHomeScreenModal',
  PageResolveSameWallets = 'PageResolveSameWallets',
  BotWalletManager = 'BotWalletManager',
  PrivacyNetworks = 'PrivacyNetworks',
  KeylessMigrationSourceAccounts = 'KeylessMigrationSourceAccounts',
  KeylessMigrationTargetSetup = 'KeylessMigrationTargetSetup',
  KeylessMigrationTargetAccount = 'KeylessMigrationTargetAccount',
  KeylessMigrationNetworks = 'KeylessMigrationNetworks',
  KeylessMigrationAddressSetup = 'KeylessMigrationAddressSetup',
  KeylessMigrationScanning = 'KeylessMigrationScanning',
  KeylessMigrationPreview = 'KeylessMigrationPreview',
  KeylessMigrationPreTransfer = 'KeylessMigrationPreTransfer',
  KeylessMigrationProgress = 'KeylessMigrationProgress',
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
  [EAccountManagerStacksRoutes.KeylessMigrationSourceAccounts]: {
    sourceWalletId: string;
    selectedWalletId?: string | null;
    selectedAccountIdsByWallet?: Record<string, string | null>;
  };
  [EAccountManagerStacksRoutes.KeylessMigrationTargetSetup]: {
    sourceWalletId: string;
    sourceIndexedAccountIds?: string[];
  };
  [EAccountManagerStacksRoutes.KeylessMigrationTargetAccount]: {
    sourceWalletId: string;
    sourceIndexedAccountIds?: string[];
    targetWalletId: string;
    targetWalletName?: string;
  };
  [EAccountManagerStacksRoutes.KeylessMigrationNetworks]: {
    sourceWalletId: string;
    sourceIndexedAccountIds?: string[];
    targetWalletId: string;
    targetIndexedAccountId?: string;
    targetWalletName?: string;
  };
  [EAccountManagerStacksRoutes.KeylessMigrationAddressSetup]: {
    sourceWalletId: string;
    sourceIndexedAccountIds?: string[];
    networkIds: string[];
    targetWalletId: string;
    targetIndexedAccountId?: string;
    initialMissingSummary?: IKeylessMigrationMissingAddressesSummary;
  };
  [EAccountManagerStacksRoutes.KeylessMigrationScanning]: {
    sourceWalletId: string;
    sourceIndexedAccountIds?: string[];
    networkIds: string[];
    fullNetworkIds?: string[];
    scanRemainingOnly?: boolean;
    targetWalletId: string;
    targetIndexedAccountId?: string;
    skipAutoCreateMissingAccounts?: boolean;
    mergeWithPreviousScan?: boolean;
    excludedItemIds?: string[];
  };
  [EAccountManagerStacksRoutes.KeylessMigrationPreview]: {
    nativeConfirmation?: IMigrationExecutionRequest['nativeConfirmation'];
    sourceWalletId: string;
    sourceIndexedAccountIds?: string[];
    networkIds?: string[];
    targetWalletId: string;
    targetIndexedAccountId?: string;
    planId: string;
    remainingNetworkIds?: string[];
    hasFailedScans?: boolean;
  };
  [EAccountManagerStacksRoutes.KeylessMigrationPreTransfer]: {
    nativeConfirmation?: IMigrationExecutionRequest['nativeConfirmation'];
    planId: string;
    afterSimulation?: { includeNativeGasSweep: boolean };
    retryAfterFeeChange?: boolean;
    sourceWalletId: string;
    sourceIndexedAccountIds?: string[];
    networkIds?: string[];
    targetWalletId: string;
    targetIndexedAccountId?: string;
    remainingNetworkIds?: string[];
    acknowledgedSkippedUnsupportedCount?: number;
    acknowledgedSkippedInsufficientGasCount?: number;
  };
  [EAccountManagerStacksRoutes.KeylessMigrationProgress]: {
    planId: string;
    signOnly: boolean;
    sourceWalletId: string;
    sourceIndexedAccountIds?: string[];
    networkIds?: string[];
    targetWalletId: string;
    targetIndexedAccountId?: string;
    includeNativeGasSweep: boolean;
    remainingNetworkIds?: string[];
  };
};
