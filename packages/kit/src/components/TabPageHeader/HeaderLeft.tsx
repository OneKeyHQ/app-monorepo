import { Fragment, type ReactNode, useCallback, useMemo } from 'react';

import { useIntl } from 'react-intl';
import { StyleSheet, TouchableOpacity } from 'react-native';
import Animated, {
  interpolateColor,
  useAnimatedStyle,
} from 'react-native-reanimated';

import {
  DebugRenderTracker,
  NavBackButton,
  Page,
  SizableText,
  XStack,
  fs,
  rootNavigationRef,
  useMedia,
  useTheme,
} from '@onekeyhq/components';
import { BRAND_FONT_NATIVE_FAMILY } from '@onekeyhq/components/src/hocs/Provider/fonts/brandFont';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EDiscoveryModalRoutes,
  EModalRoutes,
  ETabMarketRoutes,
  ETabRoutes,
} from '@onekeyhq/shared/src/routes';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';

import useAppNavigation from '../../hooks/useAppNavigation';
import { urlAccountNavigation } from '../../views/Home/pages/urlAccount/urlAccountUtils';
import { AccountSelectorProviderMirror } from '../AccountSelector/AccountSelectorProvider';

import { WalletConnectionGroup } from './components';
import { UrlAccountPageHeader } from './urlAccountPageHeader';

import type { SharedValue } from 'react-native-reanimated';

export function HeaderLeftCloseButton() {
  return (
    <Page.Close>
      <NavBackButton />
    </Page.Close>
  );
}
const discoveryTabs = platformEnv.isNative
  ? [ETranslations.global_earn, ETranslations.global_browser]
  : [ETranslations.global_market, ETranslations.global_earn];

// Static styles for animated text to match $headingXl token
const animatedTextStyles = StyleSheet.create({
  text: {
    fontSize: fs(20),
    fontWeight: '600',
    lineHeight: fs(28),
    fontFamily: BRAND_FONT_NATIVE_FAMILY.semibold,
  },
});

function getDiscoveryHeaderTabTestID(translationId: ETranslations) {
  return `discovery-header-tab-${translationId.split('.').at(-1)}`;
}

function SegmentText({
  translationId,
  selected,
}: {
  translationId: (typeof discoveryTabs)[number];
  selected: boolean;
}) {
  const intl = useIntl();
  const handlePress = useCallback(() => {
    appEventBus.emit(EAppEventBusNames.SwitchDiscoveryTabInNative, {
      tab: translationId as
        | ETranslations.global_market
        | ETranslations.global_browser
        | ETranslations.global_earn,
      switchType: 'tap',
    });
  }, [translationId]);
  return (
    <TouchableOpacity
      testID={getDiscoveryHeaderTabTestID(translationId)}
      onPress={handlePress}
      activeOpacity={1}
    >
      <SizableText
        size="$headingXl"
        color={selected ? '$text' : '$textSubdued'}
        onPress={handlePress}
      >
        {intl.formatMessage({ id: translationId })}
      </SizableText>
    </TouchableOpacity>
  );
}

function AnimatedSegmentText({
  translationId,
  index,
  pageScrollPosition,
}: {
  translationId: (typeof discoveryTabs)[number];
  index: number;
  pageScrollPosition: SharedValue<number>;
}) {
  const intl = useIntl();
  const theme = useTheme();
  const activeColor = theme.text.val;
  const inactiveColor = theme.textSubdued.val;

  const handlePress = useCallback(() => {
    appEventBus.emit(EAppEventBusNames.SwitchDiscoveryTabInNative, {
      tab: translationId as
        | ETranslations.global_market
        | ETranslations.global_browser
        | ETranslations.global_earn,
      switchType: 'tap',
    });
  }, [translationId]);

  const animatedColorStyle = useAnimatedStyle(() => {
    const color = interpolateColor(
      pageScrollPosition.value,
      [index - 1, index, index + 1],
      [inactiveColor, activeColor, inactiveColor],
    );
    return { color };
  });

  return (
    <TouchableOpacity
      testID={getDiscoveryHeaderTabTestID(translationId)}
      onPress={handlePress}
      activeOpacity={1}
    >
      <Animated.Text
        style={[animatedTextStyles.text, animatedColorStyle]}
        numberOfLines={1}
      >
        {intl.formatMessage({ id: translationId })}
      </Animated.Text>
    </TouchableOpacity>
  );
}

