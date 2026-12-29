/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { EarnPhoneLoansPreview } from './EarnPhoneLoansPreview';

import type {
  IEarnDesktopLoanPair,
  IEarnDesktopMarketReserves,
} from './earnDesktopHome.utils';

let mockPairs: IEarnDesktopLoanPair[] = [];

jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
  }: {
    children?: ReactNode;
    testID?: string;
  }) => <div data-testid={testID}>{children}</div>;
  return {
    Button: ({
      testID,
      onPress,
      children,
    }: {
      testID?: string;
      onPress: () => void;
      children: ReactNode;
    }) => (
      <button type="button" data-testid={testID} onClick={onPress}>
        {children}
      </button>
    ),
    SizableText: Box,
    Skeleton: () => <div data-testid="preview-skeleton" />,
    Stack: Box,
    XStack: Box,
    YStack: Box,
  };
});
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('../EarnPhoneSectionTitle', () => ({
  EarnPhoneSectionTitle: ({
    testID,
    title,
  }: {
    testID: string;
    title: string;
  }) => <div data-testid={testID}>{title}</div>,
}));
jest.mock('./earnDesktopHomeCopy', () => ({
  useEarnDesktopHomeCopy: () => ({ loanNetApyHeader: () => 'Net APY' }),
}));
jest.mock('./earnDesktopHome.utils', () => ({
  EARN_DESKTOP_LOAN_LTV: 0.5,
  pickLoanPreviewPairs: (pairs: IEarnDesktopLoanPair[], count: number) =>
    pairs.slice(0, count),
}));
jest.mock('./EarnDesktopBorrowTab', () => ({
  EarnDesktopLoanPairRow: ({ pair }: { pair: IEarnDesktopLoanPair }) => (
    <div data-testid={`row-${pair.key}`} />
  ),
  EarnDesktopLoanFailedRow: ({
    market: failedMarket,
    onRetry,
  }: {
    market: { name: string };
    onRetry: () => Promise<void>;
  }) => (
    <button
      type="button"
      data-testid="earn-loans-reserves-retry"
      onClick={() => {
        void onRetry();
      }}
    >
      {failedMarket.name}
    </button>
  ),
  EarnDesktopLoansGhostFrame: ({
    testID,
    children,
  }: {
    testID: string;
    children: ReactNode;
  }) => <div data-testid={testID}>{children}</div>,
  useEarnDesktopLoanPairs: () => ({
    pairs: mockPairs,
    isStableListIn: true,
    hasStableListError: false,
    retryStableList: async () => undefined,
  }),
}));

const market = {
  name: 'Aave Optimism',
  provider: 'aave',
  networkId: 'evm--10',
  marketAddress: 'market',
  logoURI: '',
  network: { name: 'Optimism', logoURI: '' },
} as IEarnDesktopMarketReserves['market'];
const pair = { key: 'eth-usdc' } as IEarnDesktopLoanPair;
const follows = (first: HTMLElement, second: HTMLElement) =>
  Boolean(
    first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING,
  );

beforeEach(() => {
  mockPairs = [];
});

it("keeps its title and its rows' shapes when the list fails to load", async () => {
  const retryList = jest.fn(async () => undefined);
  render(
    <EarnPhoneLoansPreview
      markets={[]}
      isMarketsLoaded
      hasListError
      retryList={retryList}
      onOpenPair={() => undefined}
      onOpenAll={() => undefined}
    />,
  );
  const title = screen.getByTestId('earn-phone-loans-title');
  const frame = screen.getByTestId('earn-phone-loans-failed');
  const retry = screen.getByTestId('earn-account-markets-retry');
  expect(frame.contains(retry)).toBe(true);
  expect(follows(title, frame)).toBe(true);
  await act(async () => {
    fireEvent.click(retry);
  });
  expect(retryList).toHaveBeenCalledTimes(1);
});

it('names the markets that failed inside the section, above the rows that loaded', () => {
  mockPairs = [pair];
  render(
    <EarnPhoneLoansPreview
      markets={[{ market, reservesUnavailable: true }]}
      isMarketsLoaded
      retryFailedReserves={async () => undefined}
      onOpenPair={() => undefined}
      onOpenAll={() => undefined}
    />,
  );
  const title = screen.getByTestId('earn-phone-loans-title');
  const retry = screen.getByTestId('earn-loans-reserves-retry');
  const row = screen.getByTestId('row-eth-usdc');
  expect(screen.getByText(/Aave Optimism/)).toBeTruthy();
  expect(follows(title, retry)).toBe(true);
  expect(follows(retry, row)).toBe(true);
  expect(screen.queryByTestId('earn-phone-loans-failed')).toBeNull();
});

it('keeps the section for a market that failed when no pair loaded, its row named', async () => {
  const retryFailedReserves = jest.fn(async () => undefined);
  render(
    <EarnPhoneLoansPreview
      markets={[{ market, reservesUnavailable: true }]}
      isMarketsLoaded
      retryFailedReserves={retryFailedReserves}
      onOpenPair={() => undefined}
      onOpenAll={() => undefined}
    />,
  );
  expect(screen.getByTestId('earn-phone-loans-title')).toBeTruthy();
  expect(screen.queryByTestId('preview-skeleton')).toBeNull();
  expect(screen.queryByTestId('earn-phone-loans-failed')).toBeNull();
  await act(async () => {
    fireEvent.click(screen.getByText('Aave Optimism'));
  });
  expect(retryFailedReserves).toHaveBeenCalledTimes(1);
});
