/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { render, screen } from '@testing-library/react';

import type { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IEarnText } from '@onekeyhq/shared/types/staking';

import { HoldingSectionsTable } from '../desktop/EarnPositionDesktopBlock';

import { LendingRewardsPanel } from './EarnHoldingSections';
import { buildEarnPortfolioView } from './earnPositionModel';
import {
  position as fixtureOf,
  token as tokenOf,
} from './earnPositionModel.fixtures';

import type { ILendingPlatformBonus } from '../EarnLendingActions';

let mockHideValue = false;
let mockBonus: ILendingPlatformBonus | undefined;

jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => true }));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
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
  default: () => null,
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock(
  '@onekeyhq/kit/src/views/Home/components/DeFiListBlock/ProtocolAssetBalanceText',
  () => ({ ProtocolAssetBalanceText: () => null }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/DottedUnderline',
  () => ({ DottedUnderlineText: () => null }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnText',
  () => ({
    EarnText: ({ text }: { text?: IEarnText }) => <span>{text?.text}</span>,
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnTooltip',
  () => ({ EarnTooltip: () => null }),
);
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsValuePersistAtom: () => [{ hideValue: mockHideValue }],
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
  useLendingCardRewards: () => ({
    rewards: {
      title: 'Rewards',
      rows: [
        {
          key: 'aave',
          claimId: 'claim-1',
          symbol: 'AAVE',
          logoURI: '',
          amount: { text: '1.25 AAVE' },
          value: { text: '$312.50' },
          isElsewhere: false,
        },
      ],
    },
    networkId: 'evm--1',
    isAvailable: true,
    isPending: () => false,
    open: () => undefined,
  }),
  useLendingPlatformBonus: () => mockBonus,
}));
jest.mock('../EarnPositionHealthFactorRow', () => ({}));
jest.mock('./EarnPositionCard', () => ({}));

const translate = (id: ETranslations) => id as string;

const supply = buildEarnPortfolioView({
  response: {
    positions: {
      'evm--1': [
        fixtureOf({
          networkId: 'evm--1',
          chain: 'evm',
          protocol: 'aave',
          protocolName: 'Aave',
          category: 'lending',
          groupId: 'aave:evm--1:core',
          name: 'Aave Core',
          assets: [tokenOf({ symbol: 'USDC', amount: '10', price: 1 })],
        }),
      ],
    },
    protocolSummaries: [],
    errors: [],
  },
  translate,
}).protocols[0].positions[0];

beforeEach(() => {
  mockHideValue = false;
  mockBonus = {
    title: 'defi_platform_bonus',
    received: { text: '+3.10 USDC' },
  };
});

it.each([
  ['phone card', () => <LendingRewardsPanel />],
  [
    'wide table',
    () => <HoldingSectionsTable position={supply} hasLendingRewards />,
  ],
])(
  "hides a lending card's reward amounts, their worth and the bonus with the balances on the %s (PORT-07)",
  (_layout, draw) => {
    const { rerender } = render(draw());
    expect(screen.getByText('1.25 AAVE')).toBeTruthy();
    expect(screen.getByText('$312.50')).toBeTruthy();
    expect(screen.getByText('+3.10 USDC')).toBeTruthy();
    mockHideValue = true;
    rerender(draw());
    expect(screen.queryByText(/1\.25 AAVE|\$312\.50|\+3\.10 USDC/)).toBeNull();
    // Each figure masked; the names and symbols stay
    expect(screen.getAllByText('****')).toHaveLength(3);
    expect(screen.getByText('defi_platform_bonus')).toBeTruthy();
  },
);
