/**
 * @jest-environment jsdom
 */
import { renderHook, waitFor } from '@testing-library/react-native';

import type { ITransferPayload } from '@onekeyhq/kit-bg/src/vaults/types';

import { usePreCheckTokenBalance } from './usePreCheckTokenBalance';

const mockUpdateUnsignedTx = jest.fn();
const mockLogError = jest.fn<void, [string]>();
const mockUpdateAmount = jest.fn<void, [unknown]>();
const sweepTx = {
  transfersInfo: [
    { from: 'a', to: 'b', amount: '0.001', maxSendUtxoKeys: ['11:0'] },
  ],
  encodedTx: { outputs: [{ address: 'b', value: '95000' }] },
};
let mockUnsignedTxs: object[] = [];

jest.mock('@onekeyhq/kit/src/states/jotai/contexts/signatureConfirm', () => {
  const actions = {
    current: {
      updateNativeTokenTransferAmount: jest.fn(),
      updateNativeTokenTransferAmountToUpdate: (params: unknown) =>
        mockUpdateAmount(params),
      updateSendTxStatus: jest.fn(),
      updateTokenTransferAmount: jest.fn(),
    },
  };
  // More than the sweep: a coin confirmed since the first build.
  const nativeTokenInfo = { isLoading: false, balance: '0.005' };
  const fee = {
    totalNative: '0.00001',
    feeInfos: [{ feeInfo: { feeUTXO: { feeRate: '1' } } }],
  };
  const decodedTxs = {
    isBuildingDecodedTxs: false,
    decodedTxs: [{ actions: [{}], nativeAmount: '0.00095' }],
  };
  return {
    useDecodedTxsAtom: () => [decodedTxs],
    useGasAccountUiStateAtom: () => [{}],
    useNativeTokenInfoAtom: () => [nativeTokenInfo],
    usePayWithTokenInfoAtom: () => [{}],
    useSendSelectedFeeInfoAtom: () => [fee],
    useUnsignedTxsAtom: () => [mockUnsignedTxs],
    useSignatureConfirmActions: () => actions,
  };
});
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    app: { error: { log: (message: string) => mockLogError(message) } },
  },
}));
jest.mock('@onekeyhq/shared/src/utils/txActionUtils', () => ({
  isSendNativeTokenAction: () => true,
}));
jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceNetwork: {
      getVaultSettings: async () => ({}),
      getNetwork: async () => ({ decimals: 8, feeMeta: {} }),
    },
    serviceSend: {
      updateUnsignedTx: (params: unknown) =>
        mockUpdateUnsignedTx(params) as unknown,
    },
  },
}));
jest.mock('../../../hooks/usePromiseResult', () => ({
  usePromiseResult: (run: () => Promise<void>, deps: unknown[]) => {
    const { useEffect } = jest.requireActual<typeof import('react')>('react');
    // oxlint-disable-next-line react-hooks/exhaustive-deps
    useEffect(() => void run(), deps);
  },
}));

const transferPayload = {
  isMaxSend: true,
  amountToSend: '0.001',
} as ITransferPayload;

describe('usePreCheckTokenBalance', () => {
  beforeEach(() => {
    mockUpdateAmount.mockClear();
    mockUpdateUnsignedTx.mockReset();
  });

  it('shows what a Max sweep pays with the selected fee, whatever the balance is now', async () => {
    mockUnsignedTxs = [sweepTx];
    mockUpdateUnsignedTx.mockResolvedValue({
      ...sweepTx,
      encodedTx: { outputs: [{ address: 'b', value: '99000' }] },
    });
    renderHook(() =>
      usePreCheckTokenBalance({
        accountId: 'account',
        networkId: 'bch--0',
        transferPayload,
      }),
    );
    await waitFor(() =>
      expect(mockUpdateAmount).toHaveBeenLastCalledWith({
        isMaxSend: true,
        amountToUpdate: '0.00099',
      }),
    );
    expect(mockUpdateUnsignedTx).toHaveBeenCalledWith(
      expect.objectContaining({
        unsignedTx: sweepTx,
        feeInfo: { feeUTXO: { feeRate: '1' } },
      }),
    );
  });

  it('logs a failed rebuild without the reason, which can name the address', async () => {
    mockUnsignedTxs = [sweepTx];
    mockUpdateUnsignedTx.mockRejectedValue(new Error('no coins for 1wallet'));
    renderHook(() =>
      usePreCheckTokenBalance({
        accountId: 'account',
        networkId: 'bch--0',
        transferPayload,
      }),
    );
    await waitFor(() => expect(mockUpdateAmount).toHaveBeenCalled());
    expect(mockLogError.mock.calls).toEqual([
      ['Max sweep amount rebuild failed (bch--0)'],
    ]);
  });

  it('leaves other Max sends to the balance', async () => {
    mockUnsignedTxs = [{ ...sweepTx, transfersInfo: [{ amount: '0.001' }] }];
    renderHook(() =>
      usePreCheckTokenBalance({
        accountId: 'account',
        networkId: 'bch--0',
        transferPayload,
      }),
    );
    await waitFor(() =>
      expect(mockUpdateAmount).toHaveBeenLastCalledWith({
        isMaxSend: false,
        amountToUpdate: '0.001',
      }),
    );
    expect(mockUpdateUnsignedTx).not.toHaveBeenCalled();
  });
});
