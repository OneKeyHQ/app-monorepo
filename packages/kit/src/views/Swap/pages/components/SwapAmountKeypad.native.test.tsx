/** @jest-environment jsdom */

import { useState } from 'react';
import type { ComponentProps, PropsWithChildren, ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import {
  SwapAmountKeypadContext,
  createSwapAmountKeypadStore,
} from './SwapAmountKeypadContext';

type IFrameListener = (event: { endCoordinates: { height: number } }) => void;

const mockKeyboardListeners = new Map<string, Set<IFrameListener>>();
let mockShowInOverlay: ((node: ReactNode) => void) | undefined;
let mockPanelStyle: (() => { opacity?: number }) | undefined;

const mockPlatform = {
  isNative: true,
  isNativeAndroid: false,
  isNativeIOS: true,
};

// iPad mini in landscape
jest.mock('react-native', () => ({
  BackHandler: { addEventListener: () => ({ remove: jest.fn() }) },
  Keyboard: {
    isVisible: () => false,
    metrics: () => undefined,
    dismiss: jest.fn(),
    addListener: (name: string, listener: IFrameListener) => {
      const listeners = mockKeyboardListeners.get(name) ?? new Set();
      mockKeyboardListeners.set(name, listeners.add(listener));
      return { remove: () => listeners.delete(listener) };
    },
  },
  StyleSheet: { absoluteFill: {}, create: (styles: unknown) => styles },
  View: ({ children }: PropsWithChildren) => <div>{children}</div>,
  useWindowDimensions: () => ({ width: 1158, height: 756 }),
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('react-native-gesture-handler', () => ({
  GestureHandlerRootView: ({ children }: PropsWithChildren) => (
    <div data-testid="keypad-gesture-root">{children}</div>
  ),
}));
jest.mock('react-native-safe-area-context', () => ({
  initialWindowMetrics: { insets: { top: 24, right: 0, bottom: 20, left: 0 } },
}));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: ({ children }: PropsWithChildren) => <div>{children}</div> },
  Easing: { bezier: () => undefined },
  useAnimatedStyle: (style: () => { opacity?: number }) => {
    mockPanelStyle = style;
    return {};
  },
  useReducedMotion: () => true,
  useSharedValue: (value: unknown) => ({ value }),
  withTiming: (value: unknown) => value,
}));
jest.mock('@onekeyfe/react-native-native-overlay', () => ({
  OverlayView: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
// Jest maps every path under the package to this one mock
jest.mock('@onekeyhq/components', () => ({
  getIsTabletWindow: () => true,
  mountImperativeOverlay: () => ({
    update: (node: ReactNode) => mockShowInOverlay?.(node),
    destroy: jest.fn(),
  }),
  XStack: ({ children }: PropsWithChildren) => <div>{children}</div>,
  YStack: ({ children, pb }: PropsWithChildren<{ pb?: number }>) => (
    <div data-testid="keypad-panel" data-pb={pb}>
      {children}
    </div>
  ),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: mockPlatform,
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/swap', () => ({
  useSwapTypeSwitchAtom: () => ['swap'],
}));
jest.mock('./SwapTwoPane', () => ({
  SWAP_TWO_PANE_GAP: 20,
  SwapTwoPaneForm: ({ children }: PropsWithChildren) => <div>{children}</div>,
  SwapTwoPaneSide: () => null,
}));
jest.mock('@onekeyhq/kit/src/components/AmountKeypad', () => ({
  AMOUNT_KEYPAD_MIN_ROW_HEIGHT: 40,
  AMOUNT_KEYPAD_SLOT_ROOM: { default: 74, compact: 64 },
  get AMOUNT_KEYPAD_BOTTOM_ROOM() {
    return mockPlatform.isNativeAndroid ? 12 : 0;
  },
  AmountKeypad: ({
    size,
    maxDecimals,
  }: {
    size: number;
    maxDecimals?: number;
  }) => (
    <div
      data-testid="keys"
      data-max-decimals={maxDecimals}
      data-row-height={size}
    />
  ),
  AmountKeypadPanel: ({
    compact,
    showAction,
    action,
    shortcuts,
    children,
  }: PropsWithChildren<{
    compact?: boolean;
    showAction: boolean;
    action: ReactNode;
    shortcuts: ReactNode;
  }>) => (
    <div data-testid="keypad-slot" data-compact={compact}>
      {showAction ? action : shortcuts}
      {children}
    </div>
  ),
  AmountKeypadShortcut: ({
    children,
    testID,
    onPress,
    'aria-label': label,
  }: PropsWithChildren<{
    testID: string;
    onPress?: () => void;
    'aria-label'?: string;
  }>) => (
    <button
      type="button"
      data-testid={testID}
      aria-label={label}
      onClick={onPress}
    >
      {children}
    </button>
  ),
}));
const { SwapAmountKeypad } = jest.requireActual<
  typeof import('./SwapAmountKeypad.native')
>('./SwapAmountKeypad.native');

// The app's root overlay host, which the keypad is drawn in
function OverlayHost() {
  const [node, setNode] = useState<ReactNode>(null);
  mockShowInOverlay = setNode;
  return node;
}

function reportKeyboard(name: string, height: number) {
  act(() =>
    mockKeyboardListeners
      .get(name)
      ?.forEach((listener) => listener({ endCoordinates: { height } })),
  );
}

// With a hardware keyboard, a search field elsewhere brings up iPadOS's
// shortcut bar. Back on the pay amount, which turns the bar off, iPadOS still
// reports the bar's height, until the first digit is typed.
test('keeps the quick amounts when iPadOS reports a shortcut bar that is off', () => {
  const store = createSwapAmountKeypadStore();
  store.setState({
    actionBottom: 478,
    paneX: 0,
    paneWidth: 1158,
    slotWanted: true,
    slotAction: <div>Deposit</div>,
  });
  render(
    <>
      <OverlayHost />
      <SwapAmountKeypadContext.Provider value={store}>
        <SwapAmountKeypad
          visible
          value=""
          onChange={jest.fn()}
          onReject={jest.fn()}
        />
      </SwapAmountKeypadContext.Provider>
    </>,
  );
  expect(screen.getByText('25%')).toBeTruthy();

  expect(screen.getByTestId('keys').dataset.maxDecimals).toBe('6');
  reportKeyboard('keyboardDidChangeFrame', 68.5);
  reportKeyboard('keyboardDidChangeFrame', 360);
  reportKeyboard('keyboardDidHide', 360);
  reportKeyboard('keyboardDidShow', 68.5);
  reportKeyboard('keyboardDidChangeFrame', 68.5);

  expect(screen.getByText('25%')).toBeTruthy();
  expect(screen.queryByText('Deposit')).toBeNull();
  expect(screen.getByTestId('keys').dataset.rowHeight).toBe('46');
  // Only the home indicator's room is kept under the keys
  expect(screen.getByTestId('keypad-panel').dataset.pb).toBe('20');
  expect(store.getState().slotActive).toBe(false);
});

// Lowered, the panel sits right past the window's edge, and an iPad turning
// moves that edge a frame before the panel.
test('draws the keys only while they are up', () => {
  const store = createSwapAmountKeypadStore();
  const keypad = (visible: boolean) => (
    <>
      <OverlayHost />
      <SwapAmountKeypadContext.Provider value={store}>
        <SwapAmountKeypad
          visible={visible}
          value=""
          onChange={jest.fn()}
          onReject={jest.fn()}
        />
      </SwapAmountKeypadContext.Provider>
    </>
  );
  const { rerender } = render(keypad(false));
  expect(mockPanelStyle?.().opacity).toBe(0);

  rerender(keypad(true));
  expect(mockPanelStyle?.().opacity).toBe(1);

  rerender(keypad(false));
  expect(mockPanelStyle?.().opacity).toBe(0);
});

// OK-69391: on Android the keypad's overlay is mounted outside the app's root
// view, where the keys' gesture-handler taps never fire without a gesture
// handler root of their own.
test.each([
  ['Android', true],
  ['iOS', false],
])('gives the keys their own gesture root: %s %s', (_, isAndroid) => {
  mockPlatform.isNativeAndroid = isAndroid;
  mockPlatform.isNativeIOS = !isAndroid;
  render(
    <>
      <OverlayHost />
      <SwapAmountKeypad
        visible
        value=""
        onChange={jest.fn()}
        onReject={jest.fn()}
      />
    </>,
  );
  const root = screen.queryByTestId('keypad-gesture-root');
  expect(Boolean(root?.contains(screen.getByTestId('keys')))).toBe(isAndroid);
});

// Android keeps room under the last row of keys. The rows make up for it, or
// the keypad comes up over the bottom of the page's button.
test('leaves the page button clear of the taller Android keypad', () => {
  mockPlatform.isNativeAndroid = true;
  const store = createSwapAmountKeypadStore();
  store.setState({ actionBottom: 478, paneX: 0, paneWidth: 1158 });
  render(
    <>
      <OverlayHost />
      <SwapAmountKeypadContext.Provider value={store}>
        <SwapAmountKeypad
          visible
          value=""
          onChange={jest.fn()}
          onReject={jest.fn()}
        />
      </SwapAmountKeypadContext.Provider>
    </>,
  );
  // 174pt left for four rows, against 186pt on an iPad
  expect(screen.getByTestId('keys').dataset.rowHeight).toBe('43');
});

// Stocks on any phone, Swap on a short one: the keys cover the page's button,
// which takes the quick amounts' place with the first digit. The line on the
// keypad's top edge shows any change of height in that moment.
test('keeps the height of a covered page button from the start', () => {
  const store = createSwapAmountKeypadStore();
  const slot = () => screen.getByTestId('keypad-slot').dataset.compact;
  store.setState({
    actionBottom: 478,
    paneX: 0,
    paneWidth: 1158,
    slotAction: <div>Review</div>,
  });
  render(
    <>
      <OverlayHost />
      <SwapAmountKeypadContext.Provider value={store}>
        <SwapAmountKeypad
          visible
          value=""
          onChange={jest.fn()}
          onReject={jest.fn()}
        />
      </SwapAmountKeypadContext.Provider>
    </>,
  );
  // In view above the keys, the button stays on the page
  expect(slot()).toBe('true');

  act(() => store.setState({ actionBottom: 620 }));
  expect(screen.getByText('25%')).toBeTruthy();
  expect(slot()).toBe('false');

  act(() => store.setState({ slotWanted: true }));
  expect(screen.getByText('Review')).toBeTruthy();
  expect(slot()).toBe('false');
});

describe('once the keypad is up', () => {
  beforeEach(() => {
    mockPlatform.isNativeAndroid = false;
    jest.useFakeTimers();
  });
  afterEach(() => jest.useRealTimers());

  const setup = () => {
    const store = createSwapAmountKeypadStore();
    store.setState({
      actionBottom: 478,
      paneX: 0,
      paneWidth: 1158,
      slotAction: <div>Review</div>,
    });
    const blur = jest.fn();
    const keypad = (visible: boolean) => (
      <>
        <OverlayHost />
        <SwapAmountKeypadContext.Provider value={store}>
          <SwapAmountKeypad
            visible={visible}
            value=""
            editor={
              { blur } as unknown as ComponentProps<
                typeof SwapAmountKeypad
              >['editor']
            }
            onChange={jest.fn()}
            onReject={jest.fn()}
          />
        </SwapAmountKeypadContext.Provider>
      </>
    );
    const view = render(keypad(true));
    return {
      store,
      blur,
      setVisible: (visible: boolean) => view.rerender(keypad(visible)),
    };
  };
  const rowHeight = () => screen.getByTestId('keys').dataset.rowHeight;
  const slotIsCompact = () => screen.getByTestId('keypad-slot').dataset.compact;

  test('keeps its height when the page moves the button', () => {
    const { store, setVisible } = setup();
    // Measured again as the keypad comes up
    act(() => store.setState({ actionBottom: 470 }));
    expect(rowHeight()).toBe('48');
    act(() => jest.runAllTimers());

    act(() => store.setState({ actionBottom: 478, slotWanted: true }));
    expect(rowHeight()).toBe('48');
    // Still in view above the keys, the button stays on the page
    expect(screen.getByText('25%')).toBeTruthy();
    expect(store.getState().slotActive).toBe(false);

    // A row that comes with the quote pushes it under the keys
    act(() => store.setState({ actionBottom: 530 }));
    expect(screen.getByText('Review')).toBeTruthy();
    expect(screen.queryByText('25%')).toBeNull();
    expect(store.getState().slotActive).toBe(true);
    expect(rowHeight()).toBe('48');
    expect(slotIsCompact()).toBe('true');

    act(() => store.setState({ actionBottom: 478 }));
    expect(screen.getByText('25%')).toBeTruthy();
    expect(store.getState().slotActive).toBe(false);

    // Kept on the way down, worked out again the next time
    setVisible(false);
    expect(rowHeight()).toBe('48');
    act(() => store.setState({ actionBottom: 490 }));
    expect(rowHeight()).toBe('48');
    setVisible(true);
    expect(rowHeight()).toBe('43');
  });

  test('can be put away beside the quick amounts and beside the button', () => {
    const { store, blur } = setup();
    expect(
      screen.getAllByRole('button').map((button) => button.textContent),
    ).toEqual(['25%', '50%', '100%', '']);
    fireEvent.click(screen.getByLabelText('global.collapse'));
    expect(blur).toHaveBeenCalledTimes(1);

    act(() => store.setState({ actionBottom: 620, slotWanted: true }));
    expect(screen.getByText('Review')).toBeTruthy();
    expect(screen.queryByText('25%')).toBeNull();
    fireEvent.click(screen.getByLabelText('global.collapse'));
    expect(blur).toHaveBeenCalledTimes(2);
  });
});
