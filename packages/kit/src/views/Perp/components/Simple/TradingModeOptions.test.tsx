/** @jest-environment jsdom */

import type { PropsWithChildren } from 'react';

import { fireEvent, render } from '@testing-library/react';

import { TradingModeOptions } from './TradingModeOptions';

let mockSubmitting = false;
const mockBox = ({
  children,
  accessibilityRole,
  accessibilityState,
  disabled,
  onPress,
  testID,
}: PropsWithChildren<{
  accessibilityRole?: 'radio';
  accessibilityState?: { checked: boolean };
  disabled?: boolean;
  onPress?: () => void;
  testID?: string;
}>) =>
  onPress ? (
    <button
      type="button"
      role={accessibilityRole}
      aria-checked={accessibilityState?.checked}
      data-testid={testID}
      disabled={disabled}
      onClick={onPress}
    >
      {children}
    </button>
  ) : (
    <div>{children}</div>
  );

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('react-native', () => ({
  useWindowDimensions: () => ({ width: 390, height: 844 }),
}));
jest.mock('@onekeyhq/components', () => ({
  get YStack() {
    return mockBox;
  },
  SizableText: ({ children }: PropsWithChildren) => children,
}));
jest.mock('../PerpActionButton', () => ({
  get PerpActionButton() {
    return mockBox;
  },
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid', () => ({
  useTradingLoadingAtom: () => [mockSubmitting],
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  usePerpsCustomSettingsAtom: () => [{ mobileTradingMode: 'pro' }],
}));
const mockOptionClick = jest.fn<void, [unknown]>();
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    perp: {
      common: {
        perpTradingModeOptionClick: (params: unknown) =>
          mockOptionClick(params),
      },
    },
    ui: { button: { click: jest.fn() } },
  },
}));
jest.mock('./TradingModeIllustration', () => ({
  TradingModeIllustration: ({ mode }: { mode: string }) => (
    <div data-testid="preview">{mode}</div>
  ),
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockSubmitting = false;
});

it('previews the selected mode and applies it only once on confirmation', () => {
  const onSelect = jest.fn();
  const view = render(
    <TradingModeOptions selectorId="selector" onSelect={onSelect} />,
  );
  const simple = view.getByTestId('perps-mode-dialog-simple');
  const confirm = view.getByTestId('perps-mode-dialog-confirm');
  expect(view.getByTestId('preview').textContent).toBe('pro');
  fireEvent.click(simple);
  expect(simple.getAttribute('aria-checked')).toBe('true');
  expect(view.getByTestId('preview').textContent).toBe('simple');
  expect(onSelect).not.toHaveBeenCalled();
  expect(mockOptionClick).toHaveBeenCalledWith({
    selectorId: 'selector',
    tradingUiMode: 'pro',
    selectedMode: 'simple',
  });
  fireEvent.click(confirm);
  fireEvent.click(confirm);
  expect(onSelect.mock.calls).toEqual([['simple']]);
});

it('discards an unconfirmed selection when the dialog is dismissed', () => {
  const onSelect = jest.fn();
  const first = render(
    <TradingModeOptions selectorId="selector" onSelect={onSelect} />,
  );
  fireEvent.click(first.getByTestId('perps-mode-dialog-simple'));
  first.unmount();
  const next = render(
    <TradingModeOptions selectorId="selector" onSelect={onSelect} />,
  );
  expect(next.getByTestId('preview').textContent).toBe('pro');
  expect(onSelect).not.toHaveBeenCalled();
});

it('blocks both selection and confirmation while an order is pending', () => {
  mockSubmitting = true;
  const onSelect = jest.fn();
  const view = render(
    <TradingModeOptions selectorId="selector" onSelect={onSelect} />,
  );
  fireEvent.click(view.getByTestId('perps-mode-dialog-simple'));
  fireEvent.click(view.getByTestId('perps-mode-dialog-confirm'));
  expect(view.getByTestId('preview').textContent).toBe('pro');
  expect(onSelect).not.toHaveBeenCalled();
});
