/** @jest-environment jsdom */
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';
import type { ComponentType, PropsWithChildren, ReactNode } from 'react';

import {
  BaseNavigationContainer,
  CommonActions,
  NavigationContext,
  type ParamListBase,
  StackActions,
  StackRouter,
  createNavigationContainerRef,
  createNavigatorFactory,
  useIsFocused,
  useNavigation,
  useNavigationBuilder,
} from '@react-navigation/core';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { IDialogShowProps } from '@onekeyhq/components/src/composite/Dialog/type';
import type { IAppNavigation } from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { ETabHomeRoutes } from '@onekeyhq/shared/src/routes';
import type { IDustSweepSnapshot } from '@onekeyhq/shared/types/swap/dustSweep';

import { urlAccountNavigation } from '../Home/pages/urlAccount/urlAccountUtils';

import DustSweepPage from './DustSweepPage';
import { useDustSweep } from './DustSweepProvider';
import { useDustSweepSession } from './hooks/useDustSweepSession';
import {
  DustSweepUnknownSubmission,
  executeDustSweepItem,
} from './utils/execution';

// Exercise React Navigation's real nested StackRouter and beforeRemove events;
// only the platform's visual stack renderer is replaced for jsdom.
function TestStack(props: Parameters<typeof useNavigationBuilder>[1]) {
  const { state, descriptors, NavigationContent } = useNavigationBuilder(
    StackRouter,
    props,
  );
  return (
    <NavigationContent>
      {state.routes.map((route, index) => {
        const options = descriptors[route.key].options as {
          headerLeft?: () => ReactNode;
          cardStyle?: { backgroundColor?: string };
        };
        return (
          <div
            key={route.key}
            hidden={index !== state.index}
            data-stack-card
            data-card-bg={options.cardStyle?.backgroundColor}
          >
            {options.headerLeft?.()}
            {descriptors[route.key].render()}
          </div>
        );
      })}
    </NavigationContent>
  );
}
function createTestStack() {
  return createNavigatorFactory(TestStack)() as {
    Navigator: typeof TestStack;
    Screen: ComponentType<{
      name: string;
      component: ComponentType;
      initialParams?: Record<string, string>;
    }>;
  };
}
const ParentStack = createTestStack();
const ModalStack = createTestStack();
const mockDialog = jest.fn<
  ReturnType<typeof import('@onekeyhq/components').Dialog.show>,
  [IDialogShowProps]
>();
const mockInPageDialog = { show: mockDialog };
const mockWarning = jest.fn<void, [unknown]>();
let mockProviderMounts = 0;
let mockProviderUnmounts = 0;
let mockDesktop = true;
let mockNative = false;
let mockOverlay = true;
let mockActualResults = false;
let mockSafeBottom = 0;
let mockIsRefreshing = false;
let mockAutoRefreshTimerActive = true;
let mockHasNetworks = false;
let mockSelectionProps: { obscuredBottom?: number } = {};
const mockAgain = jest.fn();
const mockRetry = jest.fn();
const mockDialogClose = jest.fn().mockResolvedValue(undefined);

