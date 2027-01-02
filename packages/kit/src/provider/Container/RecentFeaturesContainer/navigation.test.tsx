/** @jest-environment jsdom */
// What ends up on the Recent page after real navigation. The routers, the
// router events and the store are the real ones.
import type { ComponentType, ReactNode } from 'react';
import { useState } from 'react';

import { TextEncoder } from 'util';

import { RecentFeaturesContainer } from '.';

import {
  BaseNavigationContainer,
  CommonActions,
  StackActions,
  StackRouter,
  TabRouter,
  createNavigatorFactory,
  useNavigationBuilder,
} from '@react-navigation/core';
import { act, render } from '@testing-library/react';
import 'fake-indexeddb/auto';

import type { IRecentFeatureId } from '@onekeyhq/shared/src/consts/recentFeatures';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EModalRoutes,
  EModalSettingRoutes,
  ERootRoutes,
  ESettingsTabNames,
  ETabDeviceManagementRoutes,
  ETabHomeRoutes,
  ETabReferFriendsRoutes,
  ETabRoutes,
} from '@onekeyhq/shared/src/routes';
import { EModalNotificationsRoutes } from '@onekeyhq/shared/src/routes/notifications';
import { EUniversalSearchPages } from '@onekeyhq/shared/src/routes/universalSearch';

type IBuilderProps = Parameters<typeof useNavigationBuilder>[1];
type INavigator =
  typeof import('../../../../../components/src/layouts/Navigation/Navigator/NavigationContainer');
type IStore =
  typeof import('@onekeyhq/kit-bg/src/services/ServiceSetting/recentFeatures');
type IInitialState = Parameters<
  typeof BaseNavigationContainer
>[0]['initialState'];

// The store measures values with it, and jsdom has none.
Object.assign(globalThis, { TextEncoder });

const loadStore = () => {
  let store!: IStore;
  // Each window has a background of its own over the same database.
  jest.isolateModules(() => {
    store = jest.requireActual<IStore>(
      '@onekeyhq/kit-bg/src/services/ServiceSetting/recentFeatures',
    );
  });
  return store;
};
const thisWindow = loadStore();
const otherWindow = loadStore();

let mockWrites: Promise<void>[] = [];
const mockRecord = (params: { id: IRecentFeatureId }) => {
  const write = thisWindow.recordRecentFeature(params);
  mockWrites.push(write);
  return write;
};

jest.mock('@react-navigation/native', () =>
  jest.requireActual<object>('@react-navigation/core'),
);
jest.mock('@onekeyhq/components', () => ({
  get rootNavigationRef() {
    return jest.requireActual<INavigator>(
      '../../../../../components/src/layouts/Navigation/Navigator/NavigationContainer',
    ).rootNavigationRef;
  },
  get useOnRouterChange() {
    return jest.requireActual<INavigator>(
      '../../../../../components/src/layouts/Navigation/Navigator/NavigationContainer',
    ).useOnRouterChange;
  },
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSetting: {
      recordRecentFeature: (params: { id: IRecentFeatureId }) =>
        mockRecord(params),
    },
  },
}));

const { RouterEventProvider, rootNavigationRef } =
  jest.requireActual<INavigator>(
    '../../../../../components/src/layouts/Navigation/Navigator/NavigationContainer',
  );

