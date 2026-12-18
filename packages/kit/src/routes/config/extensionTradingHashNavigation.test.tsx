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
import { USD_AI_USDC_PAY_KEY } from '@onekeyhq/kit/src/views/Earn/utils/usdAiOtherStrategy';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EModalRoutes,
  EModalStakingRoutes,
  ERootRoutes,
  ETabEarnRoutes,
  ETabHomeRoutes,
  ETabMarketRoutes,
  ETabRoutes,
  type IModalStakingParamList,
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
  isNativeTablet: () => false,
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
    EModalRoutes: Modals,
    EModalStakingRoutes: StakingRoutes,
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
    {
      name: Root.Modal,
      children: [
        { name: Modals.ApprovalManagementModal },
        {
          name: Modals.StakingModal,
          children: [
            { name: StakingRoutes.ManagePosition, exact: true },
            { name: StakingRoutes.ProtocolDetails },
          ],
        },
      ],
    },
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
const ModalStack = createTestNavigator(StackRouter);
const StakingStack = createTestNavigator(StackRouter);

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
type IManagePositionParams =
  IModalStakingParamList[EModalStakingRoutes.ManagePosition];

function managePositionModal(params: IManagePositionParams) {
  return {
    screen: EModalRoutes.StakingModal,
    params: { screen: EModalStakingRoutes.ManagePosition, params },
  };
}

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
      if (
        mockNavigation.getCurrentRoute()?.name !==
        EModalStakingRoutes.ManagePosition
      ) {
        navigation.dispatch(
          StackActions.push(
            ERootRoutes.Modal,
            managePositionModal({
              networkId: request.networkId,
              symbol: request.symbol,
              provider: '',
              tab: 'deposit',
              tokenImageUri: request.logoURI,
              utm: request.utm,
              earnOffers: {
                allNetworks: request.allNetworks,
                offerKey: request.offerKey,
                payKey: request.payUsdc ? USD_AI_USDC_PAY_KEY : undefined,
                guide: request.guide,
              },
            }),
          ),
        );
      }
    } else if (params?.tab === 'portfolio') {
      navigation.dispatch(CommonActions.setParams({ tab: undefined }));
      navigation.dispatch(StackActions.push(ETabEarnRoutes.EarnPositions));
    }
  }, [navigation, params]);

  return <div data-testid={route.name}>{params?.openAt}</div>;
}

function ApprovalModal() {
  return useIsFocused() ? (
    <input aria-label="Approval selection" defaultValue="selected" />
  ) : null;
}
function ManagePosition() {
  return useIsFocused() ? <input aria-label="Deposit amount" /> : null;
}
function StakingModal() {
  return (
    <StakingStack.Navigator>
      <StakingStack.Screen
        name={EModalStakingRoutes.ManagePosition}
        component={ManagePosition}
      />
      <StakingStack.Screen
        name={EModalStakingRoutes.ProtocolDetails}
        component={ApprovalModal}
      />
    </StakingStack.Navigator>
  );
}
function Modal() {
  return (
    <ModalStack.Navigator>
      <ModalStack.Screen
        name={EModalRoutes.ApprovalManagementModal}
        component={ApprovalModal}
      />
      <ModalStack.Screen
        name={EModalRoutes.StakingModal}
        component={StakingModal}
      />
    </ModalStack.Navigator>
  );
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
async function navigateHash(path: string) {
  await act(async () => {
    const hashChanged = new Promise<void>((resolve) => {
      globalThis.addEventListener('hashchange', () => resolve(), {
        once: true,
      });
    });
    globalThis.location.hash = path;
    await hashChanged;
  });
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
          <RootStack.Screen name={ERootRoutes.Modal} component={Modal} />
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
    expect(mockNavigation.getCurrentRoute()?.name).toBe(
      EModalRoutes.ApprovalManagementModal,
    );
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
  [{ kind: 'home' }, ETabEarnRoutes.EarnHome],
  [{ kind: 'home', mode: 'borrow' }, ETabEarnRoutes.EarnHome],
  [{ kind: 'home', openSymbol: 'USDC' }, ETabEarnRoutes.EarnHome],
  [{ kind: 'home', openCategory: 'stable' }, ETabEarnRoutes.EarnHome],
  [{ kind: 'home', tab: 'portfolio' }, ETabEarnRoutes.EarnHome],
  [
    {
      kind: 'offers',
      networkId: 'evm--1',
      symbol: 'USDC',
      allNetworks: true,
      offerKey: 'offer-one',
      payUsdc: true,
      guide: true,
      utm: { utmSource: 'campaign' },
    },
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
    const depositInput =
      target.kind === 'offers'
        ? screen.getByRole<HTMLInputElement>('textbox', {
            name: 'Deposit amount',
          })
        : undefined;
    if (depositInput) depositInput.value = '123';
    writeHash('/');
    expect(queryRenderer('earn')).toHaveBeenCalledTimes(1);
    expect(queryRenderer('idle')).not.toHaveBeenCalled();
    mockDispatch.mockClear();

    const next = earnPath(target, 2);
    await navigateHash(next);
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
      expect(mockNavigation.getCurrentRoute()?.name).toBe(
        EModalStakingRoutes.ManagePosition,
      );
      expect(depositInput?.isConnected).toBe(true);
      expect(depositInput?.value).toBe('123');
    }
  },
);

