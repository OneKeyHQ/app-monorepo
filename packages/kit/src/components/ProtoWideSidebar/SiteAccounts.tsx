// PROTO(wide-sidebar) — the network and the account a site sees, at the end of its address field, each opening its own
// picker. With one account for all sites the sidebar's is the site's too, so it is said
// there alone (12-24), unless the two differ or the sidebar is hidden.
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';

import { useIntl } from 'react-intl';

import { Popover } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import type { IConnectionAccountInfoWithNum } from '@onekeyhq/shared/types/dappConnection';

import { useActiveAccount } from '../../states/jotai/contexts/accountSelector';
import { ConnectedAccountSelectorMirror } from '../../views/Discovery/components/HeaderRightToolBar';
import { AccountSelectorProviderMirror } from '../AccountSelector';
import { useAccountSelectorTrigger } from '../AccountSelector/hooks/useAccountSelectorTrigger';
import { useNetworkSelectorTrigger } from '../AccountSelector/hooks/useNetworkSelectorTrigger';

import { Chip, ChipAccount, ChipName, ChipNetwork, ChipStack } from './parts';
import { picking } from './picking';
import {
  isWallets,
  peopleIn,
  useKeptTogether,
  useLasting,
  useNow,
  useWalletAccount,
} from './relation';
import { SitePanel } from './SitePanel';
import { SitePopover } from './SitePopover';
import { useProto } from './store';
import { Tip } from './tip';
import { useCut } from './useCut';
import { useSiteAccounts } from './useSiteAccounts';

import type { IWalletAccount } from './relation';

export type ISiteProps = { origin: string; host: string };

const HOME = { sceneName: EAccountSelectorSceneName.home, sceneUrl: '' };
const NUM = [0];

// The network a site is on. A site that takes only one has nothing to pick, so it lies flat: only what can be pressed
// is raised, which is why nothing here has an arrow (12-24).
function Network({ num }: { num: number }) {
  const intl = useIntl();
  const {
    activeAccount: { network },
    networkIds,
    showChainSelector,
  } = useNetworkSelectorTrigger({ num });
  const { cut, ref } = useCut<HTMLButtonElement>(
    '.ws-seen-network',
    network?.name,
  );
  if (!network) return null;
  const fixed = (networkIds?.length ?? 0) <= 1;
  return (
    <Tip label={network.name} side="bottom" disabled={!cut}>
      <Chip
        ref={ref}
        data-cut={cut ? '' : undefined}
        data-testid="ws-site-network"
        aria-label={`${intl.formatMessage({ id: ETranslations.network__network })}: ${network.name}`}
        disabled={fixed}
        onClick={() => showChainSelector({ recordNetworkHistoryEnabled: true })}
      >
        <ChipNetwork id={network.id} name={network.name} />
      </Chip>
    </Tip>
  );
}

// The picture and the account's name. Its wallet's name only where the name alone would be taken for the sidebar's
// account: called the same, but not the same one (12-24).
function Face({ num, besides }: { num: number; besides?: IWalletAccount }) {
  const {
    activeAccount: { account, accountName, indexedAccount, wallet },
  } = useActiveAccount({ num });
  const name = accountName || account?.name;
  return (
    <ChipAccount
      account={account}
      indexedAccount={indexedAccount}
      name={name}
      walletName={besides?.name === name ? wallet?.name : undefined}
    />
  );
}

function useLabel(num: number) {
  const {
    activeAccount: { account, accountName, wallet },
  } = useActiveAccount({ num });
  return [accountName || account?.name, wallet?.name]
    .filter(Boolean)
    .join(' · ');
}

type IAccountProps = {
  connected: IConnectionAccountInfoWithNum;
  origin: string;
  besides?: IWalletAccount;
};

// With one account for all sites, shown only while the two differ: the app's own window, on what this site can use.
function PickAccount({ connected, origin, besides }: IAccountProps) {
  const { num } = connected;
  const label = useLabel(num);
  const { showAccountSelector } = useAccountSelectorTrigger({
    num,
    linkNetwork: true,
    hideNonBackedUpWallet: true,
  });
  const { cut, ref } = useCut<HTMLButtonElement>('.ws-seen-name', label);
  return (
    <Tip label={label} side="bottom">
      <Chip
        ref={ref}
        data-cut={cut ? '' : undefined}
        data-testid="ws-site-account"
        aria-label={label}
        onClick={() => {
          picking.start({ site: { origin, num } });
          showAccountSelector();
        }}
      >
        <Face num={num} besides={besides} />
      </Chip>
    </Tip>
  );
}

function OwnAccount({ connected, origin, besides }: IAccountProps) {
  const { num } = connected;
  const label = useLabel(num);
  const { cut, ref } = useCut<HTMLButtonElement>('.ws-seen-name', label);
  const accounts = useMemo(() => [connected], [connected]);
  return (
    <SitePopover origin={origin} accounts={accounts} label={label}>
      <Chip
        ref={ref}
        data-cut={cut ? '' : undefined}
        data-testid="ws-site-account"
        aria-label={label}
      >
        <Face num={num} besides={besides} />
      </Chip>
    </SitePopover>
  );
}

