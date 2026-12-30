import type {
  IActiveTradeInstrument,
  ITradeRouteViewState,
} from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';

import { planTradeSubscriptions } from './subscriptionPlanner';

const baseInstrument: IActiveTradeInstrument = {
  mode: 'perp',
  coin: 'BTC',
  assetId: 0,
  universe: undefined,
};

const baseViewState: ITradeRouteViewState = {
  routeFocused: false,
  tokenSelectorOpen: false,
  tradeHistoryDetailsOpen: false,
  tokenSelectorTab: 'all',
  infoPanelTab: 'Positions',
  favoritesBarSpotActive: false,
  chartPanelsSpotActive: false,
  floatingChartPanelsSpotActive: false,
};

describe('planTradeSubscriptions', () => {
  it('reconciles order book demand independently of account subscriptions', () => {
    const plan = (desktopOrderBookCollapsed?: boolean) =>
      planTradeSubscriptions({
        activeInstrument: baseInstrument,
        hasAccount: true,
        viewState: {
          ...baseViewState,
          routeFocused: true,
          desktopOrderBookCollapsed,
        },
      });
    expect(plan().orderBookEnabled).toBe(true);
    expect(plan(true).orderBookEnabled).toBe(false);
    expect(plan(true).shouldSyncSubscriptions).toBe(true);
    expect(plan(true).spotEnabled).toBe(true);
    expect(plan(false).subscriptionStateKey).not.toBe(
      plan(true).subscriptionStateKey,
    );
  });

  it('keeps the shared book for visible depth, but releases a grouped book', () => {
    const plan = (nSigFigs: 4 | null) =>
      planTradeSubscriptions({
        activeInstrument: baseInstrument,
        hasAccount: false,
        orderBookOptions: { coin: 'BTC', assetId: 0, nSigFigs },
        viewState: {
          ...baseViewState,
          routeFocused: true,
          desktopOrderBookCollapsed: true,
          desktopDepthChartActive: true,
        },
      });
    expect(plan(null).orderBookEnabled).toBe(true);
    expect(plan(4).orderBookEnabled).toBe(false);
  });

  it('subscribes to marks on a perp-only screen when the account needs valuation', () => {
    expect(
      planTradeSubscriptions({
        activeInstrument: baseInstrument,
        hasAccount: true,
        balanceNeedsMarks: true,
        viewState: { ...baseViewState, routeFocused: true },
      }).spotAssetCtxsEnabled,
    ).toBe(true);
  });
  it('syncs spot ctxs while the mobile spot selector hides the route', () => {
    const plan = planTradeSubscriptions({
      activeInstrument: baseInstrument,
      hasAccount: true,
      orderBookOptions: { coin: 'BTC', assetId: 0 },
      viewState: {
        ...baseViewState,
        tokenSelectorOpen: true,
        tokenSelectorTab: 'spot',
      },
    });

    expect(plan.spotAssetCtxsEnabled).toBe(true);
    expect(plan.shouldSyncSubscriptions).toBe(true);
  });

  it('syncs spot ctxs for server-cased spot tab ids', () => {
    const plan = planTradeSubscriptions({
      activeInstrument: baseInstrument,
      hasAccount: true,
      orderBookOptions: { coin: 'BTC', assetId: 0 },
      viewState: {
        ...baseViewState,
        tokenSelectorOpen: true,
        tokenSelectorTab: ' Spot ',
      },
    });

    expect(plan.spotAssetCtxsEnabled).toBe(true);
    expect(plan.shouldSyncSubscriptions).toBe(true);
  });

  it('syncs spot ctxs while the mixed all selector is open', () => {
    const plan = planTradeSubscriptions({
      activeInstrument: baseInstrument,
      hasAccount: true,
      orderBookOptions: { coin: 'BTC', assetId: 0 },
      viewState: {
        ...baseViewState,
        tokenSelectorOpen: true,
        tokenSelectorTab: 'all',
      },
    });

    expect(plan.spotAssetCtxsEnabled).toBe(true);
    expect(plan.shouldSyncSubscriptions).toBe(true);
  });

  it('syncs spot ctxs for the mixed all selector on a focused desktop route', () => {
    const plan = planTradeSubscriptions({
      activeInstrument: baseInstrument,
      hasAccount: true,
      orderBookOptions: { coin: 'ETH', assetId: 1 },
      viewState: {
        ...baseViewState,
        routeFocused: true,
        tokenSelectorOpen: true,
        tokenSelectorTab: 'all',
      },
    });

    expect(plan.spotAssetCtxsEnabled).toBe(true);
    expect(plan.shouldSyncSubscriptions).toBe(true);
  });

  it('syncs a focused perp market before order book options arrive', () => {
    const plan = planTradeSubscriptions({
      activeInstrument: baseInstrument,
      hasAccount: true,
      viewState: {
        ...baseViewState,
        routeFocused: true,
      },
    });

    expect(plan.shouldSyncSubscriptions).toBe(true);
  });

  it('syncs a focused perp market while order book options lag behind the active coin', () => {
    const plan = planTradeSubscriptions({
      activeInstrument: baseInstrument,
      hasAccount: true,
      orderBookOptions: { coin: 'ETH', assetId: 1 },
      viewState: {
        ...baseViewState,
        routeFocused: true,
      },
    });

    expect(plan.shouldSyncSubscriptions).toBe(true);
  });

  it('does not sync subscriptions for a hidden perps-only selector tab', () => {
    const plan = planTradeSubscriptions({
      activeInstrument: baseInstrument,
      hasAccount: true,
      orderBookOptions: { coin: 'BTC', assetId: 0 },
      viewState: {
        ...baseViewState,
        tokenSelectorOpen: true,
        tokenSelectorTab: 'perps',
      },
    });

    expect(plan.spotAssetCtxsEnabled).toBe(false);
    expect(plan.shouldSyncSubscriptions).toBe(false);
  });

  it('keeps spot ctxs live while a split-view chart shows a spot token', () => {
    const viewState = { ...baseViewState, routeFocused: true };
    const plan = (chartPanelsSpotActive: boolean) =>
      planTradeSubscriptions({
        activeInstrument: baseInstrument,
        hasAccount: true,
        orderBookOptions: { coin: 'BTC', assetId: 0 },
        viewState: { ...viewState, chartPanelsSpotActive },
      });

    expect(plan(false).spotAssetCtxsEnabled).toBe(false);
    expect(plan(true).spotAssetCtxsEnabled).toBe(true);
    expect(plan(true).subscriptionStateKey).not.toBe(
      plan(false).subscriptionStateKey,
    );
  });

  it('keeps spot ctxs live while a floating window chart shows a spot token', () => {
    const plan = (floatingChartPanelsSpotActive: boolean) =>
      planTradeSubscriptions({
        activeInstrument: baseInstrument,
        hasAccount: true,
        orderBookOptions: { coin: 'BTC', assetId: 0 },
        // The window shows its charts wherever the page is.
        viewState: { ...baseViewState, floatingChartPanelsSpotActive },
      });

    expect(plan(false).spotAssetCtxsEnabled).toBe(false);
    expect(plan(true).spotAssetCtxsEnabled).toBe(true);
    expect(plan(true).subscriptionStateKey).not.toBe(
      plan(false).subscriptionStateKey,
    );
  });

  it('syncs off the route while the floating window is open, and only then', () => {
    const plan = (hasFloatingChart: boolean) =>
      planTradeSubscriptions({
        activeInstrument: baseInstrument,
        hasAccount: true,
        hasFloatingChart,
        orderBookOptions: { coin: 'BTC', assetId: 0 },
        viewState: baseViewState,
      });

    // The window's panels can start and stop showing spot tokens there.
    expect(plan(true).shouldSyncSubscriptions).toBe(true);
    expect(plan(false).shouldSyncSubscriptions).toBe(false);
  });

  it('changes the subscription state key when route-only subscription flags change', () => {
    const perpsOnlyPlan = planTradeSubscriptions({
      activeInstrument: baseInstrument,
      hasAccount: true,
      orderBookOptions: { coin: 'BTC', assetId: 0 },
      viewState: {
        ...baseViewState,
        routeFocused: true,
        tokenSelectorOpen: true,
        tokenSelectorTab: 'perps',
      },
    });
    const spotSelectorPlan = planTradeSubscriptions({
      activeInstrument: baseInstrument,
      hasAccount: true,
      orderBookOptions: { coin: 'BTC', assetId: 0 },
      viewState: {
        ...baseViewState,
        routeFocused: true,
        tokenSelectorOpen: true,
        tokenSelectorTab: 'spot',
      },
    });

    expect(perpsOnlyPlan.shouldSyncSubscriptions).toBe(true);
    expect(spotSelectorPlan.shouldSyncSubscriptions).toBe(true);
    expect(perpsOnlyPlan.spotAssetCtxsEnabled).toBe(false);
    expect(spotSelectorPlan.spotAssetCtxsEnabled).toBe(true);
    expect(perpsOnlyPlan.subscriptionStateKey).not.toBe(
      spotSelectorPlan.subscriptionStateKey,
    );
  });
});
