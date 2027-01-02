import platformEnv from '../platformEnv';

import accountUtils from './accountUtils';

import type { IKeylessMigrationWalletType } from '../logger/scopes/wallet/scenes/keylessMigration';

type ILocalMigrationSourceWallet = {
  id: string;
  isMocked?: boolean;
  deprecated?: boolean;
  isTemp?: boolean;
  isKeyless?: boolean;
  keylessDetails?: string;
  keylessDetailsInfo?: unknown;
};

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

export function isLocalMigrationSourceWallet(
  wallet: ILocalMigrationSourceWallet,
): boolean {
  return (
    platformEnv.isLocalDevelopmentBuild === true &&
    !wallet.isMocked &&
    !wallet.deprecated &&
    !wallet.isTemp &&
    (accountUtils.isKeylessWallet({ walletId: wallet.id }) ||
      (isLocalMigrationSourceId(wallet.id) &&
        !wallet.isKeyless &&
        !wallet.keylessDetails &&
        !wallet.keylessDetailsInfo))
  );
}
