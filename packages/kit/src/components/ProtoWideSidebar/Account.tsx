// PROTO(wide-sidebar) — whose account it is, settled 12-22: the wallet's account governs the whole app, so it has one
// fixed place over the pages in the sidebar, whatever is open. It is never swapped for a site's: tried, an account just
// picked there turned back into the site's, and "Not connected" stood over Wallet and Trade. The one a site sees is in
// that site's bar (SiteAccounts.tsx). How sites and the wallet follow each other is the app's own, not touched.
// The network and copying the address belong to the wallet page alone, so they sit in it, above its total.
import { useEffect } from 'react';

import { SizableText } from '@onekeyhq/components';
import { WALLET_TYPE_HD } from '@onekeyhq/shared/src/consts/dbConsts';
import { PERPS_NETWORK_ID } from '@onekeyhq/shared/src/consts/perp';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETabRoutes } from '@onekeyhq/shared/src/routes/tab';
import { ETabHomeRoutes } from '@onekeyhq/shared/src/routes/tabHome';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';

import { useActiveAccount } from '../../states/jotai/contexts/accountSelector';
import {
  useActiveTabId,
  useWebTabs,
} from '../../views/Discovery/hooks/useWebTabs';
import { withBrowserProvider } from '../../views/Discovery/pages/Browser/WithBrowserProvider';
import { useToOnBoardingPage } from '../../views/Onboarding/hooks/useToOnBoardingPage';
import { AccountSelectorProviderMirror } from '../AccountSelector';
import { AccountSelectorActiveAccountHome } from '../AccountSelector/AccountSelectorActiveAccount';
import { useAccountSelectorTrigger } from '../AccountSelector/hooks/useAccountSelectorTrigger';
import { LazyAllNetworksManagerTrigger } from '../AccountSelector/LazyAllNetworksManagerTrigger';
import { NetworkSelectorTriggerHome } from '../AccountSelector/NetworkSelectorTrigger';

import { AccountWindow } from './AccountWindow';
import { Glyph } from './Glyph';
import { Who } from './parts';
import { picking } from './picking';
import { openedOn } from './places';
import { useKeptTogether } from './relation';
import { SiteFollows } from './SiteFollows';
import { isBlankStart } from './Tabs';
import { useSiteAccounts } from './useSiteAccounts';
import { WhoAvatar } from './WhoAvatar';

import type { IPlaceRoute } from './places';

const HOME = {
  sceneName: EAccountSelectorSceneName.home,
  sceneUrl: '',
};
const SWAP = {
  sceneName: EAccountSelectorSceneName.swap,
  sceneUrl: '',
};
const NUM = [0];
// Once a task is signing, whose account it is can no longer change.
const FIXED_ACCOUNT = new Set<string>([ETabHomeRoutes.TabHomeBulkSendProcess]);

export const partsOf = (url: string) => {
  try {
    const { origin, host, pathname, search, hash } = new URL(url);
    const path = `${pathname}${search}${hash}`;
    return { origin, host, path: path === '/' ? '' : path };
  } catch {
    return { origin: '', host: url, path: '' };
  }
};

// What is on the right: a page of the app, or an open website. The start tab is the Browser page.
export function useOpenPlace<T extends { name: string }>(route?: T) {
  const { tabs } = useWebTabs();
  const { activeTabId } = useActiveTabId();
  const tab = tabs.find((item) => item.id === activeTabId);
  const focused = route?.name ?? '';
  const inTabs = focused === ETabRoutes.MultiTabBrowser;
  const startTab = isBlankStart(tab);
  return {
    page: inTabs && startTab ? ETabRoutes.Discovery : focused,
    site: inTabs && !startTab ? tab : undefined,
    detail: openedOn(route as IPlaceRoute | undefined) as T | undefined,
  };
}

// The network and copy address, for the account around them.
function ScopeItems() {
  const {
    activeAccount: { wallet, account, network },
  } = useActiveAccount({ num: 0 });
  if (accountUtils.hasNoUsableWallet({ wallet, account })) return null;
  if (wallet?.type === WALLET_TYPE_HD && !wallet.backuped) return null;
  const allNetworks =
    network?.isAllNetworks &&
    !accountUtils.isOthersWallet({ walletId: wallet?.id ?? '' });
  return (
    <>
      {allNetworks ? (
        <LazyAllNetworksManagerTrigger num={0} unifiedMode desktopHeader />
      ) : (
        <NetworkSelectorTriggerHome
          num={0}
          recordNetworkHistoryEnabled
          hideOnNoAccount
          unifiedMode
          desktopHeader
        />
      )}
      <AccountSelectorActiveAccountHome
        num={0}
        showAccountAddress={false}
        showCopyButton
        showCreateAddressButton={false}
        showNoAddressTip={false}
        desktopHeader
      />
    </>
  );
}

