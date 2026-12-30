import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { isKeylessSunset } from '@onekeyhq/kit-bg/src/utils/keylessSunset';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';

export type IDeactivatedWalletBlockReason = 'bot' | 'keylessSunset';

export async function getDeactivatedWalletReasonForWalletId({
  walletId,
}: {
  walletId?: string;
}): Promise<IDeactivatedWalletBlockReason | undefined> {
  if (!walletId) {
    return undefined;
  }
  if (accountUtils.isKeylessWallet({ walletId })) {
    try {
      const sunsetConfig =
        await backgroundApiProxy.serviceSetting?.getEffectiveKeylessSunsetConfig?.();
      return isKeylessSunset(sunsetConfig?.phase) ? 'keylessSunset' : undefined;
    } catch {
      return undefined;
    }
  }
  if (!accountUtils.isBotWallet({ walletId })) {
    return undefined;
  }
  const isDeactivated =
    await backgroundApiProxy.serviceAccount.isBotWalletDeactivated({
      walletId,
    });
  return isDeactivated ? 'bot' : undefined;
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
  return Boolean(await getAccountBlockReason(accountId));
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

export async function isAddressOwnedByDeactivatedBotWallet(
  params: IWalletAddress,
): Promise<boolean> {
  return Boolean(await getDeactivatedWalletReasonForAddress(params));
}
