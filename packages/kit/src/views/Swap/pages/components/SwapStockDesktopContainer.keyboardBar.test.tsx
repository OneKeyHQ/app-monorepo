/** @jest-environment jsdom */
// The Stocks pay card hands its amount field and the iPhone keyboard bar the
// same ID, keeps the bar off while the loading skeleton has no field, and
// lowers the Android bar flag when it goes away. On the Trade tab's in-app
// keypad it has no bar and raises the keypad instead.

import type { ComponentProps, ReactNode } from 'react';

import { act, render } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { StockAmountInput } from './SwapStockDesktopContainer';

type IMockInputProps = {
  inputAccessoryViewID?: string;
  showSoftInputOnFocus?: boolean;
  disableKeyboardShortcuts?: boolean;
  onFocus?: () => void;
  onBlur?: () => void;
};
let mockKeypadField:
  | {
      editor: {
        caret: number;
        revision: number;
        applyKey: (
          source: string,
          key: string,
        ) => { status: string; value?: string };
        onSelection: (range: {
          value: string;
          start: number;
          end: number;
        }) => void;
      };
    }
  | undefined;
let mockKeypadSelectStage: ((stage: number) => void) | undefined;
let mockCardTouchCancel: (() => void) | undefined;
let mockLastInputProps: IMockInputProps | undefined;
let mockKeypadStore: { markPayCardTouch: () => void } | undefined;
type IMockNotification = { swapPercentageInputStageShowForNative?: boolean };
const mockSetInAppNotification = jest.fn<
  void,
  [(value: IMockNotification) => IMockNotification]
>();

