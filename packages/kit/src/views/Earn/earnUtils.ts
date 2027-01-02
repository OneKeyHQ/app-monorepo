import { type NavigationState, StackActions } from '@react-navigation/native';

import { rootNavigationRef, switchTab } from '@onekeyhq/components';
import { devSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type { IEarnPhonePhaseName } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { jotaiDefaultStore } from '@onekeyhq/kit-bg/src/states/jotai/utils/jotaiDefaultStore';
import {
  WEB_APP_URL,
  WEB_APP_URL_DEV,
} from '@onekeyhq/shared/src/config/appConfig';
import { appEventBus } from '@onekeyhq/shared/src/eventBus/appEventBus';
import { EAppEventBusNames } from '@onekeyhq/shared/src/eventBus/appEventBusNames';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EModalRoutes,
  EModalStakingRoutes,
  ERootRoutes,
  ETabDiscoveryRoutes,
  ETabEarnRoutes,
  ETabRoutes,
  type IEarnWindowScope,
  type IModalStakingParamList,
  type ITabEarnParamList,
} from '@onekeyhq/shared/src/routes';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import type { IEarnAssetClass } from '@onekeyhq/shared/types/earn/earnAssetSelect';
import type {
  IEarnUtmParams,
  IStakeProtocolListItem,
} from '@onekeyhq/shared/types/staking';

import {
  requestEarnHomeCategory,
  requestEarnHomeLoansTab,
} from './components/phoneHome/earnHomeRequestStore';
import {
  isEarnPhonePhaseInEffect,
  useIsEarnPhoneSheet,
} from './earnPhoneRollout';
import {
  isEarnDesktopDesignPlatform,
  isEarnWideDesktopDesign,
  useIsEarnDesktopDesign,
} from './hooks/useEarnLayout';
import {
  type IEarnExpandTabTarget,
  openExtensionEarnInExpandTab,
  shouldHandEarnPagesToExpandTab,
  shouldHandEarnWindowsToExpandTab,
} from './openExtensionEarnHomeInExpandTab';
import { getEarnTokenEntry } from './utils/availableAssetsUtils';
import { shouldResetEarnRouteStackBeforePush } from './utils/earnNavigationPolicy';
import {
  getNetworkIdByShareName,
  getShareNameByNetworkId,
  getShareNetworkParam,
} from './utils/earnShareNetworkUtils';
import { USD_AI_USDC_PAY_KEY } from './utils/usdAiOtherStrategy';

import type { IAppNavigation } from '../../hooks/useAppNavigation';

export { parseFormattedLiquidityValue } from './utils/availableAssetsUtils';

type IEarnHomeParams = NonNullable<ITabEarnParamList[ETabEarnRoutes.EarnHome]>;
type IEarnHomeTab = NonNullable<IEarnHomeParams['tab']>;

const DEFAULT_EARN_HOME_TAB: IEarnHomeTab = 'assets';
const EARN_HOME_TABS = new Set<IEarnHomeTab>(['assets', 'portfolio', 'faqs']);

function getEarnTargetTab() {
  return platformEnv.isNative ? ETabRoutes.Discovery : ETabRoutes.Earn;
}

function findTargetStack(
  state?: NavigationState,
  targetTab = getEarnTargetTab(),
) {
  if (!state) return undefined;

  const mainRoute = state.routes.find((item) => item.name === ERootRoutes.Main);
  const mainState = (mainRoute as { state?: NavigationState })?.state;
  if (!mainState) return undefined;

  const tabRoute = mainState.routes.find((item) => item.name === targetTab);
  if (!tabRoute) return undefined;

  const tabState = (tabRoute as { state?: NavigationState })?.state;
  const targetKey = tabState?.key ?? tabRoute.key;
  const topRoute = tabState?.routes?.[tabState.index ?? 0];
  const firstRoute = tabState?.routes?.[0];

  return { targetKey, tabState, topRoute, firstRoute };
}

function dispatchToTargetStack({
  action,
  rootNavigation,
  targetKey,
}: {
  action:
    | ReturnType<typeof StackActions.push>
    | ReturnType<typeof StackActions.replace>
    | ReturnType<typeof StackActions.popToTop>
    | ReturnType<typeof StackActions.popTo>;
  rootNavigation: typeof rootNavigationRef.current;
  targetKey: string;
}) {
  if (!rootNavigation) {
    return;
  }

  // @ts-expect-error target is added at runtime for navigator selection
  action.target = targetKey;
  rootNavigation.dispatch(action);
}

