/* eslint-disable import/first */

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

import { renderHook } from '@testing-library/react-native';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EManagePageActionType,
  EManagePositionType,
  EStakeProtocolGroupEnum,
} from '@onekeyhq/shared/types/staking';

import { useManagePage, warmManagePageData } from './useManagePage';
import { buildManagePageRequestKey } from './useManagePage.utils';

const vault = '0xe9e8573bb351da16c6ee7ddac0cbc70b7f9784ae';
const attacker = '0x000000000000000000000000000000000000dead';
const params = {
  accountId: 'account-1',
  indexedAccountId: undefined,
  networkId: 'evm--56',
  symbol: 'USDT' as const,
  provider: 'Unitas',
  vault,
  type: EManagePositionType.Staking,
};
const originalIsNative = platformEnv.isNative;

afterEach(() => {
  platformEnv.isNative = originalIsNative;
});

it.each([
  {
    platform: 'off native',
    isNative: false,
    accountId: 'target-network-account',
  },
  // An HD wallet's route names no network account: the phone sheet counts
  // the balance against the one it was read for
  {
    platform: 'on native',
    isNative: true,
    accountId: 'target-network-account',
  },
])(
  'loads lending data for the account resolved on the requested network $platform',
  async ({ isNative, accountId }) => {
    platformEnv.isNative = isNative;
    const staking = jest.mocked(backgroundApiProxy.serviceStaking);
    staking.getEarnAccount.mockResolvedValue({
      accountId: 'target-network-account',
      accountAddress: '0xtarget',
    } as NonNullable<Awaited<ReturnType<typeof staking.getEarnAccount>>>);
    staking.getBorrowManagePage.mockResolvedValue({
      withdrawApprove: undefined,
      supply: {
        data: {
          balance: '0.25',
          token: { info: { address: '0xtoken', symbol: 'USDT' }, price: '1' },
        },
      },
    } as Awaited<ReturnType<typeof staking.getBorrowManagePage>>);
    const hook = jest.mocked(usePromiseResult);
    hook.mockReturnValue(response());
    const view = renderHook(() =>
      useManagePage({
        ...params,
        accountId: '',
        indexedAccountId: 'indexed-account',
        type: EManagePositionType.Supply,
        marketAddress: 'market',
        reserveAddress: 'reserve',
      }),
    );
    const call = hook.mock.lastCall;
    if (!call)
      throw new OneKeyLocalError('Manage-page loader was not registered');
    const fetched = await call[0]();
    expect(staking.getBorrowManagePage.mock.calls).toContainEqual([
      expect.objectContaining({
        accountId: 'target-network-account',
        networkId: params.networkId,
      }),
    ]);
    hook.mockReturnValue({ ...response(), result: fetched });
    view.rerender({});
    expect(view.result.current.tokenInfo?.accountId).toBe(accountId);
    expect(view.result.current.tokenInfo?.balanceVerified).toBe(true);
  },
);

function response(selection = params) {
  // Deliberately return a usable form even for an invalid URL. The UI must
  // reject it independently of the server's own route validation.
  return {
    result: {
      requestKey: buildManagePageRequestKey(selection),
      depositsEnabled: true,
      earnAccount: { accountAddress: '0xAccount' },
      protocolList: [
        {
          network: { networkId: 'evm--56' },
          provider: { name: 'Unitas', vault },
        },
      ],
      managePageData: {
        approve: { approveTarget: vault },
        deposit: {
          data: {
            balance: '10',
            token: {
              info: {
                address: '0x55d398326f99059ff775485246999027b3197955',
                isNative: false,
              },
              price: '1',
            },
          },
        },
      },
    },
    isLoading: false,
    run: jest.fn(),
    setResult: jest.fn(),
    setStopPolling: jest.fn(),
  } as ReturnType<typeof usePromiseResult>;
}

