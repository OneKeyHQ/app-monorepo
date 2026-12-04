import { ETabMarketRoutes } from '@onekeyhq/shared/src/routes';

export type ISwapNavigationContext = {
  isInSwapTab: boolean;
  isInMarketDetail: boolean;
  // The Wallet tab on its own home, where the desktop trade column docks.
  isInHomeTab: boolean;
  isHasSwapModal: boolean;
  isSwapModalOnTheTop: boolean;
  isStockFundingModal?: boolean;
  hasModal: boolean;
};

// Every Market detail route that renders the embedded Swap panel, including the
// stock route, which is a separate route from the token detail routes.
const MARKET_DETAIL_ROUTES = new Set<string>([
  ETabMarketRoutes.MarketDetail,
  ETabMarketRoutes.MarketDetailV2,
  ETabMarketRoutes.MarketStockDetail,
  ETabMarketRoutes.MarketNativeDetail,
]);

export function isMarketDetailRoute(routeName?: string) {
  return routeName ? MARKET_DETAIL_ROUTES.has(routeName) : false;
}

// Where an embedded Swap form shows its review: Market detail, or the desktop
// home's trade column.
export type IEmbeddedSwapApprovalFlowHost = 'marketDetail' | 'homeTab';

const activeMarketSwapApprovalFlowIds = new Map<
  string,
  IEmbeddedSwapApprovalFlowHost
>();

export function registerMarketSwapApprovalFlow(
  flowId: string,
  host: IEmbeddedSwapApprovalFlowHost = 'marketDetail',
) {
  activeMarketSwapApprovalFlowIds.set(flowId, host);
  return () => {
    activeMarketSwapApprovalFlowIds.delete(flowId);
  };
}

export function isMarketSwapApprovalFlowMounted(flowId?: string) {
  return Boolean(flowId && activeMarketSwapApprovalFlowIds.has(flowId));
}

export function isSwapApprovalFlowActive({
  isInSwapTab,
  isInMarketDetail,
  isInHomeTab,
  isHasSwapModal,
  isSwapModalOnTheTop,
  isStockFundingModal,
  hasModal,
  marketSwapApprovalFlowId,
}: ISwapNavigationContext & { marketSwapApprovalFlowId?: string }) {
  const embeddedFlowHost = marketSwapApprovalFlowId
    ? activeMarketSwapApprovalFlowIds.get(marketSwapApprovalFlowId)
    : undefined;
  // The Home column's approval is active only while the column shows: a
  // modal over Home (Settings, another Swap) or the Swap tab hides it, so the
  // approval falls back to the toast that resumes the trade.
  if (embeddedFlowHost === 'homeTab') {
    return isInHomeTab && !hasModal;
  }
  return (
    (isInSwapTab && !hasModal) ||
    ((!isInSwapTab || isStockFundingModal) &&
      isSwapModalOnTheTop &&
      isHasSwapModal) ||
    (isInMarketDetail &&
      isMarketSwapApprovalFlowMounted(marketSwapApprovalFlowId))
  );
}
