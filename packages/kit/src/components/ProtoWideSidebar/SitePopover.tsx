// PROTO(wide-sidebar) — with each site on its own account (12-24): what the account in a site's address field opens,
// instead of the app's account window. First the way to that account in the wallet; the list to pick another from is
// still to be designed, so its place is only held.
/* oxlint-disable onekey/require-testid -- a prototype: test ids come with the real code that replaces it. */
import { useState } from 'react';
import type { ReactElement } from 'react';

import { cn } from 'cn';

import { switchTab } from '@onekeyhq/components/src/layouts/Navigation/Navigator/NavigationContainer';
import { ETabRoutes } from '@onekeyhq/shared/src/routes';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import type { IConnectionAccountInfoWithNum } from '@onekeyhq/shared/types/dappConnection';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';
import { usePromiseResult } from '../../hooks/usePromiseResult';
import { useSyncDappAccountToHomeAccount } from '../../views/Discovery/components/SyncDappAccountToHomeProvider';
import { AccountSelectorProviderMirror } from '../AccountSelector';
import { NetworkAvatar } from '../NetworkAvatar';

import { Glyph } from './Glyph';
import { Button } from './shadcn/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from './shadcn/ui/popover';
import { Skeleton } from './shadcn/ui/skeleton';
import { nameOf } from './SiteFollows';
import { Tip } from './tip';

const HOME = { sceneName: EAccountSelectorSceneName.home, sceneUrl: '' };
const NUM = [0];
const ROWS = ['tw:w-20', 'tw:w-24', 'tw:w-20', 'tw:w-28'];

// Inside the wallet's own account scope, as it is the wallet that changes.
function ViewInWallet({
  origin,
  num,
  name,
  network,
  close,
}: {
  origin: string;
  num: number;
  name: string;
  // Said where a site is on several chains, each with an account of its own.
  network?: { id: string; name: string };
  close: () => void;
}) {
  const { syncDappAccountToWallet } = useSyncDappAccountToHomeAccount();
  const view = async () => {
    close();
    // As stored now: the app does not say when an account picked at the site has been.
    const connected =
      await backgroundApiProxy.serviceDApp.findInjectedAccountByOrigin(origin);
    const account = connected?.find((one) => one.num === num);
    if (!account) return;
    switchTab(ETabRoutes.Home);
    await syncDappAccountToWallet({ dAppAccountInfos: [account] });
  };
  return (
    <Button
      variant="ghost"
      className="tw:w-full tw:justify-start tw:rounded-md tw:px-1.5 tw:font-sans tw:font-normal"
      data-testid="ws-view-in-wallet"
      onClick={() => void view()}
    >
      {network ? (
        <NetworkAvatar networkId={network.id} size="$4" />
      ) : (
        <Glyph name="wallet" className="tw:size-4" />
      )}
      <span className="tw:truncate">{`View ${name} in Wallet`}</span>
      {network ? (
        <span className="tw:ml-auto tw:pl-2 tw:text-muted-foreground">
          {network.name}
        </span>
      ) : null}
    </Button>
  );
}

// Around the button in the address field. On several chains there is one way for each of them.
export function SitePopover({
  origin,
  accounts,
  label,
  children,
}: {
  origin: string;
  accounts: IConnectionAccountInfoWithNum[];
  label: string;
  children: ReactElement;
}) {
  const [open, setOpen] = useState(false);
  // Read before it opens, so nothing in it moves.
  const { result: ways } = usePromiseResult(
    () =>
      Promise.all(
        accounts.map(async (one) => {
          const [name, network] = await Promise.all([
            nameOf(one),
            accounts.length > 1
              ? backgroundApiProxy.serviceNetwork.getNetworkSafe({
                  networkId: one.networkId,
                })
              : undefined,
          ]);
          return { num: one.num, name, network };
        }),
      ),
    [accounts],
    { checkIsFocused: false },
  );
  return (
    <Popover open={open} onOpenChange={setOpen} modal>
      <Tip label={label} side="bottom" disabled={open}>
        <PopoverTrigger render={children} data-open={open ? '' : undefined} />
      </Tip>
      <PopoverContent
        align="end"
        className={cn('tw:gap-0 tw:p-1', accounts.length > 1 && 'tw:w-80')}
        aria-label={label}
        data-testid="ws-site-popover"
      >
        <AccountSelectorProviderMirror config={HOME} enabledNum={NUM}>
          {ways?.map((way) => (
            <ViewInWallet
              key={way.num}
              origin={origin}
              close={() => setOpen(false)}
              {...way}
            />
          ))}
        </AccountSelectorProviderMirror>
        <div className="tw:mx-1.5 tw:my-1 tw:h-px tw:bg-border" />
        <div aria-hidden="true">
          {ROWS.map((width, row) => (
            <div
              key={row}
              className="tw:flex tw:items-center tw:gap-2 tw:px-1.5 tw:py-2"
            >
              <Skeleton className="tw:size-8" />
              <div className="tw:flex tw:flex-col tw:gap-1.5">
                <Skeleton className={`tw:h-3.5 ${width}`} />
                <Skeleton className="tw:h-3 tw:w-32" />
              </div>
            </div>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
