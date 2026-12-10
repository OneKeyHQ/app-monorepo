/** @jest-environment jsdom */

import React from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import {
  EEarnLabels,
  EStakingActionType,
} from '@onekeyhq/shared/types/staking';

import { EarnDesktopRewardPills } from './desktopHome/EarnDesktopRewardPills';
import {
  PortfolioPendingTxsProvider,
  WrappedActionButton,
} from './PortfolioTabContent';

import type { IEarnDesktopTileRow } from './desktopHome/earnDesktopHome.utils';

const mockRetryAccount = jest.fn();
const mockHandleAction = jest.fn();
let mockDesktopDesign = true;
let mockInitialAccountResolutionFailed = true;
let mockCancelWithdrawalBlocked = false;
let mockAccountId = 'account';
let mockPendingOnRefresh: (() => void | Promise<void>) | undefined;
type IMockPendingCandidate = {
  id: string;
  stakingInfo: {
    label: EEarnLabels;
    tags: string[];
    receive?: { token?: { symbol?: string } };
  };
};
let mockPendingCandidates: IMockPendingCandidate[] | undefined;
let mockPendingResult: {
  filteredTxs: Array<{ id: string }>;
  isPendingHistoryVerified: boolean;
} = {
  filteredTxs: [],
  isPendingHistoryVerified: true,
};

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => {
      if (id === 'global.failed') return 'Failed';
      if (id === 'global.retry') return 'Retry';
      return id;
    },
  }),
}));

jest.mock('@onekeyhq/components', () => {
  const ReactModule = jest.requireActual<typeof import('react')>('react');
  const Placeholder = () => null;
  const Box = ({ children }: { children?: React.ReactNode }) =>
    ReactModule.createElement('div', null, children);
  return {
    Button: ({
      children,
      disabled,
      loading,
      onPress,
    }: {
      children: React.ReactNode;
      disabled?: boolean;
      loading?: boolean;
      onPress?: () => void;
    }) =>
      ReactModule.createElement(
        'button',
        { disabled: disabled || loading, onClick: onPress },
        children,
      ),
    SizableText: Box,
    Skeleton: Placeholder,
    Spinner: () =>
      ReactModule.createElement('span', { 'data-testid': 'spinner' }),
    Stack: Box,
    XStack: ({
      children,
      role,
      testID,
      onPress,
      onKeyDown,
      tabIndex,
      'aria-disabled': ariaDisabled,
    }: {
      children?: React.ReactNode;
      role?: string;
      testID?: string;
      onPress?: () => void;
      onKeyDown?: React.KeyboardEventHandler<HTMLDivElement>;
      tabIndex?: number;
      'aria-disabled'?: boolean;
    }) =>
      ReactModule.createElement(
        'div',
        {
          role,
          'data-testid': testID,
          'aria-disabled': ariaDisabled,
          onClick: onPress,
          onKeyDown,
          tabIndex,
        },
        children,
      ),
    YStack: Box,
    useMedia: () => ({ gtMd: true }),
    getSharedButtonStyles: () => ({ sharedFrameStyles: { bg: '$bg' } }),
  };
});

jest.mock('../hooks/useEarnLayout', () => ({
  ...jest.requireActual<typeof import('../hooks/useEarnLayout')>(
    '../hooks/useEarnLayout',
  ),
  useIsEarnDesktopDesign: () => mockDesktopDesign,
}));

jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => true }));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsValuePersistAtom: () => [{ hideValue: false }],
}));
jest.mock('@onekeyhq/kit/src/components/NumberSizeableTextWrapper', () => ({
  __esModule: true,
  default: ({ children }: { children?: React.ReactNode }) => (
    <span>{children}</span>
  ),
}));
jest.mock('@onekeyhq/kit/src/components/NetworkAvatar', () => ({
  NetworkAvatar: () => null,
}));
jest.mock('@onekeyhq/kit/src/components/Token/tokenSize', () => ({
  TOKEN_SIZE_MAP: {},
}));
jest.mock('./desktopHome/useEarnDesktopSurfaces', () => ({
  useEarnDesktopSurfaces: () => ({}),
}));
jest.mock('./desktopHome/earnDesktopWarm', () => ({
  warmEarnPositions: jest.fn(),
}));

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false, isRuntimeBrowser: true },
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('../../../states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({
    activeAccount: {
      account: { id: mockAccountId },
      indexedAccount: undefined,
    },
  }),
}));
jest.mock('../../Staking/components/ProtocolDetails/EarnText', () => {
  const ReactModule = jest.requireActual<typeof import('react')>('react');
  return {
    EarnText: ({ text }: { text: { text: string } }) =>
      ReactModule.createElement('span', null, text.text),
  };
});
jest.mock('../../Staking/utils/utils', () => ({
  buildLocalTxStatusSyncId: () => 'tag',
}));
jest.mock('../hooks/usePortfolioAction', () => {
  const ReactModule = jest.requireActual<typeof import('react')>('react');
  return {
    usePortfolioAction: () => {
      const [accountResolutionFailed, setAccountResolutionFailed] =
        ReactModule.useState(mockInitialAccountResolutionFailed);
      return {
        loading: false,
        accountResolutionFailed,
        accountUnavailable: false,
        retryAccount: () => {
          mockRetryAccount();
          setAccountResolutionFailed(false);
        },
        handleAction: mockHandleAction,
        cancelWithdrawalBlocked: mockCancelWithdrawalBlocked,
      };
    },
  };
});
jest.mock('../hooks/useStakingPendingTxs', () => ({
  useStakingPendingTxsByInfo: ({
    filter,
    onRefresh,
  }: {
    filter: (tx: IMockPendingCandidate) => boolean;
    onRefresh?: () => void | Promise<void>;
  }) => {
    mockPendingOnRefresh = onRefresh;
    return mockPendingCandidates
      ? {
          ...mockPendingResult,
          filteredTxs: mockPendingCandidates.filter(filter),
        }
      : mockPendingResult;
  },
}));
jest.mock('../utils/portfolioClaimUtils', () => ({
  resolvePortfolioClaimProtocolIdentity: () => ({
    symbol: 'ETH',
    vault: 'vault',
  }),
}));

const asset = {
  token: { info: { symbol: 'ETH', logoURI: '' } },
  deposit: { title: { text: 'Deposit' }, description: { text: '0' } },
  earnings24h: { title: { text: 'Earnings' } },
  rewardAssets: [],
  assetsStatus: [],
  buttons: [],
  metadata: {
    network: { networkId: 'evm--1', name: 'Ethereum', logoURI: '' },
    protocol: {
      symbol: 'ETH',
      vault: 'vault',
      providerDetail: { code: 'etherfi', name: 'EtherFi', logoURI: '' },
    },
  },
} satisfies React.ComponentProps<typeof WrappedActionButton>['asset'];

const reward = {
  title: { text: 'Withdrawal' },
  description: { text: 'Pending' },
  button: {
    type: EStakingActionType.CancelWithdrawal,
    disabled: false,
    text: { text: 'Cancel withdrawal' },
  },
} satisfies React.ComponentProps<typeof WrappedActionButton>['reward'];

const claimReward = {
  ...reward,
  button: {
    type: EStakingActionType.Receive,
    disabled: false,
    text: { text: 'Claim' },
  },
} satisfies React.ComponentProps<typeof WrappedActionButton>['reward'];
const makeRewardRow = (symbol: string): IEarnDesktopTileRow => ({
  key: symbol,
  symbol,
  networkId: 'evm--1',
  fiatValue: 1,
  title: { text: symbol },
  isPending: false,
  action: {
    source: 'asset',
    asset,
    reward: { ...claimReward },
    rewardSymbol: symbol,
  },
});

