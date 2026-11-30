import { usePortfolioData } from '../components/InformationTabs/components/Portfolio/hooks/usePortfolioData';
import { useNetworkAccount } from '../components/InformationTabs/hooks/useNetworkAccount';

import { useStockPortfolioData } from './useStockPortfolioData';

export function useMarketDetailPortfolioData({
  tokenAddress,
  networkId,
  isStock,
  useStockVariants = false,
}: {
  tokenAddress: string;
  networkId: string;
  isStock: boolean;
  useStockVariants?: boolean;
}) {
  const { accountAddress, xpub } = useNetworkAccount(networkId);
  const token = usePortfolioData({
    tokenAddress,
    networkId,
    accountAddress: useStockVariants ? undefined : accountAddress,
    xpub: useStockVariants ? undefined : xpub,
    isStock,
  });
  const stock = useStockPortfolioData({ enabled: useStockVariants });
  const data = useStockVariants ? stock : token;

  return {
    accountAddress,
    portfolioData: data.portfolioData,
    isRefreshing: Boolean(data.isRefreshing),
    isPortfolioPending: data.isPortfolioPending,
    isPortfolioFailed: useStockVariants
      ? stock.isPortfolioIncomplete
      : token.isPortfolioFailed,
    hasPortfolioAccount: useStockVariants
      ? stock.hasAccount
      : Boolean(accountAddress),
    resolvedVariantKeys: useStockVariants
      ? stock.resolvedVariantKeys
      : undefined,
    refreshStockPortfolio: stock.fetchPortfolio,
  };
}

export type IMarketDetailPortfolioData = ReturnType<
  typeof useMarketDetailPortfolioData
>;
