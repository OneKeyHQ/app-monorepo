/** @jest-environment jsdom */
import { renderHook, waitFor } from '@testing-library/react';

import { EDecodedTxActionType } from '@onekeyhq/shared/types/tx';

const mockGetVaultSettings = jest.fn<Promise<unknown>, unknown[]>();
const mockGetNetwork = jest.fn<Promise<unknown>, unknown[]>();
const mockUpdateNativeTokenTransferAmount = jest.fn();
const mockUpdateNativeTokenTransferAmountToUpdate = jest.fn();
const mockUpdateSendTxStatus = jest.fn();
const mockUpdateTokenTransferAmount = jest.fn();

const mockAtomsState = {
  nativeTokenInfo: {
    balance: '19.799097',
    isLoading: false,
  },
  sendSelectedFeeInfo: {
    totalNative: '0.165457',
  },
  decodedTxsState: {
    isBuildingDecodedTxs: false,
    decodedTxs: [
      {
        nativeAmount: '19.63364',
        isFeeOnly: false,
        actions: [
          {
            type: EDecodedTxActionType.ASSET_TRANSFER,
            assetTransfer: {
              from: 'addr-from',
              to: 'addr-to',
              sends: [
                {
                  from: 'addr-from',
                  to: 'addr-to',
                  isNative: true,
                  tokenIdOnNetwork: '',
                  amount: '19.63364',
                  symbol: 'ADA',
                },
              ],
              receives: [],
            },
          },
        ],
      },
    ],
  },
  payWithTokenInfo: {
    address: '',
  },
  gasAccountUiState: {
    selectedPayer: 'wallet',
    gasAccountQuote: undefined,
  },
  // No max sweep here: that path is covered in the maxSweep test file.
  unsignedTxs: [],
};

jest.mock('@onekeyhq/kit/src/states/jotai/contexts/signatureConfirm', () => ({
  useDecodedTxsAtom: () => [mockAtomsState.decodedTxsState],
  useGasAccountUiStateAtom: () => [mockAtomsState.gasAccountUiState],
  useNativeTokenInfoAtom: () => [mockAtomsState.nativeTokenInfo],
  usePayWithTokenInfoAtom: () => [mockAtomsState.payWithTokenInfo],
  useSendSelectedFeeInfoAtom: () => [mockAtomsState.sendSelectedFeeInfo],
  useUnsignedTxsAtom: () => [mockAtomsState.unsignedTxs],
  useSignatureConfirmActions: () => ({
    current: {
      updateNativeTokenTransferAmount: mockUpdateNativeTokenTransferAmount,
      updateNativeTokenTransferAmountToUpdate:
        mockUpdateNativeTokenTransferAmountToUpdate,
      updateSendTxStatus: mockUpdateSendTxStatus,
      updateTokenTransferAmount: mockUpdateTokenTransferAmount,
    },
  }),
}));

jest.mock('../../../hooks/usePromiseResult', () => {
  const React = require('react') as typeof import('react');
  return {
    usePromiseResult: (
      method: () => Promise<unknown>,
      deps: unknown[] = [],
    ) => {
      React.useEffect(() => {
        void method();
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, deps);
      return { result: undefined, isLoading: false, run: method };
    },
  };
});

jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceNetwork: {
      getVaultSettings: (...args: unknown[]) => mockGetVaultSettings(...args),
      getNetwork: (...args: unknown[]) => mockGetNetwork(...args),
    },
  },
}));

// Import after mocks are registered.
// eslint-disable-next-line import/first
import { usePreCheckTokenBalance } from './usePreCheckTokenBalance';

describe('usePreCheckTokenBalance', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetNetwork.mockResolvedValue({
      decimals: 6,
      feeMeta: { decimals: 6 },
    });
  });

  it('does not double-deduct fee on pure ADA MAX when maxSendCanNotSentFullAmount is true', async () => {
    mockGetVaultSettings.mockResolvedValue({
      maxSendCanNotSentFullAmount: true,
      ignoreUpdateNativeAmount: false,
      payWithTokenEnabled: false,
    });

    renderHook(() =>
      usePreCheckTokenBalance({
        accountId: 'account',
        networkId: 'ada--0',
        transferPayload: {
          amountToSend: '19.799097',
          isMaxSend: true,
          isNFT: false,
          originalRecipient: 'addr-to',
        },
      }),
    );

    await waitFor(() => {
      expect(mockUpdateNativeTokenTransferAmountToUpdate).toHaveBeenCalledWith({
        isMaxSend: false,
        amountToUpdate: '19.63364',
      });
    });
    expect(mockUpdateNativeTokenTransferAmount).toHaveBeenCalledWith(
      '19.63364',
    );
  });

  it('still deducts fee on native MAX when maxSendCanNotSentFullAmount is false', async () => {
    mockGetVaultSettings.mockResolvedValue({
      maxSendCanNotSentFullAmount: false,
      ignoreUpdateNativeAmount: false,
      payWithTokenEnabled: false,
    });

    renderHook(() =>
      usePreCheckTokenBalance({
        accountId: 'account',
        networkId: 'evm--1',
        transferPayload: {
          amountToSend: '19.799097',
          isMaxSend: true,
          isNFT: false,
          originalRecipient: 'addr-to',
        },
      }),
    );

    await waitFor(() => {
      expect(mockUpdateNativeTokenTransferAmountToUpdate).toHaveBeenCalledWith({
        isMaxSend: true,
        amountToUpdate: '19.63364',
      });
    });
  });
});
