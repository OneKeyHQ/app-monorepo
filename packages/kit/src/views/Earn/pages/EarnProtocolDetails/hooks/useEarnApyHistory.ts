import { useRef } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { getEarnProtocol } from '@onekeyhq/kit/src/views/Earn/protocols';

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
}: IEarnApyHistoryParams & { historySource: 'underlying' | 'standard' }) {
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

  const impliedApyHistory =
    await backgroundApiProxy.serviceStaking.getApyHistory({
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
  };
}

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
}: IEarnApyHistoryParams & {
  /** Requests wait for this. Once it has been true for a market, they don't. */
  enabled: boolean;
  reportChartErrors?: boolean;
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

  const { result, isLoading, run } = usePromiseResult(
    async () => {
      if (!isEnabled) {
        return undefined;
      }
      const startedRequestKey = requestKeyRef.current;
      const startedGeneration = generation;
      try {
        return {
          requestKey: startedRequestKey,
          generation: startedGeneration,
          history: await fetchApyHistory({
            networkId,
            symbol,
            provider,
            vault,
            historySource,
          }),
        };
      } catch (error) {
        if (!reportChartErrors) throw error;
        return {
          requestKey: startedRequestKey,
          generation: startedGeneration,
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
    ],
    // Re-renders when the request fails too, so a chart waiting on the
    // history can leave its skeleton.
    { watchLoading: true, resumeOnEffectReconnect: reportChartErrors },
  );

  const isCurrentResult =
    result?.requestKey === requestKey &&
    (!reportChartErrors || result.generation === generation);
  const chartData =
    isCurrentResult && result && 'history' in result
      ? result.history
      : undefined;
  // Nothing for these inputs yet, and their request has not settled.
  const isChartLoading = reportChartErrors
    ? isLoading === true || !isCurrentResult
    : chartData === undefined && settledRequestKeyRef.current !== requestKey;
  const isChartError = Boolean(
    reportChartErrors &&
    !isChartLoading &&
    isCurrentResult &&
    result &&
    'error' in result,
  );

  return { chartData, isChartLoading, isChartError, retryChart: run };
}

export type IEarnApyHistory = ReturnType<typeof useEarnApyHistory>;
