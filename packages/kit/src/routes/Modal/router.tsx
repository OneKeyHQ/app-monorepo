import type { IModalRootNavigatorConfig } from '@onekeyhq/components/src/layouts/Navigation/Navigator';
import { ModalSettingStack } from '@onekeyhq/kit/src/views/Setting/router';
import {
  isOnBoardingOpenAtom,
  v4migrationAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalRoutes, EOnboardingV2Routes } from '@onekeyhq/shared/src/routes';
import { EFullScreenPushRoutes } from '@onekeyhq/shared/src/routes/fullScreenPush';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';
import { keylessOnboardingCache } from '../../components/KeylessWallet/useKeylessWallet';
import { AccountManagerStacks } from '../../views/AccountManagerStacks/router';
import { ActionCenterRouter } from '../../views/ActionCenter/router';
import { ModalAddressBookRouter } from '../../views/AddressBook/router';
import { AddressRiskCheckModalRouter } from '../../views/AddressRiskCheck/router';
import { ModalApprovalManagementStack } from '../../views/ApprovalManagement/router';
import { AppUpdateRouter } from '../../views/AppUpdate/router';
import { AssetSelectorRouter } from '../../views/AssetSelector/router';
import { BulkCopyAddressesModalRouter } from '../../views/BulkCopyAddresses/router';
import { BulkExportHistoryModalRouter } from '../../views/BulkExportHistory/router';
import { BulkSendModalRouter } from '../../views/BulkSend/router';
import { ChainSelectorRouter } from '../../views/ChainSelector/router';
import { CloudBackupPages } from '../../views/CloudBackup/router';
import { DAppConnectionRouter } from '../../views/DAppConnection/router';
import { DeviceManagementStacks } from '../../views/DeviceManagement/router';
import { ModalDiscoveryStack } from '../../views/Discovery/router';
import { ModalFiatCryptoRouter } from '../../views/FiatCrypto/router';
import { ModalFirmwareUpdateStack } from '../../views/FirmwareUpdate/router';
import { IntercomRouter } from '../../views/Intercom/router';
import { KeyTagModalRouter } from '../../views/KeyTag/router';
import { LiteCardPages } from '../../views/LiteCard/router';
import { ManualBackupRouter } from '../../views/ManualBackup/router';
import { ModalMarketStack } from '../../views/Market/router';
import { NetworkDoctorModalRouter } from '../../views/NetworkDoctor/router';
import { ModalNotificationsRouter } from '../../views/Notifications/router';
import { OnboardingRouter } from '../../views/Onboarding/router';
import { OnboardingRouterV2 } from '../../views/Onboardingv2/router';
import { ModalPerpStack } from '../../views/Perp/router';
import { PrimeGiftRouter, PrimeRouter } from '../../views/Prime/router';
import { ModalReceiveStack } from '../../views/Receive/router';
import { ReferFriendsRouter } from '../../views/ReferFriends/router';
import { ScanQrCodeModalRouter } from '../../views/ScanQrCode/router';
import { ModalSendStack } from '../../views/Send/router';
import { ShortcutsModalRouter } from '../../views/Shortcuts/router';
import { ModalSignAndVerifyRouter } from '../../views/SignAndVerifyMessage/router';
import { ModalSignatureConfirmStack } from '../../views/SignatureConfirm/router';
import { StakingModalRouter } from '../../views/Staking/router';
import { ModalSwapStack } from '../../views/Swap/router';
import { TestModalRouter } from '../../views/TestModal/router';
import { UniversalSearchRouter } from '../../views/UniversalSearch/router';
import { WalletAddressModalRouter } from '../../views/WalletAddress/router';
import { WalletConnectPayModalRouter } from '../../views/WalletConnectPay/router';
import { ModalWebViewStack } from '../../views/WebView/router';

import { keylessMigrationGalleryRouter } from './keylessMigrationGalleryRouter';
import { ModalMainStack } from './Main';

