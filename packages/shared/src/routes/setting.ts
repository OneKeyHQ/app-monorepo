import type { IServerNetwork } from '@onekeyhq/shared/types';

import type { EModalAddressBookRoutes } from './addressBook';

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
  SettingAlignPrimaryAccount = 'SettingAlignPrimaryAccount',
  SettingFloatingIconModal = 'SettingFloatingIconModal',
  SettingPrivacy = 'SettingPrivacy',
  SettingPrivacyNetwork = 'SettingPrivacyNetwork',
  SettingPQDemoModal = 'SettingPQDemoModal',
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

/**
 * A page the Settings modal hosts that can be opened directly. The address
 * book list is hosted there too, but only as a page reached from Settings.
 */
export type ISettingsPageRoute =
  | EModalSettingRoutes
  | EModalAddressBookRoutes.ListItemModal;

/** A page to open inside a settings tab's own stack. */
export type ISettingsTabPage = {
  screen: ISettingsPageRoute;
  /** `false` keeps the tab's root page under it. */
  initial?: boolean;
};

export type IModalSettingParamList = {
  [EModalSettingRoutes.SettingListModal]:
    | {
        flag?: string;
        /** Nested tab-navigator target (tab-navigator layouts only). */
        screen?: ESettingsTabNames;
        /** Page to open inside that tab (tab-navigator layouts only). */
        params?: ISettingsTabPage;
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
  [EModalSettingRoutes.SettingPQDemoModal]: undefined;
};