// Connected on several chains at once: one button with their networks, opening the list of what is connected.
function Several({
  origin,
  host,
  accounts,
  refresh,
  silent,
  besides,
}: ISiteProps & {
  accounts: IConnectionAccountInfoWithNum[];
  refresh: () => Promise<void>;
  silent: boolean;
  besides?: IWalletAccount;
}) {
  const intl = useIntl();
  const [isOpen, setIsOpen] = useState(false);
  const people = peopleIn(accounts);
  const kept = useKeptTogether();
  const label = `${intl.formatMessage({
    id: ETranslations.explore_connected_accounts,
  })}: ${people}`;
  const content = (
    <>
      <ChipStack ids={accounts.flatMap(({ networkId }) => networkId ?? [])} />
      {people === 1 ? (
        <ConnectedAccountSelectorMirror origin={origin} account={accounts[0]}>
          {silent ? null : <Face num={accounts[0].num} besides={besides} />}
        </ConnectedAccountSelectorMirror>
      ) : (
        <ChipName>
          {intl.formatMessage(
            { id: ETranslations.global_count_accounts },
            { count: people },
          )}
        </ChipName>
      )}
    </>
  );
  if (!kept) {
    return (
      <SitePopover origin={origin} accounts={accounts} label={label}>
        <Chip data-testid="ws-site-accounts" aria-label={label}>
          {content}
        </Chip>
      </SitePopover>
    );
  }
  return (
    <Popover
      key={accounts.map((account) => account.num).join('-')}
      placement="bottom-end"
      title={host}
      keepChildrenMounted
      open={isOpen}
      onOpenChange={setIsOpen}
      renderTrigger={
        <Chip
          data-open={isOpen ? '' : undefined}
          data-testid="ws-site-accounts"
          aria-label={label}
        >
          {content}
        </Chip>
      }
      renderContent={
        <SitePanel
          origin={origin}
          host={host}
          accounts={accounts}
          refresh={refresh}
          close={() => setIsOpen(false)}
        />
      }
    />
  );
}

// While the app gives the site another account nothing here may hold the old one (useSiteAccounts), so the buttons go for
// about 0.3s, though the network is still the same. What stood here stays to be seen until the next is read: the very
// elements React has let go of, so no picture is drawn anew and nothing in them answers a click.
type ILast = RefObject<HTMLElement | null>;
function Group({
  last,
  waiting = false,
  children,
}: {
  last: ILast;
  waiting?: boolean;
  children?: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const group = ref.current;
    const before = last.current;
    if (waiting && group && before && before !== group) {
      group.style.width = before.dataset.width ?? '';
      group.append(...before.childNodes);
    }
    return () => {
      if (!group) return;
      group.dataset.width = `${group.offsetWidth}px`;
      last.current = group;
    };
  }, [last, waiting]);
  return (
    <div
      ref={ref}
      className="ws-seen-group"
      aria-hidden={waiting ? true : undefined}
    >
      {waiting ? null : children}
    </div>
  );
}

type ISayProps = {
  // Nothing is said of the site's account while it is the wallet's; a different one is always said.
  silent: boolean;
};

// Connected on one chain. Nothing is said before the account is read: for that moment it would be "No address".
function One({
  origin,
  stored,
  wallet,
  silent,
  last,
  onRead,
}: ISayProps & {
  origin: string;
  stored: IConnectionAccountInfoWithNum;
  wallet: IWalletAccount;
  last: ILast;
  onRead: (read: boolean) => void;
}) {
  const {
    activeAccount: { ready },
  } = useActiveAccount({ num: stored.num });
  const connected = useNow(stored);
  const Account = useKeptTogether() ? PickAccount : OwnAccount;
  const different = useLasting(!isWallets(connected, wallet), origin);
  useLayoutEffect(() => {
    if (!ready) return undefined;
    onRead(true);
    return () => onRead(false);
  }, [onRead, ready]);
  if (!ready) return null;
  return (
    <Group last={last}>
      <Network num={stored.num} />
      {silent && !different ? null : (
        <Account
          connected={connected}
          origin={origin}
          besides={different ? wallet : undefined}
        />
      )}
    </Group>
  );
}

function View({ origin, host, silent }: ISiteProps & ISayProps) {
  const { accounts, refresh } = useSiteAccounts(origin);
  const wallet = useWalletAccount();
  const several = accounts && accounts.length > 1 ? accounts : undefined;
  const different = useLasting(
    Boolean(several?.some((connected) => !isWallets(connected, wallet))),
    origin,
  );
  const last = useRef<HTMLElement>(null);
  // The one being read draws nothing for a moment, not even its place: what stood here goes only once that is drawn.
  const [read, setRead] = useState(false);
  if (!accounts) return <Group key="unknown" last={last} waiting />;
  if (!accounts.length) return null;
  if (several) {
    return (
      <Group key="several" last={last}>
        <Several
          origin={origin}
          host={host}
          accounts={several}
          refresh={refresh}
          silent={silent ? !different : false}
          besides={different ? wallet : undefined}
        />
      </Group>
    );
  }
  const [only] = accounts;
  return (
    <>
      {read ? null : <Group key="unknown" last={last} waiting />}
      <ConnectedAccountSelectorMirror origin={origin} account={only}>
        <One
          origin={origin}
          stored={only}
          wallet={wallet}
          silent={silent}
          last={last}
          onRead={setRead}
        />
      </ConnectedAccountSelectorMirror>
    </>
  );
}

export function SiteAccounts(props: ISiteProps) {
  const { collapsed } = useProto();
  const kept = useKeptTogether();
  return (
    <AccountSelectorProviderMirror config={HOME} enabledNum={NUM}>
      <View {...props} silent={kept && !collapsed} />
    </AccountSelectorProviderMirror>
  );
}
