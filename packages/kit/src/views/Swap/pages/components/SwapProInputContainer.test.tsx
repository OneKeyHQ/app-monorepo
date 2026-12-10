/** @jest-environment jsdom */
// Where the page provides the in-app keypad (phones and tablets), a Pro
// market order's amount keeps the system keyboard and its quick amounts down
// and raises the keypad while it holds the focus. A limit order, and the
// amount without the keypad, keep the system keyboard.

import type { ReactNode } from 'react';

import { act, render } from '@testing-library/react';

import {
  ESwapProTradeType,
  SwapAmountInputAccessoryViewID,
} from '@onekeyhq/shared/types/swap/types';

import {
  SwapAmountKeypadContext,
  createSwapAmountKeypadStore,
} from './SwapAmountKeypadContext';
import SwapProInputContainer from './SwapProInputContainer';

type IMockInputProps = {
  inputAccessoryViewID?: string;
  showSoftInputOnFocus?: boolean;
  onFocus?: () => void;
  onBlur?: () => void;
};
let mockLastInputProps: IMockInputProps | undefined;
let mockTradeType = ESwapProTradeType.MARKET;

jest.mock('@onekeyhq/components', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const Box = ({ children }: { children?: ReactNode }) =>
    createElement('div', null, children);
  return {
    Input: (props: IMockInputProps) => {
      mockLastInputProps = props;
      return createElement('input', { 'data-testid': 'pro-amount' });
    },
    SizableText: Box,
    Skeleton: Box,
    Stack: Box,
    YStack: Box,
  };
});
// The keypad's shake runs on Reanimated, which this web suite doesn't load
jest.mock('@onekeyhq/kit/src/components/AmountKeypad', () => ({
  AmountRejectShake: ({ children }: { children: ReactNode }) => children,
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => true,
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/swap', () => ({
  useSwapFromTokenAmountAtom: () => [{ value: '' }, jest.fn()],
  useSwapProInputAmountAtom: () => ['', jest.fn()],
  useSwapProTradeTypeAtom: () => [mockTradeType],
}));
jest.mock('@onekeyhq/kit/src/views/Swap/utils/swapAmountUtils', () => ({
  buildSwapMaxAmountSnapshot: jest.fn(),
  getSwapDisplayDecimals: () => 6,
}));
// The quick amounts ride on the iPhone keyboard
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNativeIOSPhone: true },
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('react-native', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  return {
    ...jest.requireActual<typeof import('react-native')>('react-native'),
    InputAccessoryView: ({ children }: { children?: ReactNode }) =>
      createElement('div', null, children),
  };
});
jest.mock('../../hooks/useSwapPro', () => ({
  useSwapLimitPriceCheck: jest.fn(),
  useSwapProAccount: () => ({ result: undefined }),
  useSwapProInputToken: () => ({ symbol: 'USDC', decimals: 6 }),
  useSwapProToToken: () => undefined,
}));
jest.mock('../../hooks/useSwapProAmountSlider', () => ({
  useSwapProAmountSlider: () => ({
    sliderValue: 0,
    sliderDisabled: false,
    onSliderChange: jest.fn(),
    onSlideStart: jest.fn(),
    onSlideComplete: jest.fn(),
  }),
}));
jest.mock('./SwapAmountKeypad', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  return {
    SwapAmountKeypad: ({ visible }: { visible: boolean }) =>
      createElement('div', {
        'data-testid': 'pro-keypad',
        'data-visible': String(visible),
      }),
  };
});
jest.mock('./SwapInputContainer', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  return {
    PercentageStageOnKeyboard: () =>
      createElement('div', { 'data-testid': 'keyboard-stages' }),
  };
});
jest.mock('./SwapProAmountSlider', () => ({
  __esModule: true,
  default: () => null,
}));

function renderAmount({ withKeypad }: { withKeypad: boolean }) {
  const amount = <SwapProInputContainer onSelectPercentageStage={jest.fn()} />;
  if (!withKeypad) return render(amount);
  const store = createSwapAmountKeypadStore();
  return render(
    <SwapAmountKeypadContext.Provider value={store}>
      {amount}
    </SwapAmountKeypadContext.Provider>,
  );
}

beforeEach(() => {
  mockLastInputProps = undefined;
  mockTradeType = ESwapProTradeType.MARKET;
});

it('on the keypad a market amount keeps the system keyboard and its quick amounts down, and focus raises the keypad', () => {
  const view = renderAmount({ withKeypad: true });
  const keypadVisible = () =>
    view.getByTestId('pro-keypad').getAttribute('data-visible');

  expect(mockLastInputProps?.showSoftInputOnFocus).toBe(false);
  expect(mockLastInputProps?.inputAccessoryViewID).toBeUndefined();
  expect(view.queryByTestId('keyboard-stages')).toBeNull();
  expect(keypadVisible()).toBe('false');

  act(() => mockLastInputProps?.onFocus?.());
  expect(keypadVisible()).toBe('true');

  act(() => mockLastInputProps?.onBlur?.());
  expect(keypadVisible()).toBe('false');
});

it('a limit order keeps the system keyboard and its quick amounts', () => {
  mockTradeType = ESwapProTradeType.LIMIT;
  const view = renderAmount({ withKeypad: true });

  expect(mockLastInputProps?.showSoftInputOnFocus).toBeUndefined();
  expect(mockLastInputProps?.inputAccessoryViewID).toBe(
    SwapAmountInputAccessoryViewID,
  );
  expect(view.getByTestId('keyboard-stages')).toBeTruthy();
  expect(view.queryByTestId('pro-keypad')).toBeNull();
});

it('without the keypad the amount keeps the system keyboard', () => {
  const view = renderAmount({ withKeypad: false });

  expect(mockLastInputProps?.showSoftInputOnFocus).toBeUndefined();
  expect(mockLastInputProps?.inputAccessoryViewID).toBe(
    SwapAmountInputAccessoryViewID,
  );
  expect(view.queryByTestId('pro-keypad')).toBeNull();
});
