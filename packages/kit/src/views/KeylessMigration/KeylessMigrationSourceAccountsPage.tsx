import { useCallback, useRef, useState } from 'react';

import { useFocusEffect, useRoute } from '@react-navigation/native';
import { useIntl } from 'react-intl';

import { HeaderIconButton, Page, Select, Toast } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import type { IDBWallet } from '@onekeyhq/kit-bg/src/dbs/local/types';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { buildKeylessMigrationLogError } from '@onekeyhq/shared/src/logger/scopes/wallet/scenes/keylessMigration';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EAccountManagerStacksRoutes,
  type IAccountManagerStacksParamList,
} from '@onekeyhq/shared/src/routes';
import { resolveMigrationWalletType } from '@onekeyhq/shared/src/utils/keylessMigrationUtils';
import type { IKeylessMigrationAccountOption } from '@onekeyhq/shared/types/keylessMigration';

import {
  MigrationSelectionFooter,
  getSourceAccountSelection,
} from './components/MigrationSelectionFooterActions';
import { KeylessMigrationCloseButton } from './KeylessMigrationCloseButton';
import { KeylessMigrationExitPrevent } from './KeylessMigrationExitPrevent';
import { KeylessMigrationStepBar } from './KeylessMigrationStepBar';
import { getKeylessMigrationCopy } from './keylessSunsetCopy';
import {
  MigrationAccountList,
  useMigrationWallet,
} from './MigrationAccountList';
import {
  LocalMigrationWalletIcon,
  getLocalMigrationSources,
  localMigrationSourceLabel,
} from './useOpenLocalMigration';

import type { RouteProp } from '@react-navigation/native';

type IRouteProp = RouteProp<
  IAccountManagerStacksParamList,
  EAccountManagerStacksRoutes.KeylessMigrationSourceAccounts
>;

export function KeylessMigrationSourceAccountsPage() {
  const { sourceWalletId } = useRoute<IRouteProp>().params;
  return platformEnv.isLocalDevelopmentBuild === true ? (
    <LocalSourceAccounts sourceWalletId={sourceWalletId} />
  ) : (
    <SourceAccounts sourceWalletId={sourceWalletId} />
  );
}

function LocalSourceAccounts({ sourceWalletId }: { sourceWalletId: string }) {
  const [wallets, setWallets] = useState<IDBWallet[]>([]);
  useFocusEffect(
    useCallback(() => {
      let active = true;
      void getLocalMigrationSources()
        .then((all) => {
          if (active) setWallets(all);
        })
        .catch((error: unknown) => {
          if (active) {
            Toast.error({
              title: error instanceof Error ? error.message : String(error),
            });
          }
        });
      return () => {
        active = false;
      };
    }, []),
  );
  // Keep the wallet list, but isolate account state and pending requests by source.
  return (
    <SourceAccounts
      key={sourceWalletId}
      sourceWalletId={sourceWalletId}
      wallets={wallets}
    />
  );
}

function LocalSourceWalletSelect({
  wallets,
  sourceWalletId,
  disabled,
}: {
  wallets: IDBWallet[];
  sourceWalletId: string;
  disabled: boolean;
}) {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const title = intl.formatMessage({ id: ETranslations.global_select_wallet });
  return (
    <Select
      testID="keyless-migration-source-wallet"
      title={title}
      placement="bottom-end"
      value={sourceWalletId}
      disabled={
        disabled || !wallets.some((wallet) => wallet.id !== sourceWalletId)
      }
      renderTrigger={({ onPress, disabled: triggerDisabled, label }) => (
        <HeaderIconButton
          icon="WalletOutline"
          testID="keyless-migration-source-wallet-btn"
          accessibilityLabel={title}
          title={
            platformEnv.isNative || platformEnv.isWebTouchable
              ? undefined
              : [title, label].filter(Boolean).join(' · ')
          }
          disabled={triggerDisabled}
          onPress={onPress}
        />
      )}
      items={wallets.map((wallet) => ({
        value: wallet.id,
        label: wallet.name,
        leading: <LocalMigrationWalletIcon wallet={wallet} size="$6" />,
        description: localMigrationSourceLabel(intl, wallet),
      }))}
      onChange={(walletId) => {
        if (
          walletId === sourceWalletId ||
          !wallets.some((wallet) => wallet.id === walletId)
        ) {
          return;
        }
        navigation.setParams({
          sourceWalletId: walletId,
          selectedWalletId: undefined,
          selectedAccountIdsByWallet: undefined,
        });
      }}
    />
  );
}

