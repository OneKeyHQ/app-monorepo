/** @jest-environment jsdom */

import { renderHook } from '@testing-library/react';

import { useVerifiedExternalWalletOwner } from '@onekeyhq/kit/src/views/Earn/hooks/useVerifiedExternalWalletOwner';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EManagePositionType } from '@onekeyhq/shared/types/staking';

import { useManagePage } from './useManagePage';

let mockToken = 'owner-a';
let mockRevision = '1';
let mockReady = true;
let mockError = false;
let mockResult: unknown;
let mockLoader: (() => Promise<unknown>) | undefined;
const mockAccountAddress = jest.fn(async () => '0xaaa');
const mockEarnAccount = jest.fn(async () => ({
  accountId: 'external--wc--test--0',
  accountAddress: '0xaaa',
}));
const mockBorrowPage = jest.fn(async () => ({
  supply: {
    data: {
      balance: '1',
      token: { info: { address: '0xtoken', isNative: false }, price: '1' },
    },
  },
}));
const mockRun = jest.fn(async () => undefined);
const mockRetryOwner = jest.fn(async () => true);

jest.mock('react-intl', () => ({ useIntl: () => ({ locale: 'en' }) }));
jest.mock('@onekeyhq/kit/src/components/Currency', () => ({
  useCurrency: () => ({ id: 'usd' }),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false },
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: (load: () => Promise<unknown>) => {
    mockLoader = load;
    return { result: mockResult, isLoading: false, run: mockRun };
  },
}));
jest.mock(
  '@onekeyhq/kit/src/views/Earn/hooks/useVerifiedExternalWalletOwner',
  () => ({
    useVerifiedExternalWalletOwner: () => {
      const token = mockToken;
      const revision = mockRevision;
      return {
        ownerToken: token,
        validationRevision: revision,
        isReady: mockReady,
        hasError: mockError,
        isCurrent: () =>
          mockReady && mockToken === token && mockRevision === revision,
        verifyCurrent: async () =>
          mockReady && mockToken === token && mockRevision === revision,
        retry: mockRetryOwner,
      };
    },
  }),
);
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAccount: {
      getAccountAddressForApi: (...args: []) => mockAccountAddress(...args),
    },
    serviceStaking: {
      getEarnAccount: (...args: []) => mockEarnAccount(...args),
      getBorrowManagePage: (...args: []) => mockBorrowPage(...args),
    },
  },
}));
jest.mock('../../../utils/utils', () => ({
  buildLocalTxStatusSyncId: () => 'tag',
}));

const params = {
  accountId: 'external--wc--test--0',
  indexedAccountId: undefined,
  networkId: 'evm--1',
  symbol: 'USDC' as const,
  provider: 'aave',
  vault: undefined,
  type: EManagePositionType.Supply,
  marketAddress: 'market',
  reserveAddress: 'reserve',
};

const useExternalManagePage = () => {
  const externalOwner = useVerifiedExternalWalletOwner(params.accountId);
  return useManagePage({ ...params, externalOwner });
};

beforeEach(() => {
  platformEnv.isNative = false;
  mockToken = 'owner-a';
  mockRevision = '1';
  mockReady = true;
  mockError = false;
  mockResult = undefined;
  mockLoader = undefined;
  mockAccountAddress.mockReset().mockResolvedValue('0xaaa');
  mockEarnAccount.mockClear();
  mockBorrowPage.mockClear();
  mockRun.mockClear();
  mockRetryOwner.mockClear();
});

it('hides the previous address and balance when the external owner changes under the same account ID', async () => {
  const view = renderHook(useExternalManagePage);
  mockResult = await mockLoader?.();
  view.rerender();
  expect(view.result.current.earnAccount?.accountAddress).toBe('0xaaa');
  expect(view.result.current.tokenInfo?.balanceParsed).toBe('1');
  expect(view.result.current.tokenInfo?.balanceVerified).toBe(true);
  expect(mockBorrowPage).toHaveBeenCalledWith(
    expect.objectContaining({ expectedAccountAddress: '0xaaa' }),
  );
  mockToken = 'owner-b';
  mockRevision = '2';
  view.rerender();
  expect(view.result.current.earnAccount).toBeUndefined();
  expect(view.result.current.tokenInfo).toBeUndefined();
  expect(view.result.current.isStaleData).toBe(true);
  expect(view.result.current.depositDisabled).toBe(true);
  expect(view.result.current.withdrawDisabled).toBe(true);
});

