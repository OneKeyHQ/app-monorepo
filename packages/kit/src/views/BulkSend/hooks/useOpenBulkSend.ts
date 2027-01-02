import { useCallback } from 'react';

import { useOneKeyAuth } from '@onekeyhq/kit/src/components/OneKeyAuth/useOneKeyAuth';
import type { IAccountSelectorActiveAccountInfo } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { useAccountSelectorLazyAction } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector/actionsLazy';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EPrimeFeatures } from '@onekeyhq/shared/src/routes/prime';

import { usePrimeFeatureAccess } from '../../Prime/hooks/usePrimeFeatureAccess';
import { canAccessBulkSend } from '../access';

import { useBulkSendModeDialog } from './useBulkSendModeDialog';
import { useNavigateToBulkSend } from './useNavigateToBulkSend';

/** Opens bulk send for the active account, through the Prime gate. */
export function useOpenBulkSend() {
  const { activeAccount } = useActiveAccount({ num: 0 });
  const { network, account, indexedAccount, wallet } = activeAccount;
  const runAccountSelectorAction = useAccountSelectorLazyAction();
  const { user, isPrimeSubscriptionActive } = useOneKeyAuth();
  // Access without free-trial metering (E2E / Prime); free users go through
  // the gate.
  const hasBulkSendAccess = canAccessBulkSend({
    isE2E: platformEnv.isE2E === true,
    isPrimeActive: Boolean(isPrimeSubscriptionActive),
    oneKeyUserId: user?.onekeyUserId,
  });
  const { ensureFeatureAccess } = usePrimeFeatureAccess();
  const navigateToBulkSend = useNavigateToBulkSend();
  const showBulkSendModeDialog = useBulkSendModeDialog();

  const openBulkSend = useCallback(async () => {
    if (!hasBulkSendAccess) {
      // The bulk send pages open in the extension expand tab, which runs
      // the login and page-level gate itself.
      const access = await ensureFeatureAccess({
        featureId: EPrimeFeatures.BulkSend,
        networkId: network?.id,
        // A wallet, network or account switched while the gate waited drops
        // the press. The entry may unmount with its menu, so the latest
        // selection is read from the account selector store.
        isContextValid: async () => {
          const latest: IAccountSelectorActiveAccountInfo =
            await runAccountSelectorAction('getActiveAccount', { num: 0 });
          return (
            latest.wallet?.id === wallet?.id &&
            latest.network?.id === network?.id &&
            latest.account?.id === account?.id &&
            latest.indexedAccount?.id === indexedAccount?.id
          );
        },
        extPopup: { mode: 'passThrough' },
      });
      if (!access.granted) {
        return;
      }
    }

    showBulkSendModeDialog({
      onSelect: (mode) => {
        void navigateToBulkSend({
          networkId: network?.id,
          accountId: account?.id,
          indexedAccountId: indexedAccount?.id,
          bulkSendMode: mode,
        });
      },
    });
  }, [
    hasBulkSendAccess,
    navigateToBulkSend,
    showBulkSendModeDialog,
    ensureFeatureAccess,
    runAccountSelectorAction,
    wallet?.id,
    network?.id,
    account?.id,
    indexedAccount?.id,
  ]);

  return { hasBulkSendAccess, openBulkSend };
}
