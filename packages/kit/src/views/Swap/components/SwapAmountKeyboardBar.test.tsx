/** @jest-environment jsdom */
// The percentage bar on the amount keyboard exists on iPhones only: the iOS
// file attaches it, every other platform gets the no-op default.

import type { ReactNode } from 'react';

import { render, renderHook } from '@testing-library/react';

import * as otherPlatforms from './SwapAmountKeyboardBar';
import {
  SwapAmountKeyboardBar,
  useSwapAmountKeyboardBarID,
} from './SwapAmountKeyboardBar.ios';

let mockIsNativeIOSPhone = true;

jest.mock('react-native', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  return {
    InputAccessoryView: ({
      children,
      nativeID,
    }: {
      children?: ReactNode;
      nativeID?: string;
    }) =>
      createElement(
        'div',
        { 'data-testid': 'accessory', 'data-native-id': nativeID },
        children,
      ),
  };
});
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    get isNativeIOSPhone() {
      return mockIsNativeIOSPhone;
    },
  },
}));
jest.mock('./PercentageStageOnKeyboard', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  return {
    PercentageStageOnKeyboard: ({
      disabled,
      onSelectPercentageStage,
      stageList,
    }: {
      disabled?: boolean;
      onSelectPercentageStage?: (stage: number) => void;
      stageList?: number[];
    }) =>
      createElement('button', {
        type: 'button',
        'data-testid': 'stages',
        'data-stages': stageList ? stageList.join(',') : 'default',
        'data-disabled': String(!!disabled),
        onClick: () => onSelectPercentageStage?.(50),
      }),
  };
});

beforeEach(() => {
  mockIsNativeIOSPhone = true;
});

it('an iPhone mounts the stages under the ID its text field carries', () => {
  const onSelectPercentageStage = jest.fn();
  const { result } = renderHook(() => useSwapAmountKeyboardBarID(true));
  const nativeID = result.current;
  expect(nativeID).toBeTruthy();

  const view = render(
    <SwapAmountKeyboardBar
      nativeID={nativeID}
      stageList={[25, 50]}
      onSelectPercentageStage={onSelectPercentageStage}
    />,
  );

  expect(view.getByTestId('accessory').getAttribute('data-native-id')).toBe(
    nativeID,
  );
  const stages = view.getByTestId('stages');
  expect(stages.getAttribute('data-stages')).toBe('25,50');
  expect(stages.getAttribute('data-disabled')).toBe('false');
  stages.click();
  expect(onSelectPercentageStage).toHaveBeenCalledWith(50);
});

// The stages refuse a press while disabled (covered with PercentageStageRow);
// the bar only has to hand the state on.
it('a host that is not ready hands the stages their disabled state', () => {
  const { result } = renderHook(() => useSwapAmountKeyboardBarID(true));

  const view = render(
    <SwapAmountKeyboardBar nativeID={result.current} disabled />,
  );

  expect(view.getByTestId('stages').getAttribute('data-disabled')).toBe('true');
});

it('two amount inputs never share a bar', () => {
  const first = renderHook(() => useSwapAmountKeyboardBarID(true));
  const second = renderHook(() => useSwapAmountKeyboardBarID(true));

  expect(first.result.current).not.toBe(second.result.current);
});

it('a host without a text field to attach to gets no bar', () => {
  const { result } = renderHook(() => useSwapAmountKeyboardBarID(false));
  expect(result.current).toBeUndefined();

  const view = render(<SwapAmountKeyboardBar nativeID={result.current} />);
  expect(view.queryByTestId('accessory')).toBeNull();
});

it('an iPad gets no bar', () => {
  mockIsNativeIOSPhone = false;
  const { result } = renderHook(() => useSwapAmountKeyboardBarID(true));

  expect(result.current).toBeUndefined();
});

it('other platforms attach nothing to the keyboard', () => {
  const { result } = renderHook(() =>
    otherPlatforms.useSwapAmountKeyboardBarID(true),
  );
  expect(result.current).toBeUndefined();

  const view = render(<otherPlatforms.SwapAmountKeyboardBar nativeID="any" />);
  expect(view.container.innerHTML).toBe('');
});