function isEarnHomeTab(tab: unknown): tab is IEarnHomeTab {
  return typeof tab === 'string' && EARN_HOME_TABS.has(tab as IEarnHomeTab);
}

function persistNativeEarnHomeTab(tab: IEarnHomeTab) {
  const rootNavigation = rootNavigationRef.current;
  const discoveryHomeParams = {
    defaultTab: ETranslations.global_earn,
    earnTab: tab,
  };
  const targetStack = rootNavigation
    ? findTargetStack(rootNavigation.getRootState?.(), ETabRoutes.Discovery)
    : undefined;
  const targetKey = targetStack?.targetKey;

  if (rootNavigation && targetKey) {
    dispatchToTargetStack({
      action: StackActions.popTo(
        ETabDiscoveryRoutes.TabDiscovery,
        discoveryHomeParams,
      ),
      rootNavigation,
      targetKey,
    });
    return;
  }

  rootNavigation?.navigate(ERootRoutes.Main, {
    screen: ETabRoutes.Discovery,
    params: {
      screen: ETabDiscoveryRoutes.TabDiscovery,
      params: discoveryHomeParams,
    },
  });
}

// What the expand tab opens for an Earn tab page asked for where the
// extension hands pages off: the vault or reserve page by its share path, the
// home for the rest (My portfolio on its tab, Loans on its own, a list on its
// token's row). My portfolio keeps the protocols it scrolls to; other focus
// and draft params stay behind.
export function getEarnExpandTabTargetForRoute(
  route: ETabEarnRoutes,
  params?: unknown,
): IEarnExpandTabTarget {
  switch (route) {
    case ETabEarnRoutes.EarnHome: {
      const homeParams = params as ITabEarnParamList[ETabEarnRoutes.EarnHome];
      return {
        kind: 'home',
        mode: homeParams?.mode,
        tab: homeParams?.tab,
        openSymbol: homeParams?.openSymbol,
        openCategory: homeParams?.openCategory,
        focusProtocols: homeParams?.focusProtocols,
      };
    }
    case ETabEarnRoutes.EarnPositions: {
      const positionsParams = params as
        | ITabEarnParamList[ETabEarnRoutes.EarnPositions]
        | undefined;
      return {
        kind: 'home',
        tab: 'portfolio',
        focusProtocols: positionsParams?.focusProtocols,
      };
    }
    case ETabEarnRoutes.BorrowHome:
    case ETabEarnRoutes.EarnLoans:
      return { kind: 'home', mode: 'borrow' };
    case ETabEarnRoutes.EarnProtocolDetails: {
      const vaultParams = params as
        | ITabEarnParamList[ETabEarnRoutes.EarnProtocolDetails]
        | undefined;
      if (
        vaultParams?.networkId &&
        vaultParams.symbol &&
        vaultParams.provider
      ) {
        return {
          kind: 'vault',
          networkId: vaultParams.networkId,
          symbol: vaultParams.symbol,
          provider: vaultParams.provider,
          vault: vaultParams.vault,
          ...(vaultParams.payKey === USD_AI_USDC_PAY_KEY
            ? { payUsdc: true }
            : {}),
        };
      }
      break;
    }
    case ETabEarnRoutes.EarnProtocolDetailsShare: {
      const shareParams = params as
        | ITabEarnParamList[ETabEarnRoutes.EarnProtocolDetailsShare]
        | undefined;
      const networkId = shareParams?.network
        ? getNetworkIdByShareName(shareParams.network)
        : undefined;
      if (networkId && shareParams?.symbol && shareParams.provider) {
        return {
          kind: 'vault',
          networkId,
          symbol: shareParams.symbol,
          provider: shareParams.provider,
          vault: shareParams.vault,
        };
      }
      break;
    }
    case ETabEarnRoutes.EarnLendingDetails:
    case ETabEarnRoutes.BorrowReserveDetails:
    case ETabEarnRoutes.BorrowReserveDetailsShare: {
      const reserveParams = params as
        | ITabEarnParamList[ETabEarnRoutes.BorrowReserveDetailsShare]
        | undefined;
      if (
        reserveParams?.networkId &&
        reserveParams.symbol &&
        reserveParams.provider &&
        reserveParams.marketAddress &&
        reserveParams.reserveAddress
      ) {
        return {
          kind: 'reserve',
          networkId: reserveParams.networkId,
          symbol: reserveParams.symbol,
          provider: reserveParams.provider,
          marketAddress: reserveParams.marketAddress,
          reserveAddress: reserveParams.reserveAddress,
          logoURI: reserveParams.logoURI,
        };
      }
      break;
    }
    default: {
      const symbol = (params as { symbol?: unknown } | undefined)?.symbol;
      return {
        kind: 'home',
        openSymbol: typeof symbol === 'string' && symbol ? symbol : undefined,
      };
    }
  }
  return { kind: 'home' };
}

