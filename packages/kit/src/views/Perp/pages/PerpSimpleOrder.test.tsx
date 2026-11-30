/** @jest-environment jsdom */

import type { ComponentType, PropsWithChildren, ReactNode } from 'react';
import {
  createContext,
  isValidElement,
  useContext,
  useRef,
  useSyncExternalStore,
} from 'react';

import {
  BaseNavigationContainer,
  NavigationContext,
  NavigationRouteContext,
  type ParamListBase,
  type StackActionHelpers,
  StackActions,
  type StackNavigationState,
  StackRouter,
  type StackRouterOptions,
  createNavigationContainerRef,
  createNavigatorFactory,
  useNavigationBuilder,
} from '@react-navigation/core';
import { act, fireEvent, render, renderHook } from '@testing-library/react';
import BigNumber from 'bignumber.js';
import { atom, createStore, useAtom, useAtomValue } from 'jotai';
import { createIntl } from 'react-intl';

import type { ISegmentSliderProps } from '@onekeyhq/components/src/composite/SegmentSlider/DefaultSegmentSlider';
import type { IPageHeaderProps } from '@onekeyhq/components/src/layouts/Page/PageHeader';
import type { IPerpsSimplePendingLeverage } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms';
import type { IBackgroundApi } from '@onekeyhq/kit-bg/src/apis/IBackgroundApi';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { toPlainErrorObject } from '@onekeyhq/shared/src/errors/utils/errorUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import type { IAggressiveLimitPriceWarning } from '../utils/aggressiveLimitPrice';
import type {
  StackNavigationEventMap,
  StackNavigationOptions,
  StackNavigatorProps,
} from '@react-navigation/stack';

const sourcePage: { hostKey: string; ownerKey?: string } = {
  hostKey: 'modal-host',
};
const route = {
  key: 'simple-order-route',
  name: 'MobilePerpSimpleOrder',
  params: {
    coin: 'BTC',
    side: 'long',
    addPositionAccountAddress: undefined as string | undefined,
  },
};
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    perp: {
      common: { perpTradingModeSwitch: jest.fn() },
      hyperliquid: {
        orderOpen: jest.fn(),
        updateLeverage: jest.fn(),
        apiRequestFailure: jest.fn(),
      },
    },
  },
}));

const sdkOrder = jest.fn();
const sdkUpdateLeverage = jest.fn();
const exchangeUpdateLeverage = jest.fn();
const orderOpen = jest.fn();
const submitOrder = jest.fn().mockResolvedValue(undefined);
const showDepositWithdrawModal = jest.fn();
const selectedWalletIdAtom = atom('wallet-a');
const accountA = '0x1111111111111111111111111111111111111111';
let activeAddress: string | undefined = accountA;
let sliderProps: {
  disabled: boolean;
  onSlideStart: () => void;
  onSlideCancel: () => void;
  onChange: (value: number) => void;
};
let inputAmount = '100';
let draftSource: 'manual' | 'percent' = 'manual';
let draftSizePercent = 50;
let draftInputUnit: 'usd' | 'margin' | 'token' = 'usd';
const setDraft = jest.fn();
const warnInputLimit = jest.fn();
const animateInputLimit = jest.fn((value: number) => value);
let pressAmountKey: (key: string) => boolean | void;
const showOrderConfirmDialog = jest.fn(
  (_options: { onConfirmSuccess?: () => void }) => ({ close: jest.fn() }),
);
const getWarning = jest.fn<
  IAggressiveLimitPriceWarning | undefined,
  unknown[]
>();
let focused = true;
const setOptions = jest.fn<void, [IPageHeaderProps]>();
const stableIntl = {
  formatMessage: ({ id }: { id: string }, values?: { amount?: string }) =>
    values?.amount ? `${id} ${values.amount}` : id,
};
const setPerpsSettings = jest.fn();
const setTradingPreferences = jest.fn();
let midPrice = '50000';
let maxTradeSize = '1';
let shortMaxTradeSize: string | undefined;
let markPx: string | undefined;
let contextMark = '50000';
let exchangeLeverage = 10;
let exchangeMode: 'cross' | 'isolated' = 'cross';
let selectedLeverage = 2;
let marginMode: 'noCross' | 'strictIsolated' | undefined;
let isWide = false;
let mobileMode: 'pro' | 'simple' = 'simple';
const testStore = createStore();
const pendingLeverageAtom = atom<
  Partial<Record<string, IPerpsSimplePendingLeverage>>
>({});
let isAgentReady = true;
let quoteFresh = true;
let dialogContent: ReactNode;
const closeSettings = jest.fn();
const closeOrderType = jest.fn();
const getActiveAssetDataByCoin = jest.fn();
const getMarketOrderReferencePrice = jest.fn<
  Promise<string | undefined>,
  [string]
>();
const updateLeverage = jest.fn().mockResolvedValue(undefined);
function buildAssetData() {
  return {
    coin: 'BTC',
    accountAddress: accountA,
    leverage: { value: exchangeLeverage, type: exchangeMode },
    markPx: markPx ?? midPrice,
    maxTradeSzs: [maxTradeSize, shortMaxTradeSize ?? maxTradeSize],
  };
}
const publishedFrameAtom = atom<ReturnType<typeof buildAssetData> | undefined>(
  undefined,
);

const DialogCloseContext = createContext<() => void>(closeSettings);
const showDialog = jest.fn(
  ({
    renderContent,
    onCloseStart,
    onClose,
  }: {
    renderContent: ReactNode;
    onCloseStart?: () => void;
    onClose?: () => void;
  }) => {
    const closed = atom(false);
    const instance = {
      close: () => {
        if (testStore.get(closed)) return;
        onCloseStart?.();
        testStore.set(closed, true);
        closeSettings();
        onClose?.();
      },
    };
    function DialogContent() {
      const dismissed = useAtomValue(closed, { store: testStore });
      return dismissed ? null : (
        <DialogCloseContext.Provider value={instance.close}>
          <button type="button" onClick={instance.close}>
            Dismiss dialog
          </button>
          {renderContent}
        </DialogCloseContext.Provider>
      );
    }
    dialogContent = <DialogContent />;
    return instance;
  },
);
const showOrderType = jest.fn(
  ({
    onConfirm,
  }: {
    onConfirm: (value: { type: 'limit'; price: string }) => void;
  }) => {
    onConfirm({ type: 'limit', price: '52000' });
    return { close: closeOrderType };
  },
);
const priceListeners = new Set<() => void>();
const subscribePrice = (listener: () => void) => {
  priceListeners.add(listener);
  return () => {
    priceListeners.delete(listener);
  };
};
const getPrice = () => midPrice;
const PerpsContext = createContext(false);
function PerpsMirror({ children }: PropsWithChildren) {
  return <PerpsContext.Provider value>{children}</PerpsContext.Provider>;
}
const navigationEvents = new EventTarget();
function tryGoBack() {
  return navigationEvents.dispatchEvent(
    new Event('beforeRemove', { cancelable: true }),
  );
}
function startRouteTransition(closing: boolean) {
  navigationEvents.dispatchEvent(
    Object.assign(new Event('transitionStart'), { data: { closing } }),
  );
}
const navigation = {
  setOptions,
  addListener: (type: string, listener: EventListener) => {
    navigationEvents.addEventListener(type, listener);
    return () => navigationEvents.removeEventListener(type, listener);
  },
  isFocused: () => focused,
  getState: () => ({ index: 0, routes: [route] }),
  replace: jest.fn(),
  popStack: jest.fn(),
};

function TestStack(
  props: Pick<StackNavigatorProps, 'children' | 'screenListeners'>,
) {
  const { descriptors, NavigationContent, state } = useNavigationBuilder<
    StackNavigationState<ParamListBase>,
    StackRouterOptions,
    StackActionHelpers<ParamListBase>,
    StackNavigationOptions,
    StackNavigationEventMap
  >(StackRouter, props);
  return (
    <NavigationContent>
      {descriptors[state.routes[state.index].key].render()}
    </NavigationContent>
  );
}
const { Screen: TestScreen } = createNavigatorFactory(TestStack)() as {
  Screen: ComponentType<{
    name: string;
    component: ComponentType;
    initialParams?: typeof route.params;
  }>;
};
let skipOrderConfirm = false;
let perpConfigCommon = { disablePerpActionPerp: false, ipDisablePerp: false };
const instrument = {
  mode: 'perp',
  coin: 'BTC',
  assetId: 0,
  universe: { szDecimals: 5 },
};
const switchTradeInstrument = jest.fn(async () => true);
const actions = {
  current: {
    submitOrder,
    updateLeverage,
    switchTradeInstrument,
    refreshAllPerpsData: jest.fn(),
  },
};

const Box = ({
  children,
  testID,
  onPress,
  disabled,
  variant,
}: PropsWithChildren<{
  testID?: string;
  onPress?: () => void;
  disabled?: boolean;
  variant?: string;
}>) =>
  onPress || disabled !== undefined ? (
    <button
      type="button"
      data-testid={testID}
      onClick={onPress}
      disabled={disabled}
      data-variant={variant}
    >
      {children}
    </button>
  ) : (
    <div data-testid={testID}>{children}</div>
  );
const Mirror = ({ children }: PropsWithChildren) => children;
const Empty = () => null;

function positionsAtom() {
  return jest
    .requireActual<
      typeof import('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms')
    >('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms')
    .perpsActivePositionAtom();
}

