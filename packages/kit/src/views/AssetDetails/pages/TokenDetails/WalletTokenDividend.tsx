import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { WalletStockDividendPopover } from '@onekeyhq/kit/src/components/StockTokenDividend';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { findMarketStockTokenVariant } from '@onekeyhq/kit/src/utils/findMarketStockTokenVariant';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';

export function WalletTokenDividend(tokenRef: {
  networkId: string;
  contractAddress: string;
}) {
  const { networkId, contractAddress } = tokenRef;
  const { result } = usePromiseResult(
    async () => {
      const market = backgroundApiProxy.serviceMarketV2;
      const target = { networkId, contractAddress };
      const detail = await market.fetchMarketTokenDetailByTokenAddress(
        contractAddress,
        networkId,
        { autoHandleError: false },
      );
      if (detail.code !== 0) {
        throw new OneKeyLocalError('Unable to load stock token details');
      }
      const token = detail.data?.token;
      if (
        !token?.stock ||
        !equalTokenNoCaseSensitive({
          token1: target,
          token2: {
            networkId: token.networkId ?? networkId,
            contractAddress: token.address,
          },
        })
      ) {
        return undefined;
      }
      const { stockId, variant } = await findMarketStockTokenVariant({
        ...target,
        stockId:
          token.stock.stockId?.trim() || token.stock.underlyingAssetTicker,
      });
      if (!variant?.issuer) {
        return undefined;
      }
      return {
        stockId,
        issuer: variant.issuer,
        networkId: variant.networkId,
        contractAddress: variant.contractAddress,
        symbol: variant.symbol ?? token.symbol,
        latestMultiplierChange: variant.latestMultiplierChange,
      };
    },
    [networkId, contractAddress],
    {
      keepResultIfError: true,
      revalidateOnFocus: true,
      revalidateOnReconnect: true,
    },
  );
  return result &&
    equalTokenNoCaseSensitive({ token1: tokenRef, token2: result }) ? (
    <WalletStockDividendPopover token={result} />
  ) : null;
}
