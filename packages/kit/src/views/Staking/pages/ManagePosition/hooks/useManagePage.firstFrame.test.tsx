/* eslint-disable import/first */

const mockReadFirstFrame = jest.fn();

jest.mock('react-intl', () => ({ useIntl: () => ({ locale: 'en' }) }));
jest.mock('@onekeyhq/kit/src/components/Currency', () => ({
  useCurrency: () => ({ id: 'usd' }),
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: jest.fn(),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceStaking: {
      getEarnAccount: jest.fn(),
      getBorrowManagePage: jest.fn(),
      getManagePage: jest.fn(),
      getProtocolList: jest.fn(),
      getStakingConfigs: jest.fn(),
    },
  },
}));
jest.mock('../../../utils/utils', () => ({
  buildLocalTxStatusSyncId: () => 'test-tag',
}));
jest.mock(
  '@onekeyhq/kit/src/views/Earn/pages/EarnRouter/earnFirstFrameCache',
  () => ({
    buildManagePageFirstFrameKey: (key: string) => `manage:${key}`,
    readFirstFrame: (key: string): unknown => mockReadFirstFrame(key),
    warmFirstFrame: (_key: string, load: () => Promise<unknown>) => load(),
  }),
);

import { act, renderHook } from '@testing-library/react-native';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { EManagePositionType } from '@onekeyhq/shared/types/staking';

import { useManagePage, warmManagePageData } from './useManagePage';
import { buildManagePageRequestKey } from './useManagePage.utils';

const params = {
  accountId: 'account-1',
  indexedAccountId: undefined,
  networkId: 'sol--101',
  symbol: 'SOL' as const,
  provider: 'Everstake',
  vault: undefined,
  type: EManagePositionType.Staking,
};

const warmed = (
  selection: Parameters<typeof buildManagePageRequestKey>[0],
) => ({
  requestKey: buildManagePageRequestKey(selection),
  earnAccount: { accountId: 'account-1', accountAddress: 'sol-address' },
  protocolList: [
    {
      network: { networkId: selection.networkId },
      provider: { name: selection.provider, vault: selection.vault },
    },
  ],
  managePageData: {
    deposit: {
      data: {
        balance: '3',
        token: { info: { symbol: 'SOL', decimals: 9 }, price: '100' },
      },
    },
    withdraw: { data: { balance: '2' } },
  },
});

// The first frame: the window's own read has not landed yet
const firstFrameOnly = () =>
  jest.mocked(usePromiseResult).mockImplementation(
    (method, _deps, options) =>
      ({
        result: options?.initResult,
        isLoading: true,
        run: jest.fn(async () => {
          await method();
        }),
        setResult: jest.fn(),
        setStopPolling: jest.fn(),
      }) as ReturnType<typeof usePromiseResult>,
  );

beforeEach(() => {
  mockReadFirstFrame.mockReset();
  jest.mocked(usePromiseResult).mockReset();
});

it('opens the window on the read a hover warmed and still reads again', async () => {
  mockReadFirstFrame.mockImplementation((key: string) =>
    key === `manage:${buildManagePageRequestKey(params)}`
      ? warmed(params)
      : undefined,
  );
  firstFrameOnly();
  const { result } = renderHook(() => useManagePage(params));
  expect(result.current.managePageData).toEqual(warmed(params).managePageData);
  expect(result.current.protocolInfo?.activeBalance).toBe('2');
  expect(result.current.tokenInfo?.balanceParsed).toBe('3');
  expect(result.current.isLoading).toBe(true);
  expect(result.current.withdrawDisabled).toBe(false);

  const staking = jest.mocked(backgroundApiProxy.serviceStaking);
  staking.getEarnAccount.mockResolvedValue({
    accountId: 'account-1',
    accountAddress: 'sol-address',
    account: { pub: '' },
  } as NonNullable<Awaited<ReturnType<typeof staking.getEarnAccount>>>);
  staking.getManagePage.mockResolvedValue(
    {} as Awaited<ReturnType<typeof staking.getManagePage>>,
  );
  staking.getProtocolList.mockResolvedValue([]);
  const call = jest.mocked(usePromiseResult).mock.lastCall;
  if (!call)
    throw new OneKeyLocalError('Manage-page loader was not registered');
  await call[0]();
  expect(staking.getManagePage.mock.calls).toHaveLength(1);
  expect(staking.getManagePage.mock.lastCall?.[0]).toEqual(
    expect.objectContaining({ shareInFlight: true }),
  );

  await act(() => result.current.run());
  expect(staking.getManagePage.mock.calls).toHaveLength(2);
  expect(staking.getManagePage.mock.lastCall?.[0]).toEqual(
    expect.objectContaining({ shareInFlight: false }),
  );
  expect(result.current.protocolInfo?.allowanceRefreshVersion).toBe(1);
});

it('waits for its own read without a warmed entry', () => {
  mockReadFirstFrame.mockReturnValue(undefined);
  firstFrameOnly();
  const { result } = renderHook(() => useManagePage(params));
  expect(result.current.managePageData).toBeUndefined();
});

it('waits for its own read where the withdrawal approval comes from the details', () => {
  const etherFi = {
    ...params,
    networkId: 'evm--1',
    symbol: 'ETH' as const,
    provider: 'EtherFi',
    vault: undefined,
  };
  mockReadFirstFrame.mockReturnValue(warmed(etherFi));
  firstFrameOnly();
  const { result } = renderHook(() => useManagePage(etherFi));
  expect(mockReadFirstFrame).not.toHaveBeenCalled();
  expect(result.current.managePageData).toBeUndefined();
});

it('does not open an owner-checked external wallet on a warmed read', () => {
  const external = { ...params, accountId: 'external--wc--test--0' };
  mockReadFirstFrame.mockReturnValue(warmed(external));
  firstFrameOnly();
  renderHook(() =>
    useManagePage({
      ...external,
      externalOwner: {
        ownerToken: 'owner',
        validationRevision: '1',
        isReady: true,
        hasError: false,
        isCurrent: () => true,
        verifyCurrent: async () => true,
        retry: async () => false,
      },
    }),
  );
  expect(mockReadFirstFrame).not.toHaveBeenCalled();
});

it('warms whether a verified vault takes deposits', async () => {
  const vault = '0xe9e8573bb351da16c6ee7ddac0cbc70b7f9784ae';
  const staking = jest.mocked(backgroundApiProxy.serviceStaking);
  staking.getEarnAccount.mockResolvedValue({
    accountId: 'account-1',
    accountAddress: '0xaccount',
    account: { pub: '' },
  } as NonNullable<Awaited<ReturnType<typeof staking.getEarnAccount>>>);
  staking.getManagePage.mockResolvedValue(
    {} as Awaited<ReturnType<typeof staking.getManagePage>>,
  );
  staking.getProtocolList.mockResolvedValue([
    {
      network: { networkId: 'evm--56' },
      provider: { name: 'Unitas', vault },
    },
  ] as Awaited<ReturnType<typeof staking.getProtocolList>>);
  staking.getStakingConfigs.mockResolvedValue({ enabled: true } as NonNullable<
    Awaited<ReturnType<typeof staking.getStakingConfigs>>
  >);
  const result = await warmManagePageData({
    accountId: 'account-1',
    indexedAccountId: undefined,
    networkId: 'evm--56',
    symbol: 'USDT',
    provider: 'Unitas',
    vault,
  });
  expect(result).toEqual(expect.objectContaining({ depositsEnabled: true }));
});
