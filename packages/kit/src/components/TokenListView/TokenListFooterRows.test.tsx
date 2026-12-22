/** @jest-environment jsdom */

import type { KeyboardEvent, ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import type { IAccountToken } from '@onekeyhq/shared/types/token';

import { TokenListFooterRows } from './TokenListFooterRows';

function MockBox({
  children,
  testID,
  role,
  tabIndex,
  onPress,
  onKeyDown,
  width,
  w,
  h,
}: {
  children?: ReactNode;
  testID?: string;
  role?: string;
  tabIndex?: number;
  onPress?: () => void;
  onKeyDown?: (event: KeyboardEvent) => void;
  width?: number | string;
  w?: number | string;
  h?: number | string;
}) {
  return (
    // Mirrors the RN props it is given; pressable rows pass role="button".
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions
    <div
      data-testid={testID}
      data-width={width ?? w}
      data-height={h}
      role={role}
      tabIndex={tabIndex}
      onClick={onPress}
      onKeyDown={onKeyDown}
    >
      {children}
    </div>
  );
}

jest.mock('@onekeyhq/components', () => ({
  Icon: ({ name }: { name: string }) => <i data-icon={name} />,
  Image: ({ source }: { source?: { uri?: string } }) => (
    <img alt="" src={source?.uri} />
  ),
  SizableText: MockBox,
  Stack: MockBox,
  XStack: MockBox,
  YStack: MockBox,
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: (
      { id }: { id: string },
      values?: Record<string, number | string>,
    ) => (values ? `${id}:${JSON.stringify(values)}` : id),
  }),
}));
jest.mock('../Currency', () => ({
  Currency: ({ children }: { children?: ReactNode }) => (
    <span data-testid="low-value-total">{children}</span>
  ),
}));

function token(key: string, logoURI?: string): IAccountToken {
  return {
    $key: key,
    address: `0x${key}`,
    symbol: key,
    name: key,
    decimals: 18,
    isNative: false,
    logoURI,
  };
}

