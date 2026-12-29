/** @jest-environment jsdom */
import { act, renderHook, waitFor } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import { useEarnFeeShortfall } from './useEarnFeeShortfall';

import type { IUseEarnFeeShortfallParams } from './useEarnFeeShortfall';

const mockEth = {
  isNative: true,
  address: '',
  symbol: 'ETH',
  decimals: 18,
  name: 'Ether',
  networkId: 'evm--42161',
};
const mockDetails = jest.fn<Promise<unknown>, [unknown]>();
const mockRevision = { version: 0, isAligned: true, isCurrent: () => true };
const mockSettings = [{ currencyInfo: { id: 'usd', symbol: '$' } }];
const mockCurrency = [{ currencyMap: {} }];
let mockEarnAddress = '0xABC';

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  serviceToken: {
    getNativeTokenAddress: () => Promise.resolve(''),
    fetchTokensDetails: (params: unknown) => mockDetails(params),
  },
  serviceNetwork: {
    getNetworkSafe: () => Promise.resolve({ name: 'Arbitrum' }),
  },
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({
    activeAccount: { ready: true, wallet: { id: 'wallet-a' } },
  }),
  useSelectedAccount: () => ({
    selectedAccount: { walletId: 'wallet-a', indexedAccountId: 'indexed-a' },
  }),
}));
jest.mock('@onekeyhq/kit/src/views/Earn/hooks/useEarnSelectorRevision', () => ({
  useEarnSelectorRevision: () => mockRevision,
}));
jest.mock(
  '@onekeyhq/kit/src/views/Earn/hooks/useVerifiedExternalWalletOwner',
  () => ({
    useVerifiedExternalWalletOwner: () => ({
      isReady: true,
      validationRevision: '',
    }),
  }),
);
jest.mock('@onekeyhq/kit/src/views/Staking/hooks/useEarnAccount', () => ({
  useEarnAccount: () => ({
    earnAccount: {
      accountId: 'account-a',
      networkId: 'evm--42161',
      walletId: 'wallet-a',
      accountAddress: mockEarnAddress,
    },
    isLoading: false,
    isError: false,
  }),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsPersistAtom: () => mockSettings,
  useCurrencyPersistAtom: () => mockCurrency,
}));

const payer: IUseEarnFeeShortfallParams = {
  accountId: 'account-a',
  networkId: 'evm--42161',
  feePayerAddress: '0xabc',
  // 0.001 ETH at 3000 USD
  feeFiatValue: '3',
};
const balance = (balanceParsed: string) => [
  { info: mockEth, balance: '0', balanceParsed, price: 3000, currency: 'usd' },
];

beforeEach(() => {
  mockEarnAddress = '0xABC';
  mockDetails.mockReset().mockResolvedValue(balance('0'));
});

it.each([
  ['zero', '0', '0.001', true],
  ['partial', '0.0004', '0.0006', true],
  ['enough', '0.002', '0', false],
])(
  'compares the fee with a %s native balance',
  async (_, held, shortfall, isShort) => {
    mockDetails.mockResolvedValue(balance(held));
    const { result } = renderHook(() => useEarnFeeShortfall(payer));
    await waitFor(() => expect(result.current.feeShortfall).toBeDefined());
    expect(mockDetails).toHaveBeenCalledWith({
      accountId: 'account-a',
      networkId: 'evm--42161',
      expectedAccountAddress: '0xabc',
      contractList: [''],
      withFrozenBalance: true,
    });
    expect(result.current.isFeeShort).toBe(isShort);
    expect(result.current.feeShortfall).toMatchObject({
      networkName: 'Arbitrum',
      fee: '0.001',
      held,
      shortfall,
    });
    expect(result.current.need).toMatchObject({
      token: mockEth,
      networkId: 'evm--42161',
      accountId: 'account-a',
      walletId: 'wallet-a',
      indexedAccountId: 'indexed-a',
      amount: shortfall,
      held,
      priceUsd: '3000',
    });
  },
);

it('never counts a sponsored fee as short', async () => {
  const { result } = renderHook(() =>
    useEarnFeeShortfall({ ...payer, isSponsored: true }),
  );
  await waitFor(() => expect(result.current.feeShortfall).toBeDefined());
  expect(result.current.isFeeShort).toBe(false);
  expect(result.current.need?.amount).toBe('0');
});

it('counts the native amount the action spends', async () => {
  mockDetails.mockResolvedValue(balance('1'));
  const { result } = renderHook(() =>
    useEarnFeeShortfall({ ...payer, reservedNativeAmount: '1' }),
  );
  await waitFor(() => expect(result.current.isFeeShort).toBe(true));
  expect(result.current.feeShortfall?.shortfall).toBe('0.001');
});

it.each([
  ['another payer', () => ({ ...payer, feePayerAddress: '0xdef' })],
  ['a UTXO network', () => ({ ...payer, networkId: 'btc--0' })],
  ['no fee', () => ({ ...payer, feeFiatValue: '0' })],
])('reads nothing or tells nothing for %s', async (_, params) => {
  const { result } = renderHook(() => useEarnFeeShortfall(params()));
  await act(async () => {});
  expect(result.current.feeShortfall).toBeUndefined();
  expect(result.current.isFeeShort).toBe(false);
});

it('reads one balance at a time, and keeps the last one when a read fails', async () => {
  const { result } = renderHook(() => useEarnFeeShortfall(payer));
  await waitFor(() => expect(result.current.isFeeShort).toBe(true));
  let fail: ((error: Error) => void) | undefined;
  mockDetails.mockReturnValue(
    new Promise<ReturnType<typeof balance>>((_done, reject) => {
      fail = reject;
    }),
  );
  act(() => result.current.refresh());
  await waitFor(() => expect(mockDetails).toHaveBeenCalledTimes(2));
  // A refresh while that read runs takes its answer
  act(() => result.current.refresh());
  await act(async () => {});
  expect(mockDetails).toHaveBeenCalledTimes(2);
  await act(async () => fail?.(new OneKeyLocalError('offline')));
  // A moment's error never reads as enough to pay the fee
  expect(result.current.isFeeShort).toBe(true);
});

it('keeps the last balance while it reads again', async () => {
  const { result } = renderHook(() => useEarnFeeShortfall(payer));
  await waitFor(() => expect(result.current.isFeeShort).toBe(true));
  let resolve: ((rows: ReturnType<typeof balance>) => void) | undefined;
  mockDetails.mockReturnValue(
    new Promise<ReturnType<typeof balance>>((done) => {
      resolve = done;
    }),
  );
  act(() => result.current.refresh());
  await waitFor(() => expect(mockDetails).toHaveBeenCalledTimes(2));
  expect(result.current.isFeeShort).toBe(true);
  await act(async () => resolve?.(balance('0.01')));
  expect(result.current.isFeeShort).toBe(false);
});
