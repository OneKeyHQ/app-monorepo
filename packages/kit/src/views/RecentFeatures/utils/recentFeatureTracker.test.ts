import { RECENT_FEATURE_IDS } from '@onekeyhq/shared/src/consts/recentFeatures';
import {
  EChainSelectorPages,
  EModalAddressBookRoutes,
  EModalDeviceManagementRoutes,
  EModalRecentFeaturesRoutes,
  EModalRoutes,
  EModalSettingRoutes,
  ERootRoutes,
  EScanQrCodeModalPages,
  ESettingsTabNames,
  ETabDeviceManagementRoutes,
  ETabHomeRoutes,
  ETabReferFriendsRoutes,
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
  ESettingsTabNames.Search,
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

// The tabs on `tab`, whose own stack is mounted and shows the last of `pages`.
const mountedTab = (tab: ETabRoutes, pages: string[]): IRoute => {
  const route = main(tab);
  return {
    ...route,
    state: {
      index: route.state?.index,
      routes: (route.state?.routes ?? []).map((item) =>
        item.name === tab
          ? {
              ...item,
              state: stack(
                tab,
                pages.map((name) => ({ name })),
              ),
            }
          : item,
      ),
    },
  };
};
// The same before the stack mounts, its page being in the params only.
const pendingTab = (tab: ETabRoutes, params: object): IRoute => {
  const route = main(tab);
  return {
    ...route,
    state: {
      index: route.state?.index,
      routes: (route.state?.routes ?? []).map((item) =>
        item.name === tab ? { ...item, params } : item,
      ),
    },
  };
};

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
    tabs = SETTINGS_TABS,
  }: { pages?: string[]; tabs?: ESettingsTabNames[] } = {},
): IRoute =>
  modal(key, EModalRoutes.SettingModal, [
    {
      name: EModalSettingRoutes.SettingListModal,
      state: {
        index: tabs.indexOf(tab),
        routes: tabs.map((name) => ({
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

function openRoute(route: IRecentFeatureRoute): INavigationStateLike {
  if ('tab' in route) return root(mountedTab(route.tab, [route.tabPage]));
  if ('homePage' in route) {
    return root(main(ETabRoutes.Home, [route.homePage]));
  }
  if ('settingsTab' in route) {
    return root(HOME, settingsPane('m1', route.settingsTab));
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
      // A settings category is recorded once the user leaves it.
      expect(track(root(HOME), openRoute(route), root(HOME))).toEqual([id]);
    });

    // Written out, so that a wrong line in the table does not pass.
    it.each<[string, INavigationStateLike]>([
      [
        'notif',
        root(
          HOME,
          modal('m1', EModalRoutes.NotificationsModal, ['NotificationList']),
        ),
      ],
      [
        'customRpc',
        root(
          HOME,
          modal('m1', EModalRoutes.SettingModal, [
            EModalSettingRoutes.SettingCustomRPC,
          ]),
        ),
      ],
      [
        'addNetwork',
        root(
          HOME,
          modal('m1', EModalRoutes.SettingModal, [
            EModalSettingRoutes.SettingChainListSearch,
          ]),
        ),
      ],
      [
        'addNetwork',
        root(
          HOME,
          modal('m1', EModalRoutes.ChainSelectorModal, [
            'UnifiedNetworkSelector',
            'ChainListSearch',
          ]),
        ),
      ],
      [
        'signRec',
        root(
          HOME,
          modal('m1', EModalRoutes.SettingModal, [
            EModalSettingRoutes.SettingSignatureRecordModal,
          ]),
        ),
      ],
      [
        'prefs',
        root(
          HOME,
          modal('m1', EModalRoutes.SettingModal, [
            settingsCategory(ESettingsTabNames.Preferences),
          ]),
        ),
      ],
      ['approvals', root(main(ETabRoutes.Home, ['TabHomeApprovalList']))],
      [
        'bulkSend',
        root(main(ETabRoutes.Home, ['TabHomeBulkSendAddressesInput'])),
      ],
      ['device', root(mountedTab(ETabRoutes.DeviceManagement, ['DeviceList']))],
      [
        'referral',
        root(mountedTab(ETabRoutes.ReferFriends, ['TabInviteReward'])),
      ],
      [
        'prime',
        root(HOME, modal('m1', EModalRoutes.PrimeModal, ['PrimeDashboard'])),
      ],
    ])('knows the page of %s', (id, state) => {
      expect(track(root(HOME), state, root(HOME))).toEqual([id]);
    });

    it('records a modal page once across its mount', () => {
      const page = EModalNotificationsRoutes.NotificationList;
      expect(
        track(
          root(HOME),
          root(HOME, pendingModal('m1', EModalRoutes.NotificationsModal, page)),
          root(HOME, modal('m1', EModalRoutes.NotificationsModal, [page])),
        ),
      ).toEqual(['notif']);
    });

    it('records Prime in its full screen root', () => {
      expect(
        track(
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
        track(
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
      expect(track(root(HOME), root(HOME, modal('m1', name, [page])))).toEqual(
        [],
      );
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
        track(
          root(HOME),
          root(HOME, pendingModal('m1', name, page)),
          root(HOME, modal('m1', name, [page])),
        ),
      ).toEqual([]);
    });

    it('does not record protection opened inside a settings category', () => {
      const pages = [EModalSettingRoutes.SettingProtectModal];
      expect(
        track(
          root(HOME),
          root(HOME, settingsPane('m1', ESettingsTabNames.Security)),
          root(HOME, settingsPane('m1', ESettingsTabNames.Security, { pages })),
        ),
      ).toEqual([]);
      expect(
        track(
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
        track(
          root(HOME),
          root(
            HOME,
            modal('m1', EModalRoutes.SettingModal, [settingsCategory(name)]),
          ),
        ),
      ).toEqual([]);
      expect(
        track(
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
    expect(track(root(HOME), root(main(tab)))).toEqual([]);
  });

  describe('tabs that are features', () => {
    const { DeviceManagement, ReferFriends } = ETabRoutes;
    const { DeviceList, DeviceDetail } = ETabDeviceManagementRoutes;
    const { TabReferAFriend, TabInviteReward, ...inner } =
      ETabReferFriendsRoutes;
    const open = (tab: ETabRoutes, page: string): [string, IRoute][] => [
      ['mounted', mountedTab(tab, [page])],
      ['mounted over its first page', mountedTab(tab, ['First', page])],
      ['not mounted', pendingTab(tab, { screen: page })],
      [
        'not mounted, given a state',
        pendingTab(tab, { state: { index: 0, routes: [{ name: page }] } }),
      ],
    ];

    it.each(open(DeviceManagement, DeviceDetail))(
      'does not record a device page (%s)',
      (_name, tab) => {
        expect(track(root(HOME), root(tab))).toEqual([]);
      },
    );

    it.each(open(DeviceManagement, DeviceList))(
      'records the device list (%s)',
      (_name, tab) => {
        expect(track(root(HOME), root(tab))).toEqual(['device']);
      },
    );

    it('does not record a device page left open and returned to', () => {
      const detail = root(
        mountedTab(DeviceManagement, [DeviceList, DeviceDetail]),
      );
      expect(track(root(HOME), detail, root(HOME), detail)).toEqual([]);
    });

    it('does not record the list when going back to it from a device', () => {
      expect(
        track(
          root(HOME),
          root(mountedTab(DeviceManagement, [DeviceDetail])),
          root(mountedTab(DeviceManagement, [DeviceList])),
        ),
      ).toEqual([]);
    });

    it.each(
      [TabReferAFriend, TabInviteReward].flatMap((p) => open(ReferFriends, p)),
    )('records the first referral page (%s)', (_name, tab) => {
      expect(track(root(HOME), root(tab))).toEqual(['referral']);
    });

    it.each(Object.values(inner))('does not record the page %s', (page) => {
      for (const [, tab] of open(ReferFriends, page)) {
        expect(track(root(HOME), root(tab), root(HOME), root(tab))).toEqual([]);
      }
    });
  });

  describe('startup', () => {
    it('does not record the tab the app starts on', () => {
      const state = root(main(ETabRoutes.DeviceManagement));
      expect(track(state, state)).toEqual([]);
    });

    it('does not record it when the tabs mount later', () => {
      expect(
        track(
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
        track(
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
        track(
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
        track(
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
        track(root(HOME), root(device), root(device, notif), root(device)),
      ).toEqual(['device', 'notif']);
    });

    it('records a tab switched to under a modal when it shows', () => {
      const device = main(ETabRoutes.DeviceManagement);
      const recent = modal('m1', EModalRoutes.MainModal, [
        EModalRecentFeaturesRoutes.RecentFeatures,
      ]);
      expect(
        track(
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
        track(
          root(HOME),
          root(
            HOME,
            pendingModal(
              'm1',
              EModalRoutes.SettingModal,
              EModalSettingRoutes.SettingListModal,
            ),
          ),
          root(
            HOME,
            settingsPane('m1', ESettingsTabNames.Preferences, {
              tabs: [ESettingsTabNames.Preferences, ESettingsTabNames.About],
            }),
          ),
          root(HOME),
        ),
      ).toEqual([]);
    });

    it('records the category an entry asked for, and a sidebar press', () => {
      const states = [
        root(HOME),
        root(HOME, settingsPane('m1', ESettingsTabNames.Network)),
        root(HOME, settingsPane('m1', ESettingsTabNames.Preferences)),
      ];
      // The open one waits until the user leaves it.
      expect(track(...states)).toEqual(['network']);
      expect(track(...states, root(HOME))).toEqual(['network', 'prefs']);
    });

    it('does not take clearing the search for a press', () => {
      const pane = (tab: ESettingsTabNames) =>
        root(HOME, settingsPane('m1', tab));
      const { Network, Search, Preferences } = ESettingsTabNames;
      expect(
        track(
          root(HOME),
          pane(Network),
          pane(Search),
          pane(Network),
          root(HOME),
        ),
      ).toEqual(['network']);
      // A result in another category is a press.
      expect(
        track(
          root(HOME),
          pane(Network),
          pane(Search),
          pane(Preferences),
          root(HOME),
        ),
      ).toEqual(['network', 'prefs']);
    });

    it('records a category before the feature that follows it', () => {
      const notif = modal('m2', EModalRoutes.NotificationsModal, [
        EModalNotificationsRoutes.NotificationList,
      ]);
      const network = settingsPane('m1', ESettingsTabNames.Network);
      expect(
        track(root(HOME), root(HOME, network), root(HOME, network, notif)),
      ).toEqual(['network', 'notif']);
      expect(
        track(
          root(HOME),
          root(HOME, network),
          root(mountedTab(ETabRoutes.DeviceManagement, ['DeviceList'])),
        ),
      ).toEqual(['network', 'device']);
      expect(
        track(
          root(HOME),
          root(HOME, network),
          root(HOME, settingsPane('m1', ESettingsTabNames.Connections)),
        ),
      ).toEqual(['network', 'dapp']);
    });

    it('keeps a category left on a phone for another setting', () => {
      const list = EModalSettingRoutes.SettingListModal;
      const settings = (...pages: (string | IRoute)[]) =>
        root(HOME, modal('m1', EModalRoutes.SettingModal, [list, ...pages]));
      expect(
        track(
          root(HOME),
          settings(),
          settings(settingsCategory(ESettingsTabNames.Network)),
          settings(),
          settings(EModalSettingRoutes.SettingDAppConnectionList),
        ),
      ).toEqual(['network', 'dapp']);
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
      ).toEqual(['customRpc']);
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
          root(HOME),
        ),
      ).toEqual(['addNetwork']);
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
    expect(track(root(HOME), root(HOME, scan()))).toEqual([]);
    expect(
      track(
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
    expect(uses).toEqual(['notif']);
  });

  // The form's `state` param is not a navigation state.
  it.each(['add', 'edit'])('reads the network form opened to %s', (state) => {
    const settings = settingsPane('m1', ESettingsTabNames.Network);
    const form = modal('m2', EModalRoutes.ChainSelectorModal, [
      { name: EChainSelectorPages.AddCustomNetwork, params: { state } },
    ]);
    const tracker = createRecentFeatureTracker();
    tracker(root(HOME));
    expect(tracker(root(HOME, settings))).toEqual([]);
    expect(tracker(root(HOME, settings, form))).toEqual(['network']);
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
    expect(track(root(HOME), page({ a: 1 }), page({ a: 2 }))).toEqual([
      'notif',
    ]);
  });
});
