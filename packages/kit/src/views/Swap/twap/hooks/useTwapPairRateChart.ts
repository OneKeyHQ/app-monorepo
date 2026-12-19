import { useMemo } from 'react';

import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import {
  fetchStockSimpleChartPoints,
  resolveStockSimpleChartBucketSeconds,
  resolveStockSimpleChartDisplayPoints,
  resolveStockSimpleChartMinRefreshMs,
} from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/StockSimpleChart/stockSimpleChartData';
import type { TOKEN_SIMPLE_CHART_RANGES } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/StockSimpleChart/stockSimpleChartData';
import { divideMarketKLineCloses } from '@onekeyhq/shared/src/utils/marketKLineUtils';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

type ITwapPairRateToken = Pick<
  ISwapToken,
  'networkId' | 'contractAddress' | 'symbol' | 'isNative'
>;

function getTwapPairRateTokenKey(token?: ITwapPairRateToken) {
  if (!token) {
    return '';
  }
  return [
    token.networkId,
    token.contractAddress?.toLowerCase() ?? '',
    Boolean(token.isNative),
  ].join(':');
}

export type ITwapDesktopRange = (typeof TOKEN_SIMPLE_CHART_RANGES)[number];

// Price and balance updates must not reload the two historical series.
function useMarketLeg(token?: ITwapPairRateToken) {
  const networkId = token?.networkId;
  const tokenAddress = token?.contractAddress ?? '';
  const isNative = !!token?.isNative;
  return useMemo(
    () =>
      networkId && (tokenAddress || isNative)
        ? { networkId, tokenAddress, isNative }
        : undefined,
    [networkId, tokenAddress, isNative],
  );
}

export function useTwapDesktopRates({
  fromToken,
  toToken,
  range,
  marketRate,
}: {
  fromToken?: ITwapPairRateToken;
  toToken?: ITwapPairRateToken;
  range: ITwapDesktopRange;
  marketRate?: number;
}) {
  const from = useMarketLeg(fromToken);
  const to = useMarketLeg(toToken);
  const fromKey = getTwapPairRateTokenKey(fromToken);
  const toKey = getTwapPairRateTokenKey(toToken);
  const enabled = Boolean(
    from && to && fromKey !== toKey && from.networkId === to.networkId,
  );
  const scope = `${fromKey}|${toKey}|${range}`;

  const { result, run, isLoading } = usePromiseResult(
    async () => {
      if (!enabled || !from || !to) return undefined;
      try {
        const [base, quote] = await Promise.all([
          fetchStockSimpleChartPoints({ ...from, priceMode: 'token', range }),
          fetchStockSimpleChartPoints({ ...to, priceMode: 'token', range }),
        ]);
        return {
          scope,
          points: divideMarketKLineCloses({ base, quote }),
          failed: false,
        };
      } catch {
        return { scope, points: undefined, failed: true };
      }
    },
    [enabled, from, to, range, scope],
    {
      watchLoading: true,
      pollingInterval: enabled
        ? resolveStockSimpleChartMinRefreshMs({ range })
        : undefined,
      runImmediatelyOnPollingIntervalChange: true,
      runImmediatelyOnMount: true,
      resumeOnEffectReconnect: true,
    },
  );

  const current = result?.scope === scope ? result : undefined;
  const history = current?.points;
  const points = useMemo(() => {
    if (!history || history.length < 2) return undefined;
    return resolveStockSimpleChartDisplayPoints({
      points: history,
      intervalSeconds: resolveStockSimpleChartBucketSeconds({
        priceMode: 'token',
        range,
      }),
      livePrice: marketRate,
      nowSeconds: Math.floor(Date.now() / 1000),
    });
  }, [history, marketRate, range]);
  return {
    points,
    pending: enabled && (!current || (current.failed && isLoading)),
    failed: current?.failed,
    retry: run,
  };
}
