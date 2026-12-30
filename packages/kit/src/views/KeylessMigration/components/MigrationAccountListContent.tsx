import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  Checkbox,
  Empty,
  ListView,
  SizableText,
  Spinner,
  XStack,
} from '@onekeyhq/components';
import { AccountAvatar } from '@onekeyhq/kit/src/components/AccountAvatar';
import { Currency } from '@onekeyhq/kit/src/components/Currency';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import type {
  IDBIndexedAccount,
  IDBWallet,
} from '@onekeyhq/kit-bg/src/dbs/local/types';
import { USD_CURRENCY_ID } from '@onekeyhq/shared/src/consts/currencyConsts';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IKeylessMigrationAccountOption } from '@onekeyhq/shared/types/keylessMigration';

import { getKeylessMigrationCopy } from '../keylessSunsetCopy';
import {
  MIGRATION_ROW_HEIGHT,
  useMigrationListPosition,
} from '../useMigrationListPosition';

export function getMigrationAccountAvatarProps(
  account: IKeylessMigrationAccountOption,
) {
  return account.isIndexedAccount
    ? {
        indexedAccount: {
          id: account.id,
          idHash: account.idHash,
        } as IDBIndexedAccount,
      }
    : { address: account.addressPreview };
}

export type IMigrationAccountListContentProps = {
  accounts: IKeylessMigrationAccountOption[];
  wallet?: IDBWallet;
  listRole: 'source' | 'target';
  loading: boolean;
  adding?: boolean;
  openingManage?: boolean;
  selectedIds: string[];
  onSelect: (id: string) => void;
  onSelectAll?: (ids: string[]) => void;
  onManageAccounts?: () => void;
  addAccountFooter?: ReactNode;
};

export function MigrationAccountListContent({
  accounts,
  wallet,
  listRole,
  loading,
  adding = false,
  openingManage = false,
  selectedIds,
  onSelect,
  onSelectAll,
  onManageAccounts,
  addAccountFooter,
}: IMigrationAccountListContentProps) {
  const intl = useIntl();
  const copy = getKeylessMigrationCopy(intl.locale);
  const source = listRole === 'source';

  const allSelected =
    accounts.length > 0 && selectedIds.length === accounts.length;
  let selectAllValue: boolean | 'indeterminate' = false;
  if (allSelected) {
    selectAllValue = true;
  } else if (selectedIds.length > 0) {
    selectAllValue = 'indeterminate';
  }
  const handleToggleAll = () => {
    onSelectAll?.(allSelected ? [] : accounts.map((a) => a.id));
  };

  const position = useMigrationListPosition(
    accounts,
    source ? undefined : selectedIds[0],
  );

  if (loading) return <Spinner size="large" my="$8" />;
  return (
    <>
      <XStack
        px="$pagePadding"
        py="$2"
        alignItems="center"
        justifyContent={onManageAccounts ? 'space-between' : 'flex-end'}
        gap="$2"
      >
        {onManageAccounts ? (
          <Button
            size="small"
            variant="secondary"
            icon="ChecklistOutline"
            loading={openingManage}
            disabled={adding}
            testID={`keyless-migration-manage-${listRole}-accounts-btn`}
            onPress={onManageAccounts}
          >
            {intl.formatMessage({ id: ETranslations.global_manage_accounts })}
          </Button>
        ) : null}
        {source && onSelectAll && accounts.length ? (
          <XStack
            alignItems="center"
            gap="$2"
            cursor="pointer"
            testID="keyless-migration-toggle-all"
            onPress={handleToggleAll}
          >
            <SizableText size="$bodyMdMedium" color="$textSubdued">
              {intl.formatMessage({ id: ETranslations.global_select_all })}
            </SizableText>
            <Checkbox
              testID="keyless-migration-toggle-all-checkbox"
              value={selectAllValue}
              accessibilityLabel={intl.formatMessage({
                id: ETranslations.global_select_all,
              })}
              shouldStopPropagation
              onChange={handleToggleAll}
            />
          </XStack>
        ) : null}
      </XStack>
      <ListView
        {...position}
        data={accounts}
        extraData={selectedIds}
        keyExtractor={(item) => item.id}
        ListFooterComponent={addAccountFooter ? <>{addAccountFooter}</> : null}
        ListEmptyComponent={
          <Empty icon="WalletOutline" title={copy.accountList.emptyAccounts} />
        }
        renderItem={({ item }) => {
          const selected = selectedIds.includes(item.id);
          return (
            <ListItem
              testID={`keyless-migration-${listRole}-account-${item.id}`}
              height={MIGRATION_ROW_HEIGHT}
              renderAvatar={
                <AccountAvatar
                  loading={<AccountAvatar.Loading w="$8" h="$8" />}
                  loadingStrategy="static"
                  size="medium"
                  wallet={wallet}
                  {...getMigrationAccountAvatarProps(item)}
                />
              }
              title={item.name}
              titleProps={{ numberOfLines: 1 }}
              subtitle={
                item.cachedTotalFiatValueUsd !== undefined ? (
                  <Currency
                    sourceCurrency={USD_CURRENCY_ID}
                    formatter="value"
                    size="$bodyMd"
                    color="$textSubdued"
                  >
                    {item.cachedTotalFiatValueUsd}
                  </Currency>
                ) : (
                  <SizableText size="$bodyMd" color="$textDisabled">
                    --
                  </SizableText>
                )
              }
              checkMark={!source && selected}
              accessibilityState={{ selected }}
              onPress={() => onSelect(item.id)}
            >
              {source ? (
                <Checkbox
                  value={selected}
                  accessibilityLabel={item.name}
                  shouldStopPropagation
                  onChange={() => onSelect(item.id)}
                  testID={`keyless-migration-checkbox-${item.id}`}
                />
              ) : null}
            </ListItem>
          );
        }}
      />
    </>
  );
}

export function KeylessMigrationSourceAccountsContent(
  props: Omit<IMigrationAccountListContentProps, 'listRole'>,
) {
  return <MigrationAccountListContent {...props} listRole="source" />;
}

export function KeylessMigrationTargetAccountContent(
  props: Omit<IMigrationAccountListContentProps, 'listRole' | 'onSelectAll'>,
) {
  return <MigrationAccountListContent {...props} listRole="target" />;
}
