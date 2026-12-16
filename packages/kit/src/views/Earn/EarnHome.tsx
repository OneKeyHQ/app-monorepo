import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import BigNumber from 'bignumber.js';

import {
  RefreshControl,
  YStack,
  useMedia,
  useThemeName,
} from '@onekeyhq/components';
import type { ITabContainerRef } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { appEventBus } from '@onekeyhq/shared/src/eventBus/appEventBus';
import { EAppEventBusNames } from '@onekeyhq/shared/src/eventBus/appEventBusNames';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  type ETabEarnRoutes,
  ETabRoutes,
  type ITabEarnParamList,
} from '@onekeyhq/shared/src/routes';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import type {
  IEarnAvailableAsset,
  IEarnBannerTheme,
  IEarnPageBannerListItem,
} from '@onekeyhq/shared/types/earn';
import { EAvailableAssetsTypeEnum } from '@onekeyhq/shared/types/earn';
import { EEarnLabels } from '@onekeyhq/shared/types/staking';

import { AccountSelectorProviderMirror } from '../../components/AccountSelector';
import { LazyPageContainer } from '../../components/LazyPageContainer';
import { TabPageHeader } from '../../components/TabPageHeader';
import useAppNavigation from '../../hooks/useAppNavigation';
import { useAppRoute } from '../../hooks/useAppRoute';
import useListenTabFocusState from '../../hooks/useListenTabFocusState';
import { usePromiseResult } from '../../hooks/usePromiseResult';
import { useEarnActions } from '../../states/jotai/contexts/earn';
import { BorrowNavigation } from '../Borrow/borrowUtils';
import { isBorrowTag } from '../Staking/utils/utils';

import { EarnDesktopHome } from './components/desktopHome/EarnDesktopHome';
import { EarnBlockedOverview } from './components/EarnBlockedOverview';
import { EarnMobileHomeContent } from './components/EarnMobileHomeContent';
import { EarnPageContainer } from './components/EarnPageContainer';
import { EarnPhoneHomeHost } from './components/phoneHome/EarnPhoneHomeHost';
import {
  EARN_HOME_OFFERS_REQUEST_CLEARED_PARAMS,
  type IEarnPageBannerLoadStatus,
  getEarnFocusState,
  getEarnHomeCategoryRequest,
  getEarnHomeLayout,
  getEarnHomeOffersRequest,
  getNextEarnPageBannerLoadStatus,
  parseEarnHomeFocusProtocols,
  parseEarnHomeRequestAt,
} from './EarnHome.utils';
import { useEarnPhonePhase } from './earnPhoneRollout';
import { EarnProviderMirror } from './EarnProviderMirror';
import { EarnNavigation } from './earnUtils';
import { useBlockRegion } from './hooks/useBlockRegion';
import { useEarnHomePortfolio } from './hooks/useEarnHomePortfolio';
import { useEarnHomeSelectionRequest } from './hooks/useEarnHomeSelectionRequest';
import {
  getEarnAnalyticsLayout,
  isEarnDesktopDesignPlatform,
  useIsEarnDesktopDesign,
} from './hooks/useEarnLayout';
import { useFAQListInfo } from './hooks/useFAQListInfo';
import {
  STAKING_TX_SETTLE_DELAY_MS,
  useEarnPendingTxsSharedMeta,
  useStakingPendingTxsByInfo,
} from './hooks/useStakingPendingTxs';
import { USD_AI_USDC_PAY_KEY } from './utils/usdAiOtherStrategy';

import type { IStakePendingTx } from './hooks/useStakingPendingTxs';

const BORROW_PENDING_REFRESH_DELAY = timerUtils.getTimeDurationMs({
  seconds: 3,
});

type IEarnModeSwitchType = 'default' | 'tap' | 'swipe';

type IEarnPageBannerState = {
  theme: IEarnBannerTheme;
  list: IEarnPageBannerListItem[];
  status: IEarnPageBannerLoadStatus;
};

