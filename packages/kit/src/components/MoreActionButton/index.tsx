import { Suspense, lazy, useCallback, useEffect, useMemo, useRef } from 'react';
import type { PropsWithChildren } from 'react';

import { useFocusEffect } from '@react-navigation/core';
import { useIntl } from 'react-intl';
import { I18nManager, StyleSheet } from 'react-native';

import type {
  IButtonProps,
  IIconButtonProps,
  IKeyOfIcons,
  IStackProps,
  IStackStyle,
  IYStackProps,
} from '@onekeyhq/components';
import {
  Divider,
  HeaderIconButton,
  Icon,
  IconButton,
  Image,
  LottieView,
  NavBackButton,
  Page,
  Popover,
  ScrollView,
  SizableText,
  Spinner,
  Stack,
  Tooltip,
  XStack,
  YStack,
  glassBarItem,
  rootNavigationRef,
  runAfterActionListClose,
  useIsDesktopModeUIInTabPages,
  useIsWebHorizontalLayout,
  useMedia,
  usePopoverContext,
} from '@onekeyhq/components';
import GiftExpandOnDark from '@onekeyhq/kit/assets/animations/gift-expand-on-dark.json';
import GiftExpandOnLight from '@onekeyhq/kit/assets/animations/gift-expand-on-light.json';
import { getDisplayEmailOrUnknown } from '@onekeyhq/kit/src/components/OneKeyAuth/oneKeyIdDisplayEmailUtils';
import { useOneKeyAuth } from '@onekeyhq/kit/src/components/OneKeyAuth/useOneKeyAuth';
import { SupportUnreadDot } from '@onekeyhq/kit/src/components/SupportUnreadDot';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useIntercomUnreadCount } from '@onekeyhq/kit/src/hooks/useIntercomUnreadCount';
import { useShowAddressBook } from '@onekeyhq/kit/src/hooks/useShowAddressBook';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector/atoms';
import { useHomeTokenListSnapshot } from '@onekeyhq/kit/src/states/jotai/contexts/tokenList/cells';
import { HomeTokenListProviderMirror } from '@onekeyhq/kit/src/views/Home/components/HomeTokenListProvider/HomeTokenListProviderMirror';
import { showIntercom } from '@onekeyhq/kit/src/views/Intercom/client';
import {
  useHardwareWalletXfpStatusAtom,
  useNotificationsAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { getUpdateFileType } from '@onekeyhq/shared/src/appUpdate';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EModalRewardCenterRoutes,
  EModalRoutes,
  EModalSettingRoutes,
  ERootRoutes,
  ESettingsTabNames,
  ETabDeveloperRoutes,
} from '@onekeyhq/shared/src/routes';
import { EModalAddressRiskCheckRoutes } from '@onekeyhq/shared/src/routes/addressRiskCheck';
import { EModalBulkCopyAddressesRoutes } from '@onekeyhq/shared/src/routes/bulkCopyAddresses';
import {
  EActionCenterPages,
  EFullScreenPushRoutes,
} from '@onekeyhq/shared/src/routes/fullScreenPush';
import { EPrimeFeatures, EPrimePages } from '@onekeyhq/shared/src/routes/prime';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import deviceUtils from '@onekeyhq/shared/src/utils/deviceUtils';
import extUtils from '@onekeyhq/shared/src/utils/extUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import { EPrimeFreeTrialPendingActionType } from '@onekeyhq/shared/types/prime/primeFreeTrialTypes';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';
import { useOnLock } from '../../hooks/useOnLock';
import { usePromiseResult } from '../../hooks/usePromiseResult';
import { useReferFriends } from '../../hooks/useReferFriends';
import { useThemeVariant } from '../../hooks/useThemeVariant';
import { getDeviceManagementWallets } from '../../states/jotai/contexts/deviceDetails/deviceStateManagement';
import { canAccessBulkSend } from '../../views/BulkSend/access';
import { useBulkSendModeDialog } from '../../views/BulkSend/hooks/useBulkSendModeDialog';
import { useNavigateToBulkSend } from '../../views/BulkSend/hooks/useNavigateToBulkSend';
import { useDeviceManagerNavigation } from '../../views/DeviceManagement/hooks/useDeviceManagerNavigation';
import { useFirmwareUpdateDetectStatus } from '../../views/FirmwareUpdate/hooks/useFirmwareUpdateDetectStatus';
import { WalletXfpStatusReminder } from '../../views/Home/components/WalletXfpStatusReminder/WalletXfpStatusReminder';
import { usePrimeAvailable } from '../../views/Prime/hooks/usePrimeAvailable';
import { usePrimeFeatureAccess } from '../../views/Prime/hooks/usePrimeFeatureAccess';
import useScanQrCodeLazy from '../../views/ScanQrCode/hooks/useScanQrCodeLazy';
import { logSettingCategoryOpened } from '../../views/Setting/pages/Tab/settingsAnalytics';
import { AccountSelectorProviderMirror } from '../AccountSelector/AccountSelectorProvider';
import {
  isShowAppUpdateUIWhenUpdating,
  isToolboxUpdateIndicatorRedundant,
  useAppUpdateInfo,
} from '../AppUpdate';
import { MultipleClickStack } from '../MultipleClickStack';
import { OneKeyIdAvatar } from '../OneKeyIdAvatar';
import { useReviewControl } from '../ReviewControl';
import { UpdateReminder } from '../UpdateReminder';
import { WalletAvatar } from '../WalletAvatar';

import { buildMoreActionGridLayout } from './gridLayout';

import type { IDeviceManagementListItem } from '../../views/DeviceManagement/pages/DeviceManagementListModal';
import type { GestureResponderEvent } from 'react-native';

const LazyHomeFirmwareUpdateReminder = lazy(async () => {
  const { HomeFirmwareUpdateReminder } =
    await import('../../views/FirmwareUpdate/components/HomeFirmwareUpdateReminder');
  return { default: HomeFirmwareUpdateReminder };
});

const LazyHomeFirmwareUpdateDetect = lazy(async () => {
  const { HomeFirmwareUpdateDetect } =
    await import('../../views/FirmwareUpdate/components/HomeFirmwareUpdateDetect');
  return { default: HomeFirmwareUpdateDetect };
});

const LazyPrimeUserBadge = lazy(async () => {
  const { PrimeUserBadge } =
    await import('../../views/Prime/components/PrimeUserBadge');
  return { default: PrimeUserBadge };
});

export function MoreActionProvider({ children }: PropsWithChildren) {
  return (
    <AccountSelectorProviderMirror
      enabledNum={[0]}
      config={{
        sceneName: EAccountSelectorSceneName.home,
        sceneUrl: '',
      }}
    >
      <HomeTokenListProviderMirror>{children}</HomeTokenListProviderMirror>
    </AccountSelectorProviderMirror>
  );
}

const MORE_ACTION_ITEM_PRESS_STYLE = { opacity: 0.7 } as const;
const MORE_ACTION_ITEM_HOVER_STYLE = { opacity: 0.88 } as const;
const MORE_ACTION_CANVAS_DARK_STYLE = { bg: '$bgApp' } as const;
const MORE_ACTION_CARD_DARK_STYLE = { bg: '$neutral2' } as const;
const MORE_ACTION_DESKTOP_ICON_HOVER_STYLE = {
  bg: '$bgStrongHover',
} as const;
const MORE_ACTION_DESKTOP_ICON_DARK_HOVER_STYLE = { bg: '$gray5' } as const;
const MORE_ACTION_DESKTOP_ICON_PRESS_STYLE = {
  bg: '$bgStrongActive',
  scale: 0.96,
} as const;
const MORE_ACTION_DESKTOP_ICON_DARK_PRESS_STYLE = {
  bg: '$gray6',
  scale: 0.96,
} as const;
const MORE_ACTION_DESKTOP_BADGE_HOVER_STYLE = { bg: '$gray4' } as const;
const MORE_ACTION_DESKTOP_BADGE_DARK_HOVER_STYLE = { bg: '$gray6' } as const;
const MORE_ACTION_DESKTOP_BADGE_PRESS_STYLE = { bg: '$gray5' } as const;
const MORE_ACTION_DESKTOP_BADGE_DARK_PRESS_STYLE = { bg: '$gray7' } as const;
const MORE_ACTION_DESKTOP_TEXT_ACTIVE_STYLE = { color: '$text' } as const;
const MORE_ACTION_DESKTOP_ROW_HOVER_STYLE = { bg: '$bgHover' } as const;
// Default zh / en menus fit under this cap; other locales may wrap and scroll.
const MORE_ACTION_DESKTOP_POPOVER_MAX_HEIGHT = 680;
const MORE_ACTION_DESKTOP_HUG_SCROLL_STYLE = {
  flexGrow: 1,
  flexShrink: 1,
  flexBasis: 'auto',
  minHeight: 0,
} as const;
const MORE_ACTION_DESKTOP_BODY_OVERFLOW_STYLE = {
  overflowY: 'auto',
} as const;

