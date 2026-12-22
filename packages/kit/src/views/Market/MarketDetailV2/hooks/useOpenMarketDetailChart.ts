export interface IOpenMarketDetailChartToken {
  isNative: boolean;
  marketTokenCategory: string | undefined;
  networkId: string;
  symbol: string;
  tokenAddress: string;
}

const openMarketDetailChart = (_token: IOpenMarketDetailChartToken) => {};

// iOS and Android only.
export function useOpenMarketDetailChart() {
  return openMarketDetailChart;
}
