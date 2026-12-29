/** @jest-environment jsdom */

import { useState } from 'react';
import type { ComponentProps, PropsWithChildren, ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import {
  SwapAmountKeypadContext,
  SwapKeypadFormContext,
  createSwapAmountKeypadStore,
} from './SwapAmountKeypadContext';

type IFrameListener = (event: { endCoordinates: { height: number } }) => void;

const mockKeyboardListeners = new Map<string, Set<IFrameListener>>();
let mockShowInOverlay: ((node: ReactNode) => void) | undefined;
type IRowLayout = (event: {
  nativeEvent: { layout: { height: number } };
}) => void;
let mockBodyLayout: IRowLayout | undefined;
let mockBodyStyle: (() => { transform?: { translateY: number }[] }) | undefined;
type IReportOffset = (offset: { x: number; y: number }) => void;
let mockReportOffset: IReportOffset | undefined;
let mockRowLayout: IRowLayout | undefined;
let mockRowStyle: (() => { marginTop?: number }) | undefined;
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
  useAnimatedStyle: (
    style: () => {
      opacity?: number;
      marginTop?: number;
      transform?: { translateY: number }[];
    },
  ) => {
    if ('marginTop' in style()) mockRowStyle = style;
    else if ('opacity' in style()) mockPanelStyle = style;
    else mockBodyStyle = style;
    return {};
  },
  useReducedMotion: () => true,
  useSharedValue: (value: unknown) =>
    jest.requireActual<typeof import('react')>('react').useRef({ value })
      .current,
  withTiming: (value: unknown) => value,
}));
jest.mock('@onekeyfe/react-native-native-overlay', () => ({
  OverlayView: ({
    children,
    onWindowOffset,
  }: PropsWithChildren<{ onWindowOffset?: IReportOffset }>) => {
    if (onWindowOffset) {
      mockReportOffset = onWindowOffset;
      return <div data-testid="window-probe" />;
    }
    return <div>{children}</div>;
  },
}));
// Jest maps every path under the package to this one mock
jest.mock('@onekeyhq/components', () => ({
  getIsTabletWindow: () => true,
  mountImperativeOverlay: () => ({
    update: (node: ReactNode) => mockShowInOverlay?.(node),
    destroy: jest.fn(),
  }),
  XStack: ({ children }: PropsWithChildren) => <div>{children}</div>,
  YStack: ({
    children,
    pb,
    gap,
    ref,
    onLayout,
  }: PropsWithChildren<{
    pb?: string | number;
    gap?: string;
    ref?: {
      current?: {
        measureInWindow: (callback: (x: number, y: number) => void) => void;
      };
    };
    onLayout?: IRowLayout;
  }>) => {
    if (ref) ref.current = { measureInWindow: (callback) => callback(0, 100) };
    if (pb === '$5') mockRowLayout = onLayout;
    if (gap) mockBodyLayout = onLayout;
    return (
      <div data-testid="keypad-panel" data-pb={pb} data-form-gap={gap}>
        {children}
      </div>
    );
  },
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
    px,
    testID,
    onPress,
    'aria-label': label,
  }: PropsWithChildren<{
    px?: string;
    testID: string;
    onPress?: () => void;
    'aria-label'?: string;
  }>) => (
    <button
      type="button"
      data-testid={testID}
      data-px={px}
      aria-label={label}
      onClick={onPress}
    >
      {children}
    </button>
  ),
}));
const { SwapAmountKeypad, SwapKeypadForm } = jest.requireActual<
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

test('shares the keypad motion with the order row and restores it on blur', () => {
  const store = createSwapAmountKeypadStore();
  const page = (visible: boolean) => (
    <>
      <OverlayHost />
      <SwapAmountKeypadContext.Provider value={store}>
        <SwapKeypadForm orderType="Market">Controls</SwapKeypadForm>
        <SwapAmountKeypad
          visible={visible}
          value="10"
          onChange={jest.fn()}
          onReject={jest.fn()}
        />
      </SwapAmountKeypadContext.Provider>
    </>
  );
  const { rerender, unmount } = render(page(true));
  mockRowLayout?.({ nativeEvent: { layout: { height: 44 } } });
  expect(mockRowStyle?.().marginTop).toBe(-44);
  const motion = store.getState().motion;
  expect(motion).toBeDefined();
  if (motion) motion.progress.value = 0.5;
  expect(mockRowStyle?.().marginTop).toBe(-22);
  rerender(page(false));
  expect(mockRowStyle?.().marginTop).toBeCloseTo(0);
  mockRowLayout?.({ nativeEvent: { layout: { height: 54 } } });
  rerender(page(true));
  expect(mockRowStyle?.().marginTop).toBe(-54);
  expect(store.getState().motion?.visible).toBe(true);
  unmount();
  expect(store.getState().motion).toBeUndefined();
});

