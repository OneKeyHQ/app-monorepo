import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';
import type { IMarketStockPublicItem } from '@onekeyhq/shared/types/marketV2';

export async function findMarketStockTokenVariant({
  networkId,
  contractAddress,
  stockId,
}: {
  networkId: string;
  contractAddress: string;
  stockId?: string;
}) {
  const market = backgroundApiProxy.serviceMarketV2;
  let resolvedStockId = stockId?.trim();
  let stock: IMarketStockPublicItem | undefined;
  if (!resolvedStockId) {
    const result = await market.searchMarketStocks({
      query: contractAddress,
      // The token's own contract address, not typed text.
      allowHex64Query: true,
    });
    stock = result.items.length === 1 ? result.items[0] : undefined;
    resolvedStockId = stock?.stockId?.trim();
    if (!resolvedStockId) {
      throw new OneKeyLocalError('Stock token identity is unavailable');
    }
  }

  const variants = await market.fetchMarketStockTokenVariants({
    stockId: resolvedStockId,
  });
  if (!variants?.stockId || !Array.isArray(variants.items)) {
    throw new OneKeyLocalError('Unable to load stock token variants');
  }
  const variant = variants.items.find((item) =>
    equalTokenNoCaseSensitive({
      token1: { networkId, contractAddress },
      token2: item,
    }),
  );
  return { stock, stockId: variants.stockId, variant };
}
