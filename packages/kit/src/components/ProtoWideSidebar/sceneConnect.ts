// PROTO(wide-sidebar) — puts the open site into one of the two scenes at the bottom of the window (ModePicker.tsx): on
// one account, or on a second one as well, on another chain. It writes the connection as the app does when a site is
// approved. The first account is left as it is.
import type { IConnectionAccountInfo } from '@onekeyhq/shared/types/dappConnection';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';
import { letGo, readAgain } from '../../views/Discovery/desktop/moveSite';

const FIRST = 'evm--1';
const SECOND = 'sol--101';
const STORAGE = 'injectedProvider';

// An account with an address on this chain, another than the one given if there is one.
async function find(
  networkId: string,
  walletId: string,
  not?: string,
): Promise<IConnectionAccountInfo | undefined> {
  const { serviceAccount } = backgroundApiProxy;
  const { accounts } = await serviceAccount.getIndexedAccountsOfWallet({
    walletId,
  });
  const others = accounts.filter(({ id }) => id !== not);
  const same = accounts.filter(({ id }) => id === not);
  for (const { id } of [...others, ...same]) {
    try {
      // eslint-disable-next-line no-await-in-loop
      const account = await serviceAccount.getNetworkAccount({
        accountId: undefined,
        indexedAccountId: id,
        networkId,
        deriveType: 'default',
      });
      return {
        walletId,
        indexedAccountId: id,
        othersWalletAccountId: undefined,
        networkId,
        accountId: account.id,
        address: account.address,
        networkImpl: networkId.split('--')[0],
        deriveType: 'default',
        focusedWallet: walletId,
      };
    } catch {
      // No address there: the next one.
    }
  }
  return undefined;
}

export async function connectScene(
  origin: string,
  walletId: string,
  several: boolean,
) {
  const { serviceDApp } = backgroundApiProxy;
  const connected = await serviceDApp.findInjectedAccountByOrigin(origin);
  const first = connected?.[0] ?? (await find(FIRST, walletId));
  if (!first) return;
  const second = several
    ? await find(
        first.networkId === SECOND ? FIRST : SECOND,
        walletId,
        first.indexedAccountId,
      )
    : undefined;
  await letGo(origin);
  if (connected?.length) {
    await serviceDApp.disconnectWebsite({
      origin,
      storageType: STORAGE,
      entry: 'Browser',
    });
  }
  await serviceDApp.saveConnectionSession({
    origin,
    storageType: STORAGE,
    accountsInfo: second ? [first, second] : [first],
  });
  readAgain();
}
