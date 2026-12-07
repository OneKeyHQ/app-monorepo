import type { IServerNetwork } from '@onekeyhq/shared/types';

export type ILocalSecretEnvelopeSelfTestKind =
  | 'debug'
  | 'restore'
  | 'diagnostic';

export enum EModalSettingRoutes {
  SettingListModal = 'SettingListModal',
  SettingListSubModal = 'SettingListSubModal',
  SettingCurrencyModal = 'SettingCurrencyModal',
  SettingClearAppCache = 'SettingClearAppCache',
  SettingAccountDerivationModal = 'SettingAccountDerivationModal',
  SettingSpendUTXOModal = 'SettingSpendUTXOModal',
  SettingCustomRPC = 'SettingCustomRPC',
  SettingCustomTransaction = 'SettingCustomTransaction',
  SettingChainListSearch = 'SettingChainListSearch',
  SettingCustomNetwork = 'SettingCustomNetwork',
  SettingAppAutoLockModal = 'SettingAppAutoLockModal',
  SettingProtectModal = 'SettingProtectModal',
  SettingTravelModeModal = 'SettingTravelModeModal',
  SettingReceiveRiskSupportedAssets = 'SettingReceiveRiskSupportedAssets',
  SettingSignatureRecordModal = 'SettingSignatureRecordModal',
  SettingDAppConnectionList = 'SettingDAppConnectionList',
  SettingDevFirmwareUpdateModal = 'SettingDevFirmwareUpdateModal',
  SettingDevPro2FirmwareUpdateModal = 'SettingDevPro2FirmwareUpdateModal',
  SettingDevAppUpdateModal = 'SettingDevAppUpdateModal',
  SettingDevV4MigrationModal = 'SettingDevV4MigrationModal',
  SettingDevUnitTestsModal = 'SettingDevUnitTestsModal',
  SettingDevSesHardenRuntimeCheckModal = 'SettingDevSesHardenRuntimeCheckModal',
  SettingDevDesktopApiProxyTestModal = 'SettingDevDesktopApiProxyTestModal',
  SettingDevSniRequestQa = 'SettingDevSniRequestQa',
  SettingDevPerpGalleryModal = 'SettingDevPerpGalleryModal',
  SettingDevCryptoGalleryModal = 'SettingDevCryptoGalleryModal',
  SettingDevHardwarePathTestModal = 'SettingDevHardwarePathTestModal',
  SettingDevCloudBackupGalleryModal = 'SettingDevCloudBackupGalleryModal',
  SettingDevAuthGalleryModal = 'SettingDevAuthGalleryModal',
  SettingDevKeylessWalletGallery = 'SettingDevKeylessWalletGallery',
  SettingDevStorageGalleryModal = 'SettingDevStorageGalleryModal',
  SettingDevLocalSecretEnvelopeSelfTestModal = 'SettingDevLocalSecretEnvelopeSelfTestModal',
  SettingExportCustomNetworkConfig = 'SettingExportCustomNetworkConfig',
  SettingNotifications = 'SettingNotifications',
  SettingOfficialChannels = 'SettingOfficialChannels',
  SettingManageAccountActivity = 'SettingManageAccountActivity',
  SettingNotificationsMarketUpdates = 'SettingNotificationsMarketUpdates',
  SettingAlignPrimaryAccount = 'SettingAlignPrimaryAccount',
  SettingFloatingIconModal = 'SettingFloatingIconModal',
  SettingPrivacy = 'SettingPrivacy',
  SettingPrivacyNetwork = 'SettingPrivacyNetwork',
  SettingDevZcashRuntimeModal = 'SettingDevZcashRuntimeModal',
  // Dev JS Bundle Manager
  SettingDevBundleManagerModal = 'SettingDevBundleManagerModal',
  SettingDevBundleVersionList = 'SettingDevBundleVersionList',
  SettingDevBundleList = 'SettingDevBundleList',
  SettingDevLocalBundleList = 'SettingDevLocalBundleList',
  SettingDevBundleUpdateStatusModal = 'SettingDevBundleUpdateStatusModal',
  SettingDevSplitBundleTestModal = 'SettingDevSplitBundleTestModal',
  SettingDevDrawingOrderStressModal = 'SettingDevDrawingOrderStressModal',
  SettingDevLargeWalletDataCreation = 'SettingDevLargeWalletDataCreation',
  // OneKey ID sub-pages
  SettingOneKeyIdPersonalInfo = 'SettingOneKeyIdPersonalInfo',
  SettingOneKeyIdSignInSecurity = 'SettingOneKeyIdSignInSecurity',
  SettingOneKeyIdKeylessWallet = 'SettingOneKeyIdKeylessWallet',
}

export enum ESettingsTabNames {
  OneKeyID = 'OneKeyID',
  Backup = 'Backup',
  Preferences = 'Preferences',
  AppData = 'AppData',
  Wallet = 'Wallet',
  Security = 'Security',
  Network = 'Network',
  // Desktop-only link tabs derived from promoted setting items.
  Notifications = 'Notifications',
  Connections = 'Connections',
  About = 'About',
  Search = 'Search',
  Dev = 'Dev',
}