it('does not show data for an address that no longer matches the account', async () => {
  mockAccountAddress.mockResolvedValue('0xbbb');
  const view = renderHook(useExternalManagePage);
  mockResult = await mockLoader?.();
  view.rerender();
  expect(view.result.current.earnAccount).toBeUndefined();
  expect(view.result.current.tokenInfo).toBeUndefined();
  expect(mockBorrowPage).not.toHaveBeenCalled();
  expect(view.result.current.ownerError).toBe(true);
  expect(view.result.current.depositDisabled).toBe(true);
  await view.result.current.retryOwner();
  expect(mockRetryOwner).toHaveBeenCalledTimes(1);
  mockAccountAddress.mockResolvedValue('0xaaa');
  mockResult = await mockLoader?.();
  view.rerender();
  expect(view.result.current.ownerError).toBe(false);
  expect(view.result.current.tokenInfo?.balanceVerified).toBe(true);
});

it.each([
  ['Solana', 'sol--101', 'SOL', 'everstake'],
  ['Bitcoin', 'btc--0', 'BTC', 'babylon'],
] as const)(
  'reads a %s vault an EVM external wallet has no address on as no address, not a wallet error',
  async (_name, networkId, symbol, provider) => {
    mockEarnAccount.mockResolvedValueOnce({
      accountId: params.accountId,
      accountAddress: '',
    });
    const view = renderHook(() => {
      const externalOwner = useVerifiedExternalWalletOwner(params.accountId);
      return useManagePage({
        ...params,
        networkId,
        symbol,
        provider,
        type: EManagePositionType.Staking,
        marketAddress: undefined,
        reserveAddress: undefined,
        externalOwner,
      });
    });
    mockResult = await mockLoader?.();
    view.rerender();
    // The page then shows its no-address warning, as for any wallet
    expect(view.result.current.earnAccount).toBeUndefined();
    expect(view.result.current.ownerError).toBe(false);
    expect(view.result.current.loadFailed).toBe(false);
    expect(view.result.current.isLoading).toBe(false);
    expect(mockAccountAddress).not.toHaveBeenCalled();
    expect(mockBorrowPage).not.toHaveBeenCalled();
  },
);

it('checks a supplied external owner on native too', async () => {
  platformEnv.isNative = true;
  mockAccountAddress.mockResolvedValue('0xbbb');
  const view = renderHook(useExternalManagePage);
  mockResult = await mockLoader?.();
  view.rerender();
  expect(view.result.current.earnAccount).toBeUndefined();
  expect(mockBorrowPage).not.toHaveBeenCalled();
  expect(view.result.current.ownerError).toBe(true);
});

it('does not request account data while owner verification is unavailable', async () => {
  mockReady = false;
  mockError = true;
  const view = renderHook(useExternalManagePage);
  mockResult = await mockLoader?.();
  view.rerender();
  expect(view.result.current.earnAccount).toBeUndefined();
  expect(mockEarnAccount).not.toHaveBeenCalled();
  expect(view.result.current.depositDisabled).toBe(true);
  expect(view.result.current.withdrawDisabled).toBe(true);
  expect(view.result.current.ownerError).toBe(true);
});

it('does not publish a delayed account result after the owner changes away and back', async () => {
  const pending =
    Promise.withResolvers<Awaited<ReturnType<typeof mockEarnAccount>>>();
  mockEarnAccount.mockReturnValueOnce(pending.promise);
  const view = renderHook(useExternalManagePage);
  const request = mockLoader?.();
  await Promise.resolve();
  mockToken = 'owner-b';
  mockRevision = '2';
  view.rerender();
  mockToken = 'owner-a';
  mockRevision = '3';
  view.rerender();
  pending.resolve({ accountId: params.accountId, accountAddress: '0xaaa' });
  mockResult = await request;
  view.rerender();
  expect(view.result.current.earnAccount).toBeUndefined();
  expect(view.result.current.tokenInfo).toBeUndefined();
  expect(view.result.current.isStaleData).toBe(true);
});
