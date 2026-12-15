import { StyleSheet, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated from 'react-native-reanimated';

import { Stack } from '@onekeyhq/components';

import { useListPageSlide } from '../../../components/InPageTwoColumn/useListPageSlide';
import { LazyLoadPage } from '../../../components/LazyLoadPage';

import type { IMarketListPage } from './marketTabLayoutState';

const MarketBannerDetailPage = LazyLoadPage(() =>
  import('../MarketBannerDetail').then((module) => ({
    default: module.MarketBannerDetailPage,
  })),
);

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
  ...slide
}: {
  params: IMarketListPage['params'];
} & Parameters<typeof useListPageSlide>[0]) {
  const { isClosing, closePage, pageRef, pageStyle, edgeSwipe } =
    useListPageSlide(slide);

  return (
    <GestureDetector gesture={edgeSwipe}>
      <Animated.View
        ref={pageRef}
        collapsable={false}
        style={[styles.page, pageStyle]}
      >
        <MarketBannerDetailPage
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
