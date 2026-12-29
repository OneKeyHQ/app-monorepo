import { useCallback } from 'react';

import { useIntl } from 'react-intl';

import { useOneKeyAuth } from '@onekeyhq/kit/src/components/OneKeyAuth/useOneKeyAuth';
import type { IAccountSelectorActiveAccountInfo } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { useAccountSelectorLazyAction } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector/actionsLazy';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { EPrimeFeatures } from '@onekeyhq/shared/src/routes/prime';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

import { usePrimeToolNavigation } from '../../../Prime/hooks/usePrimeToolNavigation';

import { WalletMoreItem } from './WalletMoreItem';

// Prime entries of the wallet More menu besides bulk send.

type IActiveContext = {
  walletId?: string;
  networkId?: string;
};

function useIsSameActiveContext() {
  const runAccountSelectorAction = useAccountSelectorLazyAction();
  // The item unmounts with the sheet, so the latest selection is read from
  // the account selector store.
  return useCallback(
    (context: IActiveContext) => async () => {
      const latest: IAccountSelectorActiveAccountInfo =
        await runAccountSelectorAction('getActiveAccount', { num: 0 });
      return (
        latest.wallet?.id === context.walletId &&
        latest.network?.id === context.networkId
      );
    },
    [runAccountSelectorAction],
  );
}

export function WalletActionBulkCopyAddresses({
  onClose,
}: {
  onClose: () => void;
}) {
  const intl = useIntl();
  const {
    activeAccount: { network, wallet },
  } = useActiveAccount({ num: 0 });
  const { user, isPrimeActive, isPrimeSubscriptionActive } = useOneKeyAuth();
  const hasPrimeAccess = Boolean(
    isPrimeSubscriptionActive && user?.onekeyUserId,
  );
  const { openBulkCopyAddresses } = usePrimeToolNavigation();
  const isSameActiveContext = useIsSameActiveContext();

  const handlePress = useCallback(async () => {
    onClose();
    await timerUtils.wait(150);
    if (!hasPrimeAccess) {
      defaultLogger.prime.subscription.primeEntryClick({
        featureName: EPrimeFeatures.BulkCopyAddresses,
        entryPoint: 'walletMore',
        isPrimeActive,
      });
    }
    await openBulkCopyAddresses({
      walletId: wallet?.id,
      networkId: network?.id,
      isContextValid: isSameActiveContext({
        walletId: wallet?.id,
        networkId: network?.id,
      }),
    });
  }, [
    onClose,
    hasPrimeAccess,
    isPrimeActive,
    network?.id,
    openBulkCopyAddresses,
    isSameActiveContext,
    wallet?.id,
  ]);

  return (
    <WalletMoreItem
      testID="wallet-action-bulk-copy-addresses"
      trackID="wallet-action-bulk-copy-addresses"
      // Copy address already uses Copy3Outline in the same sheet.
      icon="FilesOutline"
      label={intl.formatMessage({
        id: ETranslations.global_bulk_copy_addresses,
      })}
      isPrimeFeature
      hasPrimeAccess={hasPrimeAccess}
      onClose={() => {}}
      onPress={handlePress}
    />
  );
}

export function WalletActionAddressRiskCheck({
  onClose,
}: {
  onClose: () => void;
}) {
  const intl = useIntl();
  const {
    activeAccount: { network, wallet },
  } = useActiveAccount({ num: 0 });
  const { user, isPrimeActive, isPrimeSubscriptionActive } = useOneKeyAuth();
  const hasPrimeAccess = Boolean(
    isPrimeSubscriptionActive && user?.onekeyUserId,
  );
  const { openAddressRiskCheck } = usePrimeToolNavigation();
  const isSameActiveContext = useIsSameActiveContext();

  const handlePress = useCallback(async () => {
    onClose();
    await timerUtils.wait(150);
    if (!hasPrimeAccess) {
      defaultLogger.prime.subscription.primeEntryClick({
        featureName: EPrimeFeatures.AddressRiskCheck,
        entryPoint: 'walletMore',
        isPrimeActive,
      });
    }
    await openAddressRiskCheck({
      networkId: network?.id,
      isContextValid: isSameActiveContext({
        walletId: wallet?.id,
        networkId: network?.id,
      }),
    });
  }, [
    onClose,
    hasPrimeAccess,
    isPrimeActive,
    network?.id,
    openAddressRiskCheck,
    isSameActiveContext,
    wallet?.id,
  ]);

  return (
    <WalletMoreItem
      testID="wallet-action-address-risk-check"
      trackID="wallet-action-address-risk-check"
      icon="ChecklistBoxSearchOutline"
      label={intl.formatMessage({
        id: ETranslations.address_risk_check__title,
      })}
      isPrimeFeature
      hasPrimeAccess={hasPrimeAccess}
      onClose={() => {}}
      onPress={handlePress}
    />
  );
}
