import { useCallback } from 'react';

import { useIntl } from 'react-intl';

import { Dialog } from '@onekeyhq/components';
import type { IOnDialogConfirm } from '@onekeyhq/components/src/composite/Dialog/type';
import { AccountSelectorProviderMirror } from '@onekeyhq/kit/src/components/AccountSelector';
import type { IDBWallet } from '@onekeyhq/kit-bg/src/dbs/local/types';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';

import { useAddReferralEvmAddress } from './useAddReferralEvmAddress';

type IAddEvmAddressFooterProps = {
  wallet: IDBWallet;
  onCreated: () => Promise<unknown>;
};

function AddEvmAddressFooterView({
  wallet,
  onCreated,
}: IAddEvmAddressFooterProps) {
  const intl = useIntl();
  const { addEvmAddress, isAdding } = useAddReferralEvmAddress();

  const onConfirm: IOnDialogConfirm = useCallback(
    async ({ preventClose }) => {
      // Settles the footer's own loading at once: it belongs to the dialog and
      // would stay on the button of another wallet picked meanwhile.
      preventClose();
      await addEvmAddress({ wallet, onCreated });
    },
    [addEvmAddress, onCreated, wallet],
  );

  return (
    <Dialog.Footer
      showCancelButton={false}
      onConfirm={onConfirm}
      onConfirmText={intl.formatMessage({
        id: ETranslations.referral_add_eth_address__action,
      })}
      confirmButtonProps={{ loading: isAdding }}
    />
  );
}

// The bind dialog's footer for a third-party wallet without an EVM address: its
// primary button adds the address, then gives way to Apply. The dialog renders
// outside any account selector, so this brings its own.
export function AddEvmAddressFooter(props: IAddEvmAddressFooterProps) {
  return (
    <AccountSelectorProviderMirror
      config={{ sceneName: EAccountSelectorSceneName.home }}
      enabledNum={[0]}
    >
      <AddEvmAddressFooterView {...props} />
    </AccountSelectorProviderMirror>
  );
}
