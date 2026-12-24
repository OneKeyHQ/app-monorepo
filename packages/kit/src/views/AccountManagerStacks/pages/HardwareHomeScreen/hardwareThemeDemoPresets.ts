// cspell:words Kuro Pitlane
import {
  type IDeviceUploadThemeParams,
  type IPro2ThemeHeroIcons,
  PRO2_THEME_HERO_ICON_SIZE,
} from '@onekeyhq/shared/src/hardware/themeSdkTypes';
import deviceHomeScreenUtils from '@onekeyhq/shared/src/utils/deviceHomeScreenUtils';

import BinanceGallery from './theme-demo-assets/binance-gallery.png';
import BinanceScan from './theme-demo-assets/binance-scan.png';
import BinanceSettings from './theme-demo-assets/binance-settings.png';
import KuroGallery from './theme-demo-assets/kuro-gallery.png';
import KuroScan from './theme-demo-assets/kuro-scan.png';
import KuroSettings from './theme-demo-assets/kuro-settings.png';
import NoirGallery from './theme-demo-assets/noir-gallery.png';
import NoirScan from './theme-demo-assets/noir-scan.png';
import NoirSettings from './theme-demo-assets/noir-settings.png';
import PitlaneGallery from './theme-demo-assets/pitlane-gallery.png';
import PitlaneScan from './theme-demo-assets/pitlane-scan.png';
import PitlaneSettings from './theme-demo-assets/pitlane-settings.png';
import SoftiesGallery from './theme-demo-assets/softies-gallery.png';
import SoftiesScan from './theme-demo-assets/softies-scan.png';
import SoftiesSettings from './theme-demo-assets/softies-settings.png';
import StudioGallery from './theme-demo-assets/studio-gallery.png';
import StudioScan from './theme-demo-assets/studio-scan.png';
import StudioSettings from './theme-demo-assets/studio-settings.png';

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
    icons: [SoftiesScan, SoftiesGallery, SoftiesSettings],
  },
  noir: {
    zh: '墨黑',
    en: 'Noir',
    main: '#F3F3F5',
    soft: '#B9BBC1',
    icons: [NoirScan, NoirGallery, NoirSettings],
  },
  studio: {
    zh: '键帽',
    en: 'Studio',
    main: '#FF6B0B',
    soft: '#E4DBCF',
    icons: [StudioScan, StudioGallery, StudioSettings],
  },
  kuro: {
    zh: '黑猫',
    en: 'Kuro',
    main: '#FFDF60',
    soft: '#94CFF1',
    icons: [KuroScan, KuroGallery, KuroSettings],
  },
  pitlane: {
    zh: '赛车',
    en: 'Pit Lane',
    main: '#FF4329',
    soft: '#FFF1D9',
    icons: [PitlaneScan, PitlaneGallery, PitlaneSettings],
  },
  binance: {
    zh: '币安',
    en: 'Binance',
    main: '#FCD535',
    soft: '#F9E9A3',
    icons: [BinanceScan, BinanceGallery, BinanceSettings],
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

// A preset keeps its package identity across reconnects and locked reads.
export const themeGuidById: Record<IThemeDemoId, string> = {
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

export function presetForGuid(guid: string | null | undefined) {
  return themeIds.find((id) => themeGuidById[id] === guid);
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
  iconSize: { width: number; height: number } = {
    width: PRO2_THEME_HERO_ICON_SIZE,
    height: PRO2_THEME_HERO_ICON_SIZE,
  },
): Promise<IDeviceUploadThemeParams> {
  const option = themeOptions[themeId];

  let heroIcons: IPro2ThemeHeroIcons | undefined;
  if ('icons' in option) {
    const [scanAsset, galleryAsset, settingsAsset] = option.icons;
    const [scanBase64, nftGalleryBase64, settingsBase64] = await Promise.all([
      deviceHomeScreenUtils.buildCustomThemeIconBase64({
        url: scanAsset,
        sizeInfo: iconSize,
      }),
      deviceHomeScreenUtils.buildCustomThemeIconBase64({
        url: galleryAsset,
        sizeInfo: iconSize,
      }),
      deviceHomeScreenUtils.buildCustomThemeIconBase64({
        url: settingsAsset,
        sizeInfo: iconSize,
      }),
    ]);
    heroIcons = {
      scan: scanBase64,
      nftGallery: nftGalleryBase64,
      settings: settingsBase64,
    };
  }

  return {
    guid: themeGuidById[themeId],
    name: option.en,
    version: '1.0',
    portfolioGradient: themeId !== 'noir' && themeId !== 'studio',
    ...(heroIcons ? { heroIcons } : {}),
  };
}
