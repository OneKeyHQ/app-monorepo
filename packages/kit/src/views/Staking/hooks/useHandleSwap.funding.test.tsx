/** @jest-environment jsdom */
import { act, renderHook } from '@testing-library/react';

import type { IToken } from '@onekeyhq/shared/types/token';

import { useHandleSwap } from './useHandleSwap';

const mockNetwork = jest.fn<Promise<{ logoURI: string }>, unknown[]>();
const mockPushModal = jest.fn();

jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceNetwork: {
      getNetwork: (...args: unknown[]) => mockNetwork(...args),
    },
  },
}));
jest.mock('../../../hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ pushModal: mockPushModal }),
}));
jest.mock('../../../states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({ activeAccount: { wallet: { type: 'hd' } } }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useUserWalletProfile', () => ({
  useUserWalletProfile: () => ({ isSoftwareWalletOnlyUser: true }),
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: { wallet: { walletActions: { actionTrade: jest.fn() } } },
}));
jest.mock('@onekeyhq/shared/types/earn/earnProvider.constants', () => ({
  getImportFromToken: () => ({}),
}));

const token: IToken = {
  name: 'USD Coin',
  symbol: 'USDC',
  address: '0xtoken',
  decimals: 6,
  isNative: false,
};

beforeEach(() => {
  mockNetwork.mockReset();
  mockPushModal.mockReset();
});

it('does not open trade after the account changes during network resolution', async () => {
  const started = Promise.withResolvers<void>();
  const result = Promise.withResolvers<{ logoURI: string }>();
  mockNetwork.mockImplementation(() => {
    started.resolve();
    return result.promise;
  });
  let current = true;
  const view = renderHook(() => useHandleSwap());
  let request: Promise<void> | undefined;
  act(() => {
    request = view.result.current.handleSwap({
      token,
      networkId: 'evm--1',
      isCurrent: () => current,
      verifyCurrent: async () => true,
      importAccountKey: 'wallet-a|account-a|',
    });
  });
  await started.promise;
  current = false;
  result.resolve({ logoURI: '' });
  await request;
  expect(mockPushModal).not.toHaveBeenCalled();
});

it('binds the selected account when a current funding trade opens', async () => {
  mockNetwork.mockResolvedValue({ logoURI: '' });
  const view = renderHook(() => useHandleSwap());
  await view.result.current.handleSwap({
    token,
    networkId: 'evm--1',
    isCurrent: () => true,
    verifyCurrent: async () => true,
    importAccountKey: 'wallet-a|account-a|',
  });
  expect(mockPushModal).toHaveBeenCalledWith(
    expect.anything(),
    expect.objectContaining({
      params: expect.objectContaining({
        importAccountKey: 'wallet-a|account-a|',
      }),
    }),
  );
});
