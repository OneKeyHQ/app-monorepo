// PROTO(wide-sidebar) — the tools at the top bar's right end, for the page under it (12-22, rule 3 in TopBar.tsx). They do
// what the app's own buttons do; only the look and the place are new. Market has none, so its bar is empty; a token opened from it has its own.
import { useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { NavigationRouteContext } from '@react-navigation/native';
import { useIntl } from 'react-intl';

import { useMedia } from '@onekeyhq/components';
import {
  EJotaiContextStoreNames,
  usePerpsActiveAccountAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EWatchlistFrom } from '@onekeyhq/shared/src/logger/scopes/dex';
import { ETabRoutes } from '@onekeyhq/shared/src/routes/tab';
import { ETabMarketRoutes } from '@onekeyhq/shared/src/routes/tabMarket';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';

import { useOpenReferralPage } from '../../hooks/useReferFriends';
import { HistoryIconButton } from '../../views/Discovery/pages/components/HistoryIconButton';
import { useStarV2Checked } from '../../views/Market/components/MarketStarV2';
import { ShareButton } from '../../views/Market/MarketDetailV2/components/TokenDetailHeader/ShareButton';
import { useMarketDetailWatchlistIdentity } from '../../views/Market/MarketDetailV2/hooks/useMarketDetailWatchlistIdentity';
import { MarketWatchListProviderMirrorV2 } from '../../views/Market/MarketWatchListProviderMirrorV2';
import { PerpSettingsPopover } from '../../views/Perp/components/PerpSettingsDialog';
import { getPortfolioTitle } from '../../views/Perp/components/Portfolio/PerpPortfolioModal';
import { useShowPortfolio } from '../../views/Perp/hooks/useShowPortfolio';
import { PerpsAccountSelectorProviderMirror } from '../../views/Perp/PerpsAccountSelectorProviderMirror';
import { PerpsProviderMirror } from '../../views/Perp/PerpsProviderMirror';
import { PerpTestIDs } from '../../views/Perp/testIDs';
import { useSwapActivityHubActionPlacement } from '../../views/Swap/components/InviteeReward/useSwapActivityHubActionPlacement';
import SwapHeaderRightActionContainer from '../../views/Swap/pages/components/SwapHeaderRightActionContainer';
import { SwapProviderMirror } from '../../views/Swap/pages/SwapProviderMirror';
import { SwapTestIDs } from '../../views/Swap/testIDs';
import { AccountSelectorProviderMirror } from '../AccountSelector';
import { ActivityHubAction } from '../ActivityHub';

import { Tool } from './parts';
import { store, useProto } from './store';

import type { IGlyph } from './glyphs';
import type { IActivityHubSource } from '../ActivityHub';
import type { ParamListBase, RouteProp } from '@react-navigation/native';

// Presses one of the app's own buttons, kept out of sight, so what it does stays the app's.
const press = (root: ParentNode | null, testID: string) =>
  root?.querySelector<HTMLElement>(`[data-testid="${testID}"]`)?.click();

function AppButtons({
  tools,
  children,
}: {
  tools: Array<{ glyph: IGlyph; label: ETranslations; testID: string }>;
  children: ReactNode;
}) {
  const intl = useIntl();
  const ref = useRef<HTMLSpanElement>(null);
  return (
    <>
      <span ref={ref} hidden>
        {children}
      </span>
      {tools.map(({ glyph, label, testID }) => (
        <Tool
          key={testID}
          glyph={glyph}
          label={intl.formatMessage({ id: label })}
          onClick={() => press(ref.current, testID)}
        />
      ))}
    </>
  );
}

// Shows and hides the panel beside the page (12-22). Its icon is a panel, the pair of the one that
// hides the sidebar, not what the panel holds. It stays at the bar's right end, over the panel's own title row; its fill
// says the panel is open.
function PanelButton() {
  const { swapPanel } = useProto();
  return (
    <Tool
      glyph="panel"
      label={swapPanel ? 'Hide swap panel' : 'Show swap panel'}
      data-testid="ws-swap-panel"
      aria-expanded={swapPanel}
      onClick={() => store.set({ swapPanel: !swapPanel })}
    />
  );
}

const SWAP_ACCOUNT = {
  sceneName: EAccountSelectorSceneName.swap,
  sceneUrl: '',
};
const HOME_ACCOUNT = {
  sceneName: EAccountSelectorSceneName.home,
  sceneUrl: '',
};
const NUM = [0];

// Shares this product: its own link and your code, to copy on the spot (12-22). The sidebar's gift is the whole referral
// program, so this one is named after the product. A page with a ··· menu keeps it in there.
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
  // The app turns its gift off there.
  if (
    travelModeManager.getRuntimeEnvironmentSync().profile.kind === 'travel-mode'
  ) {
    return null;
  }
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
          data-testid="ws-invite"
          aria-expanded={open}
        />
      }
    />
  );
}

