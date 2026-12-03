import {
  type ReactNode,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useWindowDimensions } from 'react-native';

import {
  GlassButtonCapsule,
  Page,
  View,
  XStack,
  YStack,
  isLiquidGlassAvailable,
  useSafeAreaInsets,
} from '@onekeyhq/components';
import type { IElement } from '@onekeyhq/components';
import { WALLET_TYPE_HD } from '@onekeyhq/shared/src/consts/dbConsts';
import type { ETranslations } from '@onekeyhq/shared/src/locale';
import { useWindowControlsLeadingOffset } from '@onekeyhq/shared/src/modules/WindowControlsInsets';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ETabRoutes } from '@onekeyhq/shared/src/routes';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';

import {
  useActiveAccount,
  useIsAccountSelectorSyncLoading,
} from '../../states/jotai/contexts/accountSelector';
import { HomeTokenListProviderMirror } from '../../views/Home/components/HomeTokenListProvider/HomeTokenListProviderMirror';
import { AccountSelectorProviderMirror } from '../AccountSelector/AccountSelectorProvider';
import { LazyAllNetworksManagerTrigger } from '../AccountSelector/LazyAllNetworksManagerTrigger';
import { NetworkSelectorTriggerHome } from '../AccountSelector/NetworkSelectorTrigger';
import { LazyMoreActionButton } from '../MoreActionButton/LazyMoreActionButton';
import { LazyProfileAvatarButton } from '../ProfileDrawer/LazyProfileAvatarButton';

import { HeaderNotificationIconButton } from './components/HeaderNotificationIconButton';
import { HeaderUpdateButton } from './components/HeaderUpdateButton';
import {
  HEADER_EMPTY_INSET_SPACER_HEIGHT,
  getFoldableIPhoneHeaderTop,
} from './headerLayout';
import { HeaderLeft } from './HeaderLeft';
import { HeaderMDSearch } from './HeaderMDSearch';
import { HeaderRight, SelectorTrigger } from './HeaderRight';
import { HeaderTitle } from './HeaderTitle';
import { LegacyUniversalSearchInput } from './LegacyUniversalSearchInput';

import type { SharedValue } from 'react-native-reanimated';

const HOME_HEADER_ROW_HEIGHT = 56;

function getHeaderRowTopMargin(top: number, rowHeight: number) {
  if (top || platformEnv.isNativeAndroid) {
    return { mt: top || ('$2' as const) };
  }
  const foldableTop = getFoldableIPhoneHeaderTop(rowHeight);
  return foldableTop ? { mt: foldableTop } : {};
}

function HomeWalletConnectionRow({
  headerPx,
  selectedHeaderTab,
  sceneName,
  tabRoute,
  customHeaderLeftItems,
}: {
  headerPx: string;
  selectedHeaderTab?: ETranslations;
  sceneName: EAccountSelectorSceneName;
  tabRoute: ETabRoutes;
  customHeaderLeftItems?: ReactNode;
}) {
  const {
    activeAccount: { wallet, account },
  } = useActiveAccount({ num: 0 });
  const isSyncLoading = useIsAccountSelectorSyncLoading(0);
  const hasNoUsableWallet = accountUtils.hasNoUsableWallet({
    wallet,
    account,
  });

  if (hasNoUsableWallet && !isSyncLoading) {
    return null;
  }

  return (
    <XStack alignItems="center" px={headerPx} h={44}>
      <HeaderLeft
        selectedHeaderTab={selectedHeaderTab}
        sceneName={sceneName}
        tabRoute={tabRoute}
        customHeaderLeftItems={customHeaderLeftItems}
      />
    </XStack>
  );
}

// Phone wallet home: search and the network end the header row as two
// buttons of one height, 44 in Liquid Glass (a 36 box in the capsule's 4
// inset) and 40 on a plain pill.
const HOME_HEADER_GLASS_BOX = 36;
const HOME_HEADER_PLAIN_HEIGHT = 40;

function HomeHeaderSearchButton({
  plain,
  tabRoute,
}: {
  plain: boolean;
  tabRoute: ETabRoutes;
}) {
  // The icon button is 38 with its border; the box keeps the capsule at 44.
  const search = (
    <XStack
      w={HOME_HEADER_GLASS_BOX}
      h={HOME_HEADER_GLASS_BOX}
      alignItems="center"
      justifyContent="center"
    >
      <LegacyUniversalSearchInput size="small" tabRoute={tabRoute} />
    </XStack>
  );
  if (!plain && isLiquidGlassAvailable()) {
    return <GlassButtonCapsule circular>{search}</GlassButtonCapsule>;
  }
  return (
    <XStack
      w={HOME_HEADER_PLAIN_HEIGHT}
      h={HOME_HEADER_PLAIN_HEIGHT}
      alignItems="center"
      justifyContent="center"
      bg="$bgStrong"
      borderRadius="$full"
    >
      {search}
    </XStack>
  );
}