// Everything the container file imports for its other components: any named
// export resolves to a stub that renders, or returns, nothing.
function mockAutoStub() {
  const stub = () => null;
  return new Proxy(
    {},
    {
      get: (_target, key): unknown => {
        if (key === '__esModule') return true;
        if (key === 'then') return undefined;
        return stub;
      },
    },
  );
}

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () =>
  mockAutoStub(),
);
jest.mock('@onekeyhq/kit/src/components/AccountSelector', () => mockAutoStub());
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => mockAutoStub());
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => mockAutoStub());
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/swap', () => mockAutoStub());
jest.mock('@onekeyhq/kit/src/utils/onboardingEntryGate', () => mockAutoStub());
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/components/TokenInputSection/TokenList',
  () => mockAutoStub(),
);
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/components/TradeTypeSelector',
  () => mockAutoStub(),
);
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/hooks/useTradeType',
  () => mockAutoStub(),
);
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketDetailV2/hooks/StockDetailContext',
  () => mockAutoStub(),
);
jest.mock('@onekeyhq/shared/src/routes', () => mockAutoStub());
jest.mock('@onekeyhq/shared/src/utils/swrCacheUtils', () => mockAutoStub());
jest.mock('@onekeyhq/shared/types', () => mockAutoStub());
jest.mock('../../components/SwapRateDifferenceText', () => mockAutoStub());
jest.mock('../../components/SwapRecentTokenPairsGroup', () => mockAutoStub());
jest.mock('../../components/SwapThirdPartyNotice', () => mockAutoStub());
jest.mock('../../hooks/swapStockChannelUtils', () => mockAutoStub());
jest.mock('../../hooks/swapStockFiatValueUtils', () => mockAutoStub());
jest.mock('../../hooks/useRefreshQuoteWhenStockMarketReopens', () =>
  mockAutoStub(),
);
jest.mock('../../hooks/useSwapAccount.utils', () => mockAutoStub());
jest.mock('../../hooks/useSwapLocalDataVisibility', () => mockAutoStub());
jest.mock('../../hooks/useSwapStockChannel', () => mockAutoStub());
jest.mock('../../hooks/useSwapStockTradeInputs', () => mockAutoStub());
jest.mock('../../utils/swapDesktopCardShadow', () => mockAutoStub());
jest.mock('../../utils/swapMarketHistory', () => mockAutoStub());
jest.mock('../../utils/swapStockReviewUtils', () => mockAutoStub());
jest.mock('../../utils/swapStockTradeControl', () => mockAutoStub());
jest.mock('./SwapActionsState', () => mockAutoStub());
jest.mock('./SwapHeaderRightActionContainer', () => mockAutoStub());
jest.mock('./SwapHistoryTradeAgainContext', () => mockAutoStub());
jest.mock('./SwapInputContainer', () => mockAutoStub());
jest.mock('./SwapPendingHistoryList', () => mockAutoStub());
jest.mock('./SwapQuoteResult', () => mockAutoStub());
jest.mock('./SwapStockDesktopContainer.utils', () => mockAutoStub());
jest.mock('./SwapStockMarketPanel', () => mockAutoStub());
jest.mock('./SwapStockMarketProvider', () => mockAutoStub());
jest.mock('./SwapStockPositions', () => mockAutoStub());
jest.mock('./SwapStockTradeAlert', () => mockAutoStub());
jest.mock('./SwapStockTradeAlertUtils', () => mockAutoStub());
jest.mock('./SwapStockTradeProvider', () => mockAutoStub());
jest.mock('./SwapSwapMbContainer', () => mockAutoStub());
jest.mock('./SwapTipsContainer', () => mockAutoStub());
jest.mock('./useStockEstimatedReceiveModel', () => mockAutoStub());
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/shared/src/locale', () => ({ ETranslations: {} }));
jest.mock('@onekeyhq/components', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const Box = ({
    children,
    onTouchCancel,
  }: {
    children?: ReactNode;
    onTouchCancel?: () => void;
  }) => {
    if (onTouchCancel) mockCardTouchCancel = onTouchCancel;
    return createElement('div', null, children);
  };
  const stub = () => null;
  return new Proxy(
    { XStack: Box, YStack: Box, SizableText: Box } as Record<string, unknown>,
    {
      get: (target, key): unknown => {
        if (key === '__esModule') return true;
        if (key === 'then') return undefined;
        return typeof key === 'string' && key in target ? target[key] : stub;
      },
    },
  );
});
jest.mock('@onekeyhq/kit/src/components/AmountInput', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  return {
    AmountInput: ({
      inputProps,
      keypad,
    }: {
      inputProps?: IMockInputProps;
      keypad?: typeof mockKeypadField;
    }) => {
      mockKeypadField = keypad;
      mockLastInputProps = inputProps;
      return createElement('div', {
        'data-testid': 'amount',
        'data-accessory-id': inputProps?.inputAccessoryViewID,
      });
    },
  };
});
jest.mock('@onekeyhq/kit/src/hooks/useDebounce', () => ({
  useDebounce: (value: unknown) => value,
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useInAppNotificationAtom: () => [{}, mockSetInAppNotification],
}));
jest.mock('../../components/SwapAmountKeyboardBar', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  return {
    useSwapAmountKeyboardBarID: (enabled: boolean) =>
      enabled ? 'stock-amount-bar' : undefined,
    SwapAmountKeyboardBar: ({
      nativeID,
      disabled,
      onSelectPercentageStage,
    }: {
      nativeID?: string;
      disabled?: boolean;
      onSelectPercentageStage?: (stage: number) => void;
    }) =>
      nativeID
        ? createElement('button', {
            type: 'button',
            'data-testid': 'keyboard-stages',
            'data-native-id': nativeID,
            'data-disabled': String(!!disabled),
            onClick: () => onSelectPercentageStage?.(50),
          })
        : null,
  };
});
jest.mock('../../hooks/useSwapAccount', () => ({
  useSwapAddressInfo: () => ({
    accountInfo: undefined,
    activeAccount: undefined,
    isAddressInfoReady: true,
  }),
}));
jest.mock('../../utils/swapBalanceActionUtils', () => ({
  getSwapBalanceActionProps: () => ({}),
}));
jest.mock('./SwapInputActions', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('./SwapAmountKeypadContext', () => ({
  useSwapAmountKeypadStore: () => mockKeypadStore,
}));
jest.mock('./SwapAmountKeypad', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  return {
    SwapAmountKeypad: ({
      visible,
      onSelectStage,
    }: {
      visible: boolean;
      onSelectStage?: (stage: number) => void;
    }) => {
      mockKeypadSelectStage = onSelectStage;
      return createElement('div', {
        'data-testid': 'keypad',
        'data-visible': String(visible),
      });
    },
  };
});
jest.mock('@onekeyhq/kit/src/components/AmountKeypad', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  return {
    AmountRejectShake: ({ children }: { children?: ReactNode }) =>
      createElement('div', null, children),
  };
});
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => true,
}));

