import { useMemo } from 'react';

import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import type { IEarnPositionKey } from '@onekeyhq/shared/types/earn/portfolioEarnings';
import type { IEarnPortfolioPosition } from '@onekeyhq/shared/types/earn/portfolioPositions';

import { usePortfolioEarnings } from '../../../hooks/usePortfolioEarnings';

import type {
  IEarnPositionTotalEarned,
  IUsePortfolioEarningsResult,
} from '../../../hooks/usePortfolioEarnings';
import type { IEarnPositionView } from '../../EarnPositions/mobile/earnPositionModel';

// Pendle keeps its PnL and 24h figures, as Total earned leaves its fixed rate
// out; a lending supply is keyed by its reserve, which the reserve page has
function countsTotalEarned(source: IEarnPortfolioPosition) {
  return (
    source.category !== 'lending' &&
    !earnUtils.isPendleProvider({ providerName: source.earn.manage.provider })
  );
}

/** The page's own positions, as the earnings request names them */
export function buildHoldingEarningsPositions(
  holding: IEarnPositionView | undefined,
): IEarnPositionKey[] {
  return (holding?.sources ?? []).filter(countsTotalEarned).map((source) => {
    const { provider, symbol, vault } = source.earn.manage;
    return {
      networkId: source.networkId,
      accountAddress: source.owner,
      provider,
      symbol,
      ...(vault ? { vault } : {}),
    };
  });
}

/** The first of the page's positions the answer has a figure for */
export function findHoldingTotalEarned(
  getPosition: IUsePortfolioEarningsResult['getPosition'],
  positions: IEarnPositionKey[],
): IEarnPositionTotalEarned | undefined {
  let found: IEarnPositionTotalEarned | undefined;
  positions.some(({ networkId, provider, vault, symbol }) => {
    found = getPosition({ networkId, provider, vault, symbol });
    return Boolean(found);
  });
  return found;
}

/**
 * The holding's Total earned on its vault page (PORT-04, state B): the
 * server's figure for the page's own positions. Undefined keeps the 24h
 * estimate (state A: switch off, loading, failed, not covered, Pendle).
 */
export function useHoldingTotalEarned({
  holding,
  accountId,
  networkId,
  indexedAccountId,
  enabled = true,
}: {
  holding: IEarnPositionView | undefined;
  // The earn account the holding was read with, which owns its positions
  accountId?: string;
  networkId: string;
  indexedAccountId?: string;
  enabled?: boolean;
}): IEarnPositionTotalEarned | undefined {
  const positions = useMemo(
    () => buildHoldingEarningsPositions(holding),
    [holding],
  );
  const { getPosition } = usePortfolioEarnings({
    accountId,
    networkId,
    indexedAccountId,
    positions,
    enabled: enabled && positions.length > 0,
  });
  return useMemo(
    () => findHoldingTotalEarned(getPosition, positions),
    [getPosition, positions],
  );
}
