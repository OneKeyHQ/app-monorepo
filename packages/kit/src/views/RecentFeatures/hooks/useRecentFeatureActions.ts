import { useCallback, useMemo } from 'react';

import { switchTabAsync } from '@onekeyhq/components';
import { useReviewControl } from '@onekeyhq/kit/src/components/ReviewControl';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useReferFriends } from '@onekeyhq/kit/src/hooks/useReferFriends';
import { useShowAddressBook } from '@onekeyhq/kit/src/hooks/useShowAddressBook';
import type { IAccountSelectorActiveAccountInfo } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { useAccountSelectorLazyAction } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector/actionsLazy';
import { useHomeTokenListSnapshot } from '@onekeyhq/kit/src/states/jotai/contexts/tokenList/cells';
import { useOpenBulkSend } from '@onekeyhq/kit/src/views/BulkSend/hooks/useOpenBulkSend';
import { useDeviceManagerModalStyle } from '@onekeyhq/kit/src/views/DeviceManagement/hooks/useDeviceManagerModalStyle';
import { useDeviceManagerNavigation } from '@onekeyhq/kit/src/views/DeviceManagement/hooks/useDeviceManagerNavigation';
import { useIsApprovalSupported } from '@onekeyhq/kit/src/views/Home/components/WalletActions/useIsApprovalSupported';
import { useWalletActionConfig } from '@onekeyhq/kit/src/views/Home/components/WalletActions/useWalletActionConfig';
import { useNavigateToApprovalList } from '@onekeyhq/kit/src/views/Home/hooks/useNavigateToApprovalList';
import { showIntercom } from '@onekeyhq/kit/src/views/Intercom/client';
import { usePrimeToolNavigation } from '@onekeyhq/kit/src/views/Prime/hooks/usePrimeToolNavigation';
import useScanQrCodeLazy from '@onekeyhq/kit/src/views/ScanQrCode/hooks/useScanQrCodeLazy';
import type { IRecentFeatureId } from '@onekeyhq/shared/src/consts/recentFeatures';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EDiscoveryModalRoutes,
  EModalRewardCenterRoutes,
  EModalRoutes,
  EModalSettingRoutes,
  ESettingsTabNames,
  ETabRoutes,
} from '@onekeyhq/shared/src/routes';
import type { IModalSettingParamList } from '@onekeyhq/shared/src/routes';
import { EModalNotificationsRoutes } from '@onekeyhq/shared/src/routes/notifications';
import { EPrimePages } from '@onekeyhq/shared/src/routes/prime';

import { recordRecentFeature } from '../utils/recordRecentFeature';

