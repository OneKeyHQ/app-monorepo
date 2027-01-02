import type { IRecentFeatureId } from '@onekeyhq/shared/src/consts/recentFeatures';
import type { IProfileDrawerItem } from '@onekeyhq/shared/src/logger/scopes/wallet/scenes/profileDrawer';
import {
  EChainSelectorPages,
  EDAppConnectionModal,
  EDiscoveryModalRoutes,
  EModalAddressBookRoutes,
  EModalDeviceManagementRoutes,
  EModalReferFriendsRoutes,
  EModalRewardCenterRoutes,
  EModalRoutes,
  EModalSettingRoutes,
  ESettingsTabNames,
  ETabDeviceManagementRoutes,
  ETabHomeRoutes,
  ETabReferFriendsRoutes,
  ETabRoutes,
} from '@onekeyhq/shared/src/routes';
import { EModalAddressRiskCheckRoutes } from '@onekeyhq/shared/src/routes/addressRiskCheck';
import { EModalApprovalManagementRoutes } from '@onekeyhq/shared/src/routes/approvalManagement';
import { EModalBulkCopyAddressesRoutes } from '@onekeyhq/shared/src/routes/bulkCopyAddresses';
import { EModalBulkSendRoutes } from '@onekeyhq/shared/src/routes/bulkSend';
import { EIntercomRoutes } from '@onekeyhq/shared/src/routes/intercom';
import { EModalNotificationsRoutes } from '@onekeyhq/shared/src/routes/notifications';
import { EPrimePages } from '@onekeyhq/shared/src/routes/prime';

type IPage<M extends EModalRoutes, S extends string> = {
  modal: M;
  screen: S;
};

/**
 * The only places a feature may be recorded at. Backup, recovery phrase,
 * private key, passcode, protection, privacy and travel mode pages must not
 * be added. Scanning is not here because importing a wallet uses its page.
 */
export type IRecentFeatureRoute =
  // A tab that is a feature, at its own first page. The pages inside it, such
  // as a device's PIN and wipe, are not.
  | {
      tab: ETabRoutes.DeviceManagement;
      tabPage: ETabDeviceManagementRoutes.DeviceList;
    }
  | {
      tab: ETabRoutes.ReferFriends;
      tabPage:
        | ETabReferFriendsRoutes.TabReferAFriend
        | ETabReferFriendsRoutes.TabInviteReward;
    }
  // A page on the wallet tab, which itself is not a feature.
  | {
      homePage:
        | ETabHomeRoutes.TabHomeApprovalList
        | ETabHomeRoutes.TabHomeBulkSendAddressesInput;
    }
  // A category in the sidebar of a wide settings window.
  | {
      settingsTab:
        | ESettingsTabNames.Network
        | ESettingsTabNames.Preferences
        | ESettingsTabNames.Connections;
    }
  // Every category shares this page, so its name is part of the match.
  | (IPage<
      EModalRoutes.SettingModal,
      EModalSettingRoutes.SettingListSubModal
    > & {
      params: {
        name: ESettingsTabNames.Network | ESettingsTabNames.Preferences;
      };
    })
  | IPage<
      EModalRoutes.SettingModal,
      | EModalSettingRoutes.SettingCustomRPC
      | EModalSettingRoutes.SettingChainListSearch
      | EModalSettingRoutes.SettingExportCustomNetworkConfig
      | EModalSettingRoutes.SettingDAppConnectionList
      | EModalSettingRoutes.SettingSignatureRecordModal
      | EModalSettingRoutes.SettingCustomTransaction
      | EModalSettingRoutes.SettingAccountDerivationModal
      | EModalAddressBookRoutes.ListItemModal
    >
  | IPage<EModalRoutes.ChainSelectorModal, EChainSelectorPages.ChainListSearch>
  | IPage<
      EModalRoutes.DiscoveryModal,
      | EDiscoveryModalRoutes.HistoryListModal
      | EDiscoveryModalRoutes.BookmarkListModal
    >
  | IPage<
      EModalRoutes.ApprovalManagementModal,
      EModalApprovalManagementRoutes.ApprovalList
    >
  | IPage<
      EModalRoutes.AddressRiskCheckModal,
      EModalAddressRiskCheckRoutes.AddressRiskCheckInput
    >
  | IPage<
      EModalRoutes.BulkCopyAddressesModal,
      EModalBulkCopyAddressesRoutes.BulkCopyAddressesModal
    >
  | IPage<
      EModalRoutes.BulkSendModal,
      EModalBulkSendRoutes.BulkSendAddressesInput
    >
  | IPage<
      EModalRoutes.NotificationsModal,
      EModalNotificationsRoutes.NotificationList
    >
  | IPage<
      EModalRoutes.DeviceManagementModal,
      EModalDeviceManagementRoutes.DeviceListModal
    >
  | IPage<EModalRoutes.PrimeModal, EPrimePages.PrimeDashboard>
  | IPage<
      EModalRoutes.ReferFriendsModal,
      | EModalReferFriendsRoutes.ReferAFriend
      | EModalReferFriendsRoutes.InviteReward
    >
  | IPage<EModalRoutes.MainModal, EModalRewardCenterRoutes.RewardCenter>
  | IPage<
      EModalRoutes.IntercomModal,
      | EIntercomRoutes.Home
      | EIntercomRoutes.Messages
      | EIntercomRoutes.Conversation
      | EIntercomRoutes.Help
    >
  | IPage<EModalRoutes.AddressBookModal, EModalAddressBookRoutes.ListItemModal>
  | IPage<
      EModalRoutes.DAppConnectionModal,
      EDAppConnectionModal.ConnectionList
    >;

