import { useEffect, useState } from 'react';

import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import { IMPL_TRON } from '@onekeyhq/shared/src/engine/engineConsts';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import type { IAppEventBusPayload } from '@onekeyhq/shared/src/eventBus/appEventBus';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import type { IServerNetwork } from '@onekeyhq/shared/types';
import type { INetworkAccount } from '@onekeyhq/shared/types/account';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { usePromiseResult } from '../../../hooks/usePromiseResult';
import { useActiveAccount } from '../../../states/jotai/contexts/accountSelector';

const networkIdsMap = getNetworkIdsMap();

type ITronClaimTargetState = {
  selectionKey: string;
  isClaimResourceAvailable: boolean;
  account: INetworkAccount | undefined;
  network: IServerNetwork | undefined;
};

// The TRON address a claim or a redemption goes to: the selected account's
// own when the selection sits on TRON, the TRON address of the same indexed
// account otherwise, or the account the route names when the selector is
// hidden.
export function useTronClaimTarget({
  accountId,
  networkId,
  showAccountSelector,
}: {
  accountId: string;
  networkId: string;
  showAccountSelector: boolean;
}) {
  const { activeAccount } = useActiveAccount({ num: 0 });

  const selectionKey = [
    activeAccount.wallet?.id,
    activeAccount.indexedAccount?.id,
    activeAccount.account?.id,
    activeAccount.network?.id,
  ].join('/');

  // When the selection sits on another network, its TRON address is looked up
  // in the DB. Creating that address while the view is open ("add account",
  // "+" in the account selector) changes the DB and nothing in the selection,
  // so the lookup follows this revision as well. A dependency, not a manual
  // run: the selector is a page of its own on native, and a run asked for
  // while this view is blurred is only repeated on focus when a dependency
  // changed.
  const [tronAccountsRevision, setTronAccountsRevision] = useState(0);
  useEffect(() => {
    const onAccountsAdded = ({
      accounts,
    }: IAppEventBusPayload[EAppEventBusNames.AddDBAccountsToWallet]) => {
      if (accounts.some((added) => added.impl === IMPL_TRON)) {
        setTronAccountsRevision((revision) => revision + 1);
      }
    };
    appEventBus.on(EAppEventBusNames.AddDBAccountsToWallet, onAccountsAdded);
    return () => {
      appEventBus.off(EAppEventBusNames.AddDBAccountsToWallet, onAccountsAdded);
    };
  }, []);

  const { result: lastTarget } = usePromiseResult(
    async () => {
      const state: ITronClaimTargetState = {
        selectionKey,
        isClaimResourceAvailable: true,
        account: undefined,
        network: undefined,
      };

      if (!showAccountSelector) {
        const [account, network] = await Promise.all([
          backgroundApiProxy.serviceAccount.getAccount({
            accountId,
            networkId,
          }),
          backgroundApiProxy.serviceNetwork.getNetwork({
            networkId,
          }),
        ]);
        state.account = account;
        state.network = network;
        return state;
      }

      const selectedAccountId = activeAccount?.account?.id ?? '';
      const isSelectionOnTron = networkUtils.isTronNetworkByNetworkId(
        activeAccount?.network?.id,
      );
      if (
        accountUtils.isOthersAccount({ accountId: selectedAccountId }) ||
        accountUtils.isQrAccount({ accountId: selectedAccountId })
      ) {
        if (isSelectionOnTron) {
          state.account = activeAccount.account;
          state.network = activeAccount.network;
          state.isClaimResourceAvailable = !accountUtils.isWatchingAccount({
            accountId: selectedAccountId,
          });
        } else {
          state.isClaimResourceAvailable = false;
        }
        return state;
      }

      if (isSelectionOnTron) {
        state.account = activeAccount.account;
        state.network = activeAccount.network;
        return state;
      }

      try {
        const { accounts } =
          await backgroundApiProxy.serviceAccount.getAccountsByIndexedAccounts({
            indexedAccountIds: [
              activeAccount?.indexedAccount?.id ??
                accountUtils.buildIndexedAccountId({
                  walletId: activeAccount?.wallet?.id ?? '',
                  index: 0,
                }),
            ],
            networkId: networkIdsMap.trx,
            deriveType:
              await backgroundApiProxy.serviceNetwork.getGlobalDeriveTypeOfNetwork(
                {
                  networkId: networkIdsMap.trx,
                },
              ),
          });

        if (accounts && accounts.length > 0 && accounts[0]) {
          state.account = accounts[0];
          state.network = await backgroundApiProxy.serviceNetwork.getNetwork({
            networkId: networkIdsMap.trx,
          });
        }
      } catch (_e) {
        // No TRON address for this selection: the view offers to add one.
      }

      return state;
    },
    // `tronAccountsRevision` is not read by the lookup; it is what makes the
    // hook repeat it (see above).
    // oxlint-disable-next-line react-hooks/exhaustive-deps
    [
      activeAccount,
      accountId,
      networkId,
      showAccountSelector,
      selectionKey,
      tronAccountsRevision,
    ],
    {
      initResult: {
        selectionKey: '',
        isClaimResourceAvailable: true,
        account: undefined,
        network: undefined,
      },
    },
  );

  // The lookup of an earlier selection is not the target of this one.
  const target =
    lastTarget.selectionKey === selectionKey ? lastTarget : undefined;
  const account = target?.account;
  const network = target?.network;

  let accountSelectorLinkNetworkId: string | undefined;
  if (networkUtils.isTronNetworkByNetworkId(network?.id)) {
    accountSelectorLinkNetworkId = network?.id;
  } else if (networkUtils.isTronNetworkByNetworkId(networkId)) {
    accountSelectorLinkNetworkId = networkId;
  } else if (showAccountSelector) {
    // Reward Center is TRON-only. When neither the resolved reward network nor
    // the route network is TRON — e.g. an imported/external (non-indexed)
    // account entered from another chain, where the target never resolves to
    // TRON — fall back to TRON mainnet so the selector still opens the
    // TRON-scoped account list instead of an unbound one.
    accountSelectorLinkNetworkId = networkIdsMap.trx;
  }

  return {
    activeAccount,
    selectionKey,
    // False while the selected account is still being resolved.
    isResolved: Boolean(target),
    account,
    network,
    // Undefined while unresolved, as opposed to known not to be claimable.
    isClaimResourceAvailable: target?.isClaimResourceAvailable,
    accountSelectorLinkNetworkId,
    // The network whose pool the view shows. While the next account is being
    // resolved there is no network yet, and the pool to keep on screen is the
    // one of the target resolved last.
    poolNetworkId:
      network?.id ??
      lastTarget.network?.id ??
      accountSelectorLinkNetworkId ??
      networkIdsMap.trx,
  };
}
