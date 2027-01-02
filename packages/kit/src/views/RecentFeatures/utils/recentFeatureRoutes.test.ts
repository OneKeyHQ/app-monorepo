import { RECENT_FEATURE_IDS } from '@onekeyhq/shared/src/consts/recentFeatures';
import {
  EChainSelectorPages,
  EModalDeviceManagementRoutes,
  EModalRoutes,
  EModalSettingRoutes,
  EScanQrCodeModalPages,
  ESettingsTabNames,
  ETabDeviceManagementRoutes,
  ETabReferFriendsRoutes,
  ETabRoutes,
} from '@onekeyhq/shared/src/routes';
import { EPrimePages } from '@onekeyhq/shared/src/routes/prime';

import { RECENT_FEATURE_ROUTES } from './recentFeatureRoutes';

import type { IRecentFeatureRoute } from './recentFeatureRoutes';

// Each of these must stay a type error. Loosening the route type so that one
// compiles leaves an unused directive, which fails the type check.
const NEVER_RECORDED: IRecentFeatureRoute[] = [
  // @ts-expect-error a category that leads to the recovery phrase
  {
    modal: EModalRoutes.SettingModal,
    screen: EModalSettingRoutes.SettingListSubModal,
    params: { name: ESettingsTabNames.Backup },
  },
  // @ts-expect-error the passcode and protection category
  {
    modal: EModalRoutes.SettingModal,
    screen: EModalSettingRoutes.SettingListSubModal,
    params: { name: ESettingsTabNames.Security },
  },
  // @ts-expect-error a category has to be named
  {
    modal: EModalRoutes.SettingModal,
    screen: EModalSettingRoutes.SettingListSubModal,
  },
  // @ts-expect-error the sidebar's category for the recovery phrase
  { settingsTab: ESettingsTabNames.Backup },
  // @ts-expect-error not a page of its own, it can nest any setting
  {
    modal: EModalRoutes.SettingModal,
    screen: EModalSettingRoutes.SettingListModal,
    params: { screen: EModalSettingRoutes.SettingProtectModal },
  },
  // @ts-expect-error protection
  {
    modal: EModalRoutes.SettingModal,
    screen: EModalSettingRoutes.SettingProtectModal,
  },
  // @ts-expect-error the form for a network, which also edits one
  {
    modal: EModalRoutes.ChainSelectorModal,
    screen: EChainSelectorPages.AddCustomNetwork,
  },
  // @ts-expect-error choosing a network
  {
    modal: EModalRoutes.ChainSelectorModal,
    screen: EChainSelectorPages.UnifiedNetworkSelector,
  },
  // @ts-expect-error travel mode
  {
    modal: EModalRoutes.SettingModal,
    screen: EModalSettingRoutes.SettingTravelModeModal,
  },
  // @ts-expect-error wallet transfer
  { modal: EModalRoutes.PrimeModal, screen: EPrimePages.PrimeTransfer },
  // @ts-expect-error cloud sync
  { modal: EModalRoutes.PrimeModal, screen: EPrimePages.PrimeCloudSync },
  // @ts-expect-error account deletion
  { modal: EModalRoutes.PrimeModal, screen: EPrimePages.PrimeDeleteAccount },
  // @ts-expect-error a device's PIN and wipe
  {
    modal: EModalRoutes.DeviceManagementModal,
    screen: EModalDeviceManagementRoutes.DeviceDetailModal,
  },
  {
    // @ts-expect-error importing a wallet scans on the same page
    modal: EModalRoutes.ScanQrCodeModal,
    // @ts-expect-error
    screen: EScanQrCodeModalPages.ScanQrCodeStack,
  },
  // @ts-expect-error the wallet tab is not a feature
  { tab: ETabRoutes.Home },
  // @ts-expect-error the tab's page for a device's PIN and wipe
  {
    tab: ETabRoutes.DeviceManagement,
    tabPage: ETabDeviceManagementRoutes.DeviceDetail,
  },
  // @ts-expect-error not where the tab opens
  {
    tab: ETabRoutes.ReferFriends,
    tabPage: ETabReferFriendsRoutes.TabYourReferred,
  },
];

const toKey = (route: IRecentFeatureRoute) => JSON.stringify(route);

describe('RECENT_FEATURE_ROUTES', () => {
  const keys = RECENT_FEATURE_IDS.flatMap((id) =>
    RECENT_FEATURE_ROUTES[id].map(toKey),
  );

  it('has nothing in common with what is never recorded', () => {
    const allowed = new Set(keys);
    expect(NEVER_RECORDED.filter((route) => allowed.has(toKey(route)))).toEqual(
      [],
    );
  });

  it('gives each route to one feature', () => {
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('leaves only the features their entries record without a route', () => {
    expect(
      RECENT_FEATURE_IDS.filter((id) => RECENT_FEATURE_ROUTES[id].length === 0),
    ).toEqual(['scan', 'redeem']);
  });
});
