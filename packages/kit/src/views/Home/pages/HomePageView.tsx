import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { MutableRefObject } from 'react';

import { useFocusEffect } from '@react-navigation/core';
import { CanceledError } from 'axios';
import { useIntl } from 'react-intl';
import { I18nManager } from 'react-native';

import {
  DelayedFreeze,
  Icon,
  KEYBOARD_AWARE_SCROLL_BOTTOM_OFFSET,
  Keyboard,
  Page,
  ScrollView,
  Spinner,
  Stack,
  YStack,
  useMedia,
  useNetInfo,
  useSafeAreaInsets,
  useScrollContentTabBarOffset,
  useTabContainerWidth,
  useTabSceneWindow,
  useTheme,
} from '@onekeyhq/components';
import { BRAND_FONT_NATIVE_FAMILY } from '@onekeyhq/components/src/hocs/Provider/fonts/brandFont';
import { fs, s } from '@onekeyhq/components/src/utils/scale';
import { webFontFamily } from '@onekeyhq/components/src/utils/webFontFamily';
import { useAppPager } from '@onekeyhq/kit/src/components/AppPager/context';
import type { IAppPagerRef } from '@onekeyhq/kit/src/components/AppPager/types';
import { getNetworksSupportBulkRevokeApproval } from '@onekeyhq/shared/src/config/presetNetworks';
import {
  WALLET_TYPE_HD,
  WALLET_TYPE_WATCHING,
} from '@onekeyhq/shared/src/consts/dbConsts';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  EPerpPageEnterSource,
  setPerpPageEnterSource,
} from '@onekeyhq/shared/src/logger/scopes/perp/perpPageSource';
import { IOSBootRecoveryMainUIVisibilityProvider } from '@onekeyhq/shared/src/modules/BootRecovery/iosBootRecoveryVisibilityContext';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ETabRoutes } from '@onekeyhq/shared/src/routes';
import { EShortcutEvents } from '@onekeyhq/shared/src/shortcuts/shortcuts.enum';
import { homeHeaderLayoutCache } from '@onekeyhq/shared/src/storage/uiSnapshotCaches';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import { EHomeWalletTab } from '@onekeyhq/shared/types/wallet';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { useUnifiedNetworkSelectorTrigger } from '../../../components/AccountSelector/hooks/useUnifiedNetworkSelectorTrigger';
import { getActiveWalletLocalSecretEnvelopeCredentialId } from '../../../components/AccountSelector/hooks/useWalletLocalSecretEnvelopePreflight';
import { WalletLocalSecretEnvelopeStatus } from '../../../components/AccountSelector/WalletLocalSecretEnvelopeStatus';
import { EmptyAccount, EmptyWallet } from '../../../components/Empty';
import { useWalletLocalSecretEnvelopeIssue } from '../../../components/LocalSecretEnvelopeRecovery/walletLocalSecretEnvelopeGuard';
import { NetworkAlert } from '../../../components/NetworkAlert';
import { NotificationEnableAlert } from '../../../components/NotificationEnableAlert';
import { NotificationPermissionRecoveryAlert } from '../../../components/NotificationPermissionRecoveryAlert';
import { OsEndOfSupportAlert } from '../../../components/OsEndOfSupportAlert';
import { TabPageHeader } from '../../../components/TabPageHeader';
import { WatchOnlyAlert } from '../../../components/WatchOnlyAlert';
import { WebDappEmptyView } from '../../../components/WebDapp/WebDappEmptyView';
import useAppNavigation from '../../../hooks/useAppNavigation';
import { usePromiseResult } from '../../../hooks/usePromiseResult';
import { runAfterTokensDone } from '../../../hooks/useRunAfterTokensDone';
import { useShortcutsOnRouteFocused } from '../../../hooks/useShortcutsOnRouteFocused';
import {
  buildOverviewOwnerKey,
  useAccountOverviewActions,
} from '../../../states/jotai/contexts/accountOverview';
import {
  useAccountSelectorStorageInitDoneAtom,
  useActiveAccount,
  useIsAccountSelectorActiveAccountInitDone,
  useIsAccountSelectorSyncLoading,
} from '../../../states/jotai/contexts/accountSelector';
import { deferHeavyWorkUntilUIIdle } from '../../../utils/deferHeavyWork';
import { NetworkUnsupportedWarning } from '../../Staking/components/ProtocolDetails/NetworkUnsupportedWarning';
import {
  HistoryFilterAppliedRow,
  HistoryFilterBar,
  HistoryFilterProvider,
} from '../components/HistoryFilter';
import { HomeHeaderGesture } from '../components/HomeHeaderGesture';
import { HomeStickyHeaderContext } from '../components/HomeStickyHeaderContext';
import { HomeSupportedWallet } from '../components/HomeSupportedWallet';
import { HomeTokenListProviderMirror } from '../components/HomeTokenListProvider/HomeTokenListProviderMirror';
import { HomeTradeDock } from '../components/HomeTradePanel';
import { NotBackedUpEmpty } from '../components/NotBakcedUp';
import { PullToRefresh, onHomePageRefresh } from '../components/PullToRefresh';
import { useHomeMoneroAccountCreation } from '../hooks/useHomeMoneroAccountCreation';
import { useHomeWalletTabSupport } from '../hooks/useHomeWalletTabSupport';
import { HomeTestIDs } from '../testIDs';

import { DeFiContainerWithProvider } from './DeFiContainer';
import {
  HomeHeaderContainer,
  useHomeHeaderLayout,
} from './HomeHeaderContainer';
import {
  isHomeHeaderInMotion,
  subscribeHomeHeaderMotion,
} from './homeHeaderMotion';
import { HomeNativePager } from './HomeNativePager';
import {
  HOME_PAGE_CONTENT_MAX_WIDTH,
  HOME_PAGE_DOCKED_CONTENT_MAX_WIDTH,
  HomeTradeColumnDockedContext,
  homePageContentMaxWidthSx,
  homePageDockedContentMaxWidthSx,
  useHomeTradeColumnDocked,
} from './homePageContentMaxWidth';
import {
  isHomePageMainUIVisible,
  isWalletListResolvedNoWallet,
  shouldShowNoWalletContent,
} from './homePageNoWalletContent';
import {
  TAB_BAR_HEIGHT,
  TAB_TOOLBAR_BUTTON_SIZE,
  TAB_TOOLBAR_CONTENT_WIDTH,
  TAB_TOOLBAR_FLUSH_TRAILING_INSET,
  TAB_TOOLBAR_TRAILING_INSET,
} from './homeTabBarMetrics';
import {
  isHomeTabActive,
  useHomeTabFreeze,
  useHomeTabOwnerThaw,
} from './homeTabFreeze';
import { debugHomeVisual } from './homeVisualTrace';
import { NFTListContainerWithProvider } from './NFTListContainer';
import { debugPerpsChain } from './perpsChainTrace';
import { PortfolioContainerWithProvider } from './PortfolioContainer';
import { TabHeaderSettings } from './TabHeaderSettings';
import { TxHistoryListContainerWithProvider } from './TxHistoryContainer';
import WalletContentWithAuth from './WalletContentWithAuth';

import type { IHomeNativePagerProps } from './HomeNativePager';
import type { IHomeNativeToolbar } from './TabHeaderSettings';
import type { LayoutChangeEvent, ViewInstance } from 'react-native';
import type {
  CollapsiblePagerNativeTabBarConfig,
  CollapsiblePagerToolbarItem,
  CollapsiblePagerToolbarPress,
} from 'react-native-pager-view';

const networksSupportBulkRevokeApproval =
  getNetworksSupportBulkRevokeApproval();

const PerpsContainer = lazy(async () => {
  debugPerpsChain('import.start');
  const module = await import('./PerpsContainer');
  debugPerpsChain('import.end');
  return { default: module.PerpsContainer };
});
function PerpsSuspenseTrace() {
  debugPerpsChain('suspense.render');
  useLayoutEffect(() => {
    debugPerpsChain('suspense.commit');
    return () => debugPerpsChain('suspense.unmount');
  }, []);
  return null;
}
function readHomeHeaderHeight(key: string): number | undefined {
  if (!platformEnv.isNative) return undefined;
  try {
    const height = homeHeaderLayoutCache.get(key)?.data;
    return typeof height === 'number' && Number.isFinite(height) && height > 0
      ? height
      : undefined;
  } catch {
    return undefined;
  }
}

// Placement differs by platform — see the renderHeader comment in HomePageView.
function HomeAlerts() {
  return (
    <>
      <WatchOnlyAlert />
      <NetworkAlert />
      <OsEndOfSupportAlert />
      <NotificationPermissionRecoveryAlert
        scene="home"
        initialDelayMs={6000}
        showAlert={false}
      />
    </>
  );
}

