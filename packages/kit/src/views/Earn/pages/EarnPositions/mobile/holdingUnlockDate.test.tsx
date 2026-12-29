/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { render, screen } from '@testing-library/react';

import type { ETranslations } from '@onekeyhq/shared/src/locale';

import { HoldingSectionsTable } from '../desktop/EarnPositionDesktopBlock';

import { EarnHoldingSections, upcomingUnlockAt } from './EarnHoldingSections';
import { buildEarnPortfolioView } from './earnPositionModel';
import {
  position as fixtureOf,
  token as tokenOf,
} from './earnPositionModel.fixtures';

jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => true }));
jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }, values?: Record<string, string>) =>
      values?.time ? `Est. ${values.time}` : id,
    formatDate: (date: Date, options: Intl.DateTimeFormatOptions) =>
      new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' }).format(
        date,
      ),
  }),
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    // The stand-in's own exports (the scale the token sizes read) stay
    ...jest.requireActual<Record<string, unknown>>('@onekeyhq/components'),
    Badge: Object.assign(Box, { Text: Box }),
    Button: ({ children }: { children?: ReactNode }) => (
      <button type="button">{children}</button>
    ),
    Icon: () => null,
    SizableText: ({ children }: { children?: ReactNode }) => (
      <span>{children}</span>
    ),
    Stack: Box,
    XStack: Box,
    YStack: Box,
  };
});
jest.mock('@onekeyhq/kit/src/components/Currency', () => ({
  useCurrency: () => ({ symbol: '$' }),
}));
jest.mock(
  '@onekeyhq/kit/src/components/DeFi/defiPortfolioDetailStyleUtils',
  () => ({ DEFI_PORTFOLIO_DETAIL_POSITION_NAME_COLOR: '$text' }),
);
jest.mock('@onekeyhq/kit/src/components/DeFi/ProtocolValueCell', () => ({
  ProtocolValueCell: () => null,
}));
jest.mock('@onekeyhq/kit/src/components/NumberSizeableTextWrapper', () => ({
  __esModule: true,
  default: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock(
  '@onekeyhq/kit/src/views/Home/components/DeFiListBlock/ProtocolAssetBalanceText',
  () => ({ ProtocolAssetBalanceText: () => null }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/DottedUnderline',
  () => ({
    DottedUnderlineText: ({ children }: { children?: ReactNode }) => (
      <span>{children}</span>
    ),
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnText',
  () => ({ EarnText: () => null }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnTooltip',
  () => ({
    EarnTooltip: ({ renderTrigger }: { renderTrigger: ReactNode }) => (
      <>{renderTrigger}</>
    ),
  }),
);
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsValuePersistAtom: () => [{ hideValue: false }],
}));
jest.mock('../../../components/PortfolioTabContent', () => ({
  WrappedActionButton: () => null,
  getRewardButtonText: () => undefined,
}));
jest.mock('../../../components/desktopHome/earnDesktopPressable', () => ({
  buildKeyboardPressProps: () => undefined,
}));
jest.mock('../EarnLendingActions', () => ({
  LendingCollateralControl: () => null,
  LendingCollateralLine: () => null,
  useHasLendingCollateral: () => false,
  LendingPlatformBonusAction: () => null,
  LendingRowButton: () => null,
  useLendingCardRewards: () => undefined,
  useLendingPlatformBonus: () => undefined,
}));
jest.mock('../EarnPositionHealthFactorRow', () => ({}));
jest.mock('./EarnPositionCard', () => ({}));

const NOW = Date.UTC(2026, 9, 1, 12);
const translate = (id: ETranslations) => id as string;

// A Lido withdrawal requested and still in its queue
function withdrawalOf(unlockAt: number) {
  return buildEarnPortfolioView({
    response: {
      positions: {
        'evm--1': [
          fixtureOf({
            networkId: 'evm--1',
            chain: 'evm',
            protocol: 'lido',
            protocolName: 'Lido',
            category: 'staked',
            groupId: 'lido:evm--1:steth:unstaking:0',
            name: 'Lido stETH',
            assets: [
              tokenOf({
                symbol: 'ETH',
                amount: '0.25',
                price: 3150,
                category: 'unstaking',
              }),
            ],
            earn: { unstaking: { unlockAt } },
          }),
        ],
      },
      protocolSummaries: [],
      errors: [],
    },
    translate,
  }).protocols[0].positions[0];
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(NOW);
});

afterEach(() => {
  jest.useRealTimers();
});

it('keeps an unlock day only while it is still ahead', () => {
  expect(upcomingUnlockAt(NOW + 1)).toBe(NOW + 1);
  expect(upcomingUnlockAt(NOW)).toBeUndefined();
  expect(upcomingUnlockAt(undefined)).toBeUndefined();
});

it.each([
  [
    'phone card',
    (unlockAt: number) => (
      <EarnHoldingSections position={withdrawalOf(unlockAt)} />
    ),
  ],
  [
    'wide table',
    (unlockAt: number) => (
      <HoldingSectionsTable position={withdrawalOf(unlockAt)} />
    ),
  ],
])(
  "shows a requested withdrawal's Est. day on the %s (G1.9), and none once it has passed",
  (_layout, draw) => {
    const { rerender } = render(draw(Date.UTC(2026, 11, 5, 8)));
    expect(screen.getByText('Est. 5 Dec')).toBeTruthy();
    // No count of days left, and not the full date and time
    expect(screen.queryByText(/earn_number_days_left|2026/)).toBeNull();
    rerender(draw(Date.UTC(2026, 8, 30, 8)));
    expect(screen.queryByText(/^Est\./)).toBeNull();
  },
);