// The pill already reads as pressable, so the trigger drops its chevron.
function HomeHeaderNetworkTrigger({ plain }: { plain: boolean }) {
  const {
    activeAccount: { wallet, account, network, accountName },
  } = useActiveAccount({ num: 0 });
  const isAllNetworks =
    network?.isAllNetworks &&
    !accountUtils.isOthersWallet({ walletId: wallet?.id ?? '' });
  if (
    accountUtils.hasNoUsableWallet({ wallet, account }) ||
    (wallet?.type === WALLET_TYPE_HD && !wallet.backuped) ||
    // The single-network trigger hides without an account; so does its pill.
    (!isAllNetworks && !accountName)
  ) {
    return null;
  }
  // Liquid Glass reacts to the press itself, so the trigger's own press tint
  // would only add a gray box inside it.
  const glass = !plain && isLiquidGlassAvailable();
  const trigger = isAllNetworks ? (
    <LazyAllNetworksManagerTrigger
      num={0}
      unifiedMode
      hideChevron
      hidePressStyle={glass}
    />
  ) : (
    <NetworkSelectorTriggerHome
      num={0}
      size="small"
      recordNetworkHistoryEnabled
      hideOnNoAccount
      unifiedMode
      hideChevron
      hidePressStyle={glass}
    />
  );
  if (glass) {
    return (
      // One network is a circle like the search button. The chips sit 8 from
      // the capsule's ends, as from its top and bottom, so their round ends
      // stay concentric with the capsule's.
      <GlassButtonCapsule circular={!isAllNetworks}>
        <XStack
          h={HOME_HEADER_GLASS_BOX}
          minWidth={HOME_HEADER_GLASS_BOX}
          px={isAllNetworks ? '$0.5' : undefined}
          alignItems="center"
          justifyContent="center"
        >
          {trigger}
        </XStack>
      </GlassButtonCapsule>
    );
  }
  return (
    <XStack
      h={HOME_HEADER_PLAIN_HEIGHT}
      minWidth={HOME_HEADER_PLAIN_HEIGHT}
      px="$2"
      alignItems="center"
      justifyContent="center"
      bg="$bgStrong"
      borderRadius="$full"
    >
      {trigger}
    </XStack>
  );
}

