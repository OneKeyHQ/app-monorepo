import { useCallback, useEffect, useMemo, useState } from 'react';

import { useIsModalPage, useShare } from '@onekeyhq/components';
import type { ColorTokens } from '@onekeyhq/components';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useAppRoute } from '@onekeyhq/kit/src/hooks/useAppRoute';
import { readLoanHealth } from '@onekeyhq/kit/src/views/Earn/components/desktopHome/earnDesktopHome.utils';
import { useEarnPhonePhase } from '@onekeyhq/kit/src/views/Earn/earnPhoneRollout';
import { EarnNavigation } from '@onekeyhq/kit/src/views/Earn/earnUtils';
import {
  useEarnWindowReturn,
  useEarnWindowScope,
} from '@onekeyhq/kit/src/views/Earn/earnWindowReturn';
import {
  useIsEarnDesktopDesign,
  useIsEarnWindowColumns,
} from '@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout';
import {
  LOAN_HEALTH_TEXT_COLOR,
  getLoanHealthTone,
} from '@onekeyhq/kit/src/views/Earn/pages/EarnLoanRouter/loanRouter.utils';
import { useDevSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import type { IAppEventBusPayload } from '@onekeyhq/shared/src/eventBus/appEventBus';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EModalStakingRoutes,
  ETabEarnRoutes,
} from '@onekeyhq/shared/src/routes';
import type {
  IBorrowReserveSide,
  IModalStakingParamList,
  ITabEarnParamList,
} from '@onekeyhq/shared/src/routes';
import { EManagePositionType } from '@onekeyhq/shared/types/staking';

import { getBorrowMarketLabel } from '../../../borrowMarketDisplayName';
import { buildBorrowMarketKey } from '../../../borrowMarketKey';
import { findMarketEntry } from '../../../borrowPairMarkets';
import { BorrowNavigation } from '../../../borrowUtils';
import { resolveHealthFactorValueColor } from '../../../components/BorrowHealthFactorTooltip';
import { isUnsupportedAaveNativeReserve } from '../../../components/borrowNativeReserve.utils';
import { useBorrowHealthFactor } from '../../../hooks/useBorrowHealthFactor';
import { useBorrowMarkets } from '../../../hooks/useBorrowMarkets';
import {
  getReserveActionPlacement,
  getReserveActionWindow,
  getReserveFootSide,
  getReserveRailSides,
  getReserveSideButtons,
} from '../components/reserveFormSides';
import { buildReserveBorrowParams } from '../components/reservePosition.utils';

import {
  useBorrowReserveDetailData,
  useReserveAccountScope,
} from './useBorrowReserveDetailData';
import { useReserveAccountPosition } from './useReserveAccountPosition';
import { useReserveTotalEarned } from './useReserveTotalEarned';

import type {
  IReserveAction,
  IReserveHolding,
  IReserveInfoTab,
} from '../components/reserveFormSides';
import type { IReservePositionHealth } from '../components/ReservePositionSection';

type IReserveRouteName =
  | ETabEarnRoutes.BorrowReserveDetails
  | ETabEarnRoutes.BorrowReserveDetailsShare
  | ETabEarnRoutes.EarnLendingDetails
  | EModalStakingRoutes.BorrowReserveDetails;

/**
 * The reserve page (12-04), wide and narrow, on every platform: a page to
 * read. What it shows of the reserve and the account's position, and the
 * windows its buttons open: Supply, Withdraw and Repay their own, one action
 * each; Borrow the Loans window, the one it came from as it was left
 */
