import { memo, useCallback } from 'react';

import { SizableText, XStack } from '@onekeyhq/components';
import { usePerpsTradingUiMode } from '@onekeyhq/kit/src/views/Perp/hooks/usePerpsTradingUiMode';
import {
  usePerpTokenSelectorConfigPersistAtom,
  usePerpsActiveAccountAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type {
  IPerpTokenSelectorConfig,
  IPerpTokenSortField,
} from '@onekeyhq/shared/types/hyperliquid';
import { DEFAULT_PERP_TOKEN_ACTIVE_TAB } from '@onekeyhq/shared/types/hyperliquid/perp.constants';

import {
  getNextPerpTokenSelectorSortConfig,
  isPerpTokenSelectorSortFieldActive,
} from '../../utils/tokenSelectorTabs';

import { TokenSelectorSortIcon } from './TokenSelectorSortIcon';

interface ISortableHeaderCellProps {
  field: IPerpTokenSortField;
  label: string;
  width?: number;
  flex?: number;
  minWidth?: number;
  compact?: boolean;
  alignEnd?: boolean;
}

function BaseSortableHeaderCell({
  field,
  label,
  width,
  flex,
  minWidth,
  compact,
  alignEnd,
}: ISortableHeaderCellProps) {
  const tradingUiMode = usePerpsTradingUiMode();
  const [selectorConfig, setSelectorConfig] =
    usePerpTokenSelectorConfigPersistAtom();
  const [activePerpsAccount] = usePerpsActiveAccountAtom();
  const headerActiveTab =
    selectorConfig?.activeTab ?? DEFAULT_PERP_TOKEN_ACTIVE_TAB;
  const isActive = isPerpTokenSelectorSortFieldActive({
    activeTab: headerActiveTab,
    field,
    sortField: selectorConfig?.field,
    sortSource: selectorConfig?.sortSource,
    sortSourceTab: selectorConfig?.sortSourceTab,
  });

  const handlePress = useCallback(() => {
    const previousField = selectorConfig?.field ?? '';
    const previousDirection = selectorConfig?.direction ?? '';
    const currentActiveTab =
      selectorConfig?.activeTab ?? DEFAULT_PERP_TOKEN_ACTIVE_TAB;
    const nextConfig = getNextPerpTokenSelectorSortConfig({
      prev: selectorConfig,
      field,
    });

    defaultLogger.perp.tokenSelector.perpTokenSelectorSortClick({
      tradingUiMode,
      activeTab: currentActiveTab,
      field: nextConfig.field,
      direction: nextConfig.direction,
      previousField,
      previousDirection,
      walletType: activePerpsAccount.walletType ?? 'unknown',
    });

    setSelectorConfig((prev: IPerpTokenSelectorConfig | null) => {
      return getNextPerpTokenSelectorSortConfig({ prev, field });
    });
  }, [
    tradingUiMode,
    activePerpsAccount.walletType,
    field,
    selectorConfig,
    setSelectorConfig,
  ]);

  return (
    <XStack
      width={width}
      flex={flex}
      flexBasis={typeof flex === 'number' ? 0 : undefined}
      minWidth={minWidth}
      flexShrink={1}
      onPress={handlePress}
      userSelect="none"
      alignItems="center"
      justifyContent={alignEnd ? 'flex-end' : 'flex-start'}
      gap="$0.5"
      cursor="pointer"
    >
      <SizableText
        size={compact ? '$bodyXs' : '$bodySm'}
        color={isActive ? '$text' : '$textSubdued'}
        numberOfLines={1}
        flexShrink={1}
      >
        {label}
      </SizableText>
      <TokenSelectorSortIcon
        direction={isActive ? (selectorConfig?.direction ?? 'desc') : undefined}
        alignEnd={alignEnd}
      />
    </XStack>
  );
}

export const SortableHeaderCell = memo(BaseSortableHeaderCell);