function SourceAccounts({
  wallets,
  sourceWalletId,
}: {
  wallets?: IDBWallet[];
  sourceWalletId: string;
}) {
  const intl = useIntl();
  const copy = getKeylessMigrationCopy(intl.locale);
  const navigation = useAppNavigation();
  const walletType = resolveMigrationWalletType(sourceWalletId);

  const [accounts, setAccounts] = useState<IKeylessMigrationAccountOption[]>(
    [],
  );
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const wallet = useMigrationWallet(sourceWalletId);
  const sourceWallet =
    wallets?.find((item) => item.id === sourceWalletId) ?? wallet;
  const [adding, setAdding] = useState(false);
  const [loading, setLoading] = useState(true);
  const knownIdsRef = useRef<Set<string>>(new Set());
  const hasInitializedRef = useRef(false);

  const loadSourceAccounts = useCallback(
    async (createdId?: string) => {
      if (!createdId) setLoading(true);
      const startedAt = Date.now();
      try {
        const list =
          await backgroundApiProxy.serviceKeylessMigration.getWalletAccountOptions(
            {
              walletId: sourceWalletId,
            },
          );
        const nextList = list ?? [];
        const cachedHitCount = nextList.filter(
          (acc) => acc.cachedTotalFiatValueUsd !== undefined,
        ).length;
        defaultLogger.wallet.keylessMigration.stepLoaded({
          step: 1,
          walletType,
          count: nextList.length,
          cachedHitCount,
          durationMs: Date.now() - startedAt,
        });
        setAccounts(nextList);

        const prevKnown = knownIdsRef.current;
        const newlyCreatedIds = nextList
          .filter((acc) => !prevKnown.has(acc.id))
          .map((acc) => acc.id);
        knownIdsRef.current = new Set(nextList.map((acc) => acc.id));

        if (!hasInitializedRef.current) {
          hasInitializedRef.current = true;
          setSelectedIds(nextList.map((acc) => acc.id));
        } else {
          const validSet = new Set(nextList.map((acc) => acc.id));
          setSelectedIds((prev) => {
            const retained = prev.filter((id) => validSet.has(id));
            const merged = new Set([...retained, ...newlyCreatedIds]);
            return Array.from(merged);
          });
        }
      } catch (error) {
        defaultLogger.wallet.keylessMigration.stepLoadFailed({
          step: 1,
          walletType,
          durationMs: Date.now() - startedAt,
          ...buildKeylessMigrationLogError(error),
        });
      } finally {
        setLoading(false);
      }
    },
    [sourceWalletId, walletType],
  );

  useFocusEffect(
    useCallback(() => {
      void loadSourceAccounts();
    }, [loadSourceAccounts]),
  );

  const toggleAccount = useCallback((accountId: string) => {
    setSelectedIds((prev) =>
      prev.includes(accountId)
        ? prev.filter((id) => id !== accountId)
        : [...prev, accountId],
    );
  }, []);

  const handleNext = useCallback(() => {
    if (selectedIds.length === 0) return;
    navigation.push(EAccountManagerStacksRoutes.KeylessMigrationTargetSetup, {
      sourceWalletId,
      sourceIndexedAccountIds: selectedIds,
    });
  }, [navigation, selectedIds, sourceWalletId]);

  return (
    <Page scrollEnabled={false}>
      <Page.Header
        title={copy.step1.title}
        {...(wallets && {
          headerLeft: () => null,
          unstable_headerLeftItems: undefined,
          headerRight: () => (
            <KeylessMigrationCloseButton
              galleryStep="step1"
              devActions={
                <LocalSourceWalletSelect
                  wallets={wallets}
                  sourceWalletId={sourceWalletId}
                  disabled={adding}
                />
              }
            />
          ),
        })}
      />
      <KeylessMigrationStepBar currentStep={1} />
      <Page.Body>
        <MigrationAccountList
          accounts={accounts}
          walletId={sourceWalletId}
          wallet={sourceWallet}
          loading={loading}
          adding={adding}
          onAddingChange={setAdding}
          onCreated={loadSourceAccounts}
          selectedIds={selectedIds}
          onSelect={toggleAccount}
          onSelectAll={setSelectedIds}
        />
      </Page.Body>
      <MigrationSelectionFooter
        selection={{
          wallet: sourceWallet,
          ...(loading && !selectedIds.length
            ? undefined
            : getSourceAccountSelection(copy.selection, accounts, selectedIds)),
        }}
        onConfirm={handleNext}
        onConfirmText={intl.formatMessage({ id: ETranslations.global_next })}
        confirmButtonProps={{
          disabled:
            !selectedIds.length ||
            loading ||
            adding ||
            (walletType !== 'keyless' &&
              !wallets?.some((item) => item.id === sourceWalletId)),
          testID: 'keyless-migration-step1-next-btn',
        }}
      />
      <KeylessMigrationExitPrevent allowStepBack={false} />
    </Page>
  );
}

export default KeylessMigrationSourceAccountsPage;