// Keep the actual screen and its submit branches; isolate UI and account services.
const mocks = {
  '@onekeyhq/shared/src/locale/appLocale': {
    appLocale: {
      intl: createIntl({ locale: 'en', onError: () => {} }),
      onLocaleChange: () => () => {},
      getLocale: () => 'en',
    },
  },
  '@nktkas/hyperliquid': {
    HttpTransport: jest.fn(),
    ExchangeClient: jest.fn(() => ({
      order: sdkOrder,
      updateLeverage: sdkUpdateLeverage,
    })),
  },
  '@onekeyhq/kit-bg/src/services/ServiceHyperLiquid/hyperLiquidApiClients': {
    hyperLiquidApiClients: {},
  },
  '../../../../../components/src/hooks/useStyle': {
    useTheme: () => ({
      neutral3: { val: '#eee' },
      bgApp: { val: '#fff' },
      bg: { val: '#fff' },
      borderActive: { val: '#333' },
      textSubdued: { val: '#777' },
      text: { val: '#000' },
    }),
  },
  '../../../../../components/src/hocs': { useIsOverlayPage: () => false },
  '../../../../../components/src/hooks': {
    useTheme: () => ({ text: { val: 'black' } }),
  },
  '../../../../../components/src/primitives/Button/GlassHeaderContext': {
    toNoGlassHeaderItems: () => undefined,
    wrapHeaderRenderInGlass: (callback: unknown) => callback,
  },
  '../../../../../components/src/layouts/Navigation/Header/HeaderSearchBar': {
    __esModule: true,
    default: Empty,
  },
  'react-native-reanimated': {
    __esModule: true,
    default: { View: Box },
    useSharedValue: (value: number) => useRef({ value }).current,
    useAnimatedStyle: (callback: () => unknown) => callback(),
    cancelAnimation: jest.fn(),
    withTiming: animateInputLimit,
    withSequence: (...values: number[]) => values.at(-1),
  },
  'react-native': {
    useWindowDimensions: () => ({ width: 390, height: 844 }),
  },
  '@onekeyfe/react-native-native-overlay': {
    useOverlayPageScope: () => sourcePage,
    OverlayPageHostScope: Mirror,
    OverlayPageOwnerScope: Mirror,
  },
  '@react-navigation/native': {
    useRoute: () => useContext(NavigationRouteContext) ?? route,
    useNavigation: () => useContext(NavigationContext) ?? navigation,
    useIsFocused: () => useContext(NavigationContext)?.isFocused() ?? focused,
  },
  '@onekeyhq/components': {
    SegmentSlider: (props: typeof sliderProps & ISegmentSliderProps) => {
      sliderProps = props;
      const { DottedSlider } = jest.requireActual<
        typeof import('../../../../../components/src/composite/SegmentSlider/DottedSlider')
      >('../../../../../components/src/composite/SegmentSlider/DottedSlider');
      return <DottedSlider {...props} />;
    },
    Badge: Box,
    Checkbox: Empty,
    DashText: Box,
    NumberSizeableText: Box,
    Dialog: { show: showDialog },
    useDialogInstance: () => ({ close: useContext(DialogCloseContext) }),
    Page: Object.assign(Box, {
      Header: (props: IPageHeaderProps) => {
        const { PageHeader } = jest.requireActual<
          typeof import('../../../../../components/src/layouts/Page/PageHeader')
        >('../../../../../components/src/layouts/Page/PageHeader');
        return <PageHeader {...props} />;
      },
      Body: Box,
      Footer: Box,
    }),
    Button: Box,
    Icon: Empty,
    SizableText: Box,
    Switch: Box,
    XStack: Box,
    YStack: Box,
    Toast: { error: jest.fn(), success: jest.fn() },
    Haptics: { warning: warnInputLimit },
    useMedia: () => ({ gtMd: isWide }),
    useTheme: () => ({
      bgSubdued: { val: 'white' },
      bgApp: { val: 'black' },
      bgAccent: { val: 'green' },
      bgCriticalStrong: { val: 'red' },
    }),
  },
  'react-intl': {
    useIntl: () => stableIntl,
  },
  '@onekeyhq/shared/src/platformEnv': {
    __esModule: true,
    default: { isNative: false, isWeb: true },
  },
  '@onekeyhq/shared/src/keyboard': { dismissKeyboardWithDelay: jest.fn() },
  '@onekeyhq/kit/src/hooks/useAppNavigation': {
    __esModule: true,
    default: () => navigation,
  },
  '@onekeyhq/kit/src/hooks/useThemeVariant': { useThemeVariant: () => 'light' },
  '@onekeyhq/kit/src/hooks/usePromiseResult': {
    usePromiseResult: () => ({ result: undefined }),
  },
  '@onekeyhq/kit/src/background/instance/backgroundApiProxy': {
    __esModule: true,
    default: {
      simpleDb: { perp: { getExpectMaxBuilderFee: async () => 0 } },
      serviceHyperliquid: {
        getActiveAssetDataByCoin,
        getMarketOrderReferencePrice,
      },
      serviceHyperliquidExchange: {
        orderOpen,
        updateLeverage: exchangeUpdateLeverage,
      },
      serviceHyperliquidSubscription: {
        getSubscriptionsHandlerDisabledCount: async () => 0,
      },
    },
  },
  '@onekeyhq/kit/src/states/jotai/utils/jotaiContextStore': {
    jotaiContextStore: { getStore: () => testStore },
  },
  '../hooks': {
    useOrderConfirm: () => ({ isSubmitting: false }),
    useTradingCalculationsForSide: () => ({
      computedSizeForSide: new BigNumber(1),
      orderValue: new BigNumber(1),
    }),
  },
  '../hooks/useActiveTradeDisplay': {
    useActiveTradeDisplay: () => ({ baseName: 'BTC' }),
  },
  '../hooks/useOrderPrice': {
    useOrderPrice: () => ({ price: new BigNumber(midPrice) }),
  },
  '../utils/perpsMarketDataFreshness': {
    isPerpsOrderFormDataOfInstrument: async () => true,
  },
  '@onekeyhq/kit/src/states/jotai/contexts/accountSelector/atoms': {
    useActiveAccount: () => {
      const selectedWalletId = useAtomValue(selectedWalletIdAtom, {
        store: testStore,
      });
      return {
        activeAccount: { ready: true, account: { id: selectedWalletId } },
      };
    },
  },
  '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid': {
    useTradingFormAtom: () => [{}],

    useActiveTradeInstrumentAtom: () => [instrument],
    useHyperliquidActions: () => actions,
    useTradingLoadingAtom: () => [false],
  },
  '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms': {
    perpsSimplePendingLeverageAtom: () => pendingLeverageAtom,
    usePerpsSimplePendingLeverageAtom: () =>
      useAtom(pendingLeverageAtom, { store: testStore }),
    usePerpsSimpleDraftAtom: () => [
      {
        scope: `${accountA}:BTC`,
        side: route.params.side,
        source: draftSource,
        sizePercent: draftSizePercent,
        inputAmount,
        inputUnit: draftInputUnit,
      },
      setDraft,
    ],
  },
  '@onekeyhq/shared/src/utils/appVisibility': {
    getCurrentVisibilityState: () => true,
    onVisibilityStateChange: () => () => undefined,
  },
  '@onekeyhq/shared/src/errors/utils/errorToastUtils': {
    __esModule: true,
    default: { toastIfError: jest.fn() },
  },
  '@onekeyhq/kit-bg/src/states/jotai/atoms': {
    perpsActiveAssetAtom: { get: async () => instrument },
    perpsActiveAssetCtxAtom: { get: async () => undefined },
    perpsActiveAssetDataAtom: {
      atom: () => atom(testStore.get(publishedFrameAtom) ?? buildAssetData()),
      get: async () => testStore.get(publishedFrameAtom) ?? buildAssetData(),
    },
    perpsActiveAccountStatusAtom: {
      get: async () => ({ canTrade: true, details: { agentOk: true } }),
    },
    perpsCommonConfigPersistAtom: { get: async () => ({ perpConfigCommon }) },
    perpsActiveAccountAtom: {
      get: async () => ({ accountAddress: activeAddress }),
    },
    EJotaiContextStoreNames: { perps: 'perps' },
    appIsLocked: { get: async () => false },
    useAppIsLockedAtom: () => [false],
    perpsCustomSettingsAtom: {
      ready: async () => undefined,
      get: async () => ({ mobileTradingMode: mobileMode }),
    },
    usePerpsCommonConfigPersistAtom: () => [{ perpConfigCommon }],
    usePerpsActiveAccountStatusAtom: () => [{}],
    usePerpsActiveAccountEnableTradingModeAtom: () => [{}],
    usePerpsActiveAccountIsAgentReadyAtom: () => [{ isAgentReady }],
    usePerpsAccountLoadingInfoAtom: () => [{ selectAccountLoading: false }],
    usePerpsActiveAccountAtom: () => [
      { accountId: 'wallet-a', accountAddress: activeAddress },
    ],
    usePerpsActiveAccountSummaryAtom: () => [{ accountAddress: accountA }],
    usePerpsActiveAssetAtom: () => [
      {
        coin: 'BTC',
        assetId: 0,
        universe: { szDecimals: 5, maxLeverage: 50, marginMode },
      },
    ],
    usePerpsActiveAssetCtxAtom: () => [
      { coin: 'BTC', ctx: { markPrice: contextMark, prevDayPrice: '50000' } },
    ],
    usePerpsActiveAssetDataAtom: () => [
      useAtomValue(publishedFrameAtom, { store: testStore }) ??
        buildAssetData(),
    ],
    usePerpsCustomSettingsAtom: () => [
      { skipOrderConfirm, mobileTradingMode: mobileMode },
      setPerpsSettings,
    ],
    usePerpsTradingPreferencesAtom: () => [{}, setTradingPreferences],
  },
  '@onekeyhq/kit/src/views/Send/components/SendAutoSizeAmountInput': {
    SendAutoSizeAmountInput: ({
      value,
      testID,
    }: {
      value: string;
      testID: string;
    }) => <span data-testid={testID}>{value}</span>,
  },
  '../components/PerpActionButton': { PerpActionButton: Box },
  '../components/PerpsNativeAmountKeypad': {
    PerpsNativeAmountKeypad: ({
      onKeyPress,
    }: {
      onKeyPress: (key: string) => boolean | void;
    }) => {
      pressAmountKey = onKeyPress;
      return (
        <button type="button" onClick={() => onKeyPress('backspace')}>
          Backspace
        </button>
      );
    },
  },
  '../components/Simple/PerpsMobileMode': {
    useSimpleScope: () => `${activeAddress ?? ''}:BTC`,
  },
  '../components/Simple/LeverageRuler': {
    LeverageRuler: ({ onChange }: { onChange: (value: number) => void }) => (
      <button type="button" onClick={() => onChange(selectedLeverage)}>
        Change leverage
      </button>
    ),
  },
  '../components/Simple/SimpleMarketHeader': {
    SimpleMarketHeader: ({ price }: { price: string }) => (
      <output data-testid="order-header-price">{price}</output>
    ),
  },
  '../components/Simple/SimpleOrderTypeDialog': {
    showSimpleOrderTypeDialog: showOrderType,
  },
  '../components/Simple/SimpleValue': {
    SimpleValue: (props: { value: string; label: string }) => (
      <div aria-label={props.label}>
        <Box {...props}>{props.value}</Box>
      </div>
    ),
  },
  '../components/TradingPanel/modals/EnableTradingStepsDialog': {
    showEnableTradingStepsDialog: jest.fn(),
  },
  '../hooks/useEnableTradingWithDepositFallback': {
    useConfirmHyperliquidTerms: () => jest.fn(),
    useRequestEnableTradingWithDepositFallback: () => jest.fn(),
  },
  '../components/TradingPanel/modals/OrderConfirmModal': {
    showOrderConfirmDialog,
  },
  '../hooks/useAggressiveLimitPriceWarning': {
    useGetAggressiveLimitPriceWarning: () => getWarning,
  },
  '../hooks/usePerpsAccountScopedActivePositions': {
    usePerpsAccountScopedPositionsState: () =>
      useAtomValue(positionsAtom(), { store: testStore }),
  },
  '../hooks/usePerpsCrossAvailableAfterMaintenance': {
    usePerpsCrossAvailableAfterMaintenance: () => new BigNumber('1000'),
  },
  '../hooks/usePerpsMarketDataFreshness': {
    getCurrentPerpsMarketDataFreshness: () => ({ isReady: quoteFresh }),
  },
  '../hooks/useShowDepositWithdrawModal': {
    useShowDepositWithdrawModal: () => ({
      showDepositWithdrawModal,
      isDepositDisabled: false,
    }),
  },
  '../hooks/useTradingPrice': {
    useTradingPrice: () => {
      const hasProvider = useContext(PerpsContext);
      const price = useSyncExternalStore(subscribePrice, getPrice);
      if (!hasProvider)
        throw new OneKeyLocalError(
          'Missing Perps context in navigation header',
        );
      return { midPrice: price, midPriceBN: new BigNumber(price) };
    },
  },
  '../PerpsAccountSelectorProviderMirror': {
    PerpsAccountSelectorProviderMirror: Mirror,
  },
  '../PerpsProviderMirror': { PerpsProviderMirror: PerpsMirror },
};
Object.entries(mocks).forEach(([name, exports]) => {
  jest.doMock(name, () => {
    if (
      name === '../components/TradingPanel/modals/OrderConfirmModal' ||
      name === '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms'
    ) {
      return {
        ...jest.requireActual<Record<string, unknown>>(name),
        ...exports,
      };
    }
    return exports;
  });
});
const { default: PerpSimpleOrder } =
  jest.requireActual<typeof import('./PerpSimpleOrder')>('./PerpSimpleOrder');