function TestStack(props: IBuilderProps) {
  const { state, descriptors, NavigationContent } = useNavigationBuilder(
    StackRouter,
    props,
  );
  return (
    <NavigationContent>
      {state.routes.map(({ key }) => (
        <div key={key}>{descriptors[key].render()}</div>
      ))}
    </NavigationContent>
  );
}
// Mounts a tab when it is first shown, like the app's.
function TestTabs({
  lazy = true,
  ...props
}: IBuilderProps & { lazy?: boolean }) {
  const { state, descriptors, NavigationContent } = useNavigationBuilder(
    TabRouter,
    props,
  );
  const [mounted] = useState(() => new Set<string>());
  mounted.add(state.routes[state.index].key);
  (
    state as unknown as { preloadedRouteKeys: string[] }
  ).preloadedRouteKeys.forEach((key) => mounted.add(key));
  return (
    <NavigationContent>
      {state.routes.map(({ key }) => (
        <div key={key}>
          {!lazy || mounted.has(key) ? descriptors[key].render() : null}
        </div>
      ))}
    </NavigationContent>
  );
}
type ITestNavigator = Record<'Navigator' | 'Screen', ComponentType<any>>;
const Stack = createNavigatorFactory(TestStack)() as ITestNavigator;
const Tabs = createNavigatorFactory(TestTabs)() as ITestNavigator;

const EmptyPage = () => null;
const pages = (names: string[]) =>
  names.map((name) => (
    <Stack.Screen key={name} name={name} component={EmptyPage} />
  ));
const createStack = (names: string[]) =>
  function PageStack() {
    return <Stack.Navigator>{pages(names)}</Stack.Navigator>;
  };

const MAIN_TABS: [ETabRoutes, ComponentType][] = [
  [
    ETabRoutes.Home,
    createStack([
      ETabHomeRoutes.TabHome,
      ETabHomeRoutes.TabHomeApprovalList,
      ETabHomeRoutes.TabHomeBulkSendAddressesInput,
    ]),
  ],
  [
    ETabRoutes.DeviceManagement,
    createStack([
      ETabDeviceManagementRoutes.DeviceList,
      ETabDeviceManagementRoutes.DeviceDetail,
    ]),
  ],
  [
    ETabRoutes.ReferFriends,
    createStack([
      ETabReferFriendsRoutes.TabReferAFriend,
      ETabReferFriendsRoutes.TabInviteReward,
      ETabReferFriendsRoutes.TabYourReferred,
    ]),
  ],
];
function Main() {
  return (
    <Tabs.Navigator>
      {MAIN_TABS.map(([name, component]) => (
        <Tabs.Screen key={name} name={name} component={component} />
      ))}
    </Tabs.Navigator>
  );
}

const WALLET_CATEGORIES = [
  ESettingsTabNames.Wallet,
  ESettingsTabNames.Connections,
  ESettingsTabNames.Network,
  ESettingsTabNames.Notifications,
  ESettingsTabNames.Preferences,
  ESettingsTabNames.About,
  ESettingsTabNames.Search,
];
// The web app in dApp mode has no wallet categories.
const DAPP_CATEGORIES = [
  ESettingsTabNames.Preferences,
  ESettingsTabNames.About,
  ESettingsTabNames.Search,
];
let categories = WALLET_CATEGORIES;
// The settings page's code is loaded on its first use.
let isSettingsLoaded = true;
let finishLoading: (() => void) | undefined;
const CATEGORY_PANES = Object.fromEntries(
  WALLET_CATEGORIES.map((name) => [
    name,
    createStack([name, EModalSettingRoutes.SettingCustomRPC]),
  ]),
);
function SettingsWindow() {
  const [isLoaded, setIsLoaded] = useState(isSettingsLoaded);
  finishLoading = () => setIsLoaded(true);
  return isLoaded ? (
    <Tabs.Navigator lazy={false}>
      {categories.map((name) => (
        <Tabs.Screen key={name} name={name} component={CATEGORY_PANES[name]} />
      ))}
    </Tabs.Navigator>
  ) : null;
}
function Settings() {
  return (
    <Stack.Navigator>
      <Stack.Screen
        name={EModalSettingRoutes.SettingListModal}
        component={SettingsWindow}
      />
    </Stack.Navigator>
  );
}
const GlobalSearch = createStack([EUniversalSearchPages.UniversalSearch]);
const Notifications = createStack([EModalNotificationsRoutes.NotificationList]);
function Modal() {
  return (
    <Stack.Navigator>
      <Stack.Screen
        name={EModalRoutes.NotificationsModal}
        component={Notifications}
      />
      <Stack.Screen name={EModalRoutes.SettingModal} component={Settings} />
      <Stack.Screen
        name={EModalRoutes.UniversalSearchModal}
        component={GlobalSearch}
      />
    </Stack.Navigator>
  );
}

