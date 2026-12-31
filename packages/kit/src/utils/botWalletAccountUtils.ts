import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { isKeylessSunset } from '@onekeyhq/kit-bg/src/utils/keylessSunset';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { EKeylessSunsetPhase } from '@onekeyhq/shared/types/setting';

import { showBotWalletDisabledToast } from './botWalletDisabledToast';

export type IDeactivatedWalletBlockReason = 'bot' | 'keylessSunset';

// Bulk copy requires an explicit allowance. A failed phase lookup is neither
// permission to expose addresses nor evidence that the wallet was retired.
export async function getWalletAccessStatus({
  walletId,
}: {
  walletId?: string;
}): Promise<IDeactivatedWalletBlockReason | 'allowed' | 'unavailable'> {
  if (!walletId) {
    return 'unavailable';
  }
  if (accountUtils.isKeylessWallet({ walletId })) {
    try {
      const sunsetConfig =
        await backgroundApiProxy.serviceSetting?.getEffectiveKeylessSunsetConfig?.();
      if (sunsetConfig?.phase === EKeylessSunsetPhase.Active) return 'allowed';
      return isKeylessSunset(sunsetConfig?.phase)
        ? 'keylessSunset'
        : 'unavailable';
    } catch {
      return 'unavailable';
    }
  }
  if (!accountUtils.isBotWallet({ walletId })) {
    return 'allowed';
  }
  const isDeactivated =
    await backgroundApiProxy.serviceAccount.isBotWalletDeactivated({
      walletId,
    });
  return isDeactivated ? 'bot' : 'allowed';
}

type IWalletDestination = {
  walletId?: string | null;
  accountId?: string | null;
  indexedAccountId?: string | null;
};

// The destination can be a different account from the one on Home, and
// cross-network entries sometimes only have an indexed account.
export function getKeylessDestinationWalletId({
  walletId,
  accountId,
  indexedAccountId,
}: IWalletDestination) {
  if (walletId && accountUtils.isKeylessWallet({ walletId })) return walletId;
  for (const id of [accountId, indexedAccountId]) {
    if (id) {
      const owner = accountUtils.getWalletIdFromAccountId({ accountId: id });
      if (accountUtils.isKeylessWallet({ walletId: owner })) return owner;
    }
  }
}

// A menu or an async lookup can outlive the phase in the render that opened it.
export async function blockIfKeylessSunset(
  destination: IWalletDestination,
  scene: 'addMoney' | 'receive' | 'export' = 'addMoney',
) {
  const walletId = getKeylessDestinationWalletId(destination);
  if (!walletId || (await getWalletAccessStatus({ walletId })) === 'allowed') {
    return false;
  }
  showBotWalletDisabledToast(scene, 'keylessSunset');
  return true;
}

export async function getDeactivatedWalletReasonForWalletId(params: {
  walletId?: string;
}): Promise<IDeactivatedWalletBlockReason | undefined> {
  const status = await getWalletAccessStatus(params);
  return status === 'allowed' || status === 'unavailable' ? undefined : status;
}

function getAccountBlockReason(accountId?: string) {
  if (!accountId) return undefined;
  const walletId = accountUtils.getWalletIdFromAccountId({ accountId });
  return getDeactivatedWalletReasonForWalletId({ walletId });
}

export async function isAccountIdDeactivatedBotWallet({
  accountId,
}: {
  accountId?: string;
}): Promise<boolean> {
  if (!accountId || !accountUtils.isBotAccount({ accountId })) return false;
  return (await getAccountBlockReason(accountId)) === 'bot';
}

// Resolve every owner accountId for an address, including BTC fresh-address
// owners. BTC fresh addresses are not in the regular address index, so the
// caller must fall back to serviceFreshAddress.getAccountNameFromFreshAddress
// or the deactivation check would miss them.
export async function resolveAddressOwnerAccountIds({
  networkId,
  address,
}: {
  networkId: string;
  address: string;
}): Promise<string[]> {
  if (!networkId || !address) {
    return [];
  }
  let walletAccountItems: { accountId: string }[] = [];
  try {
    walletAccountItems =
      await backgroundApiProxy.serviceAccount.getAccountNameFromAddress({
        networkId,
        address,
      });
  } catch {
    walletAccountItems = [];
  }
  if (walletAccountItems.length === 0 && networkUtils.isBTCNetwork(networkId)) {
    try {
      walletAccountItems =
        await backgroundApiProxy.serviceFreshAddress.getAccountNameFromFreshAddress(
          {
            address,
            networkId,
          },
        );
    } catch {
      walletAccountItems = [];
    }
  }
  return walletAccountItems
    .map((item) => item.accountId)
    .filter((accountId): accountId is string => Boolean(accountId));
}

type IWalletAddress = { networkId: string; address: string };

export async function getDeactivatedWalletReasonForAddress(
  params: IWalletAddress,
) {
  const ownerAccountIds = await resolveAddressOwnerAccountIds(params);
  for (const accountId of ownerAccountIds) {
    // eslint-disable-next-line no-await-in-loop
    const reason = await getAccountBlockReason(accountId);
    if (reason) {
      return reason;
    }
  }
  return undefined;
}
