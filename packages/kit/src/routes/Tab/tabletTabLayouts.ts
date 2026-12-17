import type { ITabStackNavigatorLayout } from '@onekeyhq/components';

// The layouts that split a tab into two columns on a tablet. Only the native
// file has them, so the other apps do not load them at startup.
type ITabletTabLayout = ITabStackNavigatorLayout | undefined;

export const MarketTabNavigatorLayout: ITabletTabLayout = undefined;
export const PerpTabNavigatorLayout: ITabletTabLayout = undefined;