function start(initialState?: IInitialState) {
  const routerEvents: Parameters<typeof RouterEventProvider>[0]['value'] = {
    current: [],
  };
  const tree: ReactNode = (
    <RouterEventProvider value={routerEvents}>
      <BaseNavigationContainer
        ref={rootNavigationRef}
        initialState={initialState}
        onStateChange={(state) =>
          routerEvents.current.forEach((listener) => listener?.(state))
        }
      >
        <Stack.Navigator>
          <Stack.Screen name={ERootRoutes.Main} component={Main} />
          <Stack.Screen name={ERootRoutes.Modal} component={Modal} />
        </Stack.Navigator>
        <RecentFeaturesContainer />
      </BaseNavigationContainer>
    </RouterEventProvider>
  );
  render(tree);
}
const navigation = () => {
  const { current } = rootNavigationRef;
  if (!current) throw new OneKeyLocalError('The container is not mounted');
  return current;
};
const openTab = (tab: ETabRoutes, screen?: string) =>
  act(() =>
    navigation().navigate(
      ERootRoutes.Main,
      { screen: tab, ...(screen ? { params: { screen } } : undefined) },
      { pop: true },
    ),
  );
const openModal = (modal: EModalRoutes, screen: string, params?: object) =>
  act(() =>
    navigation().dispatch(
      StackActions.push(ERootRoutes.Modal, {
        screen: modal,
        params: { screen, params },
      }),
    ),
  );
const openNotifications = () =>
  openModal(
    EModalRoutes.NotificationsModal,
    EModalNotificationsRoutes.NotificationList,
  );
const goBack = () => act(() => navigation().goBack());
// Opens above whatever is open, and is left without choosing a result.
const openAndCancelGlobalSearch = () => {
  openModal(
    EModalRoutes.UniversalSearchModal,
    EUniversalSearchPages.UniversalSearch,
  );
  goBack();
};
const openSettings = (category?: ESettingsTabNames) =>
  openModal(
    EModalRoutes.SettingModal,
    EModalSettingRoutes.SettingListModal,
    category ? { screen: category } : undefined,
  );
// Both the sidebar and the settings search select a category like this.
const selectCategory = (screen: ESettingsTabNames) =>
  act(() =>
    navigation().navigate(EModalSettingRoutes.SettingListModal, { screen }),
  );
const openCustomRpc = () =>
  act(() => navigation().navigate(EModalSettingRoutes.SettingCustomRPC));
const closeModal = () => {
  act(() =>
    navigation().dispatch({
      ...StackActions.popToTop(),
      target: navigation().getRootState().key,
    }),
  );
  expect(navigation().getRootState().routes).toHaveLength(1);
};
const preload = (tab: ETabRoutes) =>
  act(() => {
    const main = navigation().getRootState().routes[0].state;
    navigation().dispatch({
      ...CommonActions.preload(tab),
      target: main?.key,
    });
  });
const recent = async (from = thisWindow) => {
  await Promise.all(mockWrites);
  return (await from.getRecentFeatures()).map(({ id }) => id);
};

