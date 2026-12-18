import { createElement } from 'react';
import type { ComponentType } from 'react';

import { isNativeTablet } from '@onekeyhq/components';
import type { IStackNavigationOptions } from '@onekeyhq/components';

// On a tablet the tab's layout draws its list pages below the tab's native
// screens (see MarketTabNavigatorLayout and PerpTabNavigatorLayout). The page's
// own screen is empty then, and the list shows through it.
// Both ask for the device as they render: while the routes load, Android cannot
// tell a foldable yet.

export const getListScreenOptions = (): IStackNavigationOptions =>
  isNativeTablet()
    ? {
        animation: 'none',
        headerShown: false,
        contentStyle: { backgroundColor: 'transparent' },
      }
    : {};

export function createListScreen<P extends object>(
  Page: ComponentType<P>,
  TabletScreen: ComponentType = () => null,
) {
  return function ListScreen(props: P) {
    return isNativeTablet()
      ? createElement(TabletScreen)
      : createElement(Page, props);
  };
}
