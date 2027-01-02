import { useIntl } from 'react-intl';

import { Badge, Empty, ListView, Spinner } from '@onekeyhq/components';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import { WalletAvatar } from '@onekeyhq/kit/src/components/WalletAvatar';
import type { IDBWallet } from '@onekeyhq/kit-bg/src/dbs/local/types';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';

import { AddListItem } from '../../AccountManagerStacks/components/AddListItem';
import { getKeylessMigrationCopy } from '../keylessSunsetCopy';
import {
  MIGRATION_ROW_HEIGHT,
  useMigrationListPosition,
} from '../useMigrationListPosition';

export function isUnbackedSoftwareWallet(
  wallet: IDBWallet | undefined,
): boolean {
  if (!wallet?.id) return false;
  return accountUtils.isHdWallet({ walletId: wallet.id }) && !wallet.backuped;
}

export type IKeylessMigrationTargetSetupContentProps = {
  wallets: IDBWallet[];
  selectedWalletId: string | null | undefined;
  loading: boolean;
  onSelectWallet: (walletId: string) => void;
  onAddWallet: () => void;
};

export function KeylessMigrationTargetSetupContent({
  wallets,
  selectedWalletId,
  loading,
  onSelectWallet,
  onAddWallet,
}: IKeylessMigrationTargetSetupContentProps) {
  const intl = useIntl();
  const copy = getKeylessMigrationCopy(intl.locale);
  const position = useMigrationListPosition(wallets, selectedWalletId);

  if (loading) {
    return <Spinner size="large" my="$8" />;
  }

  return (
    <ListView
      data={wallets}
      {...position}
      extraData={selectedWalletId}
      keyExtractor={(wallet) => wallet.id}
      ListEmptyComponent={
        <Empty
          testID="keyless-migration-empty-target-wallets"
          icon="WalletOutline"
          title={copy.step2.emptyTitle}
        />
      }
      ListFooterComponent={
        <AddListItem
          title={copy.common.addWallet}
          testID="keyless-migration-add-wallet-onboarding-btn"
          onPress={onAddWallet}
        />
      }
      renderItem={({ item: wallet }) => {
        const unbacked = isUnbackedSoftwareWallet(wallet);
        const selected = wallet.id === selectedWalletId;
        const hasWalletAvatar = Boolean(
          wallet.avatarInfo?.img || accountUtils.isHwHiddenWallet({ wallet }),
        );
        return (
          <ListItem
            testID={`keyless-migration-target-wallet-${wallet.id}`}
            renderAvatar={
              hasWalletAvatar ? (
                <WalletAvatar wallet={wallet} size="$8" />
              ) : undefined
            }
            icon={hasWalletAvatar ? undefined : 'WalletOutline'}
            height={MIGRATION_ROW_HEIGHT}
            title={wallet.name}
            titleProps={{ numberOfLines: 1 }}
            checkMark={selected}
            accessibilityState={{ selected }}
            onPress={() => onSelectWallet(wallet.id)}
          >
            {unbacked ? (
              <Badge badgeType="warning" badgeSize="sm">
                {intl.formatMessage({
                  id: ETranslations.wallet_backup_status_not_backed_up,
                })}
              </Badge>
            ) : null}
          </ListItem>
        );
      }}
    />
  );
}
