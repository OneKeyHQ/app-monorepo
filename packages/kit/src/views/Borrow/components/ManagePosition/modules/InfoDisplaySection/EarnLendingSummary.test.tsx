/** @jest-environment jsdom */
import type { ReactElement } from 'react';

import { render } from '@testing-library/react';

import type { IBorrowTransactionConfirmation } from '@onekeyhq/shared/types/staking';

import { EarnLendingSummary } from './EarnLendingSummary';

type ISummaryProps = {
  outcome: { values: { main: string }[] };
  isOutcomeLoading?: boolean;
  rows: ReactElement<{ caption?: unknown; label?: string }>[];
};
const mockSummary = jest.fn<void, [ISummaryProps]>();

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => ({
  Icon: () => null,
  XStack: () => null,
}));
jest.mock(
  '@onekeyhq/kit/src/views/Earn/components/desktopHome/earnDesktopHomeCopy',
  () => ({
    useEarnDesktopHomeCopy: () => ({ estAnnualRewards: 'Est. annual rewards' }),
  }),
);
jest.mock('@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout', () => ({
  useIsEarnDesktopDesign: () => true,
}));
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnText',
  () => ({ EarnText: () => null }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/UniversalStake/EarnFormSummary',
  () => ({
    EarnFormRow: () => null,
    EarnFormSummary: (props: ISummaryProps) => {
      mockSummary(props);
      return null;
    },
  }),
);
jest.mock('../../reserveFormScope', () => ({
  hidesPositionNotHeld: () => false,
  useBorrowReserveFormScope: () => undefined,
}));
jest.mock('./CollateralInfo', () => ({ CollateralInfo: () => null }));
jest.mock('./FeeInfo', () => ({ FeeInfo: () => null }));

const confirmation = (apy?: string) =>
  ({
    apyDetail: apy === undefined ? undefined : { apy },
  }) as unknown as IBorrowTransactionConfirmation;

const renderSummary = (
  props: Partial<Parameters<typeof EarnLendingSummary>[0]>,
) => {
  render(<EarnLendingSummary amountValue="10" currencySymbol="$" {...props} />);
  const summary = mockSummary.mock.lastCall?.[0];
  expect(summary).toBeDefined();
  return summary as ISummaryProps;
};

beforeEach(() => {
  mockSummary.mockClear();
});

it('shows a dash, not a skeleton, for a supply rate of 0', () => {
  const summary = renderSummary({ transactionConfirmation: confirmation('0') });
  expect(summary.isOutcomeLoading).toBe(false);
  expect(summary.outcome.values).toEqual([]);
});

it('shows a dash once an answer without a rate is in', () => {
  const summary = renderSummary({
    transactionConfirmation: confirmation(),
    transactionConfirmationLoading: false,
  });
  expect(summary.isOutcomeLoading).toBe(false);
  expect(summary.outcome.values).toEqual([]);
});

it('shows a dash when the answer failed', () => {
  const summary = renderSummary({ transactionConfirmationLoading: false });
  expect(summary.isOutcomeLoading).toBe(false);
});

it('waits with a skeleton while the rate is on its way', () => {
  const summary = renderSummary({ transactionConfirmationLoading: true });
  expect(summary.isOutcomeLoading).toBe(true);
});

it('shows the yearly figure for a positive rate', () => {
  const summary = renderSummary({
    transactionConfirmation: confirmation('5'),
    tokenSymbol: 'USDC',
  });
  expect(summary.isOutcomeLoading).toBe(false);
  expect(summary.outcome.values).toEqual([
    expect.objectContaining({ main: '0.5 USDC' }),
  ]);
});

it('lists the Health Factor without a line under its label (MANAGE-07)', () => {
  const summary = renderSummary({
    transactionConfirmation: {
      ...confirmation('5'),
      healthFactor: {
        current: { title: { text: '1.5' } },
        latest: { title: { text: '1.8' } },
      },
      canBeCollateral: true,
      usageAsCollateral: true,
    } as unknown as IBorrowTransactionConfirmation,
  });
  const healthRow = summary.rows.find((row) => row.key === 'health-factor');
  expect(healthRow).toBeDefined();
  expect(healthRow?.props.caption).toBeUndefined();
});