type IAmountInputState = ComponentProps<
  typeof StockAmountInput
>['amountInputState'];
type IMockMaxSnapshot = { displayAmount: string };

function renderPayCard({
  balanceActionsReady = true,
  forceLoading = false,
  inputValue = '',
  maxAmountSnapshot,
  isBuySide = true,
}: {
  balanceActionsReady?: boolean;
  forceLoading?: boolean;
  inputValue?: string;
  maxAmountSnapshot?: IMockMaxSnapshot;
  isBuySide?: boolean;
} = {}) {
  const onBalanceMaxPress = jest.fn();
  const onSelectPercentageStage = jest.fn();
  const buildCard = (nextValue: string, nextSnapshot?: IMockMaxSnapshot) => (
    <StockAmountInput
      fetchLoading={false}
      storeName={'swap' as ComponentProps<typeof StockAmountInput>['storeName']}
      amountInputState={
        {
          balanceActionsReady,
          inputValue: nextValue,
          maxAmountSnapshot: nextSnapshot,
          isBuySide,
          onBalanceMaxPress,
          onSelectPercentageStage,
          payTokens: [],
          selectablePayTokens: [],
          shouldRenderSkeleton: false,
        } as unknown as IAmountInputState
      }
      deferInitialContent={false}
      forceLoading={forceLoading}
    />
  );
  const view = render(buildCard(inputValue, maxAmountSnapshot));
  return {
    view,
    onBalanceMaxPress,
    onSelectPercentageStage,
    setAmount: (nextValue: string, nextSnapshot?: IMockMaxSnapshot) =>
      view.rerender(buildCard(nextValue, nextSnapshot)),
  };
}

const lastBarFlag = () =>
  mockSetInAppNotification.mock.calls.at(-1)?.[0]({})
    .swapPercentageInputStageShowForNative;

beforeEach(() => {
  mockLastInputProps = undefined;
  mockKeypadField = undefined;
  mockKeypadSelectStage = undefined;
  mockCardTouchCancel = undefined;
  mockKeypadStore = undefined;
  mockSetInAppNotification.mockClear();
});

it('the pay amount field and the keyboard bar share one ID', () => {
  const { view, onSelectPercentageStage } = renderPayCard();

  expect(view.getByTestId('amount').getAttribute('data-accessory-id')).toBe(
    'stock-amount-bar',
  );
  const stages = view.getByTestId('keyboard-stages');
  expect(stages.getAttribute('data-native-id')).toBe('stock-amount-bar');
  expect(stages.getAttribute('data-disabled')).toBe('false');
  stages.click();
  expect(onSelectPercentageStage).toHaveBeenCalledWith(50);
});

it('the bar waits while the loading skeleton has no text field', () => {
  const { view } = renderPayCard({ forceLoading: true });

  expect(view.queryByTestId('keyboard-stages')).toBeNull();
  expect(
    view.getByTestId('amount').getAttribute('data-accessory-id'),
  ).toBeNull();
});

it('the bar stays mounted and disabled until the balance is ready', () => {
  const { view } = renderPayCard({ balanceActionsReady: false });

  expect(
    view.getByTestId('keyboard-stages').getAttribute('data-disabled'),
  ).toBe('true');
});

it('focus raises the Android percentage bar and blur lowers it', () => {
  jest.useFakeTimers();
  renderPayCard();

  act(() => mockLastInputProps?.onFocus?.());
  expect(lastBarFlag()).toBe(true);
  act(() => mockLastInputProps?.onBlur?.());
  expect(lastBarFlag()).toBe(false);
  act(() => {
    jest.runOnlyPendingTimers();
  });
  jest.useRealTimers();
});

