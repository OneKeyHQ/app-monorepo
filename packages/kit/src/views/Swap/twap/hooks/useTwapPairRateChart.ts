import { useEffect, useMemo, useRef } from 'react';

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

import { getTwapTokenKey } from '../utils/twapDisplayUtils';

type ITwapPairRateToken = Pick<
  ISwapToken,
  'networkId' | 'contractAddress' | 'isNative'
>;

export type ITwapPairRateRange = (typeof TOKEN_SIMPLE_CHART_RANGES)[number];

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

export function useTwapPairRateChart({
  fromToken,
  toToken,
  range,
  marketRate,
}: {
  fromToken?: ITwapPairRateToken;
  toToken?: ITwapPairRateToken;
  range: ITwapPairRateRange;
  marketRate?: number;
}) {
  const from = useMarketLeg(fromToken);
  const to = useMarketLeg(toToken);
  const fromKey = getTwapTokenKey(fromToken);
  const toKey = getTwapTokenKey(toToken);
  const enabled = Boolean(
    from && to && fromKey !== toKey && from.networkId === to.networkId,
  );
  const scope = `${fromKey}|${toKey}|${range}`;

  const intervalSeconds = resolveStockSimpleChartBucketSeconds({
    priceMode: 'token',
    range,
  });
  const { result, run, isLoading } = usePromiseResult(
    async () => {
      if (!enabled || !from || !to) return undefined;
      try {
        const options = {
          priceMode: 'token',
          range,
          silentTokenErrors: true,
        } as const;
        const [base, quote] = await Promise.all([
          fetchStockSimpleChartPoints({ ...from, ...options }),
          fetchStockSimpleChartPoints({ ...to, ...options }),
        ]);
        return {
          scope,
          points: divideMarketKLineCloses({ base, quote, intervalSeconds }),
          failed: false,
        };
      } catch {
        return { scope, points: undefined, failed: true };
      }
    },
    [enabled, from, to, range, scope, intervalSeconds],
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
  const lastSuccess = useRef<typeof result>(undefined);
  useEffect(() => {
    if (!current?.failed) lastSuccess.current = current;
  }, [current]);
  const history =
    current?.failed && lastSuccess.current?.scope === scope
      ? lastSuccess.current.points
      : current?.points;
  const points = useMemo(() => {
    if (!history || history.length < 2) return undefined;
    return resolveStockSimpleChartDisplayPoints({
      points: history,
      intervalSeconds,
      livePrice: marketRate,
      nowSeconds: Math.floor(Date.now() / 1000),
    });
  }, [history, marketRate, intervalSeconds]);
  return {
    points,
    pending: enabled && !points && (!current || (current.failed && isLoading)),
    failed: !points && current?.failed,
    retry: run,
  };
}
