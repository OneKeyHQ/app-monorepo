import type { IModalFlowNavigatorConfig } from '@onekeyhq/components/src/layouts/Navigation/Navigator';
import { LazyLoadPage } from '@onekeyhq/kit/src/components/LazyLoadPage';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type {
  EModalAddressBookRoutes,
  IModalAddressBookParamList,
  IModalSettingParamList,
} from '@onekeyhq/shared/src/routes';
import { EModalSettingRoutes } from '@onekeyhq/shared/src/routes';

import { ModalAddressBookRouter } from '../../AddressBook/router';

const SettingAccountDerivationModal = LazyLoadPage(
  () => import('@onekeyhq/kit/src/views/Setting/pages/AccountDerivation'),
);

const SettingAppAutoLockModal = LazyLoadPage(
  () => import('@onekeyhq/kit/src/views/Setting/pages/AppAutoLock'),
);

const SettingCurrencyModal = LazyLoadPage(
  () => import('@onekeyhq/kit/src/views/Setting/pages/Currency'),
);
const SettingClearAppCacheModal = LazyLoadPage(
  () => import('@onekeyhq/kit/src/views/Setting/pages/ClearAppCache'),
);
const SettingProtectionModal = LazyLoadPage(
  () => import('@onekeyhq/kit/src/views/Setting/pages/Protection'),
);
const SettingTravelModeModal = LazyLoadPage(
  () => import('@onekeyhq/kit/src/views/Setting/pages/TravelMode'),
);
const SettingReceiveRiskSupportedAssetsModal = LazyLoadPage(
  () =>
    import('@onekeyhq/kit/src/views/Setting/pages/Protection/ReceiveRiskSupportedAssets'),
);
const SettingSpendUTXOModal = LazyLoadPage(
  () => import('@onekeyhq/kit/src/views/Setting/pages/SpendUTXO'),
);
const SettingCustomRPCModal = LazyLoadPage(
  () => import('@onekeyhq/kit/src/views/Setting/pages/CustomRPC'),
);
const SettingChainListSearch = LazyLoadPage(
  () => import('@onekeyhq/kit/src/views/ChainSelector/pages/ChainListSearch'),
);
const SettingCustomNetworkModal = LazyLoadPage(
  () => import('@onekeyhq/kit/src/views/Setting/pages/CustomNetwork'),
);

const SettingSignatureRecordModal = LazyLoadPage(
  () => import('@onekeyhq/kit/src/views/Setting/pages/SignatureRecord'),
);

const SettingDAppConnectionListModal = LazyLoadPage(
  () => import('@onekeyhq/kit/src/views/DAppConnection/pages/ConnectionList'),
);

const FloatingIconModal = LazyLoadPage(
  () => import('@onekeyhq/kit/src/views/Setting/pages/FloatingIcon'),
);

const PrivacySettings = LazyLoadPage(() => import('../pages/Privacy'));
const PrivacyNetworkSettings = LazyLoadPage(
  () => import('../pages/PrivacyNetwork'),
);

const DevZcashRuntime = LazyLoadPage(
  () =>
    import('@onekeyhq/kit/src/views/Developer/pages/Gallery/Components/stories/ZcashWasmGallery'),
);

const FirmwareUpdateDevSettings = LazyLoadPage(
  () =>
    import('@onekeyhq/kit/src/views/Setting/pages/FirmwareUpdateDevSettings'),
);
const FirmwareUpdatePro2DevSettings = LazyLoadPage(async () => {
  const { PageFirmwareUpdatePro2DevSettings } =
    await import('@onekeyhq/kit/src/views/Setting/pages/FirmwareUpdateDevSettings');
  return { default: PageFirmwareUpdatePro2DevSettings };
});
const V4MigrationDevSettings = LazyLoadPage(
  () => import('@onekeyhq/kit/src/views/Setting/pages/V4MigrationDevSettings'),
);

const PageDevUnitTests = LazyLoadPage(
  () =>
    import('@onekeyhq/kit/src/views/Setting/pages/DevUnitTests/PageDevUnitTests'),
);

const DevSesHardenRuntimeCheck = LazyLoadPage(
  () =>
    import('@onekeyhq/kit/src/views/Setting/pages/DevSesHardenRuntimeCheck'),
);

