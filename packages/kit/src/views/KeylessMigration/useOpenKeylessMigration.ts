import { useCallback } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useOneKeyAuth } from '@onekeyhq/kit/src/components/OneKeyAuth/useOneKeyAuth';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import {
  EAccountManagerStacksRoutes,
  EModalRoutes,
} from '@onekeyhq/shared/src/routes';

export function useOpenKeylessMigration() {
  const navigation = useAppNavigation();
  const { loginOneKeyId } = useOneKeyAuth();

  const openKeylessMigration = useCallback(
    async ({
      sourceWalletId,
      skipLoginCheck = false,
    }: {
      sourceWalletId: string;
      skipLoginCheck?: boolean;
    }) => {
      if (!skipLoginCheck) {
        try {
          const isLoggedIn = await backgroundApiProxy.servicePrime.isLoggedIn();
          if (!isLoggedIn) {
            // Best-effort 1-click OneKey ID login via local Keyless credential
            // so gas subsidy is immediately available if any chain lacks gas.
            // Never blocks offline migration if user skips or login fails.
            await loginOneKeyId().catch(() => undefined);
          }
        } catch {
          // Proceed to migration wizard even if prime status check fails.
        }
      }

      navigation.pushModal(EModalRoutes.AccountManagerStacks, {
        screen: EAccountManagerStacksRoutes.KeylessMigrationSourceAccounts,
        params: {
          sourceWalletId,
        },
      });
    },
    [loginOneKeyId, navigation],
  );

  return { openKeylessMigration };
}
