// cspell:words Kuro Pitlane
import {
  type IDeviceUploadThemeParams,
  PRO2_THEME_HERO_ICON_SIZE,
  PRO2_THEME_HERO_ICON_SLOTS,
} from '@onekeyhq/shared/src/hardware/themeSdkTypes';
import deviceHomeScreenUtils from '@onekeyhq/shared/src/utils/deviceHomeScreenUtils';

import { themeHeroIcons } from './hardwareThemeDemoIcons';

function previewIcons(id: keyof typeof themeHeroIcons) {
  const { scan, nftGallery, settings } = themeHeroIcons[id];
  return [scan, nftGallery, settings];
}

export const themeOptions = {
  default: { zh: '默认', en: 'Default', main: '#466BC1', soft: '#BC9CD4' },
  orange: {
    zh: '初日橘',
    en: 'Horizon Orange',
    main: '#FF852F',
    soft: '#FFBF83',
  },
  green: { zh: '苔绿', en: 'Moss Green', main: '#B5E76B', soft: '#D7F3AD' },
  pink: { zh: '樱粉', en: 'Blossom Pink', main: '#FF91B3', soft: '#FFC6D5' },
  aqua: { zh: '海盐青', en: 'Sea Glass', main: '#53D9D0', soft: '#A6EEE5' },
  lilac: { zh: '丁香紫', en: 'Lilac', main: '#B59AFB', soft: '#DCCBFF' },
  butter: {
    zh: '奶油黄',
    en: 'Butter Yellow',
    main: '#F5DB7D',
    soft: '#FFF0B3',
  },
  cherry: {
    zh: '黑樱桃红',
    en: 'Black Cherry',
    main: '#83253F',
    soft: '#A54761',
  },
  softies: {
    zh: '软糖',
    en: 'Softies',
    main: '#F6AFC8',
    soft: '#C0ADF9',
    icons: previewIcons('softies'),
  },
  noir: {
    zh: '墨黑',
    en: 'Noir',
    main: '#F3F3F5',
    soft: '#B9BBC1',
    icons: previewIcons('noir'),
  },
  studio: {
    zh: '键帽',
    en: 'Studio',
    main: '#FF6B0B',
    soft: '#E4DBCF',
    icons: previewIcons('studio'),
  },
  kuro: {
    zh: '黑猫',
    en: 'Kuro',
    main: '#FFDF60',
    soft: '#94CFF1',
    icons: previewIcons('kuro'),
  },
  pitlane: {
    zh: '赛车',
    en: 'Pit Lane',
    main: '#FF4329',
    soft: '#FFF1D9',
    icons: previewIcons('pitlane'),
  },
  binance: {
    zh: '币安',
    en: 'Binance',
    main: '#FCD535',
    soft: '#F9E9A3',
    icons: previewIcons('binance'),
  },
} as const;

export type IThemeDemoId = keyof typeof themeOptions;

export const themeIds = Object.keys(themeOptions) as IThemeDemoId[];

export const colorThemeIds = themeIds.filter(
  (id) => !('icons' in themeOptions[id]),
);
export const featuredThemeIds = themeIds.filter(
  (id) => 'icons' in themeOptions[id],
);

// Resolve installed 1.0 packages for display. The device requires a new GUID for an upgrade.
const legacyThemeGuidById: Record<IThemeDemoId, string> = {
  default: '',
  orange: 'b86cc246-33e2-4c55-a56a-daedf8f0354f',
  green: 'fe7d80f9-6d12-4b26-b714-3ce88490a4b2',
  pink: '741946e6-fe68-40f7-b7dd-ca243f001587',
  aqua: '926f2c60-29cc-4527-b1e8-99c026d11547',
  lilac: '80e8d665-c949-4f6a-ad83-69fcfac5260b',
  butter: 'f8ecdf45-fae9-4ba7-ab88-3284921c6c4f',
  cherry: 'be962615-2af4-4dc9-8de6-27e484e9e8b3',
  softies: 'd6d6c0a7-9bcd-46bd-8f7a-19b2c046af82',
  noir: '94a8cafb-2c87-4a01-9409-867c6b323513',
  studio: 'cf32c9fa-ac57-4058-9698-5eec741dee6a',
  kuro: '4a983733-21f0-4d85-9f66-24e65867c1ba',
  pitlane: 'ae8191b9-e29e-425d-8c1d-5cb29073eb91',
  binance: 'ed417da6-3b72-4df5-aadc-97a07bb7cd21',
};

export const themeGuidById: Record<IThemeDemoId, string> = {
  default: '',
  orange: '22cbbb74-0029-42f0-b7de-fac0d98d971c',
  green: '77b3f2ce-135a-4064-a868-59bdfbe2cb29',
  pink: 'ffe4a253-274e-405c-b33e-0b2d8d2b6e0d',
  aqua: '02fb420a-b95f-440c-9d73-fdb50d9dd8d0',
  lilac: 'cf617e54-576d-480b-8ea7-1bca4091cc2e',
  butter: 'b935ea52-481f-4a42-827c-720490824c47',
  cherry: '3567f3b0-67a8-4166-9da5-ae483b9dd504',
  softies: 'cc85a186-c843-4c63-bff6-b15c111c7bc9',
  noir: '77822b2f-1b32-4b9d-9b03-bfeb7d322ee1',
  studio: 'a535d16e-ea4a-40a8-99a1-d225279100dd',
  kuro: 'feb17006-2d29-46ea-a8e9-2dc2dcc9f9c6',
  pitlane: '019cf13e-e4f9-4457-aaa3-eacb33fba421',
  binance: 'f8802927-4fcc-4a03-aef9-1882b7dc062e',
};

export function presetForGuid(guid: string | null | undefined) {
  return themeIds.find(
    (id) => themeGuidById[id] === guid || legacyThemeGuidById[id] === guid,
  );
}

export function resolveThemeDemoId(
  themeId?: string | null,
): IThemeDemoId | undefined {
  if (!themeId) {
    return undefined;
  }
  const trimmed = themeId.trim();
  if (!trimmed) {
    return undefined;
  }
  if (trimmed in themeOptions) {
    return trimmed as IThemeDemoId;
  }
  return presetForGuid(trimmed);
}

export async function buildThemeUploadParamsForPreset(
  themeId: Exclude<IThemeDemoId, 'default'>,
  iconSize: { width: number; height: number; radius?: number } = {
    width: PRO2_THEME_HERO_ICON_SIZE,
    height: PRO2_THEME_HERO_ICON_SIZE,
  },
): Promise<IDeviceUploadThemeParams> {
  const option = themeOptions[themeId];
  const assets = themeHeroIcons[themeId];
  const heroIcons = Object.fromEntries(
    await Promise.all(
      PRO2_THEME_HERO_ICON_SLOTS.map(async (slot) => {
        const data = await deviceHomeScreenUtils.buildCustomThemeIconBase64({
          url: assets[slot],
          sizeInfo: iconSize,
        });
        return [slot, data] as const;
      }),
    ),
  );

  return {
    guid: themeGuidById[themeId],
    name: option.en,
    version: '1.1',
    portfolioGradient: themeId !== 'noir' && themeId !== 'studio',
    heroIcons,
  };
}