const DesktopApiProxyTestDevSettings = LazyLoadPage(
  () =>
    import('@onekeyhq/kit/src/views/Setting/pages/Tab/DevSettingsSection/DesktopApiProxyTestDevSettings'),
);

const SniRequestQa = LazyLoadPage(
  () =>
    import('@onekeyhq/kit/src/views/Setting/pages/Tab/DevSettingsSection/SniRequestQa'),
);

const PerpGallery = LazyLoadPage(
  () =>
    import('@onekeyhq/kit/src/views/Developer/pages/Gallery/Components/stories/PerpGallery'),
);

const CryptoGallery = LazyLoadPage(
  () =>
    import('@onekeyhq/kit/src/views/Developer/pages/Gallery/Components/stories/CryptoGallery'),
);

const HardwareDerivationPathTest = LazyLoadPage(
  () =>
    import('@onekeyhq/kit/src/views/Developer/pages/Gallery/Components/stories/HardwareDerivationPathTest'),
);

const CloudBackupGallery = LazyLoadPage(
  () =>
    import('@onekeyhq/kit/src/views/Developer/pages/Gallery/Components/stories/CloudBackupGallery'),
);

const AuthGallery = LazyLoadPage(
  () =>
    import('@onekeyhq/kit/src/views/Developer/pages/Gallery/Components/stories/AuthGallery'),
);

const KeylessWalletGallery = LazyLoadPage(
  () =>
    import('@onekeyhq/kit/src/views/Developer/pages/Gallery/Components/stories/KeylessWalletGallery'),
);

const StorageGallery = LazyLoadPage(
  () =>
    import('@onekeyhq/kit/src/views/Developer/pages/Gallery/Components/stories/StorageGallery'),
);

const LocalSecretEnvelopeSelfTest = LazyLoadPage(
  () =>
    import('@onekeyhq/kit/src/views/Setting/pages/LocalSecretEnvelopeSelfTest'),
);

const ExportCustomNetworkConfig = LazyLoadPage(
  () =>
    import('@onekeyhq/kit/src/views/Setting/pages/ExportCustomNetworkConfig'),
);

const NotificationsSettings = LazyLoadPage(
  () =>
    import('@onekeyhq/kit/src/views/Setting/pages/Notifications/NotificationsSettings'),
);

const OfficialChannels = LazyLoadPage(
  () =>
    import(
      /* webpackChunkName: "settings-sub-pages" */ '@onekeyhq/kit/src/views/Setting/pages/OfficialChannels'
    ),
);

const ManageAccountActivity = LazyLoadPage(
  () =>
    import('@onekeyhq/kit/src/views/Setting/pages/Notifications/ManageAccountActivity'),
);

const NotificationMarketUpdatesSettings = LazyLoadPage(
  () =>
    import('@onekeyhq/kit/src/views/Setting/pages/Notifications/NotificationMarketUpdatesSettings'),
);

const AlignPrimaryAccountModal = LazyLoadPage(
  () => import('@onekeyhq/kit/src/views/Setting/pages/AlignPrimaryAccount'),
);

const CustomTransactionModal = LazyLoadPage(
  () => import('@onekeyhq/kit/src/views/Setting/pages/CustomTransaction'),
);

// OneKey ID sub-pages
const OneKeyIdPersonalInfoPage = LazyLoadPage(
  () =>
    import('@onekeyhq/kit/src/views/Setting/pages/OneKeyId/PersonalInfoPage'),
);

const OneKeyIdSignInSecurityPage = LazyLoadPage(
  () =>
    import('@onekeyhq/kit/src/views/Setting/pages/OneKeyId/SignInSecurityPage'),
);

const OneKeyIdKeylessWalletPage = LazyLoadPage(
  () =>
    import('@onekeyhq/kit/src/views/Setting/pages/OneKeyId/KeylessWalletPage'),
);

const DevAppUpdateModalSettingModal = LazyLoadPage(
  () =>
    import('@onekeyhq/kit/src/views/Setting/pages/DevAppUpdateModalSettingModal'),
);

const DevBundleManagerModal = LazyLoadPage(
  () => import('@onekeyhq/kit/src/views/Setting/pages/DevBundleManagerModal'),
);

