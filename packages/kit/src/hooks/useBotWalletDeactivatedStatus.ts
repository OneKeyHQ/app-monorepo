import { useEffect, useMemo } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useKeylessWalletIsSunset } from '@onekeyhq/kit/src/components/KeylessWallet/useKeylessWallet';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';

export interface IBotWalletDeactivatedStatus {
  isBotWallet: boolean;
  isBotWalletDeactivated: boolean;
  isKeylessSunsetWallet?: boolean;
}

export function useBotWalletDeactivatedStatus({
  walletId,
}: {
  walletId?: string;
}): IBotWalletDeactivatedStatus {
  const isRealBotWallet = useMemo(
    () => accountUtils.isBotWallet({ walletId }),
    [walletId],
  );
  const isKeylessWallet = useMemo(
    () => accountUtils.isKeylessWallet({ walletId }),
    [walletId],
  );
  const isKeylessSunset = useKeylessWalletIsSunset();
  const isKeylessSunsetWallet = isKeylessWallet && isKeylessSunset;

  const { result, run } = usePromiseResult(
    async () => {
      if (!walletId || !isRealBotWallet) {
        return false;
      }
      return backgroundApiProxy.serviceAccount.isBotWalletDeactivated({
        walletId,
      });
    },
    [walletId, isRealBotWallet],
    {
      checkIsFocused: false,
    },
  );

  // Refresh when bot wallet metadata changes. ServiceAccount.deactivate /
  // reactivateBotWallet emit WalletUpdate (debounced) via
  // scheduleWalletUpdateForBotMetadata, so subscribing here keeps every
  // dependent UI in sync without requiring a page refresh.
  useEffect(() => {
    if (!isRealBotWallet) return;
    appEventBus.on(EAppEventBusNames.WalletUpdate, run);
    return () => {
      appEventBus.off(EAppEventBusNames.WalletUpdate, run);
    };
  }, [isRealBotWallet, run]);

  return {
    isBotWallet: isRealBotWallet || isKeylessSunsetWallet,
    isBotWalletDeactivated: !!result || isKeylessSunsetWallet,
    isKeylessSunsetWallet,
  };
}
