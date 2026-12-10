import { useCallback } from 'react';

import { useOneKeyAuth } from '@onekeyhq/kit/src/components/OneKeyAuth/useOneKeyAuth';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { getNetworkIdsSupportFilterScamHistory } from '@onekeyhq/shared/src/config/presetNetworks';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { EModalRoutes } from '@onekeyhq/shared/src/routes';
import { EModalBulkExportHistoryRoutes } from '@onekeyhq/shared/src/routes/bulkExportHistory';
import { EPrimeFeatures } from '@onekeyhq/shared/src/routes/prime';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

const filterScamHistorySupportedNetworkIds = new Set(
  getNetworkIdsSupportFilterScamHistory(),
);

// The History tab's hide-risk and hide-small switches plus its export entry.
// Wide web layouts show them in the filter row's "More" menu, the others
// behind the tab bar's settings icon.
export function useTxHistorySettings() {
  const [settings, setSettings] = useSettingsPersistAtom();
  const { isPrimeSubscriptionActive } = useOneKeyAuth();
  const navigation = useAppNavigation();
  const {
    activeAccount: { network },
  } = useActiveAccount({ num: 0 });
  const networkId = network?.id;
  const isPrimeActive = !!isPrimeSubscriptionActive;

  const onFilterScamHistoryChange = useCallback(
    (value: boolean) => {
      setSettings((v) => ({ ...v, isFilterScamHistoryEnabled: !!value }));
      appEventBus.emit(EAppEventBusNames.RefreshHistoryList, undefined);
    },
    [setSettings],
  );

  const onFilterLowValueHistoryChange = useCallback(
    (value: boolean) => {
      setSettings((v) => ({ ...v, isFilterLowValueHistoryEnabled: !!value }));
      appEventBus.emit(EAppEventBusNames.RefreshHistoryList, undefined);
    },
    [setSettings],
  );

  // A popover closes and settles before the export modal opens over it; the
  // filter page passes nothing and stays open under it.
  const exportHistory = useCallback(
    async (closePanel?: () => Promise<void> | void) => {
      defaultLogger.prime.subscription.primeEntryClick({
        featureName: EPrimeFeatures.HistoryExport,
        entryPoint: 'historySettings',
        isPrimeActive,
      });
      if (closePanel) {
        await closePanel();
        await timerUtils.wait(150);
      }
      navigation.pushModal(EModalRoutes.BulkExportHistoryModal, {
        screen: EModalBulkExportHistoryRoutes.BulkExportHistoryModal,
        params: { networkId },
      });
    },
    [isPrimeActive, navigation, networkId],
  );

  return {
    filterScamHistorySupported:
      !!network?.isAllNetworks ||
      filterScamHistorySupportedNetworkIds.has(networkId ?? ''),
    networkName: network?.name ?? '',
    isFilterScamHistoryEnabled: !!settings.isFilterScamHistoryEnabled,
    isFilterLowValueHistoryEnabled: !!settings.isFilterLowValueHistoryEnabled,
    isPrimeActive,
    onFilterScamHistoryChange,
    onFilterLowValueHistoryChange,
    exportHistory,
  };
}