function pickDesktopThemeStyle<TDark, TLight>(
  isDesktopMode: boolean,
  isDarkTheme: boolean,
  darkStyle: TDark,
  lightStyle: TLight,
): TDark | TLight | undefined {
  if (!isDesktopMode) {
    return undefined;
  }
  return isDarkTheme ? darkStyle : lightStyle;
}

function MoreActionContentHeaderItem({
  onPress,
  ignorePress,
  ...props
}: IIconButtonProps & { ignorePress?: boolean }) {
  const { closePopover } = usePopoverContext();
  const handlePress = useCallback(
    async (event: GestureResponderEvent) => {
      if (ignorePress) {
        return;
      }
      await closePopover?.();
      onPress?.(event);
    },
    [closePopover, ignorePress, onPress],
  );
  return (
    <IconButton
      testID="more-action-button-handle-press-icon-btn"
      {...props}
      variant="tertiary"
      size="medium"
      onPress={handlePress}
    />
  );
}

function MoreActionContentHeader({
  showBackButton,
}: {
  showBackButton?: boolean;
}) {
  const intl = useIntl();
  const isDesktopMode = useIsDesktopModeUIInTabPages();
  const isTravelMode =
    travelModeManager.getRuntimeEnvironmentSync().profile.kind ===
    'travel-mode';

  const handleCustomerSupport = useCallback(() => {
    if (isTravelMode) {
      return;
    }
    void showIntercom();
  }, [isTravelMode]);

  const {
    activeAccount: { account, network },
  } = useActiveAccount({ num: 0 });
  const { tokens, keys, map } = useHomeTokenListSnapshot();
  const scanQrCode = useScanQrCodeLazy();
  const { closePopover } = usePopoverContext();

  const handleScan = useCallback(async () => {
    await closePopover?.();
    await scanQrCode.start({
      handlers: scanQrCode.PARSE_HANDLER_NAMES.all,
      autoExecuteParsedAction: true,
      account,
      network,
      tokens: {
        data: tokens,
        keys,
        map,
      },
    });
  }, [closePopover, scanQrCode, account, network, tokens, keys, map]);

  const popupMenu = useMemo(() => {
    if (platformEnv.isExtensionUiPopup || platformEnv.isExtensionUiSidePanel) {
      const routeInfo = {
        routes: '',
      };
      return [
        platformEnv.isExtensionUiPopup
          ? {
              title: intl.formatMessage({
                id: ETranslations.open_as_sidebar,
              }),
              icon: 'LayoutRightOutline' as const,
              onPress: async () => {
                defaultLogger.account.wallet.openSidePanel();
                await extUtils.openPanelOnActionClick(true);
                await extUtils.openSidePanel(routeInfo);
                window.close();
              },
              trackID: 'wallet-side-panel-mode',
            }
          : {
              title: intl.formatMessage({
                id: ETranslations.open_as_popup,
              }),
              icon: 'LayoutTopOutline' as const,
              onPress: async () => {
                await extUtils.openPanelOnActionClick(false);
                window.close();
              },
              trackID: 'wallet-popup-mode',
            },
        {
          title: intl.formatMessage({
            id: ETranslations.global_expand_view,
          }),
          icon: 'ExpandOutline' as const,
          onPress: async () => {
            defaultLogger.account.wallet.openExpandView();
            window.close();
            await backgroundApiProxy.serviceApp.openExtensionExpandTab(
              routeInfo,
            );
          },
          trackID: 'wallet-expand-view',
        },
      ];
    }
    return [];
  }, [intl]);

  const firstActionItem = useMemo(
    () => ({
      title: intl.formatMessage({ id: ETranslations.scan_scan_qr_code }),
      icon: 'ScanOutline' as const,
      onPress: handleScan,
      trackID: 'wallet-scan',
    }),
    [intl, handleScan],
  );

  const items = useMemo(() => {
    return [
      ...popupMenu,
      {
        title: intl.formatMessage({
          id: ETranslations.settings_contact_us,
        }),
        icon: 'HelpSupportOutline',
        onPress: handleCustomerSupport,
        trackID: 'wallet-customer-support',
      },
      firstActionItem,
    ];
  }, [handleCustomerSupport, intl, popupMenu, firstActionItem]);

  const handleBack = useCallback(() => {
    if (rootNavigationRef.current?.canGoBack?.()) {
      rootNavigationRef.current?.goBack();
    }
  }, []);

  // iOS 26 page-level usage: render via the native UINavigationBar so the
  // back chevron + right items get the system Liquid Glass material. Each
  // right item is a OneKey SVG IconButton (custom subview) so the glyphs
  // match the brand; iOS 26 wraps each in its own system glass capsule, and
  // the GlassHeaderProvider lets the inner IconButton drop its self-drawn
  // background/press. The body of MoreActionContentPage continues to render
  // the rest of the page below the bar.
  const buildNativeRightItems = useCallback(
    () => [
      glassBarItem(
        <HeaderIconButton
          title={intl.formatMessage({
            id: ETranslations.settings_contact_us,
          })}
          icon="HelpSupportOutline"
          onPress={handleCustomerSupport}
          trackID="wallet-customer-support"
        />,
      ),
      glassBarItem(
        <HeaderIconButton
          title={intl.formatMessage({
            id: ETranslations.scan_scan_qr_code,
          })}
          icon="ScanOutline"
          onPress={() => {
            void handleScan();
          }}
          trackID="wallet-scan"
        />,
      ),
    ],
    [intl, handleCustomerSupport, handleScan],
  );

  if (platformEnv.isNativeIOS26Plus && showBackButton) {
    return (
      <Page.Header
        headerShown
        unstable_headerRightItems={buildNativeRightItems}
      />
    );
  }

  return (
    <XStack
      px="$5"
      pt={isDesktopMode ? '$3' : '$4'}
      pb={isDesktopMode ? '$1.5' : '$2'}
      ai="center"
      jc="space-between"
      bg={isDesktopMode ? '$bg' : '$bgSubdued'}
      $theme-dark={isDesktopMode ? undefined : MORE_ACTION_CANVAS_DARK_STYLE}
      zIndex={10}
      flexShrink={0}
      borderTopLeftRadius="$3"
      borderTopRightRadius="$3"
    >
      {showBackButton ? (
        <NavBackButton onPress={handleBack} />
      ) : (
        <SizableText size="$headingXl" color="$text" userSelect="none">
          {intl.formatMessage({ id: ETranslations.address_book_menu_title })}
        </SizableText>
      )}
      <XStack jc="flex-end" gap="$5">
        {items.map((item) => (
          <MoreActionContentHeaderItem
            key={item.title}
            title={item.title}
            icon={item.icon as IKeyOfIcons}
            onPress={item.onPress}
            ignorePress={
              isTravelMode && item.trackID === 'wallet-customer-support'
            }
            trackID={item.trackID}
          />
        ))}
      </XStack>
    </XStack>
  );
}

function MoreActionAboutCard({
  isDesktopMode = false,
}: {
  isDesktopMode?: boolean;
}) {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const { closePopover } = usePopoverContext();
  const isTravelMode =
    travelModeManager.getRuntimeEnvironmentSync().profile.kind ===
    'travel-mode';
  const version = useMemo(() => {
    return `${platformEnv.version ?? ''} ${platformEnv.buildNumber ?? ''}`;
  }, []);
  const versionString = intl.formatMessage(
    {
      id: ETranslations.settings_version_versionnum,
    },
    {
      'versionNum': version,
    },
  );

  const handleAbout = useCallback(() => {
    if (isTravelMode) {
      return;
    }
    defaultLogger.ui.button.click({
      trackId: 'wallet-about',
    });
    logSettingCategoryOpened({
      category: ESettingsTabNames.About,
      source: 'moreActions',
    });
    return runAfterActionListClose(
      () => closePopover?.(),
      () => {
        navigation.pushModal(EModalRoutes.SettingModal, {
          screen: EModalSettingRoutes.SettingListSubModal,
          params: {
            name: ESettingsTabNames.About,
          },
        });
      },
      { waitForAnimation: false },
    );
  }, [closePopover, isTravelMode, navigation]);

  return (
    <XStack
      testID="action-center-about"
      mx={isDesktopMode ? '$1' : '$5'}
      minHeight={isDesktopMode ? 40 : 44}
      px="$4"
      py={isDesktopMode ? '$2' : '$2.5'}
      jc="space-between"
      ai="center"
      bg={isDesktopMode ? '$transparent' : '$bg'}
      $theme-dark={isDesktopMode ? undefined : MORE_ACTION_CARD_DARK_STYLE}
      onPress={handleAbout}
      borderRadius={isDesktopMode ? '$2' : '$4'}
      borderCurve="continuous"
      overflow="hidden"
      userSelect="none"
      hoverStyle={{
        bg: '$bgHover',
      }}
      pressStyle={{
        bg: '$bgActive',
      }}
    >
      <XStack gap="$1" ai="center" jc="center" flexShrink={0}>
        <Icon name="InfoCircleOutline" color="$icon" size="$4" />
        <SizableText size="$bodyMdMedium" color="$textSubdued">
          {`${intl.formatMessage({ id: ETranslations.global_about })} OneKey`}
        </SizableText>
      </XStack>
      <XStack gap="$1" ai="center" jc="flex-end" flexShrink={1} minWidth={0}>
        <SizableText
          size="$bodyMdMedium"
          color="$textDisabled"
          numberOfLines={1}
          ellipsizeMode="middle"
          flexShrink={1}
        >
          {versionString}
        </SizableText>
        <Icon name="ChevronRightSmallOutline" color="$iconSubdued" size="$4" />
      </XStack>
    </XStack>
  );
}