function mockFormButton(
  store: ReturnType<typeof createSwapAmountKeypadStore>,
  bottom: number,
) {
  const position = { bottom };
  store.formButtonRef.current = Object.assign(
    document.createElement('button'),
    {
      measure: jest.fn(),
      measureInWindow: jest.fn(),
      measureLayout: (
        _parent: unknown,
        report: (x: number, y: number, width: number, height: number) => void,
      ) => report(0, position.bottom - 50, 350, 50),
    },
  );
  return position;
}

test('lifts the single-column form above short keys without replacing percentages', () => {
  const store = createSwapAmountKeypadStore();
  const page = (visible: boolean) => (
    <>
      <OverlayHost />
      <SwapAmountKeypadContext.Provider value={store}>
        <SwapKeypadForm orderType={null}>
          <div>Review</div>
          <div>Estimated savings</div>
          <SwapAmountKeypad
            visible={visible}
            value="10"
            onChange={jest.fn()}
            onReject={jest.fn()}
          />
        </SwapKeypadForm>
      </SwapAmountKeypadContext.Provider>
    </>
  );
  const { rerender } = render(page(true));
  const motion = store.getState().motion;
  expect(motion).toBeDefined();
  act(() => {
    store.measureAction();
    store.setState({ panelHeight: 300 });
  });
  const lift = () => mockBodyStyle?.().transform?.[0].translateY;
  const layout = (height: number) =>
    act(() => {
      mockBodyLayout?.({ nativeEvent: { layout: { height } } });
    });
  // The keypad starts at 456. Reserve one savings line and 8pt of clearance.
  const button = mockFormButton(store, 320);
  layout(348);
  expect(lift()).toBeCloseTo(0);
  button.bottom = 402;
  layout(430);
  // Use the tighter gaps and card padding before moving the form.
  // The input must stay inside the scroll view even if the fee line clips.
  expect(lift()).toBe(-8);
  expect(store.getState().actionBottom).toBe(530);
  button.bottom -= 46;
  layout(384);
  expect(lift()).toBe(-8);
  layout(400);
  expect(lift()).toBe(-8);
  expect(store.getState().actionBottom).toBe(530);
  expect(screen.getByTestId('keypad-slot').dataset.compact).toBe('true');
  expect(store.getState().slotActive).toBe(false);
  expect(screen.queryByText('75%')).toBeNull();
  for (const label of ['25%', '50%', '100%', 'Review', 'Estimated savings']) {
    expect(screen.getByText(label)).toBeTruthy();
  }
  expect(screen.getByText('25%').dataset.px).toBeUndefined();
  expect(screen.getByLabelText('global.collapse').dataset.px).toBeUndefined();
  act(() => store.setState({ windowOffsetY: 22 }));
  expect(lift()).toBe(-8);
  rerender(page(false));
  expect(lift()).toBeCloseTo(0);
});

test('keeps the action and all shortcuts above the keys when the form cannot fit', () => {
  const store = createSwapAmountKeypadStore();
  store.setState({ slotAction: <button type="button">Review</button> });
  const page = (enabled: boolean) => (
    <>
      <OverlayHost />
      <SwapAmountKeypadContext.Provider value={store}>
        <SwapKeypadForm orderType={null} enabled={enabled}>
          <input data-testid="amount" />
          <SwapAmountKeypad
            visible
            value=""
            onChange={jest.fn()}
            onReject={jest.fn()}
          />
        </SwapKeypadForm>
      </SwapAmountKeypadContext.Provider>
    </>
  );
  const { rerender } = render(page(true));
  const input = screen.getByTestId('amount');
  input.focus();
  const button = mockFormButton(store, 530);
  const layout = () =>
    act(() =>
      mockBodyLayout?.({ nativeEvent: { layout: { height: button.bottom } } }),
    );
  layout();
  expect(store.getState().slotActive).toBe(true);
  expect(screen.getByText('Review')).toBeTruthy();
  expect(screen.queryByText('75%')).toBeNull();
  for (const label of ['25%', '50%', '100%']) {
    expect(screen.getByText(label)).toBeTruthy();
  }
  button.bottom = 320;
  layout();
  expect(store.getState().slotActive).toBe(false);
  expect(screen.queryByText('Review')).toBeNull();
  rerender(page(false));
  expect(document.activeElement).toBe(input);
  rerender(page(true));
  expect(document.activeElement).toBe(input);
});