const DevBundleVersionList = LazyLoadPage(
  () =>
    import('@onekeyhq/kit/src/views/Setting/pages/DevBundleSwitcher/VersionList'),
);

const DevBundleList = LazyLoadPage(
  () =>
    import('@onekeyhq/kit/src/views/Setting/pages/DevBundleSwitcher/BundleList'),
);

const DevLocalBundleList = LazyLoadPage(
  () =>
    import('@onekeyhq/kit/src/views/Setting/pages/DevBundleSwitcher/LocalBundleList'),
);

const DevBundleUpdateStatusModal = LazyLoadPage(
  () => import('@onekeyhq/kit/src/views/Setting/pages/DevBundleUpdateStatus'),
);

const DevSplitBundleTest = LazyLoadPage(
  () => import('@onekeyhq/kit/src/views/Setting/pages/DevSplitBundleTest'),
);

const DevDrawingOrderStress = LazyLoadPage(
  () => import('@onekeyhq/kit/src/views/Setting/pages/DevDrawingOrderStress'),
);

const DevLargeWalletDataCreation = LazyLoadPage(
  () =>
    import('@onekeyhq/kit/src/views/Setting/pages/DevLargeWalletDataCreation'),
);

export const BasicModalSettingStack: IModalFlowNavigatorConfig<
  EModalSettingRoutes | EModalAddressBookRoutes,
  IModalSettingParamList & IModalAddressBookParamList
