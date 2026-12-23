// cspell:words Kuro Pitlane
import {
  type IDeviceUploadThemeParams,
  type IPro2ThemeHeroIcons,
  type IPro2ThemePortfolioColors,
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

type IPresetPortfolioPalette = {
  portfolioColors: IPro2ThemePortfolioColors;
  portfolioOtherColor: string;
  portfolioGradient: boolean;
};

const PRESET_PORTFOLIO_PALETTES: Record<
  Exclude<IThemeDemoId, 'default'>,
  IPresetPortfolioPalette
> = {
  orange: {
    portfolioColors: ['#FF852F', '#FFCC91', '#D65D20', '#FFE9C9', '#A34418'],
    portfolioOtherColor: '#A58470',
    portfolioGradient: true,
  },
  green: {
    portfolioColors: ['#B5E76B', '#DAF6AC', '#77B346', '#F0FBD8', '#4D853A'],
    portfolioOtherColor: '#8A9A7A',
    portfolioGradient: true,
  },
  pink: {
    portfolioColors: ['#FF91B3', '#FFD0E1', '#DD588B', '#FFE9F0', '#A83C69'],
    portfolioOtherColor: '#A58291',
    portfolioGradient: true,
  },
  aqua: {
    portfolioColors: ['#53D9D0', '#ACF2E8', '#27A9AB', '#DDFBF6', '#327C85'],
    portfolioOtherColor: '#7C999C',
    portfolioGradient: true,
  },
  lilac: {
    portfolioColors: ['#B59AFB', '#D6C0FF', '#9870D2', '#F0E7FF', '#7358A6'],
    portfolioOtherColor: '#968BA2',
    portfolioGradient: true,
  },
  butter: {
    portfolioColors: ['#F5DB7D', '#FFE9A0', '#D3AB48', '#FFF6D4', '#A48139'],
    portfolioOtherColor: '#A39877',
    portfolioGradient: true,
  },
  cherry: {
    portfolioColors: ['#DF6D8B', '#F3A9BD', '#B74F71', '#FFE2E8', '#994762'],
    portfolioOtherColor: '#9C808B',
    portfolioGradient: true,
  },
  softies: {
    portfolioColors: ['#F6AFC8', '#C0ADF9', '#E683AD', '#EEDFFE', '#9B82DB'],
    portfolioOtherColor: '#9D93A8',
    portfolioGradient: true,
  },
  noir: {
    portfolioColors: ['#F3F3F5', '#B9BBC1', '#7A7D85', '#D6D8DE', '#52555D'],
    portfolioOtherColor: '#6E717A',
    portfolioGradient: false,
  },
  studio: {
    portfolioColors: ['#FF6B0B', '#E4DBCF', '#D95300', '#F5EFE6', '#9C4212'],
    portfolioOtherColor: '#9E9386',
    portfolioGradient: false,
  },
  kuro: {
    portfolioColors: ['#FFDF60', '#94CFF1', '#F0B928', '#CBE9FB', '#5B9BC2'],
    portfolioOtherColor: '#8D98A3',
    portfolioGradient: true,
  },
  pitlane: {
    portfolioColors: ['#FF4329', '#FFF1D9', '#D62B16', '#FFD5CC', '#9E2114'],
    portfolioOtherColor: '#9B8B82',
    portfolioGradient: true,
  },
  binance: {
    portfolioColors: ['#FCD535', '#F9E9A3', '#E0B418', '#FFF5C8', '#A68310'],
    portfolioOtherColor: '#9D957A',
    portfolioGradient: true,
  },
};

const FIRMWARE_PRESET_ALIASES: Record<string, IThemeDemoId> = {
  horizon_orange: 'orange',
  moss_green: 'green',
  blossom_pink: 'pink',
  aqua_splash: 'aqua',
  lavender_oil: 'lilac',
  anise_flower: 'butter',
  burgundy: 'cherry',
};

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
  return FIRMWARE_PRESET_ALIASES[trimmed];
}

export async function buildThemeUploadParamsForPreset(
  themeId: Exclude<IThemeDemoId, 'default'>,
  iconSize: { width: number; height: number } = {
    width: PRO2_THEME_HERO_ICON_SIZE,
    height: PRO2_THEME_HERO_ICON_SIZE,
  },
): Promise<IDeviceUploadThemeParams> {
  const option = themeOptions[themeId];
  const palette = PRESET_PORTFOLIO_PALETTES[themeId];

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
    id: themeId,
    portfolioColors: palette.portfolioColors,
    portfolioOtherColor: palette.portfolioOtherColor,
    portfolioGradient: palette.portfolioGradient,
    ...(heroIcons ? { heroIcons } : {}),
  };
}
