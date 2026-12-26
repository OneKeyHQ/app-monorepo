// PROTO(wide-sidebar) — with one account for all sites: what is put into the app's account window, under its title, on
// what picking in it does to the site. The window is the app's, on every platform, so it is put in from here.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { createPortal } from 'react-dom';

import { SizableText } from '@onekeyhq/components';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import type { IAppEventBusPayload } from '@onekeyhq/shared/src/eventBus/appEventBus';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';
import { useSyncDappAccountToHomeAccount } from '../../views/Discovery/components/SyncDappAccountToHomeProvider';

import { picking } from './picking';
import { isWallets, useWalletAccount } from './relation';

const HEADER = '[data-testid="account-selector-header"]';

function useSpot() {
  const [spot, setSpot] = useState<HTMLElement>();
  useEffect(() => {
    let put: HTMLElement | undefined;
    const look = () => {
      const header = document.querySelector(HEADER);
      if (header && !put?.isConnected) {
        put = document.createElement('div');
        put.className = 'ws-also';
        header.after(put);
        setSpot(put);
      } else if (!header && put) {
        picking.end();
      }
    };
    const observer = new MutationObserver(look);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      put?.remove();
    };
  }, []);
  return spot;
}

type IPicked = IAppEventBusPayload[EAppEventBusNames.ConfirmAccountSelected];

// One account for all sites, but the two are apart, as the site could not use the wallet's: its window ticks the site's
// account. Pressing that one changes nothing at the site, so the app does not take the wallet along; done here, and only
// for a press: closing the window leaves both as they were.
function TickedToo({ origin }: { origin: string }) {
  const wallet = useWalletAccount();
  const now = useRef(wallet);
  now.current = wallet;
  const { syncDappAccountToWallet } = useSyncDappAccountToHomeAccount();
  useEffect(() => {
    const onPicked = async (picked: IPicked) => {
      const accounts =
        await backgroundApiProxy.serviceDApp.findInjectedAccountByOrigin(
          origin,
        );
      const only = accounts?.length === 1 ? accounts[0] : undefined;
      if (!only || only.num !== picked.num) return;
      const isTicked = picked.indexedAccountId
        ? picked.indexedAccountId === only.indexedAccountId
        : picked.othersWalletAccountId === only.othersWalletAccountId;
      if (!isTicked || isWallets(only, now.current)) return;
      await syncDappAccountToWallet({ dAppAccountInfos: [only] });
    };
    const listener = (picked: IPicked) => void onPicked(picked);
    appEventBus.on(EAppEventBusNames.ConfirmAccountSelected, listener);
    return () => {
      appEventBus.off(EAppEventBusNames.ConfirmAccountSelected, listener);
    };
  }, [origin, syncDappAccountToWallet]);
  return null;
}

function Open({ line, site }: NonNullable<ReturnType<typeof picking.get>>) {
  const spot = useSpot();
  return (
    <>
      {spot && line
        ? createPortal(
            <SizableText size="$bodyMd" color="$textSubdued">
              {line}
            </SizableText>,
            spot,
          )
        : null}
      {site ? <TickedToo origin={site.origin} /> : null}
    </>
  );
}

// To be used inside the wallet's own account scope.
export function AccountWindow() {
  const now = useSyncExternalStore(picking.subscribe, picking.get);
  return now ? <Open {...now} /> : null;
}
