import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { EKeylessSunsetPhase } from '@onekeyhq/shared/types/setting';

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
      if (
        sunsetConfig?.phase === EKeylessSunsetPhase.RecoveryOnly ||
        sunsetConfig?.phase === EKeylessSunsetPhase.Retired
      ) {
        return 'keylessSunset';
      }
    } catch {
      // Fall through when sunset config is unavailable.
    }
    return undefined;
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

export async function getDeactivatedWalletReasonForAccountId({
  accountId,
}: {
  accountId?: string;
}): Promise<IDeactivatedWalletBlockReason | undefined> {
  if (!accountId) {
    return undefined;
  }
  const walletId = accountUtils.getWalletIdFromAccountId({ accountId });
  return getDeactivatedWalletReasonForWalletId({ walletId });
}

export async function isAccountIdDeactivatedBotWallet({
  accountId,
}: {
  accountId?: string;
}): Promise<boolean> {
  return Boolean(await getDeactivatedWalletReasonForAccountId({ accountId }));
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

export async function getDeactivatedWalletReasonForAddress({
  networkId,
  address,
}: {
  networkId: string;
  address: string;
}): Promise<IDeactivatedWalletBlockReason | undefined> {
  const ownerAccountIds = await resolveAddressOwnerAccountIds({
    networkId,
    address,
  });
  for (const accountId of ownerAccountIds) {
    // eslint-disable-next-line no-await-in-loop
    const reason = await getDeactivatedWalletReasonForAccountId({
      accountId,
    });
    if (reason) {
      return reason;
    }
  }
  return undefined;
}

export async function isAddressOwnedByDeactivatedBotWallet({
  networkId,
  address,
}: {
  networkId: string;
  address: string;
}): Promise<boolean> {
  return Boolean(
    await getDeactivatedWalletReasonForAddress({
      networkId,
      address,
    }),
  );
}