it('discards a valid-looking form for an unregistered route vault', () => {
  jest
    .mocked(usePromiseResult)
    .mockReturnValue(response({ ...params, vault: attacker }));
  const { result } = renderHook(() =>
    useManagePage({ ...params, vault: attacker }),
  );
  expect(result.current.protocolInfo).toBeUndefined();
  expect(result.current.tokenInfo).toBeUndefined();
});
it('drops the previous approval synchronously when switching account or vault', () => {
  jest.mocked(usePromiseResult).mockReturnValue(response());
  const { result, rerender } = renderHook(
    (selection: typeof params) => useManagePage(selection),
    { initialProps: params },
  );
  expect(result.current.protocolInfo?.vault).toBe(vault);
  rerender({ ...params, accountId: 'account-2' });
  expect(result.current.protocolInfo).toBeUndefined();
  expect(result.current.tokenInfo).toBeUndefined();
  rerender({ ...params, vault: attacker });
  expect(result.current.protocolInfo).toBeUndefined();
});
it('loads a disabled position from the registered catalog and disables only deposits', async () => {
  const staking = jest.mocked(backgroundApiProxy.serviceStaking);
  staking.getEarnAccount.mockResolvedValue({
    accountAddress: vault,
  } as NonNullable<Awaited<ReturnType<typeof staking.getEarnAccount>>>);
  staking.getManagePage.mockResolvedValue({
    deposit: { disabled: false },
    withdraw: { disabled: false },
  } as Awaited<ReturnType<typeof staking.getManagePage>>);
  staking.getProtocolList.mockImplementation(
    async ({ includeWithdrawOnly, skipStakingConfigFilter }) =>
      includeWithdrawOnly && skipStakingConfigFilter
        ? ([
            {
              network: { networkId: params.networkId },
              provider: { name: params.provider, vault },
            },
          ] as Awaited<ReturnType<typeof staking.getProtocolList>>)
        : [],
  );
  staking.getStakingConfigs.mockResolvedValue({ enabled: false } as NonNullable<
    Awaited<ReturnType<typeof staking.getStakingConfigs>>
  >);
  const hook = jest.mocked(usePromiseResult);
  hook.mockReturnValue(response());
  const { result, rerender } = renderHook(() => useManagePage(params));
  const call = hook.mock.lastCall;
  if (!call)
    throw new OneKeyLocalError('Manage-page loader was not registered');
  const fetched = await call[0]();
  hook.mockReturnValue({ ...response(), result: fetched });
  rerender({});
  expect(result.current.protocolInfo?.vault).toBe(vault);
  expect(result.current.depositDisabled).toBe(true);
  expect(result.current.withdrawDisabled).toBe(false);
});

const catalogProtocol = {
  network: { networkId: params.networkId, name: 'BNB Chain', logoURI: '' },
  symbol: params.symbol,
  isEarning: false,
  provider: {
    name: params.provider,
    vault,
    group: EStakeProtocolGroupEnum.Available,
    logoURI: '',
    website: '',
    rewardUnit: 'APY',
    poolFee: '0',
    totalStaked: '0',
    totalStakedFiatValue: '0',
    totalFiatValue: '0',
    minStakeAmount: '0',
    maxStakeAmount: '0',
    buttonStake: true,
    buttonUnstake: true,
    alerts: [],
  },
} satisfies Awaited<
  ReturnType<typeof backgroundApiProxy.serviceStaking.getProtocolList>
>[number];

it.each(['available', 'withdrawOnly', 'missing', 'ambiguous'] as const)(
  'checks the registered non-vault catalog protocol before allowing a deposit (%s)',
  async (status) => {
    const staking = jest.mocked(backgroundApiProxy.serviceStaking);
    const selection = {
      ...params,
      provider: 'Stakefish',
      vault: undefined,
      symbol: 'ADA' as const,
      networkId: 'ada--0',
    };
    const advertised = {
      ...catalogProtocol,
      symbol: selection.symbol,
      network: { ...catalogProtocol.network, networkId: selection.networkId },
      provider: {
        ...catalogProtocol.provider,
        vault: undefined,
        name: selection.provider,
      },
    };
    const closed = {
      ...advertised,
      provider: {
        ...advertised.provider,
        group: EStakeProtocolGroupEnum.WithdrawOnly,
      },
    };
    const registered = {
      available: [advertised],
      withdrawOnly: [closed],
      missing: [],
      ambiguous: [advertised, closed],
    };
    staking.getProtocolList.mockResolvedValue(registered[status]);
    staking.getEarnAccount.mockResolvedValue({
      accountId: 'resolved-account',
      accountAddress: vault,
    } as NonNullable<Awaited<ReturnType<typeof staking.getEarnAccount>>>);
    staking.getManagePage.mockResolvedValue({
      deposit: { disabled: false },
      withdraw: { disabled: false },
      delegate: {
        type: 'delegate',
        disabled: false,
        text: { text: 'Delegate' },
      },
    } as Awaited<ReturnType<typeof staking.getManagePage>>);
    const hook = jest.mocked(usePromiseResult);
    hook.mockReturnValue(response());
    const { result, rerender } = renderHook(() =>
      useManagePage({ ...selection, catalogProtocol: advertised }),
    );
    const call = hook.mock.lastCall;
    if (!call)
      throw new OneKeyLocalError('Manage-page loader was not registered');
    const fetched = await call[0]();
    hook.mockReturnValue({ ...response(), result: fetched });
    rerender({});
    expect(result.current.protocolInfo?.fromDepositCatalog).toBe(true);
    expect(result.current.depositDisabled).toBe(status !== 'available');
    expect(result.current.managePageData?.delegate?.disabled).toBe(
      status !== 'available',
    );
    expect(staking.getProtocolList.mock.lastCall?.[0]).toEqual(
      expect.objectContaining({
        accountId: 'resolved-account',
        networkId: selection.networkId,
        filterNetworkId: selection.networkId,
        symbol: selection.symbol,
        includeWithdrawOnly: true,
        throwOnReadError: true,
      }),
    );
  },
);

