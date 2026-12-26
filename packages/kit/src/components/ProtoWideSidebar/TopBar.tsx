// PROTO(wide-sidebar) — the content's top bar, defined 12-22. Dev-only; delete with the exploration.
// The bar is about the one page under it: which page this is, and what acts on all of it. The wallet's account governs
// the whole app, so it is over the pages in the sidebar and never here (12-22, Account.tsx).
// Before adding anything, ask in this order; the first yes is where it goes:
//   1. The same on every page?                              The sidebar.
//   2. About one part of the page?                          In the page, beside what it affects.
//   3. Changes or acts on the whole page?                   Here.
//   4. None of these (promotions, explanations)?            Nowhere permanent.
// Left is where you are, only when nothing else says so: an opened page has back and its name, its only title; an open
// website has its address there (SiteBar.tsx); the pages in the sidebar have nothing, as the sidebar already marks them.
// So anything on the left means you are one level in. A page's tabs are always in the page (Pages.tsx). Right is the
// page's tools, and what is here is not in the page as well. Nothing to say leaves it empty; never fill it for its own
// sake. A page that does not fit changes this definition, not the page.
import {
  useLayoutEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';

import { OverlayPageOwnerScope } from '@onekeyfe/react-native-native-overlay';
import { useIntl } from 'react-intl';

import { SizableText, rootNavigationRef } from '@onekeyhq/components';
import { WINDOWS_OVERLAY_BUTTONS_WIDTH } from '@onekeyhq/components/src/utils/sidebar';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ERootRoutes } from '@onekeyhq/shared/src/routes/root';
import { ETabRoutes } from '@onekeyhq/shared/src/routes/tab';
import { ETabEarnRoutes } from '@onekeyhq/shared/src/routes/tabEarn';
import { ETabHomeRoutes } from '@onekeyhq/shared/src/routes/tabHome';
import { ETabReferFriendsRoutes } from '@onekeyhq/shared/src/routes/tabReferFriends';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';
import { usePromiseResult } from '../../hooks/usePromiseResult';
import { withBrowserProvider } from '../../views/Discovery/pages/Browser/WithBrowserProvider';

import { useOpenPlace } from './Account';
import { BrowserPage } from './BrowserPage';
import { Lines } from './Lines';
import { PageBody, openToken } from './Pages';
import { Tool } from './parts';
import { PerpLines } from './PerpLines';
import { Placeholder } from './Placeholder';
import { Sink } from './sink';
import { SHOW_CONTENT, useProto } from './store';
import { DetailTools, PAGE_TOOLS } from './Tools';

import type { NavigationState, PartialState } from '@react-navigation/routers';

type INested = NavigationState | PartialState<NavigationState>;
export type ITopBarRoute = {
  key?: string;
  name: string;
  params?: object;
  state?: INested;
};

// Windows and Linux draw their window buttons over the bar's right end.
const WINDOW_BUTTONS =
  platformEnv.isDesktopWin || platformEnv.isDesktopLinux
    ? { paddingRight: WINDOWS_OVERLAY_BUTTONS_WIDTH }
    : undefined;

// The page that is open, by the key its own overlays go by. The tab's route does not always carry the page inside it, so
// this asks the navigator.
function openPageKey() {
  let state: INested | undefined = rootNavigationRef.current?.getRootState();
  let route: ITopBarRoute | undefined = state?.routes.find(
    (item) => item.name === ERootRoutes.Main,
  );
  while (route?.state) {
    state = route.state;
    route = state.routes[state.index ?? state.routes.length - 1];
  }
  return route?.key;
}
const onNavigate = (update: () => void) =>
  rootNavigationRef.current?.addListener('state', update) ?? (() => {});

function RightSide({ page, detail }: { page: string; detail?: ITopBarRoute }) {
  const pageKey = useSyncExternalStore(onNavigate, openPageKey);
  const tools = detail ? <DetailTools detail={detail} /> : PAGE_TOOLS[page];
  if (!tools) return null;
  // What a tool opens belongs to the page, as if it had been opened from inside it.
  return (
    <OverlayPageOwnerScope ownerKey={pageKey ?? page}>
      <div className="ws-page-tools">{tools}</div>
    </OverlayPageOwnerScope>
  );
}

