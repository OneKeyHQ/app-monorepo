// The tools at the right end of a page's bar that need nothing from the page (HeaderView.desktop.tsx, rule 3). The ones that
// do are put there by the page (BarSlot.tsx). Market has none, so its bar is empty.
import { useCallback, useState } from 'react';
import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';

import { useMedia } from '@onekeyhq/components';
import { Tool } from '@onekeyhq/components/src/desktop/parts';
import { usePerpsActiveAccountAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  EDiscoveryModalRoutes,
  EModalRoutes,
} from '@onekeyhq/shared/src/routes';
import { ETabRoutes } from '@onekeyhq/shared/src/routes/tab';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';

import useAppNavigation from '../../hooks/useAppNavigation';
import { useOpenReferralPage } from '../../hooks/useReferFriends';
import { PerpSettingsPopover } from '../../views/Perp/components/PerpSettingsDialog';
import { getPortfolioTitle } from '../../views/Perp/components/Portfolio/PerpPortfolioModal';
import { useShowPortfolio } from '../../views/Perp/hooks/useShowPortfolio';
import { PerpsAccountSelectorProviderMirror } from '../../views/Perp/PerpsAccountSelectorProviderMirror';
import { PerpsProviderMirror } from '../../views/Perp/PerpsProviderMirror';
import { PerpTestIDs } from '../../views/Perp/testIDs';
import { useSwapActivityHubActionPlacement } from '../../views/Swap/components/InviteeReward/useSwapActivityHubActionPlacement';
import { AccountSelectorProviderMirror } from '../AccountSelector';
import { ActivityHubAction } from '../ActivityHub';
import { WalletConnectionForWeb } from '../TabPageHeader/components';

import type { IActivityHubSource } from '../ActivityHub';

const SWAP_ACCOUNT = {
  sceneName: EAccountSelectorSceneName.swap,
  sceneUrl: '',
};
const HOME_ACCOUNT = {
  sceneName: EAccountSelectorSceneName.home,
  sceneUrl: '',
};
const NUM = [0];

export const isTravelMode = () =>
  travelModeManager.getRuntimeEnvironmentSync().profile.kind === 'travel-mode';

// Shares this product: its own link and your code, to copy on the spot. The sidebar's gift is the whole referral program,
// so this one is named after the product. A page with a ··· menu keeps it in there.
function InviteButton({
  source,
  label,
}: {
  source: IActivityHubSource;
  label: ETranslations;
}) {
  const intl = useIntl();
  const openReferral = useOpenReferralPage();
  const [open, setOpen] = useState(false);
  if (isTravelMode()) return null;
  return (
    <ActivityHubAction
      source={source}
      open={open}
      onOpenChange={setOpen}
      onOpenReferral={openReferral}
      renderTrigger={
        <Tool
          glyph="gift"
          label={intl.formatMessage({ id: label })}
          data-testid="desktop-page-invite"
          aria-expanded={open}
        />
      }
    />
  );
}

// Only Swap has a link to share, not Limit or the others. In a narrow window it is in the settings.
function SwapInvite() {
  const { md } = useMedia();
  const placement = useSwapActivityHubActionPlacement({
    isDesktop: true,
    isMediumLayout: md,
  });
  if (placement !== 'desktopHeader') return null;
  return (
    <AccountSelectorProviderMirror config={SWAP_ACCOUNT} enabledNum={NUM}>
      <InviteButton
        source="Swap"
        label={ETranslations.swap_referral_link__desc}
      />
    </AccountSelectorProviderMirror>
  );
}

// Everything of your own in Perps: total, P&L, funding, trades. A tool like the rest, so the bar does not change with the
// balance; depositing is in what it opens and in the page. Not there without an account.
function PortfolioButton() {
  const intl = useIntl();
  const [account] = usePerpsActiveAccountAtom();
  const { showPortfolio } = useShowPortfolio();
  if (!account?.accountAddress) return null;
  return (
    <Tool
      glyph="portfolio"
      label={getPortfolioTitle(intl)}
      data-testid={PerpTestIDs.PortfolioButton}
      onClick={() => void showPortfolio()}
    />
  );
}

function PerpsTools() {
  const intl = useIntl();
  const openReferral = useOpenReferralPage();
  return (
    <PerpsAccountSelectorProviderMirror perfDebugName="perp-header">
      <PerpsProviderMirror>
        <PortfolioButton />
        <PerpSettingsPopover
          showActivityCenterEntry
          showGuideEntry
          onOpenReferral={openReferral}
          renderTrigger={
            <Tool
              glyph="more"
              label={intl.formatMessage({ id: ETranslations.global_more })}
              data-testid={PerpTestIDs.HeaderSettingsButton}
            />
          }
        />
      </PerpsProviderMirror>
    </PerpsAccountSelectorProviderMirror>
  );
}

// DeFi's refresh stays beside the total it updates, as in Wallet.
function DefiTools() {
  return (
    <AccountSelectorProviderMirror config={HOME_ACCOUNT} enabledNum={NUM}>
      <InviteButton
        source="Earn"
        label={ETranslations.referral_link_defi_desc}
      />
    </AccountSelectorProviderMirror>
  );
}

function BrowserHistory() {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const open = useCallback(
    () =>
      navigation.pushModal(EModalRoutes.DiscoveryModal, {
        screen: EDiscoveryModalRoutes.HistoryListModal,
      }),
    [navigation],
  );
  return (
    <Tool
      glyph="history"
      label={intl.formatMessage({ id: ETranslations.global_history })}
      data-testid="browser-history-button"
      disabled={isTravelMode()}
      onClick={open}
    />
  );
}

export const PAGE_TOOLS: Partial<Record<string, ReactNode>> = {
  [ETabRoutes.Swap]: <SwapInvite />,
  [ETabRoutes.Perp]: <PerpsTools />,
  [ETabRoutes.Earn]: <DefiTools />,
  [ETabRoutes.Discovery]: <BrowserHistory />,
  [ETabRoutes.WebviewPerpTrade]: (
    <WalletConnectionForWeb tabRoute={ETabRoutes.WebviewPerpTrade} />
  ),
};
