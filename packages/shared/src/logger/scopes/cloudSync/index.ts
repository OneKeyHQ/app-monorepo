import { BaseScope } from '../../base/baseScope';
import { EScopeName } from '../../types';

import { AccountScene } from './scenes/account';
import { MarketScene } from './scenes/market';
import { ReconciliationScene } from './scenes/reconciliation';

export class CloudSyncScope extends BaseScope {
  protected override scopeName = EScopeName.cloudSync;

  account = this.createScene('account', AccountScene);

  market = this.createScene('market', MarketScene);

  reconciliation = this.createScene('reconciliation', ReconciliationScene);
}