describe('recent features after real navigation', () => {
  beforeEach(async () => {
    await Promise.all(mockWrites);
    mockWrites = [];
    await thisWindow.clearRecentFeatures();
    categories = WALLET_CATEGORIES;
    isSettingsLoaded = true;
  });

  describe('startup', () => {
    it('records the first feature opened', async () => {
      start();
      openNotifications();
      expect(await recent()).toEqual(['notif']);
    });

    it.each([
      ETabHomeRoutes.TabHomeBulkSendAddressesInput,
      ETabHomeRoutes.TabHomeApprovalList,
    ])('does not record %s restored from the address', async (name) => {
      start({
        routes: [
          {
            name: ERootRoutes.Main,
            state: {
              routes: [
                { name: ETabRoutes.Home, state: { routes: [{ name }] } },
              ],
            },
          },
        ],
      });
      preload(ETabRoutes.DeviceManagement);
      expect(await recent()).toEqual([]);
    });
  });

  describe.each([
    ['not mounted', false],
    ['mounted', true],
  ])('a tab that is %s', (_name, isMounted) => {
    const startWith = (tab: ETabRoutes) => {
      start();
      // Something has always changed before, whatever is read at startup.
      preload(
        tab === ETabRoutes.DeviceManagement
          ? ETabRoutes.ReferFriends
          : ETabRoutes.DeviceManagement,
      );
      if (isMounted) preload(tab);
    };

    it('does not record a device page', async () => {
      startWith(ETabRoutes.DeviceManagement);
      openTab(
        ETabRoutes.DeviceManagement,
        ETabDeviceManagementRoutes.DeviceDetail,
      );
      expect(navigation().getCurrentRoute()?.name).toBe('DeviceDetail');
      expect(await recent()).toEqual([]);
    });

    it('does not record a device page left open and returned to', async () => {
      startWith(ETabRoutes.DeviceManagement);
      openTab(
        ETabRoutes.DeviceManagement,
        ETabDeviceManagementRoutes.DeviceDetail,
      );
      // Whatever opening it did, look at returning only.
      await recent();
      await thisWindow.clearRecentFeatures();
      openTab(ETabRoutes.Home);
      openTab(ETabRoutes.DeviceManagement);
      expect(navigation().getCurrentRoute()?.name).toBe('DeviceDetail');
      expect(await recent()).toEqual([]);
    });

    it('records the device list', async () => {
      startWith(ETabRoutes.DeviceManagement);
      openTab(ETabRoutes.DeviceManagement);
      expect(await recent()).toEqual(['device']);
    });

    it('records the referral pages only at the start of their tab', async () => {
      startWith(ETabRoutes.ReferFriends);
      openTab(ETabRoutes.ReferFriends, ETabReferFriendsRoutes.TabYourReferred);
      expect(await recent()).toEqual([]);
      openTab(ETabRoutes.Home);
      openTab(ETabRoutes.ReferFriends, ETabReferFriendsRoutes.TabInviteReward);
      expect(await recent()).toEqual(['referral']);
    });
  });

  describe('wide settings', () => {
    it('does not take clearing the search for opening a category', async () => {
      start();
      openSettings();
      selectCategory(ESettingsTabNames.Network);
      openCustomRpc();
      goBack();
      selectCategory(ESettingsTabNames.Search);
      selectCategory(ESettingsTabNames.Network);
      closeModal();
      expect(await recent()).toEqual(['customRpc']);
    });

    it('does not take going back for opening a category', async () => {
      categories = DAPP_CATEGORIES;
      start();
      openSettings();
      selectCategory(ESettingsTabNames.About);
      goBack();
      expect(navigation().getCurrentRoute()?.name).toBe('Preferences');
      closeModal();
      expect(await recent()).toEqual([]);
    });

    it.each([
      ['on its first use', false],
      ['once its code is loaded', true],
    ])('records a category opened by name %s', async (_case, isLoaded) => {
      isSettingsLoaded = isLoaded;
      start();
      openSettings(ESettingsTabNames.Preferences);
      act(() => finishLoading?.());
      expect(navigation().getCurrentRoute()?.name).toBe('Preferences');
      closeModal();
      openNotifications();
      closeModal();
      expect(await recent()).toEqual(['notif', 'prefs']);
    });

    describe('when the global search above it is cancelled', () => {
      it('does not record a category left for a feature', async () => {
        start();
        openSettings();
        selectCategory(ESettingsTabNames.Network);
        openCustomRpc();
        goBack();
        openAndCancelGlobalSearch();
        closeModal();
        expect(await recent()).toEqual(['customRpc']);
      });

      it.each([
        ['network', ESettingsTabNames.Network],
        ['dapp', ESettingsTabNames.Connections],
      ] as const)('records %s only once', async (id, category) => {
        start();
        openSettings();
        selectCategory(category);
        openAndCancelGlobalSearch();
        await recent();
        expect(mockWrites).toHaveLength(1);
        closeModal();
        expect(await recent()).toEqual([id]);
        expect(mockWrites).toHaveLength(1);
      });

      it('does not take clearing the settings search for a press', async () => {
        start();
        openSettings();
        selectCategory(ESettingsTabNames.Network);
        openCustomRpc();
        goBack();
        selectCategory(ESettingsTabNames.Search);
        openAndCancelGlobalSearch();
        selectCategory(ESettingsTabNames.Network);
        closeModal();
        expect(await recent()).toEqual(['customRpc']);
      });

      it('still records another category, and the same one later', async () => {
        start();
        openSettings();
        selectCategory(ESettingsTabNames.Network);
        openAndCancelGlobalSearch();
        selectCategory(ESettingsTabNames.Preferences);
        selectCategory(ESettingsTabNames.Network);
        closeModal();
        expect(await recent()).toEqual(['network', 'prefs']);
        expect(mockWrites).toHaveLength(3);
      });

      it('records the category in a new settings window', async () => {
        start();
        openSettings();
        selectCategory(ESettingsTabNames.Network);
        openSettings(ESettingsTabNames.Network);
        closeModal();
        await recent();
        expect(mockWrites).toHaveLength(2);
      });
    });

    it('records a category once, before the notifications above it', async () => {
      start();
      openSettings();
      selectCategory(ESettingsTabNames.Network);
      openNotifications();
      goBack();
      closeModal();
      // Newest first.
      expect(await recent()).toEqual(['notif', 'network']);
      expect(mockWrites).toHaveLength(2);
    });

    it('records a category before the feature opened after it', async () => {
      start();
      openSettings();
      selectCategory(ESettingsTabNames.Network);
      selectCategory(ESettingsTabNames.Preferences);
      closeModal();
      openNotifications();
      expect(await recent()).toEqual(['notif', 'prefs', 'network']);
    });
  });

  // On a phone these two are pages inside a category.
  describe.each([
    ['network', ESettingsTabNames.Network],
    ['prefs', ESettingsTabNames.Preferences],
  ] as const)('from the category %s to another in the sidebar', (id, from) => {
    it.each([
      [ESettingsTabNames.Connections, ['dapp', id]],
      // The notification settings are not a feature, only the list is.
      [ESettingsTabNames.Notifications, [id]],
    ])('keeps it after %s', async (to, expected) => {
      start();
      openSettings();
      selectCategory(from);
      selectCategory(to);
      closeModal();
      expect(await recent()).toEqual(expected);
    });
  });

  describe('two windows', () => {
    const openNetwork = () => {
      openSettings();
      selectCategory(ESettingsTabNames.Network);
    };

    it('does not bring back what the other one cleared', async () => {
      start();
      openNetwork();
      closeModal();
      openNetwork();
      expect(await recent()).toEqual(['network']);
      await otherWindow.clearRecentFeatures();
      expect(await recent()).toEqual([]);
      openCustomRpc();
      expect(await recent(otherWindow)).toEqual(['customRpc']);
    });

    it('does not remove what the other one just recorded', async () => {
      start();
      openNetwork();
      await recent();
      await otherWindow.recordRecentFeature({ id: 'network' });
      openCustomRpc();
      expect(await recent(otherWindow)).toEqual(['customRpc', 'network']);
    });
  });
});
