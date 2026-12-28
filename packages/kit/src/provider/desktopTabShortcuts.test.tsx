/** @jest-environment jsdom */
// Cmd+1 to 9, Cmd+N and Cmd+Shift+T of the desktop app, from the message of the
// main process to the page the person ends up on. The routers, the overlay
// store with its view, and the hooks that answer the keys are the real ones.

import type { ComponentType, ReactNode } from 'react';
import { useState } from 'react';

import {
  OverlayView,
  overlayStore,
} from '@onekeyfe/react-native-native-overlay';
import {
  BaseNavigationContainer,
  StackRouter,
  TabRouter,
  createNavigatorFactory,
  useNavigationBuilder,
} from '@react-navigation/core';
import { act, render, screen } from '@testing-library/react';

import type {
  IDialogInstance,
  IDialogShowProps,
} from '@onekeyhq/components/src/composite/Dialog/type';
import { ipcMessageKeys } from '@onekeyhq/desktop/app/config';
import {
  EFullScreenPushRoutes,
  EModalRoutes,
  EModalSettingRoutes,
  EOnboardingV2Routes,
  ERootRoutes,
  ETabDeveloperRoutes,
  ETabRoutes,
  EWebViewRoutes,
} from '@onekeyhq/shared/src/routes';
import { EUniversalSearchPages } from '@onekeyhq/shared/src/routes/universalSearch';
import { EShortcutEvents } from '@onekeyhq/shared/src/shortcuts/shortcuts.enum';

import { useGlobalShortcuts } from '../hooks/useGlobalShortcuts.desktop';
import DesktopCustomTabBar from '../views/Discovery/pages/DesktopCustomTabBar';

import { useDesktopEvents } from './Bootstrap';

type IBuilderProps = Parameters<typeof useNavigationBuilder>[1];
type IOverlayViewProps = Parameters<typeof OverlayView>[0];
type INavigator =
  typeof import('../../../components/src/layouts/Navigation/Navigator/NavigationContainer');
type IShortcutHooks =
  typeof import('../../../components/src/hooks/useShortcuts');
type IDialogs =
  typeof import('../../../components/src/composite/Dialog/dialogInstances');

// Every effect that is not a route, in the order it happened.
let mockEffects: string[] = [];
const mockDo = (effect: string) => () => {
  mockEffects.push(effect);
  return true;
};
const mockForms: unknown[] = [];
const mockShowDialog = jest.fn<IDialogInstance, [IDialogShowProps]>();

jest.mock('react-native', () =>
  jest.requireActual<typeof import('react-native')>('react-native'),
);
jest.mock('@react-navigation/native', () =>
  jest.requireActual<object>('@react-navigation/core'),
);
jest.mock('@onekeyhq/components', () => {
  const load = {
    navigator: () =>
      jest.requireActual<Record<string, unknown>>(
        '../../../components/src/layouts/Navigation/Navigator/NavigationContainer',
      ),
    hooks: () =>
      jest.requireActual<Record<string, unknown>>(
        '../../../components/src/hooks/useShortcuts',
      ),
    dialogs: () =>
      jest.requireActual<Record<string, unknown>>(
        '../../../components/src/composite/Dialog/dialogInstances',
      ),
  };
  const nothing = () => null;
  const own: Record<string, unknown> = {
    ActionList: nothing,
    DesktopTabItem: nothing,
    Dialog: { show: (props: IDialogShowProps) => mockShowDialog(props) },
    Page: { Header: { usePageHeaderReloadOptions: () => ({}) } },
    SortableListView: nothing,
    Stack: nothing,
    closeAllTooltips: nothing,
    getFormInstances: () => mockForms,
    getLastBrowserRoute: () => 'MultiTabBrowser',
    useBrowserSubmenu: () => ({ reportPopoverOpen: () => undefined }),
    useClipboard: () => ({}),
  };
  return new Proxy(own, {
    get: (target, name: string) =>
      target[name] ??
      load.navigator()[name] ??
      load.hooks()[name] ??
      load.dialogs()[name],
  });
});
jest.mock(
  '../../../components/src/hocs/Provider/hooks/useAppearanceTheme',
  () => ({}),
);
jest.mock(
  '../../../components/src/hocs/Provider/hooks/useProviderValue',
  () => ({}),
);
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isDesktop: true, isDev: true },
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    app: { router: { switchTab: jest.fn(), switchTabDone: jest.fn() } },
  },
}));
jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  EAppEventBusNames: { CreateNewBrowserTab: 'new browser tab' },
  appEventBus: {
    emit: (event: string) => mockDo(event)(),
    on: () => undefined,
    off: () => undefined,
  },
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/perps', () => ({
  perpsCommonConfigPersistAtom: {
    get: async () => ({ perpConfigLoaded: true, perpConfigCommon: {} }),
  },
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock', () => ({
  useAppIsLockedAtom: () => [false],
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsPersistAtom: () => [{}],
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/discovery', () => ({
  useBrowserBookmarkAction: () => ({ current: {} }),
  useBrowserTabActions: () => ({
    current: {
      closeWebTab: () => mockDo('close browser tab')(),
      reOpenLastClosedTab: () => mockDo('last browser tab')(),
      setCurrentWebTab: () => undefined,
    },
  }),
}));
jest.mock('../views/Discovery/hooks/useWebTabs', () => ({
  useActiveTabId: () => ({ activeTabId: 'site' }),
  useWebTabs: () => ({ tabs: [{ id: 'site' }] }),
}));
jest.mock('../views/Discovery/utils/explorerUtils', () => ({
  webviewRefs: {
    site: { innerRef: { reload: () => mockDo('reload site')() } },
  },
}));
// Jest looks for the plain file, the desktop app for this one.
jest.mock('../views/Discovery/hooks/useShortcuts', () =>
  jest.requireActual<object>('../views/Discovery/hooks/useShortcuts.desktop'),
);