function HistoryTabNotificationAlertSlot() {
  const intl = useIntl();
  const { focusedName: focusedTab } = useAppPager();
  const historyTabName = intl.formatMessage({
    id: ETranslations.global_history,
  });
  if (focusedTab !== historyTabName) {
    return null;
  }
  return (
    <>
      <NotificationEnableAlert scene="txHistory" />
      <HistoryFilterBar />
      <HistoryFilterAppliedRow />
    </>
  );
}

function NoWalletContent({
  tabBarHeight = 0,
  isSyncLoading,
}: {
  tabBarHeight?: number;
  isSyncLoading: boolean;
}) {
  if (isSyncLoading) {
    return (
      <Stack flex={1} justifyContent="center" alignItems="center">
        <Spinner size="large" />
      </Stack>
    );
  }
  return (
    <ScrollView
      h="100%"
      contentContainerStyle={{
        justifyContent: 'center',
        flexGrow: 1,
        pb: tabBarHeight,
      }}
    >
      {platformEnv.isWebDappMode ? <WebDappEmptyView /> : <EmptyWallet />}
    </ScrollView>
  );
}

function HomeTabContentMaxWidth({ children }: { children: React.ReactNode }) {
  const docked = useHomeTradeColumnDocked();
  return (
    <Stack
      flex={1}
      {...(docked
        ? homePageDockedContentMaxWidthSx
        : homePageContentMaxWidthSx)}
    >
      {children}
    </Stack>
  );
}

// The web pager keeps visited panes mounted. Freeze inactive panes after the
// transition, and thaw the wallet pane for an owner change so header data can
// refresh even while another tab is focused.
function FreezeInactiveHomeTab({
  tabName,
  pressedTabName,
  ownerKey,
  keepActive,
  children,
}: {
  tabName: string;
  pressedTabName: string;
  ownerKey?: string;
  keepActive: boolean;
  children: React.ReactNode;
}) {
  const { focusedName: focusedTab } = useAppPager();
  const ownerThaw = useHomeTabOwnerThaw(ownerKey);
  const frozen = useHomeTabFreeze(
    keepActive ||
      ownerThaw ||
      isHomeTabActive({ tabName, focusedTab, pressedTabName }),
  );
  return <DelayedFreeze freeze={frozen}>{children}</DelayedFreeze>;
}

// The web pager survives owner changes, so reset its saved scroll offsets.
// Native page offsets reset through the owner-keyed pager mount below.
function HomeTabsScrollToTopBridge({
  scrollToTopRef,
}: {
  scrollToTopRef: MutableRefObject<(() => void) | undefined>;
}) {
  const { scrollToTop } = useAppPager();
  useLayoutEffect(() => {
    scrollToTopRef.current = scrollToTop;
    return () => {
      if (scrollToTopRef.current === scrollToTop) {
        scrollToTopRef.current = undefined;
      }
    };
  }, [scrollToTop, scrollToTopRef]);
  return null;
}

function EmptyAccountWalletUnavailableStatus({
  walletId,
  accountId,
  credentialId,
}: {
  walletId?: string;
  accountId?: string;
  credentialId?: string;
}) {
  const issue = useWalletLocalSecretEnvelopeIssue({ walletId, accountId });
  if (!issue || !credentialId) {
    return null;
  }
  return (
    <Stack
      {...homePageContentMaxWidthSx}
      pt="$5"
      $gtMd={{ pt: '$8' }}
      px="$pagePadding"
      alignItems="flex-start"
    >
      <WalletLocalSecretEnvelopeStatus
        credentialId={credentialId}
        compact
        ml="$0"
        testID={HomeTestIDs.walletUnavailable}
      />
    </Stack>
  );
}

type IHomePageViewProps = {
  onPressHide?: () => void;
  sceneName: EAccountSelectorSceneName;
};

