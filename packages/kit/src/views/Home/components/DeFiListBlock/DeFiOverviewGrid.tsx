import { memo, useCallback, useMemo, useRef } from 'react';

import { Skeleton, XStack } from '@onekeyhq/components';
import { useDeFiListSlicedAtom } from '@onekeyhq/kit/src/states/jotai/contexts/deFiList';
import type {
  IDeFiProtocol,
  IProtocolSummary,
} from '@onekeyhq/shared/types/defi';

import { DeFiOverviewDesktopGrid } from './DeFiOverviewDesktopGrid';
import { buildDeFiOverviewRenderCells } from './DeFiOverviewPlanner';
import { useDeFiOverviewTopN } from './hooks/useDeFiOverviewTopN';

import type { IOverviewMoreSpan } from './DeFiOverviewPlanner';
import type { IOverviewCols } from './overviewColsResolver';

const SKELETON_CHIP_WIDTHS = [148, 140, 160, 156, 132, 152, 164, 140];

const OVERVIEW_TOGGLE_PRESS_LOCK_MS = 600;

export type IDeFiOverviewGridProps = {
  cols: IOverviewCols;
  protocols: IDeFiProtocol[] | undefined;
  protocolMap: Record<string, IProtocolSummary>;
  isLoading?: boolean;
  isAllNetworks?: boolean;
  getNetWorth: (p: IDeFiProtocol) => number;
  onPressProtocol: (p: IDeFiProtocol) => void;
  /** rows the collapsed grid keeps before "More"; the wallet's three without it */
  collapsedRows?: number;
  /** the More cell's width in cells; the wallet's one without it */
  moreSpan?: IOverviewMoreSpan;
};

function DeFiOverviewGrid({
  cols,
  protocols,
  protocolMap,
  isLoading,
  isAllNetworks,
  getNetWorth,
  onPressProtocol,
  collapsedRows,
  moreSpan,
}: IDeFiOverviewGridProps) {
  const [isSliced, setIsSliced] = useDeFiListSlicedAtom();
  const isExpanded = !isSliced;

  const rankedProtocols = useDeFiOverviewTopN(protocols, getNetWorth);

  const cells = useMemo(
    () =>
      buildDeFiOverviewRenderCells({
        rankedProtocols,
        protocolMap,
        isExpanded,
        cols,
        collapsedRows,
        moreSpan,
      }),
    [rankedProtocols, protocolMap, isExpanded, cols, collapsedRows, moreSpan],
  );

  const pressLockUntilRef = useRef(0);
  const isPressLocked = useCallback(
    () => pressLockUntilRef.current > Date.now(),
    [],
  );
  const lockPress = useCallback(() => {
    pressLockUntilRef.current = Date.now() + OVERVIEW_TOGGLE_PRESS_LOCK_MS;
  }, []);
  const handleMore = useCallback(() => {
    if (isPressLocked()) return;
    setIsSliced(false);
    lockPress();
  }, [setIsSliced, lockPress, isPressLocked]);
  const handleLess = useCallback(() => {
    if (isPressLocked()) return;
    setIsSliced(true);
    lockPress();
  }, [setIsSliced, lockPress, isPressLocked]);
  const handleProtocolPress = useCallback(
    (p: IDeFiProtocol) => {
      if (isPressLocked()) return;
      onPressProtocol(p);
    },
    [onPressProtocol, isPressLocked],
  );

  if (isLoading) {
    // Two lines of chips, as wide as common names and amounts make them.
    return (
      <XStack
        width="100%"
        flexWrap="wrap"
        gap={8}
        maxHeight={80}
        overflow="hidden"
      >
        {SKELETON_CHIP_WIDTHS.map((width, i) => (
          <Skeleton
            // eslint-disable-next-line react/no-array-index-key
            key={`defi-overview-skeleton-${i}`}
            width={width}
            height={36}
            radius="round"
          />
        ))}
      </XStack>
    );
  }

  if (!protocols || rankedProtocols.length < 2) {
    return null;
  }

  return (
    <DeFiOverviewDesktopGrid
      cells={cells}
      allProtocols={protocols}
      onPressProtocol={handleProtocolPress}
      onPressMore={handleMore}
      onPressLess={handleLess}
      isAllNetworks={isAllNetworks}
    />
  );
}

DeFiOverviewGrid.displayName = 'DeFiOverviewGrid';

const MemoDeFiOverviewGrid = memo(DeFiOverviewGrid);
MemoDeFiOverviewGrid.displayName = 'DeFiOverviewGrid';

export { MemoDeFiOverviewGrid as DeFiOverviewGrid };
