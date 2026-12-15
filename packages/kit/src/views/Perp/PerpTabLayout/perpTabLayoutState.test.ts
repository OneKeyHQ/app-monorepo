import { ETabRoutes } from '@onekeyhq/shared/src/routes';
import { EModalPerpRoutes } from '@onekeyhq/shared/src/routes/perp';

import { getPerpTwoColumnLayout } from './perpTabLayoutState';

const base = {
  isTwoColumn: true,
  hasVisitedTab: true,
  isTabFocused: true,
  topRouteName: ETabRoutes.Perp as string,
  isFullscreen: false,
};

describe('getPerpTwoColumnLayout', () => {
  it('does not mount the chart before the tab is first opened', () => {
    expect(
      getPerpTwoColumnLayout({ ...base, hasVisitedTab: false }).mountChart,
    ).toBe(false);
  });

  it('shows the chart beside the Perps home', () => {
    expect(getPerpTwoColumnLayout(base)).toEqual({
      mountChart: true,
      showChart: true,
      showLeft: true,
      hideTabBar: false,
    });
  });

  it('shows the chart beside the simple market page', () => {
    expect(
      getPerpTwoColumnLayout({
        ...base,
        topRouteName: EModalPerpRoutes.MobilePerpSimpleMarket,
      }).showChart,
    ).toBe(true);
  });

  it('keeps the chart mounted but hidden over other pages', () => {
    const layout = getPerpTwoColumnLayout({
      ...base,
      topRouteName: EModalPerpRoutes.MobilePortfolioPage,
    });
    expect(layout.showChart).toBe(false);
    expect(layout.mountChart).toBe(true);
    expect(layout.showLeft).toBe(true);
  });

  it('hides the left column and the tab bar in fullscreen', () => {
    expect(getPerpTwoColumnLayout({ ...base, isFullscreen: true })).toEqual({
      mountChart: true,
      showChart: true,
      showLeft: false,
      hideTabBar: true,
    });
  });

  it.each([
    EModalPerpRoutes.MobilePerpSimpleMarket,
    EModalPerpRoutes.MobilePerpSimpleOrder,
  ])('clears the tab bar off the buttons of %s, also in portrait', (name) => {
    const page = { ...base, topRouteName: name };
    expect(getPerpTwoColumnLayout(page).hideTabBar).toBe(true);
    expect(
      getPerpTwoColumnLayout({ ...page, isTwoColumn: false }).hideTabBar,
    ).toBe(true);
    expect(
      getPerpTwoColumnLayout({ ...page, isTabFocused: false }).hideTabBar,
    ).toBe(false);
  });

  it('keeps the tab bar when fullscreen but another tab is focused', () => {
    expect(
      getPerpTwoColumnLayout({
        ...base,
        isFullscreen: true,
        isTabFocused: false,
      }).hideTabBar,
    ).toBe(false);
  });

  it('is a single column outside the two-column window', () => {
    const layout = getPerpTwoColumnLayout({
      ...base,
      isTwoColumn: false,
      isFullscreen: true,
    });
    expect(layout.mountChart).toBe(false);
    expect(layout.showChart).toBe(false);
    expect(layout.showLeft).toBe(true);
    expect(layout.hideTabBar).toBe(false);
  });
});
