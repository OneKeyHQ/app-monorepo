import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EManagePositionType } from '@onekeyhq/shared/types/staking';

import { warmFormData } from './useWarmOffersDeposit';

const mockWarmRewards = jest.fn(async () => []);
const mockStakeConfirmation = jest.fn(async () => ({}));
const mockManagePage = jest.fn(async () => ({
  earnAccount: { accountAddress: '0xowner' },
}));
const mockBorrowConfirmation = jest.fn(async () => ({}));

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isDesktop: true },
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceStaking: {
      getTransactionConfirmation: () => mockStakeConfirmation(),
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
  () => ({ warmRewardTokens: () => mockWarmRewards() }),
);
jest.mock('../../../Staking/pages/ManagePosition/hooks/useManagePage', () => ({
  EManagePositionType: { Supply: 'supply', Staking: 'staking' },
  warmManagePageData: () => mockManagePage(),
}));
jest.mock('./earnFirstFrameCache', () => ({
  buildEmptyAmountFirstFrameKey: () => 'stake',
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
  mockWarmRewards.mockClear();
  mockStakeConfirmation.mockClear();
  mockManagePage.mockClear();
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

it('warms EtherFi form data without requesting a zero-amount stake preview', async () => {
  warmFormData({
    ...params,
    accountId: 'test',
    provider: 'EtherFi',
    type: EManagePositionType.Staking,
  });
  await Promise.resolve();
  expect(mockManagePage).toHaveBeenCalledTimes(1);
  expect(mockWarmRewards).toHaveBeenCalledTimes(1);
  expect(mockStakeConfirmation).not.toHaveBeenCalled();
  warmFormData({
    ...params,
    accountId: 'test',
    provider: 'Spark',
    type: EManagePositionType.Staking,
  });
  await Promise.resolve();
  expect(mockStakeConfirmation).toHaveBeenCalledTimes(1);
});
