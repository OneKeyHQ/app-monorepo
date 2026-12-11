/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import type {
  IEarnPositionEarnings,
  IEarnSource,
} from '@onekeyhq/shared/types/earn/portfolioEarnings';
import { EStakingActionType } from '@onekeyhq/shared/types/staking';
import type {
  IEarnCancelWithdrawalActionIcon,
  IProtocolInfo,
  IStakeEarnDetail,
} from '@onekeyhq/shared/types/staking';

import { HoldingInvestmentGrid, PortfolioTab } from './PortfolioTab';

import type { IEarnPositionTotalEarned } from '../../../hooks/usePortfolioEarnings';
import type { IEarnPositionView } from '../../EarnPositions/mobile/earnPositionModel';

let mockHideValue = false;

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
    color,
  }: {
    children?: ReactNode;
    testID?: string;
    color?: string;
  }) => (
    <div data-testid={testID} data-color={color}>
      {children}
    </div>
  );
  return {
    Badge: Box,
    Button: Box,
    NumberSizeableText: Box,
    SizableText: Box,
    XStack: Box,
    YStack: Box,
  };
});
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsValuePersistAtom: () => [{ hideValue: mockHideValue }],
}));
jest.mock('@onekeyhq/kit/src/components/Currency', () => ({
  useCurrency: () => ({ symbol: '$' }),
}));
jest.mock('@onekeyhq/kit/src/components/DeFi/ProtocolValueCell', () => ({
  ProtocolValueCell: () => null,
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({}),
}));
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/DottedUnderline',
  () => ({
    DottedUnderlineText: ({ children }: { children?: ReactNode }) => (
      <span data-testid="dotted-label">{children}</span>
    ),
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnActionIcon',
  () => ({ EarnActionIcon: () => null }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/HeldCancelWithdrawalNotice',
  () => ({
    HeldCancelWithdrawalNotice: ({
      position,
      onRecheck,
    }: {
      position: { provider: string; vault?: string };
      onRecheck?: () => void;
    }) => (
      <button
        type="button"
        data-testid="held-cancel-notice"
        data-provider={position.provider}
        data-vault={position.vault}
        onClick={onRecheck}
      >
        recheck
      </button>
    ),
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnText',
  () => ({ EarnText: () => null }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnTooltip',
  () => ({ EarnTooltip: () => null }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/GridItemV2',
  () => ({
    GridItem: ({
      title,
      descriptionComponent,
    }: {
      title?: { text: string };
      descriptionComponent?: ReactNode;
    }) => (
      <div>
        {title?.text}
        {descriptionComponent}
      </div>
    ),
  }),
);
jest.mock('../../../components/EarnTotalEarned/EarnTotalEarnedValue', () => ({
  EarnTotalEarnedValue: ({
    testID,
    value,
    syncing,
  }: {
    testID?: string;
    value: string;
    syncing?: boolean;
  }) => (
    <span data-testid={testID} data-syncing={String(Boolean(syncing))}>
      {value}
    </span>
  ),
}));
jest.mock('../../../components/EarnTotalEarned/EarnTotalEarnedWindow', () => ({
  EarnTotalEarnedWindow: ({
    children,
    syncing,
  }: {
    children?: ReactNode;
    syncing?: boolean;
  }) => (
    <div
      data-testid="total-earned-window"
      data-syncing={String(Boolean(syncing))}
    >
      {children}
    </div>
  ),
}));
jest.mock('../../../components/PortfolioTabContent', () => ({
  PortfolioPendingTxsProvider: ({ children }: { children: ReactNode }) =>
    children,
}));
jest.mock('../../EarnPositions/mobile/EarnHoldingSections', () => ({
  EarnHoldingSections: () => null,
}));
jest.mock('./CampaignBonusCard', () => ({ CampaignBonusCard: () => null }));
jest.mock('./TransactionLink', () => ({ TransactionLink: () => null }));

function holdingWith(earnings24hFiatValue?: string) {
  return {
    value: {
      value: '10',
      hasAvailableValue: true,
      hasUnavailableValue: false,
    },
    source: { earn: { investment: { earnings24hFiatValue } } },
  } as unknown as IEarnPositionView;
}

const cell = () => screen.getByTestId('earn-holding-earnings-24h');

beforeEach(() => {
  mockHideValue = false;
});

// PORT-03: the phone's 24h cell writes earnings as every Earn page does
describe('HoldingInvestmentGrid 24h earnings', () => {
  it.each([
    ['1.553', '+$1.55', '$textSuccess'],
    ['0.0053', '+$0.0053', '$textSuccess'],
    ['-0.0053', '-$0.0053', '$text'],
    ['-0.0187', '-$0.02', '$text'],
    ['0', '+$0.00', '$text'],
    [undefined, '+$0.00', '$text'],
  ])('writes %s as %s in %s', (value, text, color) => {
    render(<HoldingInvestmentGrid holding={holdingWith(value)} />);
    expect(cell().textContent).toBe(text);
    expect(cell().dataset.color).toBe(color);
  });

  it('hides a gain without giving its sign away', () => {
    mockHideValue = true;
    render(<HoldingInvestmentGrid holding={holdingWith('1.553')} />);
    expect(cell().textContent).toBe('****');
    expect(cell().dataset.color).toBe('$text');
  });
});

const figures = (total: string) => ({
  total,
  yield: total,
  rewards: '0',
  loanInterest: '0',
});

function totalEarnedWith({
  value = '1.25',
  sources = ['yield'],
  syncing = false,
}: {
  value?: string;
  sources?: IEarnSource[];
  syncing?: boolean;
} = {}): IEarnPositionTotalEarned {
  return {
    earnings: {} as IEarnPositionEarnings,
    data: {
      unit: { tokenSymbol: 'USDC' },
      sources,
      periods: {
        '7d': figures('0.1'),
        '30d': figures('0.4'),
        '365d': figures(value),
        all: figures(value),
      },
    },
    value,
    syncing,
    coverage: 'ok',
  };
}

const totalEarnedCell = () => screen.getByTestId('earn-holding-total-earned');

// VAULT-TOTAL-EARNED (P207, D's Investment): Total earned stands where the
// 24h estimate stood once the server counts the holding, never both
describe('HoldingInvestmentGrid Total earned', () => {
  it('keeps the 24h estimate until the server counts the holding', () => {
    render(<HoldingInvestmentGrid holding={holdingWith('1.553')} />);
    expect(cell().textContent).toBe('+$1.55');
    expect(screen.queryByTestId('earn-holding-total-earned')).toBeNull();
  });

  it("names the holding's Total earned, in its token, in place of the 24h estimate", () => {
    render(
      <HoldingInvestmentGrid
        holding={holdingWith('1.553')}
        totalEarned={totalEarnedWith()}
      />,
    );
    expect(totalEarnedCell().textContent).toBe('1.25');
    expect(screen.getByTestId('dotted-label').textContent).toBe(
      ETranslations.earn_referral_total_earned,
    );
    expect(screen.getByTestId('total-earned-window').dataset.syncing).toBe(
      'false',
    );
    expect(screen.queryByTestId('earn-holding-earnings-24h')).toBeNull();
    expect(document.body.textContent).not.toContain(
      ETranslations.earn_24h_earnings,
    );
  });

  it('opens nothing while amounts are hidden', () => {
    mockHideValue = true;
    render(
      <HoldingInvestmentGrid
        holding={holdingWith('1.553')}
        totalEarned={totalEarnedWith()}
      />,
    );
    expect(screen.queryByTestId('total-earned-window')).toBeNull();
    expect(screen.queryByTestId('dotted-label')).toBeNull();
    expect(
      screen.getByText(ETranslations.earn_referral_total_earned),
    ).toBeTruthy();
  });

  it('says why the figure waits while the server indexes the holding', () => {
    render(
      <HoldingInvestmentGrid
        holding={holdingWith('1.553')}
        totalEarned={totalEarnedWith({ syncing: true })}
      />,
    );
    expect(screen.getByTestId('total-earned-window').dataset.syncing).toBe(
      'true',
    );
    expect(totalEarnedCell().dataset.syncing).toBe('true');
    expect(screen.getByTestId('dotted-label')).toBeTruthy();
  });

  it('reads a plain figure with nothing to open for a holding that has earned nothing yet', () => {
    render(
      <HoldingInvestmentGrid
        holding={holdingWith('0')}
        totalEarned={totalEarnedWith({ value: '0', sources: [] })}
      />,
    );
    expect(screen.queryByTestId('total-earned-window')).toBeNull();
    expect(screen.queryByTestId('dotted-label')).toBeNull();
    expect(totalEarnedCell().textContent).toBe('0');
  });
});

type IMobilePortfolio = NonNullable<IStakeEarnDetail['mobilePortfolio']>;

const cancel: IEarnCancelWithdrawalActionIcon = {
  type: EStakingActionType.CancelWithdrawal,
  text: { text: 'Cancel' },
  disabled: false,
};

function portfolioWith(buttons: IEarnCancelWithdrawalActionIcon[]) {
  return {
    capabilities: { redeem: false },
    groups: [
      {
        key: 'withdrawing',
        title: { text: 'Withdrawing' },
        items: [
          {
            title: { text: '1 ETH' },
            description: { text: 'Pending' },
            token: { info: { symbol: 'ETH', logoURI: '' } },
            buttons,
          },
        ],
      },
    ],
  } as unknown as IMobilePortfolio;
}

const protocolInfoFor = (provider: string) =>
  ({
    provider,
    networkId: 'evm--1',
    vault: '0xVault',
    earnAccount: { accountId: 'account-1' },
  }) as IProtocolInfo;

// FUNDS-CR-HELD-CANCEL: a row's Cancel held by a withdrawal whose send may be
// out says why under the row, as the Withdraw entries do
describe('PortfolioTab held Cancel withdrawal', () => {
  it('puts the notice under a row whose Cancel cancels in place, its Recheck reading the page again', () => {
    const onActionSuccess = jest.fn();
    render(
      <PortfolioTab
        portfolio={portfolioWith([cancel])}
        networkId="evm--1"
        symbol="ETH"
        provider="native"
        protocolInfo={protocolInfoFor('native')}
        onActionSuccess={onActionSuccess}
      />,
    );
    const notice = screen.getByTestId('held-cancel-notice');
    expect(notice.dataset.provider).toBe('native');
    expect(notice.dataset.vault).toBe('0xVault');
    fireEvent.click(notice);
    expect(onActionSuccess).toHaveBeenCalledTimes(1);
  });

  it("leaves the request picker's Cancel (ether.fi) and a row without Cancel alone", () => {
    const view = render(
      <PortfolioTab
        portfolio={portfolioWith([cancel])}
        networkId="evm--1"
        symbol="eETH"
        provider="etherfi"
        protocolInfo={protocolInfoFor('etherfi')}
      />,
    );
    expect(screen.queryByTestId('held-cancel-notice')).toBeNull();

    view.rerender(
      <PortfolioTab
        portfolio={portfolioWith([])}
        networkId="evm--1"
        symbol="ETH"
        provider="native"
        protocolInfo={protocolInfoFor('native')}
      />,
    );
    expect(screen.queryByTestId('held-cancel-notice')).toBeNull();
  });
});
