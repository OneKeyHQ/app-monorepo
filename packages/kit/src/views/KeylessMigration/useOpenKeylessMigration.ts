import { useCallback } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { keylessMigrationProgressAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/keyless';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import {
  EAccountManagerStacksRoutes,
  EModalRoutes,
} from '@onekeyhq/shared/src/routes';
import { EKeylessMigrationPhase } from '@onekeyhq/shared/types/keylessMigration';

export function useOpenKeylessMigration() {
  const navigation = useAppNavigation();

  const openKeylessMigration = useCallback(
    async ({ sourceWalletId }: { sourceWalletId: string }) => {
      const currentProgress = await keylessMigrationProgressAtom
        ?.get?.()
        .catch(() => undefined);
      if (
        (currentProgress?.phase === EKeylessMigrationPhase.Executing ||
          currentProgress?.phase === EKeylessMigrationPhase.Paused) &&
        currentProgress.sourceWalletId === sourceWalletId &&
        currentProgress.planId &&
        currentProgress.targetWalletId
      ) {
        defaultLogger.wallet.keylessMigration.flowOpened({
          resumedExecuting: true,
        });
        navigation.pushModal(EModalRoutes.AccountManagerStacks, {
          screen: EAccountManagerStacksRoutes.KeylessMigrationProgress,
          params: {
            planId: currentProgress.planId,
            signOnly: currentProgress.signOnly !== false,
            sourceWalletId,
            targetWalletId: currentProgress.targetWalletId,
            targetIndexedAccountId: currentProgress.targetIndexedAccountId,
            includeNativeGasSweep: Boolean(
              currentProgress.includeNativeGasSweep,
            ),
          },
        });
        return;
      }

      // Offer the optional subsidy login only after the user selects assets.
      defaultLogger.wallet.keylessMigration.flowOpened({
        resumedExecuting: false,
        autoLoginStatus: 'skipped',
      });

      await backgroundApiProxy.serviceKeylessMigration
        .resetIdleProgressIfNotExecuting?.()
        .catch(() => undefined);

      navigation.pushModal(EModalRoutes.AccountManagerStacks, {
        screen: EAccountManagerStacksRoutes.KeylessMigrationSourceAccounts,
        params: {
          sourceWalletId,
        },
      });
    },
    [navigation],
  );

  return { openKeylessMigration };
}
