import { ETabRoutes } from '@onekeyhq/shared/src/routes';
import { EModalPerpRoutes } from '@onekeyhq/shared/src/routes/perp';

import {
  getPerpTwoColumnLayout,
  isPerpTabBarHidden,
} from './perpTabLayoutState';

const base = {
  isTwoColumn: true,
  hasVisitedTab: true,
  topRouteName: ETabRoutes.Perp as string,
};

describe('getPerpTwoColumnLayout', () => {
  it('does not mount the chart before the tab is first opened', () => {
    expect(getPerpTwoColumnLayout({ ...base, hasVisitedTab: false })).toEqual({
      mountChart: false,
      showChart: false,
    });
  });

  it.each([
    ETabRoutes.Perp,
    EModalPerpRoutes.MobilePerpSimpleMarket,
    EModalPerpRoutes.MobilePerpSimpleOrder,
  ])('shows the chart beside %s', (topRouteName) => {
    expect(getPerpTwoColumnLayout({ ...base, topRouteName })).toEqual({
      mountChart: true,
      showChart: true,
    });
  });

  it('keeps the chart mounted but hidden over other pages', () => {
    expect(
      getPerpTwoColumnLayout({
        ...base,
        topRouteName: EModalPerpRoutes.MobilePortfolioPage,
      }),
    ).toEqual({ mountChart: true, showChart: false });
  });

  it('is a single column outside the two-column window', () => {
    expect(getPerpTwoColumnLayout({ ...base, isTwoColumn: false })).toEqual({
      mountChart: false,
      showChart: false,
    });
  });
});

describe('isPerpTabBarHidden', () => {
  const page = {
    isTabFocused: true,
    topRouteName: ETabRoutes.Perp as string,
    isChartWide: false,
  };

  it('keeps the tab bar under the Perps home and its chart', () => {
    expect(isPerpTabBarHidden(page)).toBe(false);
  });

  it('hides the tab bar while the chart has the window', () => {
    expect(isPerpTabBarHidden({ ...page, isChartWide: true })).toBe(true);
  });

  it.each([
    EModalPerpRoutes.MobilePerpSimpleMarket,
    EModalPerpRoutes.MobilePerpSimpleOrder,
  ])('clears the tab bar off the buttons of %s', (topRouteName) => {
    expect(isPerpTabBarHidden({ ...page, topRouteName })).toBe(true);
  });

  it('leaves the tab bar alone while another tab is focused', () => {
    expect(
      isPerpTabBarHidden({
        isTabFocused: false,
        topRouteName: EModalPerpRoutes.MobilePerpSimpleOrder,
        isChartWide: true,
      }),
    ).toBe(false);
  });
});
