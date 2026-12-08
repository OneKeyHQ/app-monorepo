import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import type {
  IMarketStockEvent,
  IMarketStockTokenCorporateAction,
} from '@onekeyhq/shared/types/marketV2';

type IStockSplit = {
  date: string;
  ratio: string;
  reverse: boolean;
  tokenAction?: IMarketStockTokenCorporateAction;
};

function getSplitRatio(
  numerator?: string | number | null,
  denominator?: string | number | null,
) {
  const after = Number(numerator);
  const before = Number(denominator);
  if (
    !Number.isFinite(after) ||
    !Number.isFinite(before) ||
    after <= 0 ||
    before <= 0 ||
    after === before
  ) {
    return undefined;
  }
  return `${numerator}:${denominator}`;
}

export function getLatestStockSplit({
  events,
  actions,
  now = Date.now(),
}: {
  events?: IMarketStockEvent[];
  actions?: IMarketStockTokenCorporateAction[];
  now?: number;
}) {
  let latest: IStockSplit | undefined;
  for (const event of events ?? []) {
    if (
      event.type === 'stock_split' &&
      event.status === 'confirmed' &&
      event.verificationStatus === 'verified' &&
      event.splitDirection &&
      Date.parse(event.date) <= now &&
      (!latest || latest.date < event.date)
    ) {
      const ratio = getSplitRatio(
        event.metadata?.numerator,
        event.metadata?.denominator,
      );
      if (ratio) {
        latest = {
          date: event.date,
          ratio,
          reverse: event.splitDirection === 'reverse',
        };
      }
    }
  }

  const latestStockEvent = latest;
  for (const action of actions ?? []) {
    const { splitDate, numerator, denominator } = action.underlyingEvent;
    const reverse = action.type === 'reverse_split';
    const effective = Date.parse(action.effectiveAt);
    const isNewer =
      !latest ||
      latest.date < (splitDate ?? '') ||
      (latest.date === splitDate &&
        (!latest.tokenAction ||
          Date.parse(latest.tokenAction.effectiveAt) < effective));
    if (
      (action.type === 'stock_split' || action.type === 'reverse_split') &&
      action.verificationStatus === 'verified' &&
      effective <= now &&
      splitDate &&
      Date.parse(splitDate) <= now &&
      isNewer
    ) {
      let ratio = getSplitRatio(numerator, denominator);
      if (
        !ratio &&
        (!numerator || !denominator) &&
        latestStockEvent?.date === splitDate &&
        latestStockEvent.reverse === reverse
      ) {
        const [stockNumerator, stockDenominator] =
          latestStockEvent.ratio.split(':');
        if (
          (!numerator || Number(numerator) === Number(stockNumerator)) &&
          (!denominator || Number(denominator) === Number(stockDenominator))
        ) {
          ratio = latestStockEvent.ratio;
        }
      }
      if (ratio) {
        latest = {
          date: splitDate,
          ratio,
          reverse,
          tokenAction: action,
        };
      }
    }
  }
  return latest;
}

export function useStockSplitEvents(stockId: string) {
  const { result, isLoading, run } = usePromiseResult(
    async () => {
      try {
        const response =
          await backgroundApiProxy.serviceMarketV2.fetchMarketStockEvents({
            stockId,
          });
        if (response?.stockId === stockId && Array.isArray(response.items)) {
          return { stockId, events: response.items };
        }
      } catch {
        // Keep the selected stock on the failed state so its request can be retried.
      }
      return { stockId, failed: true };
    },
    [stockId],
    { watchLoading: true },
  );
  const current = result?.stockId === stockId ? result : undefined;
  return {
    events: current?.events,
    failed: current?.failed,
    loading: !!isLoading || !current,
    retry: run,
  };
}
