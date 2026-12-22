import { useCallback, useRef } from 'react';

import { useIntl } from 'react-intl';

import { SizableText, XStack } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { AccountSelectorProviderMirror } from '@onekeyhq/kit/src/components/AccountSelector';
import { useAccountSelectorCreateAddress } from '@onekeyhq/kit/src/components/AccountSelector/hooks/useAccountSelectorCreateAddress';
import { useIsMounted } from '@onekeyhq/kit/src/hooks/useIsMounted';
import { shouldContinueLedgerAutoCreateForCoreAppsCheckResult } from '@onekeyhq/kit/src/provider/Container/ThirdPartyHardwareUiStateContainer/ledgerCoreAppsReadyUtils';
import { ensureLedgerCoreAppsReady } from '@onekeyhq/kit/src/provider/Container/ThirdPartyHardwareUiStateContainer/LedgerInstallCoreAppsDialog';
import type { IDBWallet } from '@onekeyhq/kit-bg/src/dbs/local/types';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import { getLedgerAppNameOfNetwork } from '@onekeyhq/shared/src/hardware/config/ledger';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import { EHardwareVendor } from '@onekeyhq/shared/types/device';

type INoEvmAddressHintProps = {
  wallet: IDBWallet;
  onCreated: () => Promise<unknown>;
};

function NoEvmAddressHintView({ wallet, onCreated }: INoEvmAddressHintProps) {
  const intl = useIntl();
  const { createAddress } = useAccountSelectorCreateAddress();
  // A Ledger derives an EVM address only with its Ethereum app installed.
  const ledgerAppName =
    wallet.associatedDeviceInfo?.vendor === EHardwareVendor.ledger
      ? getLedgerAppNameOfNetwork({ networkId: getNetworkIdsMap().eth })
      : undefined;
  const isCreatingRef = useRef(false);
  // Closing the dialog or picking another wallet stops the flow before it
  // creates the address; once created, the dialog is always told.
  const isMountedRef = useIsMounted();

  const onPress = useCallback(async () => {
    if (isCreatingRef.current) return;
    isCreatingRef.current = true;
    try {
      if (ledgerAppName) {
        const ready = await ensureLedgerCoreAppsReady({
          walletId: wallet.id,
          requiredApps: [ledgerAppName],
          isActive: () => isMountedRef.current,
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
        )
          return;
        if (!isMountedRef.current) return;
      }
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
      if (!created?.accounts.length) return;
      // The server learns when this wallet was created before its bind
      // window is read again.
      await backgroundApiProxy.serviceReferralCode
        .recordPendingWalletCreations({ walletId: wallet.id })
        .catch(() => undefined);
      // Held until the list is re-read, so a second tap cannot run it again.
      await onCreated();
    } finally {
      isCreatingRef.current = false;
    }
  }, [ledgerAppName, wallet.id, createAddress, onCreated, intl, isMountedRef]);

  return (
    <XStack gap="$3" alignItems="center" flexWrap="wrap">
      <SizableText size="$bodyMd" color="$textSubdued">
        {intl.formatMessage({ id: ETranslations.referral_perks_no_evm__title })}
      </SizableText>
      <SizableText
        testID="referral-create-evm-address"
        size="$bodyMdMedium"
        textDecorationLine="underline"
        cursor="pointer"
        onPress={onPress}
      >
        {ledgerAppName
          ? intl.formatMessage({
              id: ETranslations.referral_ledger_install_eth_app__action,
            })
          : intl.formatMessage({ id: ETranslations.global_create_address })}
      </SizableText>
    </XStack>
  );
}

// The bind dialog's line for a third-party wallet without an EVM address, with
// the action that adds it: a Ledger is first offered its Ethereum app (the
// install dialog wallet setup uses), other vendors create the address directly.
// The dialog renders outside any account selector, so it brings its own.
export function NoEvmAddressHint(props: INoEvmAddressHintProps) {
  return (
    <AccountSelectorProviderMirror
      config={{ sceneName: EAccountSelectorSceneName.home }}
      enabledNum={[0]}
    >
      <NoEvmAddressHintView {...props} />
    </AccountSelectorProviderMirror>
  );
}