// What else Bootstrap and the column of the browser load.
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/devSettings', () => ({}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/onboarding', () => ({}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/prime', () => ({}));
jest.mock('@onekeyhq/kit/src/views/Intercom/client', () => ({}));
jest.mock('@onekeyhq/shared/src/appUpdate', () => ({}));
jest.mock('@onekeyhq/shared/src/errors/utils/errorToastUtils', () => ({}));
jest.mock('@onekeyhq/shared/src/modules/BootRecovery', () => ({}));
jest.mock('@onekeyhq/shared/src/modules/NetworkThrottle', () => ({}));
jest.mock('@onekeyhq/shared/src/performance', () => ({}));
jest.mock(
  '@onekeyhq/shared/src/performance/collectors/jsBlockCollector',
  () => ({}),
);
jest.mock('@onekeyhq/shared/src/performance/enabled', () => ({}));
jest.mock(
  '@onekeyhq/shared/src/storage/instance/devSettingSyncStorageInstance',
  () => ({}),
);
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({}));
jest.mock('@onekeyhq/shared/src/utils/resetUtils', () => ({}));
jest.mock('@onekeyhq/shared/src/utils/swrCacheUtils', () => ({}));
jest.mock('@onekeyhq/shared/src/utils/debug/debugUtils', () => ({}));
jest.mock('../background/instance/backgroundApiProxy', () => ({}));
jest.mock('../components/AccountSelector/AccountSelectorProvider', () => ({}));
jest.mock('../components/AppUpdate', () => ({}));
jest.mock('../components/AppUpdate/useDesktopUpdateMenu', () => ({
  useDesktopUpdateMenu: () => () => undefined,
}));
jest.mock('../hooks/useHandleAppStateActive', () => ({}));
jest.mock('../hooks/useOnLock', () => ({
  useOnLock: () => () => undefined,
}));
jest.mock('../hooks/useRunAfterTokensDone', () => ({}));
jest.mock('../hooks/useTrayDataProvider', () => ({}));
jest.mock(
  '../states/jotai/contexts/tokenList/cells/ownerCacheInvalidation',
  () => ({ registerHomeTokenListOwnerCacheInvalidation: () => undefined }),
);
jest.mock('../utils/onboardingEntryGate', () => ({}));
jest.mock('../utils/swrCacheMutationInvalidation', () => ({
  registerSwrCacheMutationInvalidation: () => undefined,
}));
jest.mock(
  '../views/Discovery/components/HandleData/HandleRebuildBrowserTabData',
  () => ({}),
);
jest.mock('../views/Discovery/components/DesktopCustomTabBarItem', () => ({}));
jest.mock('../views/Discovery/hooks/useDesktopNewWindow', () => ({
  useDesktopNewWindow: () => undefined,
}));
jest.mock('../views/Discovery/pages/Browser/WithBrowserProvider', () => ({
  withBrowserProvider: (component: unknown) => component,
}));
jest.mock('../views/Swap/utils/swapTokenSelectorCacheInvalidation', () => ({
  registerSwapTokenSelectorCacheInvalidation: () => undefined,
}));
jest.mock('./preloadComponents', () => ({}));
jest.mock('./showAboutDialog', () => ({}));
jest.mock('./useIPadMainMenu', () => ({}));

