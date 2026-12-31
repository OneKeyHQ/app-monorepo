// With each site on an account of its own: what the account in a site's address field opens. First the way to that
// account in the wallet, as neither changes the other by itself; under it, where another is picked for the site.
/* oxlint-disable onekey/require-testid -- shadcn's Button is a DOM element: its test id is data-testid. */
import { useState } from 'react';
import type { ReactElement, ReactNode } from 'react';

import { cn } from 'cn';

import { Glyph } from '@onekeyhq/components/src/desktop/Glyph';
import { Tip } from '@onekeyhq/components/src/desktop/tip';
import { Button } from '@onekeyhq/components/src/desktop/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@onekeyhq/components/src/desktop/ui/popover';
import { switchTab } from '@onekeyhq/components/src/layouts/Navigation/Navigator/NavigationContainer';
import { ETabRoutes } from '@onekeyhq/shared/src/routes';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import type { IConnectionAccountInfoWithNum } from '@onekeyhq/shared/types/dappConnection';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { AccountSelectorProviderMirror } from '../../../components/AccountSelector';
import { NetworkAvatar } from '../../../components/NetworkAvatar';
import { usePromiseResult } from '../../../hooks/usePromiseResult';
import { useSyncDappAccountToHomeAccount } from '../components/SyncDappAccountToHomeProvider';

import { nameOf } from './relation';
import { DesktopBrowserTestIDs } from './testIDs';

const HOME = { sceneName: EAccountSelectorSceneName.home, sceneUrl: '' };
const NUM = [0];

// One line of it.
export function SiteMenuItem({
  picture,
  detail,
  children,
  onClick,
  'data-testid': testID,
}: {
  picture: ReactNode;
  // In grey at its end.
  detail?: string;
  children: ReactNode;
  onClick: () => void;
  'data-testid': string;
}) {
  return (
    <Button
      variant="ghost"
      className="tw:w-full tw:justify-start tw:rounded-md tw:px-1.5 tw:font-sans tw:font-normal"
      data-testid={testID}
      onClick={onClick}
    >
      {picture}
      <span className="tw:truncate">{children}</span>
      {detail ? (
        <span className="tw:ml-auto tw:pl-2 tw:text-muted-foreground">
          {detail}
        </span>
      ) : null}
    </Button>
  );
}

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
    <SiteMenuItem
      picture={
        network ? (
          <NetworkAvatar networkId={network.id} size="$4" />
        ) : (
          <Glyph name="wallet" className="tw:size-4" />
        )
      }
      detail={network?.name}
      data-testid={DesktopBrowserTestIDs.viewInWallet}
      onClick={() => void view()}
    >
      {`View ${name} in Wallet`}
    </SiteMenuItem>
  );
}

// Around the button in the address field. On several chains there is one way for each of them.
export function SiteMenu({
  origin,
  accounts,
  label,
  change,
  picking = false,
  onOpen,
  children,
}: {
  origin: string;
  accounts: IConnectionAccountInfoWithNum[];
  label: string;
  // Where another account is picked for the site.
  change: (close: () => void) => ReactNode;
  // What `change` leads to is open, beside the same button; pressing that again comes back here.
  picking?: boolean;
  onOpen?: () => void;
  children: ReactElement;
}) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const several = accounts.length > 1;
  // Read before it opens, so nothing in it moves.
  const { result: ways } = usePromiseResult(
    () =>
      Promise.all(
        accounts.map(async (one) => {
          const [name, network] = await Promise.all([
            nameOf(one),
            several
              ? backgroundApiProxy.serviceNetwork.getNetworkSafe({
                  networkId: one.networkId,
                })
              : undefined,
          ]);
          return { num: one.num, name, network };
        }),
      ),
    [accounts, several],
    { checkIsFocused: false },
  );
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) onOpen?.();
        setOpen(next);
      }}
      modal
    >
      <Tip label={label} side="bottom" disabled={open || picking}>
        <PopoverTrigger
          render={children}
          data-open={open || picking ? '' : undefined}
        />
      </Tip>
      <PopoverContent
        align="end"
        className={cn('tw:gap-0 tw:p-1', several && 'tw:w-80')}
        aria-label={label}
        data-testid={DesktopBrowserTestIDs.siteMenu}
      >
        <AccountSelectorProviderMirror config={HOME} enabledNum={NUM}>
          {ways?.map((way) => (
            <ViewInWallet
              key={way.num}
              origin={origin}
              close={close}
              {...way}
            />
          ))}
        </AccountSelectorProviderMirror>
        <div className="tw:mx-1.5 tw:my-1 tw:h-px tw:bg-border" />
        {change(close)}
      </PopoverContent>
    </Popover>
  );
}