beforeEach(() => {
  activeAddress = accountA;
  testStore.set(selectedWalletIdAtom, 'wallet-a');
  testStore.set(positionsAtom(), {
    accountAddress: activeAddress,
    activePositions: [],
  });
  route.params.addPositionAccountAddress = undefined;
  jest.clearAllMocks();
  getMarketOrderReferencePrice.mockImplementation(async () => midPrice);
  midPrice = '50000';
  maxTradeSize = '1';
  shortMaxTradeSize = undefined;
  exchangeLeverage = 10;
  exchangeMode = 'cross';
  selectedLeverage = 2;
  marginMode = undefined;
  isAgentReady = true;
  isWide = false;
  mobileMode = 'simple';
  testStore.set(pendingLeverageAtom, {});
  testStore.set(publishedFrameAtom, undefined);
  markPx = undefined;
  contextMark = '50000';
  quoteFresh = true;
  skipOrderConfirm = false;
  perpConfigCommon = { disablePerpActionPerp: false, ipDisablePerp: false };
  inputAmount = '100';
  draftSource = 'manual';
  draftSizePercent = 50;
  draftInputUnit = 'usd';
  mocks['@onekeyhq/shared/src/platformEnv'].default.isNative = false;
  route.params.side = 'long';
  focused = true;
  instrument.coin = 'BTC';
  sourcePage.ownerKey = undefined;
  getWarning.mockReturnValue(undefined);
});

it.each(['long', 'short'])(
  'uses a primary deposit action when %s exceeds available margin',
  (side) => {
    route.params.side = side;
    inputAmount = '555555555555';
    const { getByTestId } = render(<PerpSimpleOrder />);
    const button = getByTestId('perps-simple-validation');

    expect(button.getAttribute('data-variant')).toBe('primary');
    expect(button.textContent).toBe(
      'perp_simple_insufficient_margin_top_up__action',
    );
    fireEvent.click(button);
    expect(showDepositWithdrawModal).toHaveBeenCalledWith('deposit');
    expect(submitOrder).not.toHaveBeenCalled();
    expect(showOrderConfirmDialog).not.toHaveBeenCalled();
  },
);

function tapPercentage(view: ReturnType<typeof render>, percent: number) {
  const slider = view.getByRole('slider');
  const track = slider.firstElementChild as HTMLElement;
  jest
    .spyOn(track, 'getBoundingClientRect')
    .mockReturnValue({ width: 100, left: 0 } as DOMRect);
  setDraft.mockImplementationOnce(
    (next: { source: 'percent'; sizePercent: number }) => {
      draftSource = next.source;
      draftSizePercent = next.sizePercent;
    },
  );
  fireEvent(
    slider,
    new MouseEvent('pointerdown', { bubbles: true, clientX: percent }),
  );
  fireEvent(
    slider,
    new MouseEvent('pointerup', { bubbles: true, clientX: percent }),
  );
  view.rerender(<PerpSimpleOrder />);
}

it('names the amount slider and announces its selected percentage', () => {
  const view = render(<PerpSimpleOrder />);
  tapPercentage(view, 75);
  const slider = view.getByRole('slider', {
    name: ETranslations.content__amount,
  });
  expect(slider.getAttribute('aria-valuetext')).toBe('75%');
});

it('offers a deposit for a nonzero percentage only when directional capacity is zero', () => {
  maxTradeSize = '0';
  shortMaxTradeSize = '1';
  inputAmount = '';
  const view = render(<PerpSimpleOrder />);
  const depositLabel =
    ETranslations.perp_simple_insufficient_margin_top_up__action;
  tapPercentage(view, 50);
  fireEvent.click(view.getByRole('button', { name: depositLabel }));
  expect(showDepositWithdrawModal).toHaveBeenCalledWith('deposit');
  tapPercentage(view, 0);
  expect(view.queryByRole('button', { name: depositLabel })).toBeNull();
  expect(view.getByTestId('perps-simple-submit').hasAttribute('disabled')).toBe(
    true,
  );
  maxTradeSize = '0.000001';
  view.rerender(<PerpSimpleOrder />);
  tapPercentage(view, 50);
  expect(view.queryByRole('button', { name: depositLabel })).toBeNull();
  expect(view.getByTestId('perps-simple-submit').hasAttribute('disabled')).toBe(
    true,
  );
});

it('clears a manual $100 amount when the user taps zero percent', () => {
  const view = render(<PerpSimpleOrder />);
  expect(view.getByText('100')).toBeTruthy();
  tapPercentage(view, 0);
  expect(view.queryByText('100')).toBeNull();
  expect(view.getByTestId('perps-simple-submit').hasAttribute('disabled')).toBe(
    true,
  );
});

it('opens confirmation without fee data and keeps the order route owner', () => {
  const { getByTestId } = render(<PerpSimpleOrder />);
  fireEvent.click(getByTestId('perps-simple-submit'));

  expect(showOrderConfirmDialog).toHaveBeenCalledWith(
    expect.objectContaining({
      sourcePage: { hostKey: 'modal-host', ownerKey: 'simple-order-route' },
      tradingUiMode: 'simple',
      formData: expect.objectContaining({ type: 'market' }),
    }),
  );
  expect(submitOrder).not.toHaveBeenCalled();
});

