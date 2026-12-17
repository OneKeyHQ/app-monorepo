import { memo } from 'react';

import { YStack } from '@onekeyhq/components';
import type { IFetchLimitOrderRes } from '@onekeyhq/shared/types/swap/types';

import LimitOrderList from '../pages/components/LimitOrderList';

import { SwapOrderTabsPanel } from './SwapOrderTabsPanel';

interface ILimitDesktopOrderPanelProps {
  onOpenOrdersClick: (item: IFetchLimitOrderRes) => void;
  borderless?: boolean;
}

function LimitDesktopOrderPanel({
  onOpenOrdersClick,
  borderless,
}: ILimitDesktopOrderPanelProps) {
  return (
    <SwapOrderTabsPanel borderless={borderless}>
      {(activeTab) => (
        <YStack flex={1} minHeight={300}>
          <LimitOrderList type={activeTab} onClickCell={onOpenOrdersClick} />
        </YStack>
      )}
    </SwapOrderTabsPanel>
  );
}

export default memo(LimitDesktopOrderPanel);
