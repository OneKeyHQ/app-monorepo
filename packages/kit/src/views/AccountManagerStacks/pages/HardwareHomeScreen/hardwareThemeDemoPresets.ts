// cspell:words Kuro Pitlane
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