it('keeps aggressive warnings on the order route when confirmation is skipped', () => {
  skipOrderConfirm = true;
  sourcePage.ownerKey = 'previous-market-page';
  const warning: IAggressiveLimitPriceWarning = {
    side: 'long',
    referencePrice: '50000',
    deviationPercent: 4,
  };
  getWarning.mockReturnValue(warning);
  const { getByTestId } = render(<PerpSimpleOrder />);
  fireEvent.click(getByTestId('perps-simple-order-type'));
  fireEvent.click(getByTestId('perps-simple-submit'));

  expect(showOrderConfirmDialog).toHaveBeenCalledWith(
    expect.objectContaining({
      sourcePage: { hostKey: 'modal-host', ownerKey: 'simple-order-route' },
      tradingUiMode: 'simple',
      aggressiveLimitPriceWarning: warning,
      formData: expect.objectContaining({ type: 'limit', price: '52000' }),
    }),
  );
  expect(submitOrder).not.toHaveBeenCalled();
});

it.each(['ticket', 'parent', 'none'] as const)(
  'uses the nested stack state after a parent pop with a veto from %s',
  async (veto) => {
    skipOrderConfirm = true;
    const quote = Promise.withResolvers<string>();
    getMarketOrderReferencePrice.mockReturnValueOnce(quote.promise);
    const nav = createNavigationContainerRef<ParamListBase>();
    const removalChecks: string[] = [];
    const blur = jest.fn();
    let ticketIsFocused!: () => boolean;
    function PerpStack() {
      return (
        <TestStack
          screenListeners={({ navigation: ticket }) => ({
            beforeRemove: (event) => {
              ticketIsFocused = ticket.isFocused;
              removalChecks.push('ticket');
              if (veto === 'ticket') event.preventDefault();
            },
            blur,
          })}
        >
          <TestScreen
            name={route.name}
            initialParams={route.params}
            component={PerpSimpleOrder}
          />
        </TestStack>
      );
    }
    const { getByTestId } = render(
      <BaseNavigationContainer
        ref={nav}
        initialState={{
          index: 1,
          routes: [{ name: 'Home' }, { name: 'Perps' }],
        }}
      >
        <TestStack
          screenListeners={{
            beforeRemove: (event) => {
              removalChecks.push('parent');
              if (veto === 'parent') event.preventDefault();
            },
          }}
        >
          <TestScreen name="Home" component={Empty} />
          <TestScreen name="Perps" component={PerpStack} />
        </TestStack>
      </BaseNavigationContainer>,
    );
    fireEvent.click(getByTestId('perps-simple-submit'));
    expect(submitOrder).not.toHaveBeenCalled();
    await act(async () => {
      // Queue the quote continuation before React can deliver the pop's blur.
      quote.resolve('49000');
      await quote.promise;
      nav.dispatch({ ...StackActions.pop(), target: nav.getRootState().key });
      const state = nav.getRootState();
      expect(removalChecks).toEqual(
        veto === 'ticket' ? ['ticket'] : ['ticket', 'parent'],
      );
      expect(state.routes[state.index].name).toBe(
        veto === 'none' ? 'Home' : 'Perps',
      );
      expect(ticketIsFocused()).toBe(veto !== 'none');
      expect(getByTestId('perps-simple-submit')).toBeTruthy();
      expect(blur).not.toHaveBeenCalled();
      await Promise.resolve();
      expect(submitOrder).toHaveBeenCalledTimes(veto === 'none' ? 0 : 1);
    });
    expect(setDraft).toHaveBeenCalledTimes(veto === 'none' ? 0 : 1);
    expect(navigation.replace).toHaveBeenCalledTimes(veto === 'none' ? 0 : 1);
  },
);

it.each([true, false])(
  'checks closing=%s at native transition start before the order route loses focus',
  async (closing) => {
    skipOrderConfirm = true;
    const quote = Promise.withResolvers<string>();
    getMarketOrderReferencePrice.mockReturnValueOnce(quote.promise);
    const { getByTestId } = render(<PerpSimpleOrder />);
    fireEvent.click(getByTestId('perps-simple-submit'));
    startRouteTransition(closing);
    expect(navigation.isFocused()).toBe(true);
    await act(async () => quote.resolve('49000'));
    expect(submitOrder).toHaveBeenCalledTimes(closing ? 0 : 1);
  },
);

it.each([
  ['market', 'resolved'],
  ['limit', 'resolved'],
  ['market', 'rejected'],
] as const)(
  'prevents Back from the first instant of a direct %s dispatch until it is %s',
  async (type, outcome) => {
    skipOrderConfirm = true;
    const dispatch = Promise.withResolvers<void>();
    let acceptedAtDispatch: boolean | undefined;
    let acceptedOnSuccess: boolean | undefined;
    if (outcome === 'resolved') {
      navigation.replace.mockImplementationOnce(() => {
        acceptedOnSuccess = tryGoBack();
      });
    }
    submitOrder.mockImplementationOnce(() => {
      startRouteTransition(true);
      acceptedAtDispatch = tryGoBack();
      return dispatch.promise;
    });
    const { getByTestId } = render(<PerpSimpleOrder />);
    if (type === 'limit')
      fireEvent.click(getByTestId('perps-simple-order-type'));
    await act(async () => fireEvent.click(getByTestId('perps-simple-submit')));
    expect(submitOrder).toHaveBeenCalledTimes(1);
    expect(acceptedAtDispatch).toBe(false);
    expect(tryGoBack()).toBe(false);
    await act(async () => {
      if (outcome === 'rejected')
        dispatch.reject(new OneKeyLocalError('Order rejected'));
      else dispatch.resolve();
    });
    expect(setDraft).toHaveBeenCalledTimes(outcome === 'resolved' ? 1 : 0);
    expect(navigation.replace).toHaveBeenCalledTimes(
      outcome === 'resolved' ? 1 : 0,
    );
    expect(acceptedOnSuccess).toBe(outcome === 'resolved' ? true : undefined);
    expect(tryGoBack()).toBe(true);
  },
);

it.each(['missing quote', 'failed quote', 'disconnect'] as const)(
  'keeps the draft and allows a retry after a %s during direct submission',
  async (condition) => {
    skipOrderConfirm = true;
    getMarketOrderReferencePrice.mockImplementationOnce(async () => {
      if (condition === 'failed quote')
        throw new OneKeyLocalError('Quote unavailable');
      if (condition === 'missing quote') return undefined;
      quoteFresh = false;
      return '49000';
    });
    const { getByTestId } = render(<PerpSimpleOrder />);
    const button = getByTestId('perps-simple-submit');
    await act(async () => fireEvent.click(button));
    expect(submitOrder).not.toHaveBeenCalled();
    expect(setDraft).not.toHaveBeenCalled();
    expect(mocks['@onekeyhq/components'].Toast.error).toHaveBeenCalledTimes(1);
    quoteFresh = true;
    await act(async () => fireEvent.click(button));
    expect(submitOrder).toHaveBeenCalledTimes(1);
  },
);

it.each([
  'unchanged',
  'blur',
  'account switch',
  'coin switch',
  'unmount',
] as const)(
  'checks the pending direct submission after %s and ignores duplicate presses',
  async (change) => {
    skipOrderConfirm = true;
    let finishQuote!: (price: string) => void;
    getMarketOrderReferencePrice.mockReturnValueOnce(
      new Promise((resolve) => {
        finishQuote = resolve;
      }),
    );
    const { getByTestId, rerender, unmount } = render(<PerpSimpleOrder />);
    const button = getByTestId('perps-simple-submit');
    act(() => {
      fireEvent.click(button);
      fireEvent.click(button);
    });
    expect(getMarketOrderReferencePrice).toHaveBeenCalledTimes(1);
    expect(submitOrder).not.toHaveBeenCalled();
    if (change === 'unmount') unmount();
    else if (change !== 'unchanged') {
      if (change === 'blur') focused = false;
      if (change === 'account switch') activeAddress = 'account-b';
      if (change === 'coin switch') instrument.coin = 'ETH';
      await act(async () => rerender(<PerpSimpleOrder />));
      focused = true;
      activeAddress = accountA;
      instrument.coin = 'BTC';
      await act(async () => rerender(<PerpSimpleOrder />));
    }
    await act(async () => finishQuote('49000'));
    expect(submitOrder).toHaveBeenCalledTimes(change === 'unchanged' ? 1 : 0);
  },
);

it('restores the order coin after leaving an in-flight token selection', async () => {
  const { rerender } = render(<PerpSimpleOrder />);
  focused = false;
  instrument.coin = 'ETH';
  await act(async () => rerender(<PerpSimpleOrder />));
  expect(switchTradeInstrument).not.toHaveBeenCalled();

  focused = true;
  await act(async () => rerender(<PerpSimpleOrder />));
  expect(switchTradeInstrument).toHaveBeenCalledTimes(1);
  expect(switchTradeInstrument).toHaveBeenCalledWith({
    mode: 'perp',
    coin: 'BTC',
    restorationSignal: expect.any(AbortSignal),
    subscriptionRecoveryProof: { source: 'simple-market', disabledCount: 0 },
  });
});

it('returns to the market after confirmation without consuming manual refresh', () => {
  const { getByTestId } = render(<PerpSimpleOrder />);
  fireEvent.click(getByTestId('perps-simple-submit'));

  act(() => {
    showOrderConfirmDialog.mock.calls[0][0].onConfirmSuccess?.();
  });

  expect(navigation.replace).toHaveBeenCalled();
  expect(actions.current.refreshAllPerpsData).not.toHaveBeenCalled();
});

