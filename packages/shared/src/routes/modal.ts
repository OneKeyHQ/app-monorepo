import type { IAccountManagerStacksParamList } from './accountManagerStacks';
import type { IModalAddressBookParamList } from './addressBook';
import type { IModalAddressRiskCheckParamList } from './addressRiskCheck';
import type { IModalApprovalManagementParamList } from './approvalManagement';
import type { IAppUpdatePagesParamList } from './appUpdate';
import type { IModalAssetDetailsParamList } from './assetDetails';
import type { IModalAssetListParamList } from './assetList';
import type { IAssetSelectorParamList } from './assetSelector';
import type { IModalBulkCopyAddressesParamList } from './bulkCopyAddresses';
import type { IModalBulkExportHistoryParamList } from './bulkExportHistory';
import type { IModalBulkSendParamList } from './bulkSend';
import type { IChainSelectorParamList } from './chainSelector';
import type { ICloudBackupParamList } from './cloudBackup';
import type { IDAppConnectionModalParamList } from './dAppConnection';
import type { IModalDeviceManagementParamList } from './deviceManagement';
import type { IDiscoveryModalParamList } from './discovery';
import type { IModalFiatCryptoParamList } from './fiatCrypto';
import type { IModalFirmwareUpdateParamList } from './firmwareUpdate';
import type { IIntercomParamList } from './intercom';
import type { IModalKeyTagParamList } from './keyTag';
import type { ILiteCardParamList } from './liteCard';
import type { IManualBackupParamList } from './manualBackup';
import type { IModalMarketParamList } from './market';
import type { IModalNetworkDoctorParamList } from './networkDoctor';
import type { IModalNotificationsParamList } from './notifications';
import type { IOnboardingParamList } from './onboarding';
import type { IModalPerpParamList } from './perp';
import type { IPrimeGiftParamList, IPrimeParamList } from './prime';
import type { IModalReceiveParamList } from './receive';
import type { IModalRecentFeaturesParamList } from './recentFeatures';
import type { IModalReferFriendsParamList } from './referFriends';
import type { IModalRewardCenterParamList } from './rewardCenter';
import type { IScanQrCodeModalParamList } from './scanQrCode';
import type { IModalSendParamList } from './send';
import type { IModalSettingParamList } from './setting';
import type { IModalShortcutsParamList } from './shortcuts';
import type { IModalSignAndVerifyParamList } from './signAndVerify';
import type { IModalSignatureConfirmParamList } from './signatureConfirm';
import type { IModalStakingParamList } from './staking';
import type { IModalSwapParamList } from './swap';
import type { ITabDeveloperParamList } from './tabDeveloper';
import type { ITabHomeUrlAccountParamList } from './tabHome';
import type { ITestModalPagesParam } from './testModal';
import type { IUniversalSearchParamList } from './universalSearch';
import type { IModalWalletAddressParamList } from './walletAddress';
import type { IModalWalletConnectPayParamList } from './walletConnectPay';
import type { IModalWebViewParamList } from './webView';

export enum EModalRoutes {
  MainModal = 'MainModal',
  DiscoveryModal = 'DiscoveryModal',
  SettingModal = 'SettingModal',
  TestModal = 'TestModal',
  DeveloperModal = 'DeveloperModal',
  SwapModal = 'SwapModal',
  PerpModal = 'PerpModal',
  MarketModal = 'MarketModal',
  AccountManagerStacks = 'AccountManagerStacks',
  OnboardingModal = 'OnboardingModal',
  PrimeModal = 'PrimeModal',
  PrimeGiftModal = 'PrimeGiftModal',
  FirmwareUpdateModal = 'FirmwareUpdateModal',
  AssetSelectorModal = 'AssetSelectorModal',
  ChainSelectorModal = 'ChainSelectorModal',
  SendModal = 'SendModal',
  ReceiveModal = 'ReceiveModal',
  ScanQrCodeModal = 'ScanQrCodeModal',
  LiteCardModal = 'LiteCardModal',
  ManualBackupModal = 'ManualBackupModal',
  CloudBackupModal = 'CloudBackupModal',
  WebViewModal = 'WebViewModal',
  AddressBookModal = 'AddressBookModal',
  DAppConnectionModal = 'DAppConnectionModal',
  AppUpdateModal = 'AppUpdateModal',
  FiatCryptoModal = 'FiatCryptoModal',
  KeyTagModal = 'KeyTagModal',
  UniversalSearchModal = 'UniversalSearchModal',
  StakingModal = 'StakingModal',
  WalletAddress = 'WalletAddress',
  WalletConnectPayModal = 'WalletConnectPayModal',
  NotificationsModal = 'NotificationsModal',
  ShortcutsModal = 'ShortcutsModal',
  SignatureConfirmModal = 'SignatureConfirmModal',
  DeviceManagementModal = 'DeviceManagementModal',
  ReferFriendsModal = 'ReferFriendsModal',
  BulkCopyAddressesModal = 'BulkCopyAddressesModal',
  BulkExportHistoryModal = 'BulkExportHistoryModal',
  BulkSendModal = 'BulkSendModal',
  ApprovalManagementModal = 'ApprovalManagementModal',
  SignAndVerifyModal = 'SignAndVerifyModal',
  NetworkDoctorModal = 'NetworkDoctorModal',
  AddressRiskCheckModal = 'AddressRiskCheckModal',
  IntercomModal = 'IntercomModal',
}

