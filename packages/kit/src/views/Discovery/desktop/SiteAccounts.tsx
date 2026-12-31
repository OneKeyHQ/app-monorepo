// The network and the account a site sees, at the end of its address field, each opening its own picker. While sites are
// kept on the wallet's account the sidebar's is the site's too, so it is said there alone, unless the two differ or the
// sidebar is hidden.
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode, RefObject } from 'react';

import { useIntl } from 'react-intl';

import { Popover } from '@onekeyhq/components';
import { Glyph } from '@onekeyhq/components/src/desktop/Glyph';
import { Tip } from '@onekeyhq/components/src/desktop/tip';
import { useCut } from '@onekeyhq/components/src/desktop/useCut';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import type { IAppEventBusPayload } from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import type { IConnectionAccountInfoWithNum } from '@onekeyhq/shared/types/dappConnection';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { AccountSelectorProviderMirror } from '../../../components/AccountSelector';
import { useNetworkSelectorTrigger } from '../../../components/AccountSelector/hooks/useNetworkSelectorTrigger';
import {
  DesktopAccountPicker,
  DesktopAccountPickerTrigger,
} from '../../../components/DesktopAccountPicker';
import { useFrame } from '../../../components/DesktopFrame/frame';
import { useActiveAccount } from '../../../states/jotai/contexts/accountSelector';
import { useHandleDiscoveryAccountChanged } from '../../DAppConnection/hooks/useHandleAccountChanged';
import { ConnectedAccountSelectorMirror } from '../components/HeaderRightToolBar';
import {
  SyncDappAccountToHomeProvider,
  useSyncDappAccountToHomeAccount,
} from '../components/SyncDappAccountToHomeProvider';
import { useShouldUpdateConnectedAccount } from '../hooks/useDAppNotifyChanges';

import { Chip, ChipAccount, ChipName, ChipNetwork, ChipStack } from './parts';
import {
  isWallets,
  peopleIn,
  useKeptApart,
  useKeptTogether,
  useLasting,
  useNow,
  useWalletAccount,
} from './relation';
import { SiteMenu, SiteMenuItem } from './SiteMenu';
import { SiteAccountList, SitePanel } from './SitePanel';
import { DesktopBrowserTestIDs } from './testIDs';
import { useSiteAccounts } from './useSiteAccounts';

import type { IWalletAccount } from './relation';
import type { IDesktopAccountPickerProps } from '../../../components/DesktopAccountPicker';
import type { IHandleAccountChangedParams } from '../../DAppConnection/hooks/useHandleAccountChanged';

type ISiteProps = { origin: string; host: string };

const HOME = { sceneName: EAccountSelectorSceneName.home, sceneUrl: '' };
const NUM = [0];

// The network a site is on. A site that takes only one has nothing to pick, so it lies flat: only what can be pressed
// is raised, which is why nothing here has an arrow.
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
        data-testid={DesktopBrowserTestIDs.network}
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
// account: called the same, but not the same one.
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

// Whether an account is being picked at the site, as is known when it has been.
type IPicking = RefObject<boolean>;
type IAccountProps = {
  connected: IConnectionAccountInfoWithNum;
  origin: string;
  besides?: IWalletAccount;
};

// The picker on what this site can use, from the end of its address.
function SitePicker(
  props: Pick<
    IDesktopAccountPickerProps,
    'num' | 'open' | 'onOpenChange' | 'anchor' | 'children'
  >,
) {
  return (
    <DesktopAccountPicker
      {...props}
      linkNetwork
      hideNonBackedUpWallet
      align="end"
    />
  );
}

function PickAccount({
  connected,
  besides,
  picking,
}: IAccountProps & { picking: IPicking }) {
  const { num } = connected;
  const label = useLabel(num);
  const [isOpen, setIsOpen] = useState(false);
  const { cut, ref } = useCut<HTMLButtonElement>('.ws-seen-name', label);
  // It may go with the button, before it is told to close.
  useEffect(
    () => () => {
      picking.current = false;
    },
    [picking],
  );
  return (
    <SitePicker
      num={num}
      open={isOpen}
      onOpenChange={(next) => {
        picking.current = next;
        setIsOpen(next);
      }}
    >
      <Tip label={label} side="bottom" disabled={isOpen}>
        <DesktopAccountPickerTrigger
          ref={ref}
          data-cut={cut ? '' : undefined}
          data-open={isOpen ? '' : undefined}
          data-testid={DesktopBrowserTestIDs.account}
          aria-label={label}
          render={
            <Chip>
              <Face num={num} besides={besides} />
            </Chip>
          }
        />
      </Tip>
    </SitePicker>
  );
}

