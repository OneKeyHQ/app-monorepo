import type { ITabStackNavigatorLayout } from '@onekeyhq/components';

// The layouts that split a tab into two columns on iPad. Only the iOS file has
// them, so the other apps do not load them at startup.
type IIPadTabLayout = ITabStackNavigatorLayout | undefined;

export const MarketTabNavigatorLayout: IIPadTabLayout = undefined;
export const PerpTabNavigatorLayout: IIPadTabLayout = undefined;
