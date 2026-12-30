import type { IDBWallet } from '@onekeyhq/kit-bg/src/dbs/local/types';

import platformEnv from '../platformEnv';

import accountUtils from './accountUtils';

import type { IKeylessMigrationWalletType } from '../logger/scopes/wallet/scenes/keylessMigration';

export function resolveMigrationWalletType(
  walletId: string,
): IKeylessMigrationWalletType {
  if (accountUtils.isKeylessWallet({ walletId })) return 'keyless';
  if (accountUtils.isHdWallet({ walletId })) return 'hd';
  if (accountUtils.isHwWallet({ walletId })) return 'hw';
  if (accountUtils.isQrWallet({ walletId })) return 'qr';
  if (accountUtils.isImportedWallet({ walletId })) return 'imported';
  return 'other';
}

export function isLocalMigrationSourceId(walletId: string): boolean {
  return (
    platformEnv.isLocalDevelopmentBuild === true &&
    (accountUtils.isHdWallet({ walletId }) ||
      accountUtils.isHwOrQrWallet({ walletId }) ||
      accountUtils.isImportedWallet({ walletId })) &&
    !accountUtils.isKeylessWallet({ walletId }) &&
    !accountUtils.isBotWallet({ walletId })
  );
}

export function isLocalMigrationSourceWallet(wallet: IDBWallet): boolean {
  return (
    platformEnv.isLocalDevelopmentBuild === true &&
    !accountUtils.isWalletDeprecatedOrMocked(wallet) &&
    !wallet.isTemp &&
    (accountUtils.isKeylessWallet({ walletId: wallet.id }) ||
      (isLocalMigrationSourceId(wallet.id) &&
        !wallet.isKeyless &&
        !wallet.keylessDetails &&
        !wallet.keylessDetailsInfo))
  );
}
