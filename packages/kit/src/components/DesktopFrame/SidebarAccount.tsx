// Whose account it is: the wallet's account governs the whole app, so it has one fixed place over the pages in the sidebar,
// whatever is open, and goes away with it. It is never swapped for the one a website is connected with; that one is in the
// site's own bar. The network and copying the address belong to the wallet page alone, so they sit in it.
import { useState } from 'react';

import { SizableText } from '@onekeyhq/components';
import { Glyph } from '@onekeyhq/components/src/desktop/Glyph';
import { Who } from '@onekeyhq/components/src/desktop/parts';
import { PERPS_NETWORK_ID } from '@onekeyhq/shared/src/consts/perp';
import { ETabRoutes } from '@onekeyhq/shared/src/routes/tab';
import { ETabHomeRoutes } from '@onekeyhq/shared/src/routes/tabHome';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import type { IConnectionAccountInfoWithNum } from '@onekeyhq/shared/types/dappConnection';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';
import { useActiveAccount } from '../../states/jotai/contexts/accountSelector';
import { moveSite } from '../../views/Discovery/desktop/moveSite';
import {
  useKeptTogether,
  useWalletAccount,
} from '../../views/Discovery/desktop/relation';
import {
  SiteFollows,
  sayItStays,
} from '../../views/Discovery/desktop/SiteFollows';
import { useOpenSite } from '../../views/Discovery/desktop/useOpenSite';
import { lastSeenAccounts } from '../../views/Discovery/desktop/useSiteAccounts';
import { withBrowserProvider } from '../../views/Discovery/pages/Browser/WithBrowserProvider';
import { useToOnBoardingPage } from '../../views/Onboarding/hooks/useToOnBoardingPage';
import { AccountSelectorProviderMirror } from '../AccountSelector';
import { AccountSelectorTestIDs } from '../AccountSelector/testIDs';
import {
  DesktopAccountPicker,
  DesktopAccountPickerTrigger,
} from '../DesktopAccountPicker';

import { openedOn } from './places';
import { WhoAvatar } from './WhoAvatar';

import type { IPlaceRoute } from './places';
import type { IPickSite } from '../DesktopAccountPicker/types';

type IOpenSite = NonNullable<ReturnType<typeof useOpenSite>>;

const HOME = { sceneName: EAccountSelectorSceneName.home, sceneUrl: '' };
const SWAP = { sceneName: EAccountSelectorSceneName.swap, sceneUrl: '' };
const NUM = [0];
// The list's rows start where the row that opens it does.
const ON_ITS_ROWS = -4;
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

// The site in view, where it goes along with what is picked: kept on the wallet's account, and connected on one chain. As it
// was when the list opened, so nothing in that comes and goes while the site is being moved.
function useAlong(site?: IOpenSite) {
  const kept = useKeptTogether();
  const wallet = useWalletAccount();
  const [opened, setOpened] = useState<{
    origin: string;
    connected: IConnectionAccountInfoWithNum;
  }>();
  const look = (open: boolean) => {
    if (!open) return;
    const seen = kept && site ? lastSeenAccounts(site.origin) : undefined;
    setOpened(
      site && seen?.length === 1
        ? { origin: site.origin, connected: seen[0] }
        : undefined,
    );
  };
  // Another tab may have come to the front meanwhile.
  if (!site || opened?.origin !== site.origin) return { look };
  const { origin, host } = site;
  const { connected } = opened;
  const changeType: IPickSite['changeType'] = async (deriveType) => {
    const how = await moveSite(origin, wallet, connected, deriveType);
    if (how === 'moved') return true;
    const kinds =
      await backgroundApiProxy.serviceNetwork.getDeriveInfoItemsOfNetwork({
        networkId: connected.networkId ?? '',
      });
    await sayItStays(
      host,
      wallet,
      connected,
      how,
      kinds.find(({ value }) => value === deriveType)?.label,
    );
    return false;
  };
  const { networkId, deriveType } = connected;
  return { look, along: { origin, networkId, deriveType, changeType } };
}

// To be used inside the scope of the account it is about.
function AccountRow({ perps, site }: { perps: boolean; site?: IOpenSite }) {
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
  const { along, look } = useAlong(site);
  // Not known yet: the place stays, empty, so the pages under it do not move when it arrives.
  if (!ready && !wallet) return <div className="ws-who" />;
  if (accountUtils.hasNoUsableWallet({ wallet, account })) {
    return <AddWallet />;
  }
  return (
    <DesktopAccountPicker
      num={0}
      linkNetwork={perps || !network?.isAllNetworks}
      linkNetworkId={perps ? PERPS_NETWORK_ID : networkId}
      editable
      keepAllOtherAccounts
      allowSelectEmptyAccount
      alignOffset={ON_ITS_ROWS}
      site={along}
      onOpenChange={look}
    >
      <DesktopAccountPickerTrigger
        data-testid={AccountSelectorTestIDs.trigger}
        render={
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
          />
        }
      />
    </DesktopAccountPicker>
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

// Its list is the wallet's own on every page: what a site can use does not decide what is offered there. Where the site in
// view goes along with what is picked, the list has it over the accounts.
function SidebarAccountView({ route }: { route: IPlaceRoute }) {
  const { config, isFixed } = accountScopeOf(route);
  const site = useOpenSite(route.name);
  return (
    <div className="ws-who-place" inert={isFixed}>
      <AccountSelectorProviderMirror config={config} enabledNum={NUM}>
        <AccountRow perps={route.name === ETabRoutes.Perp} site={site} />
        {site ? <SiteFollows key={site.origin} {...site} /> : null}
      </AccountSelectorProviderMirror>
    </div>
  );
}

export const SidebarAccount = withBrowserProvider(SidebarAccountView);