const onboardingRouterConfig = {
  onMounted: () => {
    console.log('OnboardingModal onMounted');
  },
  onUnmounted: async () => {
    await v4migrationAtom.set((v) => ({
      ...v,
      isProcessing: false,
      isMigrationModalOpen: false,
    }));
    console.log('OnboardingModal onUnmounted');
    await backgroundApiProxy.serviceV4Migration.clearV4MigrationPayload();
  },
  name: EModalRoutes.OnboardingModal,
  children: OnboardingRouter,
};

const router: IModalRootNavigatorConfig<EModalRoutes>[] = [
  { name: EModalRoutes.IntercomModal, children: IntercomRouter },
  {
    name: EModalRoutes.MainModal,
    children: ModalMainStack,
  },
  {
    name: EModalRoutes.DiscoveryModal,
    children: ModalDiscoveryStack,
  },
  {
    name: EModalRoutes.SettingModal,
    children: ModalSettingStack,
    rewrite: '/settings',
    exact: true,
  },
  {
    name: EModalRoutes.SwapModal,
    children: ModalSwapStack,
  },
  {
    name: EModalRoutes.PerpModal,
    children: ModalPerpStack,
  },
  {
    name: EModalRoutes.MarketModal,
    children: ModalMarketStack,
  },
  {
    name: EModalRoutes.AccountManagerStacks,
    children: AccountManagerStacks,
    async onUnmounted() {
      void backgroundApiProxy.serviceBatchCreateAccount.clearNetworkAccountCache();
      // void backgroundApiProxy.serviceBatchCreateAccount.cancelBatchCreateAccountsFlow();
    },
    async onMounted() {
      void backgroundApiProxy.servicePrimeCloudSync.startServerSyncFlowSilentlyThrottled(
        {
          callerName: 'AccountManagerStacks onMounted',
        },
      );
    },
  },
  onboardingRouterConfig,
  {
    name: EModalRoutes.PrimeModal,
    children: PrimeRouter,
    onUnmounted() {
      void backgroundApiProxy.servicePrimeTransfer.clearSensitiveData();
    },
  },
  {
    name: EModalRoutes.PrimeGiftModal,
    children: PrimeGiftRouter,
    theme: 'dark',
  },
  {
    name: EModalRoutes.FirmwareUpdateModal,
    children: ModalFirmwareUpdateStack,
  },
  {
    name: EModalRoutes.AssetSelectorModal,
    children: AssetSelectorRouter,
  },
  {
    name: EModalRoutes.ChainSelectorModal,
    children: ChainSelectorRouter,
  },
  {
    name: EModalRoutes.SendModal,
    children: ModalSendStack,
  },
  {
    name: EModalRoutes.SignatureConfirmModal,
    children: ModalSignatureConfirmStack,
  },
  {
    name: EModalRoutes.ReceiveModal,
    children: ModalReceiveStack,
  },
  {
    name: EModalRoutes.DAppConnectionModal,
    children: DAppConnectionRouter,
  },
  {
    name: EModalRoutes.ScanQrCodeModal,
    children: ScanQrCodeModalRouter,
  },
  {
    name: EModalRoutes.LiteCardModal,
    children: LiteCardPages,
  },
  {
    name: EModalRoutes.ManualBackupModal,
    children: ManualBackupRouter,
  },
  {
    name: EModalRoutes.CloudBackupModal,
    children: CloudBackupPages,
  },
  {
    name: EModalRoutes.WebViewModal,
    children: ModalWebViewStack,
  },
  {
    name: EModalRoutes.AddressBookModal,
    children: ModalAddressBookRouter,
  },
  {
    name: EModalRoutes.AppUpdateModal,
    rewrite: '/update',
    children: AppUpdateRouter,
  },
  {
    name: EModalRoutes.FiatCryptoModal,
    children: ModalFiatCryptoRouter,
  },
  {
    name: EModalRoutes.KeyTagModal,
    children: KeyTagModalRouter,
  },
  {
    name: EModalRoutes.UniversalSearchModal,
    children: UniversalSearchRouter,
  },
  {
    name: EModalRoutes.StakingModal,
    children: StakingModalRouter,
  },
  {
    name: EModalRoutes.WalletAddress,
    children: WalletAddressModalRouter,
  },
  {
    name: EModalRoutes.WalletConnectPayModal,
    children: WalletConnectPayModalRouter,
  },
  {
    name: EModalRoutes.NotificationsModal,
    children: ModalNotificationsRouter,
  },
  {
    name: EModalRoutes.ShortcutsModal,
    children: ShortcutsModalRouter,
  },
  {
    name: EModalRoutes.DeviceManagementModal,
    children: DeviceManagementStacks,
  },
  {
    name: EModalRoutes.ReferFriendsModal,
    children: ReferFriendsRouter,
  },
  {
    name: EModalRoutes.BulkCopyAddressesModal,
    children: BulkCopyAddressesModalRouter,
  },
  {
    name: EModalRoutes.BulkExportHistoryModal,
    children: BulkExportHistoryModalRouter,
  },
  {
    name: EModalRoutes.BulkSendModal,
    children: BulkSendModalRouter,
  },
  {
    name: EModalRoutes.ApprovalManagementModal,
    children: ModalApprovalManagementStack,
  },
  {
    name: EModalRoutes.SignAndVerifyModal,
    children: ModalSignAndVerifyRouter,
  },
  {
    name: EModalRoutes.NetworkDoctorModal,
    children: NetworkDoctorModalRouter,
  },
  {
    name: EModalRoutes.AddressRiskCheckModal,
    children: AddressRiskCheckModalRouter,
  },
];

