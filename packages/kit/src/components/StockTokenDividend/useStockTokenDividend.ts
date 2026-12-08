import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';
import type {
  IMarketStockTokenCorporateAction,
  IMarketStockTokenCorporateActionsRequest,
} from '@onekeyhq/shared/types/marketV2';

export interface IStockDividendToken extends IMarketStockTokenCorporateActionsRequest {
  symbol?: string;
}

export function getLatestStockTokenDividend(
  items: IMarketStockTokenCorporateAction[],
  now = Date.now(),
) {
  let latest: IMarketStockTokenCorporateAction | undefined;
  let latestTime = -Infinity;
  for (const item of items) {
    const time = Date.parse(item.effectiveAt);
    if (
      item.type === 'cash_dividend' &&
      item.verificationStatus === 'verified' &&
      time <= now &&
      time > latestTime
    ) {
      latest = item;
      latestTime = time;
    }
  }
  return latest;
}

export function useStockTokenCorporateActions(token: IStockDividendToken) {
  const { stockId, issuer, networkId, contractAddress } = token;
  const key = `${stockId}:${issuer}:${networkId}:${contractAddress}`;
  const { result, isLoading, run } = usePromiseResult(
    async () => {
      try {
        const response =
          await backgroundApiProxy.serviceMarketV2.fetchMarketStockTokenCorporateActions(
            { stockId, issuer, networkId, contractAddress },
          );
        if (
          response.stockId !== stockId ||
          response.issuer !== issuer ||
          !equalTokenNoCaseSensitive({
            token1: { networkId, contractAddress },
            token2: response,
          })
        ) {
          return { key, failed: true };
        }
        return { key, items: response.items };
      } catch {
        return { key, failed: true };
      }
    },
    [key, stockId, issuer, networkId, contractAddress],
    { watchLoading: true },
  );
  const current = result?.key === key ? result : undefined;
  return {
    items: current?.items,
    failed: current?.failed,
    loading: !!isLoading || !current,
    retry: run,
  };
}
