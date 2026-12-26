// PROTO(wide-sidebar) — "One account for all sites": the wallet's account decides, and the site in view goes along with
// that choice (12-24; before that the row opened the site's own window, and what that site could not use was missing from the
// sidebar). The app does the same whenever a site asks for its account; here it is not left waiting until it asks.
import { useEffect, useRef } from 'react';

import { Toast } from '@onekeyhq/components';
import type { IConnectionAccountInfoWithNum } from '@onekeyhq/shared/types/dappConnection';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';

import {
  isWallets,
  moveSite,
  useKeptTogether,
  useWalletAccount,
} from './relation';

import type { ISiteProps } from './SiteAccounts';

// Opening a site, the app lines it up by itself; only what is still apart after that is moved.
const APP_MS = 400;

export const nameOf = async ({
  indexedAccountId,
  accountId,
}: IConnectionAccountInfoWithNum) => {
  const { serviceAccount } = backgroundApiProxy;
  const account = indexedAccountId
    ? await serviceAccount.getIndexedAccount({ id: indexedAccountId })
    : await serviceAccount.getDBAccount({ accountId });
  return account.name;
};

// To be used inside the wallet's own account scope, new for every site.
export function SiteFollows({ origin, host }: ISiteProps) {
  const kept = useKeptTogether();
  const wallet = useWalletAccount();
  const now = useRef(wallet);
  now.current = wallet;
  const came = useRef<string>(undefined);
  const { id } = wallet;
  useEffect(() => {
    if (!kept || !id) return undefined;
    came.current ??= id;
    const isPicked = came.current !== id;
    came.current = id;
    const follow = async () => {
      const connected =
        await backgroundApiProxy.serviceDApp.findInjectedAccountByOrigin(
          origin,
        );
      // Connected on several chains a site keeps its own, as in the app.
      const only = connected?.length === 1 ? connected[0] : undefined;
      if (!only || now.current.id !== id || isWallets(only, now.current)) {
        return;
      }
      if (await moveSite(origin, now.current, only)) return;
      if (isPicked) {
        const { name } = now.current;
        const [current, network] = await Promise.all([
          nameOf(only),
          backgroundApiProxy.serviceNetwork.getNetworkSafe({
            networkId: only.networkId,
          }),
        ]);
        Toast.message({
          title: `${host} is still on ${current}`,
          // The one thing that keeps a site where it is.
          message: network
            ? `${name} has no ${network.name} address.`
            : undefined,
        });
      }
    };
    const timer = setTimeout(() => void follow(), isPicked ? 0 : APP_MS);
    return () => clearTimeout(timer);
  }, [host, id, kept, origin]);
  return null;
}
