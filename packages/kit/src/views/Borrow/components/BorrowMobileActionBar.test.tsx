/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { render, screen } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { BorrowTestIDs } from '../testIDs';

import { BorrowMobileActionBar } from './BorrowMobileActionBar';

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: true, isNativeIOSPad: false },
}));
jest.mock('react-native', () => ({ StyleSheet: { hairlineWidth: 1 } }));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => ({
  Button: ({ testID }: { testID: string }) => (
    <button type="button" data-testid={testID} aria-label={testID} />
  ),
  Page: { Footer: ({ children }: { children: ReactNode }) => children },
  XStack: ({
    children,
    maxWidth,
    borderTopWidth,
  }: {
    children: ReactNode;
    maxWidth?: number;
    borderTopWidth?: number;
  }) => (
    <div data-max-width={maxWidth} data-bar={borderTopWidth ? true : undefined}>
      {children}
    </div>
  ),
  useIsVerticalTabBar: () => false,
}));

const noop = () => {};
const renderBar = ({ isIPad }: { isIPad: boolean }) => {
  jest.replaceProperty(platformEnv, 'isNativeIOSPad', isIPad);
  return render(<BorrowMobileActionBar onSupply={noop} onBorrow={noop} />)
    .container;
};

it('keeps Supply and Borrow together at a readable width on iPad', () => {
  const container = renderBar({ isIPad: true });
  const actions = container.querySelector('[data-max-width="640"]');
  expect(
    actions?.contains(screen.getByTestId(BorrowTestIDs.mobileSupplyBtn)),
  ).toBe(true);
  expect(
    actions?.contains(screen.getByTestId(BorrowTestIDs.mobileBorrowBtn)),
  ).toBe(true);
  // The bar behind them still spans the page, with its line on top.
  expect(actions?.hasAttribute('data-bar')).toBe(false);
  expect(container.querySelector('[data-bar]')?.contains(actions)).toBe(true);
});

it('fills a phone with the two buttons', () => {
  const container = renderBar({ isIPad: false });
  expect(container.querySelector('[data-max-width]')).toBeNull();
});
