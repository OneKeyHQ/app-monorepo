import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EManagePositionType } from '@onekeyhq/shared/types/staking';

import { warmEarnDepositFormData } from './warmEarnDepositFormData';

const mockWarmRewards = jest.fn(async () => []);
const mockStakeConfirmation = jest.fn(async () => ({}));
const mockManagePage = jest.fn(async () => ({
  earnAccount: { accountAddress: '0xowner' },
}));
const mockBorrowConfirmation = jest.fn(async () => ({}));
const mockLayout = { wide: false };

jest.mock('../../hooks/useEarnLayout', () => ({
  isEarnDesktopDesignPlatform: () => !platformEnv.isNative,
  isEarnWideDesktopDesign: () => mockLayout.wide && !platformEnv.isNative,
}));

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false, isDesktop: true },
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
  platformEnv.isNative = false;
  mockLayout.wide = false;
});

it('waits for the selected desktop form instead of warming details and zero quotes', async () => {
  mockLayout.wide = true;
  warmEarnDepositFormData({ ...params, accountId: 'account-1' });
  warmEarnDepositFormData({
    ...params,
    accountId: 'account-1',
    provider: 'Bitway',
    type: EManagePositionType.Staking,
  });
  await Promise.resolve();
  expect(mockManagePage).not.toHaveBeenCalled();
  expect(mockWarmRewards).not.toHaveBeenCalled();
  expect(mockStakeConfirmation).not.toHaveBeenCalled();
  expect(mockBorrowConfirmation).not.toHaveBeenCalled();
});

it('drops a pending zero quote after switching from narrow layout to desktop', async () => {
  warmEarnDepositFormData({
    ...params,
    accountId: 'account-1',
    provider: 'Spark',
    type: EManagePositionType.Staking,
  });
  expect(mockManagePage).toHaveBeenCalledTimes(1);
  mockLayout.wide = true;
  await Promise.resolve();
  expect(mockStakeConfirmation).not.toHaveBeenCalled();
});

it('does not prewarm lending confirmation under an unverified external account ID off native', () => {
  warmEarnDepositFormData(params);
  expect(mockBorrowConfirmation).not.toHaveBeenCalled();
});

it('keeps prewarming for an internal account and on native', () => {
  warmEarnDepositFormData({ ...params, accountId: 'account-1' });
  platformEnv.isNative = true;
  warmEarnDepositFormData(params);
  expect(mockBorrowConfirmation).toHaveBeenCalledTimes(2);
});

it('warms EtherFi form data without requesting a zero-amount stake preview', async () => {
  warmEarnDepositFormData({
    ...params,
    accountId: 'test',
    provider: 'EtherFi',
    type: EManagePositionType.Staking,
  });
  await Promise.resolve();
  expect(mockManagePage).toHaveBeenCalledTimes(1);
  expect(mockWarmRewards).toHaveBeenCalledTimes(1);
  expect(mockStakeConfirmation).not.toHaveBeenCalled();
  warmEarnDepositFormData({
    ...params,
    accountId: 'test',
    provider: 'Spark',
    type: EManagePositionType.Staking,
  });
  await Promise.resolve();
  expect(mockStakeConfirmation).toHaveBeenCalledTimes(1);
});
