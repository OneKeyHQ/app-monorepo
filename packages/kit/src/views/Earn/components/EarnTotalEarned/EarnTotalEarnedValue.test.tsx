/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, render, screen } from '@testing-library/react';

import {
  EarnTotalEarnedLiveValue,
  EarnTotalEarnedValue,
} from './EarnTotalEarnedValue';

let mockHideValue = false;

jest.mock('@onekeyhq/components', () => {
  const fontSizes: Record<string, number> = {
    $bodyMd: 14,
    $bodyMdMedium: 14,
    $headingXl: 20,
  };
  return {
    getFontSize: (size: string) => fontSizes[size],
    XStack: ({
      children,
      testID,
    }: {
      children?: ReactNode;
      testID?: string;
    }) => <div data-testid={testID}>{children}</div>,
    SizableText: ({
      children,
      testID,
      color,
      size,
      opacity,
      y,
    }: {
      children?: ReactNode;
      testID?: string;
      color?: string;
      size?: string;
      opacity?: number;
      y?: number;
    }) => (
      <span
        data-testid={testID}
        data-color={color}
        data-size={size}
        data-opacity={opacity}
        data-y={y}
      >
        {children}
      </span>
    ),
  };
});
jest.mock('../desktopHome/EarnTickingTotal', () => ({ ASTERISK_DROP: 0.16 }));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsValuePersistAtom: () => [{ hideValue: mockHideValue }],
}));

const AS_OF = Date.UTC(2026, 11, 6, 8, 0, 0);
// The account in BACKEND-REQUIREMENTS §3.3: +$1.55 all time, 1.1 cents a day
const ACCOUNT = {
  value: '1.553180214377',
  currency: '$',
  ratePerDay: '0.011063920135',
  asOf: AS_OF,
};

const parts = (testID: string) =>
  Array.from(screen.getByTestId(testID).querySelectorAll('span')).map(
    (span) => ({
      text: span.textContent,
      color: span.getAttribute('data-color'),
      opacity: span.getAttribute('data-opacity'),
    }),
  );

beforeEach(() => {
  mockHideValue = false;
});