interface IMoreActionContentGridItemProps {
  title: IIconButtonProps['title'];
  icon?: IIconButtonProps['icon'];
  testID?: string;
  trackID: string;
  onPress: () => void;
  ignorePress?: boolean;
  showRedDot?: boolean;
  showUnreadDot?: boolean;
  showBadges?: boolean;
  badges?: number;
  lottieSrc?: any;
  isPrimeFeature?: boolean;
  hidePrimeBadge?: boolean;
  keepOpenOnPress?: boolean;
  disabled?: boolean;
  isLoading?: boolean;
}

function MoreActionContentGridItem({
  title,
  icon,
  onPress,
  ignorePress,
  testID,
  trackID,
  showRedDot,
  showUnreadDot,
  showBadges,
  badges = 0,
  lottieSrc,
  isPrimeFeature,
  hidePrimeBadge,
  keepOpenOnPress,
  disabled,
  isLoading,
  isDesktopMode,
  isDarkTheme,
}: IMoreActionContentGridItemProps & {
  isDesktopMode: boolean;
  isDarkTheme: boolean;
}) {
  const { closePopover } = usePopoverContext();

  const handlePress = useCallback(() => {
    if (ignorePress || disabled) {
      return;
    }
    defaultLogger.ui.button.click({
      trackId: trackID,
    });
    if (keepOpenOnPress) return onPress();
    return runAfterActionListClose(() => closePopover?.(), onPress, {
      waitForAnimation: false,
    });
  }, [closePopover, disabled, ignorePress, keepOpenOnPress, onPress, trackID]);

  const { user, isPrimeActive } = useOneKeyAuth();
  const isPrimeUser = isPrimeActive && user?.onekeyUserId;
  const desktopIconHoverStyle = pickDesktopThemeStyle(
    isDesktopMode,
    isDarkTheme,
    MORE_ACTION_DESKTOP_ICON_DARK_HOVER_STYLE,
    MORE_ACTION_DESKTOP_ICON_HOVER_STYLE,
  );
  const desktopIconPressStyle = pickDesktopThemeStyle(
    isDesktopMode,
    isDarkTheme,
    MORE_ACTION_DESKTOP_ICON_DARK_PRESS_STYLE,
    MORE_ACTION_DESKTOP_ICON_PRESS_STYLE,
  );
  const desktopBadgeHoverStyle = pickDesktopThemeStyle(
    isDesktopMode,
    isDarkTheme,
    MORE_ACTION_DESKTOP_BADGE_DARK_HOVER_STYLE,
    MORE_ACTION_DESKTOP_BADGE_HOVER_STYLE,
  );
  const desktopBadgePressStyle = pickDesktopThemeStyle(
    isDesktopMode,
    isDarkTheme,
    MORE_ACTION_DESKTOP_BADGE_DARK_PRESS_STYLE,
    MORE_ACTION_DESKTOP_BADGE_PRESS_STYLE,
  );
  // `$theme-dark` does not match on desktop/web (class is on <body>,
  // selector is `:root.t_dark`). Do not change the global class.
  let iconBg: '$bgSubdued' | '$gray3' | '$bg' = '$bgSubdued';
  if (isDarkTheme) {
    iconBg = isDesktopMode ? '$gray3' : '$bg';
  }
  let primeBadgeBg: '$bg' | '$gray3' | '$gray4' = '$bg';
  if (isDarkTheme) {
    primeBadgeBg = '$gray4';
  } else if (isDesktopMode) {
    primeBadgeBg = '$gray3';
  }

  return (
    <YStack
      testID={testID}
      onPress={disabled ? undefined : handlePress}
      accessibilityState={{ disabled: !!disabled, busy: !!isLoading }}
      group
      w="$20"
      flexShrink={1}
      py="$1"
      ai="center"
      jc="flex-start"
      gap="$1"
      borderRadius="$2"
      hoverStyle={isDesktopMode ? undefined : MORE_ACTION_ITEM_HOVER_STYLE}
      pressStyle={isDesktopMode ? undefined : MORE_ACTION_ITEM_PRESS_STYLE}
      userSelect="none"
    >
      <Stack
        w="$10"
        h="$10"
        ai="center"
        jc="center"
        bg={iconBg}
        $group-hover={desktopIconHoverStyle}
        $group-press={desktopIconPressStyle}
        borderRadius="$3"
        borderCurve="continuous"
        position="relative"
      >
        <YStack>
          {isLoading ? <Spinner size="small" /> : null}
          {!isLoading && icon ? (
            <Icon size="$6" color="$icon" name={icon} />
          ) : null}
          {!isLoading && lottieSrc ? (
            <Stack w="$8" h="$8" ai="center" jc="center">
              <LottieView width={32} height={32} source={lottieSrc} />
            </Stack>
          ) : null}
          {showRedDot ? (
            <Stack
              position="absolute"
              right="$-2"
              top="$-2"
              alignItems="flex-end"
              w="$10"
              pointerEvents="none"
            >
              <Stack
                bg={iconBg}
                borderRadius="$full"
                borderWidth={2}
                borderColor="$transparent"
              >
                <Stack
                  px="$1"
                  borderRadius="$full"
                  bg="$bgCriticalEmphasis"
                  minWidth="$4"
                  height="$4"
                  alignItems="center"
                  justifyContent="center"
                >
                  {showBadges ? (
                    <SizableText color="$textOnColor" size="$bodySm">
                      {badges && badges > 99 ? '99+' : badges}
                    </SizableText>
                  ) : (
                    <Stack
                      width="$1"
                      height="$1"
                      backgroundColor="white"
                      borderRadius="$full"
                    />
                  )}
                </Stack>
              </Stack>
            </Stack>
          ) : null}
        </YStack>
        {showUnreadDot ? (
          <SupportUnreadDot
            testID="more-action-support-unread-dot"
            top={6}
            right={6}
          />
        ) : null}
        {/* Only show Prime badge for non-Prime users */}
        {isPrimeFeature && !hidePrimeBadge && !isPrimeUser ? (
          <Stack
            position="absolute"
            top={0}
            right={I18nManager.isRTL ? undefined : 0}
            left={I18nManager.isRTL ? 0 : undefined}
            h="$4"
            pl={I18nManager.isRTL ? 4 : 5}
            pr={I18nManager.isRTL ? 5 : 4}
            ai="center"
            jc="center"
            bg={primeBadgeBg}
            $group-hover={desktopBadgeHoverStyle}
            $group-press={desktopBadgePressStyle}
            borderTopRightRadius={I18nManager.isRTL ? undefined : '$3'}
            borderBottomLeftRadius={I18nManager.isRTL ? undefined : '$3'}
            borderTopLeftRadius={I18nManager.isRTL ? '$3' : undefined}
            borderBottomRightRadius={I18nManager.isRTL ? '$3' : undefined}
            zIndex="$1"
            pointerEvents="none"
          >
            <Icon color="$iconSubdued" size="$3" name="PrimeOutline" />
          </Stack>
        ) : null}
      </Stack>
      <YStack w="100%" ai="center">
        <SizableText
          size="$bodySmMedium"
          color="$textSubdued"
          $group-hover={
            isDesktopMode ? MORE_ACTION_DESKTOP_TEXT_ACTIVE_STYLE : undefined
          }
          $group-press={
            isDesktopMode ? MORE_ACTION_DESKTOP_TEXT_ACTIVE_STYLE : undefined
          }
          numberOfLines={2}
          textAlign="center"
        >
          {title}
        </SizableText>
      </YStack>
    </YStack>
  );
}