function readDevEarnPhonePhaseOverrides():
  | Partial<Record<IEarnPhonePhaseName, boolean>>
  | undefined {
  if (
    typeof jotaiDefaultStore?.get !== 'function' ||
    typeof devSettingsPersistAtom?.atom !== 'function'
  ) {
    return undefined;
  }
  const devSettings = jotaiDefaultStore.get(devSettingsPersistAtom.atom());
  return devSettings?.enabled
    ? devSettings.settings?.earnPhonePhases
    : undefined;
}

export function isEarnOffersPanelEligible({
  isDesktopDesign,
  isEarnPhoneSheet,
  handToExpandTab = shouldHandEarnWindowsToExpandTab(),
}: {
  isDesktopDesign: boolean;
  isEarnPhoneSheet: boolean;
  handToExpandTab?: boolean;
}): boolean {
  return handToExpandTab || isDesktopDesign || isEarnPhoneSheet;
}

export function useCanOpenEarnOffersPanel(): boolean {
  const isEarnDesktopDesign = useIsEarnDesktopDesign();
  const isEarnPhoneSheet = useIsEarnPhoneSheet();
  return isEarnOffersPanelEligible({
    isDesktopDesign: isEarnDesktopDesign,
    isEarnPhoneSheet,
  });
}

export function canOpenEarnOffersPanel(
  phaseOverride?: Partial<Record<IEarnPhonePhaseName, boolean>>,
): boolean {
  const effectiveOverride = phaseOverride ?? readDevEarnPhonePhaseOverrides();
  return isEarnOffersPanelEligible({
    isDesktopDesign: isEarnWideDesktopDesign(),
    isEarnPhoneSheet: isEarnPhonePhaseInEffect('earnSheet', effectiveOverride),
  });
}

export const EarnNetworkUtils = {
  // convert network name to network id
  getNetworkIdByName: getNetworkIdByShareName,

  // convert network id to network name
  getNetworkNameById: getShareNameByNetworkId,

  // generate share link network param
  getShareNetworkParam,
};

