import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { WalletStockDividendPopover } from '@onekeyhq/kit/src/components/StockTokenDividend';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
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
      const stockId =
        token?.stock?.stockId || token?.stock?.underlyingAssetTicker;
      if (
        !token?.stock ||
        !stockId ||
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
      const variants = await market.fetchMarketStockTokenVariants({ stockId });
      if (!variants?.stockId || !Array.isArray(variants.items)) {
        throw new OneKeyLocalError('Unable to load stock token variants');
      }
      const variant = variants.items.find((item) =>
        equalTokenNoCaseSensitive({ token1: target, token2: item }),
      );
      if (!variant?.issuer) {
        return undefined;
      }
      return {
        stockId: variants.stockId,
        issuer: variant.issuer,
        networkId: variant.networkId,
        contractAddress: variant.contractAddress,
        symbol: variant.symbol ?? token.symbol,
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