export function MDHeader({
  tabRoute,
  sceneName,
  hideSearch,
  selectedHeaderTab,
  customHeaderLeftItems,
  customHeaderRightItems,
  renderCustomHeaderRightItems,
  headerPx = '$5',
  headerHeight,
  disableHomeHeaderGlass = false,
  pageScrollPosition,
}: {
  tabRoute: ETabRoutes;
  sceneName: EAccountSelectorSceneName;
  hideSearch: boolean;
  selectedHeaderTab?: ETranslations;
  customHeaderLeftItems?: ReactNode;
  customHeaderRightItems?: ReactNode;
  renderCustomHeaderRightItems?: ({
    fixedItems,
  }: {
    fixedItems: ReactNode;
  }) => ReactNode;
  headerPx?: string;
  headerHeight?: number;
  disableHomeHeaderGlass?: boolean;
  pageScrollPosition?: SharedValue<number>;
}) {
  const { top } = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const headerRef = useRef<IElement | null>(null);
  const measureRequest = useRef(0);
  const [headerWindowX, setHeaderWindowX] = useState(0);
  const windowLeadingOffset = useWindowControlsLeadingOffset(20);
  const measureHeaderPosition = useCallback(() => {
    if (!windowLeadingOffset) return;
    const header = headerRef.current;
    measureRequest.current += 1;
    const request = measureRequest.current;
    header?.measureInWindow((x) => {
      if (request === measureRequest.current && header === headerRef.current) {
        setHeaderWindowX(x);
      }
    });
  }, [windowLeadingOffset]);
  useLayoutEffect(measureHeaderPosition, [
    measureHeaderPosition,
    width,
    height,
  ]);
  // Measure the host before applying the row margin: a detail pane may start beyond the window controls.
  const windowControlsOffset = Math.max(0, windowLeadingOffset - headerWindowX);
  const isHomeTab =
    tabRoute === ETabRoutes.Home &&
    sceneName !== EAccountSelectorSceneName.homeUrlAccount;
  const usePlainHomeHeader = isHomeTab && disableHomeHeaderGlass;
  // Preserve the iOS 26 header spacing when its fixed Home overlay uses plain pills.
  const headerGlassActive = isLiquidGlassAvailable() && !usePlainHomeHeader;

  const rightActions = useMemo(() => {
    return sceneName === EAccountSelectorSceneName.homeUrlAccount ? (
      <XStack flexShrink={1}>
        <HomeTokenListProviderMirror>
          <SelectorTrigger />
        </HomeTokenListProviderMirror>
      </XStack>
    ) : (
      <HeaderRight
        selectedHeaderTab={selectedHeaderTab}
        sceneName={sceneName}
        tabRoute={tabRoute}
        customHeaderRightItems={customHeaderRightItems}
        renderCustomHeaderRightItems={renderCustomHeaderRightItems}
      />
    );
  }, [
    customHeaderRightItems,
    renderCustomHeaderRightItems,
    sceneName,
    selectedHeaderTab,
    tabRoute,
  ]);
  const showBaseHeader = useMemo(() => {
    return (
      tabRoute === ETabRoutes.Home ||
      tabRoute === ETabRoutes.Discovery ||
      tabRoute === ETabRoutes.Earn ||
      tabRoute === ETabRoutes.Perp ||
      tabRoute === ETabRoutes.DeviceManagement
    );
  }, [tabRoute]);
  const content = (
    <>
      <Page.Header headerShown={false} />
      {showBaseHeader ? (
        <>
          {isHomeTab && platformEnv.isNative ? (
            // One row: the profile avatar opens the drawer that now holds
            // notifications and the More entries; the account name sits
            // above the balance. Search and the network share the end.
            <XStack
              alignItems="center"
              justifyContent="space-between"
              px={headerPx}
              ml={windowControlsOffset}
              h={HOME_HEADER_ROW_HEIGHT}
              {...getHeaderRowTopMargin(top, HOME_HEADER_ROW_HEIGHT)}
            >
              <LazyProfileAvatarButton />
              <XStack alignItems="center" gap="$2">
                <HomeHeaderSearchButton
                  plain={usePlainHomeHeader}
                  tabRoute={tabRoute}
                />
                <AccountSelectorProviderMirror
                  enabledNum={[0]}
                  config={{
                    sceneName,
                    sceneUrl: '',
                  }}
                >
                  <HomeHeaderNetworkTrigger plain={usePlainHomeHeader} />
                </AccountSelectorProviderMirror>
              </XStack>
            </XStack>
          ) : null}
          {isHomeTab && !platformEnv.isNative ? (
            <>
              {/* Row 1: Search bar + notification + more */}
              <XStack
                alignItems="center"
                px={headerPx}
                ml={windowControlsOffset}
                h={HOME_HEADER_ROW_HEIGHT}
                gap={headerGlassActive || usePlainHomeHeader ? '$3' : '$6'}
                {...getHeaderRowTopMargin(top, HOME_HEADER_ROW_HEIGHT)}
              >
                <XStack flex={1}>
                  <LegacyUniversalSearchInput
                    size="medium"
                    glass={!usePlainHomeHeader}
                    tabRoute={tabRoute}
                    containerProps={{
                      width: '100%',
                      $gtLg: undefined,
                    }}
                  />
                </XStack>
                <HeaderUpdateButton />
                {/* iOS 26: the notification + menu buttons share ONE Liquid
                    Glass capsule (this in-page header hides the native nav bar,
                    so they can't get the system bar-button glass). Off iOS 26
                    this is a passthrough — the two buttons stay as before. */}
                {usePlainHomeHeader ? (
                  <XStack
                    h={40}
                    alignItems="center"
                    px="$2"
                    gap="$3"
                    bg="$bgStrong"
                    borderRadius="$full"
                  >
                    <HeaderNotificationIconButton testID="header-right-notification" />
                    <LazyMoreActionButton />
                  </XStack>
                ) : (
                  <GlassButtonCapsule>
                    <HeaderNotificationIconButton testID="header-right-notification" />
                    <LazyMoreActionButton />
                  </GlassButtonCapsule>
                )}
              </XStack>
              {/* Row 2: Wallet connection (account + network + address) */}
              <HomeWalletConnectionRow
                headerPx={headerPx}
                selectedHeaderTab={selectedHeaderTab}
                sceneName={sceneName}
                tabRoute={tabRoute}
                customHeaderLeftItems={customHeaderLeftItems}
              />
            </>
          ) : null}
          {isHomeTab ? null : (
            <>
              <XStack
                minHeight={headerHeight}
                maxHeight={headerHeight}
                alignItems="center"
                justifyContent="space-between"
                px={headerPx}
                ml={windowControlsOffset}
                h={44}
                {...getHeaderRowTopMargin(top, 44)}
              >
                <View>
                  <HeaderLeft
                    selectedHeaderTab={selectedHeaderTab}
                    sceneName={sceneName}
                    tabRoute={tabRoute}
                    customHeaderLeftItems={customHeaderLeftItems}
                    pageScrollPosition={pageScrollPosition}
                  />
                </View>
                <View>
                  <HeaderTitle sceneName={sceneName} />
                </View>
                {rightActions}
              </XStack>

              {!hideSearch ? (
                <HeaderMDSearch tabRoute={tabRoute} sceneName={sceneName} />
              ) : null}
            </>
          )}
        </>
      ) : (
        <XStack h={top || HEADER_EMPTY_INSET_SPACER_HEIGHT} bg="$bgApp" />
      )}
    </>
  );
  return platformEnv.isNativeIOS ? (
    // box-none: this measuring wrapper spans the page top padding, where
    // Discovery overlays its absolute search bar; it must not catch those taps.
    <YStack
      ref={headerRef}
      collapsable={false}
      pointerEvents="box-none"
      onLayout={measureHeaderPosition}
    >
      {content}
    </YStack>
  ) : (
    content
  );
}
