import { useCallback } from 'react';

import { useIntl } from 'react-intl';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EModalRoutes } from '@onekeyhq/shared/src/routes';
import { EModalSignAndVerifyRoutes } from '@onekeyhq/shared/src/routes/signAndVerify';
import { resolveBeforeTimeout } from '@onekeyhq/shared/src/utils/timerUtils';

import { WalletMoreItem } from './WalletMoreItem';

// How long the menu may wait for the accounts before it opens without the entry.
const SIGN_ACCOUNTS_WAIT_MS = 300;

// Whether the entry shows: the menu asks before it opens. The lookup walks
// every account that can sign, so a slow or failed one leaves the entry out of
// this opening instead of holding up the others. Never rejects.
export async function resolveHasSignAccounts(
  params: Parameters<
    typeof backgroundApiProxy.serviceInternalSignAndVerify.getSignAccounts
  >[0],
) {
  const accounts = await resolveBeforeTimeout(
    backgroundApiProxy.serviceInternalSignAndVerify
      .getSignAccounts(params)
      .catch(() => undefined),
    SIGN_ACCOUNTS_WAIT_MS,
  );
  return Boolean(accounts?.length);
}

export function WalletActionSignAndVerify({
  onClose,
}: {
  onClose: () => void;
}) {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const { activeAccount } = useActiveAccount({ num: 0 });

  const {
    network,
    account,
    wallet,
    indexedAccount,
    deriveInfoItems,
    deriveType,
    isOthersWallet,
  } = activeAccount;

  const handleSignAndVerify = useCallback(async () => {
    if (!network?.id || !wallet?.id) {
      return;
    }
    navigation.pushModal(EModalRoutes.SignAndVerifyModal, {
      screen: EModalSignAndVerifyRoutes.SignAndVerifyMessage,
      params: {
        networkId: network?.id,
        accountId: account?.id,
        walletId: wallet?.id,
        indexedAccountId: indexedAccount?.id,
        deriveInfoItems,
        deriveType,
        isOthersWallet,
      },
    });
    onClose();
  }, [
    navigation,
    onClose,
    account,
    deriveInfoItems,
    deriveType,
    indexedAccount,
    isOthersWallet,
    network,
    wallet,
  ]);

  return (
    <WalletMoreItem
      trackID="wallet-action-sign-and-verify"
      icon="SignatureOutline"
      label={intl.formatMessage({
        id: ETranslations.message_signing_main_title,
      })}
      onClose={() => {}}
      onPress={handleSignAndVerify}
    />
  );
}
