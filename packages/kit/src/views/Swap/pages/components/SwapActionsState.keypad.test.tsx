/** @jest-environment jsdom */

import { forwardRef } from 'react';
import type { PropsWithChildren, ReactNode, Ref } from 'react';

import { act, render, screen } from '@testing-library/react';
import { createStore } from 'jotai';

import type { IElement } from '@onekeyhq/components';
import type { IPrivacyRegionCheck } from '@onekeyhq/kit/src/hooks/usePrivacyRegionCheck';
import {
  ProviderJotaiContextSwap,
  swapFromTokenAmountAtom,
  swapInitialSelectedTokensSyncedAtom,
  swapQuoteEventCompletedAtom,
  swapSelectFromTokenAtom,
  swapSelectToTokenAtom,
  swapSelectedFromTokenBalanceAtom,
  swapSelectedTokenBalanceMetaAtom,
  swapToTokenAmountAtom,
  swapTypeSwitchAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/swap/atoms';
import { ESwapTabSwitchType } from '@onekeyhq/shared/types/swap/types';

import { SwapTestIDs } from '../../testIDs';

import {
  SWAP_KEYPAD_SPACING,
  SwapAmountKeypadContext,
  SwapKeypadFormContext,
  createSwapAmountKeypadStore,
} from './SwapAmountKeypadContext';

import type { ISwapKeypadSpacing } from './SwapAmountKeypadContext';
import type { SharedValue } from 'react-native-reanimated';

const SPACE_TOKENS: Record<string, number> = {
  $0: 0,
  $px: 1,
  '$0.5': 2,
  $1: 4,
  '$1.5': 6,
  $2: 8,
  '$2.5': 10,
  $3: 12,
  '$3.5': 14,
  $4: 16,
  '$4.5': 18,
  $5: 20,
  $6: 24,
  '$-2': -8,
};

function toPx(token: string | number | undefined): number {
  if (token === undefined) return 0;
  return typeof token === 'number' ? token : (SPACE_TOKENS[token] ?? 0);
}

function measureFlowHeight(node: HTMLElement): number {
  return measureBoxHeight(node) + Number(node.dataset.my ?? 0) * 2;
}

function measureBoxHeight(node: HTMLElement): number {
  const pt = Number(node.dataset.pt ?? 0);
  const pb = Number(node.dataset.pb ?? 0);
  if (node.dataset.h !== undefined) return pt + Number(node.dataset.h) + pb;
  if (node.dataset.axis !== 'y') return pt + 24 + pb;
  const gap = Number(node.dataset.gap ?? 0);
  const children = Array.from(node.children).filter(
    (child): child is HTMLElement => child instanceof HTMLElement,
  );
  const contentHeight = children.reduce(
    (sum, child) => sum + measureFlowHeight(child),
    0,
  );
  return pt + contentHeight + Math.max(0, children.length - 1) * gap + pb;
}

function measureOffsetTop(target: HTMLElement, ancestor: HTMLElement): number {
  let offset = 0;
  let current: HTMLElement | null = target;
  while (current && current !== ancestor) {
    const parent: HTMLElement | null = current.parentElement;
    if (!parent) break;
    offset += Number(parent.dataset.pt ?? 0) + Number(current.dataset.my ?? 0);
    if (parent.dataset.axis === 'y') {
      const gap = Number(parent.dataset.gap ?? 0);
      for (const sibling of Array.from(parent.children)) {
        if (sibling === current) break;
        if (sibling instanceof HTMLElement) {
          offset += measureFlowHeight(sibling) + gap;
        }
      }
    }
    current = parent;
  }
  return offset;
}

function mockAutoStub(overrides: Record<string, unknown> = {}) {
  const stub = () => null;
  return new Proxy(overrides, {
    get: (target, key): unknown => {
      if (key === '__esModule') return true;
      if (key === 'then') return undefined;
      return typeof key === 'string' && key in target ? target[key] : stub;
    },
  });
}

type IRowLayout = (event: {
  nativeEvent: { layout: { height: number } };
}) => void;

let mockWindowHeight = 782;
const mockFormTop = 100;
let mockBodyElement: HTMLElement | null = null;
let mockBodyLayout: IRowLayout | undefined;
let mockMeasureRoot: HTMLElement | null = null;
const mockLayoutHandlers = new Map<HTMLElement, IRowLayout>();
let mockBodyStyle: (() => { transform?: { translateY: number }[] }) | undefined;
let mockIsModalPage = false;
let mockMd = true;
let mockRecipientInputVisible = false;
let mockSavingsHeight = 0;

function assignRef<T>(ref: Ref<T> | undefined, value: T | null) {
  if (!ref) return;
  if (typeof ref === 'function') ref(value);
  else (ref as { current: T | null }).current = value;
}

jest.mock('react-native', () => ({
  BackHandler: { addEventListener: () => ({ remove: jest.fn() }) },
  Keyboard: { dismiss: jest.fn() },
  Platform: {
    OS: 'ios',
    select: (spec: Record<string, unknown>) => spec.ios ?? spec.default,
  },
  StyleSheet: {
    absoluteFill: {},
    hairlineWidth: 1,
    create: (styles: unknown) => styles,
  },
  Text: ({ children }: PropsWithChildren) => <span>{children}</span>,
  TextInput: () => <input data-testid="recipient-native-input" />,
  View: ({ children }: PropsWithChildren) => (
    <div data-axis="y">{children}</div>
  ),
  useWindowDimensions: () => ({ width: 393, height: mockWindowHeight }),
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('react-native-gesture-handler', () => mockAutoStub());
jest.mock('react-native-safe-area-context', () => ({
  initialWindowMetrics: { insets: { top: 59, right: 0, bottom: 34, left: 0 } },
}));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: {
    View: ({ children }: PropsWithChildren) => (
      <div data-axis="y">{children}</div>
    ),
  },
  Easing: { bezier: () => undefined },
  useAnimatedStyle: (
    style: () => {
      opacity?: number;
      marginTop?: number;
      transform?: { translateY: number }[];
    },
  ) => {
    const sample = style();
    if (!('marginTop' in sample) && !('opacity' in sample)) {
      mockBodyStyle = style;
    }
    return {};
  },
  useReducedMotion: () => true,
  useSharedValue: (value: unknown) =>
    jest.requireActual<typeof import('react')>('react').useRef({ value })
      .current,
  withTiming: (value: unknown) => value,
}));
jest.mock('@onekeyfe/react-native-native-overlay', () => ({
  OverlayView: () => null,
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: true, isNativeAndroid: false, isNativeIOS: true },
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openUrlExternal: jest.fn(),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  ...jest.requireActual<
    typeof import('@onekeyhq/kit-bg/src/states/jotai/atoms')
  >('@onekeyhq/kit-bg/src/states/jotai/atoms'),
  useCurrencyPersistAtom: () => [{ currencyMap: {} }],
  useInAppNotificationAtom: () => [{}, jest.fn()],
  useSettingsAtom: () => [
    {
      swapIncognitoMode: true,
      swapEnableRecipientAddress: false,
      swapToAnotherAccountSwitchOn: false,
    },
    jest.fn(),
  ],
  useSettingsPersistAtom: () => [{ currencyInfo: { id: 'usd', symbol: '$' } }],
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/swap/actions', () => ({
  useSwapActions: () => ({ current: mockAutoStub() }),
}));