it('a pay amount that unmounts while focused lowers the Android percentage bar', () => {
  const { view } = renderPayCard();
  act(() => mockLastInputProps?.onFocus?.());
  mockSetInAppNotification.mockClear();

  view.unmount();

  expect(lastBarFlag()).toBe(false);
});

it("on the Trade tab's keypad the pay amount has no keyboard bar and focus raises the keypad", () => {
  jest.useFakeTimers();
  mockKeypadStore = { markPayCardTouch: jest.fn() };
  const { view } = renderPayCard();

  expect(view.queryByTestId('keyboard-stages')).toBeNull();
  expect(
    view.getByTestId('amount').getAttribute('data-accessory-id'),
  ).toBeNull();
  expect(mockKeypadField?.editor).toBeDefined();
  expect(view.getByTestId('keypad').getAttribute('data-visible')).toBe('false');

  act(() => mockLastInputProps?.onFocus?.());
  expect(view.getByTestId('keypad').getAttribute('data-visible')).toBe('true');
  expect(mockSetInAppNotification).not.toHaveBeenCalled();

  act(() => mockLastInputProps?.onBlur?.());
  expect(view.getByTestId('keypad').getAttribute('data-visible')).toBe('false');
  act(() => {
    jest.runOnlyPendingTimers();
  });
  jest.useRealTimers();
});

it.each([true, false])(
  'Android Stocks shows the start on blur and reveals the Max tail on re-entry (buy=%s)',
  (isBuySide) => {
    const android = platformEnv.isNativeAndroid;
    jest.useFakeTimers();
    platformEnv.isNativeAndroid = true;
    try {
      mockKeypadStore = { markPayCardTouch: jest.fn() };
      const inputValue = '635.933735076166428812';
      const initialSnapshot = { displayAmount: inputValue };
      const { setAmount, onSelectPercentageStage } = renderPayCard({
        isBuySide,
        inputValue,
        maxAmountSnapshot: initialSnapshot,
      });
      act(() => mockLastInputProps?.onFocus?.());
      expect(mockKeypadField?.editor.caret).toBe(inputValue.length);
      act(() => mockLastInputProps?.onBlur?.());
      expect(mockKeypadField?.editor.caret).toBe(0);
      const tap = (at: number) =>
        mockKeypadField?.editor.onSelection({
          value: inputValue,
          start: at,
          end: at,
        });
      // Pre-focus point tap on blurred Max still opens at the end.
      act(() => {
        tap(12);
        mockLastInputProps?.onFocus?.();
      });
      expect(mockKeypadField?.editor.caret).toBe(inputValue.length);
      act(() => tap(15));
      expect(mockKeypadField?.editor.caret).toBe(15);
      // Failed/pending 100% press (no new snapshot) keeps manual selection.
      const manualRevision = mockKeypadField?.editor.revision;
      act(() => mockKeypadSelectStage?.(100));
      expect(onSelectPercentageStage).toHaveBeenCalledWith(100);
      setAmount(inputValue, initialSnapshot);
      expect(mockKeypadField?.editor.revision).toBe(manualRevision);
      expect(mockKeypadField?.editor.caret).toBe(15);
      // Confirmed repeated Max commits a fresh snapshot and moves to end.
      setAmount(inputValue, { displayAmount: inputValue });
      expect(mockKeypadField?.editor.revision).not.toBe(manualRevision);
      expect(mockKeypadField?.editor.caret).toBe(inputValue.length);
      act(() => {
        expect(
          mockKeypadField?.editor.applyKey(inputValue, 'backspace'),
        ).toEqual({
          status: 'accepted',
          value: inputValue.slice(0, -1),
        });
      });
    } finally {
      platformEnv.isNativeAndroid = android;
      act(() => {
        jest.runOnlyPendingTimers();
      });
      jest.useRealTimers();
    }
  },
);

