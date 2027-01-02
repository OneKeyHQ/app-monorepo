import { RECENT_FEATURE_IDS } from '@onekeyhq/shared/src/consts/recentFeatures';
import {
  EModalAddressBookRoutes,
  EModalDeviceManagementRoutes,
  EModalRecentFeaturesRoutes,
  EModalRoutes,
  EModalSettingRoutes,
  ERootRoutes,
  EScanQrCodeModalPages,
  ESettingsTabNames,
  ETabHomeRoutes,
  ETabRoutes,
} from '@onekeyhq/shared/src/routes';
import { EModalNotificationsRoutes } from '@onekeyhq/shared/src/routes/notifications';
import { EPrimePages } from '@onekeyhq/shared/src/routes/prime';

import { RECENT_FEATURE_ROUTES } from './recentFeatureRoutes';
import { createRecentFeatureTracker } from './recentFeatureTracker';

import type { IRecentFeatureRoute } from './recentFeatureRoutes';
import type { INavigationStateLike } from './recentFeatureTracker';

type IRoute = INavigationStateLike['routes'][number];

const TABS = [
  ETabRoutes.Home,
  ETabRoutes.Market,
  ETabRoutes.Swap,
  ETabRoutes.Perp,
  ETabRoutes.WebviewPerpTrade,
  ETabRoutes.Earn,
  ETabRoutes.Discovery,
  ETabRoutes.DeviceManagement,
  ETabRoutes.ReferFriends,
  ETabRoutes.MultiTabBrowser,
];
const SETTINGS_TABS = [
  ESettingsTabNames.Wallet,
  ESettingsTabNames.Backup,
  ESettingsTabNames.Security,
  ESettingsTabNames.Connections,
  ESettingsTabNames.Network,
  ESettingsTabNames.Preferences,
  ESettingsTabNames.AppData,
  ESettingsTabNames.About,
];

const stack = (key: string, routes: IRoute[]): INavigationStateLike => ({
  index: routes.length - 1,
  routes: routes.map((route, index) => ({
    key: `${key}/${index}-${route.name}`,
    ...route,
  })),
});

const main = (tab: ETabRoutes, homePages: string[] = []): IRoute => ({
  key: 'main',
  name: ERootRoutes.Main,
  state: {
    index: TABS.indexOf(tab),
    routes: TABS.map((name) => ({
      key: `tab-${name}`,
      name,
      state:
        name === ETabRoutes.Home
          ? stack(
              'home',
              [ETabHomeRoutes.TabHome as string, ...homePages].map((page) => ({
                name: page,
              })),
            )
          : undefined,
    })),
  },
});

// A modal whose navigators are mounted, showing the last of `pages`.
const modal = (
  key: string,
  name: EModalRoutes,
  pages: (string | IRoute)[],
  root: ERootRoutes = ERootRoutes.Modal,
): IRoute => ({
  key,
  name: root,
  state: {
    index: 0,
    routes: [
      {
        key: `${key}-modal`,
        name,
        state: stack(
          key,
          pages.map((page) =>
            typeof page === 'string' ? { name: page } : page,
          ),
        ),
      },
    ],
  },
});

// The same modal in the first state after the push, before it mounts.
const pendingModal = (
  key: string,
  name: EModalRoutes,
  page: string,
  params?: object,
): IRoute => ({
  key,
  name: ERootRoutes.Modal,
  params: { screen: name, params: { screen: page, params } },
});

const settingsPane = (
  key: string,
  tab: ESettingsTabNames,
  {
    pages = [],
    requested,
  }: { pages?: string[]; requested?: ESettingsTabNames } = {},
): IRoute =>
  modal(key, EModalRoutes.SettingModal, [
    {
      name: EModalSettingRoutes.SettingListModal,
      params: requested ? { screen: requested } : undefined,
      state: {
        index: SETTINGS_TABS.indexOf(tab),
        routes: SETTINGS_TABS.map((name) => ({
          key: `${key}-tab-${name}`,
          name,
          state:
            name === tab
              ? stack(
                  `${key}-tab-${name}`,
                  [name as string, ...pages].map((page) => ({ name: page })),
                )
              : undefined,
        })),
      },
    },
  ]);

const settingsCategory = (name: ESettingsTabNames): IRoute => ({
  name: EModalSettingRoutes.SettingListSubModal,
  params: { name },
});

const root = (...routes: IRoute[]): INavigationStateLike => ({
  index: routes.length - 1,
  routes,
});

