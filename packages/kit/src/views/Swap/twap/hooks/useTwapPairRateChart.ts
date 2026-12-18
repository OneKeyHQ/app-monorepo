import { fetchMarketKLineData } from '@onekeyhq/kit/src/components/TradingView/utils/fetchMarketKLineData';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import {
  divideMarketKLineCloses,
  fillMarketKLineGaps,
  getMarketApiKLineIntervalSeconds,
} from '@onekeyhq/shared/src/utils/marketKLineUtils';
import type { IMarketTokenChart } from '@onekeyhq/shared/types/market';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

export type ITwapPairRateRange = '1D' | '1W' | '1M';

export const TWAP_PAIR_RATE_RANGES: readonly ITwapPairRateRange[] = [
  '1D',
  '1W',
  '1M',
];

// Each range fits in one K-line page (at most ~200 buckets), so a chart costs
// one request per token, and the two go out together.
const TWAP_PAIR_RATE_RANGE_CONFIG: Record<
  ITwapPairRateRange,
  { interval: string; seconds: number }
> = {
  '1D': { interval: '15m', seconds: 24 * 60 * 60 },
  '1W': { interval: '1H', seconds: 7 * 24 * 60 * 60 },
  '1M': { interval: '4H', seconds: 30 * 24 * 60 * 60 },
};

const TWAP_PAIR_RATE_POLLING_MS = 60_000;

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

async function fetchTokenUsdCloses({
  token,
  interval,
  timeFrom,
  timeTo,
}: {
  token: ITwapPairRateToken;
  interval: string;
  timeFrom: number;
  timeTo: number;
}): Promise<[number, number][]> {
  try {
    const response = await fetchMarketKLineData({
      tokenAddress: token.contractAddress ?? '',
      networkId: token.networkId,
      interval,
      timeFrom,
      timeTo,
      autoHandleError: false,
    });
    return (response?.points ?? []).map(
      (point) => [Number(point.t), Number(point.c)] as [number, number],
    );
  } catch {
    // One token without history leaves the pair without a rate; the chart
    // shows that as no data instead of an error toast.
    return [];
  }
}

/**
 * `1 fromToken = N toToken` over a range, divided from the two tokens' USD
 * K-line closes. A market reference, not the rate CoW Swap fills at.
 */
export function useTwapPairRateChart({
  fromToken,
  toToken,
  range,
}: {
  fromToken?: ITwapPairRateToken;
  toToken?: ITwapPairRateToken;
  range: ITwapPairRateRange;
}): { points?: IMarketTokenChart; isLoading: boolean } {
  const pairKey = `${getTwapPairRateTokenKey(fromToken)}|${getTwapPairRateTokenKey(toToken)}`;
  const { result, isLoading } = usePromiseResult(
    async () => {
      if (!fromToken || !toToken) {
        return undefined;
      }
      const { interval, seconds } = TWAP_PAIR_RATE_RANGE_CONFIG[range];
      const timeTo = Math.floor(Date.now() / 1000);
      const timeFrom = timeTo - seconds;
      const [fromCloses, toCloses] = await Promise.all([
        fetchTokenUsdCloses({ token: fromToken, interval, timeFrom, timeTo }),
        fetchTokenUsdCloses({ token: toToken, interval, timeFrom, timeTo }),
      ]);
      const rates = divideMarketKLineCloses({
        base: fromCloses,
        quote: toCloses,
      });
      return {
        pairKey,
        points: fillMarketKLineGaps(
          rates,
          getMarketApiKLineIntervalSeconds(interval),
        ),
      };
    },
    [fromToken, pairKey, range, toToken],
    {
      watchLoading: true,
      checkIsFocused: false,
      pollingInterval: TWAP_PAIR_RATE_POLLING_MS,
    },
  );

  // A range switch keeps the last line on screen while the next one loads;
  // only another pair starts over from empty.
  const points = result?.pairKey === pairKey ? result.points : undefined;
  return { points, isLoading: Boolean(isLoading) || !points };
}
