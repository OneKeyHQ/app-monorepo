import { isXmrSwapNetwork } from '@onekeyhq/shared/src/utils/swapXmrUtils';
import type { ESwapAnalyticsCategory } from '@onekeyhq/shared/types/swap/types';

import { BaseScene } from '../../../base/baseScene';
import { LogToLocal, LogToServer } from '../../../base/decorators';

import type { ESwapEventAPIStatus } from './swapEstimateFee';

export interface ISwapQuoteProvideResult {
  provider: string;
  providerName: string;
  toAmount?: string;
  errorMessage?: string;
}

export class SwapQuoteScene extends BaseScene {
  @LogToLocal({ level: 'warn' })
  public swapQuoteTimeout({
    elapsedMs,
    preparing,
    receivedCount,
    totalReceived,
  }: {
    elapsedMs: number;
    preparing: boolean;
    receivedCount: number;
    totalReceived: boolean;
  }) {
    if (preparing) {
      return { reason: 'startupTimeout', elapsedMs, phase: 'preparing' };
    }
    let phase = totalReceived ? 'awaitingProvider' : 'awaitingEvent';
    if (receivedCount > 0) phase = 'partial';
    return { reason: 'streamTimeout', elapsedMs, phase };
  }

  @LogToServer({ level: 'info' })
  @LogToLocal({ level: 'info' })
  public swapQuote({
    walletType,
    status,
    quoteType,
    message,
    slippageSetting,
    sourceChain,
    receivedChain,
    sourceTokenSymbol,
    receivedTokenSymbol,
    isAddReceiveAddress,
    isSmartMode,
    providerQuoteResult,
    fromAddress,
    toAddress,
    tradeSide,
    stockTokenSymbol,
    stockTokenAddress,
  }: {
    walletType: string;
    status: ESwapEventAPIStatus;
    message?: string;
    quoteType: ESwapAnalyticsCategory;
    providerQuoteResult: ISwapQuoteProvideResult[];
    slippageSetting?: 'auto' | 'custom';
    sourceChain: string;
    receivedChain: string;
    sourceTokenSymbol: string;
    receivedTokenSymbol: string;
    isAddReceiveAddress: boolean;
    isSmartMode: boolean;
    fromAddress: string;
    toAddress: string;
    tradeSide?: string;
    stockTokenSymbol?: string;
    stockTokenAddress?: string;
  }) {
    void fromAddress;
    void toAddress;
    const isXmrQuote =
      isXmrSwapNetwork(sourceChain) || isXmrSwapNetwork(receivedChain);
    return {
      walletType,
      status,
      // Provider error details can contain addresses or the quote URL.
      message: isXmrQuote ? undefined : message,
      quoteType,
      slippageSetting,
      sourceChain,
      receivedChain,
      sourceTokenSymbol,
      receivedTokenSymbol,
      isAddReceiveAddress,
      isSmartMode,
      providerQuoteResult: isXmrQuote
        ? providerQuoteResult.map(({ provider, providerName, toAmount }) => ({
            provider,
            providerName,
            toAmount,
          }))
        : providerQuoteResult,
      tradeSide,
      stockTokenSymbol,
      stockTokenAddress,
    };
  }
}