// Only Swap has a link to share, not Limit or the others. It comes first, so the two after it stay where they are.
function SwapInvite() {
  const { md } = useMedia();
  const placement = useSwapActivityHubActionPlacement({
    isDesktop: true,
    isMediumLayout: md,
  });
  // In a narrow window the app has it in the settings.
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

function TradeTools() {
  return (
    <>
      <SwapInvite />
      <AppButtons
        tools={[
          {
            glyph: 'history',
            label: ETranslations.global_history,
            testID: SwapTestIDs.historyButton,
          },
          {
            glyph: 'settings',
            label: ETranslations.swap_page_settings,
            testID: SwapTestIDs.settingsButton,
          },
        ]}
      >
        <AccountSelectorProviderMirror config={SWAP_ACCOUNT} enabledNum={NUM}>
          <SwapProviderMirror storeName={EJotaiContextStoreNames.swap}>
            <SwapHeaderRightActionContainer hideKLine />
          </SwapProviderMirror>
        </AccountSelectorProviderMirror>
      </AppButtons>
    </>
  );
}

// Everything of your own in Perps: total, P&L, funding, trades. The app opens it from the total or a green Deposit in its bar;
// here it is a tool like the rest, so the bar does not change with the balance. Depositing is in what it opens and in the
// page. As in the app, it is not there without an account.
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
    <PerpsAccountSelectorProviderMirror>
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

// DeFi's refresh stays beside the total it updates, as in Wallet (12-22, rule 2). There is no history to open here: the app
// keeps one per protocol.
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

// A token or a stock: both act on the one thing the page is about, whose name is at the bar's other end (12-22). They
// leave the page itself. On desktop sharing copies the link and says so.
type ITokenParams = {
  network?: string;
  tokenAddress?: string;
  stockId?: string;
  isNative?: boolean | string;
  showFavoriteButton?: boolean;
  pendingMarketAsset?: { symbol?: string };
  stockPreviewSymbol?: string;
};

function TokenTools({ name, params }: { name: string; params: ITokenParams }) {
  const intl = useIntl();
  const { watchlistContractAddress, stockId, assetId } =
    useMarketDetailWatchlistIdentity();
  const network = params.network ?? '';
  const networkId =
    networkUtils.getNetworkIdFromShortCode({ shortCode: network }) || network;
  const address = params.tokenAddress ?? '';
  const isNative =
    name === ETabMarketRoutes.MarketNativeDetail ||
    String(params.isNative) === 'true';
  const { checked, onPress } = useStarV2Checked({
    stockId,
    assetId,
    chainId: networkId,
    contractAddress: watchlistContractAddress ?? address,
    from: EWatchlistFrom.Detail,
    tokenSymbol: params.pendingMarketAsset?.symbol ?? params.stockPreviewSymbol,
    isNative,
  });
  const canStar =
    params.showFavoriteButton !== false &&
    travelModeManager.getRuntimeEnvironmentSync().profile.kind !==
      'travel-mode';
  const canShare = Boolean(stockId || (networkId && (isNative || address)));
  return (
    <>
      {canStar ? (
        <Tool
          glyph={checked ? 'starOn' : 'star'}
          label={intl.formatMessage({
            id: checked
              ? ETranslations.market_remove_from_favorites
              : ETranslations.market_add_to_favorites,
          })}
          data-testid="ws-token-star"
          onClick={() => void onPress()}
        />
      ) : null}
      {canShare ? (
        <AppButtons
          tools={[
            {
              glyph: 'share',
              label: ETranslations.explore_share,
              testID: 'market-url-icon-btn',
            },
          ]}
        >
          <ShareButton
            stockId={stockId}
            networkId={networkId}
            address={address}
            isNative={isNative}
            useIconButton
          />
        </AppButtons>
      ) : null}
    </>
  );
}

const TOKEN_PAGES = new Set<string>([
  ETabMarketRoutes.MarketDetailV2,
  ETabMarketRoutes.MarketNativeDetail,
  ETabMarketRoutes.MarketStockDetail,
]);

// What an opened page has at the right. The app's own hooks read which token it is from the route around them.
export function DetailTools({
  detail,
}: {
  detail: { key?: string; name: string; params?: object };
}) {
  if (!TOKEN_PAGES.has(detail.name)) return null;
  return (
    <NavigationRouteContext.Provider value={detail as RouteProp<ParamListBase>}>
      <MarketWatchListProviderMirrorV2
        storeName={EJotaiContextStoreNames.marketWatchListV2}
      >
        <TokenTools
          name={detail.name}
          params={(detail.params ?? {}) as ITokenParams}
        />
      </MarketWatchListProviderMirrorV2>
    </NavigationRouteContext.Provider>
  );
}

export const PAGE_TOOLS: Partial<Record<string, ReactNode>> = {
  [ETabRoutes.Home]: <PanelButton />,
  [ETabRoutes.Swap]: <TradeTools />,
  [ETabRoutes.Perp]: <PerpsTools />,
  [ETabRoutes.Earn]: <DefiTools />,
  [ETabRoutes.Discovery]: (
    <AppButtons
      tools={[
        {
          glyph: 'history',
          label: ETranslations.global_history,
          testID: 'browser-history-button',
        },
      ]}
    >
      <HistoryIconButton />
    </AppButtons>
  ),
};
