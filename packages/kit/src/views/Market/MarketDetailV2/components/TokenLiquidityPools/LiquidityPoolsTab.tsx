import { MarketDetailScrollView } from '../InformationTabs/layout/MarketDetailScrollView';

import { TokenLiquidityPools } from './TokenLiquidityPools';

import type { ILiquidityPoolsTabProps } from './TokenLiquidityPools';

export function LiquidityPoolsTab({ scrollEnabled }: ILiquidityPoolsTabProps) {
  return (
    <MarketDetailScrollView scrollEnabled={scrollEnabled}>
      <TokenLiquidityPools showTitle={false} variant="mobile" pb="$20" />
    </MarketDetailScrollView>
  );
}