describe('EarnTotalEarnedValue', () => {
  it('writes the figure signed, green only for a gain', () => {
    const { rerender } = render(
      <EarnTotalEarnedValue
        value="0.0053"
        unit={{ currency: '$' }}
        testID="value"
      />,
    );
    expect(screen.getByTestId('value').textContent).toBe('+$0.0053');
    expect(screen.getByTestId('value').getAttribute('data-color')).toBe(
      '$textSuccess',
    );

    rerender(
      <EarnTotalEarnedValue
        value="0"
        unit={{ tokenSymbol: 'SOL' }}
        testID="value"
      />,
    );
    expect(screen.getByTestId('value').textContent).toBe('+0 SOL');
    expect(screen.getByTestId('value').getAttribute('data-color')).toBe(
      '$text',
    );
  });

  it('renders nothing for a value that is not a number', () => {
    render(
      <EarnTotalEarnedValue value="" unit={{ currency: '$' }} testID="value" />,
    );
    expect(screen.queryByTestId('value')).toBeNull();
  });

  it('writes a syncing figure not counted yet as an unsigned, subdued 0.00 (D833)', () => {
    const { rerender } = render(
      <EarnTotalEarnedValue
        value="0"
        unit={{ tokenSymbol: 'USDC' }}
        syncing
        testID="value"
      />,
    );
    const figure = () => screen.getByTestId('value');
    expect(figure().textContent).toBe('0.00 USDC');
    expect(figure().getAttribute('data-color')).toBe('$textSubdued');

    rerender(
      <EarnTotalEarnedValue
        value="0"
        unit={{ currency: '$' }}
        syncing
        testID="value"
      />,
    );
    expect(figure().textContent).toBe('$0.00');
    expect(figure().getAttribute('data-color')).toBe('$textSubdued');

    // Once the position is counted, its zero is the signed, plain +0
    rerender(
      <EarnTotalEarnedValue
        value="0"
        unit={{ tokenSymbol: 'USDC' }}
        testID="value"
      />,
    );
    expect(figure().textContent).toBe('+0 USDC');
    expect(figure().getAttribute('data-color')).toBe('$text');
  });

  it('keeps the last figure of a syncing position as it was written', () => {
    render(
      <EarnTotalEarnedValue
        value="0.0214"
        unit={{ tokenSymbol: 'USDC' }}
        syncing
        testID="value"
      />,
    );
    expect(screen.getByTestId('value').textContent).toBe('+0.0214 USDC');
    expect(screen.getByTestId('value').getAttribute('data-color')).toBe(
      '$textSuccess',
    );
  });

  it('masks a syncing figure while amounts are hidden', () => {
    mockHideValue = true;
    render(
      <EarnTotalEarnedValue
        value="0"
        unit={{ tokenSymbol: 'USDC' }}
        syncing
        testID="value"
      />,
    );
    expect(screen.getByTestId('value').textContent).toBe('****');
    expect(screen.getByTestId('value').getAttribute('data-color')).toBe(
      '$text',
    );
  });

  it('masks the figure in the plain color, where it stands', () => {
    mockHideValue = true;
    render(
      <EarnTotalEarnedValue
        value="-0.42"
        unit={{ currency: '$' }}
        size="$headingXl"
        testID="value"
      />,
    );
    const masked = screen.getByTestId('value');
    expect(masked.textContent).toBe('****');
    expect(masked.getAttribute('data-color')).toBe('$text');
    expect(masked.getAttribute('data-size')).toBe('$headingXl');
    expect(masked.getAttribute('data-y')).toBeNull();
  });

  it('masks the figure as the masked figures beside it are', () => {
    mockHideValue = true;
    const { rerender } = render(
      <EarnTotalEarnedValue
        value="1.55"
        unit={{ currency: '$' }}
        size="$headingXl"
        hiddenColor="$textSubdued"
        lowerHiddenAsterisks
        testID="value"
      />,
    );
    const masked = () => screen.getByTestId('value');
    expect(masked().getAttribute('data-color')).toBe('$textSubdued');
    // 20 px asterisks drop 0.16 of their size
    expect(masked().getAttribute('data-y')).toBe('3');

    // SizableText's own size when none is given
    rerender(
      <EarnTotalEarnedValue
        value="1.55"
        unit={{ currency: '$' }}
        lowerHiddenAsterisks
        testID="value"
      />,
    );
    expect(masked().getAttribute('data-y')).toBe('2');
    expect(masked().getAttribute('data-color')).toBe('$text');
  });

  it('is not lowered or recolored while amounts show', () => {
    render(
      <EarnTotalEarnedValue
        value="1.55"
        unit={{ currency: '$' }}
        hiddenColor="$textSubdued"
        lowerHiddenAsterisks
        testID="value"
      />,
    );
    const figure = screen.getByTestId('value');
    expect(figure.textContent).toBe('+$1.55');
    expect(figure.getAttribute('data-color')).toBe('$textSuccess');
    expect(figure.getAttribute('data-y')).toBeNull();
  });
});