function Box({ children, testID }: PropsWithChildren<{ testID?: string }>) {
  return <div data-testid={testID}>{children}</div>;
}
type ILayoutHandler = (event: {
  nativeEvent: { layout: { height: number } };
}) => void;
// Layout handlers by testID, so a test can report a measured height.
const mockLayouts = new Map<string, ILayoutHandler>();
function LayoutBox({
  children,
  testID,
  onLayout,
  'aria-hidden': ariaHidden,
}: PropsWithChildren<{
  testID?: string;
  onLayout?: ILayoutHandler;
  'aria-hidden'?: boolean;
}>) {
  if (testID && onLayout) mockLayouts.set(testID, onLayout);
  return (
    <div data-testid={testID} aria-hidden={ariaHidden}>
      {children}
    </div>
  );
}
function Button({
  children,
  onPress,
  testID,
  disabled,
  'aria-label': ariaLabel,
  'aria-busy': ariaBusy,
}: PropsWithChildren<{
  onPress?: () => void;
  testID?: string;
  disabled?: boolean;
  'aria-label'?: string;
  'aria-busy'?: boolean;
}>) {
  return (
    <button
      type="button"
      onClick={onPress}
      data-testid={testID}
      disabled={disabled}
      aria-label={ariaLabel}
      aria-busy={ariaBusy}
    >
      {children}
    </button>
  );
}
jest.mock('@onekeyhq/components', () => ({
  rootNavigationRef: { current: undefined },
  createStackNavigator: () => createTestStack(),
  useTheme: () => ({ bgApp: { val: '#fff' }, text: { val: '#000' } }),
  useTabSceneWindow: () => ({ width: 390, height: 844 }),
  useIsOverlayPage: () => mockOverlay,
  useInPageDialog: () => mockInPageDialog,
  usePageType: () => 'modal',
  makeModalStackNavigatorOptions: () => ({}),
  makeTabScreenOptions: () => ({}),
  NavBackButton: ({ onPress }: { onPress: () => void }) => (
    <Button testID="nav-header-back" onPress={onPress}>
      Header back
    </Button>
  ),
  Page: Object.assign(Box, {
    Header: ({
      headerTitle,
      headerShown,
    }: {
      headerTitle?: () => ReactNode;
      headerShown?: boolean;
    }) => (headerShown ? headerTitle?.() : null),
    Body: Box,
    Footer: Box,
    Container: Box,
  }),
  Stack: LayoutBox,
  XStack: Box,
  YStack: Box,
  ScrollView: Box,
  SizableText: Box,
  NumberSizeableText: ({
    children,
    formatterOptions,
  }: {
    children: string;
    formatterOptions?: { tokenSymbol?: string; showPlusMinusSigns?: boolean };
  }) => (
    <span>
      {formatterOptions?.showPlusMinusSigns ? '+' : ''}
      {children} {formatterOptions?.tokenSymbol}
    </span>
  ),
  Button,
  ButtonFrame: Button,
  LottieView: ({
    autoPlay,
    width,
    height,
  }: {
    autoPlay: boolean;
    width: number;
    height: number;
  }) => (
    <span
      data-testid="dust-sweep-refresh-animation"
      data-timer-active={autoPlay}
      style={{ width, height }}
    />
  ),
  Icon: () => null,
  IconButton: Button,
  Divider: () => null,
  Skeleton: () => null,
  Spinner: () => <span data-testid="dust-sweep-title-spinner" />,
  useMedia: () => ({ gtMd: mockDesktop }),
  useSafeAreaInsets: () => ({ top: 0, bottom: mockSafeBottom }),
  Dialog: { show: (props: IDialogShowProps) => mockDialog(props) },
  Toast: { warning: (props: unknown) => mockWarning(props) },
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    get isNative() {
      // Shared utils (e.g. numberUtils) read this while modules load, before
      // `mockNative` is initialized; treat that early read as web.
      try {
        return mockNative;
      } catch {
        return false;
      }
    },
  },
}));
jest.mock('@onekeyhq/shared/src/errors', () => ({ OneKeyLocalError: Error }));
jest.mock('@onekeyhq/kit/src/components/ScrollableFilterBar', () => ({
  ScrollableFilterBar: ({ children }: PropsWithChildren) => <>{children}</>,
  useScrollableFilterBar: () => ({ handleItemLayout: jest.fn() }),
}));
jest.mock('@onekeyhq/kit/src/components/TabPageHeader', () => ({
  TabPageHeader: () => <span data-testid="tab-page-header" />,
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ pop: jest.fn() }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useThemeVariant', () => ({
  useThemeVariant: () => 'light',
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/swap', () => ({}));
jest.mock('@onekeyhq/kit/src/views/Swap/hooks/useSwapState', () => ({}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('react-native', () => ({
  ...jest.requireActual<typeof import('react-native')>('react-native'),
  useWindowDimensions: () => ({ width: 390, height: 844 }),
}));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: Box },
  useReducedMotion: () => true,
  useSharedValue: () => ({ value: 0 }),
  useAnimatedStyle: () => ({}),
  cancelAnimation: jest.fn(),
  withTiming: (value: number) => value,
  withSequence: (...values: number[]) => values[values.length - 1],
  FadeIn: { duration: () => undefined },
  LinearTransition: { duration: () => undefined },
}));
jest.mock('@react-navigation/elements', () => ({
  useHeaderHeight: () => 0,
  getDefaultHeaderHeight: () => 0,
}));
jest.mock('@react-navigation/native', () =>
  jest.requireActual<typeof import('@react-navigation/routers')>(
    '@react-navigation/routers',
  ),
);
jest.mock(
  '@onekeyhq/kit/src/background/instance/backgroundApiProxy',
  () => ({}),
);
jest.mock('@onekeyhq/shared/src/tabBar/hideTabBarRequests', () => ({
  createHideTabBarOwnerId: (scope: string) => scope,
  requestHideTabBar: jest.fn(),
  releaseHideTabBar: jest.fn(),
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  getRootRoutersLength: () => 1,
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('@onekeyhq/kit/src/components/Token/TokenGroup', () => ({
  TokenGroup: () => null,
}));
jest.mock('@onekeyhq/kit/src/components/Currency', () => ({
  Currency: () => null,
}));
jest.mock('@onekeyhq/kit/src/views/Swap/components/PreSwapStep', () => ({
  SwapStepStatusIcon: () => null,
}));
jest.mock(
  '@onekeyhq/kit/src/views/Swap/components/PreSwapConfirmResult',
  () => ({
    SwapTransactionResultStatus: () => null,
  }),
);
jest.mock('@onekeyhq/kit/src/views/Swap/components/SwapCommonInfoItem', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock(
  '@onekeyhq/kit/src/views/Swap/components/SwapProviderInfoItem',
  () => ({
    __esModule: true,
    default: () => null,
  }),
);
jest.mock('./components/DustSweepSlippage', () => ({
  DustSweepSlippage: () => null,
}));
jest.mock('./components/DustSweepTokenRow', () => ({
  ...jest.requireActual<typeof import('./components/DustSweepTokenRow')>(
    './components/DustSweepTokenRow',
  ),
  DustSweepTokenRow: () => null,
}));
jest.mock('./hooks/useDustSweepFiatFormatter', () => ({
  useDustSweepFiatFormatter: () => (value: string) => `$${value}`,
}));
jest.mock('@onekeyhq/kit/src/utils/explorerUtils', () => ({
  openTransactionDetailsUrl: jest.fn(),
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    dex: {
      dustSweep: {
        dustSweepStart: jest.fn(),
        dustSweepPageVisited: jest.fn(),
        dustSweepResult: jest.fn(),
        dustSweepItemResult: jest.fn(),
      },
    },
  },
}));
jest.mock('@onekeyhq/kit/src/views/Swap/hooks/useSwapTxHistory', () => ({
  generateSwapHistoryItemForContext: jest.fn(),
}));
jest.mock('./utils/execution', () => ({
  executeDustSweepItem: jest.fn(),
  DustSweepUnknownSubmission: jest.fn(),
  DustSweepUserCanceled: jest.fn(),
  DustSweepRetryableError: jest.fn(),
  DustSweepPaused: jest.fn(),
}));
jest.mock('./utils/quote', () => ({ DustSweepSkip: jest.fn() }));

const snapshot: IDustSweepSnapshot = {
  id: 'selected',
  accountId: 'account',
  address: 'address',
  networkId: 'evm--1',
  slippage: 5,
  nativeToken: {
    networkId: 'evm--1',
    contractAddress: '',
    isNative: true,
    symbol: 'ETH',
    decimals: 18,
  },
  tokens: [
    {
      key: 'a',
      networkId: 'evm--1',
      contractAddress: 'a',
      symbol: 'A',
      decimals: 6,
      amount: '1',
      valueUsd: '1',
      suspicious: false,
    },
  ],
};
type IModel = Pick<
  ReturnType<typeof useDustSweep>,
  | 'session'
  | 'selecting'
  | 'isFocused'
  | 'start'
  | 'sweepAgain'
  | 'networks'
  | 'loadStatus'
  | 'selected'
  | 'selectedValueUsd'
  | 'canStart'
  | 'assetStatus'
  | 'isRefreshing'
  | 'autoRefreshTimerActive'
  | 'retry'
  | 'stop'
  | 'stopping'
>;
const ModelContext = createContext<IModel | undefined>(undefined);
function TestProvider({ children }: PropsWithChildren) {
  const session = useDustSweepSession([], { minRunMs: 0 });
  const isFocused = useIsFocused();
  useEffect(() => {
    mockProviderMounts += 1;
    return () => {
      mockProviderUnmounts += 1;
    };
  }, []);
  const value = useMemo<IModel>(
    () => ({
      session,
      isFocused,
      selecting: session.state.phase === 'selecting',
      start: () => session.start(snapshot),
      sweepAgain: () => {
        mockAgain();
        session.reset();
      },
      networks: mockHasNetworks
        ? [
            {
              network: { networkId: 'evm--1', name: 'Ethereum', symbol: 'ETH' },
              accountId: snapshot.accountId,
              address: snapshot.address,
              nativeToken: snapshot.nativeToken,
              tokens: snapshot.tokens,
              balanceUsd: '1',
            },
          ]
        : [],
      loadStatus: 'ready',
      selected: snapshot.tokens,
      selectedValueUsd: '1',
      canStart: true,
      assetStatus: 'ready',
      isRefreshing: mockIsRefreshing,
      autoRefreshTimerActive: mockAutoRefreshTimerActive,
      retry: mockRetry,
      stop: async () => {
        await session.stop();
      },
      stopping: session.stopping,
    }),
    [isFocused, session],
  );
  return (
    <ModelContext.Provider value={value}>{children}</ModelContext.Provider>
  );
}
jest.mock('./DustSweepProvider', () => ({
  DustSweepProvider: TestProvider,
  DustSweepScreenProvider: ({
    value,
    children,
  }: PropsWithChildren<{ value: IModel }>) => (
    <ModelContext.Provider value={value}>{children}</ModelContext.Provider>
  ),
  useDustSweep: () => useContext(ModelContext),
}));

const ref = createNavigationContainerRef<ParamListBase>();
function Summary() {
  const model = useDustSweep();
  // Inside the mobile live sheet there is no navigator; back then goes through
  // the container like the header back would.
  const navigation = useContext(NavigationContext);
  return (
    <>
      <span>{`${model.session.state.phase}:${model.isFocused ? 'focused' : 'hidden'}`}</span>
      <button
        type="button"
        onClick={() => {
          model.start();
          model.start();
        }}
      >
        Convert twice
      </button>
      <button type="button" onClick={model.sweepAgain}>
        Again
      </button>
      <button type="button" onClick={model.session.pause}>
        Stop
      </button>
      <button type="button" onClick={model.session.resume}>
        Continue
      </button>
      <button
        type="button"
        onClick={() => (navigation ? navigation.goBack() : ref.goBack())}
      >
        Local back
      </button>
    </>
  );
}
jest.mock('./components/DustSweepSummary', () => {
  const actual = jest.requireActual<
    typeof import('./components/DustSweepSummary')
  >('./components/DustSweepSummary');
  return {
    ...actual,
    DustSweepSummary: (props: Parameters<typeof actual.DustSweepSummary>[0]) =>
      mockActualResults ? <actual.DustSweepSummary {...props} /> : <Summary />,
  };
});
jest.mock('./components/DustSweepSelection', () => ({
  DustSweepSelection: (props: { obscuredBottom?: number }) => {
    mockSelectionProps = props;
    return null;
  },
}));
function NetworkBar() {
  const [expanded, setExpanded] = useState(false);
  return (
    <button
      type="button"
      data-testid="dust-sweep-network-toggle"
      aria-expanded={expanded}
      onClick={() => setExpanded((value) => !value)}
    >
      {expanded ? 'Collapse' : '+2'}
    </button>
  );
}
jest.mock('./components/DustSweepFilters', () => ({
  DustSweepNetworks: NetworkBar,
}));

function Home() {
  return <span>Home</span>;
}
function UrlWallet() {
  const { dispatch } = useNavigation();
  return (
    <Button
      testID="url-wallet-back"
      onPress={() =>
        urlAccountNavigation.goBack({ dispatch } as IAppNavigation)
      }
    >
      URL Wallet back
    </Button>
  );
}
function Modal() {
  return (
    <ModalStack.Navigator>
      <ModalStack.Screen
        name="Dust"
        component={DustSweepPage}
        initialParams={{
          walletId: 'wallet',
          accountId: 'account',
          entry: 'lowValueRow',
        }}
      />
    </ModalStack.Navigator>
  );
}
function mountFlow(modal = false) {
  return render(
    <>
      <BaseNavigationContainer
        ref={ref}
        initialState={{
          index: 1,
          routes: [
            { name: ETabHomeRoutes.TabHome },
            {
              name: modal ? 'Modal' : ETabHomeRoutes.TabHomeDustSweep,
              params: {
                walletId: 'wallet',
                accountId: 'account',
                entry: 'lowValueRow',
              },
            },
          ],
        }}
      >
        <ParentStack.Navigator>
          <ParentStack.Screen name={ETabHomeRoutes.TabHome} component={Home} />
          <ParentStack.Screen
            name={ETabHomeRoutes.TabHomeDustSweep}
            component={DustSweepPage}
          />
          <ParentStack.Screen
            name={ETabHomeRoutes.TabHomeUrlAccountPage}
            component={UrlWallet}
          />
          <ParentStack.Screen name="Modal" component={Modal} />
          <ParentStack.Screen name="Other" component={Home} />
        </ParentStack.Navigator>
      </BaseNavigationContainer>
      <LiveSheetHost />
    </>,
  );
}
function flowRoutes() {
  return ref
    .getRootState()
    .routes.find((route) => route.name === ETabHomeRoutes.TabHomeDustSweep)
    ?.state?.routes;
}
function activeButton(name: string) {
  return screen.getByRole('button', { name });
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}
const execute = jest.mocked(executeDustSweepItem);
type IResult = Awaited<ReturnType<typeof executeDustSweepItem>>;
const success: IResult = {
  status: 'success',
  receivedAmount: '0.01',
  receiptUnavailable: false,
};
async function completeItem({
  onBuilding,
  onSigning,
  onBroadcast,
}: Parameters<typeof executeDustSweepItem>[0]) {
  onBuilding();
  onSigning();
  onBroadcast('tx');
  return success;
}
const LIVE_SHEET = 'dust-sweep-live-sheet';
let mockLiveSheet: ReactNode = null;
const mockLiveSheetListeners = new Set<() => void>();
function setMockLiveSheet(content: ReactNode) {
  mockLiveSheet = content;
  mockLiveSheetListeners.forEach((listener) => listener());
}
function LiveSheetHost() {
  const content = useSyncExternalStore(
    (listener) => {
      mockLiveSheetListeners.add(listener);
      return () => {
        mockLiveSheetListeners.delete(listener);
      };
    },
    () => mockLiveSheet,
  );
  return content ? <div data-testid="live-sheet-host">{content}</div> : null;
}
// Dialogs other than the mobile live sheet (leave confirmation, details).
function otherDialogCalls() {
  return mockDialog.mock.calls.filter(([props]) => props.testID !== LIVE_SHEET);
}
function confirmDialog() {
  const props = otherDialogCalls().at(-1)?.[0];
  if (!props) throw new OneKeyLocalError('Expected leave confirmation');
  return props;
}
function liveSheetCalls() {
  return mockDialog.mock.calls.filter(([props]) => props.testID === LIVE_SHEET);
}
const dialogInstance = {
  close: mockDialogClose,
  preventClose: jest.fn(),
  isExist: () => true,
  getForm: () => undefined,
};

beforeEach(() => {
  jest.clearAllMocks();
  mockProviderMounts = 0;
  mockProviderUnmounts = 0;
  mockDesktop = true;
  mockNative = false;
  mockOverlay = true;
  mockActualResults = false;
  mockSafeBottom = 0;
  mockIsRefreshing = false;
  mockAutoRefreshTimerActive = true;
  mockHasNetworks = false;
  mockSelectionProps = {};
  mockLayouts.clear();
  mockLiveSheet = null;
  mockDialog.mockImplementation((props) => {
    let closed = false;
    // The live sheet stays mounted in the test's dialog host, like the real
    // one, so its actions are reachable while the sweep runs.
    const content = props.testID === LIVE_SHEET ? props.renderContent : null;
    if (content) setMockLiveSheet(content);
    return {
      close: async () => {
        if (closed || (props.onBeforeClose && !(await props.onBeforeClose())))
          return;
        closed = true;
        props.onCloseStart?.();
        if (content && mockLiveSheet === content) setMockLiveSheet(null);
        await mockDialogClose();
        await props.onClose?.();
      },
      isExist: () => !closed,
      getForm: () => undefined,
    };
  });
});

it.each([true, false])(
  'refreshes manually beside the title and reflects the data owner countdown (desktop=%s)',
  async (desktop) => {
    const user = userEvent.setup();
    mockDesktop = desktop;
    mountFlow();
    const control = screen.getByRole('button', {
      name: ETranslations.global_refresh,
    });
    expect(within(control).queryByRole('button', { hidden: true })).toBeNull();
    const refresh = within(control).getByTestId('dust-sweep-refresh-animation');
    expect(refresh.closest('[aria-hidden="true"]')).not.toBeNull();
    expect(refresh.getAttribute('data-timer-active')).toBe('true');
    expect(refresh.style.width).toBe('18px');
    expect(refresh.style.height).toBe('18px');
    expect(control.tagName).toBe('BUTTON');
    expect(control.hasAttribute('disabled')).toBe(false);
    expect(mockRetry).not.toHaveBeenCalled();
    await user.click(control);
    expect(mockRetry).toHaveBeenCalledTimes(1);
    await user.keyboard('{Enter}');
    expect(mockRetry).toHaveBeenCalledTimes(2);
    await user.keyboard('[Space]');
    expect(mockRetry).toHaveBeenCalledTimes(3);
    await user.tab();
    expect(control.contains(document.activeElement)).toBe(false);
  },
);

it('keeps one native refresh target and stops its countdown off screen', async () => {
  mockNative = true;
  mockDesktop = false;
  mountFlow();
  const control = activeButton(ETranslations.global_refresh);
  const animation = within(control).getByTestId('dust-sweep-refresh-animation');
  expect(animation.getAttribute('data-timer-active')).toBe('true');
  await act(async () => ref.navigate('Other'));
  expect(control.hasAttribute('disabled')).toBe(true);
  expect(animation.getAttribute('data-timer-active')).toBe('false');
  fireEvent.click(control);
  expect(mockRetry).not.toHaveBeenCalled();
  await act(async () => ref.goBack());
  expect(animation.getAttribute('data-timer-active')).toBe('true');
  fireEvent.click(control);
  expect(mockRetry).toHaveBeenCalledTimes(1);
});

it.each([true, false])(
  'shows refreshing beside the title while loading token data (desktop=%s)',
  (desktop) => {
    mockDesktop = desktop;
    mockIsRefreshing = true;
    mountFlow();
    expect(screen.getByTestId('dust-sweep-title-spinner')).toBeTruthy();
    expect(screen.queryByTestId('dust-sweep-refresh-animation')).toBeNull();
    const control = screen.getByRole('button', {
      name: ETranslations.global_refresh,
    });
    expect(control.hasAttribute('disabled')).toBe(true);
    expect(control.getAttribute('aria-busy')).toBe('true');
    fireEvent.click(control);
    expect(mockRetry).not.toHaveBeenCalled();
  },
);

it('does not show a title refresh spinner while executing a cached selection', async () => {
  const pending = deferred<IResult>();
  execute.mockImplementation(async ({ onBuilding, onSigning, onBroadcast }) => {
    onBuilding();
    onSigning();
    onBroadcast('tx');
    return pending.promise;
  });
  mockIsRefreshing = true;
  mountFlow();
  fireEvent.click(activeButton('Convert twice'));
  expect(screen.queryByTestId('dust-sweep-title-spinner')).toBeNull();
  expect(screen.queryByTestId('dust-sweep-refresh')).toBeNull();
  expect(execute).toHaveBeenCalledTimes(1);
  await act(async () => pending.resolve(success));
});

it('keeps the desktop network bar mounted and its expansion independent of sweep phases', async () => {
  mockHasNetworks = true;
  const pending = deferred<IResult>();
  execute
    .mockImplementation(completeItem)
    .mockImplementationOnce(async ({ onBuilding, onSigning, onBroadcast }) => {
      onBuilding();
      onSigning();
      onBroadcast('tx');
      return pending.promise;
    });
  mountFlow();
  const networkBar = screen.getByTestId('dust-sweep-network-toggle');
  fireEvent.click(networkBar);
  expect(networkBar.getAttribute('aria-expanded')).toBe('true');

  fireEvent.click(activeButton('Convert twice'));
  expect(screen.getAllByTestId('dust-sweep-network-toggle')).toHaveLength(1);
  expect(screen.getByTestId('dust-sweep-network-toggle')).toBe(networkBar);
  expect(networkBar.getAttribute('aria-expanded')).toBe('true');
  expect(execute).toHaveBeenCalledTimes(1);

  await act(async () => pending.resolve(success));
  expect(screen.getByTestId('dust-sweep-network-toggle')).toBe(networkBar);
  expect(networkBar.getAttribute('aria-expanded')).toBe('true');
  fireEvent.click(activeButton('Again'));
  expect(screen.getByTestId('dust-sweep-network-toggle')).toBe(networkBar);
  expect(networkBar.getAttribute('aria-expanded')).toBe('true');

  fireEvent.click(networkBar);
  await act(async () => fireEvent.click(activeButton('Convert twice')));
  expect(screen.getByTestId('dust-sweep-network-toggle')).toBe(networkBar);
  expect(networkBar.getAttribute('aria-expanded')).toBe('false');
  expect(execute).toHaveBeenCalledTimes(2);
});

it.each([false, true])(
  'starts only once on double Convert and keeps the session mounted through Stop/Continue (native: %s)',
  async (native) => {
    mockNative = native;
    const pending = deferred<IResult>();
    execute.mockImplementation(
      async ({ onBuilding, onSigning, onBroadcast }) => {
        onBuilding();
        onSigning();
        onBroadcast('tx');
        return pending.promise;
      },
    );
    mountFlow();
    fireEvent.click(activeButton('Convert twice'));
    expect(flowRoutes()?.map((route) => route.name)).toEqual(
      native ? ['Selection', 'Execution'] : ['Selection'],
    );
    expect(mockProviderMounts).toBe(1);
    expect(mockProviderUnmounts).toBe(0);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('running:hidden')).toBeNull();
    expect(screen.getByText('running:focused')).toBeTruthy();
    fireEvent.click(activeButton('Stop'));
    fireEvent.click(activeButton('Continue'));
    expect(flowRoutes()).toHaveLength(native ? 2 : 1);
    expect(execute).toHaveBeenCalledTimes(1);
    await act(async () => pending.resolve(success));
  },
);

it('returns from URL Wallet to the running wide-screen Dust Sweep without prompting to leave', async () => {
  mockOverlay = false;
  const pending = deferred<IResult>();
  execute.mockImplementation(async ({ onBuilding, onSigning }) => {
    onBuilding();
    onSigning();
    return pending.promise;
  });
  mountFlow();
  fireEvent.click(activeButton('Convert twice'));
  const dustSweepKey = ref.getRootState().routes.at(-1)?.key;

  act(() =>
    ref.dispatch(StackActions.push(ETabHomeRoutes.TabHomeUrlAccountPage)),
  );
  fireEvent.click(activeButton('URL Wallet back'));

  expect(otherDialogCalls()).toHaveLength(0);
  expect(ref.getRootState().routes.at(-1)?.key).toBe(dustSweepKey);
  expect(screen.getByText('running:focused')).toBeTruthy();
  expect(mockProviderUnmounts).toBe(0);
  expect(execute.mock.calls[0][0].signal.aborted).toBe(false);
  await act(async () => pending.resolve(success));
});

it.each([false, true])(
  'keeps a newly unknown signing result in the same session until a second explicit Leave (native: %s)',
  async (native) => {
    mockNative = native;
    const pending = deferred<IResult>();
    execute.mockImplementation(async ({ onBuilding, onSigning }) => {
      onBuilding();
      onSigning();
      return pending.promise;
    });
    mountFlow();
    fireEvent.click(activeButton('Convert twice'));
    fireEvent.click(activeButton('Local back'));
    const first = confirmDialog();
    let leaving: ReturnType<NonNullable<IDialogShowProps['onConfirm']>>;
    act(() => {
      leaving = first.onConfirm?.(dialogInstance);
    });
    await act(async () => {
      pending.reject(new DustSweepUnknownSubmission());
      await leaving;
    });
    expect(ref.getCurrentRoute()?.name).toBe(
      native ? 'Execution' : 'Selection',
    );
    expect(mockWarning).toHaveBeenCalledTimes(1);
    act(() => {
      first.onCloseStart?.();
      void first.onClose?.();
    });
    fireEvent.click(activeButton('Local back'));
    await act(async () => confirmDialog().onConfirm?.(dialogInstance));
    expect(ref.getCurrentRoute()?.name).toBe(ETabHomeRoutes.TabHome);
    expect(execute).toHaveBeenCalledTimes(1);
  },
);

it('Again returns to selection in the same provider and a new Convert creates a fresh session', async () => {
  execute.mockImplementation(completeItem);
  mountFlow();
  await act(async () => fireEvent.click(activeButton('Convert twice')));
  const firstId = execute.mock.calls[0][0].snapshot.id;
  fireEvent.click(activeButton('Again'));
  expect(flowRoutes()?.map((route) => route.name)).toEqual(['Selection']);
  expect(screen.getByText('selecting:focused')).toBeTruthy();
  await act(async () => fireEvent.click(activeButton('Convert twice')));
  expect(execute.mock.calls[1][0].snapshot.id).not.toBe(firstId);
  expect(mockProviderMounts).toBe(1);
  expect(execute).toHaveBeenCalledTimes(2);
});

it('preserves an ancestor reset destination after confirmation instead of replacing it with Back', async () => {
  const pending = deferred<IResult>();
  execute.mockImplementation(async ({ onBuilding, onSigning }) => {
    onBuilding();
    onSigning();
    return pending.promise;
  });
  mountFlow();
  fireEvent.click(activeButton('Convert twice'));
  act(() =>
    ref.dispatch({
      ...CommonActions.reset({ index: 0, routes: [{ name: 'Other' }] }),
      target: ref.getRootState().key,
    }),
  );
  expect(mockDialog).toHaveBeenCalledTimes(1);
  let leaving: ReturnType<NonNullable<IDialogShowProps['onConfirm']>>;
  act(() => {
    leaving = confirmDialog().onConfirm?.(dialogInstance);
  });
  await act(async () => {
    pending.resolve(success);
    await leaving;
  });
  expect(ref.getCurrentRoute()?.name).toBe('Other');
});

it.each([false, true])(
  'keeps the compact result in place and does not start from hidden selection (native: %s)',
  async (native) => {
    mockDesktop = false;
    mockNative = native;
    execute.mockImplementation(completeItem);
    mountFlow();
    await act(async () => fireEvent.click(activeButton('Convert twice')));
    // The sweep runs in the live sheet; nothing else is opened.
    expect(liveSheetCalls()).toHaveLength(1);
    expect(otherDialogCalls()).toHaveLength(0);
    // The retained selection screen no longer renders its footer, so it has no
    // Convert action to start another sweep from.
    expect(
      screen
        .queryAllByRole('button', { name: 'Convert twice', hidden: true })
        .filter((element) => element.closest('[hidden]')),
    ).toHaveLength(0);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(flowRoutes()).toHaveLength(native ? 2 : 1);
  },
);

function activeTestId(testID: string) {
  const element = screen
    .getAllByTestId(testID)
    .find((item) => !item.closest('[hidden]'));
  if (!element) throw new OneKeyLocalError(`Expected active ${testID}`);
  return element;
}

it('keeps the completed mobile result in the live sheet without a Details entry', async () => {
  mockNative = true;
  mockActualResults = true;
  execute.mockImplementation(async ({ onBuilding, onSigning, onBroadcast }) => {
    onBuilding();
    onSigning();
    onBroadcast('failed-transaction');
    return { status: 'failed', message: 'Provider rejected this token' };
  });
  mountFlow();
  await act(async () => fireEvent.click(activeTestId('dust-sweep-action')));
  expect(activeTestId('dust-sweep-result')).toBeTruthy();
  // Per-token reasons live on the token rows; the footer only offers Done.
  expect(
    screen
      .queryAllByTestId('dust-sweep-view-details')
      .filter((item) => !item.closest('[hidden]')),
  ).toHaveLength(0);
  expect(otherDialogCalls()).toHaveLength(0);
  expect(mockAgain).not.toHaveBeenCalled();
  expect(execute).toHaveBeenCalledTimes(1);
});

it('offers Leave in the mobile live sheet when a submission is unknown', async () => {
  mockNative = true;
  mockActualResults = true;
  execute.mockImplementation(async ({ onBuilding, onSigning }) => {
    onBuilding();
    onSigning();
    throw new DustSweepUnknownSubmission();
  });
  mountFlow();
  await act(async () => fireEvent.click(activeTestId('dust-sweep-action')));
  // The sheet covers the header back; Leave is the reachable way out and it
  // goes through the existing leave confirmation.
  expect(liveSheetCalls()).toHaveLength(1);
  fireEvent.click(activeTestId('dust-sweep-leave'));
  expect(otherDialogCalls()).toHaveLength(1);
  expect(confirmDialog().description).toContain(
    ETranslations.wallet_transaction_maybe_already_submitted_check_activity__msg,
  );
  expect(execute).toHaveBeenCalledTimes(1);
});

it('offers Leave in the mobile live sheet while Stop waits for a pending item', async () => {
  mockNative = true;
  mockActualResults = true;
  const pending = deferred<IResult>();
  execute.mockImplementation(async ({ onBuilding, onSigning, onBroadcast }) => {
    onBuilding();
    onSigning();
    onBroadcast('pending-transaction');
    return pending.promise;
  });
  mountFlow();
  await act(async () => fireEvent.click(activeTestId('dust-sweep-action')));
  // Pause, then Stop: Stop waits for the broadcast item, which stays pending.
  await act(async () => fireEvent.click(activeTestId('dust-sweep-action')));
  await act(async () => fireEvent.click(activeTestId('dust-sweep-stop')));
  expect(liveSheetCalls()).toHaveLength(1);
  fireEvent.click(activeTestId('dust-sweep-leave'));
  expect(otherDialogCalls()).toHaveLength(1);
  expect(confirmDialog().description).toContain(
    ETranslations.swap_review_tx_pending,
  );
  await act(async () => pending.resolve(success));
});

it('keeps the mobile token list clear of the live sheet it sits under', async () => {
  mockNative = true;
  mockActualResults = true;
  mockSafeBottom = 34;
  const pending = deferred<IResult>();
  execute.mockImplementation(async ({ onBuilding, onSigning }) => {
    onBuilding();
    onSigning();
    return pending.promise;
  });
  mountFlow();
  await act(async () => fireEvent.click(activeTestId('dust-sweep-action')));
  expect(liveSheetCalls()).toHaveLength(1);
  act(() =>
    mockLayouts.get('dust-sweep-live-sheet-content')?.({
      nativeEvent: { layout: { height: 400 } },
    }),
  );
  // The sheet plus the safe area under it covers the bottom of the list.
  expect(mockSelectionProps.obscuredBottom).toBe(434);
  await act(async () => pending.resolve(success));
});

it('keeps pending mobile Details and Done from resetting or restarting the session', async () => {
  mockNative = true;
  mockActualResults = true;
  execute.mockImplementation(async ({ onBuilding, onSigning }) => {
    onBuilding();
    onSigning();
    throw new DustSweepUnknownSubmission();
  });
  mountFlow();
  await act(async () => fireEvent.click(activeTestId('dust-sweep-action')));
  fireEvent.click(activeTestId('dust-sweep-action'));
  const result = render(<>{confirmDialog().renderContent}</>);
  const resultScreen = within(result.container);
  expect(resultScreen.getByTestId('dust-sweep-details')).toBeTruthy();
  expect(
    resultScreen.getByText(ETranslations.swap_review_tx_pending),
  ).toBeTruthy();

  await act(async () =>
    fireEvent.click(resultScreen.getByTestId('dust-sweep-details-done')),
  );

  expect(mockDialogClose).toHaveBeenCalledTimes(1);
  expect(mockAgain).not.toHaveBeenCalled();
  expect(execute).toHaveBeenCalledTimes(1);
  expect(flowRoutes()?.map((route) => route.name)).toEqual([
    'Selection',
    'Execution',
  ]);
});

it('bubbles completed Back through a modal whose owning Dust route is at index zero', async () => {
  execute.mockImplementation(completeItem);
  mountFlow(true);
  await act(async () => fireEvent.click(activeButton('Convert twice')));
  expect(ref.getRootState().routes[1].state?.index).toBe(0);
  fireEvent.click(activeButton('Local back'));
  expect(ref.getCurrentRoute()?.name).toBe(ETabHomeRoutes.TabHome);
  expect(mockProviderUnmounts).toBe(1);
  expect(mockDialog).not.toHaveBeenCalled();
});

it('returns completed mobile Done to token selection in the same session', async () => {
  mockNative = true;
  mockActualResults = true;
  execute.mockImplementation(completeItem);
  mountFlow();
  await act(async () => fireEvent.click(activeTestId('dust-sweep-action')));
  expect(activeTestId('dust-sweep-action').textContent).toBe(
    ETranslations.global_done,
  );
  await act(async () => fireEvent.click(activeTestId('dust-sweep-action')));
  expect(mockAgain).toHaveBeenCalledTimes(1);
  expect(flowRoutes()?.map((route) => route.name)).toEqual(['Selection']);
  expect(ref.getCurrentRoute()?.name).toBe('Selection');
  expect(mockProviderUnmounts).toBe(0);
});

it('waits for the completed live sheet to close before resetting and popping Execution', async () => {
  mockNative = true;
  mockActualResults = true;
  execute.mockImplementation(completeItem);
  mountFlow();
  await act(async () => fireEvent.click(activeTestId('dust-sweep-action')));
  const closing = deferred<void>();
  mockDialogClose.mockImplementationOnce(() => closing.promise);
  const done = activeTestId('dust-sweep-action');
  await act(async () => {
    fireEvent.click(done);
    fireEvent.click(done);
  });
  expect(mockAgain).not.toHaveBeenCalled();
  expect(ref.getCurrentRoute()?.name).toBe('Execution');
  expect(mockDialogClose).toHaveBeenCalledTimes(1);
  await act(async () => closing.resolve());
  expect(mockAgain).toHaveBeenCalledTimes(1);
  expect(ref.getCurrentRoute()?.name).toBe('Selection');
  expect(mockProviderUnmounts).toBe(0);
});

it('does not replace the closing result sheet when Execution blurs and refocuses', async () => {
  mockNative = true;
  mockActualResults = true;
  execute.mockImplementation(completeItem);
  mountFlow();
  await act(async () => fireEvent.click(activeTestId('dust-sweep-action')));
  const closing = deferred<void>();
  mockDialogClose.mockImplementationOnce(() => closing.promise);
  await act(async () => fireEvent.click(activeTestId('dust-sweep-action')));
  const sheetsBefore = liveSheetCalls().length;
  await act(async () => ref.navigate('Other'));
  await act(async () => ref.goBack());
  expect(liveSheetCalls()).toHaveLength(sheetsBefore);
  expect(mockAgain).not.toHaveBeenCalled();
  await act(async () => closing.resolve());
  expect(mockAgain).toHaveBeenCalledTimes(1);
  expect(ref.getCurrentRoute()?.name).toBe('Selection');
});

it('bubbles selection Back through the first modal screen without starting execution', () => {
  mountFlow(true);
  fireEvent.click(activeButton('Local back'));
  expect(ref.getCurrentRoute()?.name).toBe(ETabHomeRoutes.TabHome);
  expect(mockProviderUnmounts).toBe(1);
  expect(execute).not.toHaveBeenCalled();
  expect(mockDialog).not.toHaveBeenCalled();
});

it('allows Cancel, waits for signing on Leave, then exits the whole native modal', async () => {
  mockNative = true;
  const pending = deferred<IResult>();
  execute.mockImplementation(async ({ onBuilding, onSigning }) => {
    onBuilding();
    onSigning();
    return pending.promise;
  });
  mountFlow(true);
  await act(async () => fireEvent.click(activeButton('Convert twice')));
  fireEvent.click(activeButton('Local back'));
  const canceled = confirmDialog();
  expect(canceled.description).toContain(ETranslations.swap_review_tx_pending);
  expect(canceled.onBeforeClose?.()).toBe(true);
  act(() => canceled.onCloseStart?.());
  await act(async () => canceled.onConfirm?.(dialogInstance));
  await act(async () => canceled.onClose?.());
  // The live sheet steps aside for the leave dialog and returns afterwards.
  expect(screen.getByText('running:focused')).toBeTruthy();
  expect(execute.mock.calls[0][0].signal.aborted).toBe(false);
  expect(ref.getCurrentRoute()?.name).toBe('Execution');
  fireEvent.click(activeButton('Local back'));
  expect(otherDialogCalls()).toHaveLength(2);
  const confirmed = confirmDialog();
  let leaving: ReturnType<NonNullable<IDialogShowProps['onConfirm']>>;
  act(() => {
    leaving = confirmed.onConfirm?.(dialogInstance);
  });
  expect(confirmed.onBeforeClose?.()).toBe(false);
  expect(ref.getCurrentRoute()?.name).toBe('Execution');
  expect(mockProviderUnmounts).toBe(0);
  await act(async () => {
    pending.resolve(success);
    await leaving;
  });
  expect(confirmed.onBeforeClose?.()).toBe(true);
  expect(ref.getCurrentRoute()?.name).toBe(ETabHomeRoutes.TabHome);
  expect(mockProviderUnmounts).toBe(1);
});

it('provides a visible parent Back on the initial nested page for native tab entry', () => {
  mockNative = true;
  mockOverlay = false;
  mountFlow();
  fireEvent.click(activeButton('Header back'));
  expect(ref.getCurrentRoute()?.name).toBe(ETabHomeRoutes.TabHome);
  expect(execute).not.toHaveBeenCalled();
});

it('shows the Home tab top bar on the desktop tab route', () => {
  mockOverlay = false;
  mountFlow();
  expect(screen.queryByTestId('tab-page-header')).toBeTruthy();
  expect(screen.queryByTestId('dust-sweep-back')).toBeNull();
});

it.each([
  { native: false, overlay: false, cardBg: 'transparent' },
  { native: false, overlay: true, cardBg: null },
  { native: true, overlay: false, cardBg: null },
])(
  'only clears the nested card background on the web tab route (native: $native, overlay: $overlay)',
  ({ native, overlay, cardBg }) => {
    mockNative = native;
    mockOverlay = overlay;
    mountFlow();
    expect(
      screen
        .getByTestId('dust-sweep-page')
        .closest('[data-stack-card]')
        ?.getAttribute('data-card-bg'),
    ).toBe(cardBg);
  },
);

it('keeps a back control in a desktop-width modal without the Home tab top bar', () => {
  mountFlow();
  expect(screen.queryByTestId('tab-page-header')).toBeNull();
  fireEvent.click(screen.getByTestId('dust-sweep-back'));
  expect(ref.getCurrentRoute()?.name).toBe(ETabHomeRoutes.TabHome);
});

it.each([false, true])(
  'closes obsolete dialogs and ignores their callbacks after Again starts a new session (native: %s)',
  async (native) => {
    mockDesktop = false;
    mockNative = native;
    const first = deferred<IResult>();
    const second = deferred<IResult>();
    execute.mockImplementationOnce(
      async ({ onBuilding, onSigning, onBroadcast }) => {
        onBuilding();
        onSigning();
        onBroadcast('first');
        return first.promise;
      },
    );
    execute.mockImplementationOnce(
      async ({ onBuilding, onSigning, onBroadcast }) => {
        onBuilding();
        onSigning();
        onBroadcast('second');
        return second.promise;
      },
    );
    mountFlow();
    await act(async () => fireEvent.click(activeButton('Convert twice')));
    fireEvent.click(activeButton('Local back'));
    const oldLeave = confirmDialog();
    const leaveClosing = deferred<void>();
    mockDialogClose.mockImplementationOnce(() => leaveClosing.promise);
    // The live sheet already closed for the leave dialog; completion now closes
    // the leave dialog itself.
    const closesBefore = mockDialogClose.mock.calls.length;
    await act(async () => first.resolve(success));
    expect(mockDialogClose.mock.calls.length - closesBefore).toBe(1);
    expect(otherDialogCalls()).toHaveLength(1);
    await act(async () => oldLeave.onConfirm?.(dialogInstance));
    await act(async () => leaveClosing.resolve());
    // The completed sweep comes back in the live sheet; no other dialog opens.
    expect(screen.getByText('completed:focused')).toBeTruthy();
    expect(otherDialogCalls()).toHaveLength(1);
    fireEvent.click(activeButton('Again'));
    expect(ref.getCurrentRoute()?.name).toBe('Selection');
    fireEvent.click(activeButton('Convert twice'));
    await act(async () => oldLeave.onConfirm?.(dialogInstance));
    expect(execute).toHaveBeenCalledTimes(2);
    expect(execute.mock.calls[1][0].signal.aborted).toBe(false);
    expect(screen.getByText('running:focused')).toBeTruthy();
    await act(async () => second.resolve(success));
    expect(ref.getCurrentRoute()?.name).toBe(
      native ? 'Execution' : 'Selection',
    );
    expect(screen.getByText('completed:focused')).toBeTruthy();
    expect(otherDialogCalls()).toHaveLength(1);
  },
);