/** Opens each feature the way its own entry does, and tells which can open. */
export function useRecentFeatureActions() {
  const navigation = useAppNavigation();
  const {
    activeAccount: { account, network, wallet, indexedAccount },
  } = useActiveAccount({ num: 0 });
  const runAccountSelectorAction = useAccountSelectorLazyAction();
  const { tokens, keys, map } = useHomeTokenListSnapshot();
  const { isActionEnabled } = useWalletActionConfig();
  const isApprovalSupported = useIsApprovalSupported();
  const isRedeemShown = useReviewControl();

  const navigateToApprovalList = useNavigateToApprovalList();
  const { openBulkCopyAddresses, openAddressRiskCheck } =
    usePrimeToolNavigation();
  const { openBulkSend } = useOpenBulkSend();
  const scanQrCode = useScanQrCodeLazy();
  const { isModalStack: isDeviceInModal } = useDeviceManagerModalStyle();
  const { pushToDeviceList } = useDeviceManagerNavigation();
  const { toReferFriendsPage } = useReferFriends();
  const showAddressBook = useShowAddressBook({ useNewModal: true });

  const isWalletFeatureShown = !platformEnv.isWebDappMode;
  // What is left out is always available.
  const availability: Partial<Record<IRecentFeatureId, boolean>> = {
    history: isWalletFeatureShown,
    bookmarks: isWalletFeatureShown,
    approvals: isActionEnabled('approvals') && isApprovalSupported,
    risk: isWalletFeatureShown,
    bulkCopy: isWalletFeatureShown,
    bulkSend: isWalletFeatureShown,
    redeem: isRedeemShown,
    network: isWalletFeatureShown,
    addressBook: isWalletFeatureShown,
    customRpc: isWalletFeatureShown,
    addNetwork: isWalletFeatureShown,
    exportNet: isWalletFeatureShown,
    dapp: isWalletFeatureShown,
    signRec: isWalletFeatureShown,
    txPrefs: isWalletFeatureShown,
    derive: isWalletFeatureShown,
  };

  // Asked after the Prime gate's async steps.
  const isContextValid = useCallback(async () => {
    const latest: IAccountSelectorActiveAccountInfo =
      await runAccountSelectorAction('getActiveAccount', { num: 0 });
    return (
      latest.wallet?.id === wallet?.id && latest.network?.id === network?.id
    );
  }, [network?.id, runAccountSelectorAction, wallet?.id]);

  const openers = useMemo<Record<IRecentFeatureId, () => void>>(() => {
    const openSettingPage = (screen: keyof IModalSettingParamList) => () =>
      navigation.pushModal(EModalRoutes.SettingModal, { screen });
    const openSettingCategory = (name: ESettingsTabNames) => () =>
      navigation.pushModal(EModalRoutes.SettingModal, {
        screen: EModalSettingRoutes.SettingListSubModal,
        params: { name },
      });
    return {
      history: () =>
        navigation.pushModal(EModalRoutes.DiscoveryModal, {
          screen: EDiscoveryModalRoutes.HistoryListModal,
        }),
      bookmarks: () =>
        navigation.pushModal(EModalRoutes.DiscoveryModal, {
          screen: EDiscoveryModalRoutes.BookmarkListModal,
        }),
      approvals: () =>
        void navigateToApprovalList({
          networkId: network?.id,
          accountId: account?.id,
          walletId: wallet?.id,
          indexedAccountId: account?.indexedAccountId ?? indexedAccount?.id,
        }),
      risk: () =>
        void openAddressRiskCheck({ networkId: network?.id, isContextValid }),
      bulkCopy: () =>
        void openBulkCopyAddresses({
          walletId: wallet?.id,
          networkId: network?.id,
          isContextValid,
        }),
      bulkSend: () => void openBulkSend(),
      scan: () => {
        recordRecentFeature('scan');
        void scanQrCode.start({
          handlers: scanQrCode.PARSE_HANDLER_NAMES.all,
          autoExecuteParsedAction: true,
          account,
          network,
          tokens: { data: tokens, keys, map },
        });
      },
      notif: () =>
        navigation.pushModal(EModalRoutes.NotificationsModal, {
          screen: EModalNotificationsRoutes.NotificationList,
        }),
      device: () => {
        if (isDeviceInModal) {
          pushToDeviceList();
        } else {
          // pushToDeviceList leaves the modal it is called from open.
          void switchTabAsync(ETabRoutes.DeviceManagement);
        }
      },
      prime: () =>
        navigation.pushFullModal(EModalRoutes.PrimeModal, {
          screen: EPrimePages.PrimeDashboard,
          params: { networkId: network?.id },
        }),
      referral: () => void toReferFriendsPage(),
      subsidy: () =>
        navigation.pushModal(EModalRoutes.MainModal, {
          screen: EModalRewardCenterRoutes.RewardCenter,
        }),
      redeem: () =>
        void import('@onekeyhq/kit/src/views/Redemption/components/RedemptionCenterDialog').then(
          ({ showRedemptionCenterDialog }) =>
            showRedemptionCenterDialog({ source: 'more_action' }),
        ),
      support: () => void showIntercom(),
      network: openSettingCategory(ESettingsTabNames.Network),
      prefs: openSettingCategory(ESettingsTabNames.Preferences),
      addressBook: () => void showAddressBook(navigation),
      customRpc: openSettingPage(EModalSettingRoutes.SettingCustomRPC),
      addNetwork: openSettingPage(EModalSettingRoutes.SettingChainListSearch),
      exportNet: openSettingPage(
        EModalSettingRoutes.SettingExportCustomNetworkConfig,
      ),
      dapp: openSettingPage(EModalSettingRoutes.SettingDAppConnectionList),
      signRec: openSettingPage(EModalSettingRoutes.SettingSignatureRecordModal),
      txPrefs: openSettingPage(EModalSettingRoutes.SettingCustomTransaction),
      derive: openSettingPage(
        EModalSettingRoutes.SettingAccountDerivationModal,
      ),
    };
  }, [
    account,
    indexedAccount?.id,
    isContextValid,
    isDeviceInModal,
    keys,
    map,
    navigateToApprovalList,
    navigation,
    network,
    openAddressRiskCheck,
    openBulkCopyAddresses,
    openBulkSend,
    pushToDeviceList,
    scanQrCode,
    showAddressBook,
    toReferFriendsPage,
    tokens,
    wallet?.id,
  ]);

  return { availability, openers };
}
