import type { IKeyOfIcons } from '@onekeyhq/components';
import type { IRecentFeatureId } from '@onekeyhq/shared/src/consts/recentFeatures';
import { ETranslations } from '@onekeyhq/shared/src/locale';

/**
 * Each feature as its own entry shows it. Closed tabs differ: their page is
 * called Recently closed, too close to this page's name.
 */
export const RECENT_FEATURE_DISPLAY: Record<
  IRecentFeatureId,
  {
    icon: IKeyOfIcons;
    title: ETranslations;
    /** Shown under the icon in place of the title, which is still read out. */
    shortTitle?: ETranslations;
  }
> = {
  history: {
    icon: 'BrowserOutline',
    title: ETranslations.recent_features_closed_tabs__title,
  },
  bookmarks: {
    icon: 'BookmarkOutline',
    title: ETranslations.explore_bookmarks,
  },
  approvals: {
    icon: 'ShieldCheckDoneOutline',
    title: ETranslations.global_approvals,
  },
  risk: {
    icon: 'ChecklistBoxSearchOutline',
    title: ETranslations.address_risk_check__title,
  },
  bulkCopy: {
    icon: 'Copy3Outline',
    title: ETranslations.global_bulk_copy_addresses,
  },
  bulkSend: {
    icon: 'ChevronDoubleUpOutline',
    title: ETranslations.wallet_bulk_send_title,
  },
  scan: { icon: 'ScanOutline', title: ETranslations.scan_scan_qr_code },
  notif: { icon: 'BellOutline', title: ETranslations.global_notifications },
  device: { icon: 'PhoneOutline', title: ETranslations.global_my_device },
  prime: { icon: 'PrimeOutline', title: ETranslations.global_prime },
  referral: {
    icon: 'GiftOutline',
    title: ETranslations.sidebar_refer_a_friend,
  },
  subsidy: {
    icon: 'FlashOutline',
    title: ETranslations.subsidy_center__title,
  },
  redeem: {
    icon: 'TicketOutline',
    title: ETranslations.redemption_btc_label_code,
  },
  support: {
    icon: 'HelpSupportOutline',
    title: ETranslations.settings_contact_us,
  },
  network: { icon: 'GlobusOutline', title: ETranslations.global_network },
  prefs: {
    icon: 'SliderThreeOutline',
    title: ETranslations.global_preferences,
  },
  addressBook: {
    icon: 'ContactsOutline',
    title: ETranslations.settings_address_book,
  },
  customRpc: {
    icon: 'BezierNodesOutline',
    title: ETranslations.custom_rpc_title,
  },
  addNetwork: {
    icon: 'GlobusOutline',
    title: ETranslations.custom_network_add_network_action_text,
    shortTitle: ETranslations.recent_features_add_network__title,
  },
  exportNet: {
    icon: 'FileDownloadOutline',
    title: ETranslations.settings_export_network_config_label,
    shortTitle: ETranslations.recent_features_export_network__title,
  },
  dapp: {
    icon: 'LinkOutline',
    title: ETranslations.explore_dapp_connections,
  },
  signRec: {
    icon: 'NoteOutline',
    title: ETranslations.settings_signature_record,
  },
  txPrefs: {
    icon: 'LabOutline',
    title: ETranslations.global_customize_transaction,
  },
  derive: {
    icon: 'BranchesOutline',
    title: ETranslations.settings_account_derivation_path,
  },
};
