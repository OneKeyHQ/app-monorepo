// cspell:words Kuro Pitlane
import AquaHome from './theme-demo-assets/aqua-home.png';
import AquaPortfolio from './theme-demo-assets/aqua-portfolio.png';
import BinanceHome from './theme-demo-assets/binance-home.png';
import BinancePortfolio from './theme-demo-assets/binance-portfolio.png';
import ButterHome from './theme-demo-assets/butter-home.png';
import ButterPortfolio from './theme-demo-assets/butter-portfolio.png';
import CherryHome from './theme-demo-assets/cherry-home.png';
import CherryPortfolio from './theme-demo-assets/cherry-portfolio.png';
import DefaultHome from './theme-demo-assets/default-home.png';
import DefaultPortfolio from './theme-demo-assets/default-portfolio.png';
import GreenHome from './theme-demo-assets/green-home.png';
import GreenPortfolio from './theme-demo-assets/green-portfolio.png';
import KuroHome from './theme-demo-assets/kuro-home.png';
import KuroPortfolio from './theme-demo-assets/kuro-portfolio.png';
import LilacHome from './theme-demo-assets/lilac-home.png';
import LilacPortfolio from './theme-demo-assets/lilac-portfolio.png';
import NoirHome from './theme-demo-assets/noir-home.png';
import NoirPortfolio from './theme-demo-assets/noir-portfolio.png';
import OrangeHome from './theme-demo-assets/orange-home.png';
import OrangePortfolio from './theme-demo-assets/orange-portfolio.png';
import PinkHome from './theme-demo-assets/pink-home.png';
import PinkPortfolio from './theme-demo-assets/pink-portfolio.png';
import PitlaneHome from './theme-demo-assets/pitlane-home.png';
import PitlanePortfolio from './theme-demo-assets/pitlane-portfolio.png';
import SoftiesHome from './theme-demo-assets/softies-home.png';
import SoftiesPortfolio from './theme-demo-assets/softies-portfolio.png';
import StudioHome from './theme-demo-assets/studio-home.png';
import StudioPortfolio from './theme-demo-assets/studio-portfolio.png';

import type { IThemeDemoId } from './hardwareThemeDemoPresets';

export const themeDemoPortfolioImages: Record<IThemeDemoId, number> = {
  default: DefaultPortfolio,
  orange: OrangePortfolio,
  green: GreenPortfolio,
  pink: PinkPortfolio,
  aqua: AquaPortfolio,
  lilac: LilacPortfolio,
  butter: ButterPortfolio,
  cherry: CherryPortfolio,
  softies: SoftiesPortfolio,
  noir: NoirPortfolio,
  studio: StudioPortfolio,
  kuro: KuroPortfolio,
  pitlane: PitlanePortfolio,
  binance: BinancePortfolio,
};

export const themeDemoHomeImages: Record<IThemeDemoId, number> = {
  default: DefaultHome,
  orange: OrangeHome,
  green: GreenHome,
  pink: PinkHome,
  aqua: AquaHome,
  lilac: LilacHome,
  butter: ButterHome,
  cherry: CherryHome,
  softies: SoftiesHome,
  noir: NoirHome,
  studio: StudioHome,
  kuro: KuroHome,
  pitlane: PitlaneHome,
  binance: BinanceHome,
};
