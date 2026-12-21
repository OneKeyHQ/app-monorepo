import { ETabMarketRoutes } from '@onekeyhq/shared/src/routes';

import {
  isMarketDetailRoute,
  isSwapApprovalFlowActive,
  registerMarketSwapApprovalFlow,
} from './swapNavigationUtils';

const baseNavigationContext = {
  isInSwapTab: false,
  isInMarketDetail: false,
  isInHomeTab: false,
  isHasSwapModal: false,
  isSwapModalOnTheTop: false,
  hasModal: false,
};

describe('isMarketDetailRoute', () => {
  it.each([
    ETabMarketRoutes.MarketDetail,
    ETabMarketRoutes.MarketDetailV2,
    ETabMarketRoutes.MarketStockDetail,
    ETabMarketRoutes.MarketNativeDetail,
  ])('treats %s as a Market detail route', (routeName) => {
    expect(isMarketDetailRoute(routeName)).toBe(true);
  });

  it('treats non-detail Market routes and empty values as not Market detail', () => {
    expect(isMarketDetailRoute(ETabMarketRoutes.TabMarket)).toBe(false);
    expect(isMarketDetailRoute(ETabMarketRoutes.MarketBannerDetail)).toBe(
      false,
    );
    expect(isMarketDetailRoute(undefined)).toBe(false);
  });
});

describe('isSwapApprovalFlowActive', () => {
  it('keeps the existing active Swap page behavior', () => {
    expect(
      isSwapApprovalFlowActive({
        ...baseNavigationContext,
        isInSwapTab: true,
      }),
    ).toBe(true);
  });

  it('keeps the existing topmost Swap modal behavior', () => {
    expect(
      isSwapApprovalFlowActive({
        ...baseNavigationContext,
        isHasSwapModal: true,
        isSwapModalOnTheTop: true,
        hasModal: true,
      }),
    ).toBe(true);
  });

  it('keeps funding active over the Trade tab, but not while covered by another modal', () => {
    const funding = {
      ...baseNavigationContext,
      isInSwapTab: true,
      isHasSwapModal: true,
      isStockFundingModal: true,
      isSwapModalOnTheTop: true,
      hasModal: true,
    };
    expect(isSwapApprovalFlowActive(funding)).toBe(true);
    expect(
      isSwapApprovalFlowActive({ ...funding, isSwapModalOnTheTop: false }),
    ).toBe(false);
  });

  it('treats a mounted Market embedded approval flow as active', () => {
    const unregister = registerMarketSwapApprovalFlow('market-flow-1');
    expect(
      isSwapApprovalFlowActive({
        ...baseNavigationContext,
        isInMarketDetail: true,
        hasModal: true,
        marketSwapApprovalFlowId: 'market-flow-1',
      }),
    ).toBe(true);
    unregister();
  });

  it('does not treat a Market modal approval as an embedded flow', () => {
    expect(
      isSwapApprovalFlowActive({
        ...baseNavigationContext,
        isInMarketDetail: true,
        hasModal: true,
      }),
    ).toBe(false);
  });

  it('allows recovery after the originating Market flow unmounts', () => {
    const unregister = registerMarketSwapApprovalFlow('market-flow-1');
    unregister();
    expect(
      isSwapApprovalFlowActive({
        ...baseNavigationContext,
        hasModal: true,
        marketSwapApprovalFlowId: 'market-flow-1',
      }),
    ).toBe(false);
  });

  it('does not let another mounted Market flow consume the approval', () => {
    const unregister = registerMarketSwapApprovalFlow('market-flow-2');
    expect(
      isSwapApprovalFlowActive({
        ...baseNavigationContext,
        isInMarketDetail: true,
        marketSwapApprovalFlowId: 'market-flow-1',
      }),
    ).toBe(false);
    unregister();
  });

  it('allows recovery after switching away from a cached Market detail', () => {
    const unregister = registerMarketSwapApprovalFlow('market-flow-1');
    expect(
      isSwapApprovalFlowActive({
        ...baseNavigationContext,
        marketSwapApprovalFlowId: 'market-flow-1',
      }),
    ).toBe(false);
    unregister();
  });

  it('treats the home trade column flow as active on the Wallet home', () => {
    const unregister = registerMarketSwapApprovalFlow('home-flow-1', 'homeTab');
    expect(
      isSwapApprovalFlowActive({
        ...baseNavigationContext,
        isInHomeTab: true,
        marketSwapApprovalFlowId: 'home-flow-1',
      }),
    ).toBe(true);
    unregister();
    expect(
      isSwapApprovalFlowActive({
        ...baseNavigationContext,
        isInHomeTab: true,
        marketSwapApprovalFlowId: 'home-flow-1',
      }),
    ).toBe(false);
  });

  it('does not treat the home trade column as active under another Swap', () => {
    const unregister = registerMarketSwapApprovalFlow(
      'home-flow-hidden',
      'homeTab',
    );
    expect(
      isSwapApprovalFlowActive({
        ...baseNavigationContext,
        isInHomeTab: true,
        hasModal: true,
        isHasSwapModal: true,
        isSwapModalOnTheTop: true,
        marketSwapApprovalFlowId: 'home-flow-hidden',
      }),
    ).toBe(false);
    expect(
      isSwapApprovalFlowActive({
        ...baseNavigationContext,
        isInSwapTab: true,
        marketSwapApprovalFlowId: 'home-flow-hidden',
      }),
    ).toBe(false);
    unregister();
  });

  it('does not treat the home trade column as active under a modal', () => {
    const unregister = registerMarketSwapApprovalFlow(
      'home-flow-covered',
      'homeTab',
    );
    expect(
      isSwapApprovalFlowActive({
        ...baseNavigationContext,
        isInHomeTab: true,
        hasModal: true,
        marketSwapApprovalFlowId: 'home-flow-covered',
      }),
    ).toBe(false);
    unregister();
  });

  it('keeps each embedded flow to the page that shows it', () => {
    const unregisterHome = registerMarketSwapApprovalFlow(
      'home-flow-2',
      'homeTab',
    );
    const unregisterMarket = registerMarketSwapApprovalFlow('market-flow-3');
    expect(
      isSwapApprovalFlowActive({
        ...baseNavigationContext,
        isInMarketDetail: true,
        marketSwapApprovalFlowId: 'home-flow-2',
      }),
    ).toBe(false);
    expect(
      isSwapApprovalFlowActive({
        ...baseNavigationContext,
        isInHomeTab: true,
        marketSwapApprovalFlowId: 'market-flow-3',
      }),
    ).toBe(false);
    unregisterHome();
    unregisterMarket();
  });
});
