import { HardwareErrorCode } from '@onekeyfe/hd-shared';

import type {
  IEncodedTx,
  ISignedTxPro,
  IUnsignedTxPro,
} from '@onekeyhq/core/src/types';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { EOneKeyErrorClassNames } from '@onekeyhq/shared/src/errors/types/errorTypes';
import type { IFeesInfoUnit } from '@onekeyhq/shared/types/fee';
import { ESendPreCheckTimingEnum } from '@onekeyhq/shared/types/send';

import {
  getSafeTwapErrorToastTitle,
  isTwapUserCancelledError,
  sendTwapDirectTransaction,
} from './twapDirectSendTx';

const mockPrepareSendConfirmUnsignedTx = jest.fn<
  Promise<IUnsignedTxPro>,
  [Record<string, unknown>]
>();
const mockUpdateUnsignedTx = jest.fn<
  Promise<IUnsignedTxPro>,
  [Record<string, unknown>]
>();
const mockPrecheckUnsignedTxs = jest.fn<
  Promise<void>,
  [Record<string, unknown>]
>();
const mockSignAndSendTransaction = jest.fn<
  Promise<ISignedTxPro>,
  [Record<string, unknown>]
>();
const mockBuildDecodedTx = jest.fn<
  Promise<Record<string, unknown>>,
  [Record<string, unknown>]
>();
const mockBuildEstimateFeeParams = jest.fn<
  Promise<Record<string, unknown>>,
  [Record<string, unknown>]
>();
const mockEstimateFee = jest.fn<
  Promise<IFeesInfoUnit>,
  [Record<string, unknown>]
>();
const mockVerifyTransaction = jest.fn<
  Promise<void>,
  [Record<string, unknown>]
>();
const mockAssertTwapDirectTxAllowed = jest.fn<
  Promise<void>,
  [Record<string, unknown>]
>();
const mockSaveSendConfirmHistoryTxs = jest.fn<
  Promise<void>,
  [Record<string, unknown>]
>();

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSend: {
      prepareSendConfirmUnsignedTx: (params: Record<string, unknown>) =>
        mockPrepareSendConfirmUnsignedTx(params),
      updateUnsignedTx: (params: Record<string, unknown>) =>
        mockUpdateUnsignedTx(params),
      precheckUnsignedTxs: (params: Record<string, unknown>) =>
        mockPrecheckUnsignedTxs(params),
      signAndSendTransaction: (params: Record<string, unknown>) =>
        mockSignAndSendTransaction(params),
      buildDecodedTx: (params: Record<string, unknown>) =>
        mockBuildDecodedTx(params),
    },
    serviceGas: {
      buildEstimateFeeParams: (params: Record<string, unknown>) =>
        mockBuildEstimateFeeParams(params),
      estimateFee: (params: Record<string, unknown>) => mockEstimateFee(params),
    },
    serviceTransaction: {
      verifyTransaction: (params: Record<string, unknown>) =>
        mockVerifyTransaction(params),
    },
    serviceHistory: {
      saveSendConfirmHistoryTxs: (params: Record<string, unknown>) =>
        mockSaveSendConfirmHistoryTxs(params),
    },
    serviceSwap: {
      assertTwapDirectTxAllowed: (params: Record<string, unknown>) =>
        mockAssertTwapDirectTxAllowed(params),
    },
  },
}));