it('edits the displayed native amount after a slider selection', () => {
  mocks['@onekeyhq/shared/src/platformEnv'].default.isNative = true;
  draftSource = 'percent';
  const { getByText } = render(<PerpSimpleOrder />);
  expect(getByText('25000.00')).toBeTruthy();
  fireEvent.click(getByText('Backspace'));
  expect(setDraft).toHaveBeenCalledWith(
    expect.objectContaining({ source: 'manual', inputAmount: '25000.0' }),
  );
});

it.each([
  ['usd', '25000.00'],
  ['margin', '2500.00'],
  ['token', '0.5'],
] as const)(
  'accepts native %s keypad input after moving the slider back to zero',
  (unit, selectedAmount) => {
    mocks['@onekeyhq/shared/src/platformEnv'].default.isNative = true;
    draftSource = 'percent';
    draftInputUnit = unit;
    const { getByText, rerender } = render(<PerpSimpleOrder />);
    expect(getByText(selectedAmount)).toBeTruthy();

    draftSizePercent = 0;
    rerender(<PerpSimpleOrder />);
    expect(getByText('0')).toBeTruthy();
    act(() => {
      for (const key of '7.25') expect(pressAmountKey(key)).toBe(true);
    });
    expect(setDraft).toHaveBeenLastCalledWith(
      expect.objectContaining({ source: 'manual', inputAmount: '7.25' }),
    );

    rerender(<PerpSimpleOrder />);
    act(() => {
      for (const key of '.05') expect(pressAmountKey(key)).toBe(true);
    });
    expect(setDraft).toHaveBeenLastCalledWith(
      expect.objectContaining({ source: 'manual', inputAmount: '0.05' }),
    );
    expect(warnInputLimit).not.toHaveBeenCalled();
  },
);

it('retains every key when rapid input arrives before the draft renders', () => {
  mocks['@onekeyhq/shared/src/platformEnv'].default.isNative = true;
  inputAmount = '';
  render(<PerpSimpleOrder />);
  act(() => {
    for (const key of '123456789012') pressAmountKey(key);
  });
  expect(setDraft).toHaveBeenCalledTimes(12);
  expect(setDraft).toHaveBeenLastCalledWith(
    expect.objectContaining({ inputAmount: '123456789012' }),
  );
  expect(warnInputLimit).not.toHaveBeenCalled();
});

it('signals the fiat digit limit without changing the value and allows correction', () => {
  mocks['@onekeyhq/shared/src/platformEnv'].default.isNative = true;
  inputAmount = '123456789012';
  render(<PerpSimpleOrder />);
  act(() => {
    expect(pressAmountKey('3')).toBe(false);
  });
  expect(setDraft).not.toHaveBeenCalled();
  expect(warnInputLimit).toHaveBeenCalledTimes(1);
  expect(animateInputLimit).toHaveBeenCalled();
  act(() => {
    pressAmountKey('backspace');
    pressAmountKey('9');
  });
  expect(setDraft).toHaveBeenLastCalledWith(
    expect.objectContaining({ inputAmount: '123456789019' }),
  );
});

it('signals excess decimal precision and accepts deletion immediately', () => {
  mocks['@onekeyhq/shared/src/platformEnv'].default.isNative = true;
  inputAmount = '1.23';
  render(<PerpSimpleOrder />);
  act(() => {
    pressAmountKey('4');
    pressAmountKey('backspace');
    pressAmountKey('5');
  });
  expect(warnInputLimit).toHaveBeenCalledTimes(1);
  expect(setDraft).toHaveBeenLastCalledWith(
    expect.objectContaining({ inputAmount: '1.25' }),
  );
});

it('keeps navigation options stable through order edits and live quote updates', () => {
  const { rerender } = render(<PerpSimpleOrder />);
  expect(setOptions).toHaveBeenCalledTimes(1);
  const headerTitle = setOptions.mock.calls[0][0].headerTitle;
  if (typeof headerTitle !== 'function')
    throw new OneKeyLocalError('Expected a header renderer');
  const title = render(<>{headerTitle({ children: 'BTC' })}</>);
  expect(title.getByTestId('order-header-price').textContent).toBe('$50,000');
  inputAmount = '200';
  rerender(<PerpSimpleOrder />);
  act(() => {
    midPrice = '51000';
    priceListeners.forEach((listener) => listener());
  });
  expect(setOptions).toHaveBeenCalledTimes(1);
  expect(title.getByTestId('order-header-price').textContent).toBe('$51,000');
});

it.each(['disablePerpActionPerp', 'ipDisablePerp'] as const)(
  'disables both confirmation and direct submission when %s changes',
  (flag) => {
    const { getByTestId, rerender } = render(<PerpSimpleOrder />);
    expect(getByTestId('perps-simple-submit').hasAttribute('disabled')).toBe(
      false,
    );
    perpConfigCommon[flag] = true;
    rerender(<PerpSimpleOrder />);
    expect(getByTestId('perps-simple-submit').hasAttribute('disabled')).toBe(
      true,
    );
    fireEvent.click(getByTestId('perps-simple-submit'));
    skipOrderConfirm = true;
    rerender(<PerpSimpleOrder />);
    fireEvent.click(getByTestId('perps-simple-submit'));
    expect(submitOrder).not.toHaveBeenCalled();
    expect(showOrderConfirmDialog).not.toHaveBeenCalled();
  },
);

it.each(['usd', 'margin', 'token'] as const)(
  'submits the full token lot at 100 percent in %s mode despite fiat display rounding',
  async (unit) => {
    midPrice = '10001';
    maxTradeSize = '0.001';
    draftSource = 'percent';
    draftSizePercent = 100;
    draftInputUnit = unit;
    skipOrderConfirm = true;
    const { getByTestId } = render(<PerpSimpleOrder />);
    await act(async () => fireEvent.click(getByTestId('perps-simple-submit')));
    expect(submitOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        price: '10001',
        formData: expect.objectContaining({ size: '0.001' }),
      }),
    );
  },
);

it('restores the complete manual draft after a cancelled size drag', async () => {
  render(<PerpSimpleOrder />);
  await act(async () => sliderProps.onSlideStart());
  await act(async () => sliderProps.onChange(75));
  expect(setDraft).toHaveBeenLastCalledWith(
    expect.objectContaining({ source: 'percent', sizePercent: 75 }),
  );
  await act(async () => sliderProps.onSlideCancel());
  expect(setDraft).toHaveBeenLastCalledWith(
    expect.objectContaining({
      source: 'manual',
      inputAmount: '100',
      inputUnit: 'usd',
      scope: `${accountA}:BTC`,
    }),
  );
});

it('binds after initial account hydration and blocks subsequent account switches', async () => {
  activeAddress = undefined;
  const { rerender, getByTestId } = render(<PerpSimpleOrder />);
  expect(getByTestId('perps-simple-submit').hasAttribute('disabled')).toBe(
    true,
  );
  activeAddress = accountA;
  await act(async () => rerender(<PerpSimpleOrder />));
  expect(getByTestId('perps-simple-submit').hasAttribute('disabled')).toBe(
    false,
  );
  fireEvent.click(getByTestId('perps-simple-submit'));
  expect(showOrderConfirmDialog).toHaveBeenCalledTimes(1);
  activeAddress = 'account-b';
  await act(async () => rerender(<PerpSimpleOrder />));
  expect(getByTestId('perps-simple-submit').hasAttribute('disabled')).toBe(
    true,
  );
});

it.each(['noCross', 'strictIsolated'] as const)(
  'disables cross for %s assets',
  (restriction) => {
    marginMode = restriction;
    exchangeMode = 'isolated';
    const screen = render(<PerpSimpleOrder />);
    fireEvent.click(screen.getByTestId('perps-simple-leverage'));
    const dialog = render(<>{dialogContent}</>);
    expect(
      dialog
        .getByTestId('perps-simple-margin-mode-cross')
        .hasAttribute('disabled'),
    ).toBe(true);
  },
);

it('accepts a typed limit without mid while keeping the live-data and sizing guards', () => {
  midPrice = '';
  markPx = '50000';
  const screen = render(<PerpSimpleOrder />);
  expect(
    screen.getByTestId('perps-simple-submit').hasAttribute('disabled'),
  ).toBe(true);
  fireEvent.click(screen.getByTestId('perps-simple-order-type'));
  quoteFresh = false;
  fireEvent.click(screen.getByTestId('perps-simple-submit'));
  expect(showOrderConfirmDialog).not.toHaveBeenCalled();
  quoteFresh = true;
  fireEvent.click(screen.getByTestId('perps-simple-submit'));
  expect(showOrderConfirmDialog).toHaveBeenCalledWith(
    expect.objectContaining({
      formData: expect.objectContaining({ type: 'limit', price: '52000' }),
    }),
  );
  markPx = '0';
  screen.rerender(<PerpSimpleOrder />);
  expect(
    screen.getByTestId('perps-simple-submit').hasAttribute('disabled'),
  ).toBe(true);
});

it('blocks order type while instrument and route differ', async () => {
  const screen = render(<PerpSimpleOrder />);
  instrument.coin = 'ETH';
  await act(async () => screen.rerender(<PerpSimpleOrder />));
  fireEvent.click(screen.getByTestId('perps-simple-order-type'));
  expect(showOrderType).not.toHaveBeenCalled();
});

it.each([
  ['usd', '10.09', '$10.10'],
  ['margin', '1', '$1.01'],
  ['token', '0.00012', '0.00013 BTC'],
] as const)('shows the first actionable %s amount', (unit, amount, minimum) => {
  midPrice = '77639.5';
  inputAmount = amount;
  draftInputUnit = unit;
  const screen = render(<PerpSimpleOrder />);
  expect(screen.getByTestId('perps-simple-validation').textContent).toContain(
    minimum,
  );
});