export async function safePushToEarnRoute(
  navigation: IAppNavigation,
  route: ETabEarnRoutes,
  params?: any,
) {
  if (shouldHandEarnPagesToExpandTab()) {
    await openExtensionEarnInExpandTab(
      getEarnExpandTabTargetForRoute(route, params),
    );
    return;
  }

  const shouldSwitchToEarnMode =
    route === ETabEarnRoutes.EarnHome ||
    route === ETabEarnRoutes.EarnPositions ||
    route === ETabEarnRoutes.EarnTokens ||
    route === ETabEarnRoutes.EarnFixedRateTokens ||
    route === ETabEarnRoutes.EarnAllProtocols ||
    route === ETabEarnRoutes.EarnProtocolTokens ||
    route === ETabEarnRoutes.EarnProtocols ||
    route === ETabEarnRoutes.EarnProtocolDetails ||
    route === ETabEarnRoutes.EarnProtocolDetailsShare ||
    route === ETabEarnRoutes.EarnLendingDetails;
  if (shouldSwitchToEarnMode) {
    appEventBus.emit(EAppEventBusNames.SwitchEarnMode, { mode: 'earn' });
  }

  const targetTab = getEarnTargetTab();

  const rootNavigation = rootNavigationRef.current;

  if (platformEnv.isNative) {
    void timerUtils.wait(150).then(() => {
      appEventBus.emit(EAppEventBusNames.SwitchDiscoveryTabInNative, {
        tab: ETranslations.global_earn,
      });
    });

    // EarnHome is not registered in the Discovery tab's stack navigator on
    // native, so navigating to it would fail. Switching to the Earn sub-tab
    // via the event above is sufficient to show the Earn home view.
    if (route === ETabEarnRoutes.EarnHome) {
      const targetEarnTab = isEarnHomeTab(params?.tab) ? params.tab : undefined;
      if (targetEarnTab) {
        persistNativeEarnHomeTab(targetEarnTab);
      }
      navigation.switchTab(targetTab);
      if (targetEarnTab) {
        await timerUtils.wait(150);
        appEventBus.emit(EAppEventBusNames.SwitchEarnTab, {
          tab: targetEarnTab,
        });
      }
      return;
    }

    // Pre-query the Discovery tab's stack state. All tab states are available
    // since lazy: false, so this works before any tab switch.
    const preQueryState = rootNavigation
      ? findTargetStack(rootNavigation.getRootState?.(), targetTab)
      : undefined;
    const targetKey = preQueryState?.targetKey;

    if (rootNavigation && targetKey) {
      // Push the route onto the Discovery stack BEFORE switching tabs.
      // StackActions.push with target dispatches directly to the child stack
      // navigator without updating the tab navigator's selectedPage. By
      // pushing first and switching tab after, the two state changes are
      // separated: the push updates only the Discovery stack, then switchTab
      // updates only the tab selection. This avoids the iOS Release issue
      // where simultaneous selectedPage + children changes caused the native
      // tab bar to drop the selectedPage update.
      const { topRoute, tabState } = preQueryState;

      // Preserve valid parent-child paths so Back returns to the immediate
      // source page, while resetting sibling transitions to keep the native
      // stack bounded and retain the OK-51746 freeze protection.
      if (
        tabState &&
        shouldResetEarnRouteStackBeforePush({
          routeCount: tabState.routes.length,
          currentRoute: topRoute?.name,
          targetRoute: route,
        })
      ) {
        dispatchToTargetStack({
          action: StackActions.popToTop(),
          rootNavigation,
          targetKey,
        });
      }

      if (topRoute?.name === route) {
        dispatchToTargetStack({
          action: StackActions.replace(route, params),
          rootNavigation,
          targetKey,
        });
      } else {
        dispatchToTargetStack({
          action: StackActions.push(route, params),
          rootNavigation,
          targetKey,
        });
      }
      navigation.switchTab(targetTab);
    } else {
      navigation.switchTab(targetTab);
      (rootNavigation ?? navigation).navigate(ERootRoutes.Main, {
        screen: targetTab,
        params: {
          screen: route,
          params,
        },
      });
    }
    return;
  }

  navigation.switchTab(targetTab);

  await timerUtils.wait(0);

  if (!rootNavigation) {
    navigation.navigate(ERootRoutes.Main, {
      screen: targetTab,
      params: {
        screen: route,
        params,
      },
    });
    return;
  }

  const targetStack = findTargetStack(
    rootNavigation.getRootState?.(),
    targetTab,
  );
  const targetKey = targetStack?.targetKey;
  const topRoute = targetStack?.topRoute;

  if (targetKey) {
    // Preserve valid parent-child paths while preventing sibling route
    // accumulation (OK-51746).
    if (
      targetStack?.tabState &&
      shouldResetEarnRouteStackBeforePush({
        routeCount: targetStack.tabState.routes.length,
        currentRoute: topRoute?.name,
        targetRoute: route,
      })
    ) {
      dispatchToTargetStack({
        action: StackActions.popToTop(),
        rootNavigation,
        targetKey,
      });
      // Re-query stack state after popToTop — the old topRoute is stale
      const updatedStack = findTargetStack(
        rootNavigation.getRootState?.(),
        targetTab,
      );
      const updatedTopRoute = updatedStack?.topRoute;
      if (updatedTopRoute?.name === route) {
        dispatchToTargetStack({
          action: StackActions.replace(route, params),
          rootNavigation,
          targetKey,
        });
        return;
      }
    }

    if (topRoute?.name === route) {
      dispatchToTargetStack({
        action: StackActions.replace(route, params),
        rootNavigation,
        targetKey,
      });
      return;
    }

    dispatchToTargetStack({
      action: StackActions.push(route, params),
      rootNavigation,
      targetKey,
    });
  } else {
    // Fallback: navigate as before (may reuse route)
    rootNavigation.navigate(ERootRoutes.Main, {
      screen: targetTab,
      params: {
        screen: route,
        params,
      },
    });
  }
}

