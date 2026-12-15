/** @jest-environment jsdom */

import { type ComponentType, Fragment, type PropsWithChildren } from 'react';

import { useRouterConfig } from '.';

import {
  CommonActions,
  NavigationContainer,
  StackRouter,
  TabRouter,
  createNavigationContainerRef,
  createNavigatorFactory,
  useIsFocused,
  useNavigationBuilder,
  useRoute,
} from '@react-navigation/native';
import { act, render, screen } from '@testing-library/react';

import {
  ERootRoutes,
  ETabHomeRoutes,
  ETabMarketRoutes,
  ETabRoutes,
} from '@onekeyhq/shared/src/routes';
import { setupExpandedTabLookup } from '@onekeyhq/shared/src/utils/extensionExpandTabLookup';

const mockNavigation = createNavigationContainerRef();
const mockRouterEventsRef = { current: [] };
let mockHasConfig = true;

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isExtension: true, isExtensionUiExpandTab: true },
}));
jest.mock('@onekeyhq/components', () => ({
  get rootNavigationRef() {
    return mockNavigation;
  },
  useRouterEventsRef: () => mockRouterEventsRef,
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({}));
jest.mock('@onekeyhq/shared/src/performance/init', () => ({
  debugLandingLog: jest.fn(),
}));
jest.mock('@onekeyhq/shared/src/utils/sidePanelUtils', () => ({
  sidePanelState: { isOpen: false },
}));
jest.mock('expo-linking', () => ({ createURL: () => '/' }));
jest.mock('react-intl', () => ({ useIntl: () => ({}) }));
jest.mock('../../hooks/usePerpTabConfig', () => ({
  usePerpTabConfig: () => ({ perpDisabled: false }),
}));
jest.mock('./deeplink', () => ({ registerDeepLinking: jest.fn() }));
jest.mock('./loggerUtmParams', () => ({
  captureAndReportLoggerUtmParamsFromUrl: jest.fn(),
}));
jest.mock('./getStateFromPath', () =>
  jest.requireActual<typeof import('./getStateFromPath.ext')>(
    './getStateFromPath.ext',
  ),
);
jest.mock('../router', () => {
  const {
    ERootRoutes: Root,
    ETabHomeRoutes: HomeRoutes,
    ETabMarketRoutes: MarketRoutes,
    ETabRoutes: Tabs,
  } = jest.requireActual<typeof import('@onekeyhq/shared/src/routes')>(
    '@onekeyhq/shared/src/routes',
  );
  const routes = [
    {
      name: Root.Main,
      children: [
        {
          name: Tabs.Home,
          rewrite: '/',
          exact: true,
          children: [
            { name: HomeRoutes.TabHome, rewrite: '/' },
            {
              name: HomeRoutes.TabHomeApprovalList,
              rewrite: '/approval-list',
              exact: true,
            },
            {
              name: HomeRoutes.TabHomeBulkSendAddressesInput,
              rewrite: '/bulk-send-addresses',
              exact: true,
            },
          ],
        },
        {
          name: Tabs.Market,
          rewrite: '/market',
          exact: true,
          children: [{ name: MarketRoutes.TabMarket, rewrite: '/' }],
        },
        { name: Tabs.Perp, rewrite: '/perps', exact: true },
      ],
    },
    { name: Root.Modal },
  ];
  return {
    rootRouter: [],
    useRootRouter: () => (mockHasConfig ? routes : undefined),
  };
});

type ITestNavigator = {
  Navigator: ComponentType<PropsWithChildren>;
  Screen: ComponentType<{ name: string; component: ComponentType }>;
};

function createTestNavigator(router: typeof StackRouter | typeof TabRouter) {
  function Navigator(props: Parameters<typeof useNavigationBuilder>[1]) {
    const { state, descriptors, NavigationContent } = useNavigationBuilder(
      router,
      props,
    );
    return (
      <NavigationContent>
        {state.routes.map(({ key }) => (
          <Fragment key={key}>{descriptors[key].render()}</Fragment>
        ))}
      </NavigationContent>
    );
  }
  return createNavigatorFactory(Navigator)() as ITestNavigator;
}

const RootStack = createTestNavigator(StackRouter);
const MainTabs = createTestNavigator(TabRouter);
const HomeStack = createTestNavigator(StackRouter);
const MarketStack = createTestNavigator(StackRouter);

function Home() {
  return useIsFocused() ? <div>Wallet home</div> : null;
}
function Approvals() {
  return useIsFocused() ? <div>Approvals list</div> : null;
}
function BulkSend() {
  const route = useRoute();
  const params = route.params as { accountId?: string } | undefined;
  return useIsFocused() ? (
    <div>Bulk send addresses {params?.accountId}</div>
  ) : null;
}
function ApprovalModal() {
  return <input aria-label="Approval selection" defaultValue="selected" />;
}
function Market() {
  return useIsFocused() ? <div>Market home</div> : null;
}
function Perps() {
  return useIsFocused() ? <div>Perps home</div> : null;
}

function HomeTab() {
  return (
    <HomeStack.Navigator>
      <HomeStack.Screen name={ETabHomeRoutes.TabHome} component={Home} />
      <HomeStack.Screen
        name={ETabHomeRoutes.TabHomeApprovalList}
        component={Approvals}
      />
      <HomeStack.Screen
        name={ETabHomeRoutes.TabHomeBulkSendAddressesInput}
        component={BulkSend}
      />
    </HomeStack.Navigator>
  );
}

function MarketTab() {
  return (
    <MarketStack.Navigator>
      <MarketStack.Screen
        name={ETabMarketRoutes.TabMarket}
        component={Market}
      />
    </MarketStack.Navigator>
  );
}

function Main() {
  return (
    <MainTabs.Navigator>
      <MainTabs.Screen name={ETabRoutes.Home} component={HomeTab} />
      <MainTabs.Screen name={ETabRoutes.Market} component={MarketTab} />
      <MainTabs.Screen name={ETabRoutes.Perp} component={Perps} />
    </MainTabs.Navigator>
  );
}

const extensionPage = '/ui-expand-tab.html';
const mockDispatch = jest.fn();
type ILookupListener = Parameters<
  typeof chrome.runtime.onMessage.addListener
>[0];

function writeHash(path: string) {
  globalThis.history.replaceState(null, '', `${extensionPage}#${path}`);
}
function changeHash(path: string) {
  writeHash(path);
  globalThis.dispatchEvent(new Event('hashchange'));
}

function TestApp({
  mountNavigator = true,
  afterInitialParse,
}: {
  mountNavigator?: boolean;
  afterInitialParse?: () => void;
}) {
  const { containerProps } = useRouterConfig();
  const linking = containerProps.linking;
  return (
    <NavigationContainer
      {...containerProps}
      linking={
        linking && afterInitialParse
          ? {
              ...linking,
              getStateFromPath: (path, options) => {
                const parsed = linking.getStateFromPath?.(path, options);
                afterInitialParse();
                return parsed;
              },
            }
          : linking
      }
      ref={mockNavigation}
      direction="ltr"
      onReady={() => {
        const navigation = mockNavigation.current;
        if (navigation) {
          const dispatch = navigation.dispatch.bind(navigation);
          jest.spyOn(navigation, 'dispatch').mockImplementation((action) => {
            mockDispatch(action);
            dispatch(action);
          });
        }
        containerProps.onReady?.();
      }}
    >
      {mountNavigator ? (
        <RootStack.Navigator>
          <RootStack.Screen name={ERootRoutes.Main} component={Main} />
          <RootStack.Screen
            name={ERootRoutes.Modal}
            component={ApprovalModal}
          />
        </RootStack.Navigator>
      ) : null}
    </NavigationContainer>
  );
}

beforeAll(() => {
  // The shared Jest setup replaces the window listener with a stub.
  globalThis.addEventListener =
    EventTarget.prototype.addEventListener.bind(globalThis);
});

beforeEach(() => {
  mockHasConfig = true;
  mockDispatch.mockClear();
  writeHash('/');
});

afterEach(() => jest.restoreAllMocks());

const tradingCases = [
  ['/market', ETabMarketRoutes.TabMarket, 'Market home'],
  ['/perps', ETabRoutes.Perp, 'Perps home'],
] as const;

it.each(tradingCases)(
  'keeps an initial %s link without dispatching again',
  async (path, route, content) => {
    writeHash(path);
    await act(async () => {
      render(<TestApp />);
    });

    expect(globalThis.location.hash).toBe(`#${path}`);
    expect(mockNavigation.getCurrentRoute()?.name).toBe(route);
    expect(screen.getByText(content)).toBeTruthy();
    expect(mockDispatch).not.toHaveBeenCalled();
  },
);

it.each(tradingCases)(
  'consumes %s when written after the initial linking parse',
  async (path, route, content) => {
    const afterInitialParse = jest.fn();
    afterInitialParse.mockImplementationOnce(() => changeHash(path));
    await act(async () => {
      render(<TestApp afterInitialParse={afterInitialParse} />);
    });

    expect(globalThis.location.hash).toBe(`#${path}`);
    expect(mockNavigation.getCurrentRoute()?.name).toBe(route);
    expect(screen.getByText(content)).toBeTruthy();
    expect(mockDispatch).toHaveBeenCalledTimes(1);
    writeHash(path);
    expect(mockDispatch).toHaveBeenCalledTimes(1);
    await act(async () => {
      changeHash(path);
    });
    expect(mockDispatch).toHaveBeenCalledTimes(1);
  },
);

it.each(tradingCases)(
  'consumes the latest %s hash when navigation becomes ready',
  async (path, route, content) => {
    const app = render(<TestApp mountNavigator={false} />);
    expect(mockNavigation.isReady()).toBe(false);
    await act(async () => {
      changeHash(path === '/market' ? '/perps' : '/market');
      changeHash(path);
      writeHash(path);
    });
    expect(mockDispatch).not.toHaveBeenCalled();
    await act(async () => {
      app.rerender(<TestApp />);
    });

    expect(globalThis.location.hash).toBe(`#${path}`);
    expect(mockNavigation.getCurrentRoute()?.name).toBe(route);
    expect(screen.getByText(content)).toBeTruthy();
    expect(mockDispatch).toHaveBeenCalledTimes(1);
  },
);

it('drops a trading hash replaced by a non-trading path before readiness', async () => {
  const app = render(<TestApp mountNavigator={false} />);
  await act(async () => {
    changeHash('/market');
    changeHash('/');
  });
  await act(async () => {
    app.rerender(<TestApp />);
  });

  expect(mockNavigation.getCurrentRoute()?.name).toBe(ETabHomeRoutes.TabHome);
  expect(screen.getByText('Wallet home')).toBeTruthy();
  expect(mockDispatch).not.toHaveBeenCalled();
});

it('checks when the linking config arrives and after remount', async () => {
  mockHasConfig = false;
  const app = render(<TestApp />);
  await act(async () => {
    changeHash('/market');
  });
  expect(mockDispatch).not.toHaveBeenCalled();
  mockHasConfig = true;
  await act(async () => {
    app.rerender(<TestApp />);
  });
  expect(screen.getByText('Market home')).toBeTruthy();
  expect(mockDispatch).toHaveBeenCalledTimes(1);

  app.unmount();
  writeHash('/perps');
  await act(async () => {
    render(<TestApp />);
  });
  expect(screen.getByText('Perps home')).toBeTruthy();
  expect(mockDispatch).toHaveBeenCalledTimes(1);
});

it.each([
  ['/approval-list', ETabHomeRoutes.TabHomeApprovalList, 'Approvals list'],
  [
    '/bulk-send-addresses',
    ETabHomeRoutes.TabHomeBulkSendAddressesInput,
    'Bulk send addresses selected-account',
  ],
] as const)(
  'renders %s and receives the requested account on a fresh load',
  async (path, route, content) => {
    writeHash(`${path}?accountId=selected-account`);
    await act(async () => {
      render(<TestApp />);
    });

    expect(mockNavigation.getCurrentRoute()).toMatchObject({
      name: route,
      params: { accountId: 'selected-account' },
    });
    expect(screen.getByText(content)).toBeTruthy();
  },
);

it('does not offer an approval modal as idle even when the URL is the root', async () => {
  const originalChrome = Object.getOwnPropertyDescriptor(globalThis, 'chrome');
  const addListener = jest.fn<void, [ILookupListener]>();
  Object.defineProperty(globalThis, 'chrome', {
    configurable: true,
    value: {
      runtime: {
        id: 'onekey',
        onMessage: { addListener },
        onConnect: { addListener: jest.fn() },
      },
      tabs: { getCurrent: async () => ({ id: 23 }) },
    },
  });
  try {
    await setupExpandedTabLookup();
    const listener = addListener.mock.lastCall?.[0];
    expect(listener).toBeDefined();
    const request = { type: 'ONEKEY_EXPANDED_TAB_LOOKUP', candidate: 'idle' };
    const respond = jest.fn();
    const approvalRequest = {
      ...request,
      candidate: 'approval-list',
      tabIds: [23],
    };
    const respondToApproval = jest.fn();
    writeHash('/approval-list');
    await act(async () => {
      render(<TestApp />);
    });
    expect(screen.getByText('Approvals list')).toBeTruthy();

    await act(async () => {
      mockNavigation.dispatch(CommonActions.navigate(ERootRoutes.Modal));
    });
    writeHash('/');
    listener?.(request, { id: 'onekey' }, respond);
    expect(respond).not.toHaveBeenCalled();
    listener?.(approvalRequest, { id: 'onekey' }, respondToApproval);
    expect(respondToApproval.mock.calls).toEqual([[23]]);
    await act(async () => {
      changeHash('/market');
    });
    expect(mockNavigation.getCurrentRoute()?.name).toBe(ERootRoutes.Modal);
    expect(
      screen
        .getByRole('textbox', {
          name: 'Approval selection',
        })
        .getAttribute('value'),
    ).toBe('selected');

    await act(async () => {
      mockNavigation.goBack();
    });
    writeHash('/');
    listener?.(request, { id: 'onekey' }, respond);
    expect(respond).not.toHaveBeenCalled();
    expect(screen.getByText('Approvals list')).toBeTruthy();

    await act(async () => {
      mockNavigation.dispatch(
        CommonActions.navigate(ERootRoutes.Main, {
          screen: ETabRoutes.Home,
          params: { screen: ETabHomeRoutes.TabHome },
        }),
      );
    });
    writeHash('/');
    listener?.(request, { id: 'onekey' }, respond);
    expect(respond.mock.calls).toEqual([[23]]);
    listener?.(approvalRequest, { id: 'onekey' }, respondToApproval);
    expect(respondToApproval.mock.calls).toEqual([[23]]);
    expect(screen.getByText('Wallet home')).toBeTruthy();

    const bulkSendRequest = {
      ...approvalRequest,
      candidate: 'bulk-send-addresses',
    };
    const respondToBulkSend = jest.fn();
    await act(async () => {
      mockNavigation.dispatch(
        CommonActions.navigate(ERootRoutes.Main, {
          screen: ETabRoutes.Home,
          params: { screen: ETabHomeRoutes.TabHomeBulkSendAddressesInput },
        }),
      );
    });
    writeHash('/');
    listener?.(bulkSendRequest, { id: 'onekey' }, respondToBulkSend);
    listener?.(approvalRequest, { id: 'onekey' }, respondToApproval);
    expect(respondToBulkSend.mock.calls).toEqual([[23]]);
    expect(respondToApproval.mock.calls).toEqual([[23]]);
    expect(screen.getByText('Bulk send addresses')).toBeTruthy();

    await act(async () => {
      mockNavigation.dispatch(
        CommonActions.setParams({ accountId: 'selected-account' }),
      );
    });
    writeHash('/');
    listener?.(bulkSendRequest, { id: 'onekey' }, respondToBulkSend);
    expect(respondToBulkSend.mock.calls).toEqual([[23]]);
    expect(
      screen.getByText('Bulk send addresses selected-account'),
    ).toBeTruthy();
  } finally {
    if (originalChrome) {
      Object.defineProperty(globalThis, 'chrome', originalChrome);
    } else {
      Reflect.deleteProperty(globalThis, 'chrome');
    }
  }
});