const { RouterEventProvider, rootNavigationRef } =
  jest.requireActual<INavigator>(
    '../../../components/src/layouts/Navigation/Navigator/NavigationContainer',
  );
const { addDialogInstance, hardwareWindow, removeDialogInstance } =
  jest.requireActual<IDialogs>(
    '../../../components/src/composite/Dialog/dialogInstances',
  );
jest.requireActual<IShortcutHooks>(
  '../../../components/src/hooks/useShortcuts',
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
const BROWSER = new Set<string>([
  ETabRoutes.Discovery,
  ETabRoutes.MultiTabBrowser,
]);
function TestTabs(props: IBuilderProps) {
  const { state, descriptors, NavigationContent } = useNavigationBuilder(
    TabRouter,
    props,
  );
  const { key, name } = state.routes[state.index];
  return (
    <NavigationContent>
      {/* The side bar has its column only beside the browser. */}
      {BROWSER.has(name) ? <DesktopCustomTabBar /> : null}
      <div key={key}>{descriptors[key].render()}</div>
    </NavigationContent>
  );
}
type ITestNavigator = Record<'Navigator' | 'Screen', ComponentType<any>>;
const Stack = createNavigatorFactory(TestStack)() as ITestNavigator;
const Tabs = createNavigatorFactory(TestTabs)() as ITestNavigator;

const EmptyPage = () => null;
const createStack = (pages: Record<string, ComponentType>) =>
  function PageStack() {
    return (
      <Stack.Navigator>
        {Object.entries(pages).map(([name, component]) => (
          <Stack.Screen key={name} name={name} component={component} />
        ))}
      </Stack.Navigator>
    );
  };

const TAB_KEYS: [EShortcutEvents, ETabRoutes][] = [
  [EShortcutEvents.TabWallet, ETabRoutes.Home],
  [EShortcutEvents.TabMarket, ETabRoutes.Market],
  [EShortcutEvents.TabSwap, ETabRoutes.Swap],
  [EShortcutEvents.TabPerps, ETabRoutes.Perp],
  [EShortcutEvents.TabEarn, ETabRoutes.Earn],
  [EShortcutEvents.TabReferAFriend, ETabRoutes.ReferFriends],
  [EShortcutEvents.TabBrowser, ETabRoutes.MultiTabBrowser],
  [EShortcutEvents.TabMyOneKey, ETabRoutes.DeviceManagement],
];
const BROWSER_KEYS: [EShortcutEvents, string][] = [
  [EShortcutEvents.NewTab2, 'new browser tab'],
  [EShortcutEvents.ReOpenLastClosedTab, 'last browser tab'],
];
const KEYS = [
  ...[...TAB_KEYS, ...BROWSER_KEYS].map(([key]) => key),
  EShortcutEvents.TabDeveloper,
];

function MainPage() {
  useGlobalShortcuts();
  return (
    <Tabs.Navigator>
      {[...TAB_KEYS.map(([, tab]) => tab), ETabRoutes.Discovery].map((tab) => (
        <Tabs.Screen key={tab} name={tab} component={EmptyPage} />
      ))}
    </Tabs.Navigator>
  );
}
const ROOT_PAGES: Record<string, ComponentType> = {
  [ERootRoutes.Main]: MainPage,
  [ERootRoutes.Modal]: createStack({
    [EModalRoutes.SendModal]: createStack({
      First: EmptyPage,
      Second: EmptyPage,
    }),
    [EModalRoutes.SettingModal]: createStack({
      [EModalSettingRoutes.SettingListModal]: EmptyPage,
    }),
    [EModalRoutes.UniversalSearchModal]: createStack({
      [EUniversalSearchPages.UniversalSearch]: EmptyPage,
    }),
    [EModalRoutes.DeveloperModal]: createStack({
      [ETabDeveloperRoutes.TabDeveloper]: EmptyPage,
    }),
  }),
  [ERootRoutes.FullScreenPush]: createStack({
    [EFullScreenPushRoutes.ActionCenter]: EmptyPage,
  }),
  [ERootRoutes.Onboarding]: createStack({
    [EOnboardingV2Routes.OnboardingV2]: EmptyPage,
  }),
  [ERootRoutes.WebView]: createStack({ [EWebViewRoutes.WebView]: EmptyPage }),
};
function DesktopEvents() {
  useDesktopEvents();
  return null;
}
let setOverlay: (node: ReactNode) => void;
function Overlays() {
  const [node, setNode] = useState<ReactNode>(null);
  setOverlay = setNode;
  return node;
}

type IRouteState = {
  index?: number;
  routes: { name: string; key?: string; state?: IRouteState }[];
};
const getRoot = () => rootNavigationRef.current?.getRootState() as IRouteState;
const getPath = (route?: IRouteState['routes'][number]): string[] =>
  route
    ? [route.name, ...getPath(route.state?.routes[route.state.index ?? 0])]
    : [];
// The tab in front or behind, and the page of every window above it.
function getShown() {
  const [main, ...windows] = getRoot().routes;
  return {
    tab: getPath(main)[1],
    windows: windows.map((route) => getPath(route).at(-1)),
  };
}

type IListener = (...args: unknown[]) => void;
const listeners = new Map<string, Set<IListener>>();
const listen = (channel: string, listener: IListener) => {
  const all = listeners.get(channel) ?? new Set<IListener>();
  listeners.set(channel, all.add(listener));
  return () => all.delete(listener);
};
async function send(channel: string, ...args: unknown[]) {
  await act(async () => {
    [...(listeners.get(channel) ?? [])].forEach((listener) =>
      listener(...args),
    );
  });
}
const wait = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));
async function press(key: EShortcutEvents) {
  await send(ipcMessageKeys.APP_SHORTCUT, key);
  await wait(500);
}
const goTo = (tab: ETabRoutes) =>
  act(() =>
    rootNavigationRef.current?.navigate(
      ERootRoutes.Main,
      { screen: tab },
      { pop: true },
    ),
  );
