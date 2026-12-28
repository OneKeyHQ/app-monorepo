import { BaseScope } from '../../base/baseScope';
import { EScopeName } from '../../types';

import { MarketChartScene } from './scenes/chart';
import { MarketHomeScene } from './scenes/home';
import { MarketNavigationScene } from './scenes/navigation';
import { TokenScene } from './scenes/token';

export class MarketScope extends BaseScope {
  protected override scopeName = EScopeName.market;

  token = this.createScene('token', TokenScene);

  navigation = this.createScene('navigation', MarketNavigationScene);

  home = this.createScene('home', MarketHomeScene);

  chart = this.createScene('chart', MarketChartScene);
}