describe('EarnTotalEarnedLiveValue', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(AS_OF);
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('counts on from the server figure, its further decimals dimmed', () => {
    render(<EarnTotalEarnedLiveValue {...ACCOUNT} testID="live" />);
    expect(parts('live')).toEqual([
      { text: '+$1.55', color: '$textSuccess', opacity: null },
      { text: '31802', color: '$textSuccess', opacity: '0.5' },
    ]);
    expect(
      screen
        .getByTestId('live')
        .querySelector('span')
        ?.getAttribute('data-size'),
    ).toBe('$bodyMdMedium');

    act(() => {
      jest.advanceTimersByTime(60_000);
    });
    // 1.553180214377 + 0.011063920135 / 1440 = 1.5531878976…
    expect(parts('live').map(({ text }) => text)).toEqual(['+$1.55', '31878']);
  });

  it('carries the cents on when the decimals roll over', () => {
    render(
      <EarnTotalEarnedLiveValue
        {...ACCOUNT}
        value="1.5599999"
        asOf={AS_OF - 60_000}
        testID="live"
      />,
    );
    // 1.5599999 + 0.011063920135 / 1440 = 1.5600075832…
    expect(parts('live').map(({ text }) => text)).toEqual(['+$1.56', '00075']);
  });

  it('starts from +$0.00 on the first read of a deposit', () => {
    render(<EarnTotalEarnedLiveValue {...ACCOUNT} value="0" testID="live" />);
    expect(parts('live')).toEqual([
      { text: '+$0.00', color: '$text', opacity: null },
      { text: '00000', color: '$text', opacity: '0.5' },
    ]);
    act(() => {
      jest.advanceTimersByTime(5000);
    });
    expect(parts('live')).toEqual([
      { text: '+$0.00', color: '$textSuccess', opacity: null },
      { text: '00006', color: '$textSuccess', opacity: '0.5' },
    ]);
  });

  it('stands still for a rate of zero or below, and for a loss', () => {
    const { rerender } = render(
      <EarnTotalEarnedLiveValue {...ACCOUNT} ratePerDay="0" testID="live" />,
    );
    expect(parts('live')).toEqual([
      { text: '+$1.55', color: '$textSuccess', opacity: null },
    ]);
    expect(jest.getTimerCount()).toBe(0);

    rerender(
      <EarnTotalEarnedLiveValue
        {...ACCOUNT}
        ratePerDay="-0.002"
        testID="live"
      />,
    );
    expect(jest.getTimerCount()).toBe(0);

    rerender(
      <EarnTotalEarnedLiveValue {...ACCOUNT} value="-0.42" testID="live" />,
    );
    expect(parts('live')).toEqual([
      { text: '-$0.42', color: '$text', opacity: null },
    ]);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('stands still while paused and goes on from where the time is when resumed', () => {
    const { rerender } = render(
      <EarnTotalEarnedLiveValue {...ACCOUNT} paused testID="live" />,
    );
    expect(jest.getTimerCount()).toBe(0);
    act(() => {
      jest.advanceTimersByTime(60_000);
    });
    expect(parts('live').map(({ text }) => text)).toEqual(['+$1.55', '31802']);

    rerender(<EarnTotalEarnedLiveValue {...ACCOUNT} testID="live" />);
    expect(jest.getTimerCount()).toBe(1);
    expect(parts('live').map(({ text }) => text)).toEqual(['+$1.55', '31878']);
  });

  it('masks the figure and keeps no clock while amounts are hidden', () => {
    mockHideValue = true;
    render(<EarnTotalEarnedLiveValue {...ACCOUNT} testID="live" />);
    const masked = screen.getByTestId('live');
    expect(masked.textContent).toBe('****');
    expect(masked.getAttribute('data-color')).toBe('$text');
    expect(masked.getAttribute('data-size')).toBe('$bodyMdMedium');
    expect(masked.getAttribute('data-y')).toBeNull();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('masks the figure as the masked figures beside it are', () => {
    mockHideValue = true;
    render(
      <EarnTotalEarnedLiveValue
        {...ACCOUNT}
        hiddenColor="$textSubdued"
        lowerHiddenAsterisks
        testID="live"
      />,
    );
    const masked = screen.getByTestId('live');
    expect(masked.textContent).toBe('****');
    expect(masked.getAttribute('data-color')).toBe('$textSubdued');
    // 14 px asterisks drop 0.16 of their size, rounded
    expect(masked.getAttribute('data-y')).toBe('2');
    expect(jest.getTimerCount()).toBe(0);
  });

  it('stops its clock when it goes', () => {
    const { unmount } = render(
      <EarnTotalEarnedLiveValue {...ACCOUNT} testID="live" />,
    );
    expect(jest.getTimerCount()).toBe(1);
    unmount();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('renders nothing for a value that is not a number', () => {
    render(<EarnTotalEarnedLiveValue {...ACCOUNT} value="n/a" testID="live" />);
    expect(screen.queryByTestId('live')).toBeNull();
  });
});