const open = (route: ERootRoutes, screenName: string, page?: string) =>
  act(() =>
    rootNavigationRef.current?.navigate(route, {
      screen: screenName,
      params: { screen: page },
    }),
  );
const openModal = () =>
  open(ERootRoutes.Modal, EModalRoutes.SendModal, 'First');
const openSecondPage = () => {
  openModal();
  open(ERootRoutes.Modal, EModalRoutes.SendModal, 'Second');
};

// A dialog of `Dialog.show` is listed until it has faded out.
const listed: IDialogInstance[] = [];
function list() {
  const instance: IDialogInstance = {
    close: () => undefined,
    getForm: () => undefined,
    isExist: () => true,
  };
  addDialogInstance(instance);
  listed.push(instance);
  return instance;
}
const showOverlay = (props: Partial<IOverlayViewProps>) =>
  act(async () =>
    setOverlay(
      <OverlayView visible {...props}>
        <input data-testid="field" defaultValue="typed" />
      </OverlayView>,
    ),
  );

beforeAll(() => {
  // A dialog fades out for as long as its test looks.
  Element.prototype.animate = () =>
    ({
      finished: new Promise(() => undefined),
      cancel: () => undefined,
    }) as unknown as Animation;
});
beforeEach(() => {
  jest.useFakeTimers();
  listeners.clear();
  mockEffects = [];
  mockForms.length = 0;
  mockShowDialog.mockReset();
  Object.assign(globalThis, {
    desktopApi: { on: listen, addIpcEventListener: listen },
    desktopApiProxy: {
      system: {
        quitApp: mockDo('hide app'),
        reload: mockDo('reload app'),
      },
    },
  });
  const routerEvents: Parameters<typeof RouterEventProvider>[0]['value'] = {
    current: [],
  };
  render(
    <RouterEventProvider value={routerEvents}>
      <BaseNavigationContainer
        ref={rootNavigationRef}
        onStateChange={(state) =>
          routerEvents.current.forEach((listener) => listener?.(state))
        }
      >
        <Stack.Navigator>
          {Object.entries(ROOT_PAGES).map(([name, component]) => (
            <Stack.Screen key={name} name={name} component={component} />
          ))}
        </Stack.Navigator>
        <DesktopEvents />
      </BaseNavigationContainer>
      <Overlays />
    </RouterEventProvider>,
  );
});
afterEach(async () => {
  await act(async () => setOverlay(null));
  listed.splice(0).forEach(removeDialogInstance);
  jest.clearAllTimers();
  jest.useRealTimers();
});