export function DiscoveryHeaderSegment({
  selectedHeaderTab,
  pageScrollPosition,
}: {
  selectedHeaderTab?: ETranslations;
  pageScrollPosition?: SharedValue<number>;
}) {
  const navigation = useAppNavigation();
  return (
    <XStack gap="$4" ai="center">
      {discoveryTabs.map((tab, index) => (
        <Fragment key={tab}>
          {pageScrollPosition ? (
            <AnimatedSegmentText
              translationId={tab}
              index={index}
              pageScrollPosition={pageScrollPosition}
            />
          ) : (
            <SegmentText
              translationId={tab}
              selected={selectedHeaderTab === tab}
            />
          )}
          {platformEnv.isNative &&
          platformEnv.isDev &&
          tab === ETranslations.global_earn ? (
            <TouchableOpacity
              accessibilityRole="button"
              testID="discovery-gacha-demo"
              onPress={() =>
                navigation.pushFullModal(EModalRoutes.DiscoveryModal, {
                  screen: EDiscoveryModalRoutes.GachaDemo,
                })
              }
            >
              <SizableText size="$headingXl" color="$textSubdued">
                Gacha
              </SizableText>
            </TouchableOpacity>
          ) : null}
        </Fragment>
      ))}
    </XStack>
  );
}

export function HeaderLeft({
  selectedHeaderTab,
  sceneName,
  tabRoute,
  customHeaderLeftItems,
  pageScrollPosition,
}: {
  selectedHeaderTab?: ETranslations;
  sceneName: EAccountSelectorSceneName;
  tabRoute: ETabRoutes;
  customHeaderLeftItems?: ReactNode;
  pageScrollPosition?: SharedValue<number>;
}) {
  const { gtMd: _gtMd } = useMedia();
  const navigation = useAppNavigation();

  const items = useMemo(() => {
    if (customHeaderLeftItems) {
      return customHeaderLeftItems;
    }

    if (sceneName === EAccountSelectorSceneName.homeUrlAccount) {
      return (
        <XStack gap="$1.5">
          <NavBackButton
            onPress={() => {
              if (platformEnv.isWebDappMode) {
                rootNavigationRef.current?.navigate(
                  ETabRoutes.Market,
                  {
                    screen: ETabMarketRoutes.TabMarket,
                  },
                  {
                    pop: true,
                  },
                );
              } else {
                urlAccountNavigation.goBack(navigation);
              }
            }}
          />
          {platformEnv.isNativeIOS ? <UrlAccountPageHeader /> : null}
        </XStack>
      );
    }

    if (tabRoute === ETabRoutes.Discovery) {
      return platformEnv.isNative ||
        platformEnv.isExtensionUiPopup ||
        platformEnv.isExtensionUiSidePanel ? (
        <DiscoveryHeaderSegment
          selectedHeaderTab={selectedHeaderTab}
          pageScrollPosition={pageScrollPosition}
        />
      ) : null;
    }

    // For mobile and native platforms, keep the original layout
    return <WalletConnectionGroup tabRoute={tabRoute} />;
  }, [
    customHeaderLeftItems,
    navigation,
    sceneName,
    tabRoute,
    selectedHeaderTab,
    pageScrollPosition,
  ]);
  return (
    <AccountSelectorProviderMirror
      enabledNum={[0]}
      config={{
        sceneName,
        sceneUrl: '',
      }}
    >
      <DebugRenderTracker name="TabPageHeader__HeaderLeft" position="top-right">
        {items}
      </DebugRenderTracker>
    </AccountSelectorProviderMirror>
  );
}
