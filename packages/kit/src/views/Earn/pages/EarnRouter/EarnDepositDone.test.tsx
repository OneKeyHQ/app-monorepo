/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { fireEvent, render, screen, within } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { EarnDepositDone } from './EarnDepositDone';

const mockExplorer = jest.fn<void, [unknown]>();
jest.mock('@onekeyhq/kit/src/utils/explorerUtils', () => ({
  openTransactionDetailsUrl: (args: unknown) => mockExplorer(args),
}));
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
    Button: ({
      children,
      onPress,
    }: {
      children: ReactNode;
      onPress: () => void;
    }) => (
      <button type="button" onClick={onPress}>
        {children}
      </button>
    ),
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

beforeEach(() => {
  platformEnv.isNative = false;
});

it('shows one successful Unitas deposit with its details, explorer and portfolio actions', () => {
  const portfolio = jest.fn();
  const done = jest.fn();
  render(
    <EarnDepositDone
      info={{
        ...info,
        target: 'Unitas',
        serverReceipt: {
          status: 'success',
          networkId: 'evm--1',
          txId: '0xdeposit',
        },
      }}
      onPortfolio={portfolio}
      onDone={done}
    />,
  );
  expect(
    screen.getByText(ETranslations.swap_review_transaction_succeeded),
  ).toBeTruthy();
  expect(
    screen.queryByText(ETranslations.feedback_transaction_submitted),
  ).toBeNull();
  expect(
    screen.getByRole('group', { name: '1.9727 USDC to Unitas' }),
  ).toBeTruthy();
  fireEvent.click(
    screen.getByText(ETranslations.swap_history_detail_view_in_browser),
  );
  expect(mockExplorer).toHaveBeenCalledWith({
    networkId: 'evm--1',
    txid: '0xdeposit',
    openInExternal: true,
  });
  fireEvent.click(screen.getByText('portfolio'));
  fireEvent.click(screen.getByText('done'));
  expect(portfolio).toHaveBeenCalledTimes(1);
  expect(done).toHaveBeenCalledTimes(1);
});

it('shows the desktop receipt and retains the supplied outcome and actions', () => {
  mockIsDesktopDesign = true;
  const portfolio = jest.fn();
  const done = jest.fn();
  render(<EarnDepositDone info={info} onPortfolio={portfolio} onDone={done} />);
  expect(
    screen.getByText(ETranslations.feedback_transaction_submitted),
  ).toBeTruthy();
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

// Below 768 px the done view keeps the receipt: the old description line is
// gone on every non-native platform
it('shows the receipt instead of the description line in a narrow window', () => {
  mockIsDesktopDesign = false;
  render(
    <EarnDepositDone info={info} onPortfolio={jest.fn()} onDone={jest.fn()} />,
  );
  const row = screen.getByTestId('earn-done-receipt-row');
  expect(
    screen.getByRole('group', {
      name: '1.9727 USDC to Morpho Pangolins USDC',
    }),
  ).toBe(row);
  expect(within(row).getByText('1.9727 USDC')).toBeTruthy();
  expect(screen.queryByText('1.9727 USDC to Morpho Pangolins USDC')).toBeNull();
  expect(screen.getByText('Est. annual earnings')).toBeTruthy();
});

// The phone design's done view is the same receipt (P416): native shows the
// rows, not the old description line (GLOBAL-06)
it('shows the receipt instead of the description line on native', () => {
  platformEnv.isNative = true;
  mockIsDesktopDesign = false;
  const portfolio = jest.fn();
  const done = jest.fn();
  render(<EarnDepositDone info={info} onPortfolio={portfolio} onDone={done} />);
  const row = screen.getByTestId('earn-done-receipt-row');
  expect(
    screen.getByRole('group', {
      name: '1.9727 USDC to Morpho Pangolins USDC',
    }),
  ).toBe(row);
  expect(within(row).getByText('Morpho Pangolins USDC')).toBeTruthy();
  expect(within(row).getByText('1.9727 USDC')).toBeTruthy();
  expect(screen.queryByText('1.9727 USDC to Morpho Pangolins USDC')).toBeNull();
  expect(screen.getByText('Est. annual earnings')).toBeTruthy();
  fireEvent.click(screen.getByText('portfolio'));
  fireEvent.click(screen.getByText('done'));
  expect(portfolio).toHaveBeenCalledTimes(1);
  expect(done).toHaveBeenCalledTimes(1);
});
