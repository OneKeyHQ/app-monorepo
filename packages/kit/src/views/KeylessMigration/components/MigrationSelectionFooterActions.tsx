import type { ComponentProps } from 'react';

import { Icon, Page, SizableText, XStack } from '@onekeyhq/components';
import { AccountAvatar } from '@onekeyhq/kit/src/components/AccountAvatar';
import { WalletAvatar } from '@onekeyhq/kit/src/components/WalletAvatar';
import type { IDBWallet } from '@onekeyhq/kit-bg/src/dbs/local/types';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import type { IKeylessMigrationAccountOption } from '@onekeyhq/shared/types/keylessMigration';

import { getMigrationAccountAvatarProps } from './MigrationAccountListContent';

import type { getKeylessMigrationCopy } from '../keylessSunsetCopy';

type ISelectionCopy = ReturnType<typeof getKeylessMigrationCopy>['selection'];
type IOption = { id: string; name: string };

export type IMigrationFooterSelection = {
  wallet?: IDBWallet;
  walletName?: string;
  account?: IKeylessMigrationAccountOption;
  value?: string;
};

export function getSourceAccountSelection(
  copy: ISelectionCopy,
  accounts: IKeylessMigrationAccountOption[],
  selectedIds: string[],
): IMigrationFooterSelection {
  const account =
    selectedIds.length === 1
      ? accounts.find((item) => item.id === selectedIds[0])
      : undefined;
  return account ? { account } : { value: copy.accounts(selectedIds.length) };
}

export function getNetworkSelectionText(
  copy: ISelectionCopy,
  networks: IOption[],
  selectedIds: string[],
) {
  if (selectedIds.length === 1) {
    return (
      networks.find((item) => item.id === selectedIds[0])?.name ||
      copy.selectedNetworks(1)
    );
  }
  return selectedIds.length > 0 && selectedIds.length === networks.length
    ? copy.allNetworks(selectedIds.length)
    : copy.selectedNetworks(selectedIds.length);
}

type IProps = ComponentProps<typeof Page.FooterActions> & {
  selection: IMigrationFooterSelection;
};

function SelectionAvatar({ account, wallet }: IMigrationFooterSelection) {
  if (account) {
    return (
      <AccountAvatar
        {...getMigrationAccountAvatarProps(account)}
        wallet={wallet}
        size="small"
        compactWalletBadge
        loadingStrategy="static"
        loading={<AccountAvatar.Loading w="$6" h="$6" />}
      />
    );
  }
  if (!wallet) return null;
  return wallet.avatarInfo?.img ? (
    <WalletAvatar wallet={wallet} size="$5" />
  ) : (
    <Icon
      name={
        accountUtils.isHwHiddenWallet({ wallet })
          ? 'LockSolid'
          : 'WalletOutline'
      }
      size="$5"
      color="$iconSubdued"
    />
  );
}

export function MigrationSelectionFooterActions({
  selection,
  ...props
}: IProps) {
  const { account, wallet } = selection;
  const walletName = selection.walletName ?? wallet?.name;
  const value = account?.name ?? selection.value;
  return (
    <Page.FooterActions gap="$3" {...props}>
      {walletName || value ? (
        <XStack
          testID="keyless-migration-selection-summary"
          alignItems="center"
          minWidth={0}
          $gtMd={{ flex: 1, maxHeight: 38 }}
          gap="$1.5"
        >
          <SelectionAvatar wallet={wallet} account={account} />
          {walletName ? (
            <SizableText
              size="$bodyMdMedium"
              numberOfLines={1}
              flexShrink={1}
              ml={account ? '$1' : undefined}
              color={account ? '$textSubdued' : '$text'}
            >
              {walletName}
            </SizableText>
          ) : null}
          {walletName && value ? (
            <SizableText size="$bodyMd" color="$textSubdued" flexShrink={0}>
              {account ? '/' : '·'}
            </SizableText>
          ) : null}
          {value ? (
            <SizableText
              size="$bodyMdMedium"
              color={walletName && !account ? '$textSubdued' : '$text'}
              numberOfLines={1}
              flexShrink={1}
              maxWidth={walletName ? '60%' : '100%'}
            >
              {value}
            </SizableText>
          ) : null}
        </XStack>
      ) : null}
    </Page.FooterActions>
  );
}

export function MigrationSelectionFooter(props: IProps) {
  return (
    <Page.Footer>
      <MigrationSelectionFooterActions {...props} />
    </Page.Footer>
  );
}
