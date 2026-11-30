/** @jest-environment jsdom */

import { render } from '@testing-library/react';

import { PerpActionButton } from './PerpActionButton';

jest.mock('@onekeyhq/components', () => ({
  Button: ({
    children,
    bg,
    hoverStyle,
    pressStyle,
    disabled,
    loading,
  }: {
    children: React.ReactNode;
    disabled?: boolean;
    loading?: boolean;
    bg: string;
    hoverStyle: { bg: string };
    pressStyle: { bg: string };
  }) => (
    <div
      data-bg={bg}
      data-hover={hoverStyle.bg}
      data-press={pressStyle.bg}
      data-disabled={disabled}
      data-loading={loading}
    >
      {children}
    </div>
  ),
  SizableText: ({
    children,
    color,
  }: {
    children: React.ReactNode;
    color: string;
  }) => <span data-color={color}>{children}</span>,
}));

it.each([
  ['primary', 'Deposit', '$bgPrimary', '$textInverse', true, true],
  ['accent', 'Long BTC', '$bgAccent', '$textInverse', true, false],
  [
    'destructive',
    'Short BTC',
    '$bgCriticalStrong',
    '$textOnColor',
    false,
    true,
  ],
] as const)(
  'keeps the %s action palette and state',
  (variant, label, bg, color, disabled, loading) => {
    const { getByText } = render(
      <PerpActionButton variant={variant} disabled={disabled} loading={loading}>
        {label}
      </PerpActionButton>,
    );
    const text = getByText(label);
    expect(text.dataset.color).toBe(color);
    expect(text.parentElement?.dataset).toMatchObject({
      bg,
      hover: `${bg}Hover`,
      press: `${bg}Active`,
      disabled: String(disabled),
      loading: String(loading),
    });
  },
);
