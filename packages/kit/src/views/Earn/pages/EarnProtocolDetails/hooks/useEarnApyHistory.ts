import { useMemo, useRef } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { getEarnProtocol } from '@onekeyhq/kit/src/views/Earn/protocols';

import {
  DESKTOP_APY_RANGES,
  hasDesktopApyLine,
  pickDesktopApyRange,
} from '../components/ApyChart.utils';

import type { IDesktopApyRange } from '../components/ApyChart.utils';

type IEarnApyHistoryParams = {
  networkId: string;
  symbol: string;
  provider: string;
  vault?: string;
};

async function fetchApyHistory({
  networkId,
  symbol,
  provider,
  vault,
  historySource,
  range,
}: IEarnApyHistoryParams & {
  historySource: 'underlying' | 'standard';
  range?: IDesktopApyRange;
}) {
  if (historySource === 'underlying') {
    // underlying-history returns both impliedApy and underlyingApy, single request suffices
    const underlyingApyHistoryData =
      await backgroundApiProxy.serviceStaking.getUnderlyingApyHistory({
        networkId,
        symbol,
        provider,
        vault,
      });

    const impliedApyHistory = underlyingApyHistoryData.results.map((item) => ({
      timestamp: item.timestamp,
      apy: item.impliedApy,
    }));

    const underlyingApyHistory = underlyingApyHistoryData.results.map(
      (item) => ({
        timestamp: item.timestamp,
        apy: item.underlyingApy,
      }),
    );

    return {
      impliedApyHistory,
      underlyingApyHistory,
      hasNonZeroUnderlyingApy: underlyingApyHistoryData.hasNonZeroUnderlyingApy,
    };
  }

  // B16: a range the server cut comes back with `range` set; without it the
  // answer is the full series, which the chart cuts for every range
  const ranged = range
    ? await backgroundApiProxy.serviceStaking.getApyHistoryForRange({
        networkId,
        symbol,
        provider,
        vault,
        range,
      })
    : undefined;
  const impliedApyHistory = ranged
    ? ranged.items
    : await backgroundApiProxy.serviceStaking.getApyHistory({
        networkId,
        symbol,
        provider,
        vault,
      });

  // Second line = campaign boost + protocol reward APYs, summed by the
  // server. It keeps every base point and leaves the ones without an extra
  // APY empty: a history that predates the campaign starts the line later
  // instead of dropping to zero, and a campaign that stopped and resumed
  // breaks the line instead of joining the two runs straight across the
  // weeks in between (OK-64549).
  const extraApyHistory = impliedApyHistory.some(
    (item) => item.extraApy !== undefined,
  )
    ? impliedApyHistory.map((item) => ({
        timestamp: item.timestamp,
        apy: item.extraApy,
      }))
    : [];
  // Campaign wins over reward, matching the rule the server applies per
  // point ("a campaign present at all makes the line orange") and the
  // headline's split. Taking the first point that happens to carry a kind
  // would paint a window that starts with plain rewards and later gains a
  // campaign entirely blue, and label it Rewards.
  const extraApyKind = impliedApyHistory.some(
    (item) => item.extraApyKind === 'campaign',
  )
    ? ('campaign' as const)
    : impliedApyHistory.find((item) => item.extraApyKind)?.extraApyKind;

  return {
    impliedApyHistory,
    extraApyHistory,
    extraApyKind,
    rangeCut: range && ranged?.range ? { range, from: ranged.from } : undefined,
  };
}

type IApyHistoryData = Awaited<ReturnType<typeof fetchApyHistory>>;
// A range the server cut, or the full series
type IApyHistorySlot = IDesktopApyRange | 'full';

/**
 * APY history for the detail page, loaded once: the APY chart draws it, and
 * Pendle's rules chart turns the implied APY into the PT price.
 */