it('replaces stale breadcrumb params on a reused plain Earn home', async () => {
  const target = { kind: 'home' } as const;
  writeHash(earnPath(target, 1));
  await act(async () => {
    render(<TestApp />);
  });
  const mounted = screen.getByTestId(ETabEarnRoutes.EarnHome);
  await act(async () => {
    mockNavigation.dispatch(
      CommonActions.setParams({ openCategory: 'stable', openAt: '2' }),
    );
  });
  expect(mockNavigation.getCurrentRoute()?.params).toEqual({
    openCategory: 'stable',
    openAt: '2',
  });

  await navigateHash(earnPath(target, 3));

  expect(mockNavigation.getCurrentRoute()?.params).toEqual({ openAt: '3' });
  expect(screen.getByTestId(ETabEarnRoutes.EarnHome)).toBe(mounted);
});

const usdcOffers = {
  kind: 'offers',
  networkId: 'evm--1',
  symbol: 'USDC',
} as const;
const usdcDeposit = {
  networkId: usdcOffers.networkId,
  symbol: usdcOffers.symbol,
  provider: '',
  tab: 'deposit',
  earnOffers: {},
} satisfies IManagePositionParams;

it.each([
  ['another token', { symbol: 'ETH' }],
  ['another network', { networkId: 'evm--10' }],
  ['another offer', { earnOffers: { offerKey: 'offer-two' } }],
  ['another payment token', { earnOffers: { payKey: USD_AI_USDC_PAY_KEY } }],
  ['all networks', { earnOffers: { allNetworks: true } }],
  ['guide entry', { earnOffers: { guide: true } }],
  ['another campaign', { utm: { utmMedium: 'other' } }],
  ['withdrawal', { tab: 'withdraw' }],
  ['regular deposit', { earnOffers: undefined }],
] satisfies [string, Partial<IManagePositionParams>][])(
  'protects the active form when the mounted offers request differs from %s',
  async (_description, overrides) => {
    writeHash(earnPath(usdcOffers, 1));
    await act(async () => {
      render(<TestApp />);
    });
    expect(queryRenderer('earn')).toHaveBeenCalledTimes(1);
    await act(async () => {
      mockNavigation.dispatch(
        StackActions.replace(
          ERootRoutes.Modal,
          managePositionModal({ ...usdcDeposit, ...overrides }),
        ),
      );
    });
    const reply = queryRenderer('earn');
    const input = screen.getByRole<HTMLInputElement>('textbox', {
      name: 'Deposit amount',
    });
    input.value = '456';
    mockDispatch.mockClear();

    await navigateHash(earnPath(usdcOffers, 2));

    expect(mockDispatch).not.toHaveBeenCalled();
    expect(reply).not.toHaveBeenCalled();
    expect(screen.getByTestId(ETabEarnRoutes.EarnHome).textContent).toBe('1');
    expect(mockConsumeOffers).toHaveBeenCalledTimes(1);
    expect(input.isConnected).toBe(true);
    expect(input.value).toBe('456');
  },
);

it.each([
  ['a deposit window', managePositionModal(usdcDeposit), 'Deposit amount'],
  ['an unrelated modal', undefined, 'Approval selection'],
] as const)(
  'rejects a home handoff while %s is open and accepts it after closing',
  async (_description, modalParams, label) => {
    const target = { kind: 'home' } as const;
    writeHash(earnPath(target, 1));
    await act(async () => {
      render(<TestApp />);
    });
    expect(queryRenderer('earn').mock.calls).toEqual([
      [{ id: 23, identity: '/defi?' }],
    ]);
    await act(async () => {
      mockNavigation.dispatch(
        StackActions.push(ERootRoutes.Modal, modalParams),
      );
    });
    const reply = queryRenderer('earn');
    const input = screen.getByRole<HTMLInputElement>('textbox', {
      name: label,
    });
    input.value = 'edited';
    mockDispatch.mockClear();

    await navigateHash(earnPath(target, 2));

    expect(mockDispatch).not.toHaveBeenCalled();
    expect(reply).not.toHaveBeenCalled();
    expect(screen.getByTestId(ETabEarnRoutes.EarnHome).textContent).toBe('1');
    expect(input.isConnected).toBe(true);
    expect(input.value).toBe('edited');

    await act(async () => {
      mockNavigation.goBack();
    });
    expect(queryRenderer('earn').mock.calls).toEqual([
      [{ id: 23, identity: '/defi?' }],
    ]);
    await navigateHash(earnPath(target, 3));
    expect(screen.getByTestId(ETabEarnRoutes.EarnHome).textContent).toBe('3');
  },
);

it('requires ManagePosition to be the active staking screen', async () => {
  writeHash(earnPath(usdcOffers, 1));
  await act(async () => {
    render(<TestApp />);
  });
  const modal = mockNavigation.getRootState().routes.at(-1);
  const staking = modal?.state?.routes[0]?.state;
  expect(staking?.key).toBeDefined();
  await act(async () => {
    mockNavigation.dispatch({
      ...StackActions.push(EModalStakingRoutes.ProtocolDetails),
      target: staking?.key,
    });
  });
  expect(mockNavigation.getCurrentRoute()?.name).toBe(
    EModalStakingRoutes.ProtocolDetails,
  );
  expect(queryRenderer('earn')).not.toHaveBeenCalled();
});