describe('twapDirectSendTx', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('signs, broadcasts, and persists history directly without navigating to TxConfirm modal', async () => {
    const encodedTx: IEncodedTx = {
      from: '0x99f2c780ff000000000000000000000000000001',
      to: '0xfdaFc9d1902f4e0b84f65F49f244b32b31013b74',
      data: '0x1234',
      value: '0',
    };
    const baseUnsignedTx: IUnsignedTxPro = {
      encodedTx,
      nonce: 42,
      txSize: 180,
    };
    const updatedUnsignedTx: IUnsignedTxPro = {
      ...baseUnsignedTx,
      nonce: 42,
    };

    mockPrepareSendConfirmUnsignedTx.mockResolvedValue(baseUnsignedTx);
    mockBuildEstimateFeeParams.mockResolvedValue({ encodedTx });
    mockEstimateFee.mockResolvedValue({
      common: {
        feeDecimals: 9,
        feeSymbol: 'Gwei',
        nativeDecimals: 18,
        nativeSymbol: 'ETH',
        nativeTokenPrice: 2000,
      },
      gasEIP1559: [
        {
          baseFeePerGas: '1',
          maxFeePerGas: '2',
          maxPriorityFeePerGas: '0.5',
          gasLimit: '120000',
          gasLimitForDisplay: '120000',
        },
        {
          baseFeePerGas: '1',
          maxFeePerGas: '3',
          maxPriorityFeePerGas: '1',
          gasLimit: '120000',
          gasLimitForDisplay: '120000',
        },
        {
          baseFeePerGas: '1',
          maxFeePerGas: '5',
          maxPriorityFeePerGas: '2',
          gasLimit: '120000',
          gasLimitForDisplay: '120000',
        },
      ],
    });
    mockUpdateUnsignedTx.mockResolvedValue(updatedUnsignedTx);
    mockPrecheckUnsignedTxs.mockResolvedValue();
    mockVerifyTransaction.mockResolvedValue();
    mockSignAndSendTransaction.mockResolvedValue({
      txid: '0xcreatedtxhash',
      rawTx: '0xraw',
      encodedTx,
    });
    mockBuildDecodedTx.mockResolvedValue({ txid: '0xcreatedtxhash' });
    mockSaveSendConfirmHistoryTxs.mockResolvedValue();

    const result = await sendTwapDirectTransaction({
      networkId: 'evm--1',
      accountId: 'hd-1--m/44/60/0/0/0',
      userAddress: '0x99f2c780ff000000000000000000000000000001',
      feePresetIndex: 2,
      prevNonce: 41,
      encodedTx,
    });

    expect(result).toEqual({
      txid: '0xcreatedtxhash',
      nonce: 42,
    });
    expect(mockPrepareSendConfirmUnsignedTx).toHaveBeenCalledWith(
      expect.objectContaining({
        networkId: 'evm--1',
        accountId: 'hd-1--m/44/60/0/0/0',
        prevNonce: 41,
        isInternalSwap: true,
        encodedTx,
      }),
    );
    expect(mockUpdateUnsignedTx).toHaveBeenCalledWith(
      expect.objectContaining({
        feeInfo: expect.objectContaining({
          gasEIP1559: expect.objectContaining({ maxFeePerGas: '5' }),
        }),
      }),
    );
    expect(mockPrecheckUnsignedTxs).toHaveBeenCalledWith(
      expect.objectContaining({
        precheckTiming: ESendPreCheckTimingEnum.Confirm,
      }),
    );
    expect(mockVerifyTransaction).toHaveBeenCalledTimes(1);
    expect(mockSignAndSendTransaction).toHaveBeenCalledWith(
      expect.objectContaining({
        networkId: 'evm--1',
        accountId: 'hd-1--m/44/60/0/0/0',
        unsignedTx: updatedUnsignedTx,
        signOnly: false,
      }),
    );
    expect(mockSaveSendConfirmHistoryTxs).toHaveBeenCalledTimes(1);
  });

  it('classifies password prompt and hardware cancellations accurately', () => {
    expect(
      isTwapUserCancelledError({
        name: EOneKeyErrorClassNames.PasswordPromptDialogCancel,
      }),
    ).toBe(true);
    expect(
      isTwapUserCancelledError({
        code: HardwareErrorCode.ActionCancelled,
      }),
    ).toBe(true);
    expect(isTwapUserCancelledError({ code: 4001 })).toBe(true);
    expect(isTwapUserCancelledError(new Error('execution reverted'))).toBe(
      false,
    );
  });

  it('sanitizes raw non-OneKeyError RPC messages for error toasts', () => {
    expect(
      getSafeTwapErrorToastTitle(
        new OneKeyLocalError('TWAP approval rejected: unexpected spender'),
        'Failed',
      ),
    ).toBe('TWAP approval rejected: unexpected spender');
    expect(
      getSafeTwapErrorToastTitle(
        new Error('https://rpc.secret/?key=abc reverted for 0x99f2...'),
        'Failed',
      ),
    ).toBe('Failed');
  });
});