export function useEarnApyHistory({
  networkId,
  symbol,
  provider,
  vault,
  enabled,
  reportChartErrors = false,
  desktopRange,
}: IEarnApyHistoryParams & {
  /** Requests wait for this. Once it has been true for a market, they don't. */
  enabled: boolean;
  reportChartErrors?: boolean;
  /** The wide chart's range, asked of the server while it cuts ranges (B16) */
  desktopRange?: IDesktopApyRange;
}) {
  const historySource =
    getEarnProtocol(provider).getApyHistoryPresentation().source;

  // The inputs can change without a remount, and the previous result stays
  // until the next request lands. Each result carries the inputs it was
  // fetched for, so a market never shows another market's history.
  const requestKey = [networkId, symbol, provider, vault ?? ''].join('|');
  const requestKeyRef = useRef(requestKey);
  requestKeyRef.current = requestKey;
  const requestScopeRef = useRef({ key: requestKey, generation: 0 });
  if (requestScopeRef.current.key !== requestKey) {
    requestScopeRef.current = {
      key: requestKey,
      generation: requestScopeRef.current.generation + 1,
    };
  }
  const generation = requestScopeRef.current.generation;
  const settledRequestKeyRef = useRef<string | undefined>(undefined);
  // Stays enabled for these inputs, so reloading the details keeps the
  // history.
  const enabledRequestKeyRef = useRef<string | undefined>(undefined);
  if (enabled) {
    enabledRequestKeyRef.current = requestKey;
  }
  const isEnabled = enabledRequestKeyRef.current === requestKey;

  // What this market has loaded, by the range the server cut it for or as
  // the full series: going back to a range asks nothing again, and once the
  // full series is in, the chart cuts every range from it
  const scope = `${generation}|${requestKey}`;
  const loadedRef = useRef({
    scope,
    bySlot: new Map<IApyHistorySlot, IApyHistoryData>(),
  });
  if (loadedRef.current.scope !== scope) {
    loadedRef.current = { scope, bySlot: new Map() };
  }
  const loaded = loadedRef.current.bySlot;
  const hasFullSeries = loaded.has('full');
  // The ranges the server cut fewer than two points for are not offered
  const rangesWithoutLineKey = hasFullSeries
    ? ''
    : DESKTOP_APY_RANGES.filter((range) => {
        const series = loaded.get(range);
        return series && !hasDesktopApyLine(series.impliedApyHistory);
      }).join(',');
  const rangesWithoutLine = useMemo(
    () =>
      DESKTOP_APY_RANGES.filter((range) =>
        rangesWithoutLineKey.split(',').includes(range),
      ),
    [rangesWithoutLineKey],
  );
  const slot: IApyHistorySlot =
    historySource === 'standard' && desktopRange && !hasFullSeries
      ? pickDesktopApyRange(desktopRange, rangesWithoutLine)
      : 'full';
  const loadedHistory = loaded.get(slot);

  const { result, isLoading, run } = usePromiseResult(
    async () => {
      if (!isEnabled) {
        return undefined;
      }
      const startedRequestKey = requestKeyRef.current;
      const startedGeneration = generation;
      const startedLoaded = loadedRef.current.bySlot;
      try {
        let history = startedLoaded.get(slot);
        if (!history) {
          history = await fetchApyHistory({
            networkId,
            symbol,
            provider,
            vault,
            historySource,
            range: slot === 'full' ? undefined : slot,
          });
          startedLoaded.set(history.rangeCut?.range ?? 'full', history);
        }
        return {
          requestKey: startedRequestKey,
          generation: startedGeneration,
          slot,
          history,
        };
      } catch (error) {
        if (!reportChartErrors) throw error;
        return {
          requestKey: startedRequestKey,
          generation: startedGeneration,
          slot,
          error: true as const,
        };
      } finally {
        // A request for inputs the page has left settles nothing.
        if (requestKeyRef.current === startedRequestKey) {
          settledRequestKeyRef.current = startedRequestKey;
        }
      }
    },
    [
      networkId,
      symbol,
      provider,
      vault,
      historySource,
      isEnabled,
      generation,
      reportChartErrors,
      slot,
    ],
    // Re-renders when the request fails too, so a chart waiting on the
    // history can leave its skeleton.
    { watchLoading: true, resumeOnEffectReconnect: reportChartErrors },
  );

  const isCurrentResult =
    result?.requestKey === requestKey &&
    (!reportChartErrors || result.generation === generation) &&
    result.slot === slot;
  const chartData =
    loadedHistory ??
    (isCurrentResult && result && 'history' in result
      ? result.history
      : undefined);
  // Nothing for these inputs yet, and their request has not settled.
  const isChartLoading = reportChartErrors
    ? !loadedHistory && (isLoading === true || !isCurrentResult)
    : chartData === undefined && settledRequestKeyRef.current !== requestKey;
  const isChartError = Boolean(
    reportChartErrors &&
    !loadedHistory &&
    !isChartLoading &&
    isCurrentResult &&
    result &&
    'error' in result,
  );

  return {
    chartData,
    isChartLoading,
    isChartError,
    retryChart: run,
    /** The range asked of the server, a range without a line skipped (B16); undefined while the chart cuts the full series */
    serverDesktopRange: slot === 'full' ? undefined : slot,
    desktopRangesWithoutLine: rangesWithoutLine,
  };
}

export type IEarnApyHistory = ReturnType<typeof useEarnApyHistory>;
