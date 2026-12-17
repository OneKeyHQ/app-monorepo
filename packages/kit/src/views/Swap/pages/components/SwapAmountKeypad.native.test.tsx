/** @jest-environment jsdom */
// OK-69391: on Android the keypad's overlay is mounted outside the app's
// root view, where the keys' gesture-handler taps never fire without a
// gesture handler root of their own.
import type { ReactNode } from 'react';

import { render } from '@testing-library/react';

let mockIsAndroid = true;
let mockOverlayNode: ReactNode = null;

jest.mock('react-native', () => ({
  BackHandler: {
    addEventListener: () => ({ remove: () => {} }),
  },
  Keyboard: {
    addListener: () => ({ remove: () => {} }),
    dismiss: () => {},
    isVisible: () => false,
    metrics: () => undefined,
  },
  StyleSheet: {
    absoluteFill: {},
    create: <T,>(styles: T) => styles,
  },
  View: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  useWindowDimensions: () => ({ width: 400, height: 800 }),
}));
jest.mock('react-native-gesture-handler', () => ({
  GestureHandlerRootView: ({ children }: { children?: ReactNode }) => (
    <div data-testid="keypad-gesture-root">{children}</div>
  ),
}));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: {
    View: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  },
  Easing: { bezier: () => () => 0 },
  useAnimatedStyle: () => ({}),
  useReducedMotion: () => false,
  useSharedValue: (value: number) => ({ value }),
  withTiming: (value: number) => value,
}));
jest.mock('react-native-safe-area-context', () => ({
  initialWindowMetrics: { insets: { bottom: 0 } },
}));
jest.mock('@onekeyfe/react-native-native-overlay', () => ({
  OverlayView: ({ children }: { children?: ReactNode }) => (
    <div>{children}</div>
  ),
}));
// The test setup maps every @onekeyhq/components path to one module, so
// one mock serves both imports
const mockComponents = () => ({
  YStack: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  mountImperativeOverlay: () => ({
    update: (node: ReactNode) => {
      mockOverlayNode = node;
    },
    destroy: () => {},
  }),
});
jest.mock('@onekeyhq/components', () => mockComponents());
jest.mock('@onekeyhq/components/src/shared/imperativeOverlayMount', () =>
  mockComponents(),
);
jest.mock('@onekeyhq/kit/src/components/AmountKeypad', () => ({
  AMOUNT_KEYPAD_SLOT_ROOM: { compact: 0 },
  AmountKeypad: () => <div data-testid="swap-keys" />,
  AmountKeypadPanel: ({ children }: { children?: ReactNode }) => (
    <div>{children}</div>
  ),
  AmountKeypadShortcut: () => null,
}));
jest.mock('@onekeyhq/kit/src/views/Swap/utils/swapAmountKeypadFit', () => ({
  fitSwapAmountKeypad: () => ({ rowHeight: 64, coversAction: false }),
}));
jest.mock('@onekeyhq/kit/src/views/Swap/utils/swapAmountUtils', () => ({
  getSwapDisplayDecimals: () => 6,
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/swap', () => ({
  useSwapTypeSwitchAtom: () => ['swap'],
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    get isNativeAndroid() {
      return mockIsAndroid;
    },
    isNativeIOSPad: false,
  },
}));

const { SwapAmountKeypad } = jest.requireActual<
  typeof import('./SwapAmountKeypad.native')
>('./SwapAmountKeypad.native');

function renderKeys() {
  mockOverlayNode = null;
  render(
    <SwapAmountKeypad
      visible
      token={undefined}
      value=""
      onChange={() => {}}
      onReject={() => {}}
    />,
  );
  return render(<>{mockOverlayNode}</>);
}

it('gives the keys a gesture handler root of their own on Android', () => {
  mockIsAndroid = true;
  const { getByTestId } = renderKeys();
  expect(
    getByTestId('keypad-gesture-root').contains(getByTestId('swap-keys')),
  ).toBe(true);
});

it('leaves iOS as it was', () => {
  mockIsAndroid = false;
  const { getByTestId, queryByTestId } = renderKeys();
  expect(getByTestId('swap-keys')).toBeTruthy();
  expect(queryByTestId('keypad-gesture-root')).toBeNull();
});
