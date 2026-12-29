/** @jest-environment jsdom */

import type { ReactNode, Ref } from 'react';

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

import { ESwapSlippageSegmentKey } from '@onekeyhq/shared/types/swap/types';

import SlippageSettingDialog from './SlippageSettingDialog';

type IChildren = { children: ReactNode };

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

jest.mock('@onekeyhq/components', () => ({
  YStack: ({ children, minHeight }: IChildren & { minHeight?: number }) => (
    <div
      data-testid={minHeight ? 'reserved-space' : undefined}
      style={{ minHeight }}
    >
      {children}
    </div>
  ),
  XStack: ({ children }: IChildren) => <div>{children}</div>,
  SizableText: ({
    children,
    onLayout,
  }: IChildren & {
    onLayout?: (event: { nativeEvent: { layout: { height: number } } }) => void;
  }) => (
    <span
      ref={(node) => {
        if (node) onLayout?.({ nativeEvent: { layout: { height: 72 } } });
      }}
    >
      {children}
    </span>
  ),
  SegmentControl: ({
    options,
    onChange,
  }: {
    options: { value: string }[];
    onChange: (value: string) => void;
  }) =>
    options.map(({ value }) => (
      <button key={value} type="button" onClick={() => onChange(value)}>
        {value}
      </button>
    )),
  Keyboard: { dismiss: jest.fn() },
  Input: ({
    ref,
    value,
    autoFocus,
    disabled,
    onChangeText,
  }: {
    ref?: Ref<HTMLInputElement>;
    value: string;
    autoFocus: boolean;
    disabled: boolean;
    onChangeText: (value: string) => void;
  }) => (
    <input
      ref={ref}
      onChange={(event) => onChangeText(event.target.value)}
      value={value}
      autoFocus={autoFocus}
      disabled={disabled}
    />
  ),
  Button: ({ children, onPress }: IChildren & { onPress: () => void }) => (
    <button type="button" onClick={onPress}>
      {children}
    </button>
  ),
  Divider: () => null,
  Dialog: { Footer: () => null },
}));

const props = {
  swapSlippage: { key: ESwapSlippageSegmentKey.AUTO, value: 1 },
  autoValue: 1,
  onSave: jest.fn(),
  isMEV: false,
};

describe('SlippageSettingDialog', () => {
  it.each([false, true])(
    'keeps the measured Auto space when focusing Custom (compact=%s)',
    async (compact) => {
      render(
        <SlippageSettingDialog {...props} sheetLayout={{ compact }} isMEV />,
      );
      fireEvent.click(screen.getByText('Custom'));

      const preset = screen.getByText('0.5%');
      const space = screen.getByTestId('reserved-space');
      expect(space.style.minHeight).toBe('72px');
      expect(space.contains(preset)).toBe(!compact);
      await waitFor(() =>
        expect(document.activeElement).toBe(screen.getByRole('textbox')),
      );
      fireEvent.change(screen.getByRole('textbox'), {
        target: { value: '10' },
      });
      const warning = await screen.findByText(/warning_message_1/);
      expect(space.firstElementChild).toBe(warning);
      fireEvent.click(preset);
      expect(space.contains(warning)).toBe(false);
      expect(screen.getByDisplayValue('0.5')).toBeTruthy();
      fireEvent.click(screen.getByText('Auto'));
      expect(screen.queryByText('0.5%')).toBeNull();
      expect(screen.getByDisplayValue('1')).toBeTruthy();
    },
  );

  it.each(['Auto', '0.5%'])(
    'does not let a pending edit override %s',
    (choice) => {
      jest.useFakeTimers();
      try {
        render(
          <SlippageSettingDialog {...props} sheetLayout={{ compact: false }} />,
        );
        fireEvent.click(screen.getByText('Custom'));
        fireEvent.change(screen.getByRole('textbox'), {
          target: { value: '10' },
        });
        fireEvent.click(screen.getByText(choice));
        act(() => {
          jest.runOnlyPendingTimers();
        });
        expect(
          screen.getByDisplayValue(choice === 'Auto' ? '1' : '0.5'),
        ).toBeTruthy();
        expect(screen.queryByText(/warning_message_1/)).toBeNull();
      } finally {
        jest.useRealTimers();
      }
    },
  );

  it('keeps presets next to the input for other callers', () => {
    render(<SlippageSettingDialog {...props} />);
    fireEvent.click(screen.getByText('Custom'));
    expect(screen.getByRole('textbox').parentElement).toBe(
      screen.getByText('0.5%').parentElement?.parentElement,
    );
  });
});
