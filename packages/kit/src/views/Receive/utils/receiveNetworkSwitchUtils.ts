import type { IReceiveSwitchEntry } from '@onekeyhq/shared/src/routes';
import type { IToken } from '@onekeyhq/shared/types/token';

// Whether the Receive page card header offers the network switch. The entry
// decides eligibility (fixed-destination entries pass no switchEntry); the
// page state decides availability (a running hardware verification or
// share-image generation disables the trigger).
export function resolveReceiveNetworkSwitchable({
  switchEntry,
  exchangeSource,
  isBtcUsedAddressVerifyMode,
  memberCount,
  isVerifying,
  isPreparingShare,
}: {
  switchEntry?: IReceiveSwitchEntry;
  exchangeSource?: string;
  isBtcUsedAddressVerifyMode?: boolean;
  memberCount: number;
  isVerifying?: boolean;
  isPreparingShare?: boolean;
}): { isSwitchable: boolean; isSwitchEnabled: boolean } {
  const isSwitchable =
    !!switchEntry &&
    !exchangeSource &&
    !isBtcUsedAddressVerifyMode &&
    (switchEntry === 'network' || memberCount >= 2);
  return {
    isSwitchable,
    isSwitchEnabled: isSwitchable && !isVerifying && !isPreparingShare,
  };
}

type IReceiveExchangeAccount = { accountId: string; networkId: string };

export async function resolveReceiveExchangeDestination({
  selectedToken,
  networkId,
  accountId,
  indexedAccountId,
  pinnedAccount,
  resolveDefaultAccount,
}: {
  selectedToken: Pick<IToken, 'networkId' | 'accountId'>;
  networkId?: string;
  accountId?: string;
  indexedAccountId?: string;
  pinnedAccount?: IReceiveExchangeAccount;
  resolveDefaultAccount: (
    params: IReceiveExchangeAccount & { indexedAccountId: string | undefined },
  ) => Promise<string>;
}) {
  const selectedNetworkId = selectedToken.networkId ?? networkId ?? '';
  if (pinnedAccount?.networkId === selectedNetworkId) {
    return { ...pinnedAccount, isAccountPinned: true };
  }

  const selectedAccountId = await resolveDefaultAccount({
    networkId: selectedNetworkId,
    indexedAccountId,
    accountId: selectedToken.accountId ?? accountId ?? '',
  });
  return {
    accountId: selectedAccountId,
    networkId: selectedNetworkId,
    isAccountPinned: false,
  };
}