it('uses a matching catalog offer only for deposit display while loading the live account and staking config', async () => {
  const staking = jest.mocked(backgroundApiProxy.serviceStaking);
  staking.getProtocolList.mockClear();
  staking.getStakingConfigs.mockClear();
  staking.getEarnAccount.mockResolvedValue({
    accountId: 'resolved-account',
    accountAddress: vault,
  } as NonNullable<Awaited<ReturnType<typeof staking.getEarnAccount>>>);
  staking.getManagePage.mockResolvedValue({
    deposit: { disabled: false },
    withdraw: { disabled: false },
  } as Awaited<ReturnType<typeof staking.getManagePage>>);
  staking.getStakingConfigs.mockResolvedValue({ enabled: true } as NonNullable<
    Awaited<ReturnType<typeof staking.getStakingConfigs>>
  >);
  const hook = jest.mocked(usePromiseResult);
  hook.mockReturnValue(response());
  const { result, rerender } = renderHook(
    ({ wide, accountId }: { wide: boolean; accountId: string }) =>
      useManagePage({
        ...params,
        accountId,
        depositOnly: true,
        catalogProtocol: wide ? catalogProtocol : undefined,
      }),
    { initialProps: { wide: true, accountId: params.accountId } },
  );
  const call = hook.mock.lastCall;
  if (!call)
    throw new OneKeyLocalError('Manage-page loader was not registered');
  const fetched = await call[0]();
  expect(staking.getProtocolList.mock.calls).toHaveLength(0);
  expect(staking.getManagePage.mock.lastCall?.[0]).toEqual(
    expect.objectContaining({
      accountId: 'resolved-account',
      accountAddress: vault,
      fromDepositCatalog: true,
      networkId: params.networkId,
      vault,
    }),
  );
  expect(
    staking.getStakingConfigs.mock.calls.map(([request]) => request),
  ).toContainEqual({
    networkId: params.networkId,
    provider: params.provider,
    symbol: params.symbol,
  });
  hook.mockReturnValue({ ...response(), result: fetched });
  rerender({ wide: true, accountId: params.accountId });
  expect(result.current.protocolInfo?.vault).toBe(vault);
  expect(result.current.depositDisabled).toBe(false);
  expect(result.current.withdrawDisabled).toBe(true);
  rerender({ wide: false, accountId: params.accountId });
  expect(result.current.isStaleData).toBe(true);
  expect(result.current.managePageData).toBeDefined();
  expect(result.current.protocolInfo?.vault).toBe(vault);
  expect(result.current.depositDisabled).toBe(true);
  rerender({ wide: false, accountId: 'account-2' });
  expect(result.current.managePageData).toBeUndefined();
});

it('does not expose another account while a new selection is loading', () => {
  jest.mocked(usePromiseResult).mockReturnValue(response());
  const { result, rerender } = renderHook(
    (selection: typeof params) => useManagePage(selection),
    { initialProps: params },
  );
  expect(result.current.earnAccount?.accountAddress).toBe('0xAccount');
  rerender({ ...params, accountId: 'account-2' });
  expect(result.current.earnAccount).toBeUndefined();
  expect(result.current.isStaleData).toBe(true);
});