jest.mock('@onekeyhq/components', () => {
  type IBoxProps = PropsWithChildren<{
    gap?: string | number;
    pt?: string | number;
    pb?: string | number;
    my?: string | number;
    height?: number;
    testID?: string;
    onLayout?: IRowLayout;
  }>;
  const createAxisBox = (axis: 'x' | 'y') =>
    forwardRef<HTMLElement, IBoxProps>(function AxisBox(
      { children, gap, pt, pb, my, height, testID, onLayout },
      ref,
    ) {
      return (
        <div
          data-testid={testID}
          data-axis={axis}
          data-gap={gap !== undefined ? String(toPx(gap)) : undefined}
          data-pt={pt !== undefined ? String(toPx(pt)) : undefined}
          data-pb={pb !== undefined ? String(toPx(pb)) : undefined}
          data-my={my !== undefined ? String(toPx(my)) : undefined}
          data-h={height !== undefined ? String(height) : undefined}
          ref={(node) => {
            if (!node) {
              assignRef(ref, null);
              return;
            }
            if (onLayout) {
              mockLayoutHandlers.set(node, onLayout);
            } else {
              mockLayoutHandlers.delete(node);
            }
            if (axis === 'y' && gap !== undefined && onLayout) {
              mockBodyElement = node;
              mockBodyLayout = onLayout;
            }
            assignRef(
              ref,
              Object.assign(node, {
                measureInWindow: (
                  report: (x: number, y: number, w: number, h: number) => void,
                ) => report(0, mockFormTop, 353, 0),
              }),
            );
          }}
        >
          {children}
        </div>
      );
    });
  const VerticalBox = createAxisBox('y');
  const HorizontalBox = createAxisBox('x');
  const Button = forwardRef<
    HTMLButtonElement,
    PropsWithChildren<{ testID?: string; onPress?: () => void }>
  >(function MockButton({ children, testID, onPress }, ref) {
    return (
      <button
        type="button"
        data-testid={testID}
        data-axis="x"
        data-h="50"
        onClick={onPress}
        ref={(node) => {
          if (!node) {
            assignRef(ref, null);
            return;
          }
          assignRef(
            ref,
            Object.assign(node, {
              measure: jest.fn(),
              measureInWindow: (
                report: (x: number, y: number, w: number, h: number) => void,
              ) => {
                const root = mockMeasureRoot ?? mockBodyElement;
                const y = root
                  ? mockFormTop + measureOffsetTop(node, root)
                  : mockFormTop;
                report(0, y, 353, 50);
              },
              measureLayout: (
                parent: unknown,
                report: (x: number, y: number, w: number, h: number) => void,
              ) => {
                const ancestor =
                  parent instanceof HTMLElement ? parent : mockBodyElement;
                report(
                  0,
                  ancestor ? measureOffsetTop(node, ancestor) : 0,
                  353,
                  50,
                );
              },
            }) as unknown as HTMLButtonElement,
          );
        }}
      >
        {children}
      </button>
    );
  });
  return mockAutoStub({
    BUTTON_DISABLED_COLORS: { bg: '$bgDisabled', color: '$textDisabled' },
    DESKTOP_MODE_UI_PAGE_BORDER_WIDTH: 1,
    Button,
    ESwitchSize: { extraSmall: 'extraSmall' },
    IconButton: ({ testID }: { testID?: string }) => (
      <button
        type="button"
        aria-label={testID ?? 'icon-button'}
        data-testid={testID}
        data-h="44"
      />
    ),
    Notice: ({
      testID,
      description,
    }: {
      testID?: string;
      description?: string;
    }) => (
      <div data-testid={testID} data-axis="x" data-h="56">
        {description}
      </div>
    ),
    Page: { Footer: () => null },
    Popover: ({ renderTrigger }: { renderTrigger?: ReactNode }) => (
      <>{renderTrigger}</>
    ),
    SizableText: ({ children }: PropsWithChildren) => <span>{children}</span>,
    Stack: VerticalBox,
    Switch: () => <input type="checkbox" />,
    Tooltip: ({ renderTrigger }: { renderTrigger?: ReactNode }) => (
      <>{renderTrigger}</>
    ),
    XStack: HorizontalBox,
    YStack: VerticalBox,
    getFontSize: () => 28,
    getIsTabletWindow: () => false,
    mountImperativeOverlay: () => ({ update: jest.fn(), destroy: jest.fn() }),
    s: (value: number) => value,
    useAmountEditor: () => ({ fieldRef: { current: null }, reset: jest.fn() }),
    useIsOverlayPage: () => mockIsModalPage,
    useMedia: () => ({ gtMd: !mockMd, md: mockMd }),
    usePopoverContext: () => ({ closePopover: jest.fn() }),
    useSelectionColor: () => '#000000',
    useTheme: () => ({
      borderSubdued: { val: '#cccccc' },
      text: { val: '#000000' },
      textPlaceholder: { val: '#888888' },
    }),
  });
});

