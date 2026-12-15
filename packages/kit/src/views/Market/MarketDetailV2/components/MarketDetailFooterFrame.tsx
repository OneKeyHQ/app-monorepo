import type { ReactNode } from 'react';

import Animated, { useAnimatedStyle } from 'react-native-reanimated';

import {
  Divider,
  YStack,
  usePageFooterSafeAreaBottom,
  usePageFooterTabBarHeight,
  useSafeAreaInsets,
} from '@onekeyhq/components';
import { useInPageTabBarSpace } from '@onekeyhq/kit/src/components/InPageTwoColumn/useInPageTabBarSpace';
import {
  IPAD_ACTION_BAR_MAX_WIDTH,
  getIPadActionBarWidthProps,
} from '@onekeyhq/kit/src/utils/iPadActionBarWidth';

import { useMarketTwoColumn } from '../../MarketTabLayout/MarketTwoColumnContext';

import type { IMarketDetailMotion } from '../../MarketTabLayout/MarketTwoColumnContext';

const HORIZONTAL_PADDING = 20;
const MIN_BOTTOM_INSET = 16;
// Keeps the trade buttons from touching the tab bar that floats under them.
const TAB_BAR_GAP = 12;

// The position line and the trade buttons are always laid out where they sit
// beside the market list. Full screen only moves them from there, in step with
// the columns, so neither end of the push shows a jump when the detail's own
// layout changes. The footer is drawn over the page above it, which takes the
// room below the list's tab bar for as long as the detail is wide.
function TwoColumnFooter({
  motion: { progress, besideListWidth, fullWidth },
  children,
}: {
  motion: IMarketDetailMotion;
  children: ReactNode;
}) {
  const { isListShown } = useMarketTwoColumn();
  const { bottom } = useSafeAreaInsets();
  const bottomInset = useInPageTabBarSpace(true) + TAB_BAR_GAP;
  const drop = bottomInset - (bottom || MIN_BOTTOM_INSET);
  const width = besideListWidth - HORIZONTAL_PADDING * 2;
  const wideWidth = Math.min(
    IPAD_ACTION_BAR_MAX_WIDTH,
    fullWidth - HORIZONTAL_PADDING * 2,
  );
  const shift = (fullWidth - wideWidth) / 2 - HORIZONTAL_PADDING;

  const movedStyle = useAnimatedStyle(
    () => ({ transform: [{ translateY: progress.value * drop }] }),
    [drop, progress],
  );
  const contentStyle = useAnimatedStyle(
    () => ({
      width: width + progress.value * (wideWidth - width),
      transform: [{ translateX: progress.value * shift }],
    }),
    [progress, shift, wideWidth, width],
  );

  return (
    <YStack testID="market-detail-footer" mt={isListShown ? 0 : -drop}>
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
          {...getIPadActionBarWidthProps()}
        >
          {children}
        </YStack>
      </YStack>
    </YStack>
  );
}

// What a detail without a footer leaves free for the tab bar, which stays under
// it beside the market list and is hidden otherwise.
export function useMarketDetailTabBarSpace() {
  const { isListShown } = useMarketTwoColumn();
  return useInPageTabBarSpace(isListShown);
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
