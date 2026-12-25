/** @jest-environment jsdom */

import { type ComponentType, Fragment, type PropsWithChildren } from 'react';

import { useRouterConfig } from '.';

import {
  CommonActions,
  NavigationContainer,
  StackRouter,
  createNavigationContainerRef,
  createNavigatorFactory,
  useNavigationBuilder,
} from '@react-navigation/native';
import { act, render, screen } from '@testing-library/react';

import useDappQuery from '@onekeyhq/kit/src/hooks/useDappQuery';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EDAppConnectionModal,
  EModalRoutes,
  EModalSignatureConfirmRoutes,
  ERootRoutes,
  ETabRoutes,
} from '@onekeyhq/shared/src/routes';

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('@onekeyhq/shared/src/lazyLoad', () => ({
  __esModule: true,
  default: () => () => null,
}));
jest.mock('@onekeyhq/components', () => ({
  useRouterEventsRef: () => ({ current: [] }),
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({}));
jest.mock('@onekeyhq/shared/src/performance/init', () => ({
  debugLandingLog: jest.fn(),
}));
jest.mock('expo-linking', () => ({ createURL: () => '/' }));
jest.mock('react-intl', () => ({ useIntl: () => ({}) }));
jest.mock('../../hooks/usePerpTabConfig', () => ({
  usePerpTabConfig: () => ({ perpDisabled: false }),
}));
jest.mock('../LazyRootNavigators', () => ({}));
jest.mock('../Tab/Navigator', () => ({ TabNavigator: () => null }));
jest.mock('../Tab/router', () => ({
  useTabRouterConfig: () => [
    { name: 'Market', rewrite: '/market', exact: true },
  ],
}));
jest.mock('../withOverlayPageHost', () => ({
  withOverlayPageHost: () => () => null,
}));
jest.mock('./deeplink', () => ({ registerDeepLinking: jest.fn() }));
jest.mock('./loggerUtmParams', () => ({
  captureAndReportLoggerUtmParamsFromUrl: jest.fn(),
}));

const REQUEST = 'REQUEST-TEXT';

// The pages that show a request, with the modal each one belongs to.
const PAGES = [
  ...Object.values(EDAppConnectionModal).map(
    (page) => [EModalRoutes.DAppConnectionModal, page] as const,
  ),
  ...Object.values(EModalSignatureConfirmRoutes).map(
    (page) => [EModalRoutes.SignatureConfirmModal, page] as const,
  ),
];

type IStack = {
  Navigator: ComponentType<PropsWithChildren>;
  Screen: ComponentType<{ name: string; component: ComponentType }>;
};

function createStack() {
  function Navigator(props: Parameters<typeof useNavigationBuilder>[1]) {
    const { state, descriptors, NavigationContent } = useNavigationBuilder(
      StackRouter,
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
  return createNavigatorFactory(Navigator)() as IStack;
}

const Root = createStack();
const Tabs = createStack();
const Modals = createStack();
const Pages = createStack();
const navigation = createNavigationContainerRef();

function RequestPage() {
  const { text } = useDappQuery<{ text: string }>();
  return <output>{text}</output>;
}

function RequestModal() {
  return (
    <Pages.Navigator>
      {PAGES.map(([, page]) => (
        <Pages.Screen key={page} name={page} component={RequestPage} />
      ))}
    </Pages.Navigator>
  );
}

function ModalPages() {
  return (
    <Modals.Navigator>
      <Modals.Screen
        name={EModalRoutes.DAppConnectionModal}
        component={RequestModal}
      />
      <Modals.Screen
        name={EModalRoutes.SignatureConfirmModal}
        component={RequestModal}
      />
    </Modals.Navigator>
  );
}

function MarketPage() {
  return null;
}

function TabPages() {
  return (
    <Tabs.Navigator>
      <Tabs.Screen name={ETabRoutes.Market} component={MarketPage} />
    </Tabs.Navigator>
  );
}

function NotFoundPage() {
  return null;
}

function App() {
  const { linking } = useRouterConfig().containerProps;
  return (
    <NavigationContainer ref={navigation} direction="ltr" linking={linking}>
      <Root.Navigator>
        <Root.Screen name={ERootRoutes.Main} component={TabPages} />
        <Root.Screen name={ERootRoutes.Modal} component={ModalPages} />
        <Root.Screen name={ERootRoutes.iOSFullScreen} component={ModalPages} />
        {platformEnv.isWeb ? (
          <Root.Screen name={ERootRoutes.NotFound} component={NotFoundPage} />
        ) : null}
      </Root.Navigator>
    </NavigationContainer>
  );
}

// As ServiceDApp opens the page of a request.
async function openRequest([modal, page]: (typeof PAGES)[number]) {
  await act(async () => {
    navigation.dispatch(
      CommonActions.navigate(ERootRoutes.iOSFullScreen, {
        screen: modal,
        params: {
          screen: page,
          params: { query: JSON.stringify({ text: REQUEST }) },
        },
      }),
    );
  });
  expect(screen.getByRole('status').textContent).toBe(REQUEST);
}

function setPlatform(platform: Partial<typeof platformEnv>, address: string) {
  Object.assign(platformEnv, {
    isDesktop: false,
    isWeb: false,
    isWebDappMode: false,
    ...platform,
  });
  globalThis.history.replaceState(null, '', address);
}

beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation();
});

afterEach(() => {
  jest.restoreAllMocks();
  globalThis.history.replaceState(null, '', '/');
});

it.each([
  ['desktop', { isDesktop: true }, '/'],
  ['web', { isWeb: true }, '/'],
  [
    'web with external wallets',
    { isWeb: true, isWebDappMode: true },
    '/market',
  ],
])('%s: each page shows its request, the address does not', async (...args) => {
  const [, platform, address] = args;
  const addresses: Record<string, string> = {};
  for (const target of PAGES) {
    setPlatform(platform, '/market');
    const { unmount } = render(<App />);
    await openRequest(target);
    addresses[target[1]] = globalThis.location.href.replace(
      globalThis.location.origin,
      '',
    );
    unmount();
  }
  expect(addresses).toEqual(
    Object.fromEntries(PAGES.map(([, page]) => [page, address])),
  );
});

it.each([
  ['web', { isWeb: true }],
  ['web with external wallets', { isWeb: true, isWebDappMode: true }],
])('%s: a reload opens the app without the page', async (_name, platform) => {
  setPlatform(platform, '/market');
  const { unmount } = render(<App />);
  await openRequest([
    EModalRoutes.SignatureConfirmModal,
    EModalSignatureConfirmRoutes.MessageConfirmFromDApp,
  ]);
  unmount();
  render(<App />);
  expect(screen.queryByRole('status')).toBeNull();
});

it.each([
  ['desktop', { isDesktop: true }, [ERootRoutes.Main]],
  ['web', { isWeb: true }, [ERootRoutes.Main, ERootRoutes.NotFound]],
  [
    'web with external wallets',
    { isWeb: true, isWebDappMode: true },
    [ERootRoutes.Main, ERootRoutes.NotFound],
  ],
])('%s: the address of a page opens the app without it', (...args) => {
  const [, platform, routes] = args;
  const query = encodeURIComponent(JSON.stringify({ text: REQUEST }));
  const addresses = PAGES.flatMap(([modal, page]) => [
    `/${ERootRoutes.Modal}/${modal}/${page}?query=${query}`,
    `/${ERootRoutes.iOSFullScreen}/${modal}/${page}?query=${query}`,
  ]);
  const opened = addresses.map((address) => {
    setPlatform(platform, address);
    const { unmount } = render(<App />);
    const names = navigation.getRootState().routes.map(({ name }) => name);
    const shown = screen.queryByRole('status')?.textContent;
    unmount();
    return { address, names, shown };
  });
  expect(opened).toEqual(
    addresses.map((address) => ({ address, names: routes, shown: undefined })),
  );
});
