import {
  flattenTradingViewSettingsThemeColor,
  getTradingViewSettingsThemeColorHex,
} from './TradingViewSettingsThemeColors';

import type { ITradingViewSettingsThemeColorMap } from './TradingViewSettingsThemeColors';

describe('TradingView settings theme colors', () => {
  it('flattens semantic alpha colors against the chart background', () => {
    expect(flattenTradingViewSettingsThemeColor('#008f4acf', '#ffffff')).toBe(
      '#30a46c',
    );
    expect(flattenTradingViewSettingsThemeColor('#db0007b7', '#ffffff')).toBe(
      '#e5484d',
    );
  });

  it('uses the active dark background when flattening dark theme colors', () => {
    expect(flattenTradingViewSettingsThemeColor('#44ffa49e', '#0f0f0f')).toBe(
      '#30a46b',
    );
    expect(flattenTradingViewSettingsThemeColor('#fe4e54e4', '#0f0f0f')).toBe(
      '#e5474d',
    );
  });

  it('gives the opaque hex form of a theme color and nothing for other values', () => {
    const themeColors = {
      $red9: '#e5484d',
      $bgApp: 'rgb(15, 15, 15)',
      $blue3: '#0077ff3a',
      $neutral9: 'not a color',
    } as unknown as ITradingViewSettingsThemeColorMap;

    expect(getTradingViewSettingsThemeColorHex('$red9', themeColors)).toBe(
      '#E5484D',
    );
    expect(getTradingViewSettingsThemeColorHex('$bgApp', themeColors)).toBe(
      '#0F0F0F',
    );
    expect(getTradingViewSettingsThemeColorHex('$blue3', themeColors)).toBe(
      '#0077FF',
    );
    for (const color of ['$neutral9', '$green9', '#E5484D', 'constructor'])
      expect(
        getTradingViewSettingsThemeColorHex(color, themeColors),
      ).toBeUndefined();
  });

  it('preserves opaque and unsupported color values', () => {
    expect(flattenTradingViewSettingsThemeColor('#ABCDEF', '#ffffff')).toBe(
      '#ABCDEF',
    );
    expect(flattenTradingViewSettingsThemeColor('$green9', '#ffffff')).toBe(
      '$green9',
    );
  });
});
