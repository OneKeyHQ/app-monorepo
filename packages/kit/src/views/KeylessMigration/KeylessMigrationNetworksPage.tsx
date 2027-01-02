import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useRoute } from '@react-navigation/native';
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
import type { IKeylessMigrationNetworkOption } from '@onekeyhq/shared/types/keylessMigration';

import { KeylessMigrationNetworksContent } from './components/KeylessMigrationNetworksContent';
import {
  MigrationSelectionFooter,
  getNetworkSelectionText,
} from './components/MigrationSelectionFooterActions';
import { KeylessMigrationCloseButton } from './KeylessMigrationCloseButton';
import { KeylessMigrationExitPrevent } from './KeylessMigrationExitPrevent';
import { KeylessMigrationStepBar } from './KeylessMigrationStepBar';
import { getKeylessMigrationCopy } from './keylessSunsetCopy';
import { useMigrationScanTransition } from './useMigrationScanTransition';

import type { RouteProp } from '@react-navigation/native';

type IRouteProp = RouteProp<
  IAccountManagerStacksParamList,
  EAccountManagerStacksRoutes.KeylessMigrationNetworks
>;

export function KeylessMigrationNetworksPage() {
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
    targetIndexedAccountId,
  } = route.params;

  const [networks, setNetworks] = useState<IKeylessMigrationNetworkOption[]>(
    [],
  );
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [searchKey, setSearchKey] = useState('');
  const [loading, setLoading] = useState(true);
  const { opening: checkingMissing, start } = useMigrationScanTransition();
  const hasInitializedRef = useRef(false);

  useEffect(() => {
    let active = true;
    const loadNetworks = async () => {
      const startedAt = Date.now();
      setLoading(true);
      try {
        const list =
          await backgroundApiProxy.serviceKeylessMigration.getScanNetworkOptions(
            {
              sourceWalletId,
              sourceIndexedAccountIds,
            },
          );
        if (!active) return;
        const nextList = list ?? [];
        const cachedHitCount = nextList.filter(
          (item) => item.hasCachedBalance,
        ).length;
        defaultLogger.wallet.keylessMigration.stepLoaded({
          step: 4,
          count: nextList.length,
          cachedHitCount,
          durationMs: Date.now() - startedAt,
        });
        setNetworks(nextList);
        if (!hasInitializedRef.current) {
          hasInitializedRef.current = true;
          const defaults = nextList
            .filter((item) => item.enabledByDefault)
            .map((item) => item.id);
          setSelectedIds(
            defaults.length > 0 ? defaults : nextList.map((item) => item.id),
          );
        }
      } catch (error) {
        if (!active) return;
        defaultLogger.wallet.keylessMigration.stepLoadFailed({
          step: 4,
          durationMs: Date.now() - startedAt,
          ...buildKeylessMigrationLogError(error),
        });
      } finally {
        if (active) setLoading(false);
      }
    };
    void loadNetworks();
    return () => {
      active = false;
    };
  }, [sourceIndexedAccountIds, sourceWalletId]);

  const networkOrderMap = useMemo(
    () => new Map(networks.map((item, index) => [item.id, index])),
    [networks],
  );

  const defaultEnabledIds = useMemo(
    () =>
      networks.filter((item) => item.enabledByDefault).map((item) => item.id),
    [networks],
  );

  const sortSelectedIds = useCallback(
    (ids: string[]) =>
      Array.from(new Set(ids)).toSorted(
        (a, b) => (networkOrderMap.get(a) ?? 0) - (networkOrderMap.get(b) ?? 0),
      ),
    [networkOrderMap],
  );

  const toggleNetwork = useCallback(
    (networkId: string) => {
      if (checkingMissing) return;
      setSelectedIds((prev) =>
        prev.includes(networkId)
          ? prev.filter((id) => id !== networkId)
          : sortSelectedIds([...prev, networkId]),
      );
    },
    [checkingMissing, sortSelectedIds],
  );

  const handleToggleAllVisible = useCallback(
    (visibleNetworkIds: string[]) => {
      if (checkingMissing) return;
      setSelectedIds((prev) => {
        if (!visibleNetworkIds.length) {
          return prev;
        }
        const isAllVisibleSelected = visibleNetworkIds.every((id) =>
          prev.includes(id),
        );
        if (isAllVisibleSelected) {
          return prev.filter((id) => !visibleNetworkIds.includes(id));
        }
        return sortSelectedIds([...prev, ...visibleNetworkIds]);
      });
    },
    [checkingMissing, sortSelectedIds],
  );

  const handleResetToEnabled = useCallback(() => {
    if (!checkingMissing) setSelectedIds(defaultEnabledIds);
  }, [checkingMissing, defaultEnabledIds]);

  const handleNext = useCallback(() => {
    if (selectedIds.length === 0 || loading) return;
    void start(async (isCurrent) => {
      const hasCheckFn =
        typeof backgroundApiProxy.serviceKeylessMigration
          ?.checkMissingMigrationAddresses === 'function';
      const checkStartedAt = Date.now();
      const missingSummary = hasCheckFn
        ? await backgroundApiProxy.serviceKeylessMigration
            .checkMissingMigrationAddresses({
              sourceWalletId,
              sourceIndexedAccountIds,
              targetWalletId,
              targetIndexedAccountId,
              networkIds: selectedIds,
            })
            .catch((error) => {
              defaultLogger.wallet.keylessMigration.missingAddressesCheckFailed(
                {
                  stage: 'step4Next',
                  durationMs: Date.now() - checkStartedAt,
                  ...buildKeylessMigrationLogError(error),
                },
              );
              return undefined;
            })
        : undefined;

      if (!isCurrent()) return;
      navigation.push(
        EAccountManagerStacksRoutes.KeylessMigrationAddressSetup,
        {
          initialMissingSummary: missingSummary,
          sourceWalletId,
          sourceIndexedAccountIds,
          networkIds: selectedIds,
          targetWalletId,
          targetIndexedAccountId,
        },
      );
    });
  }, [
    start,
    loading,
    navigation,
    selectedIds,
    sourceIndexedAccountIds,
    sourceWalletId,
    targetIndexedAccountId,
    targetWalletId,
  ]);

  return (
    <Page scrollEnabled>
      <Page.Header
        title={copy.step4.title}
        headerRight={() => <KeylessMigrationCloseButton galleryStep="step4" />}
        headerSearchBarOptions={{
          placeholder: intl.formatMessage({
            id: ETranslations.placeholder_search_networks,
          }),
          onSearchTextChange: setSearchKey,
          searchBarInputValue: searchKey,
        }}
      />
      <KeylessMigrationStepBar currentStep={4} />
      <Page.Body>
        <KeylessMigrationNetworksContent
          networks={networks}
          selectedIds={selectedIds}
          searchKey={searchKey}
          loading={loading}
          onToggleNetwork={toggleNetwork}
          onToggleAllVisible={handleToggleAllVisible}
          onResetToEnabled={handleResetToEnabled}
        />
      </Page.Body>
      <MigrationSelectionFooter
        selection={{
          value: loading
            ? undefined
            : getNetworkSelectionText(copy.selection, networks, selectedIds),
        }}
        onConfirm={handleNext}
        onConfirmText={intl.formatMessage({ id: ETranslations.global_next })}
        confirmButtonProps={{
          disabled: selectedIds.length === 0 || loading || checkingMissing,
          loading: checkingMissing,
          testID: 'keyless-migration-start-scan-btn',
        }}
      />
      <KeylessMigrationExitPrevent />
    </Page>
  );
}

export default KeylessMigrationNetworksPage;