const WINDOWS: [string, () => void][] = [
  ['a modal', openModal],
  ['a modal with a second page', openSecondPage],
  [
    'a full page',
    () => open(ERootRoutes.FullScreenPush, EFullScreenPushRoutes.ActionCenter),
  ],
  [
    'the onboarding',
    () => open(ERootRoutes.Onboarding, EOnboardingV2Routes.OnboardingV2),
  ],
  [
    'the web view page',
    () => open(ERootRoutes.WebView, EWebViewRoutes.WebView),
  ],
];

async function expectToWork() {
  for (const [key, tab] of TAB_KEYS) {
    await press(key);
    expect(getShown()).toEqual({ tab, windows: [] });
  }
  for (const [key, effect] of BROWSER_KEYS) {
    mockEffects = [];
    await press(key);
    expect(getShown()).toEqual({
      tab: ETabRoutes.MultiTabBrowser,
      windows: [],
    });
    expect(mockEffects).toEqual([effect]);
  }
}

it('goes to its tab, and to the browser, with nothing open', async () => {
  // The last closed tab comes back only from within the browser.
  await expectToWork();
});

describe.each(WINDOWS)('%s alone', (_name, openWindow) => {
  it('closes for each key, which goes on', async () => {
    for (const [key, tab] of TAB_KEYS) {
      goTo(ETabRoutes.Discovery);
      openWindow();
      await press(key);
      expect(getShown()).toEqual({ tab, windows: [] });
    }
    for (const [key, effect] of BROWSER_KEYS) {
      goTo(ETabRoutes.Discovery);
      openWindow();
      mockEffects = [];
      await press(key);
      expect(getShown()).toEqual({
        tab: ETabRoutes.MultiTabBrowser,
        windows: [],
      });
      expect(mockEffects).toEqual([effect]);
    }
  });
});

const DIALOGS: [string, Partial<IOverlayViewProps> | undefined][] = [
  ['a dialog', {}],
  ['the password prompt', { level: 'secure' }],
  [
    'the lock screen',
    { level: 'lock', presentation: 'fullscreen', keepContentMounted: true },
  ],
  ['a guide', { presentation: 'fullscreen' }],
  [
    'the request to confirm on the device',
    { level: 'toast', presentation: 'toast', blocking: true },
  ],
  ['the window of a hardware wallet', undefined],
];

describe.each(DIALOGS)('%s in front', (_name, props) => {
  let close: () => Promise<void> | void;
  async function openDialog() {
    if (!props) {
      close = hardwareWindow.acquire();
      return;
    }
    if (!props.level) list();
    await showOverlay(props);
    screen.getByTestId('field').focus();
    close = async () => {
      listed.splice(0).forEach(removeDialogInstance);
      await showOverlay({ ...props, visible: false });
    };
  }
  const closeDialog = () => act(async () => close());

  it.each([ETabRoutes.Home, ETabRoutes.MultiTabBrowser])(
    'holds every key back over %s, alone and on a modal',
    async (tab) => {
      goTo(tab);
      for (const openWindow of [undefined, ...WINDOWS.map(([, o]) => o)]) {
        openWindow?.();
        await openDialog();
        const before = getRoot();
        const field = document.activeElement;
        for (const key of KEYS) {
          await press(key);
        }
        expect(getRoot()).toEqual(before);
        expect(document.activeElement).toBe(field);
        await closeDialog();
        goTo(tab);
      }
      expect(mockEffects).toEqual([]);
      expect(mockShowDialog).not.toHaveBeenCalled();
    },
  );

  it('ends with it: the next key works while it still fades out', async () => {
    goTo(ETabRoutes.MultiTabBrowser);
    await openDialog();
    await closeDialog();
    await expectToWork();
    openModal();
    await openDialog();
    await closeDialog();
    await press(EShortcutEvents.TabMarket);
    expect(getShown()).toEqual({ tab: ETabRoutes.Market, windows: [] });
  });
});

