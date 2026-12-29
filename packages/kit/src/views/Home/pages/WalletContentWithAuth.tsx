import type { PropsWithChildren } from 'react';

import LNHardwareWalletAuth from '@onekeyhq/kit/src/views/LightningNetwork/components/LNHardwareWalletAuth';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';

function WalletContentWithAuth({
  networkId,
  accountId,
  children,
}: PropsWithChildren<{
  networkId: string;
  accountId: string;
}>) {
  // Hardware wallets need the device to sign, so they authorize explicitly.
  // Software wallets only need the local password and authorize on demand.
  if (
    networkUtils.isLightningNetworkByNetworkId(networkId) &&
    accountUtils.isHwAccount({ accountId })
  ) {
    return (
      <LNHardwareWalletAuth
        key={`${networkId}:${accountId}`}
        networkId={networkId}
        accountId={accountId}
      >
        {children}
      </LNHardwareWalletAuth>
    );
  }

  return children;
}

export default WalletContentWithAuth;
