import { useCallback, useRef, useState } from 'react';

import { useFocusEffect, useRoute } from '@react-navigation/native';
import { useIntl } from 'react-intl';

import { Button, Page, Stack, Toast } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { WalletBackupActions } from '@onekeyhq/kit/src/components/WalletBackup/WalletBackupActions';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import type { IDBWallet } from '@onekeyhq/kit-bg/src/dbs/local/types';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { buildKeylessMigrationLogError } from '@onekeyhq/shared/src/logger/scopes/wallet/scenes/keylessMigration';
import {
  EAccountManagerStacksRoutes,
  EOnboardingPagesV2,
  EOnboardingV2Routes,
  ERootRoutes,
  type IAccountManagerStacksParamList,
} from '@onekeyhq/shared/src/routes';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';

import {
  KeylessMigrationTargetSetupContent,
  isUnbackedSoftwareWallet,
} from './components/KeylessMigrationTargetSetupContent';
import { MigrationSelectionFooter } from './components/MigrationSelectionFooterActions';
import { KeylessMigrationCloseButton } from './KeylessMigrationCloseButton';
import { KeylessMigrationExitPrevent } from './KeylessMigrationExitPrevent';
import { KeylessMigrationStepBar } from './KeylessMigrationStepBar';
import { getKeylessMigrationCopy } from './keylessSunsetCopy';
import { useMigrationSelection } from './useMigrationSelection';

import type { RouteProp } from '@react-navigation/native';

type IRouteProp = RouteProp<
  IAccountManagerStacksParamList,
  EAccountManagerStacksRoutes.KeylessMigrationTargetSetup
>;

function isEligibleTargetWallet(wallet: IDBWallet): boolean {
  if (!wallet?.id) return false;
  if (wallet.deprecated) return false;
  if (accountUtils.isKeylessWallet({ walletId: wallet.id })) return false;
  if (accountUtils.isBotWallet({ walletId: wallet.id })) return false;
  if (accountUtils.isOthersWallet({ walletId: wallet.id })) return false;
  return (
    accountUtils.isHdWallet({ walletId: wallet.id }) ||
    accountUtils.isHwWallet({ walletId: wallet.id }) ||
    accountUtils.isQrWallet({ walletId: wallet.id })
  );
}

