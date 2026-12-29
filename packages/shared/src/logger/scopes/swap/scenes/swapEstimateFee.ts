import { getSwapErrorMessage } from '@onekeyhq/shared/src/utils/sensitiveErrorMessageUtils';
import type { ESwapSource } from '@onekeyhq/shared/types/swap/types';

import { BaseScene } from '../../../base/baseScene';
import { LogToLocal, LogToServer } from '../../../base/decorators';

export enum ESwapEventAPIStatus {
  SUCCESS = 'success',
  FAIL = 'fail',
  PARTIAL_SUCCESS = 'partial_success',
}

export class SwapEstimateFeeScene extends BaseScene {
  @LogToServer({ level: 'info' })
  @LogToLocal({ level: 'info' })
  public swapEstimateFee({
    reviewSessionId,
    quoteId,
    swapSource,
    swapType,
    slippage,
    router,
    fromNetworkId,
    toNetworkId,
    fromTokenSymbol,
    toTokenSymbol,
    fromTokenAmount,
    toTokenAmount,
    provider,
    providerName,
    status,
    message,
    orderId,
    networkId,
    accountId,
    encodedTx,
    isBatch,
  }: {
    reviewSessionId?: string;
    quoteId?: string;
    // Entry that opened the trade, from the review analytics context.
    swapSource?: ESwapSource;
    orderId: string;
    status: ESwapEventAPIStatus;
    message?: string;
    swapType: string;
    slippage: string;
    router?: string;
    provider: string;
    providerName: string;
    fromNetworkId: string;
    toNetworkId: string;
    fromTokenSymbol: string;
    toTokenSymbol: string;
    fromTokenAmount: string;
    toTokenAmount: string;
    networkId: string;
    accountId: string;
    encodedTx: string;
    isBatch?: boolean;
  }) {
    void accountId;
    void encodedTx;
    return {
      reviewSessionId,
      quoteId,
      swapSource,
      status,
      orderId,
      message: message === undefined ? undefined : getSwapErrorMessage(message),
      swapType,
      slippage,
      ...(isBatch ? {} : { router, fromTokenAmount, toTokenAmount }),
      fromNetworkId,
      toNetworkId,
      fromTokenSymbol,
      toTokenSymbol,
      provider,
      providerName,
      networkId,
      isBatch,
    };
  }
}