function MoreActionOneKeyId() {
  const intl = useIntl();
  const isDesktopMode = useIsDesktopModeUIInTabPages();
  const { user, isLoggedIn, loginOneKeyId } = useOneKeyAuth();
  const { closePopover } = usePopoverContext();
  const isTravelMode =
    travelModeManager.getRuntimeEnvironmentSync().profile.kind ===
    'travel-mode';
  const rowHoverStyle = isDesktopMode
    ? MORE_ACTION_DESKTOP_ROW_HOVER_STYLE
    : MORE_ACTION_ITEM_HOVER_STYLE;
  const rowPressStyle = isDesktopMode
    ? MORE_ACTION_DESKTOP_ROW_HOVER_STYLE
    : MORE_ACTION_ITEM_PRESS_STYLE;

  useEffect(() => {
    if (isLoggedIn) {
      void backgroundApiProxy.servicePrime.apiFetchPrimeUserInfo();
    }
  }, [isLoggedIn]);

  const displayName = useMemo(() => {
    if (!isLoggedIn) {
      return intl.formatMessage({ id: ETranslations.prime_signup_login });
    }
    return user?.nickname ?? 'OneKey ID';
  }, [isLoggedIn, user?.nickname, intl]);
  const email = useMemo(() => {
    if (!isLoggedIn) {
      return intl.formatMessage({ id: ETranslations.prime_signup_login });
    }
    return getDisplayEmailOrUnknown({
      intl,
      displayEmail: user?.displayEmail,
    });
  }, [isLoggedIn, user?.displayEmail, intl]);

  const navigation = useAppNavigation();

  const handleNavigateToOneKeyId = useCallback(() => {
    return runAfterActionListClose(
      () => closePopover?.(),
      () => {
        navigation.pushModal(EModalRoutes.PrimeModal, {
          screen: EPrimePages.OneKeyId,
        });
      },
      { waitForAnimation: false },
    );
  }, [closePopover, navigation]);

  const handlePress = useCallback(() => {
    if (isTravelMode && !isLoggedIn) {
      return;
    }
    defaultLogger.ui.button.click({
      trackId: 'wallet-onekey-id',
    });
    if (isLoggedIn) {
      return handleNavigateToOneKeyId();
    }
    return runAfterActionListClose(
      () => closePopover?.(),
      () =>
        loginOneKeyId({
          toOneKeyIdPageOnLoginSuccess: false,
        }),
      { waitForAnimation: false },
    );
  }, [
    isTravelMode,
    isLoggedIn,
    handleNavigateToOneKeyId,
    closePopover,
    loginOneKeyId,
  ]);

  const isPrimeUser = user?.primeSubscription?.isActive && user?.onekeyUserId;

  if (!isLoggedIn) {
    return (
      <XStack
        testID="more-action-onekey-id"
        alignItems="center"
        py={isDesktopMode ? '$2.5' : '$4'}
        px={isDesktopMode ? '$3' : '$4'}
        mx={isDesktopMode ? '$2' : '$1'}
        mt="$1"
        userSelect="none"
        justifyContent="space-between"
        onPress={handlePress}
        borderRadius={isDesktopMode ? '$3' : '$2'}
        hoverStyle={rowHoverStyle}
        pressStyle={rowPressStyle}
      >
        <XStack alignItems="center" gap="$3" flex={1}>
          <OneKeyIdAvatar size="$10" />
          <SizableText
            size="$headingLg"
            color="$text"
            numberOfLines={1}
            userSelect="none"
          >
            OneKey ID
          </SizableText>
        </XStack>
        <XStack
          alignItems="center"
          gap="$0.5"
          pl="$3"
          pr="$1.5"
          py="$1.5"
          borderRadius="$full"
          borderWidth={StyleSheet.hairlineWidth}
          borderColor="$border"
          hoverStyle={{ borderColor: '$borderHover' }}
        >
          <SizableText size="$bodyMdMedium" color="$text" userSelect="none">
            {intl.formatMessage({ id: ETranslations.prime_signup_login })}
          </SizableText>
          <Icon name="ChevronRightSmallOutline" size="$4" color="$icon" />
        </XStack>
      </XStack>
    );
  }

  return (
    <XStack
      testID="more-action-onekey-id"
      alignItems="center"
      py={isDesktopMode ? '$2.5' : '$4'}
      px={isDesktopMode ? '$3' : '$4'}
      mx={isDesktopMode ? '$2' : '$1'}
      mt="$1"
      gap="$5"
      userSelect="none"
      justifyContent="space-between"
      onPress={handlePress}
      borderRadius={isDesktopMode ? '$3' : '$2'}
      hoverStyle={rowHoverStyle}
      pressStyle={rowPressStyle}
    >
      <XStack alignItems="center" gap="$3" flex={1}>
        <OneKeyIdAvatar size="$14" />

        <YStack flex={1} gap="$1">
          <XStack
            alignItems="center"
            gap="$1.5"
            alignSelf="flex-start"
            maxWidth="100%"
          >
            <SizableText
              size="$headingLg"
              color="$text"
              numberOfLines={1}
              ellipsizeMode="tail"
              userSelect="none"
              flexShrink={1}
            >
              {displayName}
            </SizableText>
            {isPrimeUser ? (
              <Suspense fallback={null}>
                <LazyPrimeUserBadge showFreeStatus={false} />
              </Suspense>
            ) : null}
          </XStack>
          <SizableText
            size="$bodyMd"
            color="$textSubdued"
            numberOfLines={1}
            userSelect="none"
          >
            {email}
          </SizableText>
        </YStack>
      </XStack>
      <Icon name="ChevronRightSmallOutline" size="$5" color="$iconSubdued" />
    </XStack>
  );
}

export const useIsShowRedDot = () => {
  const isHorizontal = useIsWebHorizontalLayout();
  const [{ firstTimeGuideOpened, badge: notificationBadges }] =
    useNotificationsAtom();
  if (isHorizontal) {
    return false;
  }
  const isShowNotificationDot = !firstTimeGuideOpened || notificationBadges;
  return isShowNotificationDot;
};

const useIsNeedUpgradeFirmware = () => {
  const { activeAccount } = useActiveAccount({ num: 0 });
  const connectId = activeAccount.device?.connectId;
  return useFirmwareUpdateDetectStatus(connectId)?.hasUpgrade;
};

const useIsShowWalletXfpStatus = () => {
  const { activeAccount } = useActiveAccount({ num: 0 });
  const walletId = activeAccount?.wallet?.id;
  const deprecated = activeAccount?.wallet?.deprecated;

  const [hardwareWalletXfpStatus] = useHardwareWalletXfpStatusAtom();

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const navigation = useAppNavigation();

  useEffect(() => {
    void (async () => {
      if (!deprecated && walletId) {
        await backgroundApiProxy.serviceAccount.generateWalletsMissingMetaSilently(
          {
            walletId,
          },
        );
      }
    })();
  }, [walletId, deprecated]);
  return (
    !deprecated && walletId && hardwareWalletXfpStatus?.[walletId]?.xfpMissing
  );
};

// The phone home avatar no longer reads the update dot; this keeps the silent
// wallet-metadata repair that dot used to start, and says whether a hardware
// wallet still needs its legacy data updated by the user.
export function useWalletMetaSilentRepair() {
  return !!useIsShowWalletXfpStatus();
}

// TODO: Handle potential duplicate update detection requests
// This component may trigger multiple update checks simultaneously
// Deduplicate or throttle API requests.
// to prevent unnecessary API calls and improve performance
export const useIsShowAppUpdateDot = () => {
  const appUpdateInfo = useAppUpdateInfo(true);
  const isAppNeedUpdate = appUpdateInfo.isNeedUpdate;
  const isShowAppUpdateUI = useMemo(() => {
    return isShowAppUpdateUIWhenUpdating({
      updateStrategy: appUpdateInfo.data.updateStrategy,
      updateStatus: appUpdateInfo.data.status,
    });
  }, [appUpdateInfo.data.updateStrategy, appUpdateInfo.data.status]);
  // On desktop, hot updates and capsule-managed app-shell updates are surfaced
  // by the dedicated header controls, so the more-actions dot would duplicate
  // them — suppress it.
  const isAppUpdateIndicatorRedundant = useMemo(
    () =>
      isToolboxUpdateIndicatorRedundant({
        isDesktop: !!platformEnv.isDesktop,
        fileType: getUpdateFileType({
          latestVersion: appUpdateInfo.data.latestVersion,
          jsBundleVersion: appUpdateInfo.data.jsBundleVersion,
        }),
        appUpdateInfo: appUpdateInfo.data,
      }),
    [appUpdateInfo.data],
  );
  const isNeedUpgradeFirmware = useIsNeedUpgradeFirmware();
  const isShowWalletXfpStatus = useIsShowWalletXfpStatus();
  return (
    (isShowAppUpdateUI && isAppNeedUpdate && !isAppUpdateIndicatorRedundant) ||
    isNeedUpgradeFirmware ||
    isShowWalletXfpStatus
  );
};

