// With every site on the wallet's account, the wallet's decides and the site in view goes along with that choice at once.
// The app does the same when a site asks for its account; here it is not left waiting until it asks.
import { useEffect, useRef } from 'react';

import { Toast } from '@onekeyhq/components';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type { IConnectionAccountInfoWithNum } from '@onekeyhq/shared/types/dappConnection';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';

import { moveSite } from './moveSite';
import {
  isWallets,
  nameOf,
  useKeptTogether,
  useWalletAccount,
} from './relation';

import type { IMoved } from './moveSite';
import type { IWalletAccount } from './relation';

// Opening a site, the app lines it up by itself; only what is still apart after that is moved.
const APP_MS = 400;

export async function sayItStays(
  host: string,
  { name, walletName }: IWalletAccount,
  only: IConnectionAccountInfoWithNum,
  why: IMoved,
  // The kind of address it was asked to take, by its name.
  kind?: string,
) {
  if (kind && why === 'no-address') {
    Toast.message({ title: `${name} has no ${kind} address` });
    return;
  }
  const [current, network] = await Promise.all([
    nameOf(only),
    backgroundApiProxy.serviceNetwork.getNetworkSafe({
      networkId: only.networkId,
    }),
  ]);
  let message: string | undefined;
  if (why === 'not-backed-up') message = `${walletName} is not backed up yet.`;
  else if (network) message = `${name} has no ${network.name} address.`;
  Toast.message({ title: `${host} is still on ${current}`, message });
}

// To be used inside the wallet's own account scope, new for every site.
export function SiteFollows({
  origin,
  host,
}: {
  origin: string;
  host: string;
}) {
  const kept = useKeptTogether();
  const wallet = useWalletAccount();
  const now = useRef(wallet);
  now.current = wallet;
  const came = useRef<string>(undefined);
  // One at a time: picked twice in a row, the first must not be written after the second.
  const last = useRef<Promise<void>>(Promise.resolve());
  const { id } = wallet;
  useEffect(() => {
    if (!kept || !id) return undefined;
    came.current ??= id;
    const isPicked = came.current !== id;
    came.current = id;
    const follow = async () => {
      if (now.current.id !== id) return;
      const connected =
        await backgroundApiProxy.serviceDApp.findInjectedAccountByOrigin(
          origin,
        );
      // Connected on several chains a site keeps its own, as in the app.
      const only = connected?.length === 1 ? connected[0] : undefined;
      if (!only || now.current.id !== id || isWallets(only, now.current)) {
        return;
      }
      const picked = now.current;
      const how = await moveSite(origin, picked, only);
      if (how !== 'moved' && isPicked) {
        await sayItStays(host, picked, only, how);
      }
    };
    const timer = setTimeout(
      () => {
        last.current = last.current.then(follow).catch((error: unknown) => {
          // The site stays where it was, which its bar says.
          defaultLogger.app.error.log(
            `SiteFollows failed: ${(error as Error)?.message ?? String(error)}`,
          );
        });
      },
      isPicked ? 0 : APP_MS,
    );
    return () => clearTimeout(timer);
  }, [host, id, kept, origin]);
  return null;
}
