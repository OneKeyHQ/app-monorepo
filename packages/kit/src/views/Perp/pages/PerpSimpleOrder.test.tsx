/** @jest-environment jsdom */

import type { ComponentType, PropsWithChildren, ReactNode } from 'react';
import { createContext, useContext, useRef } from 'react';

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
import {
  act,
  fireEvent,
  render,
  renderHook,
  within,
} from '@testing-library/react';
import BigNumber from 'bignumber.js';
// oxlint-disable-next-line no-restricted-imports -- Test creates isolated Jotai atoms for store fixtures.
import { atom, createStore, useAtom, useAtomValue } from 'jotai';
import { createIntl } from 'react-intl';

import type { IPerpsSimplePendingLeverage } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms';
import { getPerpsPositionSession } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { toPlainErrorObject } from '@onekeyhq/shared/src/errors/utils/errorUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { ERootRoutes, ETabRoutes } from '@onekeyhq/shared/src/routes';

import {
  createPerpsTestExchange,
  perpsTestSdk,
  perpsTestSdkModule,
} from '../__fixtures__/perpsTestExchange';

import type { IAggressiveLimitPriceWarning } from '../utils/aggressiveLimitPrice';
import type {
  StackNavigationEventMap,
  StackNavigationOptions,
  StackNavigatorProps,
} from '@react-navigation/stack';

const route = {
  key: 'simple-order-route',
  name: 'MobilePerpSimpleOrder',
  params: {
    coin: 'BTC',
    side: 'long',
    addPositionAccountAddress: undefined as string | undefined,
  },
};
const mockTradeClick = jest.fn<void, [unknown]>();
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    app: {
      error: {
        log: jest.fn(),
      },
    },
    perp: {
      common: {
        perpTradingModeSwitch: jest.fn(),
        perpTradeButtonClick: (params: unknown) => mockTradeClick(params),
      },
      hyperliquid: {
        orderOpen: jest.fn(),
        updateLeverage: jest.fn(),
        apiRequestFailure: jest.fn(),
      },
    },
  },
}));

const sdkOrder = perpsTestSdk.order;
const sdkUpdateLeverage = perpsTestSdk.updateLeverage;
const exchangeUpdateLeverage = jest.fn();
const fetchL2BookByCoin = jest.fn();
const getActiveAssetDataByCoin = jest.fn();
const readExchangePositions = jest.fn();
const orderOpen = jest.fn();
const submitOrder = jest.fn().mockResolvedValue(undefined);
const showDepositWithdrawModal = jest.fn();
const selectedWalletIdAtom = atom('wallet-a');
const activeSignerAtom = atom({ accountId: 'wallet-a', signingMode: 'main' });
const accountA = '0x1111111111111111111111111111111111111111';
const activeAddress = accountA;
const testStore = createStore();
function draftAtom() {
  return jest
    .requireActual<
      typeof import('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms')
    >('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms')
    .perpsSimpleDraftAtom();
}
function setManualAmount(
  inputAmount: string,
  inputUnit: 'usd' | 'margin' = 'usd',
) {
  testStore.set(draftAtom(), {
    scope: `${accountA}:BTC`,
    side: 'long',
    source: 'manual',
    inputUnit,
    inputAmount,
  });
}
let externalAmountInput: import('@onekeyhq/components/src/forms/AutoSizeInput/AutoSizeInput.types').IAutoSizeInputProps['onExternalInput'];
let amountEditor:
  | import('@onekeyhq/components/src/forms/AutoSizeInput/useAmountEditor').IAmountEditor
  | undefined;
let pressAmountKey: (key: string) => boolean | void;
const showOrderConfirmDialog = jest.fn(
  (_options: { onConfirmSuccess?: () => void }) => ({ close: jest.fn() }),
);
const getWarning = jest.fn<
  IAggressiveLimitPriceWarning | undefined,
  unknown[]
>();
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
const twapMarkAtom = atom('');
const contextMark = '50000';
let exchangeLeverage = 10;
let exchangeMode: 'cross' | 'isolated' = 'cross';
let selectedLeverage = 2;
let mobileMode = 'simple';
const pendingLeverageAtom = atom<
  Partial<Record<string, IPerpsSimplePendingLeverage>>
>({});
let quoteFresh = true;
let dialogContent: ReactNode;
const closeSettings = jest.fn((onClose?: () => void) => onClose?.());
const closeOrderType = jest.fn();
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
        closeSettings(onClose);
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
let modalPage = true;
let tabInFront = ETabRoutes.Perp;
const switchTabAsync = jest.fn();
const navigation = {
  setOptions: jest.fn(),
  addListener: () => () => {},
  isFocused: () => true,
  getState: () => ({ index: 0, routes: [route] }),
  replace: jest.fn(),
  popStack: jest.fn(),
  popToTop: jest.fn(),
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
const perpConfigCommon = { disablePerpActionPerp: false, ipDisablePerp: false };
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
    resetTradingForm: jest.fn(),
    getOrderSigner: jest.fn(),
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
  loading,
  opacity,
  variant,
  collapsable,
}: PropsWithChildren<{
  testID?: string;
  onPress?: () => void;
  disabled?: boolean;
  loading?: boolean;
  opacity?: number;
  variant?: string;
  collapsable?: boolean;
}>) =>
  onPress || disabled !== undefined ? (
    <button
      type="button"
      data-testid={testID}
      onClick={onPress}
      disabled={disabled}
      data-loading={loading}
      data-opacity={opacity}
      data-variant={variant}
    >
      {children}
    </button>
  ) : (
    <div data-testid={testID} data-collapsable={collapsable}>
      {children}
    </div>
  );
