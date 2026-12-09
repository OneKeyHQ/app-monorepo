/** @jest-environment jsdom */

import { render, screen } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { RewardsGroupTotal } from './RewardsClaimableList';

import type { IRewardsStageGroup } from './myPortfolio.utils';

let mockHideValue = false;

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({}));
jest.mock('@onekeyhq/kit/src/components/DeFi/ProtocolValueCell', () => ({}));
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnText',
  () => ({}),
);
jest.mock('../../../components/PortfolioTabContent', () => ({}));
jest.mock('./ClaimableRewardRow', () => ({}));
jest.mock('./GroupRow', () => ({}));
jest.mock('./earnPositionModel', () => ({ isCheckRow: () => false }));
jest.mock('./myPortfolio.utils', () => ({}));
jest.mock('@onekeyhq/components', () => ({
  NumberSizeableText: ({
    children,
    hideValue,
  }: {
    children: React.ReactNode;
    hideValue?: boolean;
  }) => <span>{hideValue ? '****' : children}</span>,
  SizableText: ({ children }: { children: React.ReactNode }) => (
    <span>{children}</span>
  ),
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: () => '' }),
}));
jest.mock('@onekeyhq/kit/src/components/Currency', () => ({
  useCurrency: () => ({ symbol: '$' }),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsValuePersistAtom: () => [{ hideValue: mockHideValue }],
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('./portfolioTableLayout', () => ({
  usePortfolioTableLayout: () => true,
}));

const group: IRewardsStageGroup = {
  key: 'evm--1|morpho',
  provider: 'morpho',
  networkId: 'evm--1',
  name: 'Morpho',
  value: { value: 0, hasAvailableValue: false, hasUnavailableValue: true },
  amountOnly: { amount: '123.45', symbol: 'TOKEN' },
  positionRows: [],
  ledgerItems: [],
};

it('hides unpriced reward amounts on every platform', () => {
  platformEnv.isNative = false;
  mockHideValue = false;
  const { rerender } = render(<RewardsGroupTotal group={group} />);
  expect(screen.getByText('123.45')).toBeTruthy();
  mockHideValue = true;
  rerender(<RewardsGroupTotal group={group} />);
  expect(screen.queryByText('123.45')).toBeNull();
  expect(screen.getByText('****')).toBeTruthy();
  platformEnv.isNative = true;
  rerender(<RewardsGroupTotal group={group} />);
  expect(screen.queryByText('123.45')).toBeNull();
  expect(screen.getByText('****')).toBeTruthy();
  mockHideValue = false;
  rerender(<RewardsGroupTotal group={group} />);
  expect(screen.getByText('123.45')).toBeTruthy();
});