function BaseHomePageView({
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  onPressHide,
  sceneName,
}: IHomePageViewProps) {
  const tabBarHeight = useScrollContentTabBarOffset();
  const intl = useIntl();
  const navigation = useAppNavigation();
  const isTravelModeRuntime =
    travelModeManager.getRuntimeEnvironmentSync().profile.kind ===
    'travel-mode';
  const { md: isSmallScreen, gtXl } = useMedia();
  // Web, desktop and the extension's expanded view dock the trade column on
  // the right from 1280 on, and the content beside it narrows to the docked
  // width. The extension's popup and side panel keep the Swap modal.
  const canDockTradeColumn = Boolean(
    platformEnv.isWeb ||
    platformEnv.isDesktop ||
    platformEnv.isExtensionUiExpandTab,
  );
  const dockTradeColumn = canDockTradeColumn && gtXl;
  const { activeAccount } = useActiveAccount({ num: 0 });
  const {
    account,
    accountName,
    network,
    deriveInfo,
    wallet,
    ready,
    device,
    indexedAccount,
    vaultSettings: cachedVaultSettings,
  } = activeAccount;
  const localSecretEnvelopeCredentialId =
    getActiveWalletLocalSecretEnvelopeCredentialId(activeAccount);
  const { showUnifiedNetworkSelector } = useUnifiedNetworkSelectorTrigger({
    num: 0,
  });
  const handleNetworkSelectorShortcut = useCallback(() => {
    if (
      platformEnv.isWebDappMode ||
      accountUtils.hasNoUsableWallet({ wallet, account })
    ) {
      return;
    }
    showUnifiedNetworkSelector({
      recordNetworkHistoryEnabled: true,
      defaultTab:
        network?.isAllNetworks &&
        !accountUtils.isOthersWallet({ walletId: wallet?.id ?? '' })
          ? 'portfolio'
          : undefined,
    });
  }, [account, network?.isAllNetworks, showUnifiedNetworkSelector, wallet]);
  useShortcutsOnRouteFocused(
    EShortcutEvents.NetworkSelector,
    handleNetworkSelectorShortcut,
  );
  const [accountSelectorStorageInitDone] =
    useAccountSelectorStorageInitDoneAtom();
  const accountSelectorActiveAccountInitDone =
    useIsAccountSelectorActiveAccountInitDone(0);
  const { result: walletListResult, run: refreshWalletList } = usePromiseResult(
    () =>
      backgroundApiProxy.serviceAccount.getWallets({
        ignoreEmptySingletonWalletAccounts: true,
      }),
    [],
    {
      checkIsFocused: false,
      watchLoading: false,
    },
  );

  const approvalOwnerKey = buildOverviewOwnerKey(account?.id, network?.id);
  const { updateApprovalsInfo } = useAccountOverviewActions().current;
  const tabsRef = useRef<IAppPagerRef | null>(null);
  const homeTabsScrollToTopRef = useRef<(() => void) | undefined>(undefined);

  // Force PagerView to re-sync after bottom tab switch (freeze/unfreeze)
  const wasBlurredRef = useRef(false);
  useFocusEffect(
    useCallback(() => {
      let idleHandle: ReturnType<typeof requestIdleCallback> | undefined;
      if (wasBlurredRef.current && tabsRef.current) {
        // Force PagerView to display the correct page after freeze/unfreeze.
        // Defer until JS thread is idle to avoid blocking the first render
        // frame after tab switch, which causes black screen flicker.
        idleHandle = requestIdleCallback(() => {
          tabsRef.current?.syncCurrentPage();
        });
      }
      return () => {
        if (idleHandle !== undefined) {
          cancelIdleCallback(idleHandle);
        }
        wasBlurredRef.current = true;
      };
    }, []),
  );

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const addressType = deriveInfo?.labelKey
    ? intl.formatMessage({
        id: deriveInfo?.labelKey,
      })
    : (deriveInfo?.label ?? '');

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const [isHide, setIsHide] = useState(false);

  const result = usePromiseResult(async () => {
    if (!network) {
      return;
    }
    const [v, a] = await Promise.all([
      backgroundApiProxy.serviceNetwork.getVaultSettings({
        networkId: network?.id ?? '',
      }),
      indexedAccount
        ? backgroundApiProxy.serviceAccount.getNetworkAccountsInSameIndexedAccountIdWithDeriveTypes(
            {
              networkId: network?.id ?? '',
              indexedAccountId: indexedAccount?.id ?? '',
              excludeEmptyAccount: true,
            },
          )
        : undefined,
    ]);
    return {
      vaultSettings: v,
      networkAccounts: a,
    };
  }, [network, indexedAccount]);

  const { vaultSettings: fetchedVaultSettings, networkAccounts } =
    result.result ?? {};
  // Use cached vaultSettings from activeAccountsAtom (coldStartCache) as
  // fallback to avoid tab config change on first render.
  const vaultSettings = fetchedVaultSettings ?? cachedVaultSettings;

  const isNFTEnabled =
    // All Networks always supports NFT; for single network check vaultSettings
    network?.isAllNetworks ||
    (vaultSettings?.NFTEnabled &&
      networkUtils.getEnabledNFTNetworkIds().includes(network?.id ?? ''));

  const {
    isDeFiSupported: isDeFiEnabled,
    isPerpsSupported: isPerpsEnabled,
    perpTabShowWeb,
  } = useHomeWalletTabSupport({ network });

  const isWalletNotBackedUp = useMemo(() => {
    if (wallet && wallet.type === WALLET_TYPE_HD && !wallet.backuped) {
      return true;
    }
    return false;
  }, [wallet]);
  // Only the user's own home trades, and only with a usable wallet that is
  // backed up (until then the home offers no actions). Everywhere else the
  // page keeps its regular width, the column's 840 frame included.
  const showTradeColumn =
    dockTradeColumn &&
    sceneName === EAccountSelectorSceneName.home &&
    !accountUtils.hasNoUsableWallet({ wallet, account }) &&
    !isWalletNotBackedUp;
  const contentMaxWidthSx = showTradeColumn
    ? homePageDockedContentMaxWidthSx
    : homePageContentMaxWidthSx;

  const isBulkRevokeApprovalEnabled = useMemo(() => {
    if (wallet?.type === WALLET_TYPE_WATCHING) {
      return false;
    }

    if (network?.isAllNetworks) {
      if (
        accountUtils.isOthersAccount({
          accountId: account?.id ?? '',
        })
      ) {
        return networkUtils.isEvmNetwork({
          networkId: account?.createAtNetwork ?? '',
        });
      }
      return true;
    }

    return networksSupportBulkRevokeApproval[network?.id ?? ''] ?? false;
  }, [
    wallet?.type,
    network?.isAllNetworks,
    network?.id,
    account?.id,
    account?.createAtNetwork,
  ]);

  useEffect(() => {
    let sequence = 0;

    // Keep the risk dot from becoming stale across account/network switches.
    updateApprovalsInfo({
      ownerKey: approvalOwnerKey,
      showRiskApprovalsDot: false,
    });

    const run = async (_trigger: string) => {
      sequence += 1;
      const current = sequence;
      if (!isBulkRevokeApprovalEnabled) return;
      if (!account?.id || !network?.id) return;

      await deferHeavyWorkUntilUIIdle();
      if (current !== sequence) return;

      try {
        const shouldShowDot =
          await backgroundApiProxy.serviceApproval.shouldShowRiskApprovalsDot({
            networkId: network.id,
            accountId: account.id,
            indexedAccountId: indexedAccount?.id,
            accountAddress: account.address,
          });
        if (current !== sequence) return;
        updateApprovalsInfo({
          ownerKey: approvalOwnerKey,
          showRiskApprovalsDot: shouldShowDot,
        });
      } catch (error) {
        if (error instanceof CanceledError) {
          return;
        }
        console.error(error);
      }
    };

    const cleanup = runAfterTokensDone({
      enabled: isBulkRevokeApprovalEnabled,
      fallbackDelayMs: 12_000,
      deferWhileRefreshing: true,
      retryDelayMs: 2000,
      maxWaitMs: 30_000,
      networkId: network?.id,
      matchNetworkId: true,
      onRun: run,
    });

    const onReviewed = (review: {
      accountId: string;
      networkId: string;
      indexedAccountId?: string;
    }) => {
      if (
        review.accountId === account?.id &&
        review.networkId === network?.id
      ) {
        sequence += 1;
        updateApprovalsInfo({
          ownerKey: approvalOwnerKey,
          showRiskApprovalsDot: false,
        });
      } else if (
        review.accountId === account?.id ||
        (review.indexedAccountId &&
          review.indexedAccountId === indexedAccount?.id)
      ) {
        void run('reviewed');
      }
    };
    appEventBus.on(EAppEventBusNames.RiskApprovalsReviewed, onReviewed);
    return () => {
      sequence += 1;
      appEventBus.off(EAppEventBusNames.RiskApprovalsReviewed, onReviewed);
      cleanup();
    };
  }, [
    account?.address,
    account?.id,
    approvalOwnerKey,
    indexedAccount?.id,
    isBulkRevokeApprovalEnabled,
    network?.id,
    updateApprovalsInfo,
  ]);

  const isRequiredValidation = vaultSettings?.validationRequired;
  const softwareAccountDisabled = vaultSettings?.softwareAccountDisabled;
  const supportedDeviceTypes = vaultSettings?.supportedDeviceTypes;
  const watchingAccountEnabled = vaultSettings?.watchingAccountEnabled;
  const { enableAfterCreate, onCreateDone } = useHomeMoneroAccountCreation();

  const emptyAccountView = useMemo(
    () => (
      <EmptyAccount
        autoCreateAddress={!enableAfterCreate}
        createAllDeriveTypes
        createAllEnabledNetworks={!enableAfterCreate}
        createAddressLabel={
          enableAfterCreate
            ? intl.formatMessage({ id: ETranslations.global_enable })
            : undefined
        }
        onCreateDone={enableAfterCreate ? onCreateDone : undefined}
        onCreateAddress={
          network?.isAllNetworks
            ? () =>
                showUnifiedNetworkSelector({
                  recordNetworkHistoryEnabled: true,
                  defaultTab: 'portfolio',
                })
            : undefined
        }
        name={accountName}
        chain={network?.name ?? ''}
        type={
          (deriveInfo?.labelKey
            ? intl.formatMessage({
                id: deriveInfo?.labelKey,
              })
            : deriveInfo?.label) ?? ''
        }
      />
    ),
    [
      accountName,
      deriveInfo?.label,
      deriveInfo?.labelKey,
      enableAfterCreate,
      intl,
      network?.isAllNetworks,
      network?.name,
      onCreateDone,
      showUnifiedNetworkSelector,
    ],
  );

  // Web alerts sit next to TabPageHeader so they do not scroll through the
  // sticky tab bar. Native alerts belong to the collapsible header and move
  // away with the rest of its content.
  const homeHeaderLayout = useHomeHeaderLayout();
  const { fontScale } = useTabSceneWindow();
  const availableWidth = useTabContainerWidth();
  const safeAreaInsets = useSafeAreaInsets();
  const { isInternetReachable } = useNetInfo();
  const contentWidth =
    typeof availableWidth === 'number'
      ? Math.min(availableWidth, HOME_PAGE_CONTENT_MAX_WIDTH)
      : 0;
  const geometryKey = [
    platformEnv.isNativeIOS ? 'ios' : 'android',
    platformEnv.isNativeIOS26Plus,
    availableWidth,
    contentWidth,
    intl.locale,
    fontScale,
    fs(1),
    s(1),
    I18nManager.isRTL,
    isSmallScreen,
    sceneName,
  ].join(':');
  const sharedHeaderKey = [
    // v2: the phone header moved the account name above the balance.
    'shared-v2',
    geometryKey,
    homeHeaderLayout.variant,
    wallet?.type === WALLET_TYPE_WATCHING,
    !isInternetReachable,
  ].join(':');
  const isHeaderSyncLoading = useIsAccountSelectorSyncLoading(0);
  const fixedHeaderKey = [
    // v2: the phone header is one row (profile avatar, search, network).
    'fixed-v2',
    geometryKey,
    safeAreaInsets.top,
    safeAreaInsets.left,
    safeAreaInsets.right,
    accountUtils.hasNoUsableWallet({ wallet, account }),
    isHeaderSyncLoading,
  ].join(':');
  const homeScrollOwnerKey = `${wallet?.id ?? ''}-${
    account?.indexedAccountId ?? account?.id ?? ''
  }`;
  const measurementIdentity = JSON.stringify([
    wallet?.id,
    account?.id,
    indexedAccount?.id,
    network?.id,
    activeAccount.deriveType,
    sharedHeaderKey,
    fixedHeaderKey,
  ]);
  const initialHeaderHeight = homeHeaderLayout.nativeMinHeight ?? 182;
  // First-frame hint until the header is measured: one 56 row under the top
  // inset (8 when there is none, as the row's own margin).
  const initialFixedHeight = (safeAreaInsets.top || 8) + 56;
  const [headerGeometry, setHeaderGeometry] = useState(() => ({
    identity: measurementIdentity,
    generation: 0,
    sharedHeight: readHomeHeaderHeight(sharedHeaderKey) ?? initialHeaderHeight,
    fixedHeight: readHomeHeaderHeight(fixedHeaderKey) ?? initialFixedHeight,
  }));
  if (headerGeometry.identity !== measurementIdentity) {
    setHeaderGeometry({
      identity: measurementIdentity,
      generation: headerGeometry.generation + 1,
      sharedHeight:
        readHomeHeaderHeight(sharedHeaderKey) ?? initialHeaderHeight,
      fixedHeight: readHomeHeaderHeight(fixedHeaderKey) ?? initialFixedHeight,
    });
  }
  const measurementGeneration = headerGeometry.generation;
  const activeMeasurementRef = useRef<{
    identity: string;
    generation: number;
    fullLayoutReceived: boolean;
    fixedLayoutReceived: boolean;
  } | null>(null);
  useLayoutEffect(() => {
    const measurement = {
      identity: measurementIdentity,
      generation: measurementGeneration,
      fullLayoutReceived: false,
      fixedLayoutReceived: false,
    };
    activeMeasurementRef.current = measurement;
    return () => {
      if (activeMeasurementRef.current === measurement) {
        activeMeasurementRef.current = null;
      }
    };
  }, [measurementIdentity, measurementGeneration]);
  // Held while a header part animates its height (see homeHeaderMotion).
  const pendingSharedHeight = useRef<number | undefined>(undefined);
  const nativeHeaderRef = useRef<ViewInstance>(null);
  const nativeFixedHeaderRef = useRef<ViewInstance | null>(null);
  const updateHeaderHeight = useCallback(
    (region: 'shared' | 'fixed', rawHeight: number) => {
      const current = activeMeasurementRef.current;
      if (
        !platformEnv.isNative ||
        !current ||
        current.identity !== measurementIdentity ||
        current.generation !== measurementGeneration ||
        !Number.isFinite(rawHeight) ||
        rawHeight <= 0
      )
        return;
      const height = Math.ceil(rawHeight);
      if (region === 'shared' && isHomeHeaderInMotion()) {
        pendingSharedHeight.current = height;
        return;
      }
      setHeaderGeometry((previous) => {
        if (
          previous.identity !== measurementIdentity ||
          previous.generation !== measurementGeneration
        )
          return previous;
        const field = region === 'shared' ? 'sharedHeight' : 'fixedHeight';
        return previous[field] === height
          ? previous
          : { ...previous, [field]: height };
      });
      const key = region === 'shared' ? sharedHeaderKey : fixedHeaderKey;
      try {
        if (readHomeHeaderHeight(key) !== height)
          homeHeaderLayoutCache.set(key, height);
      } catch {
        // Persistence is only a first-frame hint; the live layout remains authoritative.
      }
    },
    [
      measurementIdentity,
      measurementGeneration,
      sharedHeaderKey,
      fixedHeaderKey,
    ],
  );
  const updateHeaderHeightRef = useRef(updateHeaderHeight);
  updateHeaderHeightRef.current = updateHeaderHeight;
  // Subscribed once: the motion usually ends in the commit that changes the
  // header variant, after a re-subscription's cleanup and before its setup,
  // and the held height would be lost.
  useEffect(
    () =>
      subscribeHomeHeaderMotion(() => {
        if (isHomeHeaderInMotion()) return;
        const height = pendingSharedHeight.current;
        pendingSharedHeight.current = undefined;
        if (height !== undefined)
          updateHeaderHeightRef.current('shared', height);
      }),
    [],
  );
  const handleFullHeaderLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const current = activeMeasurementRef.current;
      if (
        current?.identity !== measurementIdentity ||
        current.generation !== measurementGeneration ||
        !Number.isFinite(event.nativeEvent.layout.height) ||
        event.nativeEvent.layout.height <= 0 ||
        !Number.isFinite(event.nativeEvent.layout.width) ||
        Math.abs(event.nativeEvent.layout.width - contentWidth) > 1
      )
        return;
      current.fullLayoutReceived = true;
      updateHeaderHeight('shared', event.nativeEvent.layout.height);
    },
    [
      measurementIdentity,
      measurementGeneration,
      contentWidth,
      updateHeaderHeight,
    ],
  );
  useLayoutEffect(() => {
    nativeHeaderRef.current?.measure((_x, _y, width, height) => {
      const current = activeMeasurementRef.current;
      if (
        current?.identity === measurementIdentity &&
        current.generation === measurementGeneration &&
        !current.fullLayoutReceived &&
        Math.abs(width - contentWidth) <= 1
      ) {
        updateHeaderHeight('shared', height);
      }
    });
  }, [
    measurementIdentity,
    measurementGeneration,
    contentWidth,
    updateHeaderHeight,
  ]);
  const nativeHeaderHeightHint = headerGeometry.sharedHeight;
  const renderHeader = useCallback(
    () => (
      <Stack
        {...contentMaxWidthSx}
        ref={platformEnv.isNative ? nativeHeaderRef : undefined}
        onLayout={platformEnv.isNative ? handleFullHeaderLayout : undefined}
      >
        {platformEnv.isNative ? (
          <HomeHeaderGesture onRefresh={onHomePageRefresh}>
            <HomeAlerts />
          </HomeHeaderGesture>
        ) : null}
        <HomeHeaderContainer layout={homeHeaderLayout} />
      </Stack>
    ),
    [contentMaxWidthSx, handleFullHeaderLayout, homeHeaderLayout],
  );

  // Rendered on web only. On native the equivalent lives inside the history
  // list's ListHeaderComponent so its height stays inside the list's measurer.
  const renderSubHeader = useCallback(
    () => (
      <Stack {...contentMaxWidthSx}>
        <HistoryTabNotificationAlertSlot />
      </Stack>
    ),
    [contentMaxWidthSx],
  );

  const accountPaneKey = [
    wallet?.id,
    indexedAccount?.id,
    account?.id,
    network?.id,
    activeAccount.deriveType,
  ].join('|');
  const tabConfigs = useMemo(() => {
    return [
      {
        id: EHomeWalletTab.Portfolio,
        name: intl.formatMessage({
          id: ETranslations.dexmarket_spot,
        }),
        testID: HomeTestIDs.tabPortfolio,
        component: <PortfolioContainerWithProvider />,
      },
      isPerpsEnabled
        ? {
            id: EHomeWalletTab.Perps,
            name: intl.formatMessage({
              id: ETranslations.global_perp,
            }),
            testID: HomeTestIDs.tabPerps,
            component: (
              <HomeTabContentMaxWidth>
                <Suspense
                  fallback={
                    platformEnv.isNative ? (
                      <PerpsSuspenseTrace />
                    ) : (
                      <Stack
                        flex={1}
                        justifyContent="center"
                        alignItems="center"
                      >
                        <Spinner size="large" />
                      </Stack>
                    )
                  }
                >
                  <PerpsContainer />
                </Suspense>
              </HomeTabContentMaxWidth>
            ),
          }
        : undefined,
      isDeFiEnabled
        ? {
            id: EHomeWalletTab.DeFi,
            name: intl.formatMessage({
              id: ETranslations.global_earn,
            }),
            testID: HomeTestIDs.tabDefi,
            component: <DeFiContainerWithProvider key={accountPaneKey} />,
          }
        : undefined,
      isNFTEnabled
        ? {
            id: EHomeWalletTab.NFT,
            name: intl.formatMessage({
              id: ETranslations.global_nft,
            }),
            testID: HomeTestIDs.tabNFT,
            component: (
              <HomeTabContentMaxWidth>
                <NFTListContainerWithProvider key={accountPaneKey} />
              </HomeTabContentMaxWidth>
            ),
          }
        : undefined,
      {
        id: EHomeWalletTab.History,
        name: intl.formatMessage({
          id: ETranslations.global_history,
        }),
        testID: HomeTestIDs.tabHistory,
        component: (
          <HomeTabContentMaxWidth>
            <TxHistoryListContainerWithProvider key={accountPaneKey} />
          </HomeTabContentMaxWidth>
        ),
      },
    ].filter(Boolean);
  }, [accountPaneKey, intl, isDeFiEnabled, isNFTEnabled, isPerpsEnabled]);

  const pagerTabConfigs = useMemo(
    () =>
      tabConfigs.filter(
        (tab) => !(perpTabShowWeb && tab.id === EHomeWalletTab.Perps),
      ),
    [perpTabShowWeb, tabConfigs],
  );

  const tabTestIDMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const tab of tabConfigs) {
      if (tab.testID) {
        map[tab.name] = tab.testID;
      }
    }
    return map;
  }, [tabConfigs]);

  const switchToPerpsWebTab = useCallback(() => {
    setPerpPageEnterSource(EPerpPageEnterSource.Home);
    navigation.switchTab(ETabRoutes.WebviewPerpTrade);
  }, [navigation]);

  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null);
  const portalRefCallback = useCallback((el: HTMLDivElement | null) => {
    setPortalTarget((prev) => (prev === el ? prev : el));
  }, []);

  const [stickyHost, setStickyHost] = useState<HTMLElement | null>(null);
  // The ref lands on a zero-height node after the pager's DOM tab bar; its
  // parent is the pager's sticky content (tab bar + this node), whose box is
  // what sticky consumers measure.
  const stickyHostRefCallback = useCallback((el: unknown) => {
    const next =
      typeof HTMLElement !== 'undefined' && el instanceof HTMLElement
        ? el.parentElement
        : null;
    setStickyHost((prev) => (prev === next ? prev : next));
  }, []);

  const initialTabName = pagerTabConfigs[0]?.name ?? '';
  const [activeTabName, setActiveTabName] = useState(initialTabName);
  const initialTabId = pagerTabConfigs[0]?.id;
  const [activeTabId, setActiveTabId] = useState<EHomeWalletTab | undefined>(
    initialTabId,
  );
  const [mountedHomeTabIds, setMountedHomeTabIds] = useState<
    Set<EHomeWalletTab>
  >(() => (initialTabId ? new Set([initialTabId]) : new Set()));
  const lastDisplayableTabNameRef = useRef(initialTabName);
  debugPerpsChain('home.render', {
    activeTabId,
    perpsMounted: mountedHomeTabIds.has(EHomeWalletTab.Perps),
  });
  useLayoutEffect(() => {
    debugPerpsChain('home.commit', {
      activeTabId,
      perpsMounted: mountedHomeTabIds.has(EHomeWalletTab.Perps),
    });
  }, [activeTabId, mountedHomeTabIds]);

  const handleTabPrepare = useCallback(
    ({ tabId }: { tabId: EHomeWalletTab }) => {
      if (!pagerTabConfigs.some((tab) => tab.id === tabId)) return;
      debugPerpsChain('home.tabPrepare', { tabId, activeTabId });
      // Preparing a swipe target must not change the selected business tab.
      setMountedHomeTabIds((prev) => {
        if (prev.has(tabId)) return prev;
        const next = new Set(prev);
        next.add(tabId);
        return next;
      });
    },
    [activeTabId, pagerTabConfigs],
  );

  useEffect(() => {
    setActiveTabName((prev) =>
      pagerTabConfigs.some((tab) => tab.name === prev)
        ? prev
        : (pagerTabConfigs[0]?.name ?? ''),
    );
    setActiveTabId((prev) =>
      pagerTabConfigs.some((tab) => tab.id === prev)
        ? prev
        : pagerTabConfigs[0]?.id,
    );
    const lastDisplayableTab = pagerTabConfigs.find(
      (tab) => tab.name === lastDisplayableTabNameRef.current,
    );
    if (!lastDisplayableTab) {
      lastDisplayableTabNameRef.current = pagerTabConfigs[0]?.name ?? '';
    }
  }, [pagerTabConfigs]);

  useEffect(() => {
    if (!perpTabShowWeb || activeTabId !== EHomeWalletTab.Perps) {
      return;
    }
    const fallbackTabName = pagerTabConfigs[0]?.name;
    if (fallbackTabName) {
      tabsRef.current?.jumpToTab(fallbackTabName);
    }
  }, [activeTabId, perpTabShowWeb, pagerTabConfigs]);

  // Network changes can remove the focused page. Move to an existing page
  // explicitly so the active tab and pager stay aligned.
  useEffect(() => {
    if (pagerTabConfigs.some((tab) => tab.name === activeTabName)) {
      return;
    }
    const fallbackTabName = pagerTabConfigs[0]?.name;
    if (fallbackTabName) {
      tabsRef.current?.jumpToTab(fallbackTabName);
    }
  }, [activeTabName, pagerTabConfigs]);

  useEffect(() => {
    if (!activeTabId) {
      return;
    }
    setMountedHomeTabIds((prev) => {
      if (prev.has(activeTabId)) {
        return prev;
      }
      const next = new Set(prev);
      next.add(activeTabId);
      return next;
    });
  }, [activeTabId]);

  const nativeTabsTheme = useTheme();
  const [nativeToolbarItems, setNativeToolbarItems] = useState<
    Partial<Record<EHomeWalletTab, CollapsiblePagerToolbarItem>>
  >({});
  const [nativeToolbarPress, setNativeToolbarPress] = useState<{
    event: CollapsiblePagerToolbarPress;
    ownerKey: string;
    consumed?: boolean;
  }>();
  useEffect(() => setNativeToolbarPress(undefined), [homeScrollOwnerKey]);
  const handleNativeToolbarConfig = useCallback<IHomeNativeToolbar['onConfig']>(
    (key, item) => {
      setNativeToolbarItems((current) => {
        if (!item && !current[key]) return current;
        const next = { ...current };
        if (item) next[key] = item;
        else delete next[key];
        return next;
      });
    },
    [],
  );
  // The settings panel reports the request it handled. Keeping the consumed
  // flag on this owner (instead of the remounting pager subtree) prevents the
  // same request from reopening a closed panel when the auth wrapper rebuilds
  // the pager for the same wallet / account owner.
  const handleNativeToolbarPressConsumed = useCallback<
    NonNullable<IHomeNativeToolbar['onPressConsumed']>
  >((event) => {
    setNativeToolbarPress((current) => {
      if (!current || current.event !== event || current.consumed) {
        return current;
      }
      return { ...current, consumed: true };
    });
  }, []);
  const nativeToolbar = useMemo<IHomeNativeToolbar>(() => {
    const ownedPress =
      nativeToolbarPress?.ownerKey === homeScrollOwnerKey
        ? nativeToolbarPress
        : undefined;
    return {
      onConfig: handleNativeToolbarConfig,
      onPressConsumed: handleNativeToolbarPressConsumed,
      press: ownedPress?.event,
      pressConsumed: ownedPress?.consumed,
    };
  }, [
    handleNativeToolbarConfig,
    handleNativeToolbarPressConsumed,
    nativeToolbarPress,
    homeScrollOwnerKey,
  ]);
  // Every platform and width draws Home tabs through the pager's native tab
  // bar (a DOM tab bar on web): text tabs on small screens, pills elsewhere.
  const nativeTabBar = useMemo<CollapsiblePagerNativeTabBarConfig>(() => {
    // Native resolves bundled faces by name. The web DOM tab bar needs the
    // @font-face family stack instead; a bare native face name has no web
    // match and falls back to the browser's default serif font.
    const tabFontFamily = platformEnv.isNative
      ? BRAND_FONT_NATIVE_FAMILY.medium
      : webFontFamily;
    const activeTabFontFamily = platformEnv.isNative
      ? BRAND_FONT_NATIVE_FAMILY.semibold
      : webFontFamily;
    const toolbar: Record<string, CollapsiblePagerToolbarItem> = {};
    for (const [key, item] of Object.entries(nativeToolbarItems)) {
      toolbar[key] = {
        ...item,
        iconColor: nativeTabsTheme.iconSubdued.val,
        selectedBackgroundColor: nativeTabsTheme.bgStrong.val,
        hoverBackgroundColor: nativeTabsTheme.bgHover.val,
        pressedBackgroundColor: nativeTabsTheme.bgActive.val,
        size: TAB_TOOLBAR_BUTTON_SIZE,
        iconSize: s(24),
        contentWidth: TAB_TOOLBAR_CONTENT_WIDTH,
        trailingInset:
          !platformEnv.isNative && !isSmallScreen
            ? TAB_TOOLBAR_FLUSH_TRAILING_INSET
            : TAB_TOOLBAR_TRAILING_INSET,
      };
    }
    return {
      controlled: true,
      selectedKey: activeTabId,
      toolbar,
      items: tabConfigs.map((tab) => ({
        key: tab.id,
        title: tab.name,
        testID: tabTestIDMap[tab.name],
      })),
      style: isSmallScreen
        ? {
            variant: 'text',
            height: TAB_BAR_HEIGHT,
            contentPaddingHorizontal: s(10),
            itemSpacing: 0,
            fontSize: fs(18),
            fontFamily: tabFontFamily,
            activeFontFamily: activeTabFontFamily,
            backgroundColor: nativeTabsTheme.bgApp.val,
            activeTextColor: nativeTabsTheme.text.val,
            inactiveTextColor: nativeTabsTheme.textSubdued.val,
          }
        : {
            // Matches the former JS pill TabBar: $bodyLgMedium labels with
            // px $3.5 / py $1.5 items, $2 gaps and py $2 around the row.
            variant: 'pill',
            height: TAB_BAR_HEIGHT,
            contentPaddingHorizontal: s(20),
            contentPaddingVertical: s(8),
            itemSpacing: s(8),
            itemPaddingHorizontal: s(14),
            fontSize: fs(16),
            fontFamily: tabFontFamily,
            backgroundColor: nativeTabsTheme.bgApp.val,
            // Web: the selected pill is a light gray chip with the regular
            // label color, so the balance stays the page's darkest element.
            // The other labels are subdued, so the selection does not rest on
            // the chip's faint gray alone. Native tablets keep the inverse
            // pill.
            activeTextColor: platformEnv.isNative
              ? nativeTabsTheme.textInverse.val
              : nativeTabsTheme.text.val,
            inactiveTextColor: platformEnv.isNative
              ? nativeTabsTheme.text.val
              : nativeTabsTheme.textSubdued.val,
            indicatorColor: platformEnv.isNative
              ? nativeTabsTheme.bgPrimary.val
              : nativeTabsTheme.bgActive.val,
            itemHoverBackgroundColor: nativeTabsTheme.bgHover.val,
            itemPressedBackgroundColor: nativeTabsTheme.bgActive.val,
            contentMaxWidth: showTradeColumn
              ? HOME_PAGE_DOCKED_CONTENT_MAX_WIDTH
              : HOME_PAGE_CONTENT_MAX_WIDTH,
            // Pill tabs switch instantly, as the 6.6.4 JS pill tab bar did.
            indicatorAnimationEnabled: false,
          },
    };
  }, [
    isSmallScreen,
    nativeToolbarItems,
    nativeTabsTheme,
    activeTabId,
    tabConfigs,
    tabTestIDMap,
    showTradeColumn,
  ]);
  const handleNativeTextTabPress = useCallback<
    NonNullable<IHomeNativePagerProps['onNativeTabPress']>
  >(
    ({ nativeEvent }) => {
      const tab = tabConfigs.find((item) => item.id === nativeEvent.key);
      if (!tab) return;
      setNativeToolbarPress(undefined);
      if (perpTabShowWeb && tab.id === EHomeWalletTab.Perps) {
        switchToPerpsWebTab();
        return;
      }
      setActiveTabName(tab.name);
      setActiveTabId(tab.id);
      lastDisplayableTabNameRef.current = tab.name;
      tabsRef.current?.jumpToTab(tab.name);
    },
    [tabConfigs, perpTabShowWeb, switchToPerpsWebTab],
  );
  const handleNativeToolbarPress = useCallback<
    NonNullable<IHomeNativePagerProps['onNativeToolbarPress']>
  >(
    ({ nativeEvent }) => {
      if (nativeEvent.key === activeTabId)
        setNativeToolbarPress({
          event: nativeEvent,
          ownerKey: homeScrollOwnerKey,
        });
    },
    [activeTabId, homeScrollOwnerKey],
  );

  const renderTabBar = useCallback(() => {
    const settings = (
      <TabHeaderSettings
        key={homeScrollOwnerKey}
        focusedTab={
          tabConfigs.find((tab) => tab.id === activeTabId)?.name ?? ''
        }
        nativeToolbar={nativeToolbar}
      />
    );
    if (platformEnv.isNative) {
      return (
        <>
          {/* The native tab bar draws the visible tabs and filter buttons, so
              reserve the same height here. The React sticky content then
              matches the pager's sticky geometry instead of reporting a
              zero-height bar to the scroll containers. */}
          <Stack
            pointerEvents="none"
            height={nativeTabBar.style?.height ?? 0}
          />
          {settings}
        </>
      );
    }
    // Web: the pager renders its DOM tab bar right above this node inside the
    // sticky slot, so this node adds no height. Its parent is that sticky
    // content and serves as the sticky host; the portal sits just below the
    // tab bar, inside the same centered max-width as the page content.
    return (
      <YStack ref={stickyHostRefCallback as any}>
        <Stack position="relative" {...contentMaxWidthSx}>
          <div
            ref={portalRefCallback}
            style={{
              position: 'absolute',
              top: '100%',
              left: 0,
              right: 0,
              zIndex: 1,
            }}
          />
        </Stack>
        {settings}
      </YStack>
    );
  }, [
    nativeToolbar,
    nativeTabBar,
    activeTabId,
    homeScrollOwnerKey,
    portalRefCallback,
    stickyHostRefCallback,
    tabConfigs,
    contentMaxWidthSx,
  ]);

  const handleTabChange = useCallback(
    (data: { tabName: string }) => {
      debugPerpsChain('home.tabChange', { name: data.tabName });
      setNativeToolbarPress(undefined);
      const nextTab = tabConfigs.find((tab) => tab.name === data.tabName);
      if (perpTabShowWeb && nextTab?.id === EHomeWalletTab.Perps) {
        switchToPerpsWebTab();
        const fallbackTabName =
          lastDisplayableTabNameRef.current || pagerTabConfigs[0]?.name;
        if (fallbackTabName && fallbackTabName !== data.tabName) {
          tabsRef.current?.jumpToTab(fallbackTabName);
        }
        return;
      }
      setActiveTabName(nextTab?.name ?? data.tabName);
      setActiveTabId(nextTab?.id);
      lastDisplayableTabNameRef.current = nextTab?.name ?? data.tabName;
    },
    [perpTabShowWeb, switchToPerpsWebTab, tabConfigs, pagerTabConfigs],
  );

  // Start a switched account at the top of every pane. This is the same
  // identity the container used to be keyed on (wallet + indexedAccountId,
  // account.id for Others wallets), so a pure network switch keeps its scroll
  // position exactly as before. Layout effect: the reset lands in the same
  // frame as the replayed token list, not one frame after it.
  const prevHomeScrollOwnerKeyRef = useRef(homeScrollOwnerKey);
  useLayoutEffect(() => {
    if (prevHomeScrollOwnerKeyRef.current === homeScrollOwnerKey) {
      return;
    }
    prevHomeScrollOwnerKeyRef.current = homeScrollOwnerKey;
    homeTabsScrollToTopRef.current?.();
  }, [homeScrollOwnerKey]);

  const stickyHeaderCtx = useMemo(
    () => ({
      portalTarget,
      stickyHost,
      activeTabName,
      activeTabId,
    }),
    [portalTarget, stickyHost, activeTabName, activeTabId],
  );

  const tabPageHeight = headerGeometry.fixedHeight;
  const handleTabPageLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const current = activeMeasurementRef.current;
      const { width, height } = event.nativeEvent.layout;
      if (
        current?.identity !== measurementIdentity ||
        current.generation !== measurementGeneration ||
        !Number.isFinite(width) ||
        Math.abs(width - contentWidth) > 1 ||
        !Number.isFinite(height) ||
        height <= 20
      )
        return;
      current.fixedLayoutReceived = true;
      updateHeaderHeight('fixed', event.nativeEvent.layout.height - 20);
    },
    [
      measurementIdentity,
      measurementGeneration,
      contentWidth,
      updateHeaderHeight,
    ],
  );
  const handleOuterHeaderHostRef = useCallback((node: ViewInstance | null) => {
    nativeFixedHeaderRef.current = node;
    if (!__DEV__ || !platformEnv.isNativeIOS) return;
    debugHomeVisual('fixed-header-host', {
      slot: 'outer',
      attached: Boolean(node),
    });
  }, []);
  const handlePagerHeaderHostRef = useCallback((node: ViewInstance | null) => {
    nativeFixedHeaderRef.current = node;
    if (!__DEV__ || !platformEnv.isNativeIOS) return;
    debugHomeVisual('fixed-header-host', {
      slot: 'pager',
      attached: Boolean(node),
    });
  }, []);
  const { result: accountNetworkNotSupported } = usePromiseResult(
    async () => {
      if (!network?.id || (!wallet?.id && !account?.id)) return undefined;
      const checkResult =
        await backgroundApiProxy.serviceAccount.checkAccountNetworkNotSupported(
          {
            walletId: wallet?.id,
            accountId: account?.id,
            accountImpl: account?.impl,
            activeNetworkId: network.id,
            featuresInfoCache: device?.featuresInfo,
          },
        );

      return !!checkResult?.networkImpl;
    },
    [account?.id, account?.impl, wallet?.id, network?.id, device?.featuresInfo],
    { initResult: undefined },
  );
  const hasNativePager =
    platformEnv.isNative &&
    !isWalletNotBackedUp &&
    !accountNetworkNotSupported &&
    !(
      softwareAccountDisabled &&
      accountUtils.isHdWallet({ walletId: wallet?.id ?? '' })
    ) &&
    !(
      supportedDeviceTypes &&
      device?.deviceType &&
      !supportedDeviceTypes.includes(device.deviceType)
    ) &&
    !(
      !account &&
      (network?.isAllNetworks ||
        !(
          vaultSettings?.mergeDeriveAssetsEnabled &&
          networkAccounts?.networkAccounts?.length
        ))
    );
  const supportsIos26ScrollEdge = platformEnv.isNativeIOS26Plus === true;
  const [topEdgeCapability, setTopEdgeCapability] = useState({
    ownerKey: '',
    available: false,
  });
  const carryTopEdgeCapability = Boolean(
    supportsIos26ScrollEdge &&
    topEdgeCapability.available &&
    topEdgeCapability.ownerKey !== homeScrollOwnerKey &&
    hasNativePager &&
    ready &&
    wallet?.id &&
    account?.id &&
    !isRequiredValidation,
  );
  if (carryTopEdgeCapability) {
    // Native availability is unchanged by an account switch. Transfer it before
    // committing the replacement pager so its fixed overlay stays mounted.
    setTopEdgeCapability({ ownerKey: homeScrollOwnerKey, available: true });
  }
  const topEdgeActive =
    supportsIos26ScrollEdge &&
    topEdgeCapability.available &&
    topEdgeCapability.ownerKey === homeScrollOwnerKey;
  useEffect(() => {
    debugHomeVisual('home-edge-state', {
      supportsIos26ScrollEdge,
      available: topEdgeCapability.available,
      topEdgeActive,
      ready: Boolean(ready),
      hasNativePager: Boolean(hasNativePager),
      overlayHeight: tabPageHeight,
    });
  }, [
    supportsIos26ScrollEdge,
    topEdgeCapability.available,
    topEdgeActive,
    ready,
    hasNativePager,
    tabPageHeight,
  ]);

  const tabs = useMemo(() => {
    if (isWalletNotBackedUp) {
      return (
        <Keyboard.AwareScrollView
          style={{ flex: 1 }}
          nestedScrollEnabled={platformEnv.isNativeAndroid}
          refreshControl={
            platformEnv.isNative ? (
              <PullToRefresh onRefresh={onHomePageRefresh} />
            ) : undefined
          }
          contentContainerStyle={{ paddingBottom: tabBarHeight }}
          bottomOffset={KEYBOARD_AWARE_SCROLL_BOTTOM_OFFSET}
        >
          {renderHeader()}
          <NotBackedUpEmpty />
        </Keyboard.AwareScrollView>
      );
    }
    // Native resets page offsets by remounting for a new scroll owner; web
    // keeps its panes mounted and resets offsets through the bridge above.
    // A remount or a network change can remove the previously active page,
    // so seed either pager with a name that exists in the current page set.
    const seedTabName = pagerTabConfigs.some(
      (tab) => tab.name === activeTabName,
    )
      ? activeTabName
      : pagerTabConfigs[0]?.name;
    if (platformEnv.isNative) {
      return (
        <HomeNativePager
          // Native page offsets have no reset command; reset only for a new owner.
          key={homeScrollOwnerKey}
          ref={tabsRef}
          tabs={pagerTabConfigs.map((tab) => {
            if (tab.id === EHomeWalletTab.Portfolio) {
              return {
                ...tab,
                component: (
                  <>
                    <HomeTabsScrollToTopBridge
                      scrollToTopRef={homeTabsScrollToTopRef}
                    />
                    {tab.component}
                  </>
                ),
              };
            }
            return {
              ...tab,
              component:
                activeTabId === tab.id || mountedHomeTabIds.has(tab.id)
                  ? tab.component
                  : null,
            };
          })}
          initialTabName={seedTabName}
          headerHeightHint={nativeHeaderHeightHint}
          headerLayoutKey={String(measurementGeneration)}
          topOverlayHeightHint={tabPageHeight}
          renderHeader={renderHeader}
          topEdgeActive={topEdgeActive}
          onTopScrollEdgeCapability={(available) =>
            setTopEdgeCapability((current) => {
              debugHomeVisual('capability-to-home', {
                available,
                currentAvailable: current.available,
                sameOwner: current.ownerKey === homeScrollOwnerKey,
              });
              if (available) {
                return { ownerKey: homeScrollOwnerKey, available: true };
              }
              return current.ownerKey === homeScrollOwnerKey
                ? { ownerKey: homeScrollOwnerKey, available: false }
                : current;
            })
          }
          topOverlay={
            topEdgeActive ? (
              <Stack h={tabPageHeight}>
                <YStack
                  ref={handlePagerHeaderHostRef}
                  position="absolute"
                  top={-20}
                  left={0}
                  bg="transparent"
                  pt="$5"
                  width="100%"
                  onLayout={handleTabPageLayout}
                >
                  <TabPageHeader
                    sceneName={sceneName}
                    tabRoute={ETabRoutes.Home}
                  />
                </YStack>
              </Stack>
            ) : undefined
          }
          nativeTabBar={nativeTabBar}
          onNativeTabPress={handleNativeTextTabPress}
          onNativeToolbarPress={handleNativeToolbarPress}
          renderTabBar={renderTabBar}
          onTabChange={handleTabChange}
          onTabPrepare={handleTabPrepare}
        />
      );
    }
    return (
      <HomeNativePager
        ref={tabsRef}
        initialTabName={seedTabName}
        renderHeader={renderHeader}
        nativeTabBar={nativeTabBar}
        onNativeTabPress={handleNativeTextTabPress}
        onNativeToolbarPress={handleNativeToolbarPress}
        renderTabBar={renderTabBar}
        renderSubHeader={renderSubHeader}
        onTabChange={handleTabChange}
        onTabPrepare={handleTabPrepare}
        tabs={pagerTabConfigs.map((tab) => ({
          ...tab,
          component: (
            <>
              {tab.id === EHomeWalletTab.Portfolio ? (
                <HomeTabsScrollToTopBridge
                  scrollToTopRef={homeTabsScrollToTopRef}
                />
              ) : null}
              <FreezeInactiveHomeTab
                tabName={tab.name}
                pressedTabName={activeTabName}
                keepActive={tab.id === EHomeWalletTab.Portfolio}
                ownerKey={
                  tab.id === EHomeWalletTab.Portfolio
                    ? homeScrollOwnerKey
                    : undefined
                }
              >
                {tab.id === EHomeWalletTab.Portfolio ||
                tab.id === EHomeWalletTab.Perps ||
                activeTabId === tab.id ||
                mountedHomeTabIds.has(tab.id) ? (
                  tab.component
                ) : (
                  <Stack flex={1} />
                )}
              </FreezeInactiveHomeTab>
            </>
          ),
        }))}
      />
    );
  }, [
    nativeTabBar,
    handleNativeTextTabPress,
    handleNativeToolbarPress,
    tabBarHeight,
    isWalletNotBackedUp,
    renderHeader,
    renderTabBar,
    handleTabChange,
    renderSubHeader,
    pagerTabConfigs,
    activeTabName,
    activeTabId,
    mountedHomeTabIds,
    handleTabPrepare,
    homeScrollOwnerKey,
    nativeHeaderHeightHint,
    measurementGeneration,
    topEdgeActive,
    tabPageHeight,
    handleTabPageLayout,
    handlePagerHeaderHostRef,
    sceneName,
  ]);

  const handleSwitchWalletHomeTab = useCallback(
    (payload: { id: EHomeWalletTab }) => {
      if (perpTabShowWeb && payload.id === EHomeWalletTab.Perps) {
        switchToPerpsWebTab();
        return;
      }
      const nextTab = tabConfigs.find((i) => i.id === payload.id);
      if (nextTab) {
        // Same press-ahead update as the tab bar: the target pane must thaw
        // before the pager starts sliding towards it (see
        // FreezeInactiveHomeTab).
        setActiveTabName(nextTab.name);
        setActiveTabId(nextTab.id);
        lastDisplayableTabNameRef.current = nextTab.name;
        tabsRef.current?.jumpToTab(nextTab.name);
      }
    },
    [perpTabShowWeb, switchToPerpsWebTab, tabConfigs],
  );

  useEffect(() => {
    void Icon.prefetch(
      'ArrowTopOutline',
      'ArrowBottomOutline',
      'DotHorOutline',
      'SearchOutline',
      'BellOutline',
    );
  }, []);

  useEffect(() => {
    const clearCache = async () => {
      await backgroundApiProxy.serviceAccount.clearAccountNameFromAddressCache();
    };
    // Keep the no-wallet gate's wallet list fresh: it feeds
    // shouldShowNoWalletContent, and a stale mount-time list can hold Home on
    // the blank fallback after wallets are removed while mounted.
    const refreshWalletListForNoWalletGate = () => {
      void refreshWalletList();
    };

    appEventBus.on(EAppEventBusNames.WalletUpdate, clearCache);
    appEventBus.on(EAppEventBusNames.AccountUpdate, clearCache);
    appEventBus.on(EAppEventBusNames.AddressBookUpdate, clearCache);
    appEventBus.on(
      EAppEventBusNames.WalletUpdate,
      refreshWalletListForNoWalletGate,
    );
    appEventBus.on(
      EAppEventBusNames.AccountUpdate,
      refreshWalletListForNoWalletGate,
    );
    appEventBus.on(
      EAppEventBusNames.AccountRemove,
      refreshWalletListForNoWalletGate,
    );
    appEventBus.on(
      EAppEventBusNames.SwitchWalletHomeTab,
      handleSwitchWalletHomeTab,
    );
    return () => {
      appEventBus.off(EAppEventBusNames.WalletUpdate, clearCache);
      appEventBus.off(EAppEventBusNames.AccountUpdate, clearCache);
      appEventBus.off(EAppEventBusNames.AddressBookUpdate, clearCache);
      appEventBus.off(
        EAppEventBusNames.WalletUpdate,
        refreshWalletListForNoWalletGate,
      );
      appEventBus.off(
        EAppEventBusNames.AccountUpdate,
        refreshWalletListForNoWalletGate,
      );
      appEventBus.off(
        EAppEventBusNames.AccountRemove,
        refreshWalletListForNoWalletGate,
      );
      appEventBus.off(
        EAppEventBusNames.SwitchWalletHomeTab,
        handleSwitchWalletHomeTab,
      );
    };
  }, [handleSwitchWalletHomeTab, refreshWalletList]);

  const homePageContent = useMemo(() => {
    // The native tab bar overlays the scene on iOS and the floating Android
    // bar, so these empty states center in what stays visible above it, as
    // NoWalletContent does. Elsewhere the offset is undefined.
    if (accountNetworkNotSupported) {
      return (
        <YStack height="100%">
          <Stack flex={1} justifyContent="center" pb={tabBarHeight}>
            <NetworkUnsupportedWarning
              networkId={network?.id ?? ''}
              emptyStyle
            />
          </Stack>
        </YStack>
      );
    }

    if (
      (softwareAccountDisabled &&
        accountUtils.isHdWallet({
          walletId: wallet?.id ?? '',
        })) ||
      (supportedDeviceTypes &&
        device?.deviceType &&
        !supportedDeviceTypes.includes(device?.deviceType))
    ) {
      return (
        <HomeSupportedWallet
          supportedDeviceTypes={supportedDeviceTypes}
          watchingAccountEnabled={watchingAccountEnabled}
        />
      );
    }

    if (
      !account &&
      (network?.isAllNetworks ||
        !(
          vaultSettings?.mergeDeriveAssetsEnabled &&
          networkAccounts &&
          networkAccounts.networkAccounts &&
          networkAccounts.networkAccounts.length > 0
        ))
    ) {
      return (
        <YStack flex={1}>
          <EmptyAccountWalletUnavailableStatus
            walletId={wallet?.id}
            accountId={activeAccount.dbAccount?.id}
            credentialId={localSecretEnvelopeCredentialId}
          />
          <Stack flex={1} justifyContent="center" pb={tabBarHeight}>
            {emptyAccountView}
          </Stack>
        </YStack>
      );
    }

    if (isRequiredValidation) {
      return (
        <WalletContentWithAuth
          networkId={network?.id ?? ''}
          accountId={account?.id ?? ''}
        >
          <>{tabs}</>
        </WalletContentWithAuth>
      );
    }

    return tabs;
  }, [
    accountNetworkNotSupported,
    softwareAccountDisabled,
    wallet?.id,
    supportedDeviceTypes,
    device?.deviceType,
    account,
    vaultSettings?.mergeDeriveAssetsEnabled,
    networkAccounts,
    isRequiredValidation,
    watchingAccountEnabled,
    emptyAccountView,
    activeAccount.dbAccount?.id,
    localSecretEnvelopeCredentialId,
    network?.id,
    network?.isAllNetworks,
    tabs,
    tabBarHeight,
  ]);

  const hasNoUsableWallet = accountUtils.hasNoUsableWallet({
    wallet,
    account,
  });
  const walletListWalletIds = walletListResult?.wallets.map((item) => item.id);
  const walletListResolvedNoWallet = isWalletListResolvedNoWallet({
    wallets: walletListResult?.wallets,
  });
  const walletPageContent = homePageContent;
  const activeWalletId = wallet?.id;
  const activeWalletUnavailable =
    accountUtils.isWalletDeprecatedOrMocked(wallet);
  const showNoWalletContent = shouldShowNoWalletContent({
    forceNoWalletContent: isTravelModeRuntime,
    hasNoUsableWallet,
    accountSelectorStorageInitDone,
    accountSelectorActiveAccountInitDone,
    walletListResolvedNoWallet,
    activeWalletUnavailable,
    activeWalletId,
    walletListWalletIds,
  });

  const showIos26PagerOverlay =
    topEdgeActive && hasNativePager && !showNoWalletContent && ready;

  useLayoutEffect(() => {
    const node = nativeFixedHeaderRef.current;
    node?.measure((_x, _y, width, height) => {
      const current = activeMeasurementRef.current;
      if (
        nativeFixedHeaderRef.current === node &&
        current?.identity === measurementIdentity &&
        current.generation === measurementGeneration &&
        !current.fixedLayoutReceived &&
        Math.abs(width - contentWidth) <= 1
      ) {
        updateHeaderHeight('fixed', height - 20);
      }
    });
  }, [
    measurementIdentity,
    measurementGeneration,
    contentWidth,
    ready,
    showIos26PagerOverlay,
    updateHeaderHeight,
  ]);

  useLayoutEffect(() => {
    let mode = 'web';
    if (!ready && !isTravelModeRuntime) {
      mode = 'early';
    } else if (showIos26PagerOverlay) {
      mode = 'pager';
    } else if (platformEnv.isNative) {
      mode = 'outer';
    }
    debugHomeVisual('fixed-header-slot', {
      mode,
      ready: Boolean(ready),
      travelMode: Boolean(isTravelModeRuntime),
      hasNativePager: Boolean(hasNativePager),
      topEdgeActive: Boolean(topEdgeActive),
      pagerOverlay: Boolean(showIos26PagerOverlay),
    });
  }, [
    ready,
    isTravelModeRuntime,
    hasNativePager,
    topEdgeActive,
    showIos26PagerOverlay,
  ]);

  const homePage = useMemo(() => {
    if (!ready && !isTravelModeRuntime) {
      return <TabPageHeader sceneName={sceneName} tabRoute={ETabRoutes.Home} />;
    }

    let content = <Stack flex={1} />;

    if (showNoWalletContent) {
      content = (
        <NoWalletContent
          tabBarHeight={tabBarHeight}
          isSyncLoading={isHeaderSyncLoading}
        />
      );
    }

    if (!hasNoUsableWallet) {
      content = walletPageContent;
      // This is a temporary hack solution, need to fix the layout of headerLeft and headerRight
    }
    return (
      <>
        <Page.Body>
          <Page.Container
            flex={1}
            padded={false}
            // Docked, the page spans the window so the column can sit at
            // its right edge; each block below keeps its own frame.
            layout={showTradeColumn ? 'full' : undefined}
          >
            {platformEnv.isNative && !showIos26PagerOverlay ? (
              <Stack h={tabPageHeight} />
            ) : null}
            {canDockTradeColumn ? (
              // One tree on both sides of 1280, so crossing it only shows or
              // hides the column instead of remounting the page.
              <HomeTradeDock showPanel={showTradeColumn}>
                <Stack
                  {...(showTradeColumn
                    ? homePageDockedContentMaxWidthSx
                    : undefined)}
                >
                  <TabPageHeader
                    sceneName={sceneName}
                    tabRoute={ETabRoutes.Home}
                  />
                </Stack>
                <Stack {...contentMaxWidthSx}>
                  <HomeAlerts />
                </Stack>
                {content}
              </HomeTradeDock>
            ) : (
              <>
                {!platformEnv.isNative ? (
                  <TabPageHeader
                    sceneName={sceneName}
                    tabRoute={ETabRoutes.Home}
                  />
                ) : null}
                {/* Native keeps the alerts inside the collapsible header (see
                    renderHeader), but that header only mounts with the wallet
                    content. Without a usable wallet fall back to the outer
                    slot so the offline and notification-permission alerts
                    still run. */}
                {platformEnv.isNative && !hasNoUsableWallet ? null : (
                  <Stack {...homePageContentMaxWidthSx}>
                    <HomeAlerts />
                  </Stack>
                )}
                {content}
              </>
            )}
            {platformEnv.isNative && !showIos26PagerOverlay ? (
              <YStack
                ref={handleOuterHeaderHostRef}
                position="absolute"
                top={-20}
                left={0}
                bg="$bgApp"
                pt="$5"
                width="100%"
                onLayout={handleTabPageLayout}
              >
                <TabPageHeader
                  sceneName={sceneName}
                  tabRoute={ETabRoutes.Home}
                />
              </YStack>
            ) : null}
          </Page.Container>
        </Page.Body>
      </>
    );
  }, [
    ready,
    isTravelModeRuntime,
    hasNoUsableWallet,
    showNoWalletContent,
    isHeaderSyncLoading,
    tabPageHeight,
    showIos26PagerOverlay,
    sceneName,
    handleTabPageLayout,
    handleOuterHeaderHostRef,
    walletPageContent,
    tabBarHeight,
    canDockTradeColumn,
    showTradeColumn,
    contentMaxWidthSx,
  ]);

  const isMainUIVisible = isHomePageMainUIVisible({
    ready: Boolean(ready),
    isTravelModeRuntime,
    hasNoUsableWallet,
    showNoWalletContent,
    isAccountSelectorSyncLoading: isHeaderSyncLoading,
  });

  return useMemo(() => {
    return (
      <HomeTradeColumnDockedContext.Provider value={showTradeColumn}>
        <HomeStickyHeaderContext.Provider value={stickyHeaderCtx}>
          <HistoryFilterProvider sceneName={sceneName}>
            <IOSBootRecoveryMainUIVisibilityProvider visible={isMainUIVisible}>
              <Page fullPage testID={HomeTestIDs.page}>
                {homePage}
              </Page>
            </IOSBootRecoveryMainUIVisibilityProvider>
          </HistoryFilterProvider>
        </HomeStickyHeaderContext.Provider>
      </HomeTradeColumnDockedContext.Provider>
    );
  }, [homePage, stickyHeaderCtx, showTradeColumn, sceneName, isMainUIVisible]);
}

// The layout decision and the rendered header read the same token-list context.
export function HomePageView(props: IHomePageViewProps) {
  return (
    <HomeTokenListProviderMirror>
      <BaseHomePageView {...props} />
    </HomeTokenListProviderMirror>
  );
}
