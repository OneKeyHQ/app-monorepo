/**
 * @jest-environment jsdom
 */

import type { ReactNode } from 'react';

import { render, screen } from '@testing-library/react';
import BigNumber from 'bignumber.js';

import { HardwareSalesRewardHeader } from '@onekeyhq/kit/src/views/ReferFriends/pages/HardwareSalesReward/components/HardwareSalesRewardHeader';
import { ReferFriendsTestIDs } from '@onekeyhq/kit/src/views/ReferFriends/testIDs';
import type {
  IHardwareCumulativeRewards,
  IInviteSummary,
} from '@onekeyhq/shared/src/referralCode/type';

import { InviteEarningsCard } from './InviteEarningsCard';
import { InviteRewardAmount } from './InviteRewardAmount';
import { getRewardSummary } from './shared/getRewardSummary';

// The wallet currency is CNY. `cumulativeRewards` arrives from the server
// already in CNY (it converts by `X-Onekey-Request-Currency`), while product
// rows carry a fixed `usdValue` that the client converts.
const USD_TO_CNY = 6.66;
let mockMd = false;

jest.mock('@onekeyhq/components', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const createComponent = (): unknown =>
    new Proxy(
      ({ children, testID }: { children?: ReactNode; testID?: string }) =>
        React.createElement('div', { 'data-testid': testID }, children),
      {
        get: (target, key) =>
          typeof key === 'string' && /^[A-Z]/.test(key) && !(key in target)
            ? createComponent()
            : target[key as 'name'],
      },
    );
  const hooks: Record<string, unknown> = {
    useMedia: () => ({ md: mockMd, gtMd: !mockMd, xl: false }),
  };
  return new Proxy(
    {},
    {
      get: (_target, key: string) =>
        key === '__esModule' ? false : (hooks[key] ?? createComponent()),
    },
  );
});

// Mirrors <Currency>: a value with a `sourceCurrency` other than the wallet
// currency is converted, anything else is shown as is.
jest.mock('@onekeyhq/kit/src/components/Currency', () => ({
  Currency: ({
    children,
    sourceCurrency,
  }: {
    children?: string;
    sourceCurrency?: string;
  }) => {
    const value = new BigNumber(children ?? '0');
    const converted =
      sourceCurrency && sourceCurrency !== 'cny'
        ? value.times(USD_TO_CNY)
        : value;
    return <span data-testid="currency">{`¥${converted.toFixed(2)}`}</span>;
  },
}));

jest.mock('react-intl', () => ({
  useIntl: () => ({
    locale: 'en-US',
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));

// The barrel pulls in page headers; the hardware header only needs these.
jest.mock('@onekeyhq/kit/src/views/ReferFriends/components', () => ({
  ...jest.requireActual<Record<string, unknown>>(
    '@onekeyhq/kit/src/views/ReferFriends/components/StatCard',
  ),
  ...jest.requireActual<Record<string, unknown>>(
    '@onekeyhq/kit/src/views/ReferFriends/components/RewardSummaryCard',
  ),
  ...jest.requireActual<Record<string, unknown>>(
    '@onekeyhq/kit/src/views/ReferFriends/components/RewardHeaderLayout',
  ),
}));

jest.mock('@onekeyhq/kit/src/hooks/useLocaleVariant', () => ({
  useLocaleVariant: () => 'en-US',
}));

jest.mock('@onekeyhq/kit/src/components/ListItem', () => ({
  ListItem: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));

jest.mock('@onekeyhq/kit/src/components/NetworkAvatar', () => ({
  NetworkAvatar: () => null,
}));

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: { referral: { page: {} } },
}));

jest.mock(
  '@onekeyhq/kit/src/views/ReferFriends/pages/EditAddress/hooks/useNavigateToEditAddress',
  () => ({ useNavigateToEditAddress: () => jest.fn() }),
);

jest.mock(
  '@onekeyhq/kit/src/views/ReferFriends/pages/RewardDistributionHistory/hooks/useNavigateToRewardHistory',
  () => ({ useNavigateToRewardHistory: () => jest.fn() }),
);

jest.mock(
  '@onekeyhq/kit/src/views/ReferFriends/pages/RewardDistributionHistory/openInviteWithdrawAddressEditor',
  () => ({ openInviteWithdrawAddressEditor: jest.fn() }),
);

jest.mock(
  '@onekeyhq/kit/src/views/ReferFriends/pages/InviteReward/components/useInviteCardStyle',
  () => ({
    INVITE_CARD_BORDER_COLOR: '$neutral4',
    COMPACT_ENTRY_TITLE_PROPS: {},
    COMPACT_ROW_BLEED_PROPS: {},
    useInviteHomeCardStyle: () => ({}),
    useInviteListCardStyle: () => ({}),
  }),
);

const TOKEN = {
  networkId: 'evm--1',
  address: '0xusdc',
  logoURI: '',
  name: 'USD Coin',
  symbol: 'USDC',
};

// The reported case: CNY totals of 400 + 39.05 used to be shown as 6.66x.
const CNY_CUMULATIVE: IHardwareCumulativeRewards = {
  distributed: '400',
  undistributed: '39.05',
  pending: '12.5',
  nextDistribution: '2026-12-15',
  token: TOKEN,
};

const SUMMARY = {
  withdrawAddresses: [],
  cumulativeRewards: CNY_CUMULATIVE,
} as unknown as IInviteSummary;

function amounts() {
  return screen.getAllByTestId('currency').map((node) => node.textContent);
}

describe('cumulative rewards in a non-USD wallet currency', () => {
  beforeEach(() => {
    mockMd = false;
  });

  it.each([false, true])(
    'shows the earnings card totals as the server sends them (compact: %s)',
    (md) => {
      mockMd = md;
      render(
        <InviteEarningsCard
          summaryInfo={SUMMARY}
          fetchSummaryInfo={jest.fn()}
        />,
      );

      expect(
        screen.getByTestId(ReferFriendsTestIDs.inviteEarningsCard),
      ).toBeTruthy();
      expect(amounts()).toEqual(['¥439.05', '¥400.00', '¥39.05']);
      expect(amounts()).not.toContain('¥2924.07');
    },
  );

  it.each([false, true])(
    'shows the hardware sales header as the server sends it (compact: %s)',
    (md) => {
      mockMd = md;
      render(<HardwareSalesRewardHeader cumulativeRewards={CNY_CUMULATIVE} />);

      expect(amounts()).toEqual(['¥439.05', '¥39.05', '¥12.50']);
    },
  );

  it('still converts product rows from their USD value', () => {
    const summary = getRewardSummary([
      { token: TOKEN, amount: '9.89', fiatValue: '65.89', usdValue: '9.89' },
    ]);
    render(<InviteRewardAmount summary={summary} />);

    // 9.89 USD x 6.66 = 65.87 CNY.
    expect(amounts()).toEqual(['¥65.87']);
  });
});
