// Whose account it is: the wallet's account governs the whole app, so it has one fixed place over the pages in the sidebar,
// whatever is open, and goes away with it. It is never swapped for the one a website is connected with; that one is in the
// site's own bar. The network and copying the address belong to the wallet page alone, so they sit in it.
import { useCallback } from 'react';

import { SizableText } from '@onekeyhq/components';
import { Glyph } from '@onekeyhq/components/src/desktop/Glyph';
import { Who } from '@onekeyhq/components/src/desktop/parts';
import { PERPS_NETWORK_ID } from '@onekeyhq/shared/src/consts/perp';
import { ETabRoutes } from '@onekeyhq/shared/src/routes/tab';
import { ETabHomeRoutes } from '@onekeyhq/shared/src/routes/tabHome';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';

import { useActiveAccount } from '../../states/jotai/contexts/accountSelector';
import { accountWindow } from '../../views/Discovery/desktop/accountWindow';
import { useKeptTogether } from '../../views/Discovery/desktop/relation';
import { SiteFollows } from '../../views/Discovery/desktop/SiteFollows';
import { useOpenSite } from '../../views/Discovery/desktop/useOpenSite';
import { lastSeenAccounts } from '../../views/Discovery/desktop/useSiteAccounts';
import { withBrowserProvider } from '../../views/Discovery/pages/Browser/WithBrowserProvider';
import { useToOnBoardingPage } from '../../views/Onboarding/hooks/useToOnBoardingPage';
import { AccountSelectorProviderMirror } from '../AccountSelector';
import { useAccountSelectorTrigger } from '../AccountSelector/hooks/useAccountSelectorTrigger';
import { AccountSelectorTestIDs } from '../AccountSelector/testIDs';

import { openedOn } from './places';
import { WhoAvatar } from './WhoAvatar';

import type { IPlaceRoute } from './places';

const HOME = { sceneName: EAccountSelectorSceneName.home, sceneUrl: '' };
const SWAP = { sceneName: EAccountSelectorSceneName.swap, sceneUrl: '' };
const NUM = [0];
// Once a task is signing, whose account it is can no longer change.
const FIXED_ACCOUNT = new Set<string>([ETabHomeRoutes.TabHomeBulkSendProcess]);

// Without a wallet the place stays, and is where one is added.
function AddWallet() {
  const toOnboarding = useToOnBoardingPage();
  return (
    <button
      type="button"
      className="ws-who"
      data-testid={AccountSelectorTestIDs.trigger}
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

// To be used inside the scope of the account it is about.
function AccountRow({ perps, onOpen }: { perps: boolean; onOpen: () => void }) {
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
  const open = useCallback(() => {
    onOpen();
    showAccountSelector();
  }, [onOpen, showAccountSelector]);
  // Not known yet: the place stays, empty, so the pages under it do not move when it arrives.
  if (!ready && !wallet) return <div className="ws-who" />;
  if (accountUtils.hasNoUsableWallet({ wallet, account })) {
    return <AddWallet />;
  }
  return (
    <Who
      name={accountName || account?.name || indexedAccount?.name || ''}
      walletName={wallet?.name ?? ''}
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
      data-testid={AccountSelectorTestIDs.trigger}
      onClick={open}
    />
  );
}

// Trading uses the trade account, the rest the wallet's own; the app keeps the two the same.
const accountScopeOf = (route: IPlaceRoute) => {
  const detail = openedOn(route);
  const isTrade =
    route.name === ETabRoutes.Swap ||
    (route.name === ETabRoutes.Market && Boolean(detail));
  return {
    config: isTrade ? SWAP : HOME,
    isFixed: Boolean(detail && FIXED_ACCOUNT.has(detail.name)),
  };
};

// Its window is the wallet's own on every page: what a site can use does not decide what is offered there. Where the site in
// view goes along with what is picked, the window says so before.
function SidebarAccountView({ route }: { route: IPlaceRoute }) {
  const { config, isFixed } = accountScopeOf(route);
  const site = useOpenSite(route.name);
  const kept = useKeptTogether();
  const onOpen = () => {
    const count = site ? (lastSeenAccounts(site.origin)?.length ?? 0) : 0;
    let line: string | undefined;
    if (kept && site && count === 1) {
      line = `${site.host} will use the account you choose`;
    } else if (kept && site && count > 1) {
      line = `${site.host} will keep its current accounts`;
    }
    accountWindow.opened({ line });
  };
  return (
    <div className="ws-who-place" inert={isFixed}>
      <AccountSelectorProviderMirror config={config} enabledNum={NUM}>
        <AccountRow perps={route.name === ETabRoutes.Perp} onOpen={onOpen} />
        {site ? <SiteFollows key={site.origin} {...site} /> : null}
      </AccountSelectorProviderMirror>
    </div>
  );
}

export const SidebarAccount = withBrowserProvider(SidebarAccountView);
