import { useMemo } from 'react';

import { getFontSize, getTokenValue, useTheme } from '@onekeyhq/components';
import { BRAND_FONT_NATIVE_FAMILY } from '@onekeyhq/components/src/hocs/Provider/fonts/brandFont';

import { MOBILE_TRADING_TAB_STYLE } from './MobileTradingTabBar';

import type { CollapsiblePagerNativeTabBarStyle } from 'react-native-pager-view';

export function useTradingTabStyle(height: number, inset: '$4' | '$5') {
  const theme = useTheme();
  // Adjacent buttons split the gap so the full space stays tappable.
  const itemPaddingHorizontal =
    getTokenValue(MOBILE_TRADING_TAB_STYLE.gap, 'space') / 2;
  return useMemo<CollapsiblePagerNativeTabBarStyle>(
    () => ({
      height,
      itemPaddingHorizontal,
      contentPaddingHorizontal:
        getTokenValue(inset, 'space') - itemPaddingHorizontal,
      itemSpacing: 0,
      fontSize: getFontSize(MOBILE_TRADING_TAB_STYLE.textSize),
      fontFamily: BRAND_FONT_NATIVE_FAMILY.semibold,
      backgroundColor: 'transparent',
      activeTextColor: theme.text.val,
      inactiveTextColor: theme.textSubdued.val,
      indicatorColor: theme.borderActive.val,
      indicatorHeight: MOBILE_TRADING_TAB_STYLE.indicatorHeight,
      indicatorBottom: 1,
    }),
    [
      height,
      inset,
      itemPaddingHorizontal,
      theme.text.val,
      theme.textSubdued.val,
      theme.borderActive.val,
    ],
  );
}
