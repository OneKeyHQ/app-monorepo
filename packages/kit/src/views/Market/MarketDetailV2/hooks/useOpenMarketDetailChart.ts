export interface IOpenMarketDetailChartToken {
  isNative: boolean;
  // The detail page is already open and only changes its token.
  isPageReused: boolean;
  marketTokenCategory: string | undefined;
  networkId: string;
  // When the tap was handled.
  openedAt: number;
  symbol: string;
  tokenAddress: string;
}

const openMarketDetailChart = (_token: IOpenMarketDetailChartToken) => {};

// iOS and Android only.
export function useOpenMarketDetailChart() {
  return openMarketDetailChart;
}