it.each([true, false])(
  'Android Stocks keeps direct index-0 taps without selection change and accepts single native end/middle/range taps before or after focus (buy=%s)',
  (isBuySide) => {
    const android = platformEnv.isNativeAndroid;
    jest.useFakeTimers();
    platformEnv.isNativeAndroid = true;
    try {
      mockKeypadStore = { markPayCardTouch: jest.fn() };
      const inputValue = '12345';
      renderPayCard({ isBuySide, inputValue });
      expect(mockKeypadField?.editor.caret).toBe(0);
      // Direct tap before digit 0: native keeps 0 and skips onSelectionChanged.
      act(() => {
        mockLastInputProps?.onFocus?.();
      });
      expect(mockKeypadField?.editor.caret).toBe(0);
      act(() => {
        expect(mockKeypadField?.editor.applyKey(inputValue, '9')).toEqual({
          status: 'accepted',
          value: '912345',
        });
      });
      act(() => mockLastInputProps?.onBlur?.());
      // Selection-before-focus without re-emit (Android View.handleFocusGainInternal
      // -> Editor.onFocusChanged -> onFocusChange) with no Fabric onTouchStart.
      act(() => {
        mockKeypadField?.editor.onSelection({
          value: inputValue,
          start: inputValue.length,
          end: inputValue.length,
        });
        mockLastInputProps?.onFocus?.();
      });
      expect(mockKeypadField?.editor.caret).toBe(0);
      act(() => {
        expect(mockKeypadField?.editor.applyKey(inputValue, '6')).toEqual({
          status: 'accepted',
          value: '123456',
        });
      });
      act(() => mockLastInputProps?.onBlur?.());
      // Blur echo while unfocused is ignored.
      act(() =>
        mockKeypadField?.editor.onSelection({
          value: inputValue,
          start: 0,
          end: 0,
        }),
      );
      // Focus commits before a single genuine native (5, 5) end tap.
      act(() => mockLastInputProps?.onFocus?.());
      expect(mockKeypadField?.editor.caret).toBe(0);
      act(() =>
        mockKeypadField?.editor.onSelection({
          value: inputValue,
          start: inputValue.length,
          end: inputValue.length,
        }),
      );
      expect(mockKeypadField?.editor.caret).toBe(inputValue.length);
      act(() => {
        expect(mockKeypadField?.editor.applyKey(inputValue, '6')).toEqual({
          status: 'accepted',
          value: '123456',
        });
      });
      act(() => mockLastInputProps?.onBlur?.());
      // Middle tap before focus overrides seeded 0 and edits at that position.
      act(() => {
        mockKeypadField?.editor.onSelection({
          value: inputValue,
          start: 2,
          end: 2,
        });
        mockLastInputProps?.onFocus?.();
      });
      act(() => {
        expect(
          mockKeypadField?.editor.applyKey(inputValue, 'backspace'),
        ).toEqual({
          status: 'accepted',
          value: '1345',
        });
      });
      act(() => mockLastInputProps?.onBlur?.());
      // Range before focus is preserved without collapsing.
      act(() => {
        mockKeypadField?.editor.onSelection({
          value: inputValue,
          start: 1,
          end: 4,
        });
        mockLastInputProps?.onFocus?.();
      });
      expect(mockKeypadField?.editor.caret).toBe(0);
      act(() => {
        expect(mockKeypadField?.editor.applyKey(inputValue, '9')).toEqual({
          status: 'accepted',
          value: '195',
        });
      });
      act(() => mockLastInputProps?.onBlur?.());
      // Cancelled pre-focus selection is discarded before the next focus.
      expect(mockCardTouchCancel).toBeDefined();
      act(() => {
        mockKeypadField?.editor.onSelection({
          value: inputValue,
          start: 1,
          end: 4,
        });
        mockCardTouchCancel?.();
        mockLastInputProps?.onFocus?.();
      });
      expect(mockKeypadField?.editor.caret).toBe(0);
      act(() => {
        expect(mockKeypadField?.editor.applyKey(inputValue, '9')).toEqual({
          status: 'accepted',
          value: '912345',
        });
      });
    } finally {
      platformEnv.isNativeAndroid = android;
      act(() => {
        jest.runOnlyPendingTimers();
      });
      jest.useRealTimers();
    }
  },
);
