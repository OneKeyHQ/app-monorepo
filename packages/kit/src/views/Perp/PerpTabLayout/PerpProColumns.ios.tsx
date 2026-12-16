import { memo, useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { OverlayPageOwnerScope } from '@onekeyfe/react-native-native-overlay';
import {
  useIsFocused,
  useNavigation,
  useRoute,
} from '@react-navigation/native';
import { StyleSheet, useWindowDimensions } from 'react-native';

import {
  InPagePaneContext,
  XStack,
  YStack,
  useIsInPageTwoColumn,
} from '@onekeyhq/components';

import { getInPageColumnWidths } from '../../../components/InPageTwoColumn/getInPageColumnWidths';
import { LentNavigation } from '../../../components/InPageTwoColumn/LentNavigation';
import { useInPageTabBarSpace } from '../../../components/InPageTwoColumn/useInPageTabBarSpace';
import { MobilePerpMarketRoute } from '../pages/MobilePerpMarketRoute';

import type { NavigationProp, ParamListBase } from '@react-navigation/native';

// Memoized so the tab bar sliding in or out, which reports its height, does not
// render the chart again.
const PerpChartColumn = memo(function PerpChartColumn({
  width,
}: {
  width: number;
}) {
  const navigation = useNavigation<NavigationProp<ParamListBase>>();
  const route = useRoute();
  return (
    <InPagePaneContext.Provider value="secondary">
      <LentNavigation navigation={navigation} route={route}>
        {/* The chart page shares the route key of the form's page; inside that
            page's owner scope it does not register a second page-overlay owner,
            whose removal on unmount would stop the form's own dialogs from
            opening. */}
        <OverlayPageOwnerScope ownerKey={route.key}>
          <MobilePerpMarketRoute columnWidth={width} />
        </OverlayPageOwnerScope>
      </LentNavigation>
    </InPagePaneContext.Provider>
  );
});

// iPad only: the home of the professional mode. In landscape the current pair's
// chart stands beside the trade form. Other pages, such as the chart's own, open
// over both.
export function PerpProColumns({ children }: { children: ReactNode }) {
  const isTwoColumn = useIsInPageTwoColumn();
  const isFocused = useIsFocused();
  // The Perps tab is rendered at launch; its chart only loads once the user has
  // opened the tab.
  const [hasVisited, setHasVisited] = useState(false);
  useEffect(() => {
    if (isFocused) setHasVisited(true);
  }, [isFocused]);
  const showChart = isTwoColumn && hasVisited;
  const { width: windowWidth } = useWindowDimensions();
  const { leftWidth, rightWidth } = getInPageColumnWidths(windowWidth);
  const tabBarSpace = useInPageTabBarSpace(true);

  return (
    <XStack flex={1}>
      <YStack width={showChart ? leftWidth : windowWidth} overflow="hidden">
        <InPagePaneContext.Provider value={showChart ? 'primary' : undefined}>
          {children}
        </InPagePaneContext.Provider>
      </YStack>
      {showChart ? (
        <YStack
          width={rightWidth}
          pb={tabBarSpace}
          borderLeftWidth={StyleSheet.hairlineWidth}
          borderLeftColor="$borderSubdued"
        >
          <PerpChartColumn width={rightWidth} />
        </YStack>
      ) : null}
    </XStack>
  );
}