test('keeps the form and keys still as savings appear, wrap and disappear', () => {
  const store = createSwapAmountKeypadStore();
  const page = (visible: boolean) => (
    <>
      <OverlayHost />
      <SwapAmountKeypadContext.Provider value={store}>
        <SwapKeypadForm orderType={null}>
          <SwapKeypadFormContext.Consumer>
            {(spacing) => <div data-testid="spacing">{spacing}</div>}
          </SwapKeypadFormContext.Consumer>
          <SwapAmountKeypad
            visible={visible}
            value=""
            onChange={jest.fn()}
            onReject={jest.fn()}
          />
        </SwapKeypadForm>
      </SwapAmountKeypadContext.Provider>
    </>
  );
  const { rerender } = render(page(false));
  const spacing = () => screen.getByTestId('spacing').textContent;
  const layout = (height: number) =>
    act(() => {
      mockBodyLayout?.({ nativeEvent: { layout: { height } } });
    });
  act(() => store.setState({ panelHeight: 291 }));
  // 365pt between the form and keypad: enough for one line but not two.
  const button = mockFormButton(store, 326);
  layout(326);
  expect(spacing()).toBe('normal');
  rerender(page(true));
  const rowHeight = () => screen.getByTestId('keys').dataset.rowHeight;
  const original = rowHeight();
  // The body moves while the order type collapses. A probe inside it
  // would count that movement as a sheet offset.
  expect(
    screen.getByTestId('window-probe').closest('[data-form-gap]'),
  ).toBeNull();
  expect(spacing()).toBe('normal');
  for (const savingsHeight of [28, 44, 60, 44, 28, 0]) {
    layout(326 + savingsHeight);
    expect(spacing()).toBe('normal');
    expect(mockBodyStyle?.().transform?.[0].translateY).toBeCloseTo(0);
    expect(rowHeight()).toBe(original);
  }
  // Report the compressed button again as savings appear and wrap.
  const spare = 365 - (326 + 28 + 8);
  const reportOffset = (y: number) =>
    act(() => mockReportOffset?.({ x: 0, y }));
  for (const [overflow, mode, saved, gap] of [
    [4, 'compact', 16, '$3'],
    [28, 'short', 46, '$1'],
  ] as const) {
    reportOffset(spare + overflow);
    expect(Number(rowHeight())).toBeLessThan(Number(original));
    button.bottom = 326 - saved;
    for (const savingsHeight of [0, 28, 48, 0]) {
      layout(button.bottom + savingsHeight);
      expect(spacing()).toBe(mode);
      expect(
        screen
          .getByTestId('spacing')
          .closest('[data-form-gap]')
          ?.getAttribute('data-form-gap'),
      ).toBe(gap);
      expect(store.getState().actionBottom).toBe(100 + 326 + 28);
      expect(mockBodyStyle?.().transform?.[0].translateY).toBeCloseTo(0);
    }
  }
  rerender(page(false));
  expect(spacing()).toBe('normal');
});

// On pages such as Stocks the keys can cover the page's button,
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

    // The Stocks incoming-funds row adds 32pt above the action.
    act(() => store.setState({ actionBottom: 478 + 32 }));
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

  test('keeps settled height, percentage shortcuts and close key on the phone Swap form', () => {
    const store = createSwapAmountKeypadStore();
    store.setState({ slotAction: <div>Review</div> });
    const blur = jest.fn();
    render(
      <>
        <OverlayHost />
        <SwapAmountKeypadContext.Provider value={store}>
          <SwapKeypadForm orderType={null}>
            <SwapAmountKeypad
              visible
              value="10"
              editor={
                { blur } as unknown as ComponentProps<
                  typeof SwapAmountKeypad
                >['editor']
              }
              onChange={jest.fn()}
              onReject={jest.fn()}
            />
          </SwapKeypadForm>
        </SwapAmountKeypadContext.Provider>
      </>,
    );
    const button = mockFormButton(store, 342);
    const layout = () =>
      act(() =>
        mockBodyLayout?.({
          nativeEvent: { layout: { height: button.bottom } },
        }),
      );
    layout();
    expect(rowHeight()).toBe('48');
    act(() => jest.runAllTimers());

    expect(
      screen.getAllByRole('button').map((item) => item.textContent),
    ).toEqual(['25%', '50%', '100%', '']);
    fireEvent.click(screen.getByLabelText('global.collapse'));
    expect(blur).toHaveBeenCalledTimes(1);

    // Reclaimable form room keeps the button on the page without changing key height
    button.bottom = 402;
    layout();
    expect(rowHeight()).toBe('48');
    expect(store.getState().slotActive).toBe(false);
    expect(screen.queryByText('Review')).toBeNull();

    // Past the reclaimable room, the button joins above the percentage shortcuts and close key
    button.bottom = 530;
    layout();
    expect(rowHeight()).toBe('48');
    expect(store.getState().slotActive).toBe(true);
    expect(screen.getByText('Review')).toBeTruthy();
    expect(
      screen.getAllByRole('button').map((item) => item.textContent),
    ).toEqual(['25%', '50%', '100%', '']);
    fireEvent.click(screen.getByLabelText('global.collapse'));
    expect(blur).toHaveBeenCalledTimes(2);
  });
});
