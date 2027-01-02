import { useCallback, useRef } from 'react';

import { type IntlShape, useIntl } from 'react-intl';

import { Dialog, Icon, ScrollView, Toast } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import { WalletAvatar } from '@onekeyhq/kit/src/components/WalletAvatar';
import type { IDBWallet } from '@onekeyhq/kit-bg/src/dbs/local/types';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  isLocalMigrationSourceWallet,
  resolveMigrationWalletType,
} from '@onekeyhq/shared/src/utils/keylessMigrationUtils';

import { useOpenKeylessMigration } from './useOpenKeylessMigration';

export async function getLocalMigrationSources() {
  if (!platformEnv.isLocalDevelopmentBuild) return [];
  const { wallets } = await backgroundApiProxy.serviceAccount.getWallets({
    ignoreEmptySingletonWalletAccounts: true,
  });
  return wallets.filter(isLocalMigrationSourceWallet);
}

const walletLabels = {
  keyless: ETranslations.keyless_wallet,
  hw: ETranslations.hardware_wallet__title,
  qr: ETranslations.global_qr_code,
  imported: ETranslations.wallet_label_private_key,
  hd: ETranslations.global_software_wallet,
  other: ETranslations.global_select_wallet,
};

export function localMigrationSourceLabel(intl: IntlShape, wallet: IDBWallet) {
  const type = resolveMigrationWalletType(wallet.id);
  const label = intl.formatMessage({ id: walletLabels[type] });
  return label === wallet.name ? undefined : label;
}

export function LocalMigrationWalletIcon({
  wallet,
  size,
}: {
  wallet: IDBWallet;
  size: '$6' | '$8';
}) {
  return wallet.avatarInfo?.img ? (
    <WalletAvatar wallet={wallet} size={size} />
  ) : (
    <Icon name="WalletOutline" color="$iconSubdued" size={size} />
  );
}

export function useOpenLocalMigration() {
  const intl = useIntl();
  const { openKeylessMigration } = useOpenKeylessMigration();
  const opening = useRef(false);
  return useCallback(async () => {
    if (!platformEnv.isLocalDevelopmentBuild || opening.current) return;
    opening.current = true;
    try {
      const wallets = await getLocalMigrationSources();
      let selected = false;
      const dialog = Dialog.show({
        title: '选择转出钱包',
        description: wallets.length
          ? undefined
          : '没有可转出的钱包，请先添加支持签名的钱包。',
        showFooter: false,
        onClose: () => {
          opening.current = false;
        },
        renderContent: wallets.length ? (
          <ScrollView maxHeight={368} testID="keyless-migration-dev-wallets">
            {wallets.map((wallet) => (
              <ListItem
                key={wallet.id}
                testID={`keyless-migration-dev-source-${wallet.id}`}
                renderAvatar={
                  <LocalMigrationWalletIcon wallet={wallet} size="$8" />
                }
                title={wallet.name}
                titleProps={{ numberOfLines: 1 }}
                subtitle={localMigrationSourceLabel(intl, wallet)}
                drillIn
                onPress={async () => {
                  if (selected) return;
                  selected = true;
                  await dialog.close();
                  await openKeylessMigration({ sourceWalletId: wallet.id });
                }}
              />
            ))}
          </ScrollView>
        ) : undefined,
      });
    } catch (error) {
      opening.current = false;
      Toast.error({
        title: error instanceof Error ? error.message : String(error),
      });
    }
  }, [intl, openKeylessMigration]);
}