const FAKE_PHRASE = 'apple banana cherry';
const HOME = main(ETabRoutes.Home);

// Feeds the states in order; the first is what the app started with.
function track(...states: (INavigationStateLike | undefined)[]) {
  const tracker = createRecentFeatureTracker();
  return states.flatMap((state) => tracker(state));
}
const trackIds = (...states: (INavigationStateLike | undefined)[]) =>
  track(...states).map(({ id }) => id);

function openRoute(route: IRecentFeatureRoute): INavigationStateLike {
  if ('tab' in route) return root(main(route.tab));
  if ('homePage' in route) {
    return root(main(ETabRoutes.Home, [route.homePage]));
  }
  if ('settingsTab' in route) {
    return root(
      HOME,
      settingsPane('m1', route.settingsTab, { requested: route.settingsTab }),
    );
  }
  return root(
    HOME,
    modal('m1', route.modal, [
      {
        name: route.screen,
        params: 'params' in route ? route.params : undefined,
      },
    ]),
  );
}

describe('recentFeatureTracker', () => {
  describe('whitelist', () => {
    const cases = RECENT_FEATURE_IDS.flatMap((id) =>
      RECENT_FEATURE_ROUTES[id].map(
        (route) => [id, JSON.stringify(route), route] as const,
      ),
    );

    it.each(cases)('records %s opened at %s', (id, _name, route) => {
      expect(track(root(HOME), openRoute(route))).toEqual([{ id }]);
    });

    it('records a modal page once across its mount', () => {
      const page = EModalNotificationsRoutes.NotificationList;
      expect(
        trackIds(
          root(HOME),
          root(HOME, pendingModal('m1', EModalRoutes.NotificationsModal, page)),
          root(HOME, modal('m1', EModalRoutes.NotificationsModal, [page])),
        ),
      ).toEqual(['notif']);
    });

    it('records Prime in its full screen root', () => {
      expect(
        trackIds(
          root(HOME),
          root(
            HOME,
            modal(
              'm1',
              EModalRoutes.PrimeModal,
              [EPrimePages.PrimeDashboard],
              ERootRoutes.iOSFullScreen,
            ),
          ),
        ),
      ).toEqual(['prime']);
    });
  });

  describe('sensitive pages', () => {
    it.each([
      EModalSettingRoutes.SettingProtectModal,
      EModalSettingRoutes.SettingAppAutoLockModal,
      EModalSettingRoutes.SettingPrivacy,
      EModalSettingRoutes.SettingPrivacyNetwork,
      EModalSettingRoutes.SettingTravelModeModal,
      EModalSettingRoutes.SettingOneKeyIdSignInSecurity,
      EModalSettingRoutes.SettingOneKeyIdKeylessWallet,
      EModalSettingRoutes.SettingClearAppCache,
      EModalSettingRoutes.SettingListModal,
    ])('does not record the setting %s', (page) => {
      expect(
        trackIds(
          root(HOME),
          root(HOME, pendingModal('m1', EModalRoutes.SettingModal, page)),
          root(HOME, modal('m1', EModalRoutes.SettingModal, [page])),
        ),
      ).toEqual([]);
    });

    it.each([
      EModalRoutes.ManualBackupModal,
      EModalRoutes.CloudBackupModal,
      EModalRoutes.KeyTagModal,
      EModalRoutes.LiteCardModal,
      EModalRoutes.AccountManagerStacks,
      EModalRoutes.OnboardingModal,
      EModalRoutes.SendModal,
    ])('does not record any page of %s', (name) => {
      // Even one that shares its name with a whitelisted page.
      const page = EModalAddressBookRoutes.ListItemModal;
      expect(
        trackIds(root(HOME), root(HOME, modal('m1', name, [page]))),
      ).toEqual([]);
    });

    it.each([
      [EModalRoutes.PrimeModal, EPrimePages.PrimeTransfer],
      [EModalRoutes.PrimeModal, EPrimePages.PrimeCloudSync],
      [EModalRoutes.PrimeModal, EPrimePages.PrimeDeleteAccount],
      [
        EModalRoutes.DeviceManagementModal,
        EModalDeviceManagementRoutes.DeviceDetailModal,
      ],
    ])('does not record %s/%s beside a whitelisted page', (name, page) => {
      expect(
        trackIds(
          root(HOME),
          root(HOME, pendingModal('m1', name, page)),
          root(HOME, modal('m1', name, [page])),
        ),
      ).toEqual([]);
    });

    it('does not record protection opened inside a settings category', () => {
      const pages = [EModalSettingRoutes.SettingProtectModal];
      expect(
        trackIds(
          root(HOME),
          root(HOME, settingsPane('m1', ESettingsTabNames.Security)),
          root(HOME, settingsPane('m1', ESettingsTabNames.Security, { pages })),
        ),
      ).toEqual([]);
      expect(
        trackIds(
          root(HOME),
          root(HOME, {
            key: 'm1',
            name: ERootRoutes.Modal,
            params: {
              screen: EModalRoutes.SettingModal,
              params: {
                screen: EModalSettingRoutes.SettingListModal,
                params: {
                  screen: ESettingsTabNames.Network,
                  params: { screen: EModalSettingRoutes.SettingProtectModal },
                },
              },
            },
          }),
        ),
      ).toEqual([]);
    });

    it.each([
      ESettingsTabNames.Backup,
      ESettingsTabNames.Security,
      ESettingsTabNames.Wallet,
      ESettingsTabNames.AppData,
      ESettingsTabNames.About,
    ])('does not record the category %s', (name) => {
      expect(
        trackIds(
          root(HOME),
          root(
            HOME,
            modal('m1', EModalRoutes.SettingModal, [settingsCategory(name)]),
          ),
        ),
      ).toEqual([]);
      expect(
        trackIds(
          root(HOME),
          root(HOME, settingsPane('m2', ESettingsTabNames.About)),
          root(HOME, settingsPane('m2', name)),
        ),
      ).toEqual([]);
    });
  });

  it.each([
    ETabRoutes.Swap,
    ETabRoutes.Perp,
    ETabRoutes.WebviewPerpTrade,
    ETabRoutes.Market,
    ETabRoutes.Discovery,
    ETabRoutes.Earn,
  ])('does not record the %s tab, which is always in view', (tab) => {
    expect(trackIds(root(HOME), root(main(tab)))).toEqual([]);
  });

  describe('startup', () => {
    it('does not record the tab the app starts on', () => {
      const state = root(main(ETabRoutes.DeviceManagement));
      expect(trackIds(state, state)).toEqual([]);
    });

    it('does not record it when the tabs mount later', () => {
      expect(
        trackIds(
          undefined,
          root({ key: 'main', name: ERootRoutes.Main }),
          root(main(ETabRoutes.DeviceManagement)),
        ),
      ).toEqual([]);
    });

    it('does not record the page a restored address opens', () => {
      const page = EModalNotificationsRoutes.NotificationList;
      const restored = modal('m1', EModalRoutes.NotificationsModal, [page]);
      expect(
        trackIds(
          // As parsed from the address, without keys.
          root(
            { name: ERootRoutes.Main },
            {
              name: ERootRoutes.Modal,
              state: {
                routes: [
                  {
                    name: EModalRoutes.NotificationsModal,
                    state: { routes: [{ name: page }] },
                  },
                ],
              },
            },
          ),
          root(HOME, restored),
          root(HOME),
        ),
      ).toEqual([]);
    });

    it('records a tab once the user switches to it', () => {
      expect(
        trackIds(
          root(main(ETabRoutes.DeviceManagement)),
          root(HOME),
          root(main(ETabRoutes.DeviceManagement)),
        ),
      ).toEqual(['device']);
    });
  });

  describe('going back', () => {
    const notif = modal('m1', EModalRoutes.NotificationsModal, [
      EModalNotificationsRoutes.NotificationList,
    ]);

    it('does not record a page uncovered by closing the one above', () => {
      expect(
        trackIds(
          root(HOME),
          root(HOME, notif),
          root(
            HOME,
            modal('m1', EModalRoutes.NotificationsModal, [
              EModalNotificationsRoutes.NotificationList,
              EModalNotificationsRoutes.NotificationIntroduction,
            ]),
          ),
          root(HOME, notif),
          root(HOME, notif, modal('m2', EModalRoutes.SendModal, ['Send'])),
          root(HOME, notif),
          root(HOME),
        ),
      ).toEqual(['notif']);
    });

    it('does not record the tab under a closing modal', () => {
      const device = main(ETabRoutes.DeviceManagement);
      expect(
        trackIds(root(HOME), root(device), root(device, notif), root(device)),
      ).toEqual(['device', 'notif']);
    });

    it('records a tab switched to under a modal when it shows', () => {
      const device = main(ETabRoutes.DeviceManagement);
      const recent = modal('m1', EModalRoutes.MainModal, [
        EModalRecentFeaturesRoutes.RecentFeatures,
      ]);
      expect(
        trackIds(
          root(HOME),
          root(HOME, recent),
          root(device, recent),
          root(device),
        ),
      ).toEqual(['device']);
    });
  });

  describe('settings', () => {
    it('does not record the category a wide window selects by itself', () => {
      expect(
        trackIds(
          root(HOME),
          root(
            HOME,
            pendingModal(
              'm1',
              EModalRoutes.SettingModal,
              EModalSettingRoutes.SettingListModal,
            ),
          ),
          root(HOME, settingsPane('m1', ESettingsTabNames.Network)),
        ),
      ).toEqual([]);
    });

    it('records the category an entry asked for, and a sidebar press', () => {
      expect(
        trackIds(
          root(HOME),
          root(
            HOME,
            settingsPane('m1', ESettingsTabNames.Network, {
              requested: ESettingsTabNames.Network,
            }),
          ),
          root(
            HOME,
            settingsPane('m1', ESettingsTabNames.Preferences, {
              requested: ESettingsTabNames.Network,
            }),
          ),
        ),
      ).toEqual(['network', 'prefs']);
    });

    it('replaces a category with the page opened from it on a phone', () => {
      expect(
        track(
          root(HOME),
          root(
            HOME,
            modal('m1', EModalRoutes.SettingModal, [
              EModalSettingRoutes.SettingListModal,
              settingsCategory(ESettingsTabNames.Network),
            ]),
          ),
          root(
            HOME,
            modal('m1', EModalRoutes.SettingModal, [
              EModalSettingRoutes.SettingListModal,
              settingsCategory(ESettingsTabNames.Network),
              EModalSettingRoutes.SettingCustomRPC,
            ]),
          ),
        ),
      ).toEqual([
        { id: 'network' },
        { id: 'customRpc', supersedes: 'network' },
      ]);
    });

    it('replaces a category with the page opened from it in a wide window', () => {
      const pages = [EModalSettingRoutes.SettingChainListSearch];
      const wallet = settingsPane('m1', ESettingsTabNames.Wallet);
      const network = settingsPane('m1', ESettingsTabNames.Network);
      expect(
        track(
          root(HOME),
          root(HOME, wallet),
          root(HOME, network),
          root(HOME, settingsPane('m1', ESettingsTabNames.Network, { pages })),
          root(HOME, network),
        ),
      ).toEqual([
        { id: 'network' },
        { id: 'addNetwork', supersedes: 'network' },
      ]);
    });
  });

  it('never records the scan page, which importing a wallet also uses', () => {
    const scan = (params?: object) =>
      modal('m9', EModalRoutes.ScanQrCodeModal, [
        { name: EScanQrCodeModalPages.ScanQrCodeStack, params },
      ]);
    const onboarding: IRoute = {
      key: 'onboarding',
      name: ERootRoutes.Onboarding,
      params: { mnemonic: FAKE_PHRASE },
    };
    expect(trackIds(root(HOME), root(HOME, scan()))).toEqual([]);
    expect(
      trackIds(
        root(HOME),
        root(HOME, onboarding),
        root(HOME, onboarding, scan({ qrWalletScene: true })),
      ),
    ).toEqual([]);
  });

  it('returns nothing but ids, whatever the params hold', () => {
    const notif = EModalNotificationsRoutes.NotificationList;
    const uses = track(
      root(HOME),
      root(
        HOME,
        pendingModal('m1', EModalRoutes.NotificationsModal, notif, {
          mnemonic: FAKE_PHRASE,
        }),
      ),
      root(
        HOME,
        modal('m2', EModalRoutes.SettingModal, [
          {
            name: EModalSettingRoutes.SettingListSubModal,
            params: { name: FAKE_PHRASE },
          },
        ]),
      ),
    );
    expect(uses).toEqual([{ id: 'notif' }]);
  });

  it('does not record again when only the params change', () => {
    const page = (params: object) =>
      root(
        HOME,
        modal('m1', EModalRoutes.NotificationsModal, [
          {
            key: 'list-page',
            name: EModalNotificationsRoutes.NotificationList,
            params,
          },
        ]),
      );
    expect(trackIds(root(HOME), page({ a: 1 }), page({ a: 2 }))).toEqual([
      'notif',
    ]);
  });
});
