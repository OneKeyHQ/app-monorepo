import { useMemo } from 'react';

import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated from 'react-native-reanimated';

import { Stack } from '@onekeyhq/components';

import { LazyLoadPage } from '../../../components/LazyLoadPage';

import { useListPageSlide } from './useListPageSlide';

import type { IMarketListPage } from './marketTabLayoutState';

const MarketBannerDetailInTabLayout = LazyLoadPage(() =>
  import('../MarketBannerDetail').then((module) => ({
    default: module.MarketBannerDetailInTabLayout,
  })),
);

const EDGE_SWIPE_WIDTH = 24;
const EDGE_SWIPE_HIT_SLOP = { left: 0, width: EDGE_SWIPE_WIDTH };

const styles = StyleSheet.create({
  page: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  // Off the window's edge while the page is in place.
  edge: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: -StyleSheet.hairlineWidth,
    width: StyleSheet.hairlineWidth,
  },
});

// A banner page over the market home (see MarketTabNavigatorLayout).
export function MarketListPageLayer({
  params,
  width,
  isCovered,
  onCloseStart,
  onClose,
}: {
  params: IMarketListPage['params'];
  width: number;
  // Another list page is in front of it.
  isCovered: boolean;
  onCloseStart: () => void;
  onClose: () => void;
}) {
  const {
    isClosing,
    closePage,
    pageRef,
    pageStyle,
    handleSwipe,
    handleSwipeEnd,
  } = useListPageSlide({ width, onCloseStart, onClose });
  const edgeSwipe = useMemo(
    () =>
      Gesture.Pan()
        .enabled(!isClosing)
        .hitSlop(EDGE_SWIPE_HIT_SLOP)
        .activeOffsetX(10)
        .failOffsetY([-10, 10])
        .onUpdate(({ translationX }) => {
          'worklet';

          handleSwipe(translationX);
        })
        .onEnd(({ translationX, velocityX }) => {
          'worklet';

          handleSwipeEnd(translationX, velocityX);
        }),
    [handleSwipe, handleSwipeEnd, isClosing],
  );

  return (
    <GestureDetector gesture={edgeSwipe}>
      <Animated.View
        ref={pageRef}
        collapsable={false}
        style={[styles.page, pageStyle]}
        pointerEvents={isClosing ? 'none' : 'auto'}
        accessibilityElementsHidden={isCovered}
      >
        <MarketBannerDetailInTabLayout
          params={params}
          hidesTabBar={!isClosing}
          onBack={closePage}
        />
        <View style={styles.edge} pointerEvents="none">
          <Stack flex={1} bg="$borderSubdued" />
        </View>
      </Animated.View>
    </GestureDetector>
  );
}