function OwnAccount({ connected, origin, besides }: IAccountProps) {
  const intl = useIntl();
  const { num } = connected;
  const label = useLabel(num);
  const [isPicking, setIsPicking] = useState(false);
  const { cut, ref } = useCut<HTMLButtonElement>('.ws-seen-name', label);
  const accounts = useMemo(() => [connected], [connected]);
  return (
    <>
      <SiteMenu
        origin={origin}
        accounts={accounts}
        label={label}
        picking={isPicking}
        onOpen={() => setIsPicking(false)}
        change={(close) => (
          <SiteMenuItem
            picture={<Glyph name="switch" className="tw:size-4" />}
            data-testid={DesktopBrowserTestIDs.switchAccount}
            onClick={() => {
              close();
              setIsPicking(true);
            }}
          >
            {intl.formatMessage({
              id: ETranslations.earn_switch_account__action,
            })}
          </SiteMenuItem>
        )}
      >
        <Chip
          ref={ref}
          data-cut={cut ? '' : undefined}
          data-testid={DesktopBrowserTestIDs.account}
          aria-label={label}
        >
          <Face num={num} besides={besides} />
        </Chip>
      </SiteMenu>
      <SitePicker
        num={num}
        open={isPicking}
        onOpenChange={setIsPicking}
        anchor={() => ref.current}
      />
    </>
  );
}