export function useReservePage() {
  const route = useAppRoute<
    ITabEarnParamList & IModalStakingParamList,
    IReserveRouteName
  >();
  const navigation = useAppNavigation();
  const { shareText } = useShare();
  const [devSettings] = useDevSettingsPersistAtom();
  const isWindowColumns = useIsEarnWindowColumns();
  const isEarnDesktopDesign = useIsEarnDesktopDesign();
  // Inside a window (the manage window's Reserve info, the Loans sheet):
  // Back is the way to it, so the page offers no button of its own
  const isModalPage = useIsModalPage();
  const isSheetsPhaseOn = useEarnPhonePhase('sheets');
  const usesRedesignReserve = isEarnDesktopDesign || isSheetsPhaseOn;
  // The phone apps' Loans sheet (PHONE-BUILD-PLAN Phase 5)
  const isLoansPhase = useEarnPhonePhase('loans');

  // The tab and share routes alike: a share link's query comes in as params
  const {
    networkId,
    provider,
    marketAddress,
    reserveAddress,
    symbol: routeSymbol,
    logoURI: routeLogoURI,
    accountId: routeAccountId,
    indexedAccountId,
  } = route.params;
  let routeTab: IBorrowReserveSide | undefined;
  if ('tab' in route.params) {
    routeTab = route.params.tab;
  } else if (route.name === ETabEarnRoutes.EarnLendingDetails) {
    // Earn's lending entries, under the retired page's name: the supply side
    routeTab = 'supply';
  }

  const { scopedAccountId, scopedIndexedAccountId } = useReserveAccountScope({
    isModalPage,
    routeAccountId,
    routeIndexedAccountId: indexedAccountId,
  });

  const {
    earnAccount,
    details,
    reserveToken: fallbackToken,
    isLoading,
    refreshData: refreshDetails,
  } = useBorrowReserveDetailData({
    accountId: scopedAccountId,
    networkId,
    indexedAccountId: scopedIndexedAccountId,
    provider,
    marketAddress,
    reserveAddress,
    resolveTokenMetadata:
      !routeLogoURI && (usesRedesignReserve ? 'public-only' : true),
  });

  // The verified account on the market's own network for reading positions and
  // health; action windows fall back to the active others-wallet id if the
  // wallet has no account on this network
  const accountId = earnAccount?.account?.id || '';
  const windowAccountId = accountId || scopedAccountId || '';
  const windowIndexedAccountId =
    earnAccount?.account?.indexedAccountId ?? scopedIndexedAccountId;
  // The market's name and logo, as the Earn pages show them: Aave Core
  const { markets } = useBorrowMarkets();
  const marketKey = buildBorrowMarketKey({
    provider,
    networkId,
    marketAddress,
  });
  const market = useMemo(
    () => findMarketEntry(markets, { provider, networkId, marketAddress }),
    [marketAddress, markets, networkId, provider],
  );
  const marketLabel = market ? getBorrowMarketLabel(market) : undefined;

  const accountAddress = earnAccount?.account?.address;
  const readsPositionToken =
    !routeLogoURI && usesRedesignReserve && !!accountId && !!accountAddress;
  const position = useReserveAccountPosition({
    resolveTokenMetadata: readsPositionToken,
    accountId,
    accountAddress,
    networkId,
    provider,
    marketAddress,
    reserveAddress,
    enabled: usesRedesignReserve,
  });
  const reserveToken = readsPositionToken
    ? position.reserveToken
    : fallbackToken;
  const symbol = reserveToken?.symbol || routeSymbol;
  const logoURI = reserveToken?.logoURI || routeLogoURI;
  const isShareMetadataReady = Boolean(routeLogoURI || reserveToken?.logoURI);

  const hasPosition = Boolean(position.supplied || position.borrowed);
  // What the supply earned once the server counts it (12-06, state B), in
  // the 24h estimate's place. A loan in the market leads with its Health
  // Factor instead, so nothing is asked then
  const totalEarned = useReserveTotalEarned({
    accountId,
    accountAddress,
    indexedAccountId: windowIndexedAccountId,
    networkId,
    provider,
    marketAddress,
    reserveAddress,
    symbol,
    enabled:
      usesRedesignReserve &&
      Boolean(position.supplied) &&
      !position.hasMarketDebt,
  });

  // A loan anywhere in the market: Your position leads with its Health
  // Factor (P290, D363)
  const { healthFactorData, refresh: refreshHealthFactor } =
    useBorrowHealthFactor({
      networkId,
      provider,
      marketAddress,
      accountId,
      enabled: usesRedesignReserve && hasPosition && position.hasMarketDebt,
    });
  const health = useMemo<IReservePositionHealth | undefined>(() => {
    if (!position.hasMarketDebt) return undefined;
    const reading = readLoanHealth(healthFactorData ?? undefined);
    let color: ColorTokens | undefined;
    if (reading.detail) {
      color = resolveHealthFactorValueColor(reading.detail);
    } else if (reading.value !== undefined) {
      color = LOAN_HEALTH_TEXT_COLOR[getLoanHealthTone(reading.value)];
    }
    return { text: reading.text, color };
  }, [healthFactorData, position.hasMarketDebt]);

  // Opened by a window (the Loans window's token link, the Earn window's
  // Details): Back opens it again as it was left
  const returnScope = useEarnWindowScope({
    accountId: earnAccount?.account?.id,
    indexedAccountId: earnAccount?.account?.indexedAccountId,
    networkId,
  });
  const opener = useEarnWindowReturn(returnScope);
  const isFromLoans = opener === EModalStakingRoutes.EarnLoanRouter;

  // The reserve's figures and the account's position, read again together:
  // a window closing brings the page back into focus, and each read again
  // there; a transaction settling reads them once the history says so
  const { refresh: refreshPosition } = position;
  const refreshAll = useCallback(() => {
    void refreshDetails();
    void refreshPosition();
    if (hasPosition && position.hasMarketDebt) {
      void refreshHealthFactor();
    }
  }, [
    hasPosition,
    position.hasMarketDebt,
    refreshDetails,
    refreshHealthFactor,
    refreshPosition,
  ]);
  useEffect(() => {
    const handleHistoryTxStatusChanged = () => {
      refreshAll();
    };
    const handleLocalPendingTxConfirmed = (
      payload: IAppEventBusPayload[EAppEventBusNames.LocalPendingTxConfirmed],
    ) => {
      if (payload.networkId === networkId) {
        refreshAll();
      }
    };
    appEventBus.on(
      EAppEventBusNames.HistoryTxStatusChanged,
      handleHistoryTxStatusChanged,
    );
    appEventBus.on(
      EAppEventBusNames.LocalPendingTxConfirmed,
      handleLocalPendingTxConfirmed,
    );
    return () => {
      appEventBus.off(
        EAppEventBusNames.HistoryTxStatusChanged,
        handleHistoryTxStatusChanged,
      );
      appEventBus.off(
        EAppEventBusNames.LocalPendingTxConfirmed,
        handleLocalPendingTxConfirmed,
      );
    };
  }, [networkId, refreshAll]);

  const shareUrl = useMemo(() => {
    if (
      !symbol ||
      !provider ||
      !networkId ||
      !marketAddress ||
      reserveAddress === undefined
    ) {
      return undefined;
    }
    return BorrowNavigation.generateBorrowShareLink({
      networkId,
      symbol,
      provider,
      marketAddress,
      reserveAddress,
      logoURI,
      isDevMode: devSettings.enabled,
    });
  }, [
    symbol,
    provider,
    networkId,
    marketAddress,
    reserveAddress,
    logoURI,
    devSettings.enabled,
  ]);
  const handleShare = useCallback(() => {
    if (!shareUrl || !isShareMetadataReady) return;
    void shareText(shareUrl);
  }, [isShareMetadataReady, shareUrl, shareText]);

  // Any market takes its collateral, but deposits of the token it lends only
  // where Earn offers it
  const canSupply =
    details?.market?.canSupply !== false ||
    Boolean(details?.supply?.canBeCollateral);

  const holding = useMemo<IReserveHolding>(
    () => ({
      hasSupplied: position.hasSupplied,
      hasBorrowed: position.hasBorrowed,
      canSupply,
      canBorrow: Boolean(details?.borrow?.canBeBorrowed),
      // Rows for these reserves stay in the position tables, so the page is
      // reachable for them; a window would resolve the native reserve to the
      // wrong token
      isNativeActionUnsupported: isUnsupportedAaveNativeReserve({
        networkId,
        providerName: provider,
        reserveAddress,
      }),
    }),
    [
      canSupply,
      details?.borrow?.canBeBorrowed,
      networkId,
      position.hasBorrowed,
      position.hasSupplied,
      provider,
      reserveAddress,
    ],
  );

  // The info tab the narrow page opens on (P290, P291), and the side its
  // foot holds, which follows the tab and stays on More (P293)
  const initialTab: IBorrowReserveSide = !canSupply
    ? 'borrow'
    : (routeTab ?? 'supply');
  // Another reserve, or another tab asked for, in the same page starts over
  // on its own tab, as its tabs do
  const footScope = JSON.stringify([
    networkId,
    provider,
    marketAddress,
    reserveAddress,
    initialTab,
  ]);
  const [footState, setFootState] = useState<{
    scope: string;
    side: IBorrowReserveSide;
  }>({ scope: footScope, side: initialTab });
  const rawFootSide =
    footState.scope === footScope ? footState.side : initialTab;
  const footSide: IBorrowReserveSide =
    !canSupply && !position.hasSupplied ? 'borrow' : rawFootSide;
  const handleTabChange = useCallback(
    (tab: IReserveInfoTab) => {
      setFootState((last) => ({
        scope: footScope,
        side: getReserveFootSide({
          tab,
          lastSide: last.scope === footScope ? last.side : initialTab,
        }),
      }));
    },
    [footScope, initialTab],
  );
  const footButtons = useMemo(
    () =>
      getReserveSideButtons({
        ...holding,
        side: footSide,
        primarySide: footSide,
      }),
    [footSide, holding],
  );
  // The wide page fills Supply where Earn opened it (D340) and Borrow
  // otherwise: from Loans (D360), a link or a position (D361, D363)
  const railSides = useMemo(
    () =>
      getReserveRailSides({
        ...holding,
        primarySide:
          routeTab === 'supply' && !isFromLoans ? 'supply' : 'borrow',
      }),
    [holding, isFromLoans, routeTab],
  );
  const { showsRail, showsFoot } = getReserveActionPlacement({
    hasDetails: Boolean(details),
    isModalPage,
    isFromLoans,
  });

  const borrowParams = useMemo(
    () =>
      buildReserveBorrowParams({
        market: { provider, networkId, marketAddress },
        symbol,
        reserveAddress,
        contractAddress: details?.borrow?.token?.address,
        collateral: position.marketCollateral,
        wide: isWindowColumns,
      }),
    [
      details?.borrow?.token?.address,
      isWindowColumns,
      marketAddress,
      networkId,
      position.marketCollateral,
      provider,
      reserveAddress,
      symbol,
    ],
  );
  const handleAction = useCallback(
    (action: IReserveAction) => {
      const reserveParams = {
        accountId: windowAccountId,
        indexedAccountId: windowIndexedAccountId,
        networkId,
        provider,
        marketAddress,
        reserveAddress,
        symbol,
        logoURI,
        providerDisplayName: marketLabel,
        providerLogoURI: market?.logoURI,
      };
      if (action !== 'borrow') {
        const actionWindow = getReserveActionWindow(action);
        BorrowNavigation.pushToBorrowManagePosition(navigation, {
          ...reserveParams,
          ...(usesRedesignReserve ? actionWindow : { type: actionWindow.type }),
        });
        return;
      }
      // Back to the Loans window it came from, as it was left (D360)
      if (isFromLoans) {
        navigation.pop();
        return;
      }
      // Native and narrow (< 768 px) screens have no Loans window until the
      // Loans sheet ships (P293, Phase 5): open the classic borrow form.
      if (!isEarnDesktopDesign && !isLoansPhase) {
        BorrowNavigation.pushToBorrowManagePosition(navigation, {
          ...reserveParams,
          type: EManagePositionType.Borrow,
        });
        return;
      }
      EarnNavigation.pushToEarnLoanRouter(navigation, borrowParams);
    },
    [
      borrowParams,
      isEarnDesktopDesign,
      isFromLoans,
      isLoansPhase,
      logoURI,
      market?.logoURI,
      marketAddress,
      marketLabel,
      navigation,
      networkId,
      provider,
      reserveAddress,
      symbol,
      usesRedesignReserve,
      windowAccountId,
      windowIndexedAccountId,
    ],
  );

  // The market's card in My portfolio (PORT-20)
  const handleOpenPortfolio = useCallback(() => {
    if (isModalPage || platformEnv.isNative) {
      if (isModalPage) navigation.popStack();
      EarnNavigation.pushToEarnPositions(navigation, {
        focusMarket: marketKey,
      });
      return;
    }
    // On top of this page, as a vault page opens it, so Back returns here
    navigation.push(ETabEarnRoutes.EarnPositions, {
      focusMarket: marketKey,
      focusAt: Date.now(),
    });
  }, [isModalPage, marketKey, navigation]);

  return {
    networkId,
    provider,
    marketAddress,
    reserveAddress,
    symbol,
    logoURI,
    marketLabel,
    details,
    isLoading: isLoading ?? false,
    refreshData: refreshAll,
    isModalPage,
    isShareMetadataReady,
    shareUrl,
    handleShare,
    position,
    hasPosition,
    health,
    totalEarned,
    initialTab,
    handleTabChange,
    footButtons,
    railSides,
    canSupply,
    showsRail,
    showsFoot,
    handleAction,
    handleOpenPortfolio,
  };
}

export type IReservePageModel = ReturnType<typeof useReservePage>;
