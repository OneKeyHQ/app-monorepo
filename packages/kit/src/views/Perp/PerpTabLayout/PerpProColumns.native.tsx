import { memo, useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { OverlayPageOwnerScope } from '@onekeyfe/react-native-native-overlay';
import { useNavigation, useRoute } from '@react-navigation/native';
import { StyleSheet } from 'react-native';

import {
  InPagePaneContext,
  XStack,
  YStack,
  useIsInPageTwoColumn,
  useTabSceneWindow,
} from '@onekeyhq/components';

import { getInPageColumnWidths } from '../../../components/InPageTwoColumn/getInPageColumnWidths';
import { LentNavigation } from '../../../components/InPageTwoColumn/LentNavigation';
import { useInPageTabBarSpace } from '../../../components/InPageTwoColumn/useInPageTabBarSpace';
import { MobilePerpMarketRoute } from '../pages/MobilePerpMarketRoute';

import {
  PerpTabInFrontContext,
  useIsPerpTabInFront,
} from './perpTabLayoutState';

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

// Tablets only: the home of the professional mode. In landscape the current
// pair's chart stands beside the trade form. Other pages, such as the chart's
// own, open over both.
export function PerpProColumns({ children }: { children: ReactNode }) {
  const isTwoColumn = useIsInPageTwoColumn();
  const isInFront = useIsPerpTabInFront();
  // The chart is slow to build. The trade form takes its column first, and
  // behind another tab, at launch or after a turn, the chart waits for the user
  // to open this one.
  const [hasChart, setHasChart] = useState(false);
  const needsChart = isTwoColumn && (hasChart || isInFront);
  useEffect(() => {
    const timer = setTimeout(() => setHasChart(needsChart));
    return () => clearTimeout(timer);
  }, [needsChart]);
  const { width: windowWidth } = useTabSceneWindow();
  const { leftWidth, rightWidth } = getInPageColumnWidths(windowWidth);
  const tabBarSpace = useInPageTabBarSpace(true);

  return (
    <PerpTabInFrontContext.Provider value={isInFront}>
      <XStack flex={1}>
        <YStack width={isTwoColumn ? leftWidth : windowWidth} overflow="hidden">
          <InPagePaneContext.Provider
            value={isTwoColumn ? 'primary' : undefined}
          >
            {children}
          </InPagePaneContext.Provider>
        </YStack>
        {isTwoColumn ? (
          <YStack
            width={rightWidth}
            pb={tabBarSpace}
            borderLeftWidth={StyleSheet.hairlineWidth}
            borderLeftColor="$borderSubdued"
          >
            {hasChart ? <PerpChartColumn width={rightWidth} /> : null}
          </YStack>
        ) : null}
      </XStack>
    </PerpTabInFrontContext.Provider>
  );
}
