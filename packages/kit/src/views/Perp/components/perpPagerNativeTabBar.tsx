import { useMemo } from 'react';

import { View } from 'react-native';

import { getFontSize, useTheme } from '@onekeyhq/components';
import { BRAND_FONT_NATIVE_FAMILY } from '@onekeyhq/components/src/hocs/Provider/fonts/brandFont';
import { fs, s } from '@onekeyhq/components/src/utils/scale';
import { MOBILE_TRADING_TAB_STYLE } from '@onekeyhq/kit/src/components/MobileTradingTabBar';

import type {
  CollapsiblePagerNativeTabBarStyle,
  CollapsiblePagerToolbarItem,
} from 'react-native-pager-view';

type IPerpPagerTabBarMetrics = {
  height: number;
  contentPaddingHorizontal: number;
  itemSpacing: number;
  indicatorHeight: number;
  // Moves labels from the vertical center of the bar; negative is up.
  labelOffsetY: number;
};

// Preserve the original sticky heights. Native buttons center the shared
// trading labels within the full bar, independently of this layout metric.
const LABEL_LINE_HEIGHT = fs(16);
const DIVIDER_HEIGHT = 1;

// Pro info tabs: py $2 items with a 1.5pt underline, $5 gaps, px $4 row.
// Each former label also had pr $0.5, so labels sit $5 + $0.5 apart.
export const PERP_PRO_TAB_BAR_METRICS: IPerpPagerTabBarMetrics = {
  height: s(8) * 2 + LABEL_LINE_HEIGHT + 1.5,
  contentPaddingHorizontal: s(16),
  itemSpacing: s(20) + s(2),
  indicatorHeight: 1.5,
  labelOffsetY: 0,
};

// Market detail tabs: pt $0.5 / pb $2 items with a $0.5 underline, the first
// item at $5 and the others $2 + $4 apart.
export const PERP_MARKET_TAB_BAR_METRICS: IPerpPagerTabBarMetrics = {
  height: s(2) + LABEL_LINE_HEIGHT + s(8) + s(2),
  contentPaddingHorizontal: s(20),
  itemSpacing: s(24),
  indicatorHeight: s(2),
  // The label sat $0.5 below the top, not centered: its center is at
  // $0.5 + 8 against the bar's (height / 2).
  labelOffsetY:
    s(2) + LABEL_LINE_HEIGHT / 2 - (s(2) + LABEL_LINE_HEIGHT + s(8) + s(2)) / 2,
};

// Sticky slot height: the native bar plus the divider below it.
export function getPerpPagerStickyHeight(metrics: IPerpPagerTabBarMetrics) {
  return metrics.height + DIVIDER_HEIGHT;
}

export function usePerpPagerNativeTabBarStyle(
  metrics: IPerpPagerTabBarMetrics,
): CollapsiblePagerNativeTabBarStyle {
  const theme = useTheme();
  const bgApp = theme.bgApp.val;
  const text = theme.text.val;
  const textSubdued = theme.textSubdued.val;
  const borderActive = theme.borderActive.val;
  return useMemo(
    () => ({
      variant: 'underline',
      height: metrics.height,
      contentPaddingHorizontal: metrics.contentPaddingHorizontal,
      itemSpacing: metrics.itemSpacing,
      itemPaddingHorizontal: 0,
      // Items size to their labels, as the former tabs did, instead of the
      // native 44pt minimum.
      itemMinWidth: 0,
      labelOffsetY: metrics.labelOffsetY,
      fontSize: getFontSize(MOBILE_TRADING_TAB_STYLE.textSize),
      fontFamily: BRAND_FONT_NATIVE_FAMILY.semibold,
      activeFontFamily: BRAND_FONT_NATIVE_FAMILY.semibold,
      backgroundColor: bgApp,
      activeTextColor: text,
      inactiveTextColor: textSubdued,
      indicatorColor: borderActive,
      indicatorHeight: metrics.indicatorHeight,
      indicatorBottom: 0,
    }),
    [bgApp, borderActive, metrics, text, textSubdued],
  );
}

export function usePerpMarketBookTabBarStyle(): CollapsiblePagerNativeTabBarStyle {
  const theme = useTheme();
  const bgApp = theme.bgApp.val;
  const bgActive = theme.bgActive.val;
  const bgHover = theme.bgHover.val;
  const text = theme.text.val;
  const textSubdued = theme.textSubdued.val;
  return useMemo(
    () => ({
      variant: 'pill',
      height: 28 + 2 * s(6),
      contentPaddingHorizontal: s(16),
      contentPaddingVertical: s(6),
      itemSpacing: s(4),
      // Match the small Button's px="$2.5" and transparent 1pt border.
      itemPaddingHorizontal: s(10) + 1,
      itemMinWidth: 0,
      fontSize: fs(14),
      fontFamily: BRAND_FONT_NATIVE_FAMILY.medium,
      backgroundColor: bgApp,
      activeTextColor: text,
      inactiveTextColor: textSubdued,
      indicatorColor: bgActive,
      itemHoverBackgroundColor: bgHover,
      itemPressedBackgroundColor: bgActive,
      indicatorAnimationEnabled: false,
    }),
    [bgActive, bgApp, bgHover, text, textSubdued],
  );
}

// A small tertiary IconButton: a $5 icon in a $1-padded bordered circle whose
// icon sits $4 from the trailing edge.
export function usePerpPagerToolbarItem(
  item: Pick<
    CollapsiblePagerToolbarItem,
    'iconName' | 'accessibilityLabel' | 'testID'
  >,
): CollapsiblePagerToolbarItem {
  const theme = useTheme();
  const iconColor = theme.iconSubdued.val;
  const hover = theme.bgHover.val;
  const pressed = theme.bgActive.val;
  const { iconName, accessibilityLabel, testID } = item;
  return useMemo(
    () => ({
      iconName,
      accessibilityLabel,
      testID,
      iconColor,
      hoverBackgroundColor: hover,
      pressedBackgroundColor: pressed,
      size: s(20) + 2 * s(4) + 2,
      iconSize: s(20),
      contentWidth: s(20),
      trailingInset: s(16),
    }),
    [accessibilityLabel, hover, iconColor, iconName, pressed, testID],
  );
}

// Drawn in the sticky slot under the native bar, which covers all but its
// bottom hairline.
export function PerpPagerTabBarDivider({
  metrics,
}: {
  metrics: IPerpPagerTabBarMetrics;
}) {
  const theme = useTheme();
  return (
    <View
      pointerEvents="none"
      style={{
        height: getPerpPagerStickyHeight(metrics),
        borderBottomWidth: DIVIDER_HEIGHT,
        borderBottomColor: theme.borderSubdued.val,
      }}
    />
  );
}