function BackButton() {
  const intl = useIntl();
  const label = intl.formatMessage({ id: ETranslations.global_back });
  return (
    <Tool
      glyph="back"
      label={label}
      className="ws-back"
      onClick={() => rootNavigationRef.current?.goBack()}
    />
  );
}

// Opened pages about a task rather than a thing go by the name they already carry in the page.
const DETAIL_NAMES: Partial<Record<string, ETranslations>> = {
  [ETabHomeRoutes.TabHomeApprovalList]: ETranslations.global_approval_list,
  [ETabHomeRoutes.TabHomeDustSweep]: ETranslations.title_dust_sweep,
  [ETabHomeRoutes.TabHomeBulkSendAddressesInput]:
    ETranslations.wallet_bulk_send_title,
  [ETabHomeRoutes.TabHomeBulkSendAmountsInput]:
    ETranslations.wallet_bulk_send_title,
  [ETabHomeRoutes.TabHomeBulkSendProcess]: ETranslations.wallet_bulk_send_title,
  [ETabHomeRoutes.TabHomePrimeDashboard]: ETranslations.global_prime,
  [ETabHomeRoutes.TabHomePrimeSubscription]: ETranslations.global_prime,
  [ETabEarnRoutes.BorrowHome]: ETranslations.global_borrow,
  [ETabEarnRoutes.EarnPositions]: ETranslations.earn_positions,
  [ETabEarnRoutes.EarnTokens]: ETranslations.earn_tokens__title,
  [ETabEarnRoutes.EarnAllProtocols]: ETranslations.earn_protocols__title,
  [ETabEarnRoutes.EarnHoldings]: ETranslations.earns_on_your_holding__title,
  [ETabEarnRoutes.EarnLoans]: ETranslations.earn_loans__action,
  [ETabReferFriendsRoutes.TabYourReferred]:
    ETranslations.referral_referral_list,
  [ETabReferFriendsRoutes.TabHardwareSalesReward]:
    ETranslations.referral_referred_type_3,
  [ETabReferFriendsRoutes.TabEarnReward]:
    ETranslations.referral_referred_type_2,
  [ETabReferFriendsRoutes.TabPerpsReward]: ETranslations.perps_perps,
  [ETabReferFriendsRoutes.TabSwapReward]: ETranslations.global_swap,
  [ETabReferFriendsRoutes.TabRewardDistributionHistory]:
    ETranslations.referral_payout_history__title,
  [ETabReferFriendsRoutes.TabReferralLevel]:
    ETranslations.referral_referral_level,
};

// What the opened page is about, from the route it was opened with; a token opened from search only has its address, so
// its name is looked up.
function useDetailTitle(detail?: ITopBarRoute) {
  const intl = useIntl();
  const id = detail ? DETAIL_NAMES[detail.name] : undefined;
  const params = useMemo(
    () => (detail?.params ?? {}) as Record<string, unknown>,
    [detail?.params],
  );
  const text = (value: unknown) =>
    typeof value === 'string' && value ? value : undefined;
  const asset = params.pendingMarketAsset as
    | { name?: string; symbol?: string }
    | undefined;
  const known =
    (id ? intl.formatMessage({ id }) : undefined) ??
    text(asset?.name) ??
    text(params.stockPreviewName) ??
    text(params.vaultName) ??
    text(params.title) ??
    text(asset?.symbol) ??
    text(params.stockPreviewSymbol) ??
    text(params.symbol) ??
    text(params.providerName) ??
    text(params.provider);
  const network = text(params.network);
  const address = text(params.tokenAddress) ?? '';
  const isMarket = Boolean(detail?.name.startsWith('Market'));
  const { result } = usePromiseResult(
    async () => {
      if (known || !isMarket || !network) return undefined;
      // The route carries the network's short code.
      const found =
        await backgroundApiProxy.serviceMarketV2.fetchMarketTokenDetailByTokenAddress(
          address,
          networkUtils.getNetworkIdFromShortCode({ shortCode: network }) ||
            network,
        );
      return found?.data?.token?.name;
    },
    [address, isMarket, known, network],
    { checkIsFocused: false },
  );
  // The app rewrites a token page's route once it has settled which token it is, dropping the name it came with. The one
  // already shown stays until the lookup answers.
  const name = known ?? result;
  const key = detail?.key;
  const [shown, setShown] = useState<{ key?: string; name: string }>();
  if (name && (shown?.key !== key || shown?.name !== name)) {
    setShown({ key, name });
  }
  // No name to give: back alone, rather than the tab's name, which the sidebar already shows.
  return name ?? (shown?.key === key ? shown?.name : undefined);
}

