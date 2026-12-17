import { useLayoutEffect } from 'react';
import type { ReactNode } from 'react';

import Animated, {
  useAnimatedStyle,
  useReducedMotion,
} from 'react-native-reanimated';

import {
  Divider,
  YStack,
  usePageFooterSafeAreaBottom,
  usePageFooterTabBarHeight,
  useSafeAreaInsets,
} from '@onekeyhq/components';
import { getRightColumnSide } from '@onekeyhq/kit/src/components/InPageTwoColumn/getInPageColumnWidths';
import { useInPageTabBarSpace } from '@onekeyhq/kit/src/components/InPageTwoColumn/useInPageTabBarSpace';
import { useSteppedMotion } from '@onekeyhq/kit/src/components/InPageTwoColumn/useSteppedMotion';
import {
  TABLET_ACTION_BAR_MAX_WIDTH,
  getTabletActionBarWidthProps,
} from '@onekeyhq/kit/src/utils/tabletActionBarWidth';

import {
  useIsMarketDetailAboveTabBar,
  useMarketTwoColumn,
} from '../../MarketTabLayout/MarketTwoColumnContext';

import type { IMarketDetailMotion } from '../../MarketTabLayout/MarketTwoColumnContext';

const HORIZONTAL_PADDING = 20;
const MIN_BOTTOM_INSET = 16;
// Keeps the trade buttons from touching the tab bar that floats under them.
const TAB_BAR_GAP = 12;

// Moves the footer down as a page opens in the left column, where it hides the
// tab bar until it closes with the detail. 0: above the tab bar. 1: down.
function useFooterDrop(isListPageOpen: boolean) {
  const isReducedMotion = useReducedMotion();
  const { value, moveTo } = useSteppedMotion({
    initial: isListPageOpen ? 1 : 0,
  });
  useLayoutEffect(() => {
    moveTo(isListPageOpen ? 1 : 0, !isReducedMotion);
  }, [isListPageOpen, isReducedMotion, moveTo]);
  return value;
}

// The position line and the trade buttons are always laid out where they sit
// beside the market home, above its tab bar. Full screen only moves them from
// there, in step with the columns, so neither end of the push shows a jump when
// the detail's own layout changes. The footer is drawn over the page above it,
// which takes the room of the tab bar for as long as that is hidden.
function TwoColumnFooter({
  motion: { progress, besideListWidth, fullWidth },
  children,
}: {
  motion: IMarketDetailMotion;
  children: ReactNode;
}) {
  const { isListPageOpen } = useMarketTwoColumn();
  const isAboveTabBar = useIsMarketDetailAboveTabBar();
  const dropped = useFooterDrop(isListPageOpen);
  const { bottom } = useSafeAreaInsets();
  const bottomInset = useInPageTabBarSpace(true) + TAB_BAR_GAP;
  const drop = bottomInset - (bottom || MIN_BOTTOM_INSET);
  const width = besideListWidth - HORIZONTAL_PADDING * 2;
  const wideWidth = Math.min(
    TABLET_ACTION_BAR_MAX_WIDTH,
    fullWidth - HORIZONTAL_PADDING * 2,
  );
  const shift =
    getRightColumnSide() * ((fullWidth - wideWidth) / 2 - HORIZONTAL_PADDING);

  const movedStyle = useAnimatedStyle(
    () => ({
      transform: [
        { translateY: Math.max(progress.value, dropped.value) * drop },
      ],
    }),
    [drop, dropped, progress],
  );
  const contentStyle = useAnimatedStyle(
    () => ({
      width: width + progress.value * (wideWidth - width),
      transform: [{ translateX: progress.value * shift }],
    }),
    [progress, shift, wideWidth, width],
  );

  return (
    <YStack testID="market-detail-footer" mt={isAboveTabBar ? 0 : -drop}>
      <Animated.View testID="market-detail-footer-moved" style={[movedStyle]}>
        <YStack bg="$bgApp">
          <Divider />
          <YStack
            testID="market-detail-footer-inset"
            px={HORIZONTAL_PADDING}
            pb={bottomInset}
          >
            <Animated.View
              testID="market-detail-footer-content"
              style={[contentStyle]}
            >
              {children}
            </Animated.View>
          </YStack>
        </YStack>
      </Animated.View>
    </YStack>
  );
}

// The footer is a plain flex sibling, not a Page.Footer, so it claims the
// bottom inset itself. A detail in one column hides the tab bar, and the bar's
// height is the safety net for a missed HideTabBar request. The placeholder can
// render before the bar is hidden, so it only leaves the safe area.
function OneColumnFooter({
  isPlaceholder,
  children,
}: {
  isPlaceholder?: boolean;
  children: ReactNode;
}) {
  const { bottom } = useSafeAreaInsets();
  const safeAreaBottom = usePageFooterSafeAreaBottom();
  const tabBarHeight = usePageFooterTabBarHeight();
  const bottomInset = isPlaceholder ? bottom : safeAreaBottom + tabBarHeight;
  return (
    <YStack testID="market-detail-footer">
      <Divider />
      <YStack
        testID="market-detail-footer-inset"
        px={HORIZONTAL_PADDING}
        pb={bottomInset || MIN_BOTTOM_INSET}
      >
        <YStack
          testID="market-detail-footer-content"
          {...getTabletActionBarWidthProps()}
        >
          {children}
        </YStack>
      </YStack>
    </YStack>
  );
}

// Takes the place of the footer in a detail without one.
export function MarketDetailTabBarSpacer() {
  const height = useInPageTabBarSpace(useIsMarketDetailAboveTabBar());
  return <YStack testID="market-detail-tab-bar-spacer" h={height} />;
}

export function MarketDetailFooterFrame({
  isPlaceholder,
  children,
}: {
  isPlaceholder?: boolean;
  children: ReactNode;
}) {
  const { detailMotion } = useMarketTwoColumn();
  return detailMotion ? (
    <TwoColumnFooter motion={detailMotion}>{children}</TwoColumnFooter>
  ) : (
    <OneColumnFooter isPlaceholder={isPlaceholder}>{children}</OneColumnFooter>
  );
}