export function KeylessMigrationTargetSetupPage() {
  const intl = useIntl();
  const copy = getKeylessMigrationCopy(intl.locale);
  const navigation = useAppNavigation();
  const route = useRoute<IRouteProp>();
  const { sourceWalletId, sourceIndexedAccountIds } = route.params;

  const [eligibleWallets, setEligibleWallets] = useState<IDBWallet[]>([]);
  const [selectedWalletId, setSelectedWalletId] = useMigrationSelection();
  const [loadingWallets, setLoadingWallets] = useState(true);
  const previousIds = useRef<Set<string> | undefined>(undefined);
  const pendingBackup = useRef<string | undefined>(undefined);
  const refreshId = useRef(0);
  const { push } = navigation;

  const openAccounts = useCallback(
    (wallet: IDBWallet) => {
      if (isUnbackedSoftwareWallet(wallet)) return;
      push(EAccountManagerStacksRoutes.KeylessMigrationTargetAccount, {
        sourceWalletId,
        sourceIndexedAccountIds,
        targetWalletId: wallet.id,
        targetWalletName: wallet.name,
      });
    },
    [push, sourceWalletId, sourceIndexedAccountIds],
  );

  const loadWallets = useCallback(async () => {
    refreshId.current += 1;
    const request = refreshId.current;
    const startedAt = Date.now();
    setLoadingWallets(true);
    try {
      const wallets =
        await backgroundApiProxy.serviceKeylessMigration.getEligibleTargetWallets();
      if (request !== refreshId.current) return;
      const filtered = (wallets ?? []).filter(
        (wallet) =>
          isEligibleTargetWallet(wallet) && wallet.id !== sourceWalletId,
      );
      defaultLogger.wallet.keylessMigration.stepLoaded({
        step: 2,
        count: filtered.length,
        durationMs: Date.now() - startedAt,
      });
      const previous = previousIds.current;
      const added = previous
        ? filtered.find((wallet) => !previous.has(wallet.id))
        : undefined;
      previousIds.current = new Set(filtered.map((wallet) => wallet.id));
      const returning = pendingBackup.current;
      pendingBackup.current = undefined;
      const target = returning
        ? filtered.find((wallet) => wallet.id === returning)
        : undefined;
      const preferred = target ?? added;
      setEligibleWallets(filtered);
      setSelectedWalletId((prev) => {
        if (preferred) return preferred.id;
        if (prev === undefined) return filtered[0]?.id ?? null;
        return filtered.some((wallet) => wallet.id === prev) ? prev : null;
      });
    } catch (error) {
      if (request !== refreshId.current) return;
      defaultLogger.wallet.keylessMigration.stepLoadFailed({
        step: 2,
        durationMs: Date.now() - startedAt,
        ...buildKeylessMigrationLogError(error),
      });
      setEligibleWallets([]);

      pendingBackup.current = undefined;
      Toast.error({
        title: error instanceof Error ? error.message : String(error),
      });
    } finally {
      if (request === refreshId.current) setLoadingWallets(false);
    }
  }, [setSelectedWalletId, sourceWalletId]);

  useFocusEffect(
    useCallback(() => {
      void loadWallets();
      return () => {
        refreshId.current += 1;
      };
    }, [loadWallets]),
  );

  const openOnboarding = useCallback(() => {
    pendingBackup.current = undefined;
    navigation.navigate(ERootRoutes.Onboarding, {
      screen: EOnboardingV2Routes.OnboardingV2,
      params: {
        screen: EOnboardingPagesV2.GetStarted,
      },
    });
  }, [navigation]);

  const selectedWallet = eligibleWallets.find(
    (wallet) => wallet.id === selectedWalletId,
  );
  const nextLabel = intl.formatMessage({ id: ETranslations.global_next });
  const nextTestId = 'keyless-migration-step2-next-btn';
  const backupButton =
    selectedWallet &&
    isUnbackedSoftwareWallet(selectedWallet) &&
    !loadingWallets ? (
      <Stack $md={{ flex: 1 }}>
        <WalletBackupActions
          key={selectedWallet.id}
          wallet={selectedWallet}
          returnToSource
          actionListProps={{ placement: 'top-end' }}
          onSelected={(method) => {
            pendingBackup.current = selectedWallet.id;
            // Lite completes in place. The other methods return via navigation.
            if (method === 'lite') void loadWallets();
          }}
        >
          <Button testID={nextTestId} variant="primary" $md={{ size: 'large' }}>
            {intl.formatMessage({ id: ETranslations.backup_backup_now })}
          </Button>
        </WalletBackupActions>
      </Stack>
    ) : undefined;

  return (
    <Page scrollEnabled={false}>
      <Page.Header
        title={copy.step2.title}
        headerRight={() => <KeylessMigrationCloseButton galleryStep="step2" />}
      />
      <KeylessMigrationStepBar currentStep={2} />
      <Page.Body>
        <KeylessMigrationTargetSetupContent
          wallets={eligibleWallets}
          selectedWalletId={selectedWalletId}
          loading={loadingWallets}
          onSelectWallet={(walletId) => {
            pendingBackup.current = undefined;
            setSelectedWalletId(walletId);
          }}
          onAddWallet={openOnboarding}
        />
      </Page.Body>
      <MigrationSelectionFooter
        selection={{ wallet: selectedWallet }}
        confirmButton={backupButton}
        onConfirm={() => {
          if (selectedWallet && !loadingWallets) openAccounts(selectedWallet);
        }}
        onConfirmText={nextLabel}
        confirmButtonProps={{
          disabled: !selectedWallet || loadingWallets,
          testID: nextTestId,
        }}
      />
      <KeylessMigrationExitPrevent />
    </Page>
  );
}

export default KeylessMigrationTargetSetupPage;
