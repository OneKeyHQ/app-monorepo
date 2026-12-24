import {
  getDeviceActiveThemeGuid,
  hasThemeGuidCapability,
  hasThemeOverride,
  isValidHexRgb888,
  normalizeHexRgb888,
} from './themeSdkTypes';

describe('themeSdkTypes helpers', () => {
  it('validates and normalizes #RRGGBB hex colors', () => {
    expect(isValidHexRgb888(' #FF852F ')).toBe(true);
    expect(isValidHexRgb888('#abc')).toBe(false);
    expect(isValidHexRgb888('ff852f')).toBe(false);
    expect(normalizeHexRgb888(' #FF852F ')).toBe('#ff852f');
  });

  it('requires at least one hero icon or portfolio style override', () => {
    expect(hasThemeOverride({})).toBe(false);
    expect(hasThemeOverride({ guid: 'only-guid' })).toBe(false);
    expect(hasThemeOverride({ heroIcons: { settings: '' } })).toBe(false);
    expect(hasThemeOverride({ portfolioGradient: false })).toBe(true);
    expect(hasThemeOverride({ heroIcons: { scan: 'QUJD' } })).toBe(true);
  });

  it('reads active themeGuid and capability from deviceStateInfo.settings', () => {
    expect(getDeviceActiveThemeGuid(undefined)).toBeNull();
    expect(hasThemeGuidCapability(undefined)).toBe(false);
    expect(hasThemeGuidCapability({ deviceStateInfo: {} })).toBe(false);
    expect(
      hasThemeGuidCapability({
        deviceStateInfo: { settings: { themeGuid: null } },
      }),
    ).toBe(true);
    expect(
      getDeviceActiveThemeGuid({
        deviceStateInfo: { settings: { themeGuid: null } },
      }),
    ).toBeNull();
    expect(
      getDeviceActiveThemeGuid({
        deviceStateInfo: {
          settings: { themeGuid: 'b86cc246-33e2-4c55-a56a-daedf8f0354f' },
        },
      }),
    ).toBe('b86cc246-33e2-4c55-a56a-daedf8f0354f');
  });
});