it('disables the visible enable-trading button until the selected wallet resolves', () => {
  isAgentReady = false;
  const view = render(<PerpSimpleOrder />);
  const button = view.getByRole('button', {
    name: ETranslations.perp_trade_button_enable_trading,
  });
  expect(button.hasAttribute('disabled')).toBe(false);
  act(() => testStore.set(selectedWalletIdAtom, 'wallet-b'));
  expect(button.hasAttribute('disabled')).toBe(true);
});

it('shows geographic restrictions ahead of Enable Trading', () => {
  isAgentReady = false;
  perpConfigCommon.ipDisablePerp = true;
  const screen = render(<PerpSimpleOrder />);
  expect(screen.getByTestId('perps-simple-submit').textContent).toContain(
    'trading_unavailable',
  );
  expect(
    screen.queryByRole('button', {
      name: ETranslations.perp_trade_button_enable_trading,
    }),
  ).toBeNull();
});

it('dismisses the order type dialog before popping a wide screen', () => {
  const screen = render(<PerpSimpleOrder />);
  fireEvent.click(screen.getByTestId('perps-simple-order-type'));
  isWide = true;
  screen.rerender(<PerpSimpleOrder />);
  expect(closeOrderType).toHaveBeenCalled();
  expect(navigation.popStack).toHaveBeenCalled();
});

it('closes the leverage dialog when the order page unmounts', () => {
  const screen = render(<PerpSimpleOrder />);
  fireEvent.click(screen.getByTestId('perps-simple-leverage'));
  screen.unmount();
  expect(closeSettings).toHaveBeenCalled();
});

it('dismisses an open order type dialog when the focused order leaves Easy mode', async () => {
  const screen = render(<PerpSimpleOrder />);
  fireEvent.click(screen.getByTestId('perps-simple-order-type'));
  mobileMode = 'pro';
  await act(async () => screen.rerender(<PerpSimpleOrder />));
  expect(closeOrderType).toHaveBeenCalled();
  expect(navigation.popStack).toHaveBeenCalledTimes(1);
});

it('closes settings and ignores further unit edits after the page loses focus', () => {
  const screen = render(<PerpSimpleOrder />);
  const headerRight = setOptions.mock.calls[0][0].headerRight;
  if (typeof headerRight !== 'function')
    throw new OneKeyLocalError('Expected order settings');
  const settings = headerRight({ canGoBack: true });
  if (!isValidElement<{ onPress: () => void }>(settings))
    throw new OneKeyLocalError('Expected settings button');
  act(() => settings.props.onPress());
  const dialog = render(<>{dialogContent}</>);
  focused = false;
  screen.rerender(<PerpSimpleOrder />);
  expect(closeSettings).toHaveBeenCalled();
  expect(dialog.queryByTestId('perps-simple-unit-margin')).toBeNull();
  expect(setDraft).not.toHaveBeenCalled();
  expect(setTradingPreferences).not.toHaveBeenCalled();
});

it('opens leverage settings at the live multiple when the mark is unavailable', () => {
  markPx = '0';
  const page = render(<PerpSimpleOrder />);
  const dialog = openLeverageDialog(page);
  expect(dialog.getByText('10')).toBeTruthy();
});

async function publishAssetFrame(frame = buildAssetData()) {
  await act(async () => testStore.set(publishedFrameAtom, frame));
}

function openLeverageDialog(page: ReturnType<typeof render>) {
  fireEvent.click(page.getByTestId('perps-simple-leverage'));
  return render(<>{dialogContent}</>);
}

async function applySelectedLeverage(dialog: ReturnType<typeof render>) {
  fireEvent.click(dialog.getByText('Change leverage'));
  await act(async () =>
    fireEvent.click(dialog.getByTestId('perps-simple-leverage-confirm')),
  );
}

async function reviewWithDialog(
  type: 'market' | 'limit' = 'market',
  page = render(<PerpSimpleOrder />),
) {
  const orderConfirm = jest.requireActual<
    typeof import('../components/TradingPanel/modals/OrderConfirmModal')
  >('../components/TradingPanel/modals/OrderConfirmModal');
  showOrderConfirmDialog.mockImplementationOnce((options) => {
    const dialog = orderConfirm.showOrderConfirmDialog(
      options as Parameters<typeof orderConfirm.showOrderConfirmDialog>[0],
    );
    return { close: jest.fn(() => dialog.close()) };
  });
  if (type === 'limit')
    fireEvent.click(page.getByTestId('perps-simple-order-type'));
  fireEvent.click(page.getByTestId('perps-simple-submit'));
  const dialog = render(<>{dialogContent}</>);
  await act(async () => {});
  return { page, dialog };
}

