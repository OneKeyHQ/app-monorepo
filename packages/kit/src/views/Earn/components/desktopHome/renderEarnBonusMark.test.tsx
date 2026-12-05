/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { render, screen } from '@testing-library/react';

import { renderEarnBonusMark } from './renderEarnBonusMark';

jest.mock('@onekeyhq/components', () => ({
  Tooltip: ({ renderTrigger }: { renderTrigger: ReactNode }) => renderTrigger,
  Stack: ({
    children,
    role,
    'aria-label': label,
  }: {
    children: ReactNode;
    role: string;
    'aria-label': string;
  }) => (
    <span role={role} aria-label={label}>
      {children}
    </span>
  ),
  Icon: ({ name, size }: { name: string; size?: string | number }) => (
    <span data-size={size}>{name}</span>
  ),
}));

it('uses the configured Bonus key even when another French tag has the same label', () => {
  const prime = { tag: 'Prime', tagKey: 'defi_pendle_prime' };
  const bonus = { tag: 'Prime', tagKey: 'earn_bonus' };
  const view = render(renderEarnBonusMark([prime, bonus]));
  expect(screen.getByRole('img', { name: 'Prime' }).textContent).toBe(
    'StarSolid',
  );
  view.rerender(
    renderEarnBonusMark([
      prime,
      { tag: 'Bonus' },
      { tag: '持有即赚取', tagKey: 'earn_hold_to_earn' },
    ]),
  );
  expect(screen.queryByRole('img')).toBeNull();
});

it('recognizes a keyed bonus alongside an older unkeyed badge', () => {
  render(
    renderEarnBonusMark([
      { tag: 'Prime' },
      { tag: 'Bonus', tagKey: 'earn_bonus' },
    ]),
  );
  expect(screen.getByRole('img', { name: 'Bonus' })).toBeTruthy();
});

// `Icon` ignores a numeric `size` and draws 24px; the 14px star is a token.
it('draws the bonus star at 14px', () => {
  render(renderEarnBonusMark([{ tag: 'Bonus', tagKey: 'earn_bonus' }]));
  expect(
    screen
      .getByRole('img', { name: 'Bonus' })
      .querySelector('[data-size]')
      ?.getAttribute('data-size'),
  ).toBe('$3.5');
});