>[] = [
  {
    name: EModalSettingRoutes.SettingCurrencyModal,
    component: SettingCurrencyModal,
  },
  {
    name: EModalSettingRoutes.SettingSpendUTXOModal,
    component: SettingSpendUTXOModal,
  },
  {
    name: EModalSettingRoutes.SettingAccountDerivationModal,
    component: SettingAccountDerivationModal,
  },
  {
    name: EModalSettingRoutes.SettingCustomRPC,
    component: SettingCustomRPCModal,
  },
  {
    name: EModalSettingRoutes.SettingChainListSearch,
    component: SettingChainListSearch,
  },
  {
    name: EModalSettingRoutes.SettingCustomNetwork,
    component: SettingCustomNetworkModal,
  },
  {
    name: EModalSettingRoutes.SettingAppAutoLockModal,
    component: SettingAppAutoLockModal,
  },
  {
    name: EModalSettingRoutes.SettingProtectModal,
    component: SettingProtectionModal,
    rewrite: '/protection',
  },
  {
    name: EModalSettingRoutes.SettingTravelModeModal,
    component: SettingTravelModeModal,
  },
  {
    name: EModalSettingRoutes.SettingReceiveRiskSupportedAssets,
    component: SettingReceiveRiskSupportedAssetsModal,
  },
  {
    name: EModalSettingRoutes.SettingClearAppCache,
    component: SettingClearAppCacheModal,
  },
  {
    name: EModalSettingRoutes.SettingSignatureRecordModal,
    component: SettingSignatureRecordModal,
  },
  {
    name: EModalSettingRoutes.SettingDAppConnectionList,
    component: SettingDAppConnectionListModal,
    rewrite: '/dapp-connections',
  },
  {
    name: EModalSettingRoutes.SettingDevFirmwareUpdateModal,
    component: FirmwareUpdateDevSettings,
  },
  {
    name: EModalSettingRoutes.SettingDevPro2FirmwareUpdateModal,
    component: FirmwareUpdatePro2DevSettings,
  },
  {
    name: EModalSettingRoutes.SettingDevAppUpdateModal,
    component: DevAppUpdateModalSettingModal,
  },
  {
    name: EModalSettingRoutes.SettingDevV4MigrationModal,
    component: V4MigrationDevSettings,
  },
  {
    name: EModalSettingRoutes.SettingDevUnitTestsModal,
    component: PageDevUnitTests,
  },
  {
    name: EModalSettingRoutes.SettingDevSesHardenRuntimeCheckModal,
    component: DevSesHardenRuntimeCheck,
  },
  {
    name: EModalSettingRoutes.SettingDevDesktopApiProxyTestModal,
    component: DesktopApiProxyTestDevSettings,
  },
  {
    name: EModalSettingRoutes.SettingDevSniRequestQa,
    component: SniRequestQa,
  },
  ...(process.env.NODE_ENV !== 'production' && platformEnv.isDev
    ? [
        {
          name: EModalSettingRoutes.SettingDevPerpGalleryModal,
          component: PerpGallery,
        },
        {
          name: EModalSettingRoutes.SettingDevCryptoGalleryModal,
          component: CryptoGallery,
        },
        {
          name: EModalSettingRoutes.SettingDevHardwarePathTestModal,
          component: HardwareDerivationPathTest,
        },
        {
          name: EModalSettingRoutes.SettingDevCloudBackupGalleryModal,
          component: CloudBackupGallery,
        },
        {
          name: EModalSettingRoutes.SettingDevAuthGalleryModal,
          component: AuthGallery,
        },
        {
          name: EModalSettingRoutes.SettingDevKeylessWalletGallery,
          component: KeylessWalletGallery,
        },
        {
          name: EModalSettingRoutes.SettingDevStorageGalleryModal,
          component: StorageGallery,
        },
      ]
    : []),
  {
    name: EModalSettingRoutes.SettingDevLocalSecretEnvelopeSelfTestModal,
    component: LocalSecretEnvelopeSelfTest,
  },
  {
    name: EModalSettingRoutes.SettingExportCustomNetworkConfig,
    component: ExportCustomNetworkConfig,
  },
  {
    name: EModalSettingRoutes.SettingNotifications,
    component: NotificationsSettings,
  },
  {
    name: EModalSettingRoutes.SettingOfficialChannels,
    component: OfficialChannels,
  },
  {
    name: EModalSettingRoutes.SettingManageAccountActivity,
    component: ManageAccountActivity,
  },
  {
    name: EModalSettingRoutes.SettingNotificationsMarketUpdates,
    component: NotificationMarketUpdatesSettings,
  },
  {
    name: EModalSettingRoutes.SettingAlignPrimaryAccount,
    component: AlignPrimaryAccountModal,
  },
  {
    name: EModalSettingRoutes.SettingCustomTransaction,
    component: CustomTransactionModal,
  },
  {
    name: EModalSettingRoutes.SettingFloatingIconModal,
    component: FloatingIconModal,
  },
  {
    name: EModalSettingRoutes.SettingPrivacy,
    component: PrivacySettings,
  },
  {
    name: EModalSettingRoutes.SettingPrivacyNetwork,
    component: PrivacyNetworkSettings,
  },
  {
    name: EModalSettingRoutes.SettingDevZcashRuntimeModal,
    component: DevZcashRuntime,
  },
  // OneKey ID sub-pages
  {
    name: EModalSettingRoutes.SettingOneKeyIdPersonalInfo,
    component: OneKeyIdPersonalInfoPage,
  },
  {
    name: EModalSettingRoutes.SettingOneKeyIdSignInSecurity,
    component: OneKeyIdSignInSecurityPage,
  },
  {
    name: EModalSettingRoutes.SettingOneKeyIdKeylessWallet,
    component: OneKeyIdKeylessWalletPage,
  },
  {
    name: EModalSettingRoutes.SettingDevBundleManagerModal,
    component: DevBundleManagerModal,
  },
  {
    name: EModalSettingRoutes.SettingDevBundleVersionList,
    component: DevBundleVersionList,
  },
  {
    name: EModalSettingRoutes.SettingDevBundleList,
    component: DevBundleList,
  },
  {
    name: EModalSettingRoutes.SettingDevLocalBundleList,
    component: DevLocalBundleList,
  },
  {
    name: EModalSettingRoutes.SettingDevBundleUpdateStatusModal,
    component: DevBundleUpdateStatusModal,
  },
  {
    name: EModalSettingRoutes.SettingDevSplitBundleTestModal,
    component: DevSplitBundleTest,
  },
  {
    name: EModalSettingRoutes.SettingDevDrawingOrderStressModal,
    component: DevDrawingOrderStress,
  },
  {
    name: EModalSettingRoutes.SettingDevLargeWalletDataCreation,
    component: DevLargeWalletDataCreation,
  },
  ...(ModalAddressBookRouter as IModalFlowNavigatorConfig<
    EModalSettingRoutes | EModalAddressBookRoutes,
    IModalSettingParamList & IModalAddressBookParamList
  >[]),
];
