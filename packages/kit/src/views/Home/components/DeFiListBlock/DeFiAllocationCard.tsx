import { memo, useMemo } from 'react';

import { YStack, useMedia } from '@onekeyhq/components';
import type {
  IDeFiProtocol,
  IProtocolSummary,
} from '@onekeyhq/shared/types/defi';

import { useHomeTradeColumnDocked } from '../../pages/homePageContentMaxWidth';

import { DeFiOverviewGrid } from './DeFiOverviewGrid';
import { DeFiPortfolioStackedBar } from './DeFiPortfolioStackedBar';
import { resolveOverviewCols } from './overviewColsResolver';

import type { IPortfolioStats } from './DeFiPortfolioStats';

export type IDeFiAllocationCardProps = {
  stats: IPortfolioStats;
  protocols: IDeFiProtocol[] | undefined;
  protocolMap: Record<string, IProtocolSummary>;
  isLoading?: boolean;
  isAllNetworks?: boolean;
  getNetWorth: (p: IDeFiProtocol) => number;
  onPressProtocol: (p: IDeFiProtocol) => void;
};

function DeFiAllocationCard({
  stats,
  protocols,
  protocolMap,
  isLoading,
  isAllNetworks,
  getNetWorth,
  onPressProtocol,
}: IDeFiAllocationCardProps) {
  const media = useMedia();
  const docked = useHomeTradeColumnDocked();

  const cols = useMemo(
    () =>
      resolveOverviewCols({
        gtXl: media.gtXl,
        gtLg: media.gtLg,
        docked,
      }),
    [media.gtXl, media.gtLg, docked],
  );

  // No outer card chrome: the stacked bar and the protocol chips below it
  // read directly on the page bg.
  return (
    <YStack userSelect="none" gap="$4">
      <DeFiPortfolioStackedBar slices={stats.slices} isLoading={isLoading} />
      <DeFiOverviewGrid
        cols={cols}
        protocols={protocols}
        protocolMap={protocolMap}
        getNetWorth={getNetWorth}
        onPressProtocol={onPressProtocol}
        isLoading={isLoading}
        isAllNetworks={isAllNetworks}
      />
    </YStack>
  );
}

DeFiAllocationCard.displayName = 'DeFiAllocationCard';

const MemoDeFiAllocationCard = memo(DeFiAllocationCard);
MemoDeFiAllocationCard.displayName = 'DeFiAllocationCard';

export { MemoDeFiAllocationCard as DeFiAllocationCard };
