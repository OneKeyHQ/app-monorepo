/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { fireEvent, render, screen, within } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { EarnDepositDone } from './EarnDepositDone';

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => true }));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isDesktop: true },
}));
jest.mock('@onekeyhq/shared/src/utils/numberUtils', () => ({
  numberFormat: (value: string) => value,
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
    Icon: () => null,
    Image: ({ source }: { source: { uri: string } }) => (
      <img alt="" src={source.uri} />
    ),
    Page: {
      Footer: Box,
      FooterActions: ({
        onCancel,
        onConfirm,
      }: {
        onCancel: () => void;
        onConfirm: () => void;
      }) => (
        <div>
          <button type="button" onClick={onCancel}>
            portfolio
          </button>
          <button type="button" onClick={onConfirm}>
            done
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
jest.mock('../../../Staking/components/UniversalStake/EarnFormSummary', () => ({
  EarnOutcomeRow: ({ outcome }: { outcome: { label: string } }) => (
    <div>{outcome.label}</div>
  ),
}));
jest.mock('../../components/desktopHome/earnDesktopHomeCopy', () => ({
  useEarnDesktopHomeCopy: () => ({
    depositedTo: (amount: string, target: string) => `${amount} to ${target}`,
  }),
}));

const info = {
  amount: '1.9727',
  symbol: 'USDC',
  target: 'Morpho Pangolins USDC',
  targetLogoURI: 'https://example.test/morpho.png',
  outcome: { label: 'Est. annual earnings', values: [{ main: '0.074 USDC' }] },
};

it('shows the desktop receipt and retains the supplied outcome and actions', () => {
  platformEnv.isDesktop = true;
  const portfolio = jest.fn();
  const done = jest.fn();
  render(<EarnDepositDone info={info} onPortfolio={portfolio} onDone={done} />);
  const row = screen.getByRole('group', {
    name: '1.9727 USDC to Morpho Pangolins USDC',
  });
  expect(within(row).getByText('Morpho Pangolins USDC')).toBeTruthy();
  expect(within(row).getByText('1.9727 USDC')).toBeTruthy();
  expect(within(row).getByRole('presentation').getAttribute('src')).toBe(
    'https://example.test/morpho.png',
  );
  expect(screen.getByText('Est. annual earnings')).toBeTruthy();
  fireEvent.click(screen.getByText('portfolio'));
  fireEvent.click(screen.getByText('done'));
  expect(portfolio).toHaveBeenCalledTimes(1);
  expect(done).toHaveBeenCalledTimes(1);
});

it('keeps the original non-desktop description', () => {
  platformEnv.isDesktop = false;
  render(
    <EarnDepositDone info={info} onPortfolio={jest.fn()} onDone={jest.fn()} />,
  );
  expect(screen.queryByTestId('earn-done-receipt-row')).toBeNull();
  expect(screen.getByText('1.9727 USDC to Morpho Pangolins USDC')).toBeTruthy();
});
