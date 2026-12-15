/** @jest-environment jsdom */

import {
  type ComponentType,
  Fragment,
  type PropsWithChildren,
  useEffect,
  useRef,
} from 'react';

import { useRouterConfig } from '.';

import {
  CommonActions,
  NavigationContainer,
  StackActions,
  StackRouter,
  TabRouter,
  createNavigationContainerRef,
  createNavigatorFactory,
  useIsFocused,
  useNavigation,
  useNavigationBuilder,
  useRoute,
} from '@react-navigation/native';
import { act, render, screen } from '@testing-library/react';

import {
  EARN_HOME_OFFERS_REQUEST_CLEARED_PARAMS,
  getEarnHomeOffersRequest,
} from '@onekeyhq/kit/src/views/Earn/EarnHome.utils';
import { getEarnExpandTabRoute } from '@onekeyhq/kit/src/views/Earn/openExtensionEarnHomeInExpandTab';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  ERootRoutes,
  ETabEarnRoutes,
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
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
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
    ETabEarnRoutes: EarnRoutes,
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
            {
              name: HomeRoutes.TabHomeDustSweep,
              rewrite: '/dust-sweep',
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
        {
          name: Tabs.Earn,
          rewrite: '/defi',
          exact: true,
          children: [
            { name: EarnRoutes.EarnHome, rewrite: '/' },
            { name: EarnRoutes.EarnPositions },
            {
              name: EarnRoutes.EarnProtocolDetailsShare,
              rewrite: '/earn/:network/:symbol/:provider',
              exact: true,
            },
            {
              name: EarnRoutes.BorrowReserveDetailsShare,
              rewrite: '/borrow/:networkId/:symbol/:provider',
              exact: true,
            },
          ],
        },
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
const EarnStack = createTestNavigator(StackRouter);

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
function DustSweep() {
  return useIsFocused() ? <div>Dust Sweep</div> : null;
}
const mockConsumeOffers = jest.fn();
function EarnScreen() {
  const route = useRoute();
  const navigation = useNavigation();
  const handledAt = useRef<number>(undefined);
  const params = route.params as { openAt?: string; tab?: string } | undefined;
  useEffect(() => {
    const request = getEarnHomeOffersRequest(params, handledAt.current);
    if (request) {
      handledAt.current = request.at;
      navigation.dispatch(
        CommonActions.setParams(EARN_HOME_OFFERS_REQUEST_CLEARED_PARAMS),
      );
      mockConsumeOffers(request);
      navigation.dispatch(CommonActions.navigate(ERootRoutes.Modal));
    } else if (params?.tab === 'portfolio') {
      navigation.dispatch(CommonActions.setParams({ tab: undefined }));
      navigation.dispatch(StackActions.push(ETabEarnRoutes.EarnPositions));
    }
  }, [navigation, params]);

  return <div data-testid={route.name}>{params?.openAt}</div>;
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
      <HomeStack.Screen
        name={ETabHomeRoutes.TabHomeDustSweep}
        component={DustSweep}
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

function EarnTab() {
  return (
    <EarnStack.Navigator>
      <EarnStack.Screen name={ETabEarnRoutes.EarnHome} component={EarnScreen} />
      <EarnStack.Screen
        name={ETabEarnRoutes.EarnPositions}
        component={EarnScreen}
      />
      <EarnStack.Screen
        name={ETabEarnRoutes.EarnProtocolDetailsShare}
        component={EarnScreen}
      />
      <EarnStack.Screen
        name={ETabEarnRoutes.BorrowReserveDetailsShare}
        component={EarnScreen}
      />
    </EarnStack.Navigator>
  );
}

function Main() {
  return (
    <MainTabs.Navigator>
      <MainTabs.Screen name={ETabRoutes.Home} component={HomeTab} />
      <MainTabs.Screen name={ETabRoutes.Market} component={MarketTab} />
      <MainTabs.Screen name={ETabRoutes.Perp} component={Perps} />
      <MainTabs.Screen name={ETabRoutes.Earn} component={EarnTab} />
    </MainTabs.Navigator>
  );
}

const extensionPage = '/ui-expand-tab.html';
const mockDispatch = jest.fn();
type ILookupListener = Parameters<
  typeof chrome.runtime.onMessage.addListener
>[0];
const originalChrome = Object.getOwnPropertyDescriptor(globalThis, 'chrome');
const lookupListener = jest.fn<void, [ILookupListener]>();

function queryRenderer(candidate: string, sender = { id: 'onekey' }) {
  const reply = jest.fn();
  const listener = lookupListener.mock.lastCall?.[0];
  if (!listener) throw new OneKeyLocalError('Missing lookup listener');
  listener(
    {
      type: 'ONEKEY_EXPANDED_TAB_LOOKUP',
      candidate,
      tabIds: [23],
    },
    sender,
    reply,
  );
  return reply;
}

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

beforeAll(async () => {
  // The shared Jest setup replaces the window listener with a stub.
  globalThis.addEventListener =
    EventTarget.prototype.addEventListener.bind(globalThis);
  Object.defineProperty(globalThis, 'chrome', {
    configurable: true,
    value: {
      runtime: {
        id: 'onekey',
        onMessage: { addListener: lookupListener },
        onConnect: { addListener: jest.fn() },
      },
      tabs: { getCurrent: async () => ({ id: 23 }) },
    },
  });
  await setupExpandedTabLookup();
});

beforeEach(() => {
  mockHasConfig = true;
  mockDispatch.mockClear();
  mockConsumeOffers.mockClear();
  writeHash('/');
});

afterEach(() => jest.restoreAllMocks());
afterAll(() => {
  if (originalChrome) {
    Object.defineProperty(globalThis, 'chrome', originalChrome);
  } else {
    Reflect.deleteProperty(globalThis, 'chrome');
  }
});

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
  ['/dust-sweep', ETabHomeRoutes.TabHomeDustSweep, 'Dust Sweep'],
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

it.each([
  ['approval-list', 'walletId=wallet-one'],
  ['bulk-send-addresses', 'bulkSendMode=OneToMany'],
  ['dust-sweep', 'walletId=wallet-one'],
])(
  'reads live %s params without replacing an open modal or its input',
  async (candidate, detail) => {
    const path = `/${candidate}?${detail}&accountId=selected-account`;
    writeHash(path);
    await act(async () => {
      render(<TestApp />);
    });
    const identity = `accountId=selected-account&${detail}`;
    writeHash(path);
    expect(queryRenderer(candidate).mock.calls).toEqual([
      [{ id: 23, identity }],
    ]);

    await act(async () => {
      mockNavigation.dispatch(CommonActions.navigate(ERootRoutes.Modal));
    });
    const input = screen.getByRole<HTMLInputElement>('textbox', {
      name: 'Approval selection',
    });
    input.value = 'edited input';
    for (const hiddenPath of ['/', `/${candidate}`]) {
      writeHash(hiddenPath);
      expect(queryRenderer('idle')).not.toHaveBeenCalled();
      expect(queryRenderer(candidate).mock.calls).toEqual([
        [{ id: 23, identity }],
      ]);
      expect(
        queryRenderer(candidate, { id: 'other-extension' }),
      ).not.toHaveBeenCalled();
    }
    await act(async () => {
      changeHash('/market');
    });
    expect(mockNavigation.getCurrentRoute()?.name).toBe(ERootRoutes.Modal);
    expect(input.isConnected).toBe(true);
    expect(input.value).toBe('edited input');

    await act(async () => {
      mockNavigation.goBack();
    });
    await act(async () => {
      mockNavigation.dispatch(
        CommonActions.setParams({ accountId: 'changed' }),
      );
    });
    writeHash('/');
    expect(queryRenderer(candidate).mock.calls).toEqual([
      [{ id: 23, identity: `accountId=changed&${detail}` }],
    ]);
    expect(queryRenderer('idle')).not.toHaveBeenCalled();

    await act(async () => {
      mockNavigation.dispatch(
        CommonActions.navigate(ERootRoutes.Main, {
          screen: ETabRoutes.Home,
          params: { screen: ETabHomeRoutes.TabHome },
        }),
      );
    });
    writeHash('/');
    expect(queryRenderer('idle').mock.calls).toEqual([[23]]);
    expect(queryRenderer(candidate)).not.toHaveBeenCalled();
    expect(screen.getByText('Wallet home')).toBeTruthy();
  },
);

function earnPath(
  target: Parameters<typeof getEarnExpandTabRoute>[0],
  openAt: number,
) {
  const { path, params } = getEarnExpandTabRoute(target, openAt);
  return `${path}?${new URLSearchParams(params)}`;
}

it.each([
  [{ kind: 'home', openCategory: 'stable' }, ETabEarnRoutes.EarnHome],
  [{ kind: 'home', tab: 'portfolio' }, ETabEarnRoutes.EarnHome],
  [
    { kind: 'offers', networkId: 'evm--1', symbol: 'USDC' },
    ETabEarnRoutes.EarnHome,
  ],
  [
    {
      kind: 'vault',
      networkId: 'evm--1',
      symbol: 'USDC',
      provider: 'morpho',
      vault: 'vault-one',
    },
    ETabEarnRoutes.EarnProtocolDetailsShare,
  ],
  [
    {
      kind: 'reserve',
      networkId: 'evm--1',
      symbol: 'USDC',
      provider: 'aave',
      marketAddress: 'market-one',
      reserveAddress: 'reserve-one',
    },
    ETabEarnRoutes.BorrowReserveDetailsShare,
  ],
] as const)(
  'replays the same Earn target on its mounted route (%j)',
  async (target, route) => {
    const initial = earnPath(target, 1);
    writeHash(initial);
    await act(async () => {
      render(<TestApp />);
    });
    const mounted = screen.getByTestId(route);
    expect(mounted.textContent).toBe('1');
    writeHash('/');
    expect(queryRenderer('earn')).toHaveBeenCalledTimes(1);
    expect(queryRenderer('idle')).not.toHaveBeenCalled();
    mockDispatch.mockClear();

    const next = earnPath(target, 2);
    await act(async () => {
      const hashChanged = new Promise<void>((resolve) => {
        globalThis.addEventListener('hashchange', () => resolve(), {
          once: true,
        });
      });
      globalThis.location.hash = next;
      await hashChanged;
    });
    expect(screen.getByTestId(route)).toBe(mounted);
    expect(mounted.textContent).toBe('2');
    await act(async () => {
      changeHash(next);
    });
    expect(mockDispatch).toHaveBeenCalledTimes(1);
    if (target.kind === 'offers') {
      expect(mockConsumeOffers.mock.calls).toEqual([
        [expect.objectContaining({ at: 1, symbol: 'USDC' })],
        [expect.objectContaining({ at: 2, symbol: 'USDC' })],
      ]);
      expect(mockNavigation.getCurrentRoute()?.name).toBe(ERootRoutes.Modal);
    }
  },
);
