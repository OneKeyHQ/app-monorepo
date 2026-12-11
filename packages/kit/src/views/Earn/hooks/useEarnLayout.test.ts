import { getEarnAnalyticsLayout } from './useEarnLayout';

jest.mock('@onekeyhq/components', () => ({
  useIsWebHorizontalLayout: () => false,
  useMedia: () => ({ gtLg: false }),
}));

// 12-06 G5.6: the funnel events read D in the desktop-design window and P on
// native and in non-native windows below 768 px
it('names the design an Earn event happened in', () => {
  expect(getEarnAnalyticsLayout(true)).toBe('D');
  expect(getEarnAnalyticsLayout(false)).toBe('P');
});
