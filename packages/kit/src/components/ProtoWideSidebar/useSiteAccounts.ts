// PROTO(wide-sidebar) — the accounts a site is connected with, as they are now.
import { useEffect, useState } from 'react';

import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import type { IConnectionAccountInfoWithNum } from '@onekeyhq/shared/types/dappConnection';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';
import { usePromiseResult } from '../../hooks/usePromiseResult';

// The last answer per site, so going back to a site shows its account at once instead of blinking.
const SEEN = new Map<string, IConnectionAccountInfoWithNum[]>();

export function useSiteAccounts(origin: string) {
  const { result, run } = usePromiseResult(
    async () => {
      const accounts =
        (await backgroundApiProxy.serviceDApp.findInjectedAccountByOrigin(
          origin,
        )) ?? [];
      SEEN.set(origin, accounts);
      return { origin, accounts };
    },
    [origin],
    { checkIsFocused: false },
  );
  // While the app re-points a site to another account, whatever holds the old one lets go and reads again, as the app's
  // own address bar does. Held on to, the old account is taken for a new choice and written back to site and wallet.
  const [switching, setSwitching] = useState(false);
  useEffect(() => {
    let live = true;
    const onSwitch = ({ state }: { state: 'switching' | 'completed' }) => {
      if (state === 'switching') {
        SEEN.delete(origin);
        setSwitching(true);
        return;
      }
      void run().finally(() => {
        if (live) setSwitching(false);
      });
    };
    appEventBus.on(EAppEventBusNames.OnSwitchDAppNetwork, onSwitch);
    return () => {
      live = false;
      appEventBus.off(EAppEventBusNames.OnSwitchDAppNetwork, onSwitch);
    };
  }, [origin, run]);
  useEffect(() => {
    const refresh = () => void run();
    appEventBus.on(EAppEventBusNames.DAppConnectUpdate, refresh);
    appEventBus.on(EAppEventBusNames.DAppNetworkUpdate, refresh);
    return () => {
      appEventBus.off(EAppEventBusNames.DAppConnectUpdate, refresh);
      appEventBus.off(EAppEventBusNames.DAppNetworkUpdate, refresh);
    };
  }, [run]);
  // Never the last site's accounts under this site's address; undefined until this one's are known.
  const accounts =
    result?.origin === origin ? result.accounts : SEEN.get(origin);
  return {
    accounts: switching ? undefined : accounts,
    // Read since this came into view. The last answer can be from before the site was given another account.
    fresh: !switching && result?.origin === origin,
    refresh: run,
    switching,
  };
}