export function UpdateReminders() {
  const isShowUpgradeComponents = useIsShowAppUpdateDot();
  return isShowUpgradeComponents ? (
    <YStack gap="$2">
      <UpdateReminder />
      <Suspense fallback={null}>
        <LazyHomeFirmwareUpdateReminder />
      </Suspense>
      <WalletXfpStatusReminder />
    </YStack>
  ) : null;
}

const TRAVEL_MODE_IGNORED_MORE_ACTIONS = new Set([
  'wallet-customer-support',
  'wallet-lock-now',
  'wallet-backup',
  'wallet-address-book',
  'wallet-network',
  'wallet-referral',
  'wallet-redeem',
]);

function BaseMoreActionGrid({
  title,
  items,
  onTitleMultipleClick,
}: {
  title: string;
  items: IMoreActionContentGridItemProps[];
  onTitleMultipleClick?: () => void;
}) {
  const { isPrimeAvailable } = usePrimeAvailable();
  const isDesktopMode = useIsDesktopModeUIInTabPages();
  const isDarkTheme = useThemeVariant() === 'dark';
  const isTravelMode =
    travelModeManager.getRuntimeEnvironmentSync().profile.kind ===
    'travel-mode';
  const rows = useMemo(
    () =>
      buildMoreActionGridLayout(
        isTravelMode
          ? items.map((item) =>
              TRAVEL_MODE_IGNORED_MORE_ACTIONS.has(item.trackID)
                ? { ...item, ignorePress: true }
                : item,
            )
          : items,
        isPrimeAvailable,
      ),
    [isPrimeAvailable, isTravelMode, items],
  );
  const titleContent = (
    <SizableText
      size="$headingMd"
      color="$text"
      numberOfLines={1}
      ellipsizeMode="middle"
      userSelect="none"
    >
      {title}
    </SizableText>
  );

  if (rows.length === 0) {
    return null;
  }

  return (
    <YStack gap={isDesktopMode ? '$0.5' : '$1'}>
      <XStack
        pl={I18nManager.isRTL ? '$0' : '$6'}
        pr={I18nManager.isRTL ? '$6' : '$0'}
      >
        {onTitleMultipleClick ? (
          <MultipleClickStack onPress={onTitleMultipleClick}>
            {titleContent}
          </MultipleClickStack>
        ) : (
          titleContent
        )}
      </XStack>
      <YStack gap={isDesktopMode ? '$2' : '$3'}>
        {rows.map((row, rowIndex) => (
          <XStack
            key={rowIndex}
            flexWrap="nowrap"
            alignItems="stretch"
            justifyContent="space-between"
            px="$1"
          >
            {row.map((item, colIndex) =>
              item ? (
                <MoreActionContentGridItem
                  key={colIndex}
                  {...item}
                  isDesktopMode={isDesktopMode}
                  isDarkTheme={isDarkTheme}
                />
              ) : (
                <Stack key={colIndex} w="$20" flexShrink={1} />
              ),
            )}
          </XStack>
        ))}
      </YStack>
    </YStack>
  );
}

function MoreActionGeneralGrid() {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const onLock = useOnLock();
  const isTravelMode =
    travelModeManager.getRuntimeEnvironmentSync().profile.kind ===
    'travel-mode';

  const handleSettings = useCallback(() => {
    navigation.pushModal(EModalRoutes.SettingModal, {
      screen: EModalSettingRoutes.SettingListModal,
    });
  }, [navigation]);

  const handleLock = useCallback(async () => {
    if (isTravelMode) {
      return;
    }
    await onLock();
  }, [isTravelMode, onLock]);

  const {
    activeAccount: { account, network },
  } = useActiveAccount({ num: 0 });
  const scanQrCode = useScanQrCodeLazy();

  const { tokens, keys, map } = useHomeTokenListSnapshot();

  const handleScan = useCallback(async () => {
    await scanQrCode.start({
      handlers: scanQrCode.PARSE_HANDLER_NAMES.all,
      autoExecuteParsedAction: true,
      account,
      network,
      tokens: {
        data: tokens,
        keys,
        map,
      },
    });
  }, [scanQrCode, account, network, tokens, keys, map]);

  const handlePrime = useCallback(() => {
    navigation.pushFullModal(EModalRoutes.PrimeModal, {
      screen: EPrimePages.PrimeDashboard,
      params: {
        networkId: network?.id,
      },
    });
  }, [navigation, network?.id]);

  const items = useMemo(() => {
    return [
      {
        title: intl.formatMessage({ id: ETranslations.settings_settings }),
        icon: 'SettingsOutline' as const,
        onPress: handleSettings,
        trackID: 'wallet-settings',
      },
      {
        title: intl.formatMessage({ id: ETranslations.scan_scan_qr_code }),
        icon: 'ScanOutline' as const,
        onPress: handleScan,
        trackID: 'wallet-scan',
      },
      !platformEnv.isWebDappMode
        ? {
            title: 'Prime',
            icon: 'PrimeOutline' as const,
            onPress: handlePrime,
            testID: 'wallet-prime',
            trackID: 'wallet-prime',
            isPrimeFeature: true,
            hidePrimeBadge: true,
          }
        : undefined,
      !platformEnv.isWebDappMode
        ? {
            title: intl.formatMessage({ id: ETranslations.settings_lock_now }),
            icon: 'LockOutline' as const,
            onPress: handleLock,
            ignorePress: isTravelMode,
            trackID: 'wallet-lock-now',
          }
        : undefined,
    ].filter(Boolean);
  }, [handleLock, handlePrime, handleScan, handleSettings, intl, isTravelMode]);
  return (
    <BaseMoreActionGrid
      title={intl.formatMessage({ id: ETranslations.global_general })}
      items={items}
      onTitleMultipleClick={
        platformEnv.isWebDappMode ? handleSettings : undefined
      }
    />
  );
}

type IMoreActionActiveContext = {
  walletId?: string;
  networkId?: string;
  accountId?: string;
  indexedAccountId?: string;
};

