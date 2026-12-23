import {
  getDeviceActiveThemePath,
  hasThemeOverride,
  hasThemePathCapability,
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
    expect(hasThemeOverride({ id: 'only-id' })).toBe(false);
    expect(hasThemeOverride({ heroIcons: { settings: '' } })).toBe(false);
    expect(hasThemeOverride({ portfolioGradient: false })).toBe(true);
    expect(hasThemeOverride({ portfolioOtherColor: '#a58470' })).toBe(true);
    expect(
      hasThemeOverride({
        portfolioColors: [
          '#ff852f',
          '#ffcc91',
          '#d65d20',
          '#ffe9c9',
          '#a34418',
        ],
      }),
    ).toBe(true);
    expect(hasThemeOverride({ heroIcons: { scan: 'QUJD' } })).toBe(true);
  });

  it('reads active themePath and capability from deviceStateInfo.settings', () => {
    expect(getDeviceActiveThemePath(undefined)).toBeNull();
    expect(hasThemePathCapability(undefined)).toBe(false);
    expect(hasThemePathCapability({ deviceStateInfo: {} })).toBe(false);
    expect(
      hasThemePathCapability({
        deviceStateInfo: { settings: { themePath: null } },
      }),
    ).toBe(true);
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