type IOrderLayout = (event: {
  nativeEvent: { layout: { height: number; width: number } };
}) => void;
let measureSummary: IOrderLayout | undefined;
const OrderBody = jest.fn(
  ({
    children,
  }: PropsWithChildren<{
    onLayout?: IOrderLayout;
  }>) => <div data-testid="order-body">{children}</div>,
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
  '@nktkas/hyperliquid': perpsTestSdkModule,
  '@onekeyhq/kit-bg/src/services/ServiceHyperLiquid/hyperLiquidApiClients': {
    hyperLiquidApiClients: {
      infoClient: { clearinghouseState: readExchangePositions },
    },
  },
  '../../../../../components/src/hooks/useStyle': {
    useTheme: () => ({
      neutral1: { val: '#00000003' },
      neutral2: { val: '#00000006' },
      neutral3: { val: '#0000000f' },
      bgPrimary: { val: '#111' },
      bgApp: { val: '#fff' },
      bg: { val: '#fff' },
      borderActive: { val: '#333' },
      textSubdued: { val: '#777' },
      text: { val: '#000' },
    }),
  },
  'react-native-reanimated': {
    __esModule: true,
    default: {
      View: Box,
      createAnimatedComponent: (component: unknown) => component,
    },
    useDerivedValue: () => ({ value: 0 }),
    useAnimatedProps: () => ({}),
    runOnJS: (fn: unknown) => fn,
    useSharedValue: (value: number) => useRef({ value }).current,
    useAnimatedStyle: (callback: () => unknown) => callback(),
    cancelAnimation: jest.fn(),
    withTiming: (value: number) => value,
    withSequence: (...values: number[]) => values.at(-1),
  },
  'react-native': {
    StyleSheet: { create: (styles: unknown) => styles },
    View: Box,
    TextInput: Empty,
    Platform: { OS: 'ios', select: () => undefined },
  },
  '@onekeyfe/react-native-native-overlay': {
    useOverlayPageScope: () => ({ hostKey: 'modal-host' }),
    OverlayPageHostScope: Mirror,
    OverlayPageOwnerScope: Mirror,
  },
  '@react-navigation/elements': { useHeaderHeight: () => 0 },
  '@react-navigation/native': {
    useRoute: () => useContext(NavigationRouteContext) ?? route,
    useNavigation: () => useContext(NavigationContext) ?? navigation,
    useIsFocused: () => useContext(NavigationContext)?.isFocused() ?? true,
  },
  '../components/Simple/DottedSlider/DottedSlider': {
    DottedSlider: (
      props: React.ComponentProps<
        typeof import('../components/Simple/DottedSlider/DottedSlider').DottedSlider
      >,
    ) => {
      const { DottedSlider } = jest.requireActual<
        typeof import('../components/Simple/DottedSlider/DottedSlider')
      >('../components/Simple/DottedSlider/DottedSlider');
      return <DottedSlider {...props} />;
    },
  },
  '@onekeyhq/components': {
    useTabSceneWindow: () => ({ width: 390, height: 844 }),
    useIsModalPage: () => modalPage,
    switchTabAsync,
    rootNavigationRef: {
      current: {
        getRootState: () => ({
          routes: [
            {
              name: ERootRoutes.Main,
              state: { routes: [{ name: tabInFront }] },
            },
            {
              name: ERootRoutes.Modal,
              state: { routes: [{ state: { routes: [route] } }] },
            },
          ],
        }),
      },
    },
    LinearGradient: Empty,
    ImpactFeedbackStyle: { Light: 'light', Medium: 'medium' },
    ButtonPressHapticProvider: Mirror,
    Badge: Box,
    Checkbox: Empty,
    DashText: Box,
    NumberSizeableText: Box,
    Dialog: { show: showDialog },
    useDialogInstance: () => ({ close: useContext(DialogCloseContext) }),
    Page: Object.assign(Box, {
      Header: ({ headerTitle }: { headerTitle?: () => ReactNode }) =>
        headerTitle?.() ?? null,
      Body: OrderBody,
      Footer: Box,
    }),
    Button: Box,
    Icon: Empty,
    ScrollView: ({ children }: PropsWithChildren) => (
      <div data-testid="scroll-viewport">{children}</div>
    ),
    Spinner: () => <div role="progressbar" />,
    SizableText: Box,
    Switch: Box,
    XStack: Box,
    YStack: (
      props: React.ComponentProps<typeof Box> & { onLayout?: IOrderLayout },
    ) => {
      if (props.onLayout) measureSummary = props.onLayout;
      return <Box {...props} />;
    },
    Toast: { error: jest.fn(), success: jest.fn() },
    Haptics: { impact: jest.fn(), warning: jest.fn() },
    useMedia: () => ({ gtMd: false, md: true }),
    useTheme: () => ({
      neutral3: { val: '#0000000f' },
      neutral1: { val: '#00000003' },
      neutral2: { val: '#00000006' },
      neutral4: { val: '#00000016' },
      bgPrimary: { val: '#111' },
      bg: { val: '#fff' },
      borderActive: { val: '#333' },
      textSubdued: { val: '#777' },
      text: { val: '#000' },
      bgSubdued: { val: '#f9f9f9' },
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
    default: { isNative: true, isNativeAndroid: false, isWeb: false },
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
        getMarketOrderReferencePrice,
        fetchL2BookByCoin,
        getActiveAssetDataByCoin,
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
    shouldBlockPerpsTradingForMarketData: () => !quoteFresh,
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
    usePerpsActivePositionAtom: () => [testStore.get(positionsAtom())],

    useActiveTradeInstrumentAtom: () => [instrument],
    useHyperliquidActions: () => actions,
    useTradingLoadingAtom: () => [false],
  },
  '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms': {
    perpsSimplePendingLeverageAtom: () => pendingLeverageAtom,
    usePerpsSimplePendingLeverageAtom: () =>
      useAtom(pendingLeverageAtom, { store: testStore }),
    usePerpsSimpleDraftAtom: () => useAtom(draftAtom(), { store: testStore }),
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
    usePerpsTwapMarkPrice: () =>
      useAtomValue(twapMarkAtom, { store: testStore }),
    useSpotActiveAssetCtxMarkPriceAtom: () => [
      useAtomValue(twapMarkAtom, { store: testStore }),
    ],
    perpsActiveAssetAtom: { get: async () => instrument },
    perpsActiveAssetCtxAtom: { get: async () => undefined },
    perpsActiveAssetDataAtom: {
      atom: () => atom(testStore.get(publishedFrameAtom) ?? buildAssetData()),
      get: async () => testStore.get(publishedFrameAtom) ?? buildAssetData(),
    },
    perpsActiveAccountStatusAtom: {
      atom: () => atom({ details: testStore.get(activeSignerAtom) }),
      get: async () => ({
        canTrade: true,
        details: { signingMode: 'main', agentOk: false },
      }),
    },
    perpsCommonConfigPersistAtom: { get: async () => ({ perpConfigCommon }) },
    perpsActiveAccountAtom: {
      atom: () =>
        atom({ accountAddress: activeAddress, accountId: 'wallet-a' }),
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
    usePerpsActiveAccountStatusAtom: () => [
      {
        canTrade: true,
        details: useAtomValue(activeSignerAtom, { store: testStore }),
      },
    ],
    usePerpsActiveAccountEnableTradingModeAtom: () => [{}],
    usePerpsAccountLoadingInfoAtom: () => [{ selectAccountLoading: false }],
    usePerpsActiveAccountAtom: () => [
      {
        accountId: useAtomValue(activeSignerAtom, { store: testStore })
          .accountId,
        accountAddress: activeAddress,
      },
    ],
    usePerpsActiveAccountSummaryAtom: () => [{ accountAddress: accountA }],
    usePerpsActiveAssetAtom: () => [
      {
        coin: 'BTC',
        assetId: 0,
        universe: { szDecimals: 5, maxLeverage: 50 },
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
  '@onekeyhq/kit/src/components/AmountInput/AutoSizeAmountInput': {
    AutoSizeAmountInput: ({
      onExternalInput,
      editor,
      value,
      testID,
    }: {
      value: string;
      testID: string;
      editor?: typeof amountEditor;
      onExternalInput?: typeof externalAmountInput;
    }) => {
      amountEditor = editor;
      externalAmountInput = onExternalInput;
      return <span data-testid={testID}>{value}</span>;
    },
  },
  '../components/PerpActionButton': { PerpActionButton: Box },
  '@onekeyhq/kit/src/components/AmountKeypad': {
    AmountKeypadKeys: ({
      onKeyPress,
      size,
    }: {
      size: string;
      onKeyPress: (key: string) => boolean | void;
    }) => {
      pressAmountKey = onKeyPress;
      return (
        <button
          type="button"
          data-size={size}
          onClick={() => onKeyPress('backspace')}
        >
          Backspace
        </button>
      );
    },
    useAmountKeypadFit: () => ({
      keypadSize: 'default',
      onAmountAreaLayout: () => {},
    }),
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
  '@onekeyhq/kit/src/components/Token': { Token: Empty },
  '@onekeyhq/kit/src/views/Market/components/PerpsBadges': {
    PerpDexBadge: Empty,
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
    usePerpsOrderFormMarketDataFreshness: () => ({ isReady: quoteFresh }),
  },
  '../hooks/useShowDepositWithdrawModal': {
    useShowDepositWithdrawModal: () => ({
      showDepositWithdrawModal,
      isDepositDisabled: false,
    }),
  },
  '../hooks/useTradingPrice': {
    useTradingPrice: () => ({ midPrice, midPriceBN: new BigNumber(midPrice) }),
  },
  '../PerpsAccountSelectorProviderMirror': {
    PerpsAccountSelectorProviderMirror: Mirror,
  },
  '../PerpsProviderMirror': { PerpsProviderMirror: Mirror },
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
  mocks['@onekeyhq/shared/src/platformEnv'].default.isNativeAndroid = false;
  testStore.set(selectedWalletIdAtom, 'wallet-a');
  testStore.set(activeSignerAtom, {
    accountId: 'wallet-a',
    signingMode: 'main',
  });
  testStore.set(positionsAtom(), {
    accountAddress: activeAddress,
    activePositions: [],
  });
  route.params.addPositionAccountAddress = undefined;
  jest.clearAllMocks();
  getActiveAssetDataByCoin.mockReset();
  getMarketOrderReferencePrice.mockImplementation(async (coin) =>
    coin === 'BTC' ? midPrice : undefined,
  );
  quoteFresh = true;
  midPrice = '50000';
  maxTradeSize = '1';
  shortMaxTradeSize = undefined;
  exchangeLeverage = 10;
  exchangeMode = 'cross';
  selectedLeverage = 2;
  testStore.set(pendingLeverageAtom, {});
  testStore.set(publishedFrameAtom, undefined);
  markPx = undefined;
  skipOrderConfirm = false;
  setManualAmount('100');
  route.params.side = 'long';
  instrument.coin = 'BTC';
  getWarning.mockReturnValue(undefined);
});

function tapPercentage(view: ReturnType<typeof render>, percent: number) {
  const slider = view.getByRole('slider');
  const track = slider.firstElementChild as HTMLElement;
  jest
    .spyOn(track, 'getBoundingClientRect')
    .mockReturnValue({ width: 100, left: 0 } as DOMRect);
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

it.each([
  ['a page of the Perps tab', false, ETabRoutes.Perp, 'popToTop'],
  ['a modal over the Perps tab', true, ETabRoutes.Perp, 'popStack'],
  ['a modal over another tab', true, ETabRoutes.Home, 'switchTabAsync'],
] as const)(
  'goes on in the Perps tab after a Pro switch in %s',
  async (_page, modal, tab, exit) => {
    modalPage = modal;
    tabInFront = tab;
    const view = render(<PerpSimpleOrder />);
    try {
      mobileMode = 'pro';
      await act(async () => {
        view.rerender(<PerpSimpleOrder />);
      });
      expect(navigation.popStack.mock.calls).toHaveLength(
        exit === 'popStack' ? 1 : 0,
      );
      expect(navigation.popToTop.mock.calls).toHaveLength(
        exit === 'popToTop' ? 1 : 0,
      );
      expect(switchTabAsync.mock.calls.map(([to]: ETabRoutes[]) => to)).toEqual(
        exit === 'switchTabAsync' ? [ETabRoutes.Perp] : [],
      );
    } finally {
      mobileMode = 'simple';
      modalPage = true;
      tabInFront = ETabRoutes.Perp;
      view.unmount();
      jest.clearAllMocks();
    }
  },
);

function renderAndroidForm() {
  mocks['@onekeyhq/shared/src/platformEnv'].default.isNativeAndroid = true;
  measureSummary = undefined;
  const page = render(<PerpSimpleOrder />);
  const resizeBody = (height: number, width = 390) =>
    act(() => {
      OrderBody.mock.lastCall?.[0].onLayout?.({
        nativeEvent: { layout: { height, width } },
      });
    });
  const resizeSummary = (height: number, width = 350) =>
    act(() => measureSummary?.({ nativeEvent: { layout: { width, height } } }));
  return { page, resizeBody, resizeSummary };
}

it('keeps the slider, touch-down keys and action accessible as the form viewport resizes', () => {
  const { page, resizeBody } = renderAndroidForm();
  const viewport = page.getByTestId('scroll-viewport');
  const body = page.getByTestId('order-body');
  const action = () => page.getByTestId('perps-simple-submit');

  // The sheet can be shorter than the application window.
  resizeBody(180);
  expect(viewport.contains(page.getByTestId('perps-simple-amount'))).toBe(true);
  expect(viewport.contains(page.getByTestId('perps-simple-order-type'))).toBe(
    true,
  );
  expect(viewport.contains(page.getByRole('slider'))).toBe(false);
  expect(viewport.contains(page.getByText('Backspace'))).toBe(false);
  expect(viewport.contains(action())).toBe(false);
  expect(body.contains(action())).toBe(true);

  resizeBody(228);
  expect(body.contains(action())).toBe(true);
  // A tall window can still have a short Android split pane. Keep room for
  // all three summary rows, including the estimated liquidation price.
  resizeBody(600);
  expect(body.contains(action())).toBe(false);
  expect(page.getByText('Backspace').dataset.size).toBe('compact');
  resizeBody(680);
  expect(page.getByText('Backspace').dataset.size).toBe('default');
  resizeBody(460, 600);
  expect(body.contains(action())).toBe(true);
  resizeBody(508, 600);
  expect(body.contains(action())).toBe(true);
  resizeBody(508, 320);
  expect(body.contains(action())).toBe(false);
});

it('allows for wrapped Android summary rows without oscillating after reducing padding', () => {
  const { page, resizeBody, resizeSummary } = renderAndroidForm();
  const keys = page.getByText('Backspace');
  // At 650dp, ignoring the 8dp padding change would switch back to default.
  resizeBody(650);
  expect(keys.dataset.size).toBe('default');
  resizeSummary(148);
  expect(keys.dataset.size).toBe('compact');
  resizeSummary(140);
  expect(keys.dataset.size).toBe('compact');
  resizeSummary(112);
  expect(keys.dataset.size).toBe('default');
});

it('moves the Android keypad on summary overflow and restores it when the pane grows', () => {
  const { page, resizeBody, resizeSummary } = renderAndroidForm();
  const hasColumns = () =>
    page
      .getByTestId('order-body')
      .contains(page.getByTestId('perps-simple-submit'));

  resizeBody(500);
  resizeSummary(112);
  expect(hasColumns()).toBe(false);
  resizeSummary(140);
  expect(hasColumns()).toBe(true);
  resizeBody(548);
  resizeSummary(196, 167);
  expect(hasColumns()).toBe(true);
  // The narrower card wraps more lines. Only the full-width card determines fit.
  resizeBody(568);
  expect(hasColumns()).toBe(false);
  resizeBody(520);
  resizeSummary(140);
  expect(hasColumns()).toBe(false);
});

it('waits for the routed market before showing the order form', async () => {
  instrument.coin = 'ETH';
  const view = render(<PerpSimpleOrder />);
  expect(view.getByRole('progressbar')).toBeTruthy();
  expect(view.queryByTestId('perps-simple-submit')).toBeNull();
  await act(async () => {});
  expect(switchTradeInstrument).toHaveBeenCalledWith(
    expect.objectContaining({ coin: 'BTC', mode: 'perp' }),
  );

  instrument.coin = 'BTC';
  view.rerender(<PerpSimpleOrder />);
  expect(view.queryByRole('progressbar')).toBeNull();
  expect(view.getByTestId('perps-simple-submit').hasAttribute('disabled')).toBe(
    false,
  );
  expect(sdkOrder).not.toHaveBeenCalled();
});

it('holds an order until Perps has the account that the wallet shows', async () => {
  // Opened from the wallet right after its account was switched.
  testStore.set(selectedWalletIdAtom, 'wallet-b');
  const view = render(<PerpSimpleOrder />);
  await act(async () => {});
  const submit = () => view.getByTestId('perps-simple-submit');
  expect(submit().hasAttribute('disabled')).toBe(true);
  fireEvent.click(submit());
  await act(async () => {});
  expect(showOrderConfirmDialog).not.toHaveBeenCalled();
  expect(sdkOrder).not.toHaveBeenCalled();

  act(() =>
    testStore.set(activeSignerAtom, {
      accountId: 'wallet-b',
      signingMode: 'main',
    }),
  );
  expect(submit().hasAttribute('disabled')).toBe(false);
});

it.each([
  ['long', ETranslations.perp_long],
  ['short', ETranslations.perp_short],
])('shows the %s direction in the order header', (side, direction) => {
  route.params.side = side;
  const view = render(<PerpSimpleOrder />);
  const header = within(view.getByTestId('perps-simple-order-token-selector'));
  expect(header.getByText(`${direction} BTC`)).toBeTruthy();
});

it('shows initial loading only on the order action while keeping leverage and size locked', async () => {
  setManualAmount('');
  testStore.set(publishedFrameAtom, { ...buildAssetData(), coin: 'ETH' });
  const page = render(<PerpSimpleOrder />);
  const leverage = page.getByTestId('perps-simple-leverage');
  const slider = page.getByRole('slider');
  const action = page.getByTestId('perps-simple-submit');

  expect(leverage.hasAttribute('disabled')).toBe(true);
  expect(leverage.dataset.opacity).toBe('1');
  expect(slider.getAttribute('aria-disabled')).toBe('true');
  expect(slider.style.opacity).toBe('1');
  expect(action.dataset.loading).toBe('true');
  expect(action.textContent).toBe(ETranslations.tray_loading_title);
  expect(action.hasAttribute('disabled')).toBe(true);
  fireEvent.click(leverage);
  tapPercentage(page, 50);
  expect(showDialog).not.toHaveBeenCalled();
  expect(slider.getAttribute('aria-valuenow')).toBe('0');

  await publishAssetFrame();
  expect(leverage.hasAttribute('disabled')).toBe(false);
  expect(slider.getAttribute('aria-disabled')).toBe('false');
  expect(slider.style.opacity).toBe('1');
  expect(action.dataset.loading).toBe('false');
  expect(action.hasAttribute('disabled')).toBe(true);
});

it('paints the selected slider gradient over the light track color', () => {
  const view = render(<PerpSimpleOrder />);
  tapPercentage(view, 50);
  expect(view.getByTestId('segment-slider-fill').style.backgroundColor).toBe(
    'rgb(234, 234, 234)',
  );
});

it.each([
  ['light', ['#00000006', '#0000000f', '#00000016']],
  ['dark', ['#00000003', '#00000006', '#0000000f']],
] as const)(
  'uses the %s theme stops for the selected slider range',
  (variant, stops) => {
    const theme = jest
      .spyOn(
        mocks['@onekeyhq/kit/src/hooks/useThemeVariant'],
        'useThemeVariant',
      )
      .mockReturnValue(variant);
    const slider = jest.spyOn(
      mocks['../components/Simple/DottedSlider/DottedSlider'],
      'DottedSlider',
    );
    try {
      render(<PerpSimpleOrder />);
      expect(slider.mock.lastCall?.[0].fillColors).toEqual(stops);
    } finally {
      slider.mockRestore();
      theme.mockRestore();
    }
  },
);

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
  setManualAmount('');
  const view = render(<PerpSimpleOrder />);
  const depositLabel =
    ETranslations.perp_simple_insufficient_margin_top_up__action;
  tapPercentage(view, 50);
  fireEvent.click(view.getByRole('button', { name: depositLabel }));
  expect(showDepositWithdrawModal).toHaveBeenCalledWith('deposit');
  expect(mockTradeClick).not.toHaveBeenCalled();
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

it.each([
  ['usd', '25000.00'],
  ['margin', '2500.00'],
  ['token', '0.5'],
] as const)(
  'accepts native %s keypad input after moving the slider back to zero',
  (unit, selectedAmount) => {
    testStore.set(draftAtom(), {
      scope: `${accountA}:BTC`,
      side: 'long',
      source: 'percent',
      sizePercent: 50,
      inputUnit: unit,
    });
    const view = render(<PerpSimpleOrder />);
    const { getByText } = view;
    expect(getByText(selectedAmount)).toBeTruthy();

    tapPercentage(view, 0);
    expect(view.getByTestId('perps-simple-amount').textContent).toBe('');
    act(() => {
      // The second zero changes nothing but is still a key heard (a tick)
      for (const key of '007.25') expect(pressAmountKey(key)).toBe(true);
    });
    expect(view.getByTestId('perps-simple-amount').textContent).toBe('7.25');
  },
);

it('does not insert before a placeholder zero in an empty order', () => {
  setManualAmount('', 'margin');
  const view = render(<PerpSimpleOrder />);
  const amount = view.getByTestId('perps-simple-amount');
  act(() =>
    amountEditor?.onSelection({
      value: amount.textContent ?? '',
      start: 0,
      end: 0,
    }),
  );
  act(() => {
    pressAmountKey('5');
  });
  expect(amount.textContent).toBe('5');
});

it('accepts only redundant zeros beyond USD paste precision', () => {
  setManualAmount('', 'usd');
  const view = render(<PerpSimpleOrder />);
  const amount = view.getByTestId('perps-simple-amount');
  act(() => externalAmountInput?.({ type: 'paste', text: '123.4500' }));
  expect(amount.textContent).toBe('123.45');
  expect(amountEditor?.caret).toBe(6);
  act(() => amountEditor?.onSelection({ value: '123.45', start: 4, end: 6 }));
  act(() => externalAmountInput?.({ type: 'paste', text: '4510' }));
  expect(amount.textContent).toBe('123.45');
  act(() => externalAmountInput?.({ type: 'paste', text: '600' }));
  expect(amount.textContent).toBe('123.60');
  expect(amountEditor?.caret).toBe(6);
});

it('checks precision after joining the pasted fragment to the remaining digits', () => {
  setManualAmount('1.2', 'margin');
  const view = render(<PerpSimpleOrder />);
  const amount = view.getByTestId('perps-simple-amount');
  act(() => amountEditor?.onSelection({ value: '1.2', start: 2, end: 2 }));
  act(() => externalAmountInput?.({ type: 'paste', text: '00' }));
  expect(amount.textContent).toBe('1.2');
  act(() => externalAmountInput?.({ type: 'paste', text: '0' }));
  expect(amount.textContent).toBe('1.02');
  expect(amountEditor?.caret).toBe(3);
});

it('keeps the caret before remaining digits when trimming an unselected zero', () => {
  setManualAmount('1.20', 'usd');
  const view = render(<PerpSimpleOrder />);
  act(() => amountEditor?.onSelection({ value: '1.20', start: 2, end: 2 }));
  act(() => externalAmountInput?.({ type: 'paste', text: '3' }));
  expect(view.getByTestId('perps-simple-amount').textContent).toBe('1.32');
  expect(amountEditor?.caret).toBe(3);
});

it('collapses the selection when pasting the same order amount', () => {
  setManualAmount('123', 'margin');
  const view = render(<PerpSimpleOrder />);
  act(() => amountEditor?.onSelection({ value: '123', start: 0, end: 3 }));
  act(() => externalAmountInput?.({ type: 'paste', text: '123' }));
  act(() => {
    pressAmountKey('9');
  });
  expect(view.getByTestId('perps-simple-amount').textContent).toBe('1239');
});

it('pastes over just the selected digits of a Perps order', () => {
  setManualAmount('123', 'margin');
  const view = render(<PerpSimpleOrder />);
  act(() => amountEditor?.onSelection({ value: '123', start: 1, end: 2 }));
  act(() => externalAmountInput?.({ type: 'paste', text: '123' }));
  expect(view.getByTestId('perps-simple-amount').textContent).toBe('11233');
  act(() => externalAmountInput?.({ type: 'key', key: '9' }));
  expect(view.getByTestId('perps-simple-amount').textContent).toBe('112393');
});

it('clears and types before a Perps form echoes the cleared amount', () => {
  const { usePerpsAmountKeypad } = jest.requireActual<
    typeof import('../hooks/usePerpsAmountKeypad')
  >('../hooks/usePerpsAmountKeypad');
  const accept = jest.fn(() => true);
  const { result } = renderHook(() =>
    usePerpsAmountKeypad('123', accept, true, 2, 'ETH:usd'),
  );
  act(() => {
    result.current.inputProps.editor?.onSelection({
      value: '123',
      start: 1,
      end: 1,
    });
    result.current.keyProps.onClear();
    result.current.keyProps.onKeyPress('9');
  });
  expect(accept.mock.calls).toEqual([[''], ['9']]);
});

it('keeps the native editor attached while the order is locked', () => {
  const { usePerpsAmountKeypad } = jest.requireActual<
    typeof import('../hooks/usePerpsAmountKeypad')
  >('../hooks/usePerpsAmountKeypad');
  const accept = jest.fn(() => true);
  const { result, rerender } = renderHook(
    (enabled: boolean) =>
      usePerpsAmountKeypad('123', accept, enabled, 2, 'ETH:usd'),
    { initialProps: true },
  );
  act(() =>
    result.current.inputProps.editor?.onSelection({
      value: '123',
      start: 1,
      end: 1,
    }),
  );
  const queued = result.current;
  const deliver = () => {
    queued.inputProps.onExternalInput?.({ type: 'key', key: '9' });
    queued.inputProps.onExternalInput?.({ type: 'paste', text: '8' });
    queued.keyProps.onKeyPress('1');
    queued.keyProps.onClear();
  };
  rerender(false);
  act(deliver);
  expect(result.current.inputProps?.editor).toBeDefined();
  expect(result.current.inputProps.autoSize).toBe(false);
  act(() =>
    result.current.inputProps.onExternalInput?.({ type: 'key', key: '8' }),
  );
  expect(accept).not.toHaveBeenCalled();
  rerender(true);
  act(deliver);
  expect(accept).not.toHaveBeenCalled();
  act(() => {
    result.current.keyProps.onKeyPress('9');
  });
  expect(accept).toHaveBeenCalledWith('1923');
});

it('edits a native simple order in the middle and preserves the caret on rejection', () => {
  setManualAmount('123.45', 'margin');
  const view = render(<PerpSimpleOrder />);
  act(() => amountEditor?.onSelection({ value: '123.45', start: 5, end: 5 }));
  act(() => {
    expect(pressAmountKey('9')).toBe(false);
  });
  act(() => {
    pressAmountKey('backspace');
  });
  expect(view.getByTestId('perps-simple-amount').textContent).toBe('123.5');
});

it('checks native paste and hardware keys against the same order limits', () => {
  setManualAmount('123.45', 'margin');
  const view = render(<PerpSimpleOrder />);
  const amount = view.getByTestId('perps-simple-amount');
  act(() => amountEditor?.onSelection({ value: '123.45', start: 1, end: 3 }));
  act(() => externalAmountInput?.({ type: 'paste', text: '-123' }));
  act(() => externalAmountInput?.({ type: 'paste', text: '1.234' }));
  expect(amount.textContent).toBe('123.45');
  act(() => externalAmountInput?.({ type: 'key', key: '9' }));
  expect(amount.textContent).toBe('19.45');
  act(() => amountEditor?.onSelection({ value: '19.45', start: 0, end: 5 }));
  act(() => externalAmountInput?.({ type: 'paste', text: '56.78' }));
  expect(amount.textContent).toBe('56.78');
  act(() => {
    pressAmountKey('backspace');
  });
  expect(amount.textContent).toBe('56.7');
});

it('restores the manual draft when a native size drag is cancelled', () => {
  type IPan = {
    onBegin: (e: { x: number }) => void;
    onStart: (e: { x: number }) => void;
    onFinalize: (e: { x: number }, success: boolean) => void;
  };
  let pan: IPan;
  type ILayout = { nativeEvent: { layout: { width: number } } };
  let measure: (event: ILayout) => void;
  jest.doMock('react-native-gesture-handler', () => ({
    Gesture: jest.requireActual(
      'react-native-gesture-handler/lib/commonjs/handlers/gestures/gestureObjects',
    ).GestureObjects,
    GestureDetector: ({
      gesture,
      children,
    }: {
      gesture: { gestures: { handlers: IPan }[] };
      children: React.ReactElement<{ onLayout: (event: ILayout) => void }>;
    }) => {
      measure = children.props.onLayout;
      pan = gesture.gestures[0].handlers;
      return null;
    },
  }));
  jest.doMock('react-native-svg', () => ({
    __esModule: true,
    default: Empty,
    Path: Empty,
  }));
  jest.doMock(
    '../components/Simple/DottedSlider/DottedSliderTrack.native',
    () => ({ DottedSliderTrack: Empty }),
  );
  const { DottedSlider: NativeDottedSlider } = jest.requireActual<
    typeof import('../components/Simple/DottedSlider/DottedSlider.native')
  >('../components/Simple/DottedSlider/DottedSlider.native');
  const slider = jest
    .spyOn(
      mocks['../components/Simple/DottedSlider/DottedSlider'],
      'DottedSlider',
    )
    .mockImplementation((props) => <NativeDottedSlider {...props} />);
  try {
    const page = render(<PerpSimpleOrder />);
    const amount = page.getByTestId('perps-simple-amount');
    const original = testStore.get(draftAtom());
    expect(amount.textContent).toBe('100');
    act(() => {
      measure({ nativeEvent: { layout: { width: 128 } } });
      pan.onBegin({ x: 89 });
      pan.onStart({ x: 89 });
    });
    expect(amount.textContent).toBe('37500.00');
    act(() => pan.onFinalize({ x: 100 }, false));
    expect(amount.textContent).toBe('100');
    expect(testStore.get(draftAtom())).toEqual(original);
    expect(submitOrder).not.toHaveBeenCalled();
  } finally {
    slider.mockRestore();
  }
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

it('reports a limit click only once while confirmation is open', () => {
  const page = render(<PerpSimpleOrder />);
  fireEvent.click(page.getByTestId('perps-simple-order-type'));
  const submit = page.getByTestId('perps-simple-submit');
  fireEvent.click(submit);
  fireEvent.click(submit);
  expect(mockTradeClick).toHaveBeenCalledTimes(1);
  expect(mockTradeClick).toHaveBeenCalledWith({
    tradingUiMode: 'simple',
    validationState: 'valid',
  });
  expect(showOrderConfirmDialog).toHaveBeenCalledTimes(1);
});

it('reports a stale quote once without opening confirmation', () => {
  quoteFresh = false;
  const page = render(<PerpSimpleOrder />);
  fireEvent.click(page.getByTestId('perps-simple-submit'));
  expect(mockTradeClick).toHaveBeenCalledTimes(1);
  expect(mockTradeClick).toHaveBeenCalledWith({
    tradingUiMode: 'simple',
    validationState: 'invalid',
    localInvalidReason: 'marketDataUnavailable',
  });
  expect(showOrderConfirmDialog).not.toHaveBeenCalled();
});

describe('Easy orders at the exchange SDK', () => {
  const previousScope = globalThis.$onekeyIsInBackground;
  const readExchangeAsset = jest.fn();
  beforeEach(async () => {
    const { useHyperliquidActions } =
      await import('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/actions');
    const { ProviderJotaiContextHyperliquid, activeTradeInstrumentAtom } =
      await import('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms');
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
    readExchangePositions.mockReset().mockResolvedValue({
      assetPositions: [
        {
          position: {
            coin: 'BTC',
            szi: '2',
            leverage: { type: 'cross', value: 10 },
          },
        },
      ],
    });
    readExchangeAsset.mockReset().mockImplementation(async () => ({
      ...buildAssetData(),
      user: accountA,
    }));
    const exchange = createPerpsTestExchange({
      getSymbolMeta: jest.fn().mockResolvedValue({ assetId: 0, isSpot: false }),
      getActiveAssetDataByCoin: readExchangeAsset,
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
    actions.current.getOrderSigner.mockImplementation(
      result.current.current.getOrderSigner,
    );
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

  it.each(['parent', 'none'] as const)(
    'uses the nested stack state after a parent pop with a veto from %s',
    async (veto) => {
      skipOrderConfirm = true;
      const quote = Promise.withResolvers<string>();
      getMarketOrderReferencePrice.mockReturnValueOnce(quote.promise);
      const nav = createNavigationContainerRef<ParamListBase>();
      function PerpStack() {
        return (
          <TestStack>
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
      expect(sdkOrder).not.toHaveBeenCalled();
      await act(async () => {
        // Queue the quote continuation before React can deliver the pop's blur.
        quote.resolve('49000');
        await quote.promise;
        nav.dispatch({ ...StackActions.pop(), target: nav.getRootState().key });
        const state = nav.getRootState();
        expect(state.routes[state.index].name).toBe(
          veto === 'none' ? 'Home' : 'Perps',
        );
      });
      expect(sdkOrder).toHaveBeenCalledTimes(veto === 'none' ? 0 : 1);
    },
  );

  it('keeps the direct signer from the click while an Easy quote is pending', async () => {
    skipOrderConfirm = true;
    const quote = Promise.withResolvers<string>();
    getMarketOrderReferencePrice.mockReturnValueOnce(quote.promise);
    testStore.set(activeSignerAtom, {
      accountId: 'wallet-a',
      signingMode: 'agent',
    });
    const page = render(<PerpSimpleOrder />);
    fireEvent.click(page.getByTestId('perps-simple-submit'));
    expect(mockTradeClick).toHaveBeenCalledTimes(1);
    expect(mockTradeClick).toHaveBeenCalledWith({
      tradingUiMode: 'simple',
      validationState: 'valid',
    });
    expect(getMarketOrderReferencePrice).toHaveBeenCalledTimes(1);
    act(() =>
      testStore.set(activeSignerAtom, {
        accountId: 'wallet-a',
        signingMode: 'main',
      }),
    );
    await act(async () => quote.resolve('49000'));
    expect(orderOpen).toHaveBeenCalledWith(
      expect.objectContaining({
        expectedSigner: { accountId: 'wallet-a', mode: 'agent' },
      }),
    );
    expect(sdkOrder).not.toHaveBeenCalled();
  });

  it('discards a pending market quote after switching coins', async () => {
    skipOrderConfirm = true;
    const quote = Promise.withResolvers<string>();
    getMarketOrderReferencePrice.mockReturnValueOnce(quote.promise);
    const page = render(<PerpSimpleOrder />);
    fireEvent.click(page.getByTestId('perps-simple-submit'));
    instrument.coin = 'ETH';
    page.rerender(<PerpSimpleOrder />);
    await act(async () => quote.resolve('49000'));
    expect(sdkOrder).not.toHaveBeenCalled();
  });

  it('submits the full token lot at 100 percent despite fiat display rounding', async () => {
    midPrice = '10001';
    maxTradeSize = '0.001';
    testStore.set(draftAtom(), {
      scope: `${accountA}:BTC`,
      side: 'long',
      inputUnit: 'usd',
      source: 'percent',
      sizePercent: 100,
    });
    skipOrderConfirm = true;
    const page = render(<PerpSimpleOrder />);
    await act(async () =>
      fireEvent.click(page.getByTestId('perps-simple-submit')),
    );
    expect(perpsTestSdk.order).toHaveBeenCalledWith(
      expect.objectContaining({
        orders: [expect.objectContaining({ s: '0.001' })],
      }),
    );
  });

  function renderMarginOrder() {
    midPrice = '100';
    maxTradeSize = '20';
    setManualAmount('100', 'margin');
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

  async function expectOrderSize(
    page: ReturnType<typeof render>,
    size: string,
  ) {
    await submit(page);
    expect(sdkOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        orders: [expect.objectContaining({ s: size })],
      }),
    );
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
    },
  );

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

  it('sizes the order at 5× after an acknowledged 2× write is superseded', async () => {
    jest.useFakeTimers();
    try {
      const page = renderMarginOrder();
      await applySelectedLeverage(openLeverageDialog(page));
      exchangeLeverage = 5;
      getActiveAssetDataByCoin.mockResolvedValueOnce(buildAssetData());
      await publishAssetFrame();
      await act(async () => jest.advanceTimersByTimeAsync(11_999));
      await expectWaiting(page);
      expect(getActiveAssetDataByCoin).not.toHaveBeenCalled();

      await act(async () => jest.advanceTimersByTimeAsync(1));
      await expectOrderSize(page, '5');
      expect(getActiveAssetDataByCoin).toHaveBeenCalledWith({
        coin: 'BTC',
        user: accountA,
      });
    } finally {
      jest.useRealTimers();
    }
  });

  it('retries a failed leverage reconciliation and sizes the order at 5×', async () => {
    jest.useFakeTimers();
    try {
      const page = renderMarginOrder();
      await applySelectedLeverage(openLeverageDialog(page));
      exchangeLeverage = 5;
      await publishAssetFrame();
      getActiveAssetDataByCoin
        .mockRejectedValueOnce(new Error('REST unavailable'))
        .mockResolvedValue(buildAssetData());

      await act(async () => jest.advanceTimersByTimeAsync(12_000));
      await expectWaiting(page);
      await act(async () => jest.advanceTimersByTimeAsync(12_000));
      await expectOrderSize(page, '5');
    } finally {
      jest.useRealTimers();
    }
  });

  it('reconciles a changed REST target after an external write to 5×', async () => {
    jest.useFakeTimers();
    try {
      const page = renderMarginOrder();
      selectedLeverage = 3;
      await applySelectedLeverage(openLeverageDialog(page));
      exchangeLeverage = 2;
      getActiveAssetDataByCoin.mockResolvedValue(buildAssetData());
      await act(async () => jest.advanceTimersByTimeAsync(12_000));
      expect(page.getByTestId('perps-simple-leverage').textContent).toContain(
        '2×',
      );
      exchangeLeverage = 5;
      await publishAssetFrame();
      getActiveAssetDataByCoin.mockResolvedValue(buildAssetData());
      await expectWaiting(page);
      await act(async () => jest.advanceTimersByTimeAsync(12_000));
      await expectOrderSize(page, '5');
    } finally {
      jest.useRealTimers();
    }
  });

  it('reconciles a restored pending leverage after the second write is rejected', async () => {
    jest.useFakeTimers();
    try {
      const page = renderMarginOrder();
      await applySelectedLeverage(openLeverageDialog(page));
      await act(async () => jest.advanceTimersByTimeAsync(11_900));
      selectedLeverage = 3;
      const ack = Promise.withResolvers<unknown>();
      sdkUpdateLeverage.mockReturnValueOnce(ack.promise);
      await applySelectedLeverage(openLeverageDialog(page));
      exchangeLeverage = 5;
      await publishAssetFrame();
      getActiveAssetDataByCoin.mockResolvedValue(buildAssetData());
      await act(async () => jest.advanceTimersByTimeAsync(100));
      await act(async () =>
        ack.reject(
          Object.assign(new Error('exchange rejection'), {
            name: 'ApiRequestError',
            response: { status: 'err', response: 'exchange rejection' },
          }),
        ),
      );
      await expectWaiting(page);
      await act(async () => jest.advanceTimersByTimeAsync(12_000));
      await expectOrderSize(page, '5');
    } finally {
      jest.useRealTimers();
    }
  });

  it.each(['exchange rejection', 'signing failure'])(
    'restores the saved draft and prior leverage after %s',
    async (failure) => {
      const page = renderMarginOrder();
      act(() => setManualAmount('125', 'margin'));
      const ack = Promise.withResolvers<unknown>();
      sdkUpdateLeverage.mockReturnValueOnce(ack.promise);
      const dialog = openLeverageDialog(page);
      await applySelectedLeverage(dialog);
      await expectWaiting(page);
      await act(async () =>
        ack.reject(
          failure === 'exchange rejection'
            ? Object.assign(new Error(failure), {
                name: 'ApiRequestError',
                response: { status: 'err', response: failure },
              })
            : Object.assign(new Error(failure), {
                name: 'AbstractWalletError',
                cause: new OneKeyLocalError(failure),
              }),
        ),
      );
      fireEvent.click(dialog.getByText('Dismiss dialog'));
      expect(page.getByTestId('perps-simple-amount').textContent).toBe('125');
      await submit(page);
      expect(sdkOrder).toHaveBeenCalledWith(
        expect.objectContaining({
          orders: [expect.objectContaining({ s: '12.5' })],
        }),
      );
    },
  );

  describe('an interrupted leverage write', () => {
    afterEach(() => {
      jest.useRealTimers();
    });

    async function interruptLeverageWrite() {
      jest.useFakeTimers();
      sdkUpdateLeverage.mockRejectedValueOnce(
        Object.assign(new TypeError('Response body interrupted'), {
          name: 'HttpRequestError',
        }),
      );
      const page = renderMarginOrder();
      const dialog = openLeverageDialog(page);
      await applySelectedLeverage(dialog);
      fireEvent.click(dialog.getByText('Dismiss dialog'));
      return page;
    }

    it('sizes at 2× on the target WS frame without a REST read', async () => {
      const page = await interruptLeverageWrite();
      await expectWaiting(page);
      exchangeLeverage = 2;
      await publishAssetFrame();
      await expectOrderSize(page, '2');
      await act(async () => jest.advanceTimersByTimeAsync(12_000));
      expect(fetchL2BookByCoin).not.toHaveBeenCalled();
      expect(getActiveAssetDataByCoin).not.toHaveBeenCalled();
    });

    it('sizes at the unchanged 10× after the 12-second REST reconciliation', async () => {
      const page = await interruptLeverageWrite();
      await publishAssetFrame();
      getActiveAssetDataByCoin.mockResolvedValueOnce(buildAssetData());
      await act(async () => jest.advanceTimersByTimeAsync(11_999));
      await expectWaiting(page);
      expect(getActiveAssetDataByCoin).not.toHaveBeenCalled();
      await act(async () => jest.advanceTimersByTimeAsync(1));
      await expectOrderSize(page, '10');
      expect(getActiveAssetDataByCoin).toHaveBeenCalledWith({
        coin: 'BTC',
        user: accountA,
      });
    });
  });

  it.each([true, false])(
    'keeps a reviewed size out of the SDK after leverage changes during the quote (skip confirmation: %s)',
    async (direct) => {
      midPrice = '100';
      maxTradeSize = '20';
      setManualAmount('100', 'margin');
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
      expect(mocks['@onekeyhq/components'].Toast.error).toHaveBeenCalled();
      mocks['@onekeyhq/components'].Toast.error.mockClear();
      dialog?.unmount();
      page.unmount();
    },
  );

  it.each([
    [false, 'leverage'],
    [true, 'mode'],
    [true, 'offline'],
  ] as const)(
    'checks the exchange before signing (skip confirmation: %s, change: %s)',
    async (direct, change) => {
      midPrice = '100';
      skipOrderConfirm = direct;
      await publishAssetFrame();
      const { page, dialog } = direct
        ? { page: render(<PerpSimpleOrder />), dialog: undefined }
        : await reviewWithDialog();
      // Keep the websocket frame unchanged while the exchange changes independently.
      if (change === 'leverage') exchangeLeverage = 5;
      if (change === 'mode') exchangeMode = 'isolated';
      if (change === 'offline')
        readExchangeAsset.mockRejectedValueOnce(new Error('offline'));
      const button = (dialog ?? page).getByTestId(
        direct ? 'perps-simple-submit' : 'perp-btn',
      );
      await act(async () => fireEvent.click(button));
      expect(readExchangeAsset).toHaveBeenCalledWith({
        coin: 'BTC',
        user: accountA,
      });
      expect(sdkOrder).not.toHaveBeenCalled();
      exchangeLeverage = 10;
      exchangeMode = 'cross';
      dialog?.unmount();
      const retryButton = direct
        ? button
        : (await reviewWithDialog('market', page)).dialog.getByTestId(
            'perp-btn',
          );
      await act(async () => fireEvent.click(retryButton));
      expect(sdkOrder).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    [false, '85'],
    [true, '85'],
    [true, undefined],
  ] as const)(
    'retries the $10 draft with skip confirmation %s after a BTC quote of %s',
    async (direct, firstQuote) => {
      midPrice = '100';
      setManualAmount('10');
      skipOrderConfirm = direct;
      const quotes = new Map([
        ['BTC', firstQuote],
        ['ETH', '200'],
      ]);
      getMarketOrderReferencePrice.mockImplementation(async (coin) =>
        quotes.get(coin),
      );
      const { page, dialog } = direct
        ? { page: render(<PerpSimpleOrder />), dialog: undefined }
        : await reviewWithDialog();
      const button = (dialog ?? page).getByTestId(
        direct ? 'perps-simple-submit' : 'perp-btn',
      );
      await act(async () => fireEvent.click(button));
      expect(sdkOrder).not.toHaveBeenCalled();
      expect(mocks['@onekeyhq/components'].Toast.error).toHaveBeenCalledWith({
        title: firstQuote
          ? `${ETranslations.perp_simple_minimum_order_value__msg} $10`
          : ETranslations.perp_offline,
      });
      expect(page.getByText('10')).toBeTruthy();

      quotes.set('BTC', '120');
      await act(async () => fireEvent.click(button));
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
    },
  );

  it.each([false, true])(
    'commits the cleared Android amount before leaving once (direct=%s)',
    async (direct) => {
      mocks['@onekeyhq/shared/src/platformEnv'].default.isNativeAndroid = true;
      skipOrderConfirm = direct;
      const { page, dialog } = direct
        ? { page: render(<PerpSimpleOrder />), dialog: undefined }
        : await reviewWithDialog();
      const amount = page.getByTestId('perps-simple-amount');
      if (!direct) closeSettings.mockImplementationOnce(() => {});
      let atExit: string | null | undefined;
      navigation.replace.mockImplementationOnce(() => {
        atExit = amount.textContent;
      });
      const button = (dialog ?? page).getByTestId(
        direct ? 'perps-simple-submit' : 'perp-btn',
      );
      await act(async () => fireEvent.click(button));
      expect(sdkOrder).toHaveBeenCalledTimes(1);
      if (!direct) {
        const finishDismiss = closeSettings.mock.lastCall?.[0];
        expect(finishDismiss).toBeDefined();
        expect(navigation.replace).not.toHaveBeenCalled();
        expect(testStore.get(draftAtom())).toBeDefined();
        act(() => finishDismiss?.());
      }
      expect(navigation.replace).toHaveBeenCalledTimes(1);
      expect(atExit).toBe('');
      expect(amount.closest('[data-collapsable="false"]')).toBeTruthy();
    },
  );

  it('does not leave the Android ticket after a cancelled confirmation', async () => {
    mocks['@onekeyhq/shared/src/platformEnv'].default.isNativeAndroid = true;
    const { dialog } = await reviewWithDialog();
    await act(async () => fireEvent.click(dialog.getByText('Dismiss dialog')));
    expect(navigation.replace).not.toHaveBeenCalled();
    expect(sdkOrder).not.toHaveBeenCalled();
    expect(testStore.get(draftAtom())).toBeDefined();
  });

  it('sends one opening order for two confirms while the market quote is pending', async () => {
    const quote = Promise.withResolvers<string>();
    getMarketOrderReferencePrice.mockReturnValue(quote.promise);
    const { dialog } = await reviewWithDialog();
    const confirm = dialog.getByTestId('perp-btn');
    act(() => {
      fireEvent.click(confirm);
      fireEvent.click(confirm);
    });
    await act(async () => quote.resolve(midPrice));
    expect(sdkOrder).toHaveBeenCalledTimes(1);
  });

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

  const crossed = { title: ETranslations.target_market_data_changed__msg };
  const equal = { message: ETranslations.perps_trigger_price_equal_current };
  const unavailable = { title: ETranslations.provider_unavailable };
  it.each([
    ['perp', 'long', true, ['50001'], crossed],
    ['spot', 'short', false, ['49999'], crossed],
    ['perp', 'short', false, ['50002'], undefined],
    ['spot', 'long', true, ['50001', '49998'], undefined],
    ['perp', 'long', true, ['50000'], equal],
    ['spot', 'short', true, [''], unavailable],
    ['perp', 'long', undefined, ['50001'], undefined],
  ] as const)(
    'checks the reviewed Pro TWAP trigger on %s %s (above: %s, marks: %j)',
    async (mode, side, expectedTwapTriggerAbove, marks, error) => {
      const { showOrderConfirmDialog: show } = jest.requireActual<
        typeof import('../components/TradingPanel/modals/OrderConfirmModal')
      >('../components/TradingPanel/modals/OrderConfirmModal');
      const hooks = mocks['../hooks'];
      jest.doMock('../hooks/useTradingCalculationsForSide', () => hooks);
      const { useOrderConfirm } = jest.requireActual<
        typeof import('../hooks/useOrderConfirm')
      >('../hooks/useOrderConfirm');
      jest.spyOn(hooks, 'useOrderConfirm').mockImplementation(useOrderConfirm);
      const context =
        mocks['@onekeyhq/kit/src/states/jotai/contexts/hyperliquid'];
      const twapTriggerPrice =
        expectedTwapTriggerAbove === undefined ? '' : '50000';
      jest
        .spyOn(context, 'useActiveTradeInstrumentAtom')
        .mockReturnValue([{ ...instrument, mode }]);
      jest.spyOn(context, 'useTradingFormAtom').mockReturnValue([
        {
          type: 'market',
          orderMode: 'twap',
          side,
          twapTriggerPrice,
          twapDurationMinutes: '5',
        },
      ]);
      submitOrder.mockResolvedValue(undefined);
      testStore.set(twapMarkAtom, expectedTwapTriggerAbove ? '49999' : '50001');
      show({
        sourcePage: { hostKey: 'main-host', ownerKey: 'perps-page' },
        intl: createIntl({ locale: 'en', onError: () => {} }),
        expectedAccountAddress: accountA,
        overrideSide: side,
        expectedTwapTriggerAbove,
      });
      const dialog = render(<>{dialogContent}</>);
      for (const mark of marks) {
        act(() => testStore.set(twapMarkAtom, mark));
      }
      await act(async () => fireEvent.click(dialog.getByTestId('perp-btn')));
      if (error) {
        expect(submitOrder).not.toHaveBeenCalled();
        expect(actions.current.resetTradingForm).not.toHaveBeenCalled();
        expect(mocks['@onekeyhq/components'].Toast.error).toHaveBeenCalledWith(
          expect.objectContaining(error),
        );
      } else {
        expect(submitOrder).toHaveBeenCalledTimes(1);
        expect(submitOrder).toHaveBeenCalledWith(
          expect.objectContaining({
            twapTriggerAbove: expectedTwapTriggerAbove,
            formData: expect.objectContaining({ side, twapTriggerPrice }),
          }),
        );
      }
    },
  );

  it('confirms the displayed Pro slider quantity for the selected side', async () => {
    const { showOrderConfirmDialog: show } = jest.requireActual<
      typeof import('../components/TradingPanel/modals/OrderConfirmModal')
    >('../components/TradingPanel/modals/OrderConfirmModal');
    const hooks = mocks['../hooks'];
    const context =
      mocks['@onekeyhq/kit/src/states/jotai/contexts/hyperliquid'];
    const confirmation = { isSubmitting: false, handleConfirm: jest.fn() };
    const computedSizeForSide = new BigNumber(50);
    jest.spyOn(hooks, 'useOrderConfirm').mockReturnValue(confirmation);
    jest.spyOn(hooks, 'useTradingCalculationsForSide').mockReturnValue({
      computedSizeForSide,
      orderValue: computedSizeForSide.times(midPrice),
    });
    const form = {
      type: 'market',
      side: 'long',
      sizeInputMode: 'slider',
      sizePercent: 25,
    };
    jest.spyOn(context, 'useTradingFormAtom').mockReturnValue([form]);
    show({
      sourcePage: { hostKey: 'main-host', ownerKey: 'perps-page' },
      intl: createIntl({ locale: 'en', onError: () => {} }),
      expectedAccountAddress: accountA,
      overrideSide: 'short',
    });
    const dialog = render(<>{dialogContent}</>);
    expect(dialog.getByText('50.00000 BTC')).toBeTruthy();
    await act(async () => fireEvent.click(dialog.getByTestId('perp-btn')));
    expect(confirmation.handleConfirm).toHaveBeenCalledWith('short', '50');
  });

  it.each([
    ['refresh', true],
    ['wallet', true],
    ['mode', true],
    ['wallet', false],
    ['mode', false],
  ] as const)(
    'only submits a Pro limit order for the reviewed signer after a same-address %s update (UI synced: %s)',
    async (change, synced) => {
      const { showOrderConfirmDialog: show } = jest.requireActual<
        typeof import('../components/TradingPanel/modals/OrderConfirmModal')
      >('../components/TradingPanel/modals/OrderConfirmModal');
      const { tradingFormAtom } =
        await import('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms');
      testStore.set(activeSignerAtom, {
        accountId: change === 'wallet' ? 'wallet-b' : 'wallet-a',
        signingMode: change === 'mode' ? 'agent' : 'main',
      });
      show({
        sourcePage: { hostKey: 'main-host', ownerKey: 'perps-page' },
        intl: createIntl({ locale: 'en', onError: () => {} }),
        expectedCoin: 'BTC',
        expectedAccountAddress: accountA,
        formData: {
          ...testStore.get(tradingFormAtom()),
          type: 'limit',
          price: '52000',
          size: '0.00192',
        },
      });
      const dialog = render(<>{dialogContent}</>);
      const confirm = dialog.getByTestId('perp-btn');
      if (change === 'wallet' && !synced) {
        // A partially updated page must block locally. When both UI mirrors
        // still agree on B, the original background signer check must hold.
        expect(confirm.hasAttribute('disabled')).toBe(true);
        await act(async () => fireEvent.click(confirm));
        expect(orderOpen).not.toHaveBeenCalled();
        act(() => testStore.set(selectedWalletIdAtom, 'wallet-b'));
        expect(confirm.hasAttribute('disabled')).toBe(false);
      }
      // The background already uses wallet-a/main. Extension pages can
      // receive that update after the user presses Confirm.
      if (synced) {
        await act(async () =>
          testStore.set(activeSignerAtom, {
            accountId: 'wallet-a',
            signingMode: 'main',
          }),
        );
      }
      expect(confirm.isConnected).toBe(!synced || change === 'refresh');
      await act(async () => fireEvent.click(confirm));
      expect(orderOpen).toHaveBeenCalledTimes(
        !synced || change === 'refresh' ? 1 : 0,
      );
      expect(sdkOrder).toHaveBeenCalledTimes(change === 'refresh' ? 1 : 0);
      expect(dialog.queryByTestId('perp-btn')).toBeNull();
    },
  );

  it.each(['wallet switch', 'dialog dismissal'])(
    'invalidates a reviewed Easy order after %s while its quote is pending',
    async (reason) => {
      const quote = Promise.withResolvers<string>();
      getMarketOrderReferencePrice.mockReturnValueOnce(quote.promise);
      const { page, dialog } = await reviewWithDialog();
      await act(async () => fireEvent.click(dialog.getByTestId('perp-btn')));
      if (reason === 'wallet switch')
        act(() => testStore.set(selectedWalletIdAtom, 'wallet-b'));
      else fireEvent.click(dialog.getByText('Dismiss dialog'));
      await act(async () => quote.resolve('50000'));
      expect(sdkOrder).not.toHaveBeenCalled();
      if (reason === 'wallet switch')
        expect(
          page.getByTestId('perps-simple-submit').hasAttribute('disabled'),
        ).toBe(true);
    },
  );

  it.each([
    [true, '0'],
    [false, '-2'],
  ] as const)(
    'blocks an add when the exchange position changes during submission (direct: %s, size: %s)',
    async (direct, szi) => {
      skipOrderConfirm = direct;
      route.params.addPositionAccountAddress = activeAddress;
      const position = {
        coin: 'BTC',
        szi: '2',
      } as import('@onekeyhq/shared/types/hyperliquid').IPerpsAssetPosition['position'];
      testStore.set(positionsAtom(), {
        accountAddress: activeAddress,
        activePositions: [{ type: 'oneWay', position }],
      });
      const response = Promise.withResolvers<unknown>();
      readExchangePositions.mockReturnValueOnce(response.promise);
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
      expect(readExchangePositions).toHaveBeenCalledWith({
        user: activeAddress,
        dex: undefined,
      });
      await act(async () =>
        response.resolve({
          assetPositions:
            szi === '0'
              ? []
              : [
                  {
                    position: {
                      coin: 'BTC',
                      szi,
                      leverage: { type: 'cross', value: 10 },
                    },
                  },
                ],
        }),
      );
      expect(sdkOrder).not.toHaveBeenCalled();
    },
  );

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
      dispatched.push(sdkOrder.mock.calls.length);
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
    expect(sdkOrder).toHaveBeenCalledTimes(1);
    expect(mocks['@onekeyhq/components'].Toast.error).toHaveBeenCalledWith({
      title: ETranslations.position_or_account_changed__msg,
    });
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
    await result.current.current.updateAllDexsClearinghouseState(
      {
        user,
        clearinghouseStates: [['', { assetPositions: [] }]],
      } as unknown as IFrame,
      getPerpsPositionSession(),
    );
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

it('expires empty Perps callbacks across unit and asset changes even if the same unit returns', () => {
  const { usePerpsAmountKeypad } = jest.requireActual<
    typeof import('../hooks/usePerpsAmountKeypad')
  >('../hooks/usePerpsAmountKeypad');
  const accept = jest.fn(() => true);
  const { result, rerender } = renderHook(
    (scope: string) => usePerpsAmountKeypad('', accept, true, 2, scope),
    { initialProps: 'ETH:usd' },
  );
  for (const scope of ['ETH:token', 'BTC:token', 'ETH:usd']) {
    const old = result.current;
    rerender(scope);
    act(() => {
      old.inputProps.onExternalInput?.({ type: 'key', key: '5' });
      old.inputProps.onExternalInput?.({ type: 'paste', text: '9' });
      old.keyProps.onKeyPress('1');
    });
  }
  expect(accept).not.toHaveBeenCalled();
  act(() =>
    result.current.inputProps.onExternalInput?.({ type: 'key', key: '5' }),
  );
  expect(accept).toHaveBeenCalledWith('5');
});