export type IModalSettingParamList = {
  [EModalSettingRoutes.SettingListModal]:
    | {
        flag?: string;
        /** Nested tab-navigator target (tab-navigator layouts only). */
        screen?: ESettingsTabNames;
      }
    | undefined;
  [EModalSettingRoutes.SettingListSubModal]:
    | {
        name: ESettingsTabNames | string;
        title?: string;
      }
    | undefined;
  [EModalSettingRoutes.SettingCurrencyModal]: undefined;
  [EModalSettingRoutes.SettingClearAppCache]: undefined;
  [EModalSettingRoutes.SettingAccountDerivationModal]: undefined;
  [EModalSettingRoutes.SettingSpendUTXOModal]: undefined;
  // networkId: scope the list to one chain and skip the chain picker.
  [EModalSettingRoutes.SettingCustomRPC]: { networkId?: string } | undefined;
  [EModalSettingRoutes.SettingChainListSearch]: undefined;
  [EModalSettingRoutes.SettingCustomNetwork]:
    | {
        state?: 'add' | 'edit';
        networkId?: string;
        networkName?: string;
        rpcUrl?: string;
        chainId?: number;
        symbol?: string;
        blockExplorerUrl?: string;
        onSuccess?: (network: IServerNetwork) => void;
        onDeleteSuccess?: () => void;
      }
    | undefined;
  [EModalSettingRoutes.SettingCustomTransaction]: undefined;
  [EModalSettingRoutes.SettingAppAutoLockModal]: undefined;
  [EModalSettingRoutes.SettingProtectModal]: undefined;
  [EModalSettingRoutes.SettingTravelModeModal]: { admissionId: string };
  [EModalSettingRoutes.SettingReceiveRiskSupportedAssets]: undefined;
  [EModalSettingRoutes.SettingSignatureRecordModal]: undefined;
  [EModalSettingRoutes.SettingDAppConnectionList]: undefined;
  [EModalSettingRoutes.SettingDevFirmwareUpdateModal]: undefined;
  [EModalSettingRoutes.SettingDevPro2FirmwareUpdateModal]: undefined;
  [EModalSettingRoutes.SettingDevAppUpdateModal]: undefined;
  [EModalSettingRoutes.SettingDevV4MigrationModal]: undefined;
  [EModalSettingRoutes.SettingDevUnitTestsModal]: undefined;
  [EModalSettingRoutes.SettingDevSesHardenRuntimeCheckModal]: undefined;
  [EModalSettingRoutes.SettingDevDesktopApiProxyTestModal]: undefined;
  [EModalSettingRoutes.SettingDevSniRequestQa]: undefined;
  [EModalSettingRoutes.SettingDevPerpGalleryModal]: undefined;
  [EModalSettingRoutes.SettingDevCryptoGalleryModal]: undefined;
  [EModalSettingRoutes.SettingDevHardwarePathTestModal]: undefined;
  [EModalSettingRoutes.SettingDevCloudBackupGalleryModal]: undefined;
  [EModalSettingRoutes.SettingDevAuthGalleryModal]: undefined;
  [EModalSettingRoutes.SettingDevStorageGalleryModal]: undefined;
  [EModalSettingRoutes.SettingDevLocalSecretEnvelopeSelfTestModal]: {
    testKind: ILocalSecretEnvelopeSelfTestKind;
  };
  [EModalSettingRoutes.SettingExportCustomNetworkConfig]: undefined;
  [EModalSettingRoutes.SettingNotifications]: undefined;
  [EModalSettingRoutes.SettingOfficialChannels]: undefined;
  [EModalSettingRoutes.SettingManageAccountActivity]: undefined;
  [EModalSettingRoutes.SettingNotificationsMarketUpdates]: undefined;
  [EModalSettingRoutes.SettingAlignPrimaryAccount]: undefined;
  [EModalSettingRoutes.SettingFloatingIconModal]: undefined;
  [EModalSettingRoutes.SettingPrivacy]: undefined;
  [EModalSettingRoutes.SettingPrivacyNetwork]:
    | {
        networkId?: string;
        walletId?: string;
        accountId?: string;
        enableSync?: boolean;
      }
    | undefined;
  [EModalSettingRoutes.SettingDevZcashRuntimeModal]: undefined;
  // Dev JS Bundle Manager
  [EModalSettingRoutes.SettingDevBundleManagerModal]: undefined;
  [EModalSettingRoutes.SettingDevBundleVersionList]: undefined;
  [EModalSettingRoutes.SettingDevBundleList]: { version: string };
  [EModalSettingRoutes.SettingDevLocalBundleList]: undefined;
  [EModalSettingRoutes.SettingDevBundleUpdateStatusModal]: undefined;
  [EModalSettingRoutes.SettingDevSplitBundleTestModal]: undefined;
  [EModalSettingRoutes.SettingDevDrawingOrderStressModal]: undefined;
  [EModalSettingRoutes.SettingDevLargeWalletDataCreation]: undefined;
  // OneKey ID sub-pages
  [EModalSettingRoutes.SettingOneKeyIdPersonalInfo]: undefined;
  [EModalSettingRoutes.SettingOneKeyIdSignInSecurity]: undefined;
  [EModalSettingRoutes.SettingOneKeyIdKeylessWallet]: undefined;
};