describe('Easy orders at the exchange SDK', () => {
  const previousScope = globalThis.$onekeyIsInBackground;
  beforeEach(async () => {
    const { useHyperliquidActions } =
      await import('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/actions');
    const { ProviderJotaiContextHyperliquid, activeTradeInstrumentAtom } =
      await import('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms');
    const { default: ServiceHyperliquidExchange } =
      await import('@onekeyhq/kit-bg/src/services/ServiceHyperLiquid/ServiceHyperliquidExchange');
    testStore.set(activeTradeInstrumentAtom(), {
      mode: 'perp',
      coin: 'BTC',
      assetId: 0,
      universe: undefined,
    });
    const { result } = renderHook(useHyperliquidActions, {
      wrapper: ({ children }: PropsWithChildren) => (
        <ProviderJotaiContextHyperliquid store={testStore}>
          {children}
        </ProviderJotaiContextHyperliquid>
      ),
    });
    globalThis.$onekeyIsInBackground = true;
    const exchange = new ServiceHyperliquidExchange({
      backgroundApi: {
        simpleDb: {
          perp: {
            getPerpData: async () => ({}),
            getTradingUniverse: async () => ({
              universesByDex: [[{ assetId: 0, szDecimals: 5 }]],
            }),
            getSpotMeta: async () => ({ universes: [] }),
            isFirstPerpOrderOpen: async () => false,
          },
        },
        serviceHyperliquidWallet: { getOnekeyWallet: async () => ({}) },
        serviceRookieGuide: { recordTaskCompleted: jest.fn() },
      } as unknown as IBackgroundApi,
    });
    await exchange.setup({
      userAddress: accountA,
      userAccountId: 'wallet-a',
    });
    orderOpen.mockImplementation(exchange.orderOpen.bind(exchange));
    exchangeUpdateLeverage.mockImplementation(
      async (...args: Parameters<typeof exchange.updateLeverage>) => {
        try {
          return await exchange.updateLeverage(...args);
        } catch (error) {
          throw toPlainErrorObject(error);
        }
      },
    );
    sdkUpdateLeverage.mockResolvedValue({
      status: 'ok',
      response: { type: 'default' },
    });
    updateLeverage.mockImplementation(result.current.current.updateLeverage);
    submitOrder.mockImplementation(result.current.current.submitOrder);
    sdkOrder.mockResolvedValue({
      status: 'ok',
      response: {
        type: 'order',
        data: { statuses: [{ resting: { oid: 1 } }] },
      },
    });
  });
  afterEach(() => {
    jest.restoreAllMocks();
    submitOrder.mockReset().mockResolvedValue(undefined);
    orderOpen.mockReset();
    exchangeUpdateLeverage.mockReset();
    updateLeverage.mockReset().mockResolvedValue(undefined);
    globalThis.$onekeyIsInBackground = previousScope;
  });

  function renderMarginOrder() {
    midPrice = '100';
    maxTradeSize = '20';
    draftInputUnit = 'margin';
    skipOrderConfirm = true;
    testStore.set(publishedFrameAtom, buildAssetData());
    return render(<PerpSimpleOrder />);
  }

  async function submit(page: ReturnType<typeof render>) {
    await act(async () =>
      fireEvent.click(page.getByTestId('perps-simple-submit')),
    );
  }

  async function attemptOrder(page: ReturnType<typeof render>) {
    await submit(page);
    return [
      page.getByLabelText(ETranslations.perp_size_input_usd_order_size)
        .textContent,
      sdkOrder.mock.calls.length,
    ];
  }

  async function expectWaiting(page: ReturnType<typeof render>) {
    expect(await attemptOrder(page)).toEqual(['--', 0]);
  }

  it.each([
    [2, 'cross', '$200.00'],
    [10, 'isolated', '$1,000.00'],
  ] as const)(
    'waits for a valid %s× %s WS frame before sizing a $100 margin order',
    async (value, mode, notional) => {
      const page = renderMarginOrder();
      selectedLeverage = value;
      const dialog = openLeverageDialog(page);
      fireEvent.click(dialog.getByTestId(`perps-simple-margin-mode-${mode}`));
      await applySelectedLeverage(dialog);
      expect(sdkUpdateLeverage).toHaveBeenCalledWith({
        asset: 0,
        leverage: value,
        isCross: mode === 'cross',
      });
      await publishAssetFrame();
      await expectWaiting(page);
      exchangeLeverage = value;
      exchangeMode = mode;
      markPx = '0';
      await publishAssetFrame();
      await expectWaiting(page);
      markPx = '100';
      await publishAssetFrame({ ...buildAssetData(), coin: 'ETH' });
      await expectWaiting(page);
      await publishAssetFrame();
      expect(page.getByText(notional)).toBeTruthy();
      await submit(page);
      expect(sdkOrder).toHaveBeenCalledWith(
        expect.objectContaining({
          orders: [expect.objectContaining({ s: String(value) })],
        }),
      );
      expect(getActiveAssetDataByCoin).not.toHaveBeenCalled();
    },
  );

  it('keeps the BTC ticket for account A waiting through a 5× frame for account B', async () => {
    const page = renderMarginOrder();
    await applySelectedLeverage(openLeverageDialog(page));
    exchangeLeverage = 5;
    await publishAssetFrame({
      ...buildAssetData(),
      accountAddress: 'account-b',
    });
    await expectWaiting(page);
    exchangeLeverage = 10;
    await publishAssetFrame();
    await expectWaiting(page);
  });

  it('keeps external 5× unavailable on return until the user applies it', async () => {
    const first = renderMarginOrder();
    await applySelectedLeverage(openLeverageDialog(first));
    first.unmount();
    exchangeLeverage = 5;
    const returned = render(<PerpSimpleOrder />);
    await publishAssetFrame();
    markPx = '101';
    await publishAssetFrame();
    await expectWaiting(returned);
    selectedLeverage = 5;
    const dialog = openLeverageDialog(returned);
    expect(dialog.getByText('2')).toBeTruthy();
    await applySelectedLeverage(dialog);
    await expectWaiting(returned);
    await publishAssetFrame();
    expect(returned.getByText('$500.00')).toBeTruthy();
    await submit(returned);
    expect(sdkOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        orders: [expect.objectContaining({ s: '5' })],
      }),
    );
  });

  it('waits through the intermediate 2× frame for the next 10× frame after writing 2× then 10×', async () => {
    const first = renderMarginOrder();
    await applySelectedLeverage(openLeverageDialog(first));
    first.unmount();
    const returned = render(<PerpSimpleOrder />);
    await expectWaiting(returned);
    selectedLeverage = 10;
    await applySelectedLeverage(openLeverageDialog(returned));
    expect(sdkUpdateLeverage).toHaveBeenNthCalledWith(2, {
      asset: 0,
      leverage: 10,
      isCross: true,
    });
    expect(exchangeUpdateLeverage).toHaveBeenLastCalledWith(
      { asset: 0, leverage: 10, isCross: true },
      { expectedAccountAddress: accountA, tradingUiMode: 'simple' },
    );
    exchangeLeverage = 2;
    await publishAssetFrame();
    await expectWaiting(returned);
    exchangeLeverage = 10;
    await publishAssetFrame();
    expect(returned.getByText('$1,000.00')).toBeTruthy();
    await submit(returned);
    expect(sdkOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        orders: [expect.objectContaining({ s: '10' })],
      }),
    );
  });

  it('blocks direct orders after dismissing a leverage write until a matching frame follows the acknowledgement', async () => {
    const page = renderMarginOrder();
    const ack = Promise.withResolvers<unknown>();
    sdkUpdateLeverage.mockReturnValueOnce(ack.promise);
    const dialog = openLeverageDialog(page);
    await applySelectedLeverage(dialog);
    fireEvent.click(dialog.getByText('Dismiss dialog'));
    const beforeFrame = await attemptOrder(page);
    exchangeLeverage = 2;
    await publishAssetFrame();
    const beforeAck = await attemptOrder(page);
    await act(async () =>
      ack.resolve({ status: 'ok', response: { type: 'default' } }),
    );
    expect(beforeFrame).toEqual(['--', 0]);
    expect(beforeAck).toEqual(['--', 0]);
    await expectWaiting(page);
    await publishAssetFrame();
    expect(page.getByText('$200.00')).toBeTruthy();
    await submit(page);
    expect(sdkOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        orders: [expect.objectContaining({ s: '2' })],
      }),
    );
  });

  it.each([
    ['exchange rejection', false],
    ['exchange rejection', true],
    ['signing failure', false],
    ['invalid parameters', false],
  ] as const)(
    'restores the saved draft and prior leverage after %s, with a previous target %s',
    async (failure, previous) => {
      const atoms = jest.requireMock<
        typeof import('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms')
      >('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms');
      const draftAtom = atoms.perpsSimpleDraftAtom();
      testStore.set(draftAtom, {
        scope: `${accountA}:BTC`,
        source: 'manual',
        side: 'long',
        inputUnit: 'margin',
        inputAmount: '125',
      });
      jest
        .spyOn(atoms, 'usePerpsSimpleDraftAtom')
        .mockImplementation(() => useAtom(draftAtom, { store: testStore }));
      const page = renderMarginOrder();
      if (previous) await applySelectedLeverage(openLeverageDialog(page));
      selectedLeverage = 5;
      const ack = Promise.withResolvers<unknown>();
      sdkUpdateLeverage.mockReturnValueOnce(ack.promise);
      const dialog = openLeverageDialog(page);
      await applySelectedLeverage(dialog);
      if (previous) {
        exchangeLeverage = 2;
        await publishAssetFrame();
        exchangeLeverage = 10;
        await publishAssetFrame();
      }
      await expectWaiting(page);
      const error = {
        'exchange rejection': Object.assign(new Error(failure), {
          name: 'ApiRequestError',
          response: { status: 'err', response: failure },
        }),
        'signing failure': Object.assign(new Error(failure), {
          name: 'AbstractWalletError',
          cause: new OneKeyLocalError(failure),
        }),
        'invalid parameters': Object.assign(new Error(failure), {
          name: 'ValidationError',
        }),
      }[failure];
      await act(async () => ack.reject(error));
      expect(mocks['@onekeyhq/components'].Toast.error).toHaveBeenCalledWith({
        title: failure,
      });
      expect(
        dialog
          .getByTestId('perps-simple-leverage-confirm')
          .hasAttribute('disabled'),
      ).toBe(false);
      fireEvent.click(dialog.getByText('Dismiss dialog'));
      page.unmount();
      const reopened = render(<PerpSimpleOrder />);
      expect(reopened.getByTestId('perps-simple-amount').textContent).toBe(
        '125',
      );
      if (previous) {
        await expectWaiting(reopened);
        exchangeLeverage = 2;
        await publishAssetFrame();
      }
      expect(
        reopened.getByText(previous ? '$250.00' : '$1,250.00'),
      ).toBeTruthy();
      await submit(reopened);
      expect(sdkOrder).toHaveBeenCalledWith(
        expect.objectContaining({
          orders: [expect.objectContaining({ s: previous ? '2.5' : '12.5' })],
        }),
      );
    },
  );

  it('waits for a new target frame after the exchange response body is interrupted', async () => {
    const page = renderMarginOrder();
    const ack = Promise.withResolvers<unknown>();
    sdkUpdateLeverage.mockReturnValueOnce(ack.promise);
    const dialog = openLeverageDialog(page);
    await applySelectedLeverage(dialog);
    expect(sdkUpdateLeverage).toHaveBeenCalledWith({
      asset: 0,
      leverage: 2,
      isCross: true,
    });
    await act(async () =>
      ack.reject(
        Object.assign(new Error('Response body interrupted'), {
          name: 'HttpRequestError',
          cause: new TypeError('terminated'),
        }),
      ),
    );
    expect(
      dialog
        .getByTestId('perps-simple-leverage-confirm')
        .hasAttribute('disabled'),
    ).toBe(false);
    fireEvent.click(dialog.getByText('Dismiss dialog'));
    await publishAssetFrame();
    await expectWaiting(page);
    exchangeLeverage = 2;
    await publishAssetFrame();
    expect(page.getByText('$200.00')).toBeTruthy();
    await submit(page);
    expect(sdkOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        orders: [expect.objectContaining({ s: '2' })],
      }),
    );
  });

  it('disables a reopened leverage dialog until the outstanding write is acknowledged', async () => {
    const ack = Promise.withResolvers<unknown>();
    sdkUpdateLeverage.mockReturnValueOnce(ack.promise);
    const first = renderMarginOrder();
    await applySelectedLeverage(openLeverageDialog(first));
    first.unmount();
    const returned = render(<PerpSimpleOrder />);
    const dialog = openLeverageDialog(returned);
    const confirm = dialog.getByTestId('perps-simple-leverage-confirm');
    const disabledBeforeAck = confirm.hasAttribute('disabled');
    selectedLeverage = 5;
    fireEvent.click(dialog.getByText('Change leverage'));
    await act(async () => fireEvent.click(confirm));
    const writesBeforeAck = sdkUpdateLeverage.mock.calls.length;
    await act(async () =>
      ack.resolve({ status: 'ok', response: { type: 'default' } }),
    );
    expect([
      disabledBeforeAck,
      writesBeforeAck,
      confirm.hasAttribute('disabled'),
    ]).toEqual([true, 1, false]);
    fireEvent.click(dialog.getByText('Change leverage'));
    await act(async () => fireEvent.click(confirm));
    expect(sdkUpdateLeverage).toHaveBeenNthCalledWith(2, {
      asset: 0,
      leverage: 5,
      isCross: true,
    });
  });

  it('dismisses the old confirmation during a leverage write and shows the same liquidation price in the ticket and its new confirmation', async () => {
    midPrice = '100';
    markPx = '110';
    contextMark = '110';
    exchangeMode = 'isolated';
    draftInputUnit = 'token';
    inputAmount = '2';
    maxTradeSize = '20';
    await publishAssetFrame();
    const page = render(<PerpSimpleOrder />);
    const settings = openLeverageDialog(page);
    const { dialog } = await reviewWithDialog('market', page);
    const quote = Promise.withResolvers<string>();
    getMarketOrderReferencePrice.mockReturnValueOnce(quote.promise);
    await act(async () => fireEvent.click(dialog.getByTestId('perp-btn')));
    expect(getMarketOrderReferencePrice).toHaveBeenCalledWith('BTC');
    const receipt = Promise.withResolvers<unknown>();
    sdkUpdateLeverage.mockReturnValueOnce(receipt.promise);
    await applySelectedLeverage(settings);
    expect(dialog.container.firstChild).toBeNull();
    expect(
      page.getByLabelText(ETranslations.perp_est_liq_price).textContent,
    ).toBe('--');
    await act(async () => quote.resolve('100'));
    expect(sdkOrder).not.toHaveBeenCalled();
    await act(async () =>
      receipt.resolve({ status: 'ok', response: { type: 'default' } }),
    );
    exchangeLeverage = 2;
    await publishAssetFrame();
    const confirmed = await reviewWithDialog('market', page);
    const ticketPrice = page.getByLabelText(
      ETranslations.perp_est_liq_price,
    ).textContent;
    const dialogPrice = confirmed.dialog.getByText(
      ETranslations.perp_position_liq_price,
    ).parentElement?.lastElementChild?.textContent;
    expect(ticketPrice).toBe('$55.5556');
    expect(Number(dialogPrice)).toBeCloseTo(55.5556, 4);
  });

  it('keeps an already reviewed size out of the SDK when its leverage loses confirmation during the quote', async () => {
    midPrice = '100';
    maxTradeSize = '20';
    draftInputUnit = 'margin';
    for (const direct of [true, false]) {
      exchangeLeverage = 10;
      await publishAssetFrame();
      skipOrderConfirm = direct;
      const page = render(<PerpSimpleOrder />);
      await applySelectedLeverage(openLeverageDialog(page));
      exchangeLeverage = 2;
      await publishAssetFrame();
      const quote = Promise.withResolvers<string>();
      getMarketOrderReferencePrice.mockReturnValueOnce(quote.promise);
      const dialog = direct
        ? undefined
        : (await reviewWithDialog('market', page)).dialog;
      await act(async () =>
        fireEvent.click(
          (dialog ?? page).getByTestId(
            direct ? 'perps-simple-submit' : 'perp-btn',
          ),
        ),
      );
      exchangeLeverage = 5;
      await act(async () => {
        quote.resolve('100');
        testStore.set(publishedFrameAtom, buildAssetData());
      });
      expect(sdkOrder).not.toHaveBeenCalled();
      expect(mocks['@onekeyhq/components'].Toast.error).toHaveBeenCalledWith({
        title: ETranslations.target_market_data_changed__msg,
      });
      mocks['@onekeyhq/components'].Toast.error.mockClear();
      dialog?.unmount();
      page.unmount();
    }
  });

  it.each([false, true])(
    'keeps the $10 draft out of the SDK after a quote drop with skip confirmation %s',
    async (direct) => {
      midPrice = '100';
      inputAmount = '10';
      skipOrderConfirm = direct;
      getMarketOrderReferencePrice.mockResolvedValue('85');
      const { page, dialog } = direct
        ? { page: render(<PerpSimpleOrder />), dialog: undefined }
        : await reviewWithDialog();
      const button = (dialog ?? page).getByTestId(
        direct ? 'perps-simple-submit' : 'perp-btn',
      );
      await act(async () => fireEvent.click(button));
      expect(sdkOrder).not.toHaveBeenCalled();
      expect(mocks['@onekeyhq/components'].Toast.error).toHaveBeenCalledWith({
        title: `${ETranslations.perp_simple_minimum_order_value__msg} $10`,
      });
      expect(page.getByText('10')).toBeTruthy();
      expect(setDraft).not.toHaveBeenCalled();

      getMarketOrderReferencePrice.mockResolvedValue('120');
      await act(async () => fireEvent.click(button));
      expect(getMarketOrderReferencePrice).toHaveBeenCalledWith('BTC');
      expect(sdkOrder).toHaveBeenCalledTimes(1);
      expect(sdkOrder).toHaveBeenCalledWith(
        expect.objectContaining({
          orders: [
            {
              a: 0,
              b: true,
              p: '129.6',
              s: '0.1',
              r: false,
              t: { limit: { tif: 'FrontendMarket' } },
            },
          ],
        }),
      );
      expect(navigation.replace).toHaveBeenCalled();
      expect(actions.current.refreshAllPerpsData).not.toHaveBeenCalled();
    },
  );

  it.each([false, true])(
    'sends the typed limit to the SDK with skip confirmation %s',
    async (direct) => {
      skipOrderConfirm = direct;
      const { page, dialog } = direct
        ? { page: render(<PerpSimpleOrder />), dialog: undefined }
        : await reviewWithDialog('limit');
      if (direct) fireEvent.click(page.getByTestId('perps-simple-order-type'));
      await act(async () =>
        fireEvent.click(
          (dialog ?? page).getByTestId(
            direct ? 'perps-simple-submit' : 'perp-btn',
          ),
        ),
      );
      expect(getMarketOrderReferencePrice).not.toHaveBeenCalled();
      expect(sdkOrder).toHaveBeenCalledTimes(1);
      expect(sdkOrder).toHaveBeenCalledWith(
        expect.objectContaining({
          orders: [
            {
              a: 0,
              b: true,
              p: '52000',
              s: '0.00192',
              r: false,
              t: { limit: { tif: 'Gtc' } },
            },
          ],
        }),
      );
    },
  );
});