jest.mock('@onekeyhq/kit/src/components/AmountKeypad', () =>
  mockAutoStub({
    AMOUNT_KEYPAD_BOTTOM_ROOM: 0,
    AMOUNT_KEYPAD_MIN_ROW_HEIGHT: 40,
    AMOUNT_KEYPAD_RAISED_EDGE: {},
    AMOUNT_KEYPAD_SLOT_ROOM: { default: 74, compact: 64 },
    AmountRejectShake: ({ children }: PropsWithChildren) => <>{children}</>,
  }),
);
jest.mock('@onekeyhq/kit/src/components/AmountInput', () => ({
  AmountInput: () => <div data-axis="x" data-h="72" />,
}));
jest.mock(
  '@onekeyhq/kit/src/hooks/useAppNavigation',
  () => () => mockAutoStub(),
);
jest.mock('@onekeyhq/kit/src/hooks/usePrivacyRegionCheck', () => ({
  usePrivacyRegionCheck: () => ({ status: undefined, isChecking: false }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => false,
}));
jest.mock('@onekeyhq/kit/src/hooks/useThemeVariant', () => ({
  useThemeVariant: () => 'light',
}));
jest.mock('../../hooks/useSettledSwapRecipientRequired', () => ({
  useSettledSwapRecipientRequired: () => false,
}));
jest.mock('../../hooks/useSwapAccount', () =>
  mockAutoStub({
    SwapTabPrefillPendingContext: jest
      .requireActual<typeof import('react')>('react')
      .createContext(false),
    useSwapAddressInfo: () => ({
      address: '0xabc',
      networkId: 'evm--1',
      accountInfo: { account: { id: 'acc-1' } },
      activeAccount: undefined,
      isAddressInfoReady: true,
      isRecipientValidationReady: true,
      validationScopeKey: 'scope',
    }),
  }),
);
jest.mock('../../hooks/useSwapColdStartDisplayTokens', () =>
  mockAutoStub({
    useSwapColdStartDisplayTokens: () => ({
      fromTokenState: { status: 'empty' },
      toTokenState: { status: 'empty' },
    }),
  }),
);
jest.mock('../../hooks/useSwapCreateAddress', () => mockAutoStub());
jest.mock('../../hooks/useSwapDepositEntry', () => mockAutoStub());
jest.mock('../../hooks/useSwapIncognitoRecipientInput', () => ({
  shouldBlockSwapActionForIncognitoRecipientInput: () => false,
  shouldEnableSwapIncognitoRecipientValidation: () => false,
  shouldShowSwapIncognitoRecipientInput: () => mockRecipientInputVisible,
  useSwapIncognitoRecipientInput: () => ({
    enabled: false,
    errorTranslationId: undefined,
    inputText: '',
    loading: false,
    onInputChange: jest.fn(),
    queryResult: { validStatus: 'unknown' },
  }),
}));
jest.mock('../../hooks/useSwapPro', () => mockAutoStub());
jest.mock('../../hooks/useSwapState', () => ({
  useSwapActionState: () => ({
    label: 'Swap',
    disabled: false,
    isLoading: false,
    isQuoteActionLoading: false,
    isRefreshQuote: false,
    isBalanceInsufficient: false,
    shouldEnterRecipient: false,
    shouldDepositToTrade: false,
    noConnectWallet: false,
  }),
  useSwapQuoteProgressState: () => ({
    isQuotePresentationLoading: false,
    quoteLoading: false,
    quoteEventFetching: false,
    phase: 'HasQuote',
  }),
  useSwapSlippagePercentageModeInfo: () => ({
    slippageItem: { key: 'auto', value: '0.5' },
  }),
}));
jest.mock('../../hooks/useSwapStockTopUp', () => mockAutoStub());
jest.mock('../../hooks/useSwapTokens', () => mockAutoStub());
jest.mock('../../hooks/useSwapXmrBalanceDetails', () => mockAutoStub());
jest.mock('../../components/PercentageStageOnKeyboard', () => mockAutoStub());
jest.mock('../../components/SwapAmountKeyboardBar', () => mockAutoStub());
jest.mock('./SwapAccountAddressContainer', () => () => null);
jest.mock('./SwapActionContentMotion', () => ({
  SwapActionContentMotion: ({ children }: PropsWithChildren) => <>{children}</>,
}));
jest.mock('./SwapInputActions', () => () => null);
jest.mock('./SwapRecipientRow', () => ({
  SwapRecipientRow: () => <div data-axis="x" data-h="20" />,
  useSwapRecipientLabels: () => ({
    sendTo: 'To',
    address: '0x123',
    account: undefined,
  }),
}));
jest.mock('./SwapSavingsReveal', () => ({
  SwapSavingsReveal: () =>
    mockSavingsHeight > 0 ? (
      <div
        data-testid="savings-line"
        data-axis="x"
        data-h={mockSavingsHeight}
      />
    ) : null,
}));
jest.mock('./SwapSmoothReveal', () => ({
  SwapSmoothReveal: ({
    visible,
    children,
  }: PropsWithChildren<{ visible: boolean }>) =>
    visible ? <>{children}</> : null,
}));
jest.mock('./SwapXmrPrivacyNotice', () => mockAutoStub());

const { SwapAmountKeypad, SwapKeypadForm } = jest.requireActual<
  typeof import('./SwapAmountKeypad.native')
>('./SwapAmountKeypad.native');
const SwapQuoteInput =
  jest.requireActual<typeof import('./SwapQuoteInput')>(
    './SwapQuoteInput',
  ).default;
const SwapActionsState =
  jest.requireActual<typeof import('./SwapActionsState')>(
    './SwapActionsState',
  ).default;

function createSwapStore() {
  const store = createStore();
  store.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
  store.set(swapInitialSelectedTokensSyncedAtom(), true);
  store.set(swapSelectFromTokenAtom(), {
    networkId: 'evm--1',
    contractAddress: '',
    symbol: 'ETH',
    decimals: 18,
    isNative: true,
  });
  store.set(swapSelectToTokenAtom(), {
    networkId: 'evm--1',
    contractAddress: '0xa0b8',
    symbol: 'USDC',
    decimals: 6,
  });
  store.set(swapFromTokenAmountAtom(), { value: '10', isInput: true });
  store.set(swapToTokenAmountAtom(), { value: '20', isInput: false });
  store.set(swapSelectedFromTokenBalanceAtom(), '100');
  store.set(swapSelectedTokenBalanceMetaAtom(), {
    from: { tokenKey: 'evm--1::native', unverified: false },
    to: { tokenKey: 'evm--1::0xa0b8', unverified: false },
  });
  store.set(swapQuoteEventCompletedAtom(), true);
  return store;
}

function createPrivacyRegion(
  status: IPrivacyRegionCheck['status'],
  isChecking = false,
): IPrivacyRegionCheck {
  return {
    status,
    isChecking,
    isBlocked: isChecking || status === 'restricted' || status === 'failed',
    allowedCheckId: undefined,
    checkBeforeAction: async () => status,
    getPendingCheck: () => undefined,
    isActionAllowed: () => status === 'allowed',
    redetect: async () => undefined,
  };
}

function measureButtonY(
  store: ReturnType<typeof createSwapAmountKeypadStore>,
): number {
  let measuredY = -1;
  (
    store.formButtonRef.current as
      | (IElement & {
          measureLayout: (
            parent: unknown,
            report: (x: number, y: number, w: number, h: number) => void,
          ) => void;
        })
      | null
  )?.measureLayout(mockBodyElement, (_x, y) => {
    measuredY = y;
  });
  return measuredY;
}

function triggerNativeFormLayout() {
  act(() => {
    const height = mockBodyElement ? measureBoxHeight(mockBodyElement) : 0;
    mockBodyLayout?.({ nativeEvent: { layout: { height } } });
  });
}

beforeEach(() => {
  mockWindowHeight = 782;
  mockBodyElement = null;
  mockBodyLayout = undefined;
  mockMeasureRoot = null;
  mockLayoutHandlers.clear();
  mockBodyStyle = undefined;
  mockIsModalPage = false;
  mockMd = true;
  mockRecipientInputVisible = false;
  mockSavingsHeight = 0;
});

test.each([
  ['without privacy notice', 'allowed' as const],
  ['with restricted privacy notice', 'restricted' as const],
])(
  'saves exact SWAP_KEYPAD_SPACING heights and stays settled at 28pt and 4pt overflow (%s)',
  (_label, regionStatus) => {
    const swapStore = createSwapStore();
    const store = createSwapAmountKeypadStore();
    const privacyRegion = createPrivacyRegion(regionStatus);
    const progress = { value: 1 } as SharedValue<number>;
    let activeSpacing: ISwapKeypadSpacing | undefined;

    const form = () => (
      <ProviderJotaiContextSwap store={swapStore}>
        <SwapAmountKeypadContext.Provider value={store}>
          <SwapKeypadForm orderType={null}>
            <SwapKeypadFormContext.Consumer>
              {(spacing) => {
                activeSpacing = spacing;
                return null;
              }}
            </SwapKeypadFormContext.Consumer>
            <SwapQuoteInput
              fromAmount="10"
              onSelectToken={jest.fn()}
              onBalanceMaxPress={jest.fn()}
              onSelectPercentageStage={jest.fn()}
            />
            <SwapActionsState
              privacyRegion={privacyRegion}
              onPreSwap={jest.fn()}
              onOpenRecipientAddress={jest.fn()}
            />
          </SwapKeypadForm>
        </SwapAmountKeypadContext.Provider>
      </ProviderJotaiContextSwap>
    );

    const { rerender } = render(form());
    expect(Boolean(screen.queryByTestId('swap-privacy-region-notice'))).toBe(
      regionStatus === 'restricted',
    );
    expect(activeSpacing).toBe('normal');
    const normalButtonY = measureButtonY(store);
    expect(normalButtonY).toBeGreaterThan(0);

    const naturalHeight = normalButtonY + 50 + 28;
    const panelHeight = 300;

    mockWindowHeight = mockFormTop + naturalHeight + 8 + panelHeight - 4;
    act(() =>
      store.setState({ motion: { progress, visible: true }, panelHeight }),
    );
    rerender(form());
    for (let pass = 0; pass < 4; pass += 1) {
      triggerNativeFormLayout();
      expect(activeSpacing).toBe('compact');
      expect(normalButtonY - measureButtonY(store)).toBe(
        SWAP_KEYPAD_SPACING.compact.saved,
      );
      expect(store.getState().actionBottom).toBe(mockFormTop + naturalHeight);
    }

    mockWindowHeight = mockFormTop + naturalHeight + 8 + panelHeight - 28;
    rerender(form());
    for (const savingsHeight of [0, 28, 48, 28, 0]) {
      mockSavingsHeight = savingsHeight;
      rerender(form());
      triggerNativeFormLayout();
      triggerNativeFormLayout();
      expect(activeSpacing).toBe('short');
      expect(normalButtonY - measureButtonY(store)).toBe(
        SWAP_KEYPAD_SPACING.short.saved,
      );
      expect(mockBodyStyle?.().transform?.[0].translateY).toBeCloseTo(0);
      expect(store.getState().actionBottom).toBe(mockFormTop + naturalHeight);
    }
  },
);

test('keeps the recipient input and action button mounted across privacy region transitions and non-phone paths', () => {
  mockRecipientInputVisible = true;
  const swapStore = createSwapStore();
  const store = createSwapAmountKeypadStore();
  const page = (
    status: IPrivacyRegionCheck['status'],
    isChecking = false,
    withKeypad = true,
  ) => (
    <ProviderJotaiContextSwap store={swapStore}>
      <SwapAmountKeypadContext.Provider value={withKeypad ? store : undefined}>
        <SwapActionsState
          privacyRegion={createPrivacyRegion(status, isChecking)}
          onPreSwap={jest.fn()}
          onOpenRecipientAddress={jest.fn()}
        />
      </SwapAmountKeypadContext.Provider>
    </ProviderJotaiContextSwap>
  );

  const { rerender } = render(page('allowed'));
  const recipientInput = screen.getByTestId('recipient-native-input');
  const actionButton = screen.getByTestId(SwapTestIDs.swapButton);
  recipientInput.focus();

  for (const [nextStatus, checking] of [
    [undefined, true],
    ['restricted', false],
    ['allowed', false],
  ] as const) {
    rerender(page(nextStatus, checking));
    expect(screen.getByTestId('recipient-native-input')).toBe(recipientInput);
    expect(screen.getByTestId(SwapTestIDs.swapButton)).toBe(actionButton);
    expect(document.activeElement).toBe(recipientInput);
  }

  const formPage = (formEnabled: boolean) => (
    <ProviderJotaiContextSwap store={swapStore}>
      <SwapAmountKeypadContext.Provider value={store}>
        <SwapKeypadForm enabled={formEnabled} orderType={null}>
          <SwapActionsState
            privacyRegion={createPrivacyRegion('allowed')}
            onPreSwap={jest.fn()}
            onOpenRecipientAddress={jest.fn()}
          />
        </SwapKeypadForm>
      </SwapAmountKeypadContext.Provider>
    </ProviderJotaiContextSwap>
  );
  rerender(formPage(true));
  const formRecipientInput = screen.getByTestId('recipient-native-input');
  const formActionButton = screen.getByTestId(SwapTestIDs.swapButton);
  formRecipientInput.focus();
  for (const enabled of [false, true]) {
    rerender(formPage(enabled));
    expect(screen.getByTestId('recipient-native-input')).toBe(
      formRecipientInput,
    );
    expect(screen.getByTestId(SwapTestIDs.swapButton)).toBe(formActionButton);
    expect(document.activeElement).toBe(formRecipientInput);
  }

  rerender(page('restricted', false, false));
  expect(screen.getByTestId('swap-privacy-region-notice')).toBeTruthy();
  expect(screen.getByTestId(SwapTestIDs.swapButton)).toBeTruthy();

  mockIsModalPage = true;
  mockMd = false;
  rerender(page('restricted', false, false));
  expect(screen.getByTestId('swap-privacy-region-notice')).toBeTruthy();
});

test('remeasures actionBottom and activates keypad slot when an upstream sibling moves only the outer non-form Stack', () => {
  mockWindowHeight = 686;
  const swapStore = createSwapStore();
  swapStore.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
  const store = createSwapAmountKeypadStore();
  const previousLayouts = new Map<HTMLElement, { y: number; height: number }>();

  const flushChangedNativeLayouts = () => {
    const fired: HTMLElement[] = [];
    act(() => {
      for (const [node, handler] of mockLayoutHandlers.entries()) {
        if (node.isConnected) {
          const y = node.parentElement
            ? measureOffsetTop(node, node.parentElement)
            : 0;
          const height = measureBoxHeight(node);
          const previous = previousLayouts.get(node);
          if (
            previous === undefined ||
            previous.y !== y ||
            previous.height !== height
          ) {
            previousLayouts.set(node, { y, height });
            fired.push(node);
            handler({ nativeEvent: { layout: { height } } });
          }
        }
      }
    });
    return fired;
  };

  const ticket = (hasIncomingFundsFooter: boolean) => (
    <ProviderJotaiContextSwap store={swapStore}>
      <SwapAmountKeypadContext.Provider value={store}>
        <div
          data-testid="stock-ticket-root"
          data-axis="y"
          data-gap={String(toPx('$3'))}
          ref={(node) => {
            mockMeasureRoot = node;
          }}
        >
          <div
            data-testid="stock-pay-card"
            data-axis="y"
            data-h={String(124 + (hasIncomingFundsFooter ? 32 : 0))}
          />
          <div data-testid="stock-receive-card" data-axis="y" data-h="80" />
          <SwapActionsState
            onPreSwap={jest.fn()}
            onOpenRecipientAddress={jest.fn()}
          />
          <SwapAmountKeypad
            visible
            value="10"
            onChange={jest.fn()}
            onReject={jest.fn()}
          />
        </div>
      </SwapAmountKeypadContext.Provider>
    </ProviderJotaiContextSwap>
  );

  const { rerender } = render(ticket(false));
  const ticketRoot = screen.getByTestId('stock-ticket-root');
  const outerActionsStack = ticketRoot.children[2] as HTMLElement;
  const innerActionsStack = outerActionsStack.firstElementChild as HTMLElement;

  flushChangedNativeLayouts();
  expect(store.getState().actionBottom).toBe(378);
  expect(store.getState().slotActive).toBe(false);

  rerender(ticket(true));
  expect(measureOffsetTop(innerActionsStack, outerActionsStack)).toBe(0);
  const firedOnIncomingFunds = flushChangedNativeLayouts();
  expect(firedOnIncomingFunds).toEqual([outerActionsStack]);
  expect(firedOnIncomingFunds).not.toContain(innerActionsStack);
  expect(store.getState().actionBottom).toBe(410);
  expect(store.getState().slotActive).toBe(true);

  rerender(ticket(false));
  const firedOnIncomingFundsCleared = flushChangedNativeLayouts();
  expect(firedOnIncomingFundsCleared).toEqual([outerActionsStack]);
  expect(firedOnIncomingFundsCleared).not.toContain(innerActionsStack);
  expect(store.getState().actionBottom).toBe(378);
  expect(store.getState().slotActive).toBe(false);
});
