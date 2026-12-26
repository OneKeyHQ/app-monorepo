// What of the account belongs to the wallet page alone, over its total: the network, and copying the address. Whose account
// it is, is in the sidebar.
import { XStack } from '@onekeyhq/components';
import { WALLET_TYPE_HD } from '@onekeyhq/shared/src/consts/dbConsts';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';

import { useActiveAccount } from '../../states/jotai/contexts/accountSelector';
import { AccountSelectorActiveAccountHome } from '../AccountSelector/AccountSelectorActiveAccount';
import { LazyAllNetworksManagerTrigger } from '../AccountSelector/LazyAllNetworksManagerTrigger';
import { NetworkSelectorTriggerHome } from '../AccountSelector/NetworkSelectorTrigger';

export function WalletScope() {
  const {
    activeAccount: { wallet, account, network },
  } = useActiveAccount({ num: 0 });
  if (accountUtils.hasNoUsableWallet({ wallet, account })) return null;
  if (wallet?.type === WALLET_TYPE_HD && !wallet.backuped) return null;
  const allNetworks =
    network?.isAllNetworks &&
    !accountUtils.isOthersWallet({ walletId: wallet?.id ?? '' });
  return (
    <XStack px="$pagePadding" pt="$5" pb="$2.5" gap="$2" alignItems="center">
      {allNetworks ? (
        <LazyAllNetworksManagerTrigger num={0} unifiedMode desktopHeader />
      ) : (
        <NetworkSelectorTriggerHome
          num={0}
          recordNetworkHistoryEnabled
          hideOnNoAccount
          unifiedMode
          desktopHeader
        />
      )}
      <AccountSelectorActiveAccountHome
        num={0}
        showAccountAddress={false}
        showCopyButton
        showCreateAddressButton={false}
        showNoAddressTip={false}
        desktopHeader
      />
    </XStack>
  );
}