const MoreActionWalletGrid = () => {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const navigateToBulkSend = useNavigateToBulkSend();
  const showBulkSendModeDialog = useBulkSendModeDialog();
  const openSettingsCategory = useCallback(
    (category: ESettingsTabNames) => {
      logSettingCategoryOpened({
        category,
        source: 'moreActions',
      });
      navigation.pushModal(EModalRoutes.SettingModal, {
        screen: EModalSettingRoutes.SettingListSubModal,
        params: {
          name: category,
        },
      });
    },
    [navigation],
  );
  const onPressAddressBook = useShowAddressBook({
    useNewModal: true,
  });
  const handleAddressBook = useCallback(() => {
    void onPressAddressBook(navigation);
  }, [onPressAddressBook, navigation]);

  const { user, isPrimeActive, isPrimeSubscriptionActive } = useOneKeyAuth();
  const isPrimeUser = isPrimeActive && user?.onekeyUserId;
  // Access without free-trial metering (E2E / Prime); free users go through
  // the gate.
  const hasBulkSendAccess = canAccessBulkSend({
    isE2E: platformEnv.isE2E === true,
    isPrimeActive: Boolean(isPrimeSubscriptionActive),
    oneKeyUserId: user?.onekeyUserId,
  });
  const {
    activeAccount: { account, network, wallet, indexedAccount },
  } = useActiveAccount({ num: 0 });
  const { ensureFeatureAccess } = usePrimeFeatureAccess();
  // Latest selection, compared after the gate's async steps so a changed
  // context does not continue the old action. Each entry passes the parts it
  // acts on.
  const activeContextRef = useRef<IMoreActionActiveContext>({});
  activeContextRef.current = {
    walletId: wallet?.id,
    networkId: network?.id,
    accountId: account?.id,
    indexedAccountId: indexedAccount?.id,
  };
  const isSameActiveContext = useCallback(
    (context: IMoreActionActiveContext) => () =>
      (Object.keys(context) as (keyof IMoreActionActiveContext)[]).every(
        (key) => activeContextRef.current[key] === context[key],
      ),
    [],
  );
  const openBulkCopyAddressesModule = useCallback(async () => {
    const networkId = networkUtils.toNetworkIdFallback({
      networkId: network?.id,
      allNetworkFallbackToBtc: true,
    });

    if (!networkId) return;

    const access = await ensureFeatureAccess({
      featureId: EPrimeFeatures.BulkCopyAddresses,
      networkId: network?.id,
      isContextValid: isSameActiveContext({
        walletId: wallet?.id,
        networkId: network?.id,
      }),
      extPopup: {
        mode: 'pendingAction',
        action: {
          type: EPrimeFreeTrialPendingActionType.BulkCopyAddresses,
          walletId: wallet?.id,
          networkId,
        },
      },
    });
    if (!access.granted) return;

    navigation.pushModal(EModalRoutes.BulkCopyAddressesModal, {
      screen: EModalBulkCopyAddressesRoutes.BulkCopyAddressesModal,
      params: {
        walletId: wallet?.id,
        networkId,
      },
    });
  }, [
    network?.id,
    ensureFeatureAccess,
    isSameActiveContext,
    navigation,
    wallet?.id,
  ]);

  const openBulkSendModule = useCallback(async () => {
    if (!hasBulkSendAccess) {
      // The bulk send pages open in the extension expand tab, which runs the
      // login and page-level gate itself.
      const access = await ensureFeatureAccess({
        featureId: EPrimeFeatures.BulkSend,
        networkId: network?.id,
        // Bulk send opens with this account as the sender.
        isContextValid: isSameActiveContext({
          walletId: wallet?.id,
          networkId: network?.id,
          accountId: account?.id,
          indexedAccountId: indexedAccount?.id,
        }),
        extPopup: { mode: 'passThrough' },
      });
      if (!access.granted) {
        return;
      }
    }

    showBulkSendModeDialog({
      onSelect: (mode) => {
        void navigateToBulkSend({
          networkId: network?.id,
          accountId: account?.id,
          indexedAccountId: indexedAccount?.id,
          bulkSendMode: mode,
        });
      },
    });
  }, [
    network?.id,
    account?.id,
    indexedAccount?.id,
    wallet?.id,
    navigateToBulkSend,
    showBulkSendModeDialog,
    ensureFeatureAccess,
    isSameActiveContext,
    hasBulkSendAccess,
  ]);

  const openAddressRiskCheckModule = useCallback(async () => {
    const access = await ensureFeatureAccess({
      featureId: EPrimeFeatures.AddressRiskCheck,
      networkId: network?.id,
      loginOnly: true,
      isContextValid: isSameActiveContext({
        walletId: wallet?.id,
        networkId: network?.id,
      }),
      extPopup: {
        mode: 'pendingAction',
        action: {
          type: EPrimeFreeTrialPendingActionType.AddressRiskCheck,
          networkId: network?.id,
        },
      },
    });
    if (!access.granted) {
      return;
    }
    navigation.pushModal(EModalRoutes.AddressRiskCheckModal, {
      screen: EModalAddressRiskCheckRoutes.AddressRiskCheckInput,
      params: { networkId: network?.id },
    });
  }, [
    ensureFeatureAccess,
    isSameActiveContext,
    navigation,
    network?.id,
    wallet?.id,
  ]);

  const items = useMemo(() => {
    return [
      platformEnv.isWebDappMode
        ? undefined
        : {
            title: intl.formatMessage({ id: ETranslations.global_backup }),
            icon: 'CloudUploadOutline' as const,
            onPress: () => openSettingsCategory(ESettingsTabNames.Backup),
            trackID: 'wallet-backup',
          },
      platformEnv.isWebDappMode
        ? undefined
        : {
            title: intl.formatMessage({
              id: ETranslations.settings_address_book,
            }),
            icon: 'ContactsOutline' as const,
            onPress: handleAddressBook,
            trackID: 'wallet-address-book',
          },
      platformEnv.isWebDappMode
        ? undefined
        : {
            title: intl.formatMessage({ id: ETranslations.global_network }),
            icon: 'GlobusOutline' as const,
            onPress: () => openSettingsCategory(ESettingsTabNames.Network),
            trackID: 'wallet-network',
          },
      {
        title: intl.formatMessage({ id: ETranslations.global_preferences }),
        icon: 'SliderThreeOutline' as const,
        onPress: () => openSettingsCategory(ESettingsTabNames.Preferences),
        trackID: 'wallet-preferences',
      },
      platformEnv.isWebDappMode
        ? undefined
        : {
            title: intl.formatMessage({ id: ETranslations.global_security }),
            icon: 'Shield2CheckOutline' as const,
            onPress: () => openSettingsCategory(ESettingsTabNames.Security),
            trackID: 'wallet-security',
          },
      platformEnv.isWebDappMode
        ? undefined
        : {
            title: intl.formatMessage({
              id: ETranslations.global_bulk_copy_addresses,
            }),
            icon: 'Copy3Outline' as const,
            onPress: () => {
              if (!isPrimeUser) {
                defaultLogger.prime.subscription.primeEntryClick({
                  featureName: EPrimeFeatures.BulkCopyAddresses,
                  entryPoint: 'moreActions',
                  isPrimeActive,
                });
              }
              void openBulkCopyAddressesModule();
            },
            trackID: 'bulk-copy-addresses-in-more-action',
            isPrimeFeature: true,
          },
      platformEnv.isWebDappMode
        ? undefined
        : {
            title: intl.formatMessage({
              id: ETranslations.wallet_bulk_send_title,
            }),
            icon: 'ChevronDoubleUpOutline' as const,
            onPress: () => {
              if (!hasBulkSendAccess) {
                defaultLogger.prime.subscription.primeEntryClick({
                  featureName: EPrimeFeatures.BulkSend,
                  entryPoint: 'moreActions',
                  isPrimeActive,
                });
              }
              void openBulkSendModule();
            },
            trackID: 'bulk-send-in-more-action',
            isPrimeFeature: !platformEnv.isE2E,
          },
      platformEnv.isWebDappMode
        ? undefined
        : {
            title: intl.formatMessage({
              id: ETranslations.address_risk_check__title,
            }),
            icon: 'ChecklistBoxSearchOutline' as const,
            onPress: () => {
              if (!isPrimeUser) {
                defaultLogger.prime.subscription.primeEntryClick({
                  featureName: EPrimeFeatures.AddressRiskCheck,
                  entryPoint: 'moreActions',
                  isPrimeActive,
                });
              }
              void openAddressRiskCheckModule();
            },
            trackID: 'address-risk-check-in-more-action',
            isPrimeFeature: true,
          },
    ].filter(Boolean);
  }, [
    handleAddressBook,
    intl,
    openSettingsCategory,
    isPrimeActive,
    isPrimeUser,
    hasBulkSendAccess,
    openBulkCopyAddressesModule,
    openBulkSendModule,
    openAddressRiskCheckModule,
  ]);
  return (
    <BaseMoreActionGrid
      title={intl.formatMessage({ id: ETranslations.global_wallet })}
      items={items}
    />
  );
};

// Native development opens Developer from this More menu.
const showDevModeEntryInMoreMenu = platformEnv.isDev && platformEnv.isNative;

const MoreActionMoreGrid = () => {
  const intl = useIntl();
  const hasUnreadSupportMessages = useIntercomUnreadCount() > 0;
  const showReviewControlledFeatures = useReviewControl();
  const navigation = useAppNavigation();
  const { closePopover, open } = usePopoverContext();
  const handleHelpAndSupport = useCallback(() => {
    void showIntercom();
  }, []);
  const themeVariant = useThemeVariant();
  const { toReferFriendsPage, isReferralEntryPending, isReferralEntryLoading } =
    useReferFriends({
      isEntryActive: open !== false,
      beforeNavigate: closePopover,
    });
  const handleReferFriends = useCallback(() => {
    void toReferFriendsPage();
  }, [toReferFriendsPage]);

  const handleRedeem = useCallback(() => {
    return runAfterActionListClose(
      () => closePopover?.(),
      async () => {
        const { showRedemptionCenterDialog } =
          await import('../../views/Redemption/components/RedemptionCenterDialog');
        showRedemptionCenterDialog({ source: 'more_action' });
      },
      { waitForAnimation: false },
    );
  }, [closePopover]);

  // The grid item has already closed the popover and waited for its exit. A
  // second close here would wait for an exit that never comes and hold the
  // navigation back until the close fallback fires.
  const handleSubsidyCenter = useCallback(() => {
    navigation.pushModal(EModalRoutes.MainModal, {
      screen: EModalRewardCenterRoutes.RewardCenter,
    });
  }, [navigation]);

  const handleDevMode = useCallback(() => {
    return runAfterActionListClose(
      () => closePopover?.(),
      () => {
        navigation.pushModal(EModalRoutes.DeveloperModal, {
          screen: ETabDeveloperRoutes.TabDeveloper,
        });
      },
      { waitForAnimation: false },
    );
  }, [closePopover, navigation]);

  const items = useMemo(() => {
    return [
      {
        title: intl.formatMessage({ id: ETranslations.settings_contact_us }),
        icon: 'HelpSupportOutline' as const,
        testID: 'more-action-support' as const,
        onPress: handleHelpAndSupport,
        trackID: 'wallet-customer-support',
        showUnreadDot: hasUnreadSupportMessages,
      },

      {
        title: intl.formatMessage({ id: ETranslations.sidebar_refer_a_friend }),
        lottieSrc:
          themeVariant === 'light' ? GiftExpandOnLight : GiftExpandOnDark,
        testID: 'referral' as const,
        onPress: handleReferFriends,
        trackID: 'wallet-referral',
        keepOpenOnPress: true,
        disabled: isReferralEntryPending,
        isLoading: isReferralEntryLoading,
      },
      {
        title: intl.formatMessage({ id: ETranslations.subsidy_center__title }),
        icon: 'FlashOutline' as const,
        testID: 'more-action-subsidy-center' as const,
        onPress: handleSubsidyCenter,
        trackID: 'wallet-subsidy-center',
      },
      ...(showReviewControlledFeatures
        ? [
            {
              title: intl.formatMessage({ id: ETranslations.global_redeem }),
              icon: 'TicketOutline' as const,
              onPress: handleRedeem,
              trackID: 'wallet-redeem',
            },
          ]
        : []),
      ...(showDevModeEntryInMoreMenu
        ? [
            {
              title: intl.formatMessage({ id: ETranslations.global_dev_mode }),
              icon: 'CodeBracketsOutline' as const,
              testID: 'more-action-dev-mode' as const,
              onPress: handleDevMode,
              trackID: 'wallet-dev-mode',
            },
          ]
        : []),
    ];
  }, [
    handleHelpAndSupport,
    hasUnreadSupportMessages,
    handleRedeem,
    intl,
    themeVariant,
    handleReferFriends,
    isReferralEntryPending,
    isReferralEntryLoading,
    handleSubsidyCenter,
    handleDevMode,
    showReviewControlledFeatures,
  ]);
  return (
    <BaseMoreActionGrid
      title={intl.formatMessage({ id: ETranslations.global_more })}
      items={items}
    />
  );
};

