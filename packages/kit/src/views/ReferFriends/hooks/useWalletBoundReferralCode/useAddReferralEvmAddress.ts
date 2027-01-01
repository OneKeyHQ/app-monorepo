import { useCallback, useRef, useState } from 'react';

import { useIntl } from 'react-intl';

import { useAccountSelectorCreateAddress } from '@onekeyhq/kit/src/components/AccountSelector/hooks/useAccountSelectorCreateAddress';
import { useIsMounted } from '@onekeyhq/kit/src/hooks/useIsMounted';
import { shouldContinueLedgerAutoCreateForCoreAppsCheckResult } from '@onekeyhq/kit/src/provider/Container/ThirdPartyHardwareUiStateContainer/ledgerCoreAppsReadyUtils';
import { ensureLedgerCoreAppsReady } from '@onekeyhq/kit/src/provider/Container/ThirdPartyHardwareUiStateContainer/LedgerInstallCoreAppsDialog';
import type { IDBWallet } from '@onekeyhq/kit-bg/src/dbs/local/types';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import { getLedgerAppNameOfNetwork } from '@onekeyhq/shared/src/hardware/config/ledger';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EHardwareVendor } from '@onekeyhq/shared/types/device';

// Adds the first EVM address of a third-party wallet, the one it binds with. A
// Ledger is offered its Ethereum app first, only when it is missing (the
// install dialog wallet setup uses); other vendors create the address directly.
// `addEvmAddress` resolves `true` once the address exists; a second call while
// one is running does nothing. Needs an account selector provider.
export function useAddReferralEvmAddress() {
  const intl = useIntl();
  const { createAddress } = useAccountSelectorCreateAddress();
  const isAddingRef = useRef(false);
  const [isAdding, setIsAdding] = useState(false);
  // Closing the dialog or picking another wallet stops the flow before it
  // creates the address.
  const isMountedRef = useIsMounted();

  const addEvmAddress = useCallback(
    async ({
      wallet,
      isActive: isCallerActive,
      beforeCreate,
      onCreated,
    }: {
      wallet: IDBWallet;
      // `false` stops the flow too, while still mounted.
      isActive?: () => boolean;
      // Awaited right before the address is created.
      beforeCreate?: () => Promise<void>;
      // Awaited as part of the flow, also when unmounted meanwhile.
      onCreated?: () => Promise<unknown>;
    }): Promise<boolean> => {
      if (isAddingRef.current) return false;
      isAddingRef.current = true;
      setIsAdding(true);
      const isActive = () =>
        isMountedRef.current && (isCallerActive?.() ?? true);
      try {
        const ledgerAppName =
          wallet.associatedDeviceInfo?.vendor === EHardwareVendor.ledger
            ? getLedgerAppNameOfNetwork({ networkId: getNetworkIdsMap().eth })
            : undefined;
        if (ledgerAppName) {
          const ready = await ensureLedgerCoreAppsReady({
            walletId: wallet.id,
            requiredApps: [ledgerAppName],
            isActive,
            title: intl.formatMessage({
              id: ETranslations.referral_ledger_eth_app__title,
            }),
            description: intl.formatMessage({
              id: ETranslations.referral_ledger_eth_app__desc,
            }),
          }).catch(() => undefined);
          // An unreachable device still gets the install offer from the create
          // flow itself; only a declined install stops here.
          if (
            ready &&
            !shouldContinueLedgerAutoCreateForCoreAppsCheckResult(ready)
          ) {
            return false;
          }
        }
        if (!isActive()) return false;
        await beforeCreate?.();
        const created = await createAddress({
          num: 0,
          account: {
            walletId: wallet.id,
            networkId: getNetworkIdsMap().eth,
            // No id: creates account #1 (index 0) even if it was removed.
            indexedAccountId: undefined,
            deriveType: 'default',
          },
        }).catch(() => undefined);
        if (!created?.accounts.length) return false;
        await onCreated?.();
        return true;
      } finally {
        isAddingRef.current = false;
        setIsAdding(false);
      }
    },
    [createAddress, intl, isMountedRef],
  );
  return { addEvmAddress, isAdding };
}
