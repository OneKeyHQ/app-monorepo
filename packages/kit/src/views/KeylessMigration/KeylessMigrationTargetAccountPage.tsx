import { useCallback, useMemo, useRef, useState } from 'react';

import { useFocusEffect, useRoute } from '@react-navigation/native';
import { useIntl } from 'react-intl';

import { Page } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { buildKeylessMigrationLogError } from '@onekeyhq/shared/src/logger/scopes/wallet/scenes/keylessMigration';
import {
  EAccountManagerStacksRoutes,
  type IAccountManagerStacksParamList,
} from '@onekeyhq/shared/src/routes';
import type { IKeylessMigrationAccountOption } from '@onekeyhq/shared/types/keylessMigration';

import { MigrationSelectionFooter } from './components/MigrationSelectionFooterActions';
import { KeylessMigrationCloseButton } from './KeylessMigrationCloseButton';
import { KeylessMigrationExitPrevent } from './KeylessMigrationExitPrevent';
import { KeylessMigrationStepBar } from './KeylessMigrationStepBar';
import { getKeylessMigrationCopy } from './keylessSunsetCopy';
import {
  MigrationAccountList,
  useMigrationWallet,
} from './MigrationAccountList';
import { useMigrationSelection } from './useMigrationSelection';

import type { RouteProp } from '@react-navigation/native';

type IRouteProp = RouteProp<
  IAccountManagerStacksParamList,
  EAccountManagerStacksRoutes.KeylessMigrationTargetAccount
>;

export function KeylessMigrationTargetAccountPage() {
  const intl = useIntl();
  const copy = useMemo(
    () => getKeylessMigrationCopy(intl.locale),
    [intl.locale],
  );
  const navigation = useAppNavigation();
  const route = useRoute<IRouteProp>();
  const {
    sourceWalletId,
    sourceIndexedAccountIds,
    targetWalletId,
    targetWalletName,
  } = route.params;
  const wallet = useMigrationWallet(targetWalletId);

  const [accounts, setAccounts] = useState<IKeylessMigrationAccountOption[]>(
    [],
  );
  const [selectedAccountId, setSelectedAccountId] =
    useMigrationSelection(targetWalletId);
  const [adding, setAdding] = useState(false);
  const [loading, setLoading] = useState(true);
  const refreshId = useRef(0);

  const loadTargetAccounts = useCallback(
    async (createdId?: string) => {
      refreshId.current += 1;
      const request = refreshId.current;
      const startedAt = Date.now();
      if (!createdId) setLoading(true);
      try {
        const list =
          await backgroundApiProxy.serviceKeylessMigration.getWalletAccountOptions(
            {
              walletId: targetWalletId,
            },
          );
        if (request !== refreshId.current) return;
        const nextList = list ?? [];
        const cachedHitCount = nextList.filter(
          (acc) => acc.cachedTotalFiatValueUsd !== undefined,
        ).length;
        defaultLogger.wallet.keylessMigration.stepLoaded({
          step: 3,
          count: nextList.length,
          cachedHitCount,
          durationMs: Date.now() - startedAt,
        });
        setAccounts(nextList);

        setSelectedAccountId((prev) => {
          if (createdId && nextList.some((acc) => acc.id === createdId))
            return createdId;
          if (prev === undefined) return nextList[0]?.id ?? null;
          return nextList.some((acc) => acc.id === prev) ? prev : null;
        });
      } catch (error) {
        if (request !== refreshId.current) return;
        defaultLogger.wallet.keylessMigration.stepLoadFailed({
          step: 3,
          durationMs: Date.now() - startedAt,
          ...buildKeylessMigrationLogError(error),
        });
      } finally {
        if (request === refreshId.current) setLoading(false);
      }
    },
    [targetWalletId, setSelectedAccountId],
  );

  useFocusEffect(
    useCallback(() => {
      void loadTargetAccounts();
      return () => {
        refreshId.current += 1;
      };
    }, [loadTargetAccounts]),
  );

  const selectedAccount = accounts.find((a) => a.id === selectedAccountId);
  const footerSelection = selectedAccount
    ? { wallet, walletName: targetWalletName, account: selectedAccount }
    : {};

  const handleNext = useCallback(() => {
    if (!selectedAccount) return;
    const targetIndexedAccountId = selectedAccount.isIndexedAccount
      ? selectedAccount.id
      : undefined;
    navigation.push(EAccountManagerStacksRoutes.KeylessMigrationNetworks, {
      sourceWalletId,
      sourceIndexedAccountIds,
      targetWalletId,
      targetIndexedAccountId,
      targetWalletName,
    });
  }, [
    navigation,
    selectedAccount,
    sourceIndexedAccountIds,
    sourceWalletId,
    targetWalletId,
    targetWalletName,
  ]);

  return (
    <Page scrollEnabled={false}>
      <Page.Header
        title={copy.step3.title}
        headerRight={() => <KeylessMigrationCloseButton galleryStep="step3" />}
      />
      <KeylessMigrationStepBar currentStep={3} />
      <Page.Body>
        <MigrationAccountList
          accounts={accounts}
          walletId={targetWalletId}
          wallet={wallet}
          loading={loading}
          adding={adding}
          onAddingChange={setAdding}
          onCreated={loadTargetAccounts}
          selectedIds={selectedAccountId ? [selectedAccountId] : []}
          onSelect={setSelectedAccountId}
        />
      </Page.Body>
      <MigrationSelectionFooter
        selection={footerSelection}
        onConfirm={handleNext}
        onConfirmText={intl.formatMessage({ id: ETranslations.global_next })}
        confirmButtonProps={{
          disabled: !selectedAccount || loading || adding,
          testID: 'keyless-migration-target-account-next-btn',
        }}
      />
      <KeylessMigrationExitPrevent />
    </Page>
  );
}

export default KeylessMigrationTargetAccountPage;
