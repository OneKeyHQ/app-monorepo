// Everything the picker says that is not a name. Where the app has the words already they are its own. The English ones
// have no translation yet: each becomes a key of its own, and nothing else has to change.
import { useMemo } from 'react';

import { useIntl } from 'react-intl';

import { ETranslations } from '@onekeyhq/shared/src/locale';

import type { IntlShape } from 'react-intl';

const NOT_TRANSLATED = {
  chooseAccount: 'Choose an account',
  allWallets: 'All wallets and accounts',
  search: 'Search name or address',
  noMatch: (typed: string) => `No accounts match “${typed}”`,
  openHidden: 'Open a hidden wallet to search its accounts.',
  noWallets: 'No wallets yet',
  noWalletsNote: 'Add a wallet to choose an account from.',
  addWallet: 'Add wallet',
  addOnDevice: 'Add a wallet on this device',
  walletUnavailable: 'Wallet unavailable',
  noValue: 'Value not available',
  bitcoinOnly: 'Bitcoin-only',
  fix: 'Fix',
  hideAfterQuitting: 'Hide after quitting',
  cannotSwitch: (name: string) => `Couldn’t switch to ${name}`,
  notSwitched: 'Your account hasn’t changed. Try again in a moment.',
  cannotReadDevice: 'Couldn’t read this device',
  addDeviceAgain: 'Add it again with Add wallet.',
} as const;

const wordsOf = (intl: IntlShape) => {
  const t = (id: ETranslations, values?: Record<string, string>) =>
    intl.formatMessage({ id }, values);
  const more = t(ETranslations.global_more);
  const createAddress = t(ETranslations.global_create_address);
  return {
    ...NOT_TRANSLATED,
    wallets: t(ETranslations.global_wallets),
    accounts: t(ETranslations.global_accounts),
    standardWallet: t(ETranslations.global_standard_wallet),
    noStandardWallet: t(ETranslations.no_standard_wallet_desc),
    addStandard: t(
      ETranslations.create_qr_based_hidden_wallet_create_standard_wallet_title,
    ),
    addHidden: t(ETranslations.global_add_hidden_wallet),
    addAccount: t(ETranslations.global_add_account),
    addressType: t(ETranslations.address_type),
    noNetworkAccount: (network: string) =>
      t(ETranslations.no_network_account__msg, { network }),
    noAddress: t(ETranslations.wallet_no_address),
    notConnected: t(ETranslations.browser_dapp_not_connected__title),
    connected: t(ETranslations.global_connected),
    notRead: t(ETranslations.global_unknown_error_retry_message),
    retry: t(ETranslations.global_retry),
    unavailable: t(ETranslations.provider_unavailable),
    notBackedUp: t(ETranslations.wallet_backup_status_not_backed_up),
    deviceReset: t(ETranslations.wallet_device_reset__title),
    qrCode: t(ETranslations.global_qr_code),
    details: t(ETranslations.global_details),
    backUp: t(ETranslations.global_backup),
    moreFor: (name: string) => `${more}: ${name}`,
    moreForAccounts: (name: string) =>
      `${more}: ${name}, ${t(ETranslations.global_accounts)}`,
    createAddressFor: (name: string) => `${createAddress}: ${name}`,
  };
};
export type IWords = ReturnType<typeof wordsOf>;

export function useWords() {
  const intl = useIntl();
  return useMemo(() => wordsOf(intl), [intl]);
}
