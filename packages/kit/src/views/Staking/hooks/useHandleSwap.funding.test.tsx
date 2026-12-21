/** @jest-environment jsdom */
import { act, renderHook } from '@testing-library/react';

import { EModalRoutes } from '@onekeyhq/shared/src/routes/modal';
import { EModalSwapRoutes } from '@onekeyhq/shared/src/routes/swap';
import {
  ESwapSource,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';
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

it('opens same-chain SWAP with picked fromToken, target toToken, onSwapBroadcast, and onSwapModalClose', async () => {
  mockNetwork.mockResolvedValue({ logoURI: 'https://logo/bsc.png' });
  const onSwapBroadcast = jest.fn();
  const onSwapModalClose = jest.fn();
  const view = renderHook(() => useHandleSwap());
  await view.result.current.handleSwap({
    token: {
      name: 'Tether',
      symbol: 'USDT',
      address: '0x55d398326f99059ff775485246999027b3197955',
      decimals: 18,
      isNative: false,
    },
    networkId: 'evm--56',
    fromToken: {
      networkId: 'evm--56',
      contractAddress: '0xnative',
      symbol: 'BNB',
      name: 'BNB',
      decimals: 18,
      isNative: true,
    },
    onSwapBroadcast,
    onSwapModalClose,
  });
  expect(mockPushModal).toHaveBeenCalledWith(EModalRoutes.SwapModal, {
    screen: EModalSwapRoutes.SwapMainLand,
    params: expect.objectContaining({
      importNetworkId: 'evm--56',
      swapTabSwitchType: ESwapTabSwitchType.SWAP,
      swapSource: ESwapSource.EARN,
      onSwapBroadcast,
      onSwapModalClose,
      importFromToken: expect.objectContaining({
        networkId: 'evm--56',
        contractAddress: '',
        symbol: 'BNB',
        isNative: true,
        networkLogoURI: 'https://logo/bsc.png',
      }),
      importToToken: expect.objectContaining({
        networkId: 'evm--56',
        contractAddress: '0x55d398326f99059ff775485246999027b3197955',
        symbol: 'USDT',
        isNative: false,
        networkLogoURI: 'https://logo/bsc.png',
      }),
    }),
  });
  expect(
    mockPushModal.mock.calls[0]?.[1].params.closeModalAfterSwapBroadcast,
  ).toBeUndefined();
});

it('opens cross-chain BRIDGE when picked fromToken is on a different network', async () => {
  mockNetwork.mockImplementation(async (params: unknown) => {
    const net = (params as { networkId?: string })?.networkId;
    return { logoURI: `https://logo/${net}.png` };
  });
  const view = renderHook(() => useHandleSwap());
  await view.result.current.handleSwap({
    token,
    networkId: 'evm--1',
    fromToken: {
      networkId: 'evm--42161',
      contractAddress: '0xaf88d065e77c8cc2239327c5edb3a432268e5831',
      symbol: 'USDC',
      name: 'USD Coin',
      decimals: 6,
      isNative: false,
    },
  });
  expect(mockPushModal).toHaveBeenCalledWith(EModalRoutes.SwapModal, {
    screen: EModalSwapRoutes.SwapMainLand,
    params: expect.objectContaining({
      importNetworkId: 'evm--42161',
      swapTabSwitchType: ESwapTabSwitchType.BRIDGE,
      swapSource: ESwapSource.EARN,
      importFromToken: expect.objectContaining({
        networkId: 'evm--42161',
        contractAddress: '0xaf88d065e77c8cc2239327c5edb3a432268e5831',
        networkLogoURI: 'https://logo/evm--42161.png',
      }),
      importToToken: expect.objectContaining({
        networkId: 'evm--1',
        contractAddress: '0xtoken',
        networkLogoURI: 'https://logo/evm--1.png',
      }),
    }),
  });
});
