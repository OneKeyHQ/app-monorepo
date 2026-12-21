import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EManagePositionType } from '@onekeyhq/shared/types/staking';

import { warmManagePageData } from './useManagePage';

const mockGetEarnAccount = jest.fn(async () => undefined);

jest.mock('react-intl', () => ({ useIntl: () => ({ locale: 'en' }) }));
jest.mock('@onekeyhq/kit/src/components/Currency', () => ({
  useCurrency: () => ({ id: 'usd' }),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false },
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: { serviceStaking: { getEarnAccount: () => mockGetEarnAccount() } },
}));
jest.mock(
  '@onekeyhq/kit/src/views/Earn/pages/EarnRouter/earnFirstFrameCache',
  () => ({
    buildManagePageFirstFrameKey: (key: string) => key,
    warmFirstFrame: (_key: string, load: () => Promise<unknown>) => load(),
  }),
);

beforeEach(() => {
  mockGetEarnAccount.mockClear();
  platformEnv.isNative = false;
});

it('does not warm account-scoped data for an unverified external owner off native', async () => {
  await warmManagePageData({
    accountId: 'external--wc--test--0',
    indexedAccountId: undefined,
    networkId: 'evm--1',
    symbol: 'USDC',
    provider: 'aave',
    vault: undefined,
    type: EManagePositionType.Supply,
    marketAddress: 'market',
    reserveAddress: 'reserve',
  });
  expect(mockGetEarnAccount).not.toHaveBeenCalled();
});

it('keeps account prewarming for an internal wallet', async () => {
  await warmManagePageData({
    accountId: 'account-1',
    indexedAccountId: undefined,
    networkId: 'evm--1',
    symbol: 'USDC',
    provider: 'aave',
    vault: undefined,
  });
  expect(mockGetEarnAccount).toHaveBeenCalledTimes(1);
});

it('keeps warming an external wallet on native, where no owner check runs', async () => {
  platformEnv.isNative = true;
  await warmManagePageData({
    accountId: 'external--wc--test--0',
    indexedAccountId: undefined,
    networkId: 'evm--1',
    symbol: 'USDC',
    provider: 'aave',
    vault: undefined,
  });
  expect(mockGetEarnAccount).toHaveBeenCalledTimes(1);
});
