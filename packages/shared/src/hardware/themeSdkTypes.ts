import type {
  CoreApi,
  DeviceGetThemeResponse,
  DeviceResetThemeResponse,
  DeviceUploadThemeHeroIcons,
  DeviceUploadThemeParams,
  DeviceUploadThemeResponse,
} from '@onekeyfe/hd-core';

export const PRO2_THEME_HERO_ICON_SIZE = 255;
export const PRO2_THEME_HERO_ICON_RADIUS = 40;
export const PRO2_THEME_MANIFEST_MAX_SIZE = 4096;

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

export type IPro2ThemeHeroIcons = DeviceUploadThemeHeroIcons;
export type IDeviceUploadThemeParams = DeviceUploadThemeParams;
export type IDeviceGetThemeResponse = DeviceGetThemeResponse;
export type IDeviceUploadThemeResponse = DeviceUploadThemeResponse;
export type IDeviceResetThemeResponse = DeviceResetThemeResponse;
export type ICoreApiWithTheme = CoreApi;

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

export function hasThemeOverride(
  params: Partial<IDeviceUploadThemeParams>,
): boolean {
  const hasPortfolioOverride = params.portfolioGradient !== undefined;
  const hasHeroIcon = Boolean(
    params.heroIcons &&
    Object.values(params.heroIcons).some(
      (value) => typeof value === 'string' && value.length > 0,
    ),
  );
  return hasPortfolioOverride || hasHeroIcon;
}

export function getDeviceActiveThemeGuid(device?: {
  deviceStateInfo?: unknown;
}): string | null {
  const state = device?.deviceStateInfo as
    | { settings?: { themeGuid?: string | null } }
    | undefined;
  const themeGuid = state?.settings?.themeGuid;
  return typeof themeGuid === 'string' ? themeGuid : null;
}

export function hasThemeGuidCapability(device?: {
  deviceStateInfo?: unknown;
}): boolean {
  const state = device?.deviceStateInfo as
    | { settings?: Record<string, unknown> }
    | undefined;
  return Boolean(
    state?.settings &&
    typeof state.settings === 'object' &&
    (state.settings.themeGuid === null ||
      typeof state.settings.themeGuid === 'string'),
  );
}