// Connected on several chains at once: one button with their networks, opening the list of what is connected.
function Several({
  origin,
  host,
  accounts,
  silent,
  besides,
}: ISiteProps & {
  accounts: IConnectionAccountInfoWithNum[];
  silent: boolean;
  besides?: IWalletAccount;
}) {
  const intl = useIntl();
  const [isOpen, setIsOpen] = useState(false);
  // The one another account is being picked for.
  const [picked, setPicked] = useState<IConnectionAccountInfoWithNum>();
  const chip = useRef<HTMLButtonElement>(null);
  const people = peopleIn(accounts);
  const apart = useKeptApart();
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
  const picker = picked ? (
    <ConnectedAccountSelectorMirror
      key={picked.num}
      origin={origin}
      account={picked}
    >
      <SitePicker
        num={picked.num}
        open
        onOpenChange={() => setPicked(undefined)}
        anchor={() => chip.current}
      />
    </ConnectedAccountSelectorMirror>
  ) : null;
  if (apart) {
    return (
      <>
        <SiteMenu
          origin={origin}
          accounts={accounts}
          label={label}
          picking={Boolean(picked)}
          onOpen={() => setPicked(undefined)}
          change={(close) => (
            <div className="tw:p-1.5">
              <SiteAccountList
                origin={origin}
                accounts={accounts}
                close={close}
                onPick={setPicked}
              />
            </div>
          )}
        >
          <Chip
            ref={chip}
            data-testid={DesktopBrowserTestIDs.accounts}
            aria-label={label}
          >
            {content}
          </Chip>
        </SiteMenu>
        {picker}
      </>
    );
  }
  return (
    <>
      <Popover
        key={accounts.map((account) => account.num).join('-')}
        placement="bottom-end"
        title={host}
        keepChildrenMounted
        open={isOpen}
        onOpenChange={(next) => {
          if (next) setPicked(undefined);
          setIsOpen(next);
        }}
        renderTrigger={
          <Chip
            ref={chip}
            data-open={isOpen || picked ? '' : undefined}
            data-testid={DesktopBrowserTestIDs.accounts}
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
            close={() => setIsOpen(false)}
            onPick={setPicked}
          />
        }
      />
      {picker}
    </>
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

// An account or a network picked at the site goes to the site, and the wallet goes along where it is set to.
function WriteBack({
  origin,
  stored,
  refresh,
}: {
  origin: string;
  stored: IConnectionAccountInfoWithNum;
  refresh: () => Promise<void>;
}) {
  const { num, storageType } = stored;
  const { handleAccountInfoChanged } = useShouldUpdateConnectedAccount();
  const handleAccountChanged = useCallback(
    (accountChangedParams: IHandleAccountChangedParams) =>
      handleAccountInfoChanged({
        origin,
        accountSelectorNum: num,
        prevAccountInfo: stored,
        accountChangedParams,
        storageType,
        afterUpdate: () => void refresh(),
      }),
    [handleAccountInfoChanged, num, origin, refresh, storageType, stored],
  );
  useHandleDiscoveryAccountChanged({ num, handleAccountChanged });
  return null;
}

type IPicked = IAppEventBusPayload[EAppEventBusNames.ConfirmAccountSelected];

// With every site on the wallet's account, but the two apart, as the site could not use the wallet's: the site's list
// has the site's own account as the one in use. Pressing that one changes nothing at the site, so the app does not take the wallet along;
// done here, and only for a press: closing the list leaves both as they were. Inside the wallet's own account scope.
function TickedToo({
  origin,
  wallet,
  picking,
}: {
  origin: string;
  wallet: IWalletAccount;
  picking: IPicking;
}) {
  const now = useRef(wallet);
  now.current = wallet;
  const { syncDappAccountToWallet } = useSyncDappAccountToHomeAccount();
  useEffect(() => {
    const onPicked = async (picked: IPicked) => {
      if (!picking.current) return;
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
  }, [origin, picking, syncDappAccountToWallet]);
  return null;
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
  picking,
  onRead,
}: ISayProps & {
  origin: string;
  stored: IConnectionAccountInfoWithNum;
  wallet: IWalletAccount;
  last: ILast;
  picking: IPicking;
  onRead: (read: boolean) => void;
}) {
  const {
    activeAccount: { ready },
  } = useActiveAccount({ num: stored.num });
  const connected = useNow(stored);
  const apart = useKeptApart();
  const different = useLasting(!isWallets(connected, wallet), origin);
  useLayoutEffect(() => {
    if (!ready) return undefined;
    onRead(true);
    return () => onRead(false);
  }, [onRead, ready]);
  if (!ready) return null;
  const props = { connected, origin, besides: different ? wallet : undefined };
  const account = apart ? (
    <OwnAccount {...props} />
  ) : (
    <PickAccount {...props} picking={picking} />
  );
  return (
    <Group last={last}>
      <Network num={stored.num} />
      {silent && !different ? null : account}
    </Group>
  );
}

function View({ origin, host, silent }: ISiteProps & ISayProps) {
  const { accounts, refresh } = useSiteAccounts(origin);
  const wallet = useWalletAccount();
  const kept = useKeptTogether();
  const several = accounts && accounts.length > 1 ? accounts : undefined;
  const different = useLasting(
    Boolean(several?.some((connected) => !isWallets(connected, wallet))),
    origin,
  );
  const last = useRef<HTMLElement>(null);
  const picking = useRef(false);
  // The one being read draws nothing for a moment, not even its place: what stood here goes only once that is drawn.
  const [read, setRead] = useState(false);
  if (!accounts) return <Group key="unknown" last={last} waiting />;
  if (!accounts.length) return null;
  if (several) {
    return (
      <>
        {several.map((account) => (
          <ConnectedAccountSelectorMirror
            key={account.num}
            origin={origin}
            account={account}
          >
            <WriteBack origin={origin} stored={account} refresh={refresh} />
          </ConnectedAccountSelectorMirror>
        ))}
        <Group key="several" last={last}>
          <Several
            origin={origin}
            host={host}
            accounts={several}
            silent={silent ? !different : false}
            besides={different ? wallet : undefined}
          />
        </Group>
      </>
    );
  }
  const [only] = accounts;
  return (
    <>
      {read ? null : <Group key="unknown" last={last} waiting />}
      {kept ? (
        <TickedToo origin={origin} wallet={wallet} picking={picking} />
      ) : null}
      <SyncDappAccountToHomeProvider
        origin={origin}
        dAppAccountInfos={accounts}
      />
      <ConnectedAccountSelectorMirror origin={origin} account={only}>
        <WriteBack origin={origin} stored={only} refresh={refresh} />
        <One
          origin={origin}
          stored={only}
          wallet={wallet}
          silent={silent}
          last={last}
          picking={picking}
          onRead={setRead}
        />
      </ConnectedAccountSelectorMirror>
    </>
  );
}

export function SiteAccounts(props: ISiteProps) {
  const { collapsed } = useFrame();
  const kept = useKeptTogether();
  return (
    <AccountSelectorProviderMirror config={HOME} enabledNum={NUM}>
      <View {...props} silent={kept && !collapsed} />
    </AccountSelectorProviderMirror>
  );
}
