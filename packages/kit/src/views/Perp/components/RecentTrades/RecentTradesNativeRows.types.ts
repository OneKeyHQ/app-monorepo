import type { IRecentTrade } from '@onekeyhq/shared/types/hyperliquid/sdk';

export type IRecentTradesNativeRowsProps = {
  trades: IRecentTrade[];
  priceDecimals: number;
  szDecimals?: number;
};