describe('portfolio action account resolution', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // The desktop home's reward pills show at the desktop design's widths
    mockDesktopDesign = true;
    mockAccountId = 'account';
    mockInitialAccountResolutionFailed = true;
    mockCancelWithdrawalBlocked = false;
    mockPendingOnRefresh = undefined;
    mockPendingCandidates = undefined;
    mockPendingResult = { filteredTxs: [], isPendingHistoryVerified: true };
  });

  it('blocks only the desktop reward matching a pending claim until it settles', () => {
    mockInitialAccountResolutionFailed = false;
    mockPendingCandidates = [
      {
        id: 'pending-eth',
        stakingInfo: {
          label: EEarnLabels.Claim,
          tags: ['tag'],
          receive: { token: { symbol: 'ETH' } },
        },
      },
    ];
    const renderPills = () => (
      <EarnDesktopRewardPills
        rows={[makeRewardRow('ETH'), makeRewardRow('MORPHO')]}
        onOpenMore={jest.fn()}
      />
    );
    const view = render(renderPills());
    const pending = screen.getByTestId('earn-desktop-reward-pill-ETH');
    const available = screen.getByTestId('earn-desktop-reward-pill-MORPHO');
    expect(screen.getByTestId('spinner')).toBeTruthy();
    fireEvent.click(pending);
    fireEvent.keyDown(pending, { key: 'Enter' });
    fireEvent.keyDown(pending, { key: ' ' });
    expect(mockHandleAction).not.toHaveBeenCalled();
    expect(pending.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(available);
    expect(mockHandleAction).toHaveBeenCalledTimes(1);

    mockPendingCandidates = [];
    view.rerender(renderPills());
    expect(screen.queryByTestId('spinner')).toBeNull();
    fireEvent.click(screen.getByTestId('earn-desktop-reward-pill-ETH'));
    expect(mockHandleAction).toHaveBeenCalledTimes(2);
  });

  it('keeps the desktop reward account retry available when no claim is pending', () => {
    render(
      <EarnDesktopRewardPills
        rows={[makeRewardRow('ETH')]}
        onOpenMore={jest.fn()}
      />,
    );
    const pill = screen.getByTestId('earn-desktop-reward-pill-ETH');
    fireEvent.click(pill);
    expect(mockRetryAccount).toHaveBeenCalledTimes(1);
    expect(mockHandleAction).not.toHaveBeenCalled();
    fireEvent.click(pill);
    expect(mockHandleAction).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])(
    'retries failed account resolution without starting an action (desktop=%s)',
    (desktop) => {
      mockDesktopDesign = desktop;
      const onBeforeAction = jest.fn();
      render(
        <WrappedActionButton
          asset={asset}
          reward={reward}
          onBeforeAction={onBeforeAction}
        />,
      );

      fireEvent.click(screen.getByRole('button', { name: 'Failed · Retry' }));
      expect(mockRetryAccount).toHaveBeenCalledTimes(1);
      expect(mockHandleAction).not.toHaveBeenCalled();
      expect(onBeforeAction).not.toHaveBeenCalled();

      fireEvent.click(
        screen.getByRole('button', { name: 'Cancel withdrawal' }),
      );
      expect(mockHandleAction).toHaveBeenCalledTimes(1);
      expect(onBeforeAction).toHaveBeenCalledTimes(1);
    },
  );

  it('does not refresh the new account when a pending result becomes unverified during an account switch', () => {
    const onRefresh = jest.fn(async () => undefined);
    mockPendingResult = {
      filteredTxs: [{ id: 'old-tx' }],
      isPendingHistoryVerified: true,
    };
    const view = render(
      <PortfolioPendingTxsProvider value={{ onRefresh }}>
        <WrappedActionButton asset={asset} reward={reward} />
      </PortfolioPendingTxsProvider>,
    );
    mockAccountId = 'account-b';
    mockPendingResult = { filteredTxs: [], isPendingHistoryVerified: false };
    view.rerender(
      <PortfolioPendingTxsProvider value={{ onRefresh }}>
        <WrappedActionButton asset={asset} reward={reward} />
      </PortfolioPendingTxsProvider>,
    );
    expect(onRefresh).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    'holds a direct cancel while a withdrawal of the position is unknown (desktop=%s)',
    (desktop) => {
      mockDesktopDesign = desktop;
      mockInitialAccountResolutionFailed = false;
      mockCancelWithdrawalBlocked = true;
      const view = render(
        <WrappedActionButton asset={asset} reward={reward} />,
      );
      const cancelButton = screen.getByRole('button', {
        name: 'Cancel withdrawal',
      });
      expect((cancelButton as HTMLButtonElement).disabled).toBe(true);
      fireEvent.click(cancelButton);
      expect(mockHandleAction).not.toHaveBeenCalled();

      // A claim of the same position is not a cancellation: it stays live
      view.rerender(<WrappedActionButton asset={asset} reward={claimReward} />);
      const claimButton = screen.getByRole('button', { name: 'Claim' });
      expect((claimButton as HTMLButtonElement).disabled).toBe(false);
      fireEvent.click(claimButton);
      expect(mockHandleAction).toHaveBeenCalledTimes(1);
    },
  );

  it('refreshes the matching provider when the pending tracker reports completion', async () => {
    const onRefresh = jest.fn(async () => undefined);
    render(
      <PortfolioPendingTxsProvider value={{ onRefresh }}>
        <WrappedActionButton asset={asset} reward={reward} />
      </PortfolioPendingTxsProvider>,
    );
    await mockPendingOnRefresh?.();
    expect(onRefresh).toHaveBeenCalledWith({ provider: 'etherfi' });
  });
});
