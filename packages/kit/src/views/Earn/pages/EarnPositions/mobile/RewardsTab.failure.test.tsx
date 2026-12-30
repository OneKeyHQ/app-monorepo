/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import type { IEarnRewardsPortfolioResponse } from '@onekeyhq/shared/types/staking';

import { RewardsTab } from './RewardsTab';

let mockHasGroups = false;
let mockTableLayout = true;
let mockPhoneDesign = false;

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => false }));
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
      children,
      onPress,
    }: {
      children?: ReactNode;
      onPress: () => void;
    }) => (
      <button type="button" onClick={onPress}>
        {children}
      </button>
    ),
    Empty: ({
      testID,
      illustration,
      title,
    }: {
      testID?: string;
      illustration?: string;
      title: string;
    }) => (
      <div data-testid={testID} data-illustration={illustration}>
        empty: {title}
      </div>
    ),
    Spinner: () => <div>loading</div>,
    SizableText: Box,
    Stack: Box,
    XStack: Box,
    YStack: Box,
  };
});
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: () => ({ result: undefined }),
}));
jest.mock('@onekeyhq/kit/src/components/Currency', () => ({
  useCurrency: () => ({ symbol: '$' }),
}));
jest.mock('@onekeyhq/kit/src/components/DeFi/ProtocolValueCell', () => ({
  ProtocolValueCell: () => null,
}));
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnText',
  () => ({}),
);
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnTooltip',
  () => ({}),
);
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsValuePersistAtom: () => [{ hideValue: false }],
}));
jest.mock('../../../components/PortfolioTabContent', () => ({}));
jest.mock('../../../components/desktopHome/earnDesktopPressable', () => ({
  buildKeyboardPressProps: () => ({}),
}));
jest.mock('./ClaimableRewardRow', () => ({ rewardTableColumns: () => [] }));
jest.mock('./LedgerRewardCard', () => ({ ledgerRewardTableColumns: () => [] }));
jest.mock('./RewardsLedgerList', () => ({
  RewardsLedgerList: () => <div>ledger rows</div>,
}));
jest.mock('./GroupRow', () => ({
  GroupRow: ({ name, children }: { name: string; children: ReactNode }) => (
    <div>
      {name}
      {children}
    </div>
  ),
  useGroupExpansion: () => ({
    isExpanded: () => true,
    toggle: () => undefined,
  }),
}));
jest.mock('./earnPositionModel', () => ({ isCheckRow: () => false }));
jest.mock('./myPortfolio.utils', () => ({
  mergeRewardGroups: () =>
    mockHasGroups
      ? [
          {
            key: 'scope',
            name: 'Available reward',
            provider: 'morpho',
            networkId: 'evm--1',
            value: { value: 1, hasAvailableValue: true },
            positionRows: [],
            ledgerItems: [],
          },
        ]
      : [],
  buildClaimSourceCandidates: () => [],
  buildNetworkInfoMap: () => new Map(),
}));
jest.mock('./portfolioTableLayout', () => ({
  usePortfolioTableLayout: () => mockTableLayout,
}));
jest.mock('./portfolioPhoneDesign', () => ({
  usePortfolioPhoneDesign: () => mockPhoneDesign,
}));

const onStageChange = jest.fn();
const retry = jest.fn(async () => {});
const props = {
  stage: 'claimable' as const,
  onStageChange,
  rewards: undefined,
  isLoading: false,
  claimableGroups: [],
  pendingGroups: [],
  positions: [],
  networkFilter: null,
  onRetryLedger: retry,
};
const emptyRewards = (
  stage: IEarnRewardsPortfolioResponse['stage'],
): IEarnRewardsPortfolioResponse => ({
  asOf: 1,
  stage,
  totals: { claimable: '0', pending: '0', rewards: '0' },
  groups: [],
});

beforeEach(() => {
  mockHasGroups = false;
  mockTableLayout = true;
  mockPhoneDesign = false;
  retry.mockClear();
});

it('shows a ledger failure with retry instead of a false claimable empty state', () => {
  render(<RewardsTab {...props} isLedgerUnavailable />);
  expect(screen.getByText('referral_perks_load_failed__msg')).toBeTruthy();
  expect(screen.queryByText(/_empty__title/)).toBeNull();
  fireEvent.click(screen.getByText('global.retry'));
  expect(retry).toHaveBeenCalledTimes(1);
});

it('waits for positions and does not call a failed positions source empty', () => {
  const { rerender } = render(
    <RewardsTab
      {...props}
      rewards={emptyRewards('pending')}
      stage="pending"
      isPositionsLoading
    />,
  );
  expect(screen.getByText('loading')).toBeTruthy();
  expect(screen.queryByText(/_empty__title/)).toBeNull();
  rerender(
    <RewardsTab
      {...props}
      rewards={emptyRewards('pending')}
      stage="pending"
      isPositionsUnavailable
    />,
  );
  expect(screen.queryByText(/_empty__title/)).toBeNull();
});

it('allows distributed rewards to be empty even if positions are unavailable', () => {
  render(
    <RewardsTab
      {...props}
      stage="distributed"
      rewards={emptyRewards('distributed')}
      isPositionsUnavailable
    />,
  );
  // The wide layout shows the product's empty state as the phone does, the
  // stage pills where they were
  expect(
    screen.getByText('empty: earn_portfolio_distributed_rewards_empty__title'),
  ).toBeTruthy();
  expect(screen.getByText('referral.distributed')).toBeTruthy();
});

