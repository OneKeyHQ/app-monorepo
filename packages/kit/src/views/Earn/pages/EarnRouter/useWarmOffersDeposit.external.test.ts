import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EManagePositionType } from '@onekeyhq/shared/types/staking';

import { warmFormData } from './useWarmOffersDeposit';

const mockBorrowConfirmation = jest.fn(async () => ({}));

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isDesktop: true },
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceStaking: {
      getBorrowTransactionConfirmation: () => mockBorrowConfirmation(),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/routes/Modal/lazyModalNavigator', () => ({
  preloadModalNavigator: jest.fn(),
}));
jest.mock('../../../Staking/router', () => ({
  preloadManagePosition: jest.fn(),
}));
jest.mock(
  '../../../Staking/components/UniversalStake/useEarnRewardTokens',
  () => ({ warmRewardTokens: jest.fn() }),
);
jest.mock('../../../Staking/pages/ManagePosition/hooks/useManagePage', () => ({
  EManagePositionType: { Supply: 'supply', Staking: 'staking' },
  warmManagePageData: jest.fn(async () => undefined),
}));
jest.mock('./earnFirstFrameCache', () => ({
  buildSupplyEmptyFirstFrameKey: () => 'supply',
  warmFirstFrame: (_key: string, load: () => Promise<unknown>) => load(),
}));

const params = {
  accountId: 'external--wc--test--0',
  networkId: 'evm--1',
  symbol: 'USDC',
  provider: 'aave',
  type: EManagePositionType.Supply,
  marketAddress: 'market',
  reserveAddress: 'reserve',
};

beforeEach(() => {
  mockBorrowConfirmation.mockClear();
  platformEnv.isDesktop = true;
});

it('does not prewarm lending confirmation under an unverified desktop external account ID', () => {
  warmFormData(params);
  expect(mockBorrowConfirmation).not.toHaveBeenCalled();
});

it('keeps prewarming for an internal account and for other platforms', () => {
  warmFormData({ ...params, accountId: 'account-1' });
  platformEnv.isDesktop = false;
  warmFormData(params);
  expect(mockBorrowConfirmation).toHaveBeenCalledTimes(2);
});
