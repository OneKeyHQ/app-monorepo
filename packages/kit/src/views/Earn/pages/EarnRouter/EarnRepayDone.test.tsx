/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { fireEvent, render, screen, within } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { EarnRepayDone } from './EarnRepayDone';

let mockIsDesktopDesign = true;

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => true }));
jest.mock('../../hooks/useEarnLayout', () => ({
  ...jest.requireActual<typeof import('../../hooks/useEarnLayout')>(
    '../../hooks/useEarnLayout',
  ),
  useIsEarnDesktopDesign: () => mockIsDesktopDesign,
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
    role,
    'aria-label': label,
  }: {
    children?: ReactNode;
    testID?: string;
    role?: 'group';
    'aria-label'?: string;
  }) => (
    <div data-testid={testID} role={role} aria-label={label}>
      {children}
    </div>
  );
  return {
    XStack: Box,
    YStack: Box,
    SizableText: Box,
    Image: ({ source }: { source: { uri: string } }) => (
      <img alt="" src={source.uri} />
    ),
    Page: {
      Footer: Box,
      FooterActions: ({
        onCancel,
        onConfirm,
        onConfirmText,
      }: {
        onCancel?: () => void;
        onConfirm: () => void;
        onConfirmText: string;
      }) => (
        <div>
          {onCancel ? (
            <button type="button" onClick={onCancel}>
              cancel
            </button>
          ) : null}
          <button type="button" onClick={onConfirm}>
            {onConfirmText}
          </button>
        </div>
      ),
    },
  };
});
jest.mock('../../../Staking/components/EarnFooterFade', () => ({
  EarnFooterFade: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
}));
jest.mock('../../../Staking/components/EarnFormFooter', () => ({
  EARN_FULL_WIDTH_BUTTONS: {},
  EARN_HALF_BUTTON: {},
}));
jest.mock('./EarnDepositDone', () => ({
  EarnDoneHeader: () => <div>Transaction submitted</div>,
  formatDoneAmount: (amount: string, symbol: string) => `${amount} ${symbol}`,
}));

beforeEach(() => {
  platformEnv.isNative = false;
});

describe('EarnRepayDone', () => {
  it.each([
    ['in the window', false, true],
    ['on native', true, false],
  ])(
    'shows the market and the repaid amount with Done alone %s',
    (_name, isNative, isDesktopDesign) => {
      platformEnv.isNative = isNative;
      mockIsDesktopDesign = isDesktopDesign;
      const done = jest.fn();
      render(
        <EarnRepayDone
          symbol="USDC"
          amount="120.5"
          target="Aave V3 Ethereum"
          targetLogoURI="https://example.test/aave.png"
          onDone={done}
        />,
      );
      expect(screen.getByText('Transaction submitted')).toBeTruthy();
      const row = screen.getByTestId('earn-done-receipt-row');
      expect(within(row).getByText('Aave V3 Ethereum')).toBeTruthy();
      expect(within(row).getByText('120.5 USDC')).toBeTruthy();
      expect(within(row).getByRole('presentation').getAttribute('src')).toBe(
        'https://example.test/aave.png',
      );
      expect(screen.queryByText('cancel')).toBeNull();
      fireEvent.click(screen.getByText('global.done'));
      expect(done).toHaveBeenCalledTimes(1);
    },
  );
});
