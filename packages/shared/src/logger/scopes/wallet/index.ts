import { BaseScope } from '../../base/baseScope';
import { EScopeName } from '../../types';

import { AddressTypeScene } from './scenes/addressType';
import { WalletBalanceScene } from './scenes/balance';
import { KeylessScene } from './scenes/keyless';
import { KeylessMigrationScene } from './scenes/keylessMigration';
import { PrivacyChainScene } from './scenes/privacyChain';
import { ProfileDrawerScene } from './scenes/profileDrawer';
import { WalletActionsScene } from './scenes/walletActions';
import { WalletBannerScene } from './scenes/walletBanner';
import { WalletMoreScene } from './scenes/walletMore';

export class WalletScope extends BaseScope {
  protected override scopeName = EScopeName.wallet;

  walletActions = this.createScene('walletActions', WalletActionsScene);

  walletBanner = this.createScene('walletBanner', WalletBannerScene);

  balance = this.createScene('balance', WalletBalanceScene);

  addressType = this.createScene('addressType', AddressTypeScene);

  keyless = this.createScene('keyless', KeylessScene);

  keylessMigration = this.createScene(
    'keylessMigration',
    KeylessMigrationScene,
  );

  privacyChain = this.createScene('privacyChain', PrivacyChainScene);

  profileDrawer = this.createScene('profileDrawer', ProfileDrawerScene);

  walletMore = this.createScene('walletMore', WalletMoreScene);
}