export const EarnNavigation = {
  pushToEarnPositions(
    navigation: IAppNavigation,
    params?: {
      // The protocols whose cards the page scrolls to
      focusProtocols?: string[];
      // The tab it opens on
      focusTab?: 'rewards';
      // The lending market whose card the page scrolls to
      focusMarket?: string;
      returnScope?: IEarnWindowScope;
    },
  ) {
    void safePushToEarnRoute(
      navigation,
      ETabEarnRoutes.EarnPositions,
      params?.focusProtocols?.length ||
        params?.focusTab ||
        params?.focusMarket ||
        params?.returnScope
        ? {
            focusProtocols: params.focusProtocols,
            focusTab: params.focusTab,
            focusMarket: params.focusMarket,
            returnScope: params.returnScope,
            focusAt: Date.now(),
          }
        : undefined,
    );
  },

  // navigate from deep link (compatible with old format)
  async pushDetailPageFromDeeplink(
    navigation: IAppNavigation,
    {
      networkId,
      symbol,
      provider,
      vault,
    }: {
      networkId: string;
      symbol: string;
      provider: string;
      vault?: string;
    },
  ) {
    await safePushToEarnRoute(navigation, ETabEarnRoutes.EarnProtocolDetails, {
      networkId,
      symbol,
      provider,
      vault,
    });
  },

  /**
   * @deprecated
   * @description: Will be removed
   */
  generateShareLink({
    networkId,
    symbol,
    provider,
    vault,
    isDevMode = false,
  }: {
    networkId: string;
    symbol: string;
    provider: string;
    vault?: string;
    isDevMode?: boolean;
  }): string {
    let origin = WEB_APP_URL;
    if (platformEnv.isWeb) {
      origin = globalThis.location.origin;
    }
    if (!platformEnv.isWeb && isDevMode) {
      origin = WEB_APP_URL_DEV;
    }

    const networkName = EarnNetworkUtils.getShareNetworkParam(networkId);
    const baseUrl = `/defi/${networkName}/${symbol.toLowerCase()}/${provider.toLowerCase()}`;
    const queryParams = new URLSearchParams();

    if (vault) {
      queryParams.append('vault', vault);
    }

    const queryString = queryParams.toString();
    return queryString
      ? `${origin}${baseUrl}?${queryString}`
      : `${origin}${baseUrl}`;
  },

  // generate earn share link (for EarnProtocolDetails page)
  generateEarnShareLink({
    networkId,
    symbol,
    provider,
    vault,
    isDevMode = false,
  }: {
    networkId: string;
    symbol: string;
    provider: string;
    vault?: string;
    isDevMode?: boolean;
  }): string {
    let origin = WEB_APP_URL;
    if (platformEnv.isWeb) {
      origin = globalThis.location.origin;
    }
    if (!platformEnv.isWeb && isDevMode) {
      origin = WEB_APP_URL_DEV;
    }

    const networkName = EarnNetworkUtils.getShareNetworkParam(networkId);
    // Keep original symbol casing for unknown tokens (e.g. Pendle PT-sUSDe-29MAY2025);
    // normalizeToEarnSymbol handles known symbols on parse regardless of casing.
    const baseUrl = `/earn/${networkName}/${symbol}/${provider.toLowerCase()}`;
    const queryParams = new URLSearchParams();

    if (vault) {
      queryParams.append('vault', vault);
    }

    const queryString = queryParams.toString();
    return queryString
      ? `${origin}${baseUrl}?${queryString}`
      : `${origin}${baseUrl}`;
  },

  async popToEarnHome(
    navigation: IAppNavigation,
    params?: {
      tab?: IEarnHomeTab;
      mode?: 'earn' | 'borrow';
      // The token whose row opens on the desktop home
      openSymbol?: string;
      // The kind whose list opens on the desktop home (D130)
      openCategory?: IEarnAssetClass;
      // With the portfolio tab: the protocols My portfolio scrolls to
      focusProtocols?: string[];
    },
  ) {
    const targetEarnTab = params?.tab ?? DEFAULT_EARN_HOME_TAB;
    const earnHomeParams: IEarnHomeParams = {
      mode: params?.mode ?? 'earn',
      tab: targetEarnTab,
      ...(params?.openSymbol ? { openSymbol: params.openSymbol } : null),
      ...(params?.openCategory ? { openCategory: params.openCategory } : null),
      ...(params?.openSymbol || params?.openCategory
        ? { openAt: Date.now() }
        : null),
      ...(params?.focusProtocols?.length
        ? { focusProtocols: params.focusProtocols }
        : null),
    };

    if (platformEnv.isNative) {
      // The way back to the home carries no params here: the phone home
      // reads what it should open from the store and answers it once
      if (params?.openCategory) {
        requestEarnHomeCategory(params.openCategory);
      }
      if (params?.mode === 'borrow') {
        requestEarnHomeLoansTab();
      }
      await navigation.popToMainRoute();
      switchTab(ETabRoutes.Discovery);
      appEventBus.emit(EAppEventBusNames.SwitchDiscoveryTabInNative, {
        tab: ETranslations.global_earn,
      });
      navigation.popToTop();
      persistNativeEarnHomeTab(targetEarnTab);
      appEventBus.emit(EAppEventBusNames.SwitchEarnMode, { mode: 'earn' });
      // Delay SwitchEarnTab to allow EarnMainTabs to mount and register
      // its listener after popToMainRoute triggers a re-render. Since we
      // already awaited popToMainRoute above, we are no longer in the
      // synchronous touch event context, so timers will flush normally.
      await timerUtils.wait(150);
      appEventBus.emit(EAppEventBusNames.SwitchEarnTab, {
        tab: targetEarnTab,
      });
      return;
    }

    if (shouldHandEarnPagesToExpandTab()) {
      await openExtensionEarnInExpandTab({
        kind: 'home',
        mode: params?.mode,
        tab: params?.tab,
        openSymbol: params?.openSymbol,
        openCategory: params?.openCategory,
        focusProtocols: params?.focusProtocols,
      });
      return;
    }

    switchTab(ETabRoutes.Earn);

    await timerUtils.wait(0);

    const rootNavigation = rootNavigationRef.current;
    const targetStack = rootNavigation
      ? findTargetStack(rootNavigation.getRootState?.(), ETabRoutes.Earn)
      : undefined;
    const targetKey = targetStack?.targetKey;

    if (rootNavigation && targetKey) {
      dispatchToTargetStack({
        action: StackActions.popTo(ETabEarnRoutes.EarnHome, earnHomeParams),
        rootNavigation,
        targetKey,
      });
    } else {
      navigation.navigate(ERootRoutes.Main, {
        screen: ETabRoutes.Earn,
        params: {
          screen: ETabEarnRoutes.EarnHome,
          params: earnHomeParams,
        },
      });
    }
    await timerUtils.wait(0);
  },

  pushToEarnProtocols(
    navigation: IAppNavigation,
    params: {
      symbol: string;
      filterNetworkId?: string;
      logoURI?: string;
      defaultCategory?: 'simpleEarn' | 'fixedRate';
    },
  ) {
    void safePushToEarnRoute(navigation, ETabEarnRoutes.EarnProtocols, params);
  },

  // The deposit modal for a token on one network, choosing among its offers
  // there (desktop demo, 10-22), or on every network (a home holding, by
  // token since 11-05)
  pushToEarnOffersDeposit(
    navigation: IAppNavigation,
    params: {
      symbol: string;
      // The network it opens on: with allNetworks, the starting offer's
      networkId: string;
      logoURI?: string;
      assetId?: string;
      depositRoute?: string;
      // The offer to start on; the best rate otherwise
      offerKey?: string;
      // Initial Pay-with token key (e.g. Arbitrum USDC from Other strategy entry)
      payKey?: string;
      // An amount of the token to start on (what a withdrawal took out)
      amount?: string;
      // That offer alone, with none to switch to
      offerOnly?: boolean;
      // More than one offer: the modal opens wide, the offers beside the form
      wide?: boolean;
      // Every token of the kind on the network, the symbol's among them
      assetClass?: IEarnAssetClass;
      // The token's offers on every network, not the one network's alone
      allNetworks?: boolean;
      // The Earn guide opens it: its step cards show in it (GUIDE-01)
      guide?: boolean;
      // Pushed in the caller's modal sheet, its Back returning there (P501),
      // in place of a modal of its own
      inSheet?: boolean;
      // A deposit went out (VAULT-07 step 2): the caller refreshes what it
      // shows, as a position modal's own success does
      onSuccess?: () => void;
      // The caller is offerKey's vault page (P489): Details on that offer
      // goes back to it instead of pushing it again
      fromVaultPage?: boolean;
      // The campaign link's attribution, which the deposit carries as the
      // vault's own form does
      utm?: IEarnUtmParams;
    },
  ) {
    if (shouldHandEarnWindowsToExpandTab()) {
      // The expand tab opens the window on the same offer (VAULT-07); what
      // belongs to the popup's own pages (the vault page under the window,
      // its refresh) stays behind
      void openExtensionEarnInExpandTab({
        kind: 'offers',
        symbol: params.symbol,
        networkId: params.networkId,
        logoURI: params.logoURI,
        allNetworks: params.allNetworks,
        offerKey: params.offerKey,
        ...(params.payKey === USD_AI_USDC_PAY_KEY ? { payUsdc: true } : {}),
        utm: params.utm,
        guide: params.guide,
      });
      return;
    }
    const managePosition = {
      screen: EModalStakingRoutes.ManagePosition,
      params: {
        networkId: params.networkId,
        symbol: params.symbol,
        // Each offer names its own
        provider: '',
        tab: 'deposit',
        tokenImageUri: params.logoURI,
        onStakeWithdrawSuccess: params.onSuccess,
        utm: params.utm,
        earnOffers: {
          ...(params.assetId
            ? {
                assetPick: {
                  kind: 'token',
                  symbol: params.symbol,
                  assetId: params.assetId,
                  networkId: params.allNetworks ? undefined : params.networkId,
                },
              }
            : {}),
          offerKey: params.offerKey,
          ...(params.depositRoute && { depositRoute: params.depositRoute }),
          payKey: params.payKey,
          amount: params.amount,
          offerOnly: params.offerOnly,
          wide:
            isEarnDesktopDesignPlatform() && !params.offerOnly
              ? true
              : params.wide,
          assetClass: params.assetClass,
          allNetworks: params.allNetworks,
          guide: params.guide,
          fromVaultPage: params.fromVaultPage,
        },
      },
    } satisfies {
      screen: EModalStakingRoutes.ManagePosition;
      params: IModalStakingParamList[EModalStakingRoutes.ManagePosition];
    };
    if (params.inSheet) {
      // The sheet's modal navigator holds every modal flow: the panel's is
      // pushed on the caller's, where closing it goes back
      navigation.navigate(EModalRoutes.StakingModal, managePosition);
      return;
    }
    navigation.pushModal(EModalRoutes.StakingModal, managePosition);
  },

  // A token's Earn entry outside Earn (the token page's block, Market's Earn
  // action), the same on every platform (getEarnTokenEntry): the Earn panel,
  // which the popup hands to the expand tab. With no offer taking deposits,
  // the vault page for one protocol and the protocol list for several.
  async openEarnForToken(
    navigation: IAppNavigation,
    {
      symbol,
      logoURI,
      protocolList,
      networkId,
      allNetworks,
      filterNetworkId,
      inSheet,
      useOffersPanel,
    }: {
      symbol: string;
      logoURI?: string;
      // The token's protocols, withdraw-only ones included
      protocolList: IStakeProtocolListItem[];
      // The network the panel opens on; the first deposit offer's otherwise
      networkId?: string;
      // The panel lists the token's offers on every network
      allNetworks?: boolean;
      // The network the protocol list is filtered to
      filterNetworkId?: string;
      // The panel is pushed in the caller's modal sheet (P501)
      inSheet?: boolean;
      // Whether the Earn offers window/sheet is active on this surface
      useOffersPanel?: boolean;
    },
  ): Promise<void> {
    const offersPanelEnabled = useOffersPanel ?? canOpenEarnOffersPanel();
    if (!offersPanelEnabled) {
      if (protocolList.length === 1) {
        const protocol = protocolList[0];
        await EarnNavigation.pushToEarnProtocolDetails(navigation, {
          networkId: protocol.network?.networkId ?? networkId ?? '',
          symbol,
          provider: protocol.provider.name,
          vault: earnUtils.shouldSendEarnProtocolVault({
            providerName: protocol.provider.name,
          })
            ? protocol.provider.vault
            : undefined,
          logoURI,
          ...(protocol.aprInfo?.button?.type === 'redeem'
            ? { fromPortfolio: true }
            : {}),
        });
        return;
      }

      EarnNavigation.pushToEarnProtocols(navigation, {
        symbol,
        filterNetworkId,
        logoURI: logoURI ? encodeURIComponent(logoURI) : undefined,
      });
      return;
    }

    const entry = getEarnTokenEntry({ protocolList, networkId });
    if (entry.kind === 'panel') {
      EarnNavigation.pushToEarnOffersDeposit(navigation, {
        networkId: entry.networkId,
        symbol,
        logoURI,
        allNetworks,
        inSheet,
      });
      return;
    }

    if (entry.kind === 'vault') {
      const { protocol } = entry;
      await EarnNavigation.pushToEarnProtocolDetails(navigation, {
        networkId: protocol.network.networkId,
        symbol,
        provider: protocol.provider.name,
        vault: earnUtils.shouldSendEarnProtocolVault({
          providerName: protocol.provider.name,
        })
          ? protocol.provider.vault
          : undefined,
        logoURI,
        ...(protocol.aprInfo?.button?.type === 'redeem'
          ? { fromPortfolio: true }
          : {}),
      });
      return;
    }

    EarnNavigation.pushToEarnProtocols(navigation, {
      symbol,
      filterNetworkId,
      logoURI: logoURI ? encodeURIComponent(logoURI) : undefined,
    });
  },

  // Tokens home (OK-58505/OK-58562/OK-58508)
  pushToEarnTokens(navigation: IAppNavigation) {
    void safePushToEarnRoute(navigation, ETabEarnRoutes.EarnTokens);
  },

  // Fixed-rate list (OK-58879)
  pushToEarnFixedRateTokens(navigation: IAppNavigation) {
    void safePushToEarnRoute(navigation, ETabEarnRoutes.EarnFixedRateTokens);
  },

  // Protocols home (OK-58505/OK-58562)
  pushToEarnAllProtocols(navigation: IAppNavigation) {
    void safePushToEarnRoute(navigation, ETabEarnRoutes.EarnAllProtocols);
  },

  // The phone home's full lists: Earns on your holding, and the Loans pairs
  pushToEarnHoldings(navigation: IAppNavigation) {
    void safePushToEarnRoute(navigation, ETabEarnRoutes.EarnHoldings);
  },

  pushToEarnLoans(navigation: IAppNavigation) {
    void safePushToEarnRoute(navigation, ETabEarnRoutes.EarnLoans);
  },

  // Tokens list of a single protocol (OK-58505)
  pushToEarnProtocolTokens(
    navigation: IAppNavigation,
    params: { provider: string; providerName?: string; logoURI?: string },
  ) {
    void safePushToEarnRoute(
      navigation,
      ETabEarnRoutes.EarnProtocolTokens,
      params,
    );
  },

  async pushToEarnProtocolDetails(
    navigation: IAppNavigation,
    params: ITabEarnParamList[ETabEarnRoutes.EarnProtocolDetails],
  ) {
    void safePushToEarnRoute(navigation, ETabEarnRoutes.EarnProtocolDetails, {
      networkId: params.networkId,
      symbol: params.symbol,
      provider: params.provider,
      vault: params.vault,
      logoURI: params.logoURI,
      ...(params.vaultName ? { vaultName: params.vaultName } : {}),
      ...(params.fromPortfolio ? { fromPortfolio: true } : {}),
      ...(params.scrollToPortfolio ? { scrollToPortfolio: true } : {}),
      ...(params.amount ? { amount: params.amount } : {}),
      ...(params.payKey ? { payKey: params.payKey } : {}),
      ...(params.draftOwner ? { draftOwner: params.draftOwner } : {}),
      ...(params.draftAccountId
        ? { draftAccountId: params.draftAccountId }
        : {}),
      ...(params.initialAmountPayAsset
        ? { initialAmountPayAsset: params.initialAmountPayAsset }
        : {}),
      ...(params.initialAmountPaySymbol
        ? { initialAmountPaySymbol: params.initialAmountPaySymbol }
        : {}),
    });
  },

  // A lending market's supply side opens the reserve page (LEND-05). The
  // page holds no form, so no amount or draft goes with it; the Earn window's
  // return ticket keeps those
  pushToLendingReserve(
    navigation: IAppNavigation,
    params: Omit<ITabEarnParamList[ETabEarnRoutes.BorrowReserveDetails], 'tab'>,
  ) {
    void safePushToEarnRoute(navigation, ETabEarnRoutes.BorrowReserveDetails, {
      ...params,
      tab: 'supply',
    });
  },

  // A collateral and a loan, and every market that takes them, in a modal
  // as the deposit's (demo 10-27)
  pushToEarnLoanRouter(
    navigation: IAppNavigation,
    params: IModalStakingParamList[EModalStakingRoutes.EarnLoanRouter],
  ) {
    navigation.pushModal(EModalRoutes.StakingModal, {
      screen: EModalStakingRoutes.EarnLoanRouter,
      params,
    });
  },

  pushToEarnProtocolDetailsShare(
    navigation: IAppNavigation,
    params: IEarnUtmParams & {
      network: string;
      symbol: string;
      provider: string;
      vault?: string;
    },
  ) {
    void safePushToEarnRoute(
      navigation,
      ETabEarnRoutes.EarnProtocolDetailsShare,
      params,
    );
  },
};