// OK-68967, OK-69654: the wide layout drew three of the list's rows as
// outlines over its line, with no picture, and they read as rewards still
// loading
it.each(['claimable', 'pending', 'distributed'] as const)(
  "shows %s with nothing in it as the product's empty state on the wide layout, and only once the read has ended",
  (stage) => {
    const view = render(
      <RewardsTab {...props} stage={stage} rewards={undefined} isLoading />,
    );
    expect(screen.getByText('loading')).toBeTruthy();
    expect(screen.queryByTestId('earn-rewards-empty')).toBeNull();
    view.rerender(
      <RewardsTab {...props} stage={stage} rewards={emptyRewards(stage)} />,
    );
    expect(screen.queryByText('loading')).toBeNull();
    const empty = screen.getByTestId('earn-rewards-empty');
    expect(empty.dataset.illustration).toBe('BlockCoins');
    expect(empty.children).toHaveLength(0);
    expect(screen.queryByTestId('earn-empty-ghost')).toBeNull();
    // A read that failed is no empty list
    view.rerender(
      <RewardsTab
        {...props}
        stage={stage}
        rewards={emptyRewards(stage)}
        isLedgerUnavailable
      />,
    );
    expect(screen.queryByTestId('earn-rewards-empty')).toBeNull();
    expect(screen.getByText('referral_perks_load_failed__msg')).toBeTruthy();
  },
);

it('keeps the illustrated empty state on the earlier phone layout', () => {
  mockTableLayout = false;
  render(
    <RewardsTab
      {...props}
      stage="distributed"
      rewards={emptyRewards('distributed')}
    />,
  );
  expect(
    screen.getByText('empty: earn_portfolio_distributed_rewards_empty__title'),
  ).toBeTruthy();
});

it("shows Paid with nothing in it as the product's empty state in the phone design too (P156)", () => {
  mockTableLayout = false;
  mockPhoneDesign = true;
  render(
    <RewardsTab
      {...props}
      stage="distributed"
      rewards={emptyRewards('distributed')}
    />,
  );
  expect(screen.getByTestId('earn-rewards-empty').dataset.illustration).toBe(
    'BlockCoins',
  );
  expect(screen.queryByTestId('earn-empty-ghost')).toBeNull();
  expect(
    screen.getByText('empty: earn_portfolio_distributed_rewards_empty__title'),
  ).toBeTruthy();
  // The stage pills stay above it
  expect(screen.getByText('referral.distributed')).toBeTruthy();
});

it('keeps available reward groups visible alongside a ledger failure', () => {
  mockHasGroups = true;
  render(
    <RewardsTab
      {...props}
      stage="pending"
      rewards={emptyRewards('pending')}
      isLedgerUnavailable
    />,
  );
  expect(screen.getByText('Available reward')).toBeTruthy();
  expect(screen.getByText('referral_perks_load_failed__msg')).toBeTruthy();
  expect(screen.queryByText(/_empty__title/)).toBeNull();
});

// QA 045: some protocols loaded and one read failed; with no rewards among
// the loaded ones, Claimable and Pending were blank
describe('a positions read that failed, where the page has no line of its own', () => {
  const retryPositions = jest.fn(async () => {});

  beforeEach(() => {
    mockHasGroups = false;
    mockTableLayout = true;
    mockPhoneDesign = false;
    retryPositions.mockClear();
  });

  it.each(['claimable', 'pending'] as const)(
    'says so on %s with nothing to list, and retries the positions',
    (stage) => {
      render(
        <RewardsTab
          {...props}
          stage={stage}
          rewards={emptyRewards(stage)}
          isPositionsUnavailable
          onRetryPositions={retryPositions}
        />,
      );
      expect(screen.getByText('referral_perks_load_failed__msg')).toBeTruthy();
      expect(screen.queryByText(/_empty__title/)).toBeNull();
      fireEvent.click(screen.getByText('global.retry'));
      expect(retryPositions).toHaveBeenCalledTimes(1);
    },
  );

  it('keeps quiet while the stage loads, beside rewards it can list, and for Distributed', () => {
    const { rerender } = render(
      <RewardsTab
        {...props}
        rewards={undefined}
        isLoading
        isPositionsUnavailable
        onRetryPositions={retryPositions}
      />,
    );
    expect(screen.queryByText('referral_perks_load_failed__msg')).toBeNull();
    mockHasGroups = true;
    rerender(
      <RewardsTab
        {...props}
        stage="pending"
        rewards={emptyRewards('pending')}
        isPositionsUnavailable
        onRetryPositions={retryPositions}
      />,
    );
    expect(screen.getByText('Available reward')).toBeTruthy();
    expect(screen.queryByText('referral_perks_load_failed__msg')).toBeNull();
    mockHasGroups = false;
    rerender(
      <RewardsTab
        {...props}
        stage="distributed"
        rewards={emptyRewards('distributed')}
        isPositionsUnavailable
        onRetryPositions={retryPositions}
      />,
    );
    expect(screen.queryByText('referral_perks_load_failed__msg')).toBeNull();
  });

  it('leaves the line to the page where the page draws its own', () => {
    render(
      <RewardsTab
        {...props}
        rewards={emptyRewards('claimable')}
        isPositionsUnavailable
      />,
    );
    expect(screen.queryByText('referral_perks_load_failed__msg')).toBeNull();
  });
});

it('waits for the first stage ledger read before painting partial position rewards so rows do not jump on arrival (OK-69085)', () => {
  mockHasGroups = true;
  const view = render(
    <RewardsTab {...props} stage="pending" rewards={undefined} isLoading />,
  );
  expect(screen.getByText('loading')).toBeTruthy();
  expect(screen.queryByText('Available reward')).toBeNull();
  view.rerender(
    <RewardsTab {...props} stage="pending" rewards={emptyRewards('pending')} />,
  );
  expect(screen.queryByText('loading')).toBeNull();
  expect(screen.getByText('Available reward')).toBeTruthy();
});