describe('a form in the modal was changed', () => {
  let question: Record<'confirm' | 'cancel', () => Promise<void>> | undefined;
  const isFadingOut = () =>
    overlayStore.getSnapshot().entries[0]?.phase === 'closing';
  beforeEach(() => {
    question = undefined;
    openSecondPage();
    mockForms.push({
      formState: { defaultValues: { amount: '' } },
      getValues: () => ({ amount: '1' }),
    });
    // The question is a dialog itself. It closes after the handler is through.
    mockShowDialog.mockImplementation(({ onConfirm }) => {
      const instance = list();
      const { id } = overlayStore.request({});
      const close = () => {
        overlayStore.dismiss(id);
        setTimeout(() => {
          overlayStore.finalize(id);
          removeDialogInstance(instance);
        }, 300);
      };
      question = {
        confirm: async () => {
          await onConfirm?.({} as never);
          close();
        },
        cancel: async () => close(),
      };
      return instance;
    });
  });

  it('asks once, and goes on after Confirm while the question fades out', async () => {
    await press(EShortcutEvents.TabMarket);
    await press(EShortcutEvents.TabMarket);
    await press(EShortcutEvents.TabPerps);
    expect(mockShowDialog).toHaveBeenCalledTimes(1);
    expect(getShown()).toEqual({ tab: ETabRoutes.Home, windows: ['Second'] });
    await act(async () => question?.confirm());
    await wait(100);
    expect(isFadingOut()).toBe(true);
    expect(getShown()).toEqual({ tab: ETabRoutes.Market, windows: [] });
  });

  it('stays after Cancel, and is asked about again', async () => {
    const before = getRoot();
    await press(EShortcutEvents.TabMarket);
    await act(async () => question?.cancel());
    await wait(500);
    expect(getRoot()).toEqual(before);
    await press(EShortcutEvents.TabMarket);
    expect(mockShowDialog).toHaveBeenCalledTimes(2);
    expect(getRoot()).toEqual(before);
    await act(async () => question?.cancel());
    await wait(500);
  });
});

describe('what is no dialog in front does not hold a key back', () => {
  const page = { hostKey: 'home', ownerKey: 'home' };
  it.each<[string, Partial<IOverlayViewProps>]>([
    ['a popover, a menu', { presentation: 'anchored', blocking: false }],
    ['the support panel', { level: 'modal', blocking: false }],
    [
      'a guide that is only measured',
      { keepContentMounted: true, visible: false },
    ],
    ['the dialog of a page under the modal', { scope: 'page', ...page }],
    [
      'a dialog in the separate chart window',
      { hostDocument: document.implementation.createHTMLDocument() },
    ],
  ])('%s', async (_name, props) => {
    if (props.scope || props.hostDocument) list();
    goTo(ETabRoutes.MultiTabBrowser);
    openModal();
    act(() => overlayStore.setPageVisible('home', false));
    await showOverlay(props);
    await expectToWork();
    act(() => overlayStore.setPageVisible('home', true));
  });
});

it('leaves the other shortcuts as they are, also behind a dialog', async () => {
  list();
  await showOverlay({});
  await press(EShortcutEvents.CloseTab);
  await press(EShortcutEvents.Refresh);
  expect(mockEffects).toEqual(['hide app', 'reload app']);
  await press(EShortcutEvents.UniversalSearch);
  expect(getShown().windows).toEqual([EUniversalSearchPages.UniversalSearch]);
  goTo(ETabRoutes.MultiTabBrowser);
  mockEffects = [];
  await press(EShortcutEvents.CloseTab);
  await press(EShortcutEvents.Refresh);
  expect(mockEffects).toEqual(['close browser tab', 'reload site']);
  await send(ipcMessageKeys.APP_OPEN_SETTINGS, true);
  expect(getShown().windows).toEqual([EModalSettingRoutes.SettingListModal]);
});
