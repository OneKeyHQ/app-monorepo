import { useCallback } from 'react';

import { useIntl } from 'react-intl';

import { Toast } from '@onekeyhq/components';
import { useAccountManualCreatingAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { ISwapCreateAddressAction } from '@onekeyhq/shared/types/swap/types';

import { useAccountSelectorCreateAddress } from '../../../components/AccountSelector/hooks/useAccountSelectorCreateAddress';

// Press handler of the "Enable trading on {network}" action button: creates the
// address the selected account lacks on a traded network.
export function useSwapCreateAddressPress(
  action: ISwapCreateAddressAction | undefined,
) {
  const intl = useIntl();
  const [, setAccountManualCreating] = useAccountManualCreatingAtom();
  const { createAddress } = useAccountSelectorCreateAddress();

  return useCallback(async () => {
    if (!action) return;
    const { key, num, account } = action;
    let created = false;
    setAccountManualCreating((prev) => ({ ...prev, key, isLoading: true }));
    try {
      // Resolves without an account when it cannot be created; it has
      // reported that itself.
      const result = await createAddress({
        num,
        account,
        selectAfterCreate: false,
      });
      created = Boolean(result?.accounts?.length);
      if (created) {
        Toast.success({
          title: intl.formatMessage({
            id: ETranslations.swap_page_toast_address_generated,
          }),
        });
      }
    } catch {
      Toast.error({
        title: intl.formatMessage({
          id: ETranslations.swap_page_toast_address_generated_fail,
        }),
      });
    } finally {
      // The key outlives a successful creation so the button does not offer
      // the same address again before the next warning check drops its
      // marker. A failed creation clears it: the button stays for a retry.
      // A creation started meanwhile for another address owns the state now.
      setAccountManualCreating((prev) =>
        prev.key === key
          ? { ...prev, key: created ? key : undefined, isLoading: false }
          : prev,
      );
    }
  }, [action, createAddress, intl, setAccountManualCreating]);
}