/**
 * Where each feature opens, to recognize it only: openers also check login,
 * Prime and travel mode, so never open a feature from here. A page that is not
 * in this table is not recorded. An empty list marks a feature its entries
 * record themselves.
 *
 * To drop a feature, delete its id and the lines that then fail to compile.
 */
export const RECENT_FEATURE_ROUTES: Record<
  IRecentFeatureId,
  IRecentFeatureRoute[]
> = {
  history: [
    {
      modal: EModalRoutes.DiscoveryModal,
      screen: EDiscoveryModalRoutes.HistoryListModal,
    },
  ],
  bookmarks: [
    {
      modal: EModalRoutes.DiscoveryModal,
      screen: EDiscoveryModalRoutes.BookmarkListModal,
    },
  ],
  approvals: [
    { homePage: ETabHomeRoutes.TabHomeApprovalList },
    {
      modal: EModalRoutes.ApprovalManagementModal,
      screen: EModalApprovalManagementRoutes.ApprovalList,
    },
  ],
  risk: [
    {
      modal: EModalRoutes.AddressRiskCheckModal,
      screen: EModalAddressRiskCheckRoutes.AddressRiskCheckInput,
    },
  ],
  bulkCopy: [
    {
      modal: EModalRoutes.BulkCopyAddressesModal,
      screen: EModalBulkCopyAddressesRoutes.BulkCopyAddressesModal,
    },
  ],
  bulkSend: [
    { homePage: ETabHomeRoutes.TabHomeBulkSendAddressesInput },
    {
      modal: EModalRoutes.BulkSendModal,
      screen: EModalBulkSendRoutes.BulkSendAddressesInput,
    },
  ],
  scan: [],
  notif: [
    {
      modal: EModalRoutes.NotificationsModal,
      screen: EModalNotificationsRoutes.NotificationList,
    },
  ],
  device: [
    {
      tab: ETabRoutes.DeviceManagement,
      tabPage: ETabDeviceManagementRoutes.DeviceList,
    },
    {
      modal: EModalRoutes.DeviceManagementModal,
      screen: EModalDeviceManagementRoutes.DeviceListModal,
    },
  ],
  prime: [
    { modal: EModalRoutes.PrimeModal, screen: EPrimePages.PrimeDashboard },
  ],
  referral: [
    {
      tab: ETabRoutes.ReferFriends,
      tabPage: ETabReferFriendsRoutes.TabReferAFriend,
    },
    {
      tab: ETabRoutes.ReferFriends,
      tabPage: ETabReferFriendsRoutes.TabInviteReward,
    },
    {
      modal: EModalRoutes.ReferFriendsModal,
      screen: EModalReferFriendsRoutes.ReferAFriend,
    },
    {
      modal: EModalRoutes.ReferFriendsModal,
      screen: EModalReferFriendsRoutes.InviteReward,
    },
  ],
  subsidy: [
    {
      modal: EModalRoutes.MainModal,
      screen: EModalRewardCenterRoutes.RewardCenter,
    },
  ],
  redeem: [],
  // Wide windows show support in a panel instead, which records it itself.
  support: [
    { modal: EModalRoutes.IntercomModal, screen: EIntercomRoutes.Home },
    { modal: EModalRoutes.IntercomModal, screen: EIntercomRoutes.Messages },
    { modal: EModalRoutes.IntercomModal, screen: EIntercomRoutes.Conversation },
    { modal: EModalRoutes.IntercomModal, screen: EIntercomRoutes.Help },
  ],
  network: [
    { settingsTab: ESettingsTabNames.Network },
    {
      modal: EModalRoutes.SettingModal,
      screen: EModalSettingRoutes.SettingListSubModal,
      params: { name: ESettingsTabNames.Network },
    },
  ],
  prefs: [
    { settingsTab: ESettingsTabNames.Preferences },
    {
      modal: EModalRoutes.SettingModal,
      screen: EModalSettingRoutes.SettingListSubModal,
      params: { name: ESettingsTabNames.Preferences },
    },
  ],
  addressBook: [
    {
      modal: EModalRoutes.AddressBookModal,
      screen: EModalAddressBookRoutes.ListItemModal,
    },
    {
      modal: EModalRoutes.SettingModal,
      screen: EModalAddressBookRoutes.ListItemModal,
    },
  ],
  customRpc: [
    {
      modal: EModalRoutes.SettingModal,
      screen: EModalSettingRoutes.SettingCustomRPC,
    },
  ],
  addNetwork: [
    {
      modal: EModalRoutes.SettingModal,
      screen: EModalSettingRoutes.SettingChainListSearch,
    },
    // The same page, opened from the network selector.
    {
      modal: EModalRoutes.ChainSelectorModal,
      screen: EChainSelectorPages.ChainListSearch,
    },
  ],
  exportNet: [
    {
      modal: EModalRoutes.SettingModal,
      screen: EModalSettingRoutes.SettingExportCustomNetworkConfig,
    },
  ],
  dapp: [
    { settingsTab: ESettingsTabNames.Connections },
    {
      modal: EModalRoutes.SettingModal,
      screen: EModalSettingRoutes.SettingDAppConnectionList,
    },
    {
      modal: EModalRoutes.DAppConnectionModal,
      screen: EDAppConnectionModal.ConnectionList,
    },
  ],
  signRec: [
    {
      modal: EModalRoutes.SettingModal,
      screen: EModalSettingRoutes.SettingSignatureRecordModal,
    },
  ],
  txPrefs: [
    {
      modal: EModalRoutes.SettingModal,
      screen: EModalSettingRoutes.SettingCustomTransaction,
    },
  ],
  derive: [
    {
      modal: EModalRoutes.SettingModal,
      screen: EModalSettingRoutes.SettingAccountDerivationModal,
    },
  ],
};

/** Whether it is a settings category, which leads to other features. */
export function isCategoryFeature(id: IRecentFeatureId) {
  return RECENT_FEATURE_ROUTES[id].some((route) => 'params' in route);
}

/**
 * Whether each entry of the profile menus is a feature to record. A new entry
 * does not compile until this is decided.
 */
export const PROFILE_ITEM_RECENT_FEATURES: Record<
  IProfileDrawerItem,
  IRecentFeatureId | null
> = {
  account: null,
  oneKeyId: null,
  signIn: null,
  scan: 'scan',
  lock: null,
  notifications: 'notif',
  devices: 'device',
  prime: 'prime',
  referral: 'referral',
  subsidyCenter: 'subsidy',
  redeem: 'redeem',
  recent: null,
  settings: null,
  support: 'support',
};