function MoreActionMenuCard({
  isDesktopMode = false,
}: {
  isDesktopMode?: boolean;
}) {
  return (
    <YStack
      mx={isDesktopMode ? '$0' : '$5'}
      py={isDesktopMode ? '$2' : '$4'}
      gap={isDesktopMode ? '$3' : '$4'}
      bg={isDesktopMode ? '$transparent' : '$bg'}
      $theme-dark={isDesktopMode ? undefined : MORE_ACTION_CARD_DARK_STYLE}
      borderRadius={isDesktopMode ? '$0' : '$4'}
      borderCurve="continuous"
      overflow="hidden"
    >
      <MoreActionGeneralGrid />
      <MoreActionWalletGrid />
      <MoreActionMoreGrid />
    </YStack>
  );
}

function MoreActionDevice() {
  const intl = useIntl();
  const { pushToDeviceList } = useDeviceManagerNavigation();
  const hwQrWalletListResult = usePromiseResult<
    Array<IDeviceManagementListItem>
  >(
    async () => {
      const r =
        await backgroundApiProxy.serviceAccount.getAllHwQrWalletWithDevice({
          filterHiddenWallet: true,
        });
      const devices: Array<IDeviceManagementListItem> =
        getDeviceManagementWallets(Object.values(r)).toSorted((a, b) => {
          // Sort by walletOrder or fallback to walletNo
          const orderA = a.wallet.walletOrder || a.wallet.walletNo;
          const orderB = b.wallet.walletOrder || b.wallet.walletNo;
          return orderA - orderB;
        });

      for (const item of devices) {
        const firmwareTypeBadge = await deviceUtils.getFirmwareType({
          features: item.device?.featuresInfo,
        });
        item.firmwareTypeBadge = firmwareTypeBadge;
        item.isQrWallet = accountUtils.isQrWallet({
          walletId: item.wallet.id,
        });
      }
      return devices;
    },
    [],
    {
      checkIsFocused: false,
    },
  );
  const hwQrWalletList = hwQrWalletListResult.result ?? [];
  const refreshHwQrWalletList = hwQrWalletListResult.run;

  useFocusEffect(
    useCallback(() => {
      void refreshHwQrWalletList({ alwaysSetState: true });
    }, [refreshHwQrWalletList]),
  );

  useEffect(() => {
    const refreshWallets = () => {
      void refreshHwQrWalletList({ alwaysSetState: true });
    };
    appEventBus.on(EAppEventBusNames.WalletUpdate, refreshWallets);
    appEventBus.on(EAppEventBusNames.WalletRemove, refreshWallets);
    return () => {
      appEventBus.off(EAppEventBusNames.WalletUpdate, refreshWallets);
      appEventBus.off(EAppEventBusNames.WalletRemove, refreshWallets);
    };
  }, [refreshHwQrWalletList]);

  const handleDevice = useCallback(() => {
    defaultLogger.ui.button.click({
      trackId: 'wallet-device-management',
    });
    pushToDeviceList();
  }, [pushToDeviceList]);

  return (
    <YStack
      bg="$bg"
      $theme-dark={MORE_ACTION_CARD_DARK_STYLE}
      borderRadius="$4"
      borderCurve="continuous"
      mx="$5"
      px="$4"
      onPress={handleDevice}
      hoverStyle={{
        bg: '$bgHover',
      }}
      pressStyle={{
        bg: '$bgActive',
      }}
    >
      {hwQrWalletList.length > 0 ? (
        <>
          {/* Header */}
          <XStack jc="space-between" ai="center" py="$3">
            <XStack ai="center" gap="$1">
              <SizableText size="$headingSm" color="$text">
                {intl.formatMessage({ id: ETranslations.global_device })}
              </SizableText>
              <SizableText size="$headingSm" color="$textSubdued">
                ({hwQrWalletList.length})
              </SizableText>
            </XStack>
            <SizableText size="$bodyMdMedium" color="$textSubdued">
              {intl.formatMessage({ id: ETranslations.global_manage })}
            </SizableText>
          </XStack>
          {/* Avatars */}
          <XStack gap="$1" pb="$4" pt="$0.5" ai="center">
            {hwQrWalletList.slice(0, 5).map((item) => (
              <WalletAvatar
                size={44}
                key={item.wallet.id}
                wallet={item.wallet}
                badge={item.isQrWallet ? 'QR' : undefined}
              />
            ))}
            {hwQrWalletList.length > 5 ? (
              <Stack
                w={32}
                h={44}
                bg="$bgStrong"
                borderRadius="$2"
                ai="center"
                jc="center"
                ml="$2"
              >
                <SizableText size="$bodyMdMedium" color="$textDisabled">
                  +{hwQrWalletList.length - 5}
                </SizableText>
              </Stack>
            ) : null}
          </XStack>
        </>
      ) : (
        <XStack jc="space-between" ai="center" gap="$6" py="$3">
          <XStack ai="center" gap="$2" flex={1}>
            <Image
              w="$11"
              h="$11"
              source={require('@onekeyhq/kit/assets/hardwallet_together_logo.png')}
            />
            <SizableText
              size="$headingSm"
              numberOfLines={1}
              color="$text"
              flex={1}
            >
              {intl.formatMessage({
                id: ETranslations.wallet_connect_hardware_wallet,
              })}
            </SizableText>
          </XStack>
          <SizableText size="$bodyMdMedium" color="$textSubdued">
            {intl.formatMessage({ id: ETranslations.global_add })}
          </SizableText>
        </XStack>
      )}
    </YStack>
  );
}

function MoreActionFixedFooter({ isDesktopMode }: { isDesktopMode: boolean }) {
  return (
    <YStack
      py={isDesktopMode ? '$1' : '$2'}
      bg={isDesktopMode ? '$bg' : '$bgSubdued'}
      $theme-dark={isDesktopMode ? undefined : MORE_ACTION_CANVAS_DARK_STYLE}
      flexShrink={0}
      borderTopWidth={isDesktopMode ? StyleSheet.hairlineWidth : 0}
      borderTopColor="$borderSubdued"
      borderBottomLeftRadius="$3"
      borderBottomRightRadius="$3"
    >
      <MoreActionAboutCard isDesktopMode={isDesktopMode} />
    </YStack>
  );
}