function BasicEarnHome({
  showHeader,
  showContent,
  isVisible,
  bannerAutoPlayEnabled = true,
  overrideDefaultTab,
  tabsRef,
  useSwipePager,
}: {
  showHeader?: boolean;
  /** Owns data fetching: only the committed tab requests. */
  showContent?: boolean;
  /**
   * Owns painting. The outer pager reveals the neighboring page as soon as the
   * finger moves, but showContent only flips once the swipe commits, so the
   * body stayed display:none for the whole gesture and the user swiped onto a
   * blank page (OK-60300). Deliberately separate from showContent so following
   * the swipe never triggers a request for a tab the user is only passing over.
   */
  isVisible?: boolean;
  bannerAutoPlayEnabled?: boolean;
  overrideDefaultTab?: 'assets' | 'portfolio' | 'faqs';
  tabsRef?: React.RefObject<ITabContainerRef | null>;
  useSwipePager?: boolean;
}) {
  const route = useAppRoute<ITabEarnParamList, ETabEarnRoutes.EarnHome>();
  const actions = useEarnActions();
  const media = useMedia();

  const { isFetchingBlockResult, refreshBlockResult, blockResult } =
    useBlockRegion();

  const { faqList, isFaqLoading, refetchFAQ } = useFAQListInfo();
  const [isEarnTabFocused, setIsEarnTabFocused] = useState(false);
  const [isEarnDataActive, setIsEarnDataActive] = useState(false);
  const [isManualRefreshing, setIsManualRefreshing] = useState(false);
  const wasFocusedRef = useRef(false);
  const wasDataActiveRef = useRef(false);
  const wasHiddenByModalRef = useRef(false);
  const shouldLogEnterEarnRef = useRef(false);
  const themeName = useThemeName();
  const earnBannerTheme: IEarnBannerTheme =
    themeName === 'dark' ? 'dark' : 'light';
  const [earnPageBannerState, setEarnPageBannerState] =
    useState<IEarnPageBannerState>(() => ({
      theme: earnBannerTheme,
      list: [],
      status: 'loading',
    }));
  if (earnPageBannerState.theme !== earnBannerTheme) {
    setEarnPageBannerState({
      theme: earnBannerTheme,
      list: [],
      status: 'loading',
    });
  }
  const earnPageBannerStateRef = useRef(earnPageBannerState);
  earnPageBannerStateRef.current = earnPageBannerState;
  const earnPageBannerList = earnPageBannerState.list;
  // usePromiseResult guards its own setResult against stale responses with a
  // nonce, but that guard runs after the method body returns — a setState made
  // inside the body is not covered by it. This hook has three triggers that do
  // not cancel each other (the showContent dep, revalidateOnFocus, and the
  // manual refetch in refreshEarnData), so two requests can be in flight at
  // once and the result would otherwise be decided by whichever resolves last.
  const bannerRequestSeqRef = useRef(0);

  const { run: refetchEarnPageBannerList } = usePromiseResult(
    async () => {
      if (showContent === false) {
        return;
      }
      const requestTheme = earnBannerTheme;
      const requestSeq = (bannerRequestSeqRef.current += 1);
      setEarnPageBannerState((currentState) => {
        if (currentState.theme !== requestTheme) {
          return {
            theme: requestTheme,
            list: [],
            status: 'loading',
          };
        }
        const status = getNextEarnPageBannerLoadStatus({
          currentStatus: currentState.status,
          event: 'requestStarted',
        });
        return status === currentState.status
          ? currentState
          : { ...currentState, status };
      });
      const networkResultPromise = backgroundApiProxy.serviceStaking
        .getEarnPageBannerList({
          theme: requestTheme,
        })
        .then((list) => ({ list }))
        .catch(() => ({ list: undefined }));
      const currentBannerState = earnPageBannerStateRef.current;
      let hasResolvedLayout =
        currentBannerState.theme === requestTheme &&
        currentBannerState.status === 'resolved';
      let visibleList = hasResolvedLayout ? currentBannerState.list : [];
      if (!hasResolvedLayout) {
        try {
          const cachedState =
            await backgroundApiProxy.serviceStaking.getEarnPageBannerListFromCache(
              {
                theme: requestTheme,
              },
            );
          visibleList = cachedState.list;
          hasResolvedLayout = cachedState.isCacheHit;
        } catch {
          // Cache failures must not block the authoritative network request.
        }
        if (requestSeq !== bannerRequestSeqRef.current) {
          return;
        }
        if (hasResolvedLayout) {
          setEarnPageBannerState({
            theme: requestTheme,
            list: visibleList,
            status: getNextEarnPageBannerLoadStatus({
              currentStatus: currentBannerState.status,
              event: 'requestResolved',
            }),
          });
        }
      }

      const { list } = await networkResultPromise;
      if (requestSeq !== bannerRequestSeqRef.current) {
        return;
      }
      if (list) {
        const preservesLayout =
          isEarnDesktopDesignPlatform() ||
          !hasResolvedLayout ||
          Boolean(visibleList.length) === Boolean(list.length);
        if (!preservesLayout) {
          return;
        }
        setEarnPageBannerState({
          theme: requestTheme,
          list,
          status: getNextEarnPageBannerLoadStatus({
            currentStatus: currentBannerState.status,
            event: 'requestResolved',
          }),
        });
      } else {
        setEarnPageBannerState((currentState) => {
          if (currentState.theme !== requestTheme) {
            return currentState;
          }
          const status = getNextEarnPageBannerLoadStatus({
            currentStatus: currentState.status,
            event: 'requestFailed',
          });
          return status === currentState.status
            ? currentState
            : { ...currentState, status };
        });
      }

      // Preserve the last successful layout. A first-load failure exits the
      // Skeleton but remains retryable, so a later successful request can still
      // show banners.
    },
    [earnBannerTheme, showContent],
    {
      revalidateOnFocus: true,
    },
  );

  useEffect(() => {
    if (!platformEnv.isNative || !tabsRef) {
      return undefined;
    }

    tabsRef.current = {
      jumpToTab: () => undefined,
      setIndex: () => undefined,
      getFocusedTab: () => 'assets',
      getCurrentIndex: () => 0,
      syncCurrentPage: () => undefined,
    };

    return () => {
      tabsRef.current = null;
    };
  }, [tabsRef]);
  // On native, Discovery hosts Earn as a sub-tab, so isEarnDataActive is
  // true whenever the Discovery top-level tab is focused — even when the
  // user is on the Browser or Market sub-tab. Also gate on showContent so
  // the per-asset portfolio fan-out only fires when Earn is actually visible.
  const portfolioData = useEarnHomePortfolio({
    isActive: isEarnDataActive && showContent !== false,
  });
  const { refresh: refreshEarnDataRaw, isLoading: portfolioLoading } =
    portfolioData;

  const hasPortfolioRows = portfolioData.investments.length > 0;
  const isOverviewRefreshing =
    !(platformEnv.isNative && !showContent) &&
    (isManualRefreshing || !!portfolioLoading);

  const displayTotalFiatValue = useMemo(() => {
    if (!hasPortfolioRows) {
      return undefined;
    }

    // Every platform: a complete read's own sum, which the cached overview
    // only catches up with half a second later
    if (portfolioData.principalRead === 'complete') {
      // This account's settled sum stays stable as individual vaults refresh.
      return portfolioData.earnTotalFiatValue.toFixed();
    }

    // A desktop first read values only the positions that have answered.
    if (
      !isEarnDesktopDesignPlatform() &&
      portfolioData.cachedOverviewTotalFiatValue !== undefined
    ) {
      return portfolioData.cachedOverviewTotalFiatValue || '0';
    }

    return (portfolioData.availableInvestments ?? portfolioData.investments)
      .reduce((sum, inv) => {
        if (inv.assets.length === 0 && inv.airdropAssets.length > 0) {
          return sum;
        }
        return sum.plus(new BigNumber(inv.totalFiatValue || '0'));
      }, new BigNumber(0))
      .toFixed();
  }, [
    hasPortfolioRows,
    portfolioData.cachedOverviewTotalFiatValue,
    portfolioData.earnTotalFiatValue,
    portfolioData.investments,
    portfolioData.availableInvestments,
    portfolioData.principalRead,
  ]);

  const displayEarnings24h = useMemo(() => {
    if (!hasPortfolioRows) {
      return undefined;
    }

    // Airdrop details can include withdrawing principal, but they never
    // contribute to estimated earnings. Ordinary vault reads own this sum.
    if (
      portfolioData.principalRead === 'complete' ||
      portfolioData.principalRead === 'airdropIncomplete'
    ) {
      return portfolioData.earnTotalEarnings24hFiatValue.toFixed();
    }

    if (
      !isEarnDesktopDesignPlatform() &&
      portfolioData.cachedOverviewEarnings24h !== undefined
    ) {
      return portfolioData.cachedOverviewEarnings24h || '0';
    }

    return (portfolioData.availableInvestments ?? portfolioData.investments)
      .reduce((sum, inv) => {
        if (inv.assets.length === 0 && inv.airdropAssets.length > 0) {
          return sum;
        }
        return sum.plus(new BigNumber(inv.earnings24hFiatValue || '0'));
      }, new BigNumber(0))
      .toFixed();
  }, [
    hasPortfolioRows,
    portfolioData.cachedOverviewEarnings24h,
    portfolioData.earnTotalEarnings24hFiatValue,
    portfolioData.principalRead,
    portfolioData.availableInvestments,
    portfolioData.investments,
  ]);

  const isEarnDesktopDesign = useIsEarnDesktopDesign();
  const prefetchEarnAvailableAssets = useCallback(async () => {
    if (isEarnDesktopDesign) return;
    const types = [
      EAvailableAssetsTypeEnum.SimpleEarn,
      EAvailableAssetsTypeEnum.FixedRate,
      EAvailableAssetsTypeEnum.Staking,
    ] as const;

    if (isEarnDesktopDesignPlatform()) {
      await Promise.all(
        [...types, EAvailableAssetsTypeEnum.StableCoins].map((type) =>
          actions.current.readDesktopAssetCategory(type, 'refresh'),
        ),
      );
      return;
    }

    await Promise.all(
      types.map(async (type) => {
        actions.current.setLoadingState(`availableAssets-${type}`, true);
        let assets: IEarnAvailableAsset[] = [];
        try {
          assets = await backgroundApiProxy.serviceStaking.getAvailableAssets({
            type,
          });
        } catch {
          assets = [];
        }
        // Store before clearing the flag, and per type rather than after
        // Promise.all: AvailableAssetsFlatList only shows its skeleton while
        // `loading && assets.length === 0` and otherwise renders nothing for an
        // empty section, so clearing the flag first left every section that had
        // already resolved blank until the slowest sibling landed — the home
        // looked like it dropped its sections and popped them back in
        // (PR 12791 review). Releasing each type as it arrives also lets a fast
        // section paint without waiting on the others.
        actions.current.updateAvailableAssetsByType(type, assets);
        actions.current.setLoadingState(`availableAssets-${type}`, false);
      }),
    );
  }, [actions, isEarnDesktopDesign]);

  // The desktop home's lending supply and loans, which the portfolio refresh
  // below does not cover
  const desktopRefreshHandlerRef = useRef<(() => Promise<void>) | null>(null);
  const handleRegisterDesktopRefresh = useCallback(
    (handler: (() => Promise<void>) | null) => {
      desktopRefreshHandlerRef.current = handler;
    },
    [],
  );

  const refreshEarnData = useCallback(
    async ({ silent }: { silent?: boolean } = {}) => {
      if (!silent) {
        setIsManualRefreshing(true);
      }

      try {
        await backgroundApiProxy.serviceStaking.clearAvailableAssetsCache();
        await Promise.all([
          prefetchEarnAvailableAssets(),
          refetchFAQ(),
          refetchEarnPageBannerList(),
          desktopRefreshHandlerRef.current?.(),
        ]);
        actions.current.triggerRefresh();
        await refreshEarnDataRaw();
      } finally {
        if (!silent) {
          setIsManualRefreshing(false);
        }
      }
    },
    [
      actions,
      prefetchEarnAvailableAssets,
      refetchEarnPageBannerList,
      refetchFAQ,
      refreshEarnDataRaw,
    ],
  );
  const handleDesktopRefresh = useCallback(() => {
    void refreshEarnData();
  }, [refreshEarnData]);
  // The phone home's Retry on a failed token list: the lists read again,
  // with no pull spinner
  const handleRetryEarnCatalog = useCallback(
    () => refreshEarnData({ silent: true }),
    [refreshEarnData],
  );

  const pendingTxsFilter = useCallback((tx: IStakePendingTx) => {
    // Pendle redeem/unstake is recorded as Sell, but it should still trigger
    // the same earn portfolio refresh flow once the pending tx settles.
    return [EEarnLabels.Stake, EEarnLabels.Withdraw, EEarnLabels.Sell].includes(
      tx.stakingInfo.label,
    );
  }, []);

  const [borrowNetworkIds, setBorrowNetworkIds] = useState<string[]>([]);

  // Resolve the (earn ∪ borrow) network meta ONCE for both hook instances
  // below. Without this, EarnHome paid 6 BgTransport RPCs per dep change
  // (3 per instance: network-account map + account-meta batch + polling
  // intervals batch). The shared resolver collapses it to 3.
  const sharedPendingTxsMeta = useEarnPendingTxsSharedMeta({
    extraNetworkIds: borrowNetworkIds,
    positionNetworks: portfolioData.positionNetworks,
  });

  const refreshAfterPendingTxs = useCallback(
    () => refreshEarnData({ silent: true }),
    [refreshEarnData],
  );
  // Refresh once the pending transactions have cleared, after the same settle
  // delay the detail page uses. Fired at once, the refresh landed while the
  // node could still be a block behind and cached the pre-transaction balance
  // for the positions page (OK-63659).
  // Native Explore renders Earn next to Browser and Market inside one focused
  // route, so route focus alone would keep polling every Earn network while a
  // dapp page is on screen.
  const isPendingTxsActive = showContent !== false;
  useStakingPendingTxsByInfo({
    filter: pendingTxsFilter,
    networkIds: portfolioData.positionNetworks,
    positionAssets: portfolioData.positionAssets,
    precomputed: sharedPendingTxsMeta,
    onRefresh: refreshAfterPendingTxs,
    onRefreshDelayMs: STAKING_TX_SETTLE_DELAY_MS,
    isActive: isPendingTxsActive,
  });

  const borrowRefreshHandlerRef = useRef<(() => Promise<void>) | null>(null);

  const handleRegisterBorrowRefresh = useCallback(
    (handler: (() => Promise<void>) | null) => {
      borrowRefreshHandlerRef.current = handler;
    },
    [],
  );

  const handleBorrowNetworksChange = useCallback((nextNetworkIds: string[]) => {
    setBorrowNetworkIds((prev) => {
      if (
        prev.length === nextNetworkIds.length &&
        prev.every((id, index) => id === nextNetworkIds[index])
      ) {
        return prev;
      }
      return nextNetworkIds;
    });
  }, []);

  const handleBorrowPendingRefresh = useCallback(() => {
    void borrowRefreshHandlerRef.current?.();
  }, []);

  const borrowPendingTagMatcher = useCallback(
    (tag: string) => isBorrowTag(tag) || tag === EEarnLabels.Borrow,
    [],
  );

  useStakingPendingTxsByInfo({
    networkIds: borrowNetworkIds,
    tagMatcher: borrowPendingTagMatcher,
    onRefresh: handleBorrowPendingRefresh,
    onRefreshDelayMs: BORROW_PENDING_REFRESH_DELAY,
    precomputed: sharedPendingTxsMeta,
    isActive: isPendingTxsActive,
  });

  const navigation = useAppNavigation();

  const defaultTab = overrideDefaultTab || route.params?.tab;
  const defaultMode = platformEnv.isNative
    ? 'earn'
    : route.params?.mode || 'earn';
  const isEarnMode = defaultMode === 'earn';
  const isEarnContentActive =
    isEarnDataActive && showContent !== false && isEarnMode;
  const isAssetsTabActive = defaultTab === undefined || defaultTab === 'assets';
  const earnModeSwitchTypeRef = useRef<IEarnModeSwitchType>('default');
  const hasLoggedEarnModeSwitchRef = useRef(false);
  const defaultModeRef = useRef(defaultMode);
  defaultModeRef.current = defaultMode;
  const isPhoneHome = useEarnPhonePhase('home');
  const homeLayout = getEarnHomeLayout({
    isDesktopDesign: isEarnDesktopDesign,
    isPhoneHome,
  });
  // Read by the funnel effect without re-running it: a window resized across
  // 768 px must not log another mode switch
  const analyticsLayoutRef = useRef(
    getEarnAnalyticsLayout(isEarnDesktopDesign),
  );
  analyticsLayoutRef.current = getEarnAnalyticsLayout(isEarnDesktopDesign);
  const isAssetsTabActiveRef = useRef(isAssetsTabActive);
  isAssetsTabActiveRef.current = isAssetsTabActive;

  const handleModeChange = useCallback(
    (mode: 'earn' | 'borrow', switchType: IEarnModeSwitchType = 'tap') => {
      earnModeSwitchTypeRef.current = switchType;
      // Use setParams to update mode without navigation - prevents remount flash
      navigation.setParams({ mode, tab: route.params?.tab });
    },
    [navigation, route.params?.tab],
  );

  useEffect(() => {
    if (!showContent || !isEarnTabFocused) {
      return;
    }

    const switchType = hasLoggedEarnModeSwitchRef.current
      ? earnModeSwitchTypeRef.current
      : 'default';

    const shouldLogEnterEarn = shouldLogEnterEarnRef.current;
    shouldLogEnterEarnRef.current = false;
    if (shouldLogEnterEarn && defaultMode === 'earn') {
      defaultLogger.staking.page.enterEarn({
        layout: analyticsLayoutRef.current,
      });
    }
    hasLoggedEarnModeSwitchRef.current = true;
    defaultLogger.staking.page.earnModeSwitch({
      mode: defaultMode,
      switchType,
      layout: analyticsLayoutRef.current,
    });
    earnModeSwitchTypeRef.current = 'default';
  }, [defaultMode, isEarnTabFocused, showContent]);

  useEffect(() => {
    if (platformEnv.isNative) {
      return undefined;
    }

    const handleSwitchEarnMode = ({
      mode,
      switchType,
    }: {
      mode: 'earn' | 'borrow';
      switchType?: IEarnModeSwitchType;
    }) => {
      if (mode === 'borrow') {
        // The notification's Borrow button: the home's Loans tab, in front
        // of any page open over it (demo 11-10: the market's own page, where
        // it went, is retired)
        void EarnNavigation.popToEarnHome(navigation, { mode: 'borrow' });
        return;
      }
      if (mode !== defaultMode) {
        handleModeChange(mode, switchType ?? 'default');
      }
    };
    appEventBus.on(EAppEventBusNames.SwitchEarnMode, handleSwitchEarnMode);
    return () => {
      appEventBus.off(EAppEventBusNames.SwitchEarnMode, handleSwitchEarnMode);
    };
  }, [defaultMode, handleModeChange, navigation]);

  const earnFocusTabRoutes = useMemo(
    () =>
      platformEnv.isNative
        ? [ETabRoutes.Earn, ETabRoutes.Discovery]
        : [ETabRoutes.Earn],
    [],
  );

  const handleListenTabFocusState = useCallback(
    (isFocus: boolean, isHideByModal: boolean) => {
      const wasDataActive = wasDataActiveRef.current;
      const keepDataActiveWhileCovered =
        (isEarnDesktopDesign || platformEnv.isDesktop) && wasDataActive;
      const { isVisibleFocus, isDataActive } = getEarnFocusState({
        isFocus,
        isHideByModal,
        // The focus gates pause automatic reads under a modal. Keep the
        // selected tab's data dependencies stable so they don't restart on close.
        keepDataActiveWhileCovered,
      });
      const wasFocused = wasFocusedRef.current;
      const wasHiddenByModal = wasHiddenByModalRef.current;
      wasHiddenByModalRef.current = isFocus && isHideByModal;
      wasFocusedRef.current = isVisibleFocus;
      wasDataActiveRef.current = isDataActive;
      // Closing a modal restores focus, but is not a fresh Earn entry.
      if (isVisibleFocus && !wasFocused && !wasHiddenByModal) {
        shouldLogEnterEarnRef.current = true;
      }
      setIsEarnTabFocused(isVisibleFocus);
      setIsEarnDataActive(isDataActive);
      if (
        !isVisibleFocus ||
        (keepDataActiveWhileCovered && wasHiddenByModal) ||
        showContent === false ||
        defaultModeRef.current !== 'earn'
      ) {
        return;
      }

      void refetchFAQ();

      if (!isAssetsTabActiveRef.current) {
        return;
      }

      void prefetchEarnAvailableAssets();
      if (isEarnDesktopDesignPlatform()) return;

      const simpleKey = `availableAssets-${EAvailableAssetsTypeEnum.SimpleEarn}`;
      const fixedKey = `availableAssets-${EAvailableAssetsTypeEnum.FixedRate}`;
      const stakingKey = `availableAssets-${EAvailableAssetsTypeEnum.Staking}`;

      const keys = [simpleKey, fixedKey, stakingKey];

      const hasIncompleteData = keys.some((key) =>
        actions.current.isDataIncomplete(key),
      );

      if (hasIncompleteData) {
        keys.forEach((key) => {
          actions.current.setLoadingState(key, false);
        });
        actions.current.triggerRefresh();
      }
    },
    [
      actions,
      isEarnDesktopDesign,
      prefetchEarnAvailableAssets,
      refetchFAQ,
      showContent,
    ],
  );

  useListenTabFocusState(earnFocusTabRoutes, handleListenTabFocusState);

  // Compensating swipe for hosts with no outer pager. Gating happens at the
  // call site, not here — see the prop below.
  const handleHeaderHorizontalSwipe = useCallback(
    (direction: 'left' | 'right') => {
      if (direction === 'left') {
        appEventBus.emit(EAppEventBusNames.SwitchDiscoveryTabInNative, {
          tab: ETranslations.global_browser,
          switchType: 'swipe',
        });
      }
    },
    [],
  );

  const handleOpenBorrowHome = useCallback(() => {
    BorrowNavigation.pushToBorrowHome(navigation);
  }, [navigation]);

  const earnRequestAt = useEarnHomeSelectionRequest(route);

  // The desktop home has no Borrow pane or Positions tab: links that asked
  // for them (notifications, the detail page's way back) open the Loans tab
  // (demo 11-10: the market's own page is retired on web) and My portfolio.
  const [loansRequestAt, setLoansRequestAt] = useState<number>();
  const requestedMode = route.params?.mode;
  const requestedTab = route.params?.tab;
  // A token's breadcrumb asks for its row
  const requestedOpenSymbol = route.params?.openSymbol;
  const requestedOpenAt = parseEarnHomeRequestAt(route.params?.openAt);
  const desktopOpenRequest = useMemo(
    () =>
      requestedOpenSymbol && requestedOpenAt
        ? { symbol: requestedOpenSymbol, at: requestedOpenAt }
        : undefined,
    [requestedOpenAt, requestedOpenSymbol],
  );
  // The Earn window's Compare all asks for the kind's list (D130)
  const requestedOpenCategory = route.params?.openCategory;
  const desktopCategoryRequest = useMemo(
    () =>
      getEarnHomeCategoryRequest({
        openCategory: requestedOpenCategory,
        openAt: requestedOpenAt,
      }),
    [requestedOpenAt, requestedOpenCategory],
  );
  // A deposit's done view asks My portfolio to scroll to its protocol
  const requestedFocusProtocolsParam = route.params?.focusProtocols;
  const requestedFocusProtocols = useMemo(
    () => parseEarnHomeFocusProtocols(requestedFocusProtocolsParam),
    [requestedFocusProtocolsParam],
  );
  useEffect(() => {
    if (!isEarnDesktopDesignPlatform()) {
      return;
    }
    if (requestedMode === 'borrow') {
      navigation.setParams({ mode: 'earn', tab: undefined });
      setLoansRequestAt(Date.now());
      return;
    }
    if (requestedTab === 'portfolio') {
      navigation.setParams({
        mode: 'earn',
        tab: undefined,
        focusProtocols: undefined,
      });
      EarnNavigation.pushToEarnPositions(navigation, {
        focusProtocols: requestedFocusProtocols,
      });
    }
  }, [navigation, requestedFocusProtocols, requestedMode, requestedTab]);
  // The extension popup hands a token's Earn window to the expand tab: it
  // opens here over the home, once per request. Only the extension reads it:
  // elsewhere the address is anyone's to write
  const handledOffersRequestAtRef = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!platformEnv.isExtension) {
      return;
    }
    const request = getEarnHomeOffersRequest(
      route.params,
      handledOffersRequestAtRef.current,
    );
    if (!request) {
      return;
    }
    handledOffersRequestAtRef.current = request.at;
    navigation.setParams(EARN_HOME_OFFERS_REQUEST_CLEARED_PARAMS);
    EarnNavigation.pushToEarnOffersDeposit(navigation, {
      symbol: request.symbol,
      networkId: request.networkId,
      logoURI: request.logoURI,
      allNetworks: request.allNetworks,
      offerKey: request.offerKey,
      ...(request.payUsdc ? { payKey: USD_AI_USDC_PAY_KEY } : {}),
      utm: request.utm,
      guide: request.guide,
    });
  }, [navigation, route.params]);

  // The guide's way to its deposit names the protocol to scroll to; the
  // home's own presses hand in their press event, which names none
  const handleOpenPortfolio = useCallback(
    (options?: { focusProtocols?: string[] }) => {
      EarnNavigation.pushToEarnPositions(navigation, {
        focusProtocols: parseEarnHomeFocusProtocols(options?.focusProtocols),
      });
    },
    [navigation],
  );

  // Home-top shortcut entries (OK-58562)
  const handleOpenTokens = useCallback(() => {
    EarnNavigation.pushToEarnTokens(navigation);
  }, [navigation]);

  const handleOpenAllProtocols = useCallback(() => {
    EarnNavigation.pushToEarnAllProtocols(navigation);
  }, [navigation]);

  // const [tabPageHeight, setTabPageHeight] = useState(
  //   platformEnv.isNativeIOS ? 143 : 92,
  // );
  // const handleTabPageLayout = useCallback((e: LayoutChangeEvent) => {
  //   const height = e.nativeEvent.layout.height - 20;
  //   setTabPageHeight(height);
  // }, []);

  if (blockResult?.blockData) {
    return (
      <EarnBlockedOverview
        showHeader={showHeader}
        showContent={showContent}
        refresh={refreshBlockResult}
        refreshing={!!isFetchingBlockResult}
        illustration="Universal"
        title={blockResult.blockData.title.text}
        description={blockResult.blockData.description.text}
      />
    );
  }

  // Web, desktop and the extension get the desktop home at every width; it
  // lays itself out in one column below 768px. The native apps keep theirs.
  if (platformEnv.isNative) {
    // OK-60606: withholding the handler is what matters, not making it a
    // no-op. HeaderScrollGestureWrapper only builds its horizontal pan when a
    // handler exists, and that pan is Race'd rather than Simultaneous with the
    // native gesture (simultaneousWithNativeGesture defaults to false) and
    // cancels child touches — so it claims the drag and blocks the pager
    // underneath. With a handler present but inert, the header swallowed
    // swipes in both directions; with it absent, horizontal drags fall through
    // to OuterTabPagerView, which already reaches Market and Browser on its
    // own. Hosts without an outer pager still get the compensating switch.
    const headerHorizontalSwipe = useSwipePager
      ? undefined
      : handleHeaderHorizontalSwipe;
    const isContentShown = (isVisible ?? showContent) !== false;
    const keepHiddenLayout = Boolean(platformEnv.isNativeIOS && useSwipePager);
    return (
      <YStack flex={1}>
        {homeLayout === 'phone' ? (
          <EarnPhoneHomeHost
            portfolioData={portfolioData}
            displayTotalFiatValue={displayTotalFiatValue}
            displayEarnings24h={displayEarnings24h}
            bannerList={earnPageBannerList}
            isBannerLoading={earnPageBannerState.status === 'loading'}
            faqList={faqList || []}
            isFaqLoading={isFaqLoading}
            isActive={isEarnContentActive}
            bannerAutoPlayEnabled={bannerAutoPlayEnabled}
            showContent={isContentShown}
            keepHiddenLayout={keepHiddenLayout}
            isPullRefreshing={isManualRefreshing}
            onRefresh={refreshEarnData}
            onRetryCatalog={handleRetryEarnCatalog}
            onOpenPortfolio={handleOpenPortfolio}
            onOpenLoans={handleOpenBorrowHome}
            onHeaderHorizontalSwipe={headerHorizontalSwipe}
            onRegisterRefresh={handleRegisterDesktopRefresh}
            onRegisterBorrowRefresh={handleRegisterBorrowRefresh}
            onBorrowNetworksChange={handleBorrowNetworksChange}
          />
        ) : (
          <EarnMobileHomeContent
            bannerList={earnPageBannerList}
            isBannerLoading={earnPageBannerState.status === 'loading'}
            faqList={faqList || []}
            isFaqLoading={isFaqLoading}
            isActive={isEarnContentActive}
            bannerAutoPlayEnabled={bannerAutoPlayEnabled}
            showContent={isContentShown}
            keepHiddenLayout={keepHiddenLayout}
            isRefreshing={isOverviewRefreshing}
            isPullRefreshing={isManualRefreshing}
            displayTotalFiatValue={displayTotalFiatValue}
            displayEarnings24h={displayEarnings24h}
            onRefresh={refreshEarnData}
            onOpenBorrow={handleOpenBorrowHome}
            onOpenPortfolio={handleOpenPortfolio}
            onOpenTokens={handleOpenTokens}
            onOpenProtocols={handleOpenAllProtocols}
            onHeaderHorizontalSwipe={headerHorizontalSwipe}
          />
        )}

        {showHeader && showContent && (useSwipePager || media.md) ? (
          <YStack
            position="absolute"
            top={-20}
            left={0}
            bg="$bgApp"
            pt="$5"
            width="100%"
          >
            <TabPageHeader
              sceneName={EAccountSelectorSceneName.home}
              tabRoute={ETabRoutes.Earn}
            />
          </YStack>
        ) : null}
      </YStack>
    );
  }

  return (
    <LazyPageContainer>
      <EarnPageContainer
        showTabPageHeader
        sceneName={EAccountSelectorSceneName.home}
        tabRoute={ETabRoutes.Earn}
        // The phone design's home is a list that owns its scrolling
        bodyListMode={homeLayout === 'phone'}
        contentContainerStyle={{
          py: 0,
        }}
        refreshControl={
          <RefreshControl
            refreshing={isManualRefreshing}
            onRefresh={refreshEarnData}
          />
        }
      >
        <EarnDesktopHome
          portfolioData={portfolioData}
          displayTotalFiatValue={displayTotalFiatValue}
          displayEarnings24h={displayEarnings24h}
          bannerList={earnPageBannerList}
          isBannerLoading={earnPageBannerState.status === 'loading'}
          faqList={faqList || []}
          isFaqLoading={isFaqLoading}
          isActive={isEarnContentActive}
          isRefreshing={isOverviewRefreshing}
          onOpenPortfolio={handleOpenPortfolio}
          onRefresh={handleDesktopRefresh}
          onRegisterRefresh={handleRegisterDesktopRefresh}
          onRegisterBorrowRefresh={handleRegisterBorrowRefresh}
          onBorrowNetworksChange={handleBorrowNetworksChange}
          openRequest={desktopOpenRequest}
          openCategoryRequest={desktopCategoryRequest}
          earnRequestAt={earnRequestAt}
          loansRequestAt={loansRequestAt}
        />
      </EarnPageContainer>
    </LazyPageContainer>
  );
}