const OPEN_TOKEN = { label: 'Open a token page', onPress: () => openToken(4) };

function TopBarView({ route }: { route?: ITopBarRoute }) {
  const { page, site, detail } = useOpenPlace(route);
  const detailTitle = useDetailTitle(detail);
  const { swapPanel, sink } = useProto();
  const isWallet = page === ETabRoutes.Home && !detail;
  const isMarket = page === ETabRoutes.Market;
  const isPerp = !SHOW_CONTENT && page === ETabRoutes.Perp && !detail;
  const hasBlocks = !SHOW_CONTENT && (isWallet || isMarket || Boolean(detail));

  // The app's own bars stay mounted under this one, hidden.
  useLayoutEffect(() => {
    document.documentElement.toggleAttribute('data-ws-own-bar', true);
    return () => document.documentElement.removeAttribute('data-ws-own-bar');
  }, []);

  if (sink) return <Sink />;
  // The browser has a bar of its own: its tabs, then the address (12-24).
  if (!detail && (site || page === ETabRoutes.Discovery)) {
    return (
      <BrowserPage
        site={site}
        focused={route?.name}
        windowButtons={WINDOW_BUTTONS}
      />
    );
  }
  return (
    <div
      key={detail?.key ?? page}
      className="ws-page"
      data-page={page}
      data-panel={isWallet && swapPanel ? '' : undefined}
      data-line={isPerp ? '' : undefined}
      data-fade={SHOW_CONTENT || isPerp ? undefined : ''}
    >
      <header
        className="ws-bar"
        data-onekey-overlay-entry=""
        style={WINDOW_BUTTONS}
      >
        {detail ? (
          <>
            <BackButton />
            <h1 className="ws-title">
              <SizableText size="$bodyMdMedium" color="$text" numberOfLines={1}>
                {detailTitle}
              </SizableText>
            </h1>
          </>
        ) : null}
        <span className="ws-page-gap" />
        <RightSide page={page} detail={detail} />
      </header>
      {SHOW_CONTENT ? (
        <PageBody page={page} detail={detail?.name} detailKey={detail?.key} />
      ) : null}
      {hasBlocks ? (
        <Placeholder link={isMarket && !detail ? OPEN_TOKEN : undefined} />
      ) : null}
      {isPerp ? <PerpLines /> : null}
      {SHOW_CONTENT || isPerp ? null : (
        <div className="ws-fade" aria-hidden>
          <i />
          <i />
          <i />
          <i />
        </div>
      )}
      {SHOW_CONTENT || hasBlocks || isPerp ? null : (
        <div className="ws-scroll" />
      )}
      {isWallet ? (
        <div className="ws-side-clip">
          <aside className="ws-side" aria-label="Swap" inert={!swapPanel}>
            <h2 className="ws-side-title">
              <SizableText size="$bodyMdMedium" color="$text">
                Swap
              </SizableText>
            </h2>
          </aside>
        </div>
      ) : null}
      <Lines group="page" />
    </div>
  );
}

export const TopBar = withBrowserProvider(TopBarView);