function BaseMoreActionContent({ fixedFooter }: { fixedFooter: boolean }) {
  const isDesktopMode = useIsDesktopModeUIInTabPages();
  const isTravelMode =
    travelModeManager.getRuntimeEnvironmentSync().profile.kind ===
    'travel-mode';
  const body = (
    <>
      {platformEnv.isWebDappMode ? null : <UpdateReminders />}
      {platformEnv.isWebDappMode ? null : <MoreActionOneKeyId />}
      {isDesktopMode && !platformEnv.isWebDappMode ? (
        <Divider mx="$5" mt="$1" mb="$1" borderColor="$neutral3" />
      ) : null}
      <YStack
        gap="$4"
        pt={platformEnv.isWebDappMode && !isDesktopMode ? '$4' : undefined}
        pb={isDesktopMode ? '$0' : '$5'}
      >
        {isDesktopMode || isTravelMode ? null : <MoreActionDevice />}
        <MoreActionMenuCard isDesktopMode={isDesktopMode} />
        {fixedFooter ? null : (
          <MoreActionAboutCard isDesktopMode={isDesktopMode} />
        )}
      </YStack>
    </>
  );

  return (
    <YStack
      flex={isDesktopMode ? undefined : 1}
      minHeight={isDesktopMode ? undefined : 0}
      {...(isDesktopMode ? MORE_ACTION_DESKTOP_HUG_SCROLL_STYLE : undefined)}
      bg={isDesktopMode ? '$bg' : '$bgSubdued'}
      $theme-dark={isDesktopMode ? undefined : MORE_ACTION_CANVAS_DARK_STYLE}
    >
      {isDesktopMode ? (
        <YStack
          overflow="hidden"
          style={MORE_ACTION_DESKTOP_BODY_OVERFLOW_STYLE}
          {...MORE_ACTION_DESKTOP_HUG_SCROLL_STYLE}
        >
          {body}
        </YStack>
      ) : (
        <ScrollView overflow="scroll" flex={1}>
          {body}
        </ScrollView>
      )}
      {fixedFooter ? (
        <MoreActionFixedFooter isDesktopMode={isDesktopMode} />
      ) : null}
    </YStack>
  );
}

export function MoreActionContentPage() {
  return (
    <MoreActionProvider>
      <YStack
        flex={1}
        bg="$bgSubdued"
        $theme-dark={MORE_ACTION_CANVAS_DARK_STYLE}
      >
        <MoreActionContentHeader showBackButton />
        <BaseMoreActionContent fixedFooter={false} />
      </YStack>
    </MoreActionProvider>
  );
}

const NAVIGATION_ACTION_TYPES = new Set([
  'GO_BACK',
  'PUSH',
  'NAVIGATE',
  'POP_TO_TOP',
  'POP_TO',
  'POP',
  'NAVIGATE_DEPRECATED',
  'RESET',
  'REPLACE',
  'JUMP_TO',
]);
// A menu in a popover closes as soon as the app navigates.
export function useClosePopoverOnNavigate() {
  const { closePopover } = usePopoverContext();

  useEffect(() => {
    const unsubscribe = rootNavigationRef.current?.addListener(
      '__unsafe_action__',
      ({ data }) => {
        if (NAVIGATION_ACTION_TYPES.has(data.action.type)) {
          void closePopover?.();
        }
      },
    );
    return () => {
      unsubscribe?.();
    };
  }, [closePopover]);
}

function MoreActionContent({
  containerStyle,
}: {
  containerStyle?: IYStackProps;
}) {
  const isDesktopMode = useIsDesktopModeUIInTabPages();
  useClosePopoverOnNavigate();
  return (
    <MoreActionProvider>
      <YStack
        maxHeight={
          isDesktopMode ? MORE_ACTION_DESKTOP_POPOVER_MAX_HEIGHT : undefined
        }
        overflow={isDesktopMode ? 'hidden' : undefined}
        minHeight={0}
        bg={isDesktopMode ? '$bg' : '$bgSubdued'}
        $theme-dark={isDesktopMode ? undefined : MORE_ACTION_CANVAS_DARK_STYLE}
        {...containerStyle}
      >
        <MoreActionContentHeader />
        <BaseMoreActionContent fixedFooter />
      </YStack>
    </MoreActionProvider>
  );
}

function Dot({
  color,
  ...props
}: { color: IStackStyle['bg'] } & Omit<IStackProps, 'color'>) {
  return (
    <Stack
      position="absolute"
      right="$-2.5"
      top="$-2"
      alignItems="flex-end"
      w="$10"
      pointerEvents="none"
      {...props}
    >
      <Stack
        bg="$bgApp"
        borderRadius="$full"
        borderWidth={2}
        borderColor="$transparent"
      >
        <Stack
          px="$1"
          borderRadius="$full"
          bg={color}
          minWidth="$4"
          height="$4"
          alignItems="center"
          justifyContent="center"
        >
          <Stack
            width="$1"
            height="$1"
            backgroundColor="white"
            borderRadius="$full"
          />
        </Stack>
      </Stack>
    </Stack>
  );
}

function MoreButtonWithDot({ onPress }: { onPress?: IButtonProps['onPress'] }) {
  const intl = useIntl();
  const isDesktopMode = useIsDesktopModeUIInTabPages();
  const isShowUpgradeDot = useIsShowAppUpdateDot();
  const isShowRedDot = useIsShowRedDot();
  const hasUnreadSupportMessages = useIntercomUnreadCount() > 0;

  // Large dot for mobile
  const dot = useMemo(() => {
    if (hasUnreadSupportMessages) {
      return <Dot color="$bgCriticalStrong" />;
    }
    if (isShowUpgradeDot) {
      return (
        <Dot
          // Accent (brand green) to match the header "Update now" button.
          color="$bgAccent"
          top={isDesktopMode ? 0 : '$-2'}
          right={isDesktopMode ? undefined : '$-2.5'}
        />
      );
    }
    return null;
  }, [hasUnreadSupportMessages, isDesktopMode, isShowUpgradeDot]);

  // Small dot for desktop (similar to DesktopTabItem)
  const desktopDot = useMemo(() => {
    if (!isShowUpgradeDot && !isShowRedDot && !hasUnreadSupportMessages) {
      return null;
    }
    return (
      <Stack
        width="$3"
        height="$3"
        // Unread support takes priority over the green update indicator.
        bg={
          isShowUpgradeDot && !hasUnreadSupportMessages
            ? '$bgAccent'
            : '$bgCriticalStrong'
        }
        borderRadius="$full"
        position="absolute"
        right={-4}
        top={-3}
        borderWidth="$0.5"
        borderColor="$bgSidebar"
      />
    );
  }, [isShowUpgradeDot, isShowRedDot, hasUnreadSupportMessages]);

  const handleMoreActionPage = useCallback(() => {
    rootNavigationRef.current?.navigate(ERootRoutes.FullScreenPush, {
      screen: EFullScreenPushRoutes.ActionCenter,
      params: {
        screen: EActionCenterPages.ActionCenter,
      },
    });
  }, []);

  if (isDesktopMode) {
    return (
      <YStack
        testID="more-action-desktop"
        p="$2"
        borderRadius="$2"
        hoverStyle={{ bg: '$bgHover' }}
        onPress={onPress}
      >
        <Stack position="relative">
          <Icon name="DotGridOutline" size="$6" color="$iconSubdued" />
          {desktopDot}
        </Stack>
      </YStack>
    );
  }

  return (
    <XStack>
      <HeaderIconButton
        testID="moreActions"
        onPress={handleMoreActionPage}
        title={intl.formatMessage({ id: ETranslations.explore_options })}
        icon="DotGridOutline"
      />
      {dot}
    </XStack>
  );
}

function MoreActionButtonCmp() {
  const intl = useIntl();
  const isDesktopMode = useIsDesktopModeUIInTabPages();
  const media = useMedia();
  if (!isDesktopMode) {
    return <MoreButtonWithDot />;
  }

  const trigger = (
    <Tooltip
      triggerAsChild
      placement={platformEnv.isWebDappMode || media.md ? 'bottom' : 'right'}
      renderTrigger={<MoreButtonWithDot />}
      renderContent={intl.formatMessage({
        id: ETranslations.address_book_menu_title,
      })}
    />
  );

  return (
    <Popover
      title={intl.formatMessage({ id: ETranslations.address_book_menu_title })}
      showHeader={false}
      keepChildrenMounted
      floatingPanelProps={{
        maxWidth: 384,
        width: 384,
        maxHeight: MORE_ACTION_DESKTOP_POPOVER_MAX_HEIGHT,
        p: 0,
        overflow: 'hidden',
        style: { transformOrigin: 'bottom left' },
      }}
      placement={platformEnv.isWebDappMode ? 'bottom-end' : 'right-end'}
      renderTrigger={trigger}
      renderContent={
        <MoreActionContent containerStyle={{ maxWidth: 384, width: 384 }} />
      }
    />
  );
}

// Firmware update detection rides on the More button; the native profile
// avatar that replaces it on the phone wallet home mounts it instead.
export function HomeFirmwareUpdateDetectHost() {
  return platformEnv.isWebDappMode ? null : (
    <Suspense fallback={null}>
      <LazyHomeFirmwareUpdateDetect />
    </Suspense>
  );
}

export function MoreActionButton() {
  return (
    <MoreActionProvider>
      <HomeFirmwareUpdateDetectHost />
      <MoreActionButtonCmp />
    </MoreActionProvider>
  );
}