export type IModalParamList = {
  [EModalRoutes.IntercomModal]: IIntercomParamList;
  [EModalRoutes.AccountManagerStacks]: IAccountManagerStacksParamList;
  [EModalRoutes.AddressBookModal]: IModalAddressBookParamList;
  [EModalRoutes.AppUpdateModal]: IAppUpdatePagesParamList;
  [EModalRoutes.AssetSelectorModal]: IAssetSelectorParamList;
  [EModalRoutes.ChainSelectorModal]: IChainSelectorParamList;
  [EModalRoutes.CloudBackupModal]: ICloudBackupParamList;
  [EModalRoutes.DAppConnectionModal]: IDAppConnectionModalParamList;
  [EModalRoutes.DeviceManagementModal]: IModalDeviceManagementParamList;
  [EModalRoutes.DiscoveryModal]: IDiscoveryModalParamList;
  [EModalRoutes.DeveloperModal]: ITabDeveloperParamList;
  [EModalRoutes.FiatCryptoModal]: IModalFiatCryptoParamList;
  [EModalRoutes.FirmwareUpdateModal]: IModalFirmwareUpdateParamList;
  [EModalRoutes.KeyTagModal]: IModalKeyTagParamList;
  [EModalRoutes.LiteCardModal]: ILiteCardParamList;
  [EModalRoutes.ManualBackupModal]: IManualBackupParamList;
  [EModalRoutes.MainModal]: IModalAssetListParamList &
    IModalAssetDetailsParamList &
    IModalRewardCenterParamList &
    IModalRecentFeaturesParamList &
    ITabHomeUrlAccountParamList;
  [EModalRoutes.MarketModal]: IModalMarketParamList;
  [EModalRoutes.NotificationsModal]: IModalNotificationsParamList;
  [EModalRoutes.OnboardingModal]: IOnboardingParamList;
  [EModalRoutes.PrimeModal]: IPrimeParamList;
  [EModalRoutes.PrimeGiftModal]: IPrimeGiftParamList;
  [EModalRoutes.ReceiveModal]: IModalReceiveParamList;
  [EModalRoutes.ReferFriendsModal]: IModalReferFriendsParamList;
  [EModalRoutes.ScanQrCodeModal]: IScanQrCodeModalParamList;
  [EModalRoutes.SendModal]: IModalSendParamList;
  // The Settings stack also hosts the address book pages.
  [EModalRoutes.SettingModal]: IModalSettingParamList &
    IModalAddressBookParamList;
  [EModalRoutes.ShortcutsModal]: IModalShortcutsParamList;
  [EModalRoutes.SignatureConfirmModal]: IModalSignatureConfirmParamList;
  [EModalRoutes.StakingModal]: IModalStakingParamList;
  [EModalRoutes.SwapModal]: IModalSwapParamList;
  [EModalRoutes.TestModal]: ITestModalPagesParam;
  [EModalRoutes.UniversalSearchModal]: IUniversalSearchParamList;
  [EModalRoutes.WalletAddress]: IModalWalletAddressParamList;
  [EModalRoutes.WalletConnectPayModal]: IModalWalletConnectPayParamList;
  [EModalRoutes.WebViewModal]: IModalWebViewParamList;
  [EModalRoutes.BulkCopyAddressesModal]: IModalBulkCopyAddressesParamList;
  [EModalRoutes.BulkExportHistoryModal]: IModalBulkExportHistoryParamList;
  [EModalRoutes.BulkSendModal]: IModalBulkSendParamList;
  [EModalRoutes.ApprovalManagementModal]: IModalApprovalManagementParamList;
  [EModalRoutes.SignAndVerifyModal]: IModalSignAndVerifyParamList;
  [EModalRoutes.PerpModal]: IModalPerpParamList;
  [EModalRoutes.NetworkDoctorModal]: IModalNetworkDoctorParamList;
  [EModalRoutes.AddressRiskCheckModal]: IModalAddressRiskCheckParamList;
};
