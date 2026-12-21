import { useCallback, useEffect, useRef } from 'react';

import { useIntl } from 'react-intl';

import { SizableText, YStack } from '@onekeyhq/components';
import { AccountSelectorProviderMirror } from '@onekeyhq/kit/src/components/AccountSelector';
import { useAccountSelectorCreateAddress } from '@onekeyhq/kit/src/components/AccountSelector/hooks/useAccountSelectorCreateAddress';
import { shouldContinueLedgerAutoCreateForCoreAppsCheckResult } from '@onekeyhq/kit/src/provider/Container/ThirdPartyHardwareUiStateContainer/ledgerCoreAppsReadyUtils';
import { ensureLedgerCoreAppsReady } from '@onekeyhq/kit/src/provider/Container/ThirdPartyHardwareUiStateContainer/LedgerInstallCoreAppsDialog';
import type { IDBWallet } from '@onekeyhq/kit-bg/src/dbs/local/types';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import { getVendorProfile } from '@onekeyhq/shared/src/hardware/config/vendorProfile';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';

type INoEvmAddressHintProps = {
  wallet: IDBWallet;
  onCreated: () => Promise<unknown>;
};

function NoEvmAddressHintView({ wallet, onCreated }: INoEvmAddressHintProps) {
  const intl = useIntl();
  const { createAddress } = useAccountSelectorCreateAddress();
  // A Ledger derives an EVM address only with its Ethereum app installed.
  const needsEthereumApp =
    getVendorProfile(wallet.associatedDeviceInfo?.vendor)
      .addAccountDefaultNetworkMode === 'ledgerAppAware';
  const isCreatingRef = useRef(false);
  // Closing the dialog or picking another wallet mid-flow drops the rest.
  const isMountedRef = useRef(true);
  useEffect(
    () => () => {
      isMountedRef.current = false;
    },
    [],
  );

  const onPress = useCallback(async () => {
    if (isCreatingRef.current) return;
    isCreatingRef.current = true;
    try {
      if (needsEthereumApp) {
        const ready = await ensureLedgerCoreAppsReady({
          walletId: wallet.id,
          requiredApps: ['Ethereum'],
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
      // Held until the list is re-read, so a second tap cannot run it again.
      if (created?.accounts.length && isMountedRef.current) await onCreated();
    } finally {
      isCreatingRef.current = false;
    }
  }, [needsEthereumApp, wallet.id, createAddress, onCreated]);

  return (
    // The action sits on its own line: inline, CJK text breaks inside it.
    <YStack mt="$1" gap="$1" alignItems="flex-start">
      <SizableText size="$bodyMd" color="$textSubdued">
        {/* The notice used wherever an address is missing; its empty {path}
            leaves a stray space, removed here. */}
        {intl
          .formatMessage(
            { id: ETranslations.global_private_key_error },
            { network: 'EVM', path: '' },
          )
          .replace(/\s+(?=[.,。])/g, '')
          .replace(/\s{2,}/g, ' ')}
      </SizableText>
      <SizableText
        testID="referral-create-evm-address"
        size="$bodyMdMedium"
        textDecorationLine="underline"
        cursor="pointer"
        onPress={onPress}
      >
        {needsEthereumApp
          ? intl.formatMessage(
              { id: ETranslations.hardware_third_party_install_app__title },
              { appName: 'Ethereum' },
            )
          : intl.formatMessage({ id: ETranslations.global_create_address })}
      </SizableText>
    </YStack>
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
