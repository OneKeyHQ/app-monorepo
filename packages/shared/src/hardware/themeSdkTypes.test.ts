import {
  getDeviceActiveThemePath,
  hasThemeOverride,
  isValidHexRgb888,
  normalizeHexRgb888,
} from './themeSdkTypes';

describe('themeSdkTypes helpers', () => {
  it('validates and normalizes #RRGGBB hex colors', () => {
    expect(isValidHexRgb888(' #10B981 ')).toBe(true);
    expect(isValidHexRgb888('#abc')).toBe(false);
    expect(isValidHexRgb888('10b981')).toBe(false);
    expect(normalizeHexRgb888(' #10B981 ')).toBe('#10b981');
  });

  it('requires at least one hero icon or portfolio style override', () => {
    expect(hasThemeOverride({})).toBe(false);
    expect(hasThemeOverride({ id: 'only-id' })).toBe(false);
    expect(hasThemeOverride({ heroIcons: { settings: '' } })).toBe(false);
    expect(hasThemeOverride({ portfolioGradient: false })).toBe(true);
    expect(hasThemeOverride({ portfolioOtherColor: '#64748b' })).toBe(true);
    expect(
      hasThemeOverride({
        portfolioColors: [
          '#10b981',
          '#06b6d4',
          '#3b82f6',
          '#8b5cf6',
          '#f59e0b',
        ],
      }),
    ).toBe(true);
    expect(hasThemeOverride({ heroIcons: { receive: 'QUJD' } })).toBe(true);
  });

  it('reads active themePath from deviceStateInfo.settings', () => {
    expect(getDeviceActiveThemePath(undefined)).toBeNull();
    expect(getDeviceActiveThemePath({ deviceStateInfo: {} })).toBeNull();
    expect(
      getDeviceActiveThemePath({
        deviceStateInfo: { settings: { themePath: null } },
      }),
    ).toBeNull();
    expect(
      getDeviceActiveThemePath({
        deviceStateInfo: {
          settings: { themePath: 'vol1:/theme/theme.json' },
        },
      }),
    ).toBe('vol1:/theme/theme.json');
  });
});