describe('TokenListFooterRows', () => {
  it('piles the first four low-value logos, in order', () => {
    const tokens = ['a', 'b', 'c', 'd', 'e', 'f'].map((key) =>
      token(key, `https://logo/${key}.png`),
    );
    render(
      <TokenListFooterRows
        lowValue={{
          tokens,
          count: tokens.length,
          total: '0.16',
          showTotal: true,
          onPress: jest.fn(),
        }}
      />,
    );
    const row = screen.getByTestId('token-list-footer-low-value-btn');
    expect(
      Array.from(row.querySelectorAll('img')).map((img) =>
        img.getAttribute('src'),
      ),
    ).toEqual([
      'https://logo/a.png',
      'https://logo/b.png',
      'https://logo/c.png',
      'https://logo/d.png',
    ]);
    expect(row.textContent).toContain(
      'low_value_assets_count__title:{"number":6}',
    );
    expect(screen.getByTestId('low-value-total').textContent).toBe('0.16');
  });

  it('keeps four coins under four tokens, gray where there is no logo', () => {
    render(
      <TokenListFooterRows
        lowValue={{
          tokens: [token('a', 'https://logo/a.png'), token('b')],
          count: 2,
          showTotal: false,
          onPress: jest.fn(),
        }}
      />,
    );
    const coins = screen.getAllByTestId('token-list-footer-low-value-coin');
    expect(coins).toHaveLength(4);
    // Only the token with a logo draws one; the rest stay plain coins.
    expect(
      coins.map((coin) => coin.querySelector('img')?.getAttribute('src')),
    ).toEqual(['https://logo/a.png', undefined, undefined, undefined]);
  });

  it('keeps the low-value row a single control (its rule is on the page)', () => {
    render(
      <TokenListFooterRows
        lowValue={{
          tokens: [],
          count: 2,
          showTotal: false,
          onPress: jest.fn(),
        }}
      />,
    );
    expect(
      screen
        .getByTestId('token-list-footer-low-value-btn')
        .querySelectorAll('[role="button"]'),
    ).toHaveLength(1);
  });

  it('leaves the low-value total out under one cent', () => {
    render(
      <TokenListFooterRows
        lowValue={{
          tokens: [token('a')],
          count: 1,
          total: '0.001',
          showTotal: false,
          onPress: jest.fn(),
        }}
      />,
    );
    expect(screen.queryByTestId('low-value-total')).toBeNull();
  });

  it('shows only the rows it is given, risky ones under a caution shield', () => {
    render(<TokenListFooterRows risky={{ count: 347, onPress: jest.fn() }} />);
    expect(screen.queryByTestId('token-list-footer-low-value-btn')).toBeNull();
    expect(screen.queryByTestId('token-list-footer-add-token-btn')).toBeNull();
    const risky = screen.getByTestId('token-list-footer-risky-btn');
    expect(risky.textContent).toContain(
      'risk_assets_count__title:{"number":347}',
    );
    expect(risky.querySelector('[data-icon]')?.getAttribute('data-icon')).toBe(
      'ShieldExclamationSolid',
    );
  });

  it('holds the Swap column beside the table only', () => {
    const { unmount } = render(
      <TokenListFooterRows
        lowValue={{
          tokens: [token('a')],
          count: 1,
          total: '0.16',
          showTotal: true,
          onPress: jest.fn(),
        }}
        risky={{ count: 1, onPress: jest.fn() }}
      />,
    );
    // The token rows' last two thirds: the total starts in the holdings
    // column, then the empty Swap column; icons sit in the 40px icon column.
    expect(
      screen
        .getByTestId('token-list-footer-risky-btn-swap-column')
        .getAttribute('data-width'),
    ).toBe('calc(100% / 3)');
    expect(
      screen
        .getByTestId('low-value-total')
        .closest('[data-width]')
        ?.getAttribute('data-width'),
    ).toBe('calc(100% / 3 - 12px)');
    expect(
      screen
        .getByTestId('token-list-footer-risky-btn')
        .querySelector('[data-width="40"]'),
    ).not.toBeNull();
    unmount();
    render(
      <TokenListFooterRows
        layout="list"
        risky={{ count: 1, onPress: jest.fn() }}
      />,
    );
    expect(
      screen.queryByTestId('token-list-footer-risky-btn-swap-column'),
    ).toBeNull();
  });

  it('draws the 40px token icon in 56px rows in both layouts', () => {
    const rows = {
      lowValue: {
        tokens: [token('a')],
        count: 1,
        showTotal: false,
        onPress: jest.fn(),
      },
      risky: { count: 1, onPress: jest.fn() },
      addToken: { onPress: jest.fn() },
    };
    const sizes = () =>
      ['low-value', 'risky', 'add-token'].map((name) => {
        const row = screen.getByTestId(`token-list-footer-${name}-btn`);
        const icon = row.querySelector('[data-width] > [data-width]');
        return {
          row: row.getAttribute('data-height'),
          icon: [
            icon?.getAttribute('data-width'),
            icon?.getAttribute('data-height'),
          ],
        };
      });
    const expected = Array.from({ length: 3 }, () => ({
      row: '56',
      icon: ['40', '40'],
    }));
    const { rerender } = render(<TokenListFooterRows {...rows} />);
    expect(sizes()).toEqual(expected);

    rerender(<TokenListFooterRows {...rows} layout="list" />);
    expect(sizes()).toEqual(expected);
  });

  it('draws a line above each table row but the first, which has one under token rows', () => {
    const rows = {
      lowValue: {
        tokens: [token('a')],
        count: 1,
        total: '0.16',
        showTotal: true,
        onPress: jest.fn(),
      },
      risky: { count: 1, onPress: jest.fn() },
      addToken: { onPress: jest.fn() },
    };
    const line = (row: string) =>
      screen.queryByTestId(`token-list-footer-${row}-btn-line`);
    const { rerender } = render(<TokenListFooterRows {...rows} />);
    expect(line('low-value')).toBeNull();
    expect(line('risky')).not.toBeNull();
    expect(line('add-token')).not.toBeNull();

    rerender(<TokenListFooterRows {...rows} belowTokenRows />);
    expect(line('low-value')).not.toBeNull();

    rerender(<TokenListFooterRows {...rows} layout="list" belowTokenRows />);
    expect(line('low-value')).toBeNull();
    expect(line('risky')).toBeNull();
    expect(line('add-token')).toBeNull();
  });

  it('opens each row by click, Enter or Space', () => {
    const onLowValue = jest.fn();
    const onRisky = jest.fn();
    const onAddToken = jest.fn();
    render(
      <TokenListFooterRows
        lowValue={{
          tokens: [],
          count: 0,
          showTotal: false,
          onPress: onLowValue,
        }}
        risky={{ count: 1, onPress: onRisky }}
        addToken={{ onPress: onAddToken }}
      />,
    );
    // The row takes the click; its label is the keyboard and screen reader
    // button, so the low-value "?" is not nested inside a button.
    const lowValue = screen.getByTestId('token-list-footer-low-value-btn');
    expect(lowValue.getAttribute('role')).toBeNull();
    const lowValueLabel = screen.getByTestId(
      'token-list-footer-low-value-btn-label',
    );
    expect(lowValueLabel.getAttribute('role')).toBe('button');
    expect(lowValueLabel.getAttribute('tabindex')).toBe('0');

    fireEvent.click(lowValue);
    fireEvent.keyDown(screen.getByTestId('token-list-footer-risky-btn-label'), {
      key: 'Enter',
    });
    const addToken = screen.getByTestId(
      'token-list-footer-add-token-btn-label',
    );
    fireEvent.keyDown(addToken, { key: ' ' });
    fireEvent.keyDown(addToken, { key: 'a' });

    expect(onLowValue).toHaveBeenCalledTimes(1);
    expect(onRisky).toHaveBeenCalledTimes(1);
    expect(onAddToken).toHaveBeenCalledTimes(1);
  });
});