export function WalletScope() {
  return (
    <div className="ws-scope">
      <AccountSelectorProviderMirror config={HOME} enabledNum={NUM}>
        <ScopeItems />
      </AccountSelectorProviderMirror>
    </div>
  );
}

// Coming back to the browser, the shipped app puts its tab back and so lines the wallet up with the site again. This
// sidebar keeps the tab, so it asks for the same thing, once the tab being opened is the current one.
export function useAlignOnReturn(focused?: string) {
  useEffect(() => {
    if (focused !== ETabRoutes.MultiTabBrowser) return undefined;
    const timer = setTimeout(
      () => appEventBus.emit(EAppEventBusNames.DAppConnectUpdate, undefined),
      100,
    );
    return () => clearTimeout(timer);
  }, [focused]);
}

// Without a wallet the place stays, and is where one is added.
function AddWallet() {
  const toOnboarding = useToOnBoardingPage();
  return (
    <button
      type="button"
      className="ws-who"
      data-testid="ws-account"
      aria-label="Add wallet"
      onClick={() => void toOnboarding()}
    >
      <span className="ws-ico">
        <Glyph name="plus" />
      </span>
      <span className="ws-who-text">
        <SizableText
          className="ws-who-name"
          size="$bodyMdMedium"
          color="inherit"
          userSelect="none"
        >
          Add wallet
        </SizableText>
      </span>
    </button>
  );
}

function WalletWho({ perps, onOpen }: { perps: boolean; onOpen: () => void }) {
  const {
    activeAccount: {
      ready,
      wallet,
      account,
      dbAccount,
      indexedAccount,
      network,
      accountName,
    },
  } = useActiveAccount({ num: 0 });
  const networkId = network?.isAllNetworks ? undefined : network?.id;
  const { showAccountSelector } = useAccountSelectorTrigger({
    num: 0,
    showConnectWalletModalInDappMode: true,
    linkNetwork: perps || !network?.isAllNetworks,
    linkNetworkId: perps ? PERPS_NETWORK_ID : networkId,
    editable: true,
    keepAllOtherAccounts: true,
    allowSelectEmptyAccount: true,
  });
  const name = accountName || account?.name || indexedAccount?.name || '';
  const walletName = wallet?.name ?? '';
  // Not known yet: the place stays, empty, so the pages under it do not move when it arrives.
  if (!ready && !wallet) {
    return <div className="ws-who" />;
  }
  if (accountUtils.hasNoUsableWallet({ wallet, account })) {
    return <AddWallet />;
  }
  return (
    <Who
      name={name}
      walletName={walletName}
      picture={
        <WhoAvatar
          size="small"
          borderRadius="$1"
          account={account}
          dbAccount={dbAccount}
          indexedAccount={indexedAccount}
          wallet={wallet}
          compactWalletBadge
        />
      }
      data-testid="ws-account"
      onClick={() => {
        onOpen();
        showAccountSelector();
      }}
    />
  );
}

function WalletRow({
  origin,
  host,
  perps,
}: {
  origin: string;
  host: string;
  perps: boolean;
}) {
  const kept = useKeptTogether();
  const { accounts } = useSiteAccounts(origin);
  // The wallet's own window, on every page (12-24): what a site can use does not decide what is offered here.
  const start = () => {
    if (!kept || !accounts?.length) return;
    picking.start({
      line:
        accounts.length === 1
          ? `${host} will use the account you choose`
          : `${host} will keep its current accounts`,
    });
  };
  return (
    <>
      <WalletWho perps={perps} onOpen={start} />
      {origin ? <SiteFollows key={origin} origin={origin} host={host} /> : null}
      <AccountWindow />
    </>
  );
}

// At the top of the sidebar, and hidden with it (12-22).
function AccountPlaceView({ route }: { route?: { name: string } }) {
  const { page, site, detail } = useOpenPlace(route);
  const { origin, host } = partsOf(site?.url ?? '');
  // Trading uses the trade account, the rest the wallet's own; the app keeps the two the same.
  const trade =
    page === ETabRoutes.Swap || (page === ETabRoutes.Market && Boolean(detail));
  return (
    <div
      className="ws-who-place"
      inert={Boolean(detail && FIXED_ACCOUNT.has(detail.name))}
    >
      <AccountSelectorProviderMirror
        config={trade ? SWAP : HOME}
        enabledNum={NUM}
      >
        <WalletRow
          origin={origin}
          host={host}
          perps={page === ETabRoutes.Perp}
        />
      </AccountSelectorProviderMirror>
    </div>
  );
}

export const AccountPlace = withBrowserProvider(AccountPlaceView);
