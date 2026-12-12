/** @jest-environment jsdom */
import { act, renderHook, waitFor } from '@testing-library/react';

import { useRenaissUsdtBalance, useRenaissWallet } from './useRenaissWallet';

let mockNetwork = 'testnet';
const evm = { id: 'evm-account', impl: 'evm', address: `0x${'1'.repeat(40)}` };
const aggregate = { id: 'all', impl: 'all', address: 'AllNetworkMockAddress' };
let mockHome = { ready: true, account: evm, indexedAccount: { id: 'index-a' } };
const mockResolve = jest.fn(async (_query: unknown) => evm);
const mockRpc = jest.fn<Promise<unknown[]>, [unknown]>();
const mockTxConfirm = jest.fn();
const mockMessageConfirm = jest.fn();
jest.mock('./renaissNetwork', () => ({
  networks: {
    testnet: {
      chainId: 97,
      usdt: '0x3d2745c844cee4a62b66df18b5fd93781c26958b',
    },
    mainnet: {
      chainId: 56,
      usdt: '0x55d398326f99059ff775485246999027b3197955',
    },
  },
  permit2: '0x000000000022d473030f116ddee9f6b43ac78ba3',
  useRenaissNetwork: () => mockNetwork,
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({ activeAccount: mockHome }),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceDApp: { proxyRPCCall: (query: unknown) => mockRpc(query) },
    serviceNetwork: { getGlobalDeriveTypeOfNetwork: async () => 'default' },
    serviceAccount: {
      getNetworkAccount: (query: unknown) => mockResolve(query),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useSignatureConfirm', () => ({
  useSignatureConfirm: () => ({
    navigationToMessageConfirmAsync: mockMessageConfirm,
    navigationToTxConfirm: mockTxConfirm,
  }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocusedWhenEnabled: () => true,
}));
jest.mock('@onekeyhq/components', () => ({
  getCurrentVisibilityState: () => true,
  onVisibilityStateChange: () => () => {},
  useNetInfo: () => ({ isRawInternetReachable: true }),
  useDeferredPromise: jest.requireActual<
    typeof import('@onekeyhq/components/src/hooks/useDeferredPromise')
  >('../../../../../../components/src/hooks/useDeferredPromise')
    .useDeferredPromise,
}));

it('uses the home EVM address directly, resolves an indexed account on the selected chain and invalidates stale signing callbacks', async () => {
  const { result, rerender } = renderHook(() => useRenaissWallet());
  expect(result.current.owner).toBe(evm.address);
  expect(mockResolve).not.toHaveBeenCalled();
  const priorCheck = result.current.check;
  mockHome = {
    ready: true,
    account: aggregate,
    indexedAccount: { id: 'index-b' },
  };
  mockNetwork = 'mainnet';
  const second = {
    ...evm,
    id: 'another-account',
    address: `0x${'2'.repeat(40)}`,
  };
  mockResolve.mockResolvedValueOnce(second);
  rerender();
  expect(result.current.owner).toBe('');
  expect(priorCheck).toThrow();
  await waitFor(() => expect(result.current.owner).toBe(second.address));
  expect(mockResolve).toHaveBeenCalledWith({
    accountId: undefined,
    indexedAccountId: 'index-b',
    networkId: 'evm--56',
    deriveType: 'default',
  });
  expect(result.current.check).not.toThrow();
});

it('uses wallet confirmation for Permit2 and requests a separate approval only for insufficient allowance', async () => {
  mockHome = { ready: true, account: evm, indexedAccount: { id: 'index-a' } };
  mockNetwork = 'testnet';
  const { result } = renderHook(() => useRenaissWallet());
  mockRpc.mockResolvedValueOnce([
    `0x${(10n ** 18n).toString(16).padStart(64, '0')}`,
  ]);
  await expect(result.current.approve('1000000000000000000')).resolves.toBe(
    false,
  );
  expect(mockTxConfirm).not.toHaveBeenCalled();

  mockRpc.mockResolvedValueOnce([`0x${'0'.repeat(64)}`]);
  mockTxConfirm.mockImplementationOnce(
    async ({ onCancel }: { onCancel: () => void }) => onCancel(),
  );
  await expect(result.current.approve('1000000000000000000')).rejects.toThrow(
    '已取消 USDT 授权',
  );
  expect(mockTxConfirm).toHaveBeenCalledWith(
    expect.objectContaining({
      approvesInfo: [expect.objectContaining({ amount: '1', isMax: false })],
    }),
  );
  expect(mockMessageConfirm).not.toHaveBeenCalled();

  mockMessageConfirm.mockRejectedValueOnce(new Error('User rejected'));
  await expect(
    result.current.sign({
      domain: {
        name: 'Permit2',
        chainId: 97,
        verifyingContract: '0x000000000022d473030f116ddee9f6b43ac78ba3',
      },
      types: {},
      primaryType: 'PermitWitnessTransferFrom',
      message: {},
    }),
  ).rejects.toThrow('User rejected');
  expect(mockMessageConfirm).toHaveBeenCalledWith(
    expect.objectContaining({ accountId: evm.id, networkId: 'evm--97' }),
  );
});

it('keeps the current USDT balance during refresh and hides it when the wallet scope changes', async () => {
  const raw = (n: bigint) => [`0x${n.toString(16).padStart(64, '0')}`];
  mockRpc.mockResolvedValueOnce(raw(125n * 10n ** 17n));
  const { result, rerender } = renderHook(
    ({ network, owner }: { network: 'mainnet' | 'testnet'; owner: string }) =>
      useRenaissUsdtBalance(network, owner),
    { initialProps: { network: 'testnet', owner: evm.address } },
  );
  await waitFor(() => expect(result.current.balance).toBe('12.5'));
  expect(mockRpc).toHaveBeenLastCalledWith(
    expect.objectContaining({
      networkId: 'evm--97',
      request: expect.objectContaining({
        params: [
          {
            to: '0x3d2745c844cee4a62b66df18b5fd93781c26958b',
            data: `0x70a08231${evm.address.slice(2).padStart(64, '0')}`,
          },
          'latest',
        ],
      }),
    }),
  );
  let resolveRefresh!: (value: string[]) => void;
  mockRpc.mockImplementationOnce(
    () =>
      new Promise<string[]>((resolve) => {
        resolveRefresh = resolve;
      }),
  );
  act(() => {
    void result.current.refresh();
  });
  await waitFor(() => expect(resolveRefresh).toBeDefined());
  expect(result.current.balance).toBe('12.5');
  await act(async () => resolveRefresh(raw(0n)));
  await waitFor(() => expect(result.current.balance).toBe('0'));

  const second = `0x${'2'.repeat(40)}`;
  mockRpc.mockResolvedValueOnce(raw(0n));
  rerender({ network: 'mainnet', owner: second });
  expect(result.current.balance).toBeUndefined();
  await waitFor(() => expect(result.current.balance).toBe('0'));
  expect(mockRpc).toHaveBeenLastCalledWith(
    expect.objectContaining({
      networkId: 'evm--56',
      request: expect.objectContaining({
        params: [
          {
            to: '0x55d398326f99059ff775485246999027b3197955',
            data: `0x70a08231${second.slice(2).padStart(64, '0')}`,
          },
          'latest',
        ],
      }),
    }),
  );
  rerender({ network: 'mainnet', owner: '' });
  expect(result.current.balance).toBeUndefined();
});

it('reads mainnet USDT with the home testnet EVM address across the native bridge', async () => {
  const home = { ...evm, addressDetail: { networkId: 'evm--97' } };
  mockHome = { ready: true, account: home, indexedAccount: { id: 'index-a' } };
  mockNetwork = 'mainnet';
  const balance = `0x${(25n * 10n ** 18n).toString(16).padStart(64, '0')}`;
  mockRpc.mockResolvedValueOnce([{ jsonrpc: '2.0', id: 1, result: balance }]);
  const { result } = renderHook(() => {
    const wallet = useRenaissWallet();
    return useRenaissUsdtBalance(wallet.network, wallet.owner);
  });
  await waitFor(() => expect(result.current.balance).toBe('25'));
  expect(mockRpc).toHaveBeenLastCalledWith(
    expect.objectContaining({
      networkId: 'evm--56',
      skipParseResponse: true,
      request: expect.objectContaining({
        params: [
          {
            to: '0x55d398326f99059ff775485246999027b3197955',
            data: `0x70a08231${evm.address.slice(2).padStart(64, '0')}`,
          },
          'latest',
        ],
      }),
    }),
  );
  mockRpc.mockResolvedValueOnce([
    { jsonrpc: '2.0', id: 1, error: { code: -32_000 } },
  ]);
  await act(() => result.current.refresh());
  expect(result.current.balance).toBeUndefined();
});