it('does not require an Earn protocol catalog for a Borrow manage page', () => {
  const selection = { ...params, type: EManagePositionType.Borrow };
  const borrowed = response(selection);
  jest.mocked(usePromiseResult).mockReturnValue({
    ...borrowed,
    result: {
      requestKey: buildManagePageRequestKey(selection),
      earnAccount: { accountAddress: '0xAccount' },
      protocolList: undefined,
      managePageData: {
        borrow: {
          data: {
            token: { info: { address: vault }, price: '1' },
            balance: '2',
          },
        },
      },
    },
  } as ReturnType<typeof usePromiseResult>);
  const { result } = renderHook(() => useManagePage(selection));
  expect(result.current.tokenInfo?.token.address).toBe(vault);
  expect(result.current.protocolInfo?.vault).toBe(vault);
});

it('loads a matured Pendle withdrawal using the resolved network account', async () => {
  const selection = {
    ...params,
    accountId: '',
    indexedAccountId: 'indexed-account',
    networkId: 'evm--1',
    symbol: 'sUSDe' as const,
    provider: 'Pendle',
  };
  const networkAccountId = 'derived-ethereum-account';
  const accountAddress = '0x1111111111111111111111111111111111111111';
  const staking = jest.mocked(backgroundApiProxy.serviceStaking);
  const protocolList = [
    {
      network: { networkId: selection.networkId },
      provider: {
        name: selection.provider,
        vault,
        group: EStakeProtocolGroupEnum.WithdrawOnly,
      },
    },
  ] as Awaited<ReturnType<typeof staking.getProtocolList>>;
  const managePageData = {
    buy: { payButton: { type: EManagePageActionType.Buy, disabled: true } },
    sell: {
      payButton: { type: EManagePageActionType.Redeem, disabled: false },
    },
  } satisfies Awaited<ReturnType<typeof staking.getManagePage>>;
  staking.getEarnAccount.mockResolvedValue({
    accountId: networkAccountId,
    accountAddress,
  } as NonNullable<Awaited<ReturnType<typeof staking.getEarnAccount>>>);
  staking.getManagePage.mockImplementation(async ({ accountId }) => {
    if (accountId !== networkAccountId) {
      throw new OneKeyLocalError('Earn protocol is unavailable');
    }
    return managePageData;
  });
  staking.getProtocolList.mockImplementation(async ({ accountId }) =>
    accountId === networkAccountId ? protocolList : [],
  );
  staking.getStakingConfigs.mockResolvedValue({ enabled: true } as NonNullable<
    Awaited<ReturnType<typeof staking.getStakingConfigs>>
  >);

  await expect(warmManagePageData(selection)).resolves.toMatchObject({
    earnAccount: { accountId: networkAccountId },
    managePageData,
    protocolList,
  });

  const hook = jest.mocked(usePromiseResult);
  hook.mockReturnValue(response());
  const { result, rerender } = renderHook(() => useManagePage(selection));
  const call = hook.mock.lastCall;
  if (!call)
    throw new OneKeyLocalError('Manage-page loader was not registered');
  const fetched = await call[0]();
  hook.mockReturnValue({ ...response(), result: fetched });
  rerender({});

  expect(result.current.protocolInfo?.vault).toBe(vault);
  expect(result.current.depositDisabled).toBe(true);
  expect(result.current.withdrawDisabled).toBe(false);
});

it('closes deposits for a withdraw-only provider without a vault (G2.4)', () => {
  const selection = {
    ...params,
    networkId: 'btc--0',
    symbol: 'BTC' as const,
    provider: 'babylon',
    vault: undefined,
  };
  jest.mocked(usePromiseResult).mockReturnValue({
    ...response(),
    result: {
      requestKey: buildManagePageRequestKey(selection),
      earnAccount: { accountAddress: 'bc1p-account' },
      protocolList: [
        {
          network: { networkId: selection.networkId },
          provider: {
            name: selection.provider,
            group: EStakeProtocolGroupEnum.WithdrawOnly,
          },
        },
      ],
      // The server still offers Deposit
      managePageData: {
        deposit: { disabled: false },
        withdraw: { disabled: false },
      },
    },
  } as ReturnType<typeof usePromiseResult>);
  const { result } = renderHook(() => useManagePage(selection));
  expect(result.current.depositDisabled).toBe(true);
  expect(result.current.withdrawDisabled).toBe(false);
});

it('keeps the registered vault when the URL uses checksum casing', () => {
  const selection = { ...params, vault: vault.toUpperCase() };
  jest.mocked(usePromiseResult).mockReturnValue(response(selection));
  const { result } = renderHook(() => useManagePage(selection));
  expect(result.current.protocolInfo?.vault).toBe(vault);
});