// Pages in Dev Mode
if (
  process.env.NODE_ENV !== 'production' &&
  platformEnv.isDev &&
  (platformEnv.isNative || platformEnv.isDesktop || platformEnv.isExtension)
) {
  router.push({
    name: EModalRoutes.DeveloperModal,
    children: (
      require('../../views/Developer/router') as typeof import('../../views/Developer/router')
    ).developerRouters,
  });
}

if (platformEnv.isDev) {
  router.push({
    name: EModalRoutes.TestModal,
    children: TestModalRouter,
  });
}

export const modalRouter = router;

export const fullModalRouter = [
  {
    name: EModalRoutes.AppUpdateModal,
    children: AppUpdateRouter,
  },
  {
    name: EModalRoutes.DAppConnectionModal,
    children: DAppConnectionRouter,
  },
  {
    name: EModalRoutes.ReceiveModal,
    children: ModalReceiveStack,
  },
  {
    name: EModalRoutes.SendModal,
    children: ModalSendStack,
  },
  {
    name: EModalRoutes.SignatureConfirmModal,
    children: ModalSignatureConfirmStack,
  },
];

export const fullScreenPushRouterConfig: IModalRootNavigatorConfig<EFullScreenPushRoutes>[] =
  [
    {
      name: EFullScreenPushRoutes.ActionCenter,
      children: ActionCenterRouter,
    },
    ...keylessMigrationGalleryRouter,
  ];

export const onboardingRouterV2Config: IModalRootNavigatorConfig<EOnboardingV2Routes>[] =
  [
    {
      onMounted: () => {
        console.log('OnboardingModal onMounted');
        void isOnBoardingOpenAtom.set(true);
      },
      onUnmounted: async () => {
        void isOnBoardingOpenAtom.set(false);
        keylessOnboardingCache.clear();
        try {
          await backgroundApiProxy.serviceKeylessWallet.clearKeylessOnboardingCache();
        } catch {
          // ignore
        }
        await v4migrationAtom.set((v) => ({
          ...v,
          isProcessing: false,
          isMigrationModalOpen: false,
        }));
        console.log('OnboardingModal onUnmounted');
        await backgroundApiProxy.serviceV4Migration.clearV4MigrationPayload();
      },
      name: EOnboardingV2Routes.OnboardingV2,
      rewrite: '/onboarding',
      exact: true,
      children: OnboardingRouterV2,
    },
  ];
