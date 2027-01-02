import { useEffect, useState } from 'react';

import { useIntl } from 'react-intl';

import { Toast } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import type { IDBWallet } from '@onekeyhq/kit-bg/src/dbs/local/types';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import type { IKeylessMigrationAccountOption } from '@onekeyhq/shared/types/keylessMigration';

import { openBatchCreateAccountsForWallet } from '../AccountManagerStacks/components/WalletEdit/openBatchCreateAccountsForWallet';
import { InlineAddAccountButton } from '../AccountManagerStacks/pages/AccountSelectorStack/WalletDetails/AccountSelectorAddAccountButton';

import { MigrationAccountListContent } from './components/MigrationAccountListContent';
import { getKeylessMigrationCopy } from './keylessSunsetCopy';

// Share the account list's wallet lookup with the selection footer.
export function useMigrationWallet(walletId: string) {
  const [wallet, setWallet] = useState<IDBWallet>();
  useEffect(() => {
    let active = true;
    const loadWallet = async () => {
      try {
        const res = await backgroundApiProxy.serviceAccount.getWalletSafe?.({
          walletId,
        });
        if (active) setWallet(res);
      } catch {
        // The account list is still usable without a wallet badge or name.
      }
    };
    void loadWallet();
    return () => {
      active = false;
    };
  }, [walletId]);
  return wallet?.id === walletId ? wallet : undefined;
}

export function MigrationAccountList({
  accounts,
  walletId,
  wallet,
  loading,
  selectedIds,
  onSelect,
  onSelectAll,
  adding,
  onAddingChange,
  onCreated,
}: {
  accounts: IKeylessMigrationAccountOption[];
  walletId: string;
  wallet?: IDBWallet;
  loading: boolean;
  adding: boolean;
  onAddingChange: (adding: boolean) => void;
  onCreated: (id: string) => Promise<void>;
  selectedIds: string[];
  onSelect: (id: string) => void;
  onSelectAll?: (ids: string[]) => void;
}) {
  const intl = useIntl();
  const copy = getKeylessMigrationCopy(intl.locale);
  const navigation = useAppNavigation();
  const [opening, setOpening] = useState(false);
  const role = onSelectAll ? 'source' : 'target';
  const imported = accountUtils.isImportedWallet({ walletId });

  const manageAccounts = async () => {
    if (opening) return;
    setOpening(true);
    const title = copy.accountList.manageAccountsFailed;
    try {
      if (!(await openBatchCreateAccountsForWallet({ navigation, walletId }))) {
        Toast.error({ title });
      }
    } catch (error) {
      Toast.error({
        title,
        message: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setOpening(false);
    }
  };

  return (
    <MigrationAccountListContent
      accounts={accounts}
      wallet={wallet}
      listRole={role}
      loading={loading}
      adding={adding}
      openingManage={opening}
      selectedIds={selectedIds}
      onSelect={onSelect}
      onSelectAll={onSelectAll}
      onManageAccounts={imported ? undefined : manageAccounts}
      addAccountFooter={
        imported ? null : (
          <InlineAddAccountButton
            walletId={walletId}
            onCreated={onCreated}
            onAddingChange={onAddingChange}
            isAdding={adding || opening}
          />
        )
      }
    />
  );
}
