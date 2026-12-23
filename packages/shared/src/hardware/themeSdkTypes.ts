import type { CommonParams, CoreApi, Response } from '@onekeyfe/hd-core';

export const PRO2_THEME_HERO_ICON_SIZE = 255;
export const PRO2_THEME_HERO_ICON_RADIUS = 40;
export const PRO2_THEME_PORTFOLIO_COLOR_COUNT = 5;
export const PRO2_THEME_MANIFEST_MAX_SIZE = 2048;

export const PRO2_THEME_HERO_ICON_SLOTS = [
  'securityKeys',
  'receive',
  'connectWallet',
  'scan',
  'nftGallery',
  'settings',
  'backUp',
  'findMy',
  'tips',
] as const;

export type IPro2ThemeHeroIconKey = (typeof PRO2_THEME_HERO_ICON_SLOTS)[number];

export type IPro2ThemeColorInput = number | string;

export type IPro2ThemePortfolioColors = [
  IPro2ThemeColorInput,
  IPro2ThemeColorInput,
  IPro2ThemeColorInput,
  IPro2ThemeColorInput,
  IPro2ThemeColorInput,
];

export type IPro2ThemeHeroIcons = Partial<
  Record<IPro2ThemeHeroIconKey, string>
>;

export type IDeviceUploadThemeParams = {
  id?: string;
  portfolioColors?: IPro2ThemePortfolioColors;
  portfolioOtherColor?: IPro2ThemeColorInput;
  portfolioGradient?: boolean;
  heroIcons?: IPro2ThemeHeroIcons;
  chunkSize?: number;
  timeoutMs?: number;
};

export type IPro2ThemeManifest = {
  v: 1;
  id?: string;
  portfolioColors?: [number, number, number, number, number];
  portfolioOtherColor?: number;
  portfolioGradient?: boolean;
};

export type IDeviceGetThemeParams = {
  unlockOnLocked?: boolean;
  timeoutMs?: number;
};

export type IDeviceGetThemeResponse = {
  active: boolean;
  themePath: string | null;
  themeId: string | null;
  manifest: IPro2ThemeManifest | null;
  manifestPresent: boolean;
  unlocked: boolean;
};

export type IDeviceUploadThemeResponse = {
  path: string;
  themePath: string | null;
  size: number;
  entries: string[];
  manifest?: IPro2ThemeManifest;
  message?: string;
};

export type IDeviceResetThemeParams = {
  timeoutMs?: number;
};

export type IDeviceResetThemeResponse = {
  themePath: string | null;
  message?: string;
};

export type ICoreApiWithTheme = CoreApi & {
  deviceGetTheme?: (
    connectId: string,
    params?: CommonParams & IDeviceGetThemeParams,
  ) => Response<IDeviceGetThemeResponse>;
  deviceUploadTheme?: (
    connectId: string,
    params: CommonParams & IDeviceUploadThemeParams,
  ) => Response<IDeviceUploadThemeResponse>;
  deviceResetTheme?: (
    connectId: string,
    params?: CommonParams & IDeviceResetThemeParams,
  ) => Response<IDeviceResetThemeResponse>;
};

export type ICoreSdkModuleWithTheme = {
  getThemeIconSize?: (params: {
    deviceType: string;
  }) => { width: number; height: number; radius?: number } | undefined;
};

const HEX_RGB888_RE = /^#[0-9a-fA-F]{6}$/;

export function isValidHexRgb888(value: string): boolean {
  return HEX_RGB888_RE.test(value.trim());
}

export function normalizeHexRgb888(value: string): string {
  return value.trim().toLowerCase();
}

export function hasThemeOverride(params: IDeviceUploadThemeParams): boolean {
  const hasPortfolioOverride =
    params.portfolioColors !== undefined ||
    params.portfolioOtherColor !== undefined ||
    params.portfolioGradient !== undefined;
  const hasHeroIcon = Boolean(
    params.heroIcons &&
    Object.values(params.heroIcons).some(
      (value) => typeof value === 'string' && value.length > 0,
    ),
  );
  return hasPortfolioOverride || hasHeroIcon;
}

export function getDeviceActiveThemePath(device?: {
  deviceStateInfo?: unknown;
}): string | null {
  const state = device?.deviceStateInfo as
    | { settings?: { themePath?: string | null } }
    | undefined;
  const themePath = state?.settings?.themePath;
  return typeof themePath === 'string' ? themePath : null;
}

export function hasThemePathCapability(device?: {
  deviceStateInfo?: unknown;
}): boolean {
  const state = device?.deviceStateInfo as
    | { settings?: Record<string, unknown> }
    | undefined;
  return Boolean(
    state?.settings &&
    typeof state.settings === 'object' &&
    'themePath' in state.settings,
  );
}
