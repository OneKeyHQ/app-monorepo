import { useCallback } from 'react';

import { EModalReceiveRoutes, EModalRoutes } from '@onekeyhq/shared/src/routes';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import type { IServerNetwork } from '@onekeyhq/shared/types';
import type { INetworkAccount } from '@onekeyhq/shared/types/account';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import useAppNavigation from '../../../hooks/useAppNavigation';
import { usePromiseResult } from '../../../hooks/usePromiseResult';

// The top-up action of an inactive TRON account: receiving TRX activates it.
export function useTronTopUp({
  account,
  network,
}: {
  account: INetworkAccount | undefined;
  network: IServerNetwork | undefined;
}) {
  const navigation = useAppNavigation();

  const { result: nativeTokenResult, isLoading: isNativeTokenLoading } =
    usePromiseResult(
      async () => {
        if (!account || !network) {
          return undefined;
        }
        const token = await backgroundApiProxy.serviceToken.getNativeToken({
          accountId: account.id,
          networkId: network.id,
        });

        if (!token) {
          return undefined;
        }

        return {
          accountId: account.id,
          networkId: network.id,
          token,
        };
      },
      [account, network],
      {
        watchLoading: true,
        undefinedResultIfError: true,
      },
    );

  const nativeToken =
    nativeTokenResult &&
    nativeTokenResult.accountId === account?.id &&
    nativeTokenResult.networkId === network?.id
      ? nativeTokenResult.token
      : undefined;

  // Same as the home Receive button: open the "choose receive mode" selector
  // (ReceiveSelector), scoped to this TRON account's native TRX, so the user can
  // top up TRX, which activates the account.
  const handleTopUp = useCallback(() => {
    if (!account || !network) {
      return;
    }
    const accountWalletId = accountUtils.getWalletIdFromAccountId({
      accountId: account.id,
    });
    if (!nativeToken) {
      // Receiving only needs the address; do not block top-up on token metadata
      navigation.pushModal(EModalRoutes.ReceiveModal, {
        screen: EModalReceiveRoutes.ReceiveToken,
        params: {
          accountId: account.id,
          networkId: network.id,
          walletId: accountWalletId,
          indexedAccountId: account.indexedAccountId,
          source: 'rewardCenter',
        },
      });
      return;
    }
    navigation.pushModal(EModalRoutes.ReceiveModal, {
      screen: EModalReceiveRoutes.ReceiveSelector,
      params: {
        accountId: account.id,
        networkId: network.id,
        walletId: accountWalletId,
        indexedAccountId: account.indexedAccountId,
        token: nativeToken,
      },
    });
  }, [account, network, nativeToken, navigation]);

  return {
    handleTopUp,
    isTopUpLoading: Boolean(isNativeTokenLoading) && !nativeToken,
  };
}