export function EarnHomeWithProvider({
  showHeader = true,
  showContent = true,
  isVisible,
  bannerAutoPlayEnabled = true,
  defaultTab,
  tabsRef,
  useSwipePager,
}: {
  showHeader?: boolean;
  showContent?: boolean;
  isVisible?: boolean;
  bannerAutoPlayEnabled?: boolean;
  defaultTab?: 'assets' | 'portfolio' | 'faqs';
  tabsRef?: React.RefObject<ITabContainerRef | null>;
  useSwipePager?: boolean;
}) {
  return (
    <AccountSelectorProviderMirror
      config={{
        sceneName: EAccountSelectorSceneName.home,
        sceneUrl: '',
      }}
      enabledNum={[0]}
    >
      <EarnProviderMirror storeName={EJotaiContextStoreNames.earn}>
        <BasicEarnHome
          showHeader={showHeader}
          showContent={showContent}
          isVisible={isVisible}
          bannerAutoPlayEnabled={bannerAutoPlayEnabled}
          overrideDefaultTab={defaultTab}
          tabsRef={tabsRef}
          useSwipePager={useSwipePager}
        />
      </EarnProviderMirror>
    </AccountSelectorProviderMirror>
  );
}

export default function EarnHome() {
  return platformEnv.isNative ? null : <EarnHomeWithProvider />;
}