it('invalidates a reviewed Easy order while the selected wallet leads the trading account', async () => {
  const quote = Promise.withResolvers<string>();
  getMarketOrderReferencePrice.mockReturnValueOnce(quote.promise);
  const { page, dialog } = await reviewWithDialog();
  await act(async () => fireEvent.click(dialog.getByTestId('perp-btn')));
  act(() => testStore.set(selectedWalletIdAtom, 'wallet-b'));
  await act(async () => quote.resolve('50000'));
  expect([
    page.getByTestId('perps-simple-submit').hasAttribute('disabled'),
    submitOrder.mock.calls.length,
  ]).toEqual([true, 0]);
});

it('keeps an add from a closed or reversed BTC long out of both submission paths', async () => {
  route.params.addPositionAccountAddress = activeAddress;
  const publish = (szi?: string) => {
    const position = {
      coin: 'BTC',
      szi: szi ?? '0',
    } as import('@onekeyhq/shared/types/hyperliquid').IPerpsAssetPosition['position'];
    testStore.set(positionsAtom(), {
      accountAddress: activeAddress,
      activePositions: szi ? [{ type: 'oneWay', position }] : [],
    });
  };
  const dispatched: number[] = [];
  for (const direct of [true, false]) {
    skipOrderConfirm = direct;
    publish('2');
    const quote = Promise.withResolvers<string>();
    getMarketOrderReferencePrice.mockReturnValueOnce(quote.promise);
    const { page, dialog } = direct
      ? { page: render(<PerpSimpleOrder />), dialog: undefined }
      : await reviewWithDialog();
    await act(async () =>
      fireEvent.click(
        (dialog ?? page).getByTestId(
          direct ? 'perps-simple-submit' : 'perp-btn',
        ),
      ),
    );
    act(() => publish(direct ? undefined : '-2'));
    await act(async () => quote.resolve('50000'));
    dispatched.push(submitOrder.mock.calls.length);
    dialog?.unmount();
    page.unmount();
  }
  expect(dispatched).toEqual([0, 0]);
  skipOrderConfirm = true;
  publish('2');
  const page = render(<PerpSimpleOrder />);
  await act(async () =>
    fireEvent.click(page.getByTestId('perps-simple-submit')),
  );
  expect(submitOrder).toHaveBeenCalledTimes(1);
  expect(mocks['@onekeyhq/components'].Toast.error).toHaveBeenCalledWith({
    title: ETranslations.position_or_account_changed__msg,
  });
});

it('updates the ticket and its open confirmation when the first positions arrive', async () => {
  exchangeMode = 'isolated';
  const { useHyperliquidActions } =
    await import('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/actions');
  const { ProviderJotaiContextHyperliquid } =
    await import('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms');
  const { result } = renderHook(useHyperliquidActions, {
    wrapper: ({ children }: PropsWithChildren) => (
      <ProviderJotaiContextHyperliquid store={testStore}>
        {children}
      </ProviderJotaiContextHyperliquid>
    ),
  });
  type IFrame = Parameters<
    typeof result.current.current.updateAllDexsClearinghouseState
  >[0];
  const publish = async (user: string) => {
    await result.current.current.updateAllDexsClearinghouseState({
      user,
      clearinghouseStates: [['', { assetPositions: [] }]],
    } as unknown as IFrame);
  };
  testStore.set(positionsAtom(), {
    accountAddress: 'old-account',
    activePositions: [],
  });
  await publish('old-account');
  const { page, dialog } = await reviewWithDialog();
  const ticketPreview = () =>
    page.getByLabelText(ETranslations.perp_est_liq_price).textContent;
  const confirmPreview = () =>
    dialog.getByText(ETranslations.perp_position_liq_price).parentElement
      ?.lastElementChild?.textContent;
  expect([ticketPreview(), confirmPreview()]).toEqual(['--', '--']);
  expect(page.getByTestId('perps-simple-submit').hasAttribute('disabled')).toBe(
    false,
  );
  await act(async () => publish(accountA));
  expect(ticketPreview()).toMatch(/\d/);
  expect(confirmPreview()).toMatch(/\d/);
});
