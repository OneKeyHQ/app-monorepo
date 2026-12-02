/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call */
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  memo,
  startTransition,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useIsFocused } from '@react-navigation/native';
import { useIntl } from 'react-intl';

import {
  Badge,
  DebugRenderTracker,
  type IInputProps,
  type IListViewRef,
  Icon,
  IconButton,
  ListView,
  NATIVE_HIT_SLOP,
  NumberSizeableText,
  Popover,
  ScrollView,
  SearchBar,
  SizableText,
  Skeleton,
  Spinner,
  Tooltip,
  XStack,
  YStack,
  useIsSplitMainActive,
  usePopoverContext,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { Token } from '@onekeyhq/kit/src/components/Token';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import useListenTabFocusState from '@onekeyhq/kit/src/hooks/useListenTabFocusState';
import { useHyperliquidActions } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';
import {
  usePerpsAllAssetCtxsAtom,
  usePerpsTokenSearchAliasesAtom,
  useTradeRouteViewStateAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms';
import { prewarmPerpsTokenSelectorImages } from '@onekeyhq/kit/src/utils/coldStartImagePreload';
import { PerpDexBadge } from '@onekeyhq/kit/src/views/Market/components/PerpsBadges';
import { usePerpsTradingUiMode } from '@onekeyhq/kit/src/views/Perp/hooks/usePerpsTradingUiMode';
import type { IPerpDynamicTab } from '@onekeyhq/kit-bg/src/services/ServiceWebviewPerp/ServiceWebviewPerp';
import {
  type ISpotAssetCtxsMap,
  spotAssetCtxsMapAtom,
  usePerpTokenFavoritesPersistAtom,
  usePerpTokenSelectorConfigPersistAtom,
  usePerpTokenSelectorTabsAtom,
  usePerpsActiveAccountAtom,
  usePerpsFavoritesOrderPersistAtom,
  useSpotExternalMarketCapsAtom,
  useSpotTokenFavoritesPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { useSpotActiveAssetCtxAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/spot';
import { appEventBus } from '@onekeyhq/shared/src/eventBus/appEventBus';
import { EAppEventBusNames } from '@onekeyhq/shared/src/eventBus/appEventBusNames';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalRoutes, ETabRoutes } from '@onekeyhq/shared/src/routes';
import { EModalPerpRoutes } from '@onekeyhq/shared/src/routes/perp';
import { shortcutsKeys } from '@onekeyhq/shared/src/shortcuts/shortcutsKeys.enum';
import {
  getKeyboardEventKey,
  isImeComposingKeyboardEvent,
} from '@onekeyhq/shared/src/utils/imeUtils';
import { toCtxIndex } from '@onekeyhq/shared/src/utils/perpsDexUtils';
import {
  reconcileTokenSelectorFavoritesOrder,
  updateTokenSelectorFavoriteCoins,
} from '@onekeyhq/shared/src/utils/perpsTokenSelectorFavorites';
import {
  compareSpotMarketCapValues,
  getHyperliquidTokenImageUris,
  getHyperliquidTokenImageUrl,
  getSpotMarketCapValue,
  getTokenSubtitle,
  isSpotInstrument,
} from '@onekeyhq/shared/src/utils/perpsUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import type {
  IPerpTokenSelectorConfig,
  IPerpTokenSortDirection,
  IPerpTokenSortField,
  IPerpsAssetCtx,
  IPerpsUniverse,
  ISpotUniverse,
} from '@onekeyhq/shared/types/hyperliquid';
import {
  DEFAULT_PERP_TOKEN_ACTIVE_TAB,
  PERP_LAYOUT_CONFIG,
} from '@onekeyhq/shared/types/hyperliquid/perp.constants';

import {
  usePerpActiveTabValidation,
  usePerpTokenSelector,
  usePerpsFavorites,
  usePrewarmPerpsTokenSelectorImages,
} from '../../hooks';
import { useActiveTradeDisplay } from '../../hooks/useActiveTradeDisplay';
import { usePerpsActiveAssetCtxDisplay } from '../../hooks/usePerpsActiveAssetCtxDisplay';
import { PerpTestIDs } from '../../testIDs';
import { tracePerpsMobileLayout } from '../../utils/mobileLayoutTrace';
import { preloadPerpsMobileTokenSelectorPage } from '../../utils/preloadPerpsTokenSelector';
import {
  getTokenSelectorFavoriteItems,
  getTokenSelectorFavoriteSortEntry,
  getTokenSelectorListItemKey,
  sortTokenSelectorFavoriteItems,
} from '../../utils/tokenSelectorFavorites';
import {
  markTokenSelectorPerfMeasure,
  startTokenSelectorPerfMeasure,
} from '../../utils/tokenSelectorPerf';
import {
  buildPerpTokenSelectorCategoryTabs,
  buildPerpTokenSelectorTabs,
  buildPrimaryTabs,
  filterPerpTokenSelectorSpotItemsBySearch,
  filterPerpTokenSelectorSpotItemsByVolume,
  getNextPerpTokenSelectorActiveTabConfig,
  getPerpTokenSelectorDynamicTabItems,
  getPerpTokenSelectorFallbackTabId,
  getPerpTokenSelectorPrimaryTabId,
  getPerpTokenSelectorSortAssetCtxsByDex,
  getSpotTokenSelectorVolume24h,
  isPerpTokenSelectorDynamicTabUserSort,
  isPerpTokenSelectorFavoritesTab,
  isPerpTokenSelectorFavoritesTabUserSort,
  isPerpTokenSelectorPerpsTab,
  isPerpTokenSelectorSpotTab,
} from '../../utils/tokenSelectorTabs';
import { PerpOverlayScrollbar } from '../PerpOverlayScrollbar';
import { PerpScrollableTabBar } from '../PerpScrollableTabBar';

import { FavoritesEmptyState } from './FavoritesEmptyState';
import {
  MIXED_TOKEN_SELECTOR_DESKTOP_COLUMN_LAYOUT,
  PerpTokenSelectorRow,
  SPOT_TOKEN_SELECTOR_DESKTOP_COLUMN_LAYOUT,
  TOKEN_SELECTOR_DESKTOP_ROW_HEIGHT,
  TOKEN_SELECTOR_SIDEBAR_PADDING,
  TOKEN_SELECTOR_SIDEBAR_ROW_HEIGHT,
  TradingModeBadge,
} from './PerpTokenSelectorRow';
import { SortableHeaderCell } from './SortableHeaderCell';

export const SPOT_DEX_INDEX = -1;
const DESKTOP_TOKEN_SELECTOR_PANEL_WIDTH = 800;
const DESKTOP_TOKEN_SELECTOR_BODY_HEIGHT = 440;
const TOKEN_SELECTOR_DESKTOP_RENDER_BATCH_SIZE = 20;
const TOKEN_SELECTOR_OPEN_PREWARM_TIMEOUT_MS = 600;

export type ITokenSelectorListItem = {
  dexIndex: number;
  index: number;
  assetId?: number;
  // Perp-specific: pre-computed static token data so rows don't subscribe to universe atom
  tokenName?: string;
  tokenMaxLeverage?: number;
  tokenSubtitle?: string;
  // Spot-specific: carries display name for rendering since spot uses @N identifiers
  spotUniverse?: ISpotUniverse;
};

function getCurrentSortSnapshot(selectorConfig?: {
  field?: IPerpTokenSortField;
  direction?: IPerpTokenSortDirection;
}) {
  return {
    sortField: selectorConfig?.field ?? '',
    sortDirection: selectorConfig?.direction ?? 'desc',
  };
}

function waitForTokenSelectorOpenPrewarm(task: Promise<unknown>) {
  return Promise.race([
    task.catch(() => undefined),
    timerUtils.wait(TOKEN_SELECTOR_OPEN_PREWARM_TIMEOUT_MS),
  ]);
}

function SidebarTabItem({
  name,
  isFocused = true,
  onPress,
}: {
  name: string;
  isFocused?: boolean;
  onPress?: () => void;
}) {
  return (
    <YStack
      justifyContent="center"
      flexShrink={0}
      borderBottomWidth="$0.5"
      borderBottomColor={isFocused ? '$borderActive' : 'transparent'}
      onPress={onPress}
      cursor={onPress ? 'pointer' : undefined}
      role={onPress ? 'tab' : undefined}
      aria-selected={onPress ? isFocused : undefined}
    >
      <SizableText
        size={onPress ? '$bodySmMedium' : '$bodyMdMedium'}
        color={isFocused ? '$text' : '$textSubdued'}
        role={onPress ? undefined : 'heading'}
        aria-level={onPress ? undefined : 2}
      >
        {name}
      </SizableText>
    </YStack>
  );
}

const PrimaryTabItem = memo(
  ({
    id,
    name,
    isFocused,
    isSidebar,
    onPress,
  }: {
    id: string;
    name: string;
    isFocused: boolean;
    isSidebar: boolean;
    onPress: (id: string) => void;
  }) => {
    const handlePress = useCallback(() => onPress(id), [id, onPress]);
    if (isSidebar) {
      return (
        <SidebarTabItem
          name={name}
          isFocused={isFocused}
          onPress={handlePress}
        />
      );
    }
    return (
      <XStack
        py="$3"
        ml="$4"
        mr="$2"
        borderBottomWidth={isFocused ? '$0.5' : '$0'}
        borderBottomColor="$borderActive"
        onPress={handlePress}
        cursor="pointer"
      >
        <SizableText
          size="$headingXs"
          color={isFocused ? '$text' : '$textSubdued'}
        >
          {name}
        </SizableText>
      </XStack>
    );
  },
);
PrimaryTabItem.displayName = 'PrimaryTabItem';

const CategoryTabItem = memo(
  ({
    id,
    name,
    isFocused,
    onPress,
  }: {
    id: string;
    name: string;
    isFocused: boolean;
    onPress: (id: string) => void;
  }) => {
    const handlePress = useCallback(() => onPress(id), [id, onPress]);
    return (
      <XStack
        alignItems="center"
        justifyContent="center"
        px="$2.5"
        py="$1.5"
        borderRadius="$full"
        userSelect="none"
        cursor="pointer"
        backgroundColor={isFocused ? '$bgActive' : '$transparent'}
        onPress={handlePress}
      >
        <SizableText
          numberOfLines={1}
          size="$bodySmMedium"
          color={isFocused ? '$text' : '$textSubdued'}
        >
          {name}
        </SizableText>
      </XStack>
    );
  },
);
CategoryTabItem.displayName = 'CategoryTabItem';

function SidebarLoadingRows() {
  const intl = useIntl();
  return (
    <YStack
      flex={1}
      overflow="hidden"
      role="progressbar"
      accessibilityLabel={intl.formatMessage({
        id: ETranslations.perp_token_selector_loading,
      })}
    >
      {Array.from({ length: 12 }, (_, index) => (
        <XStack
          key={index}
          {...TOKEN_SELECTOR_SIDEBAR_PADDING}
          height={TOKEN_SELECTOR_SIDEBAR_ROW_HEIGHT}
          flexShrink={0}
          alignItems="center"
          gap="$2"
        >
          <Skeleton width="$4" height="$4" />
          <Skeleton width="$8" height="$8" radius="round" />
          <YStack flex={1} gap="$1">
            <Skeleton width="$12" height="$3" />
            <Skeleton width="$10" height="$3" />
          </YStack>
          <YStack alignItems="flex-end" gap="$1">
            <Skeleton width="$14" height="$3" />
            <Skeleton width="$10" height="$3" />
          </YStack>
        </XStack>
      ))}
    </YStack>
  );
}

function TokenListHeader({
  layoutMode = 'perp',
  isSidebar,
}: {
  isSidebar?: boolean;
  layoutMode?: 'perp' | 'spot' | 'mixed';
}) {
  const intl = useIntl();
  const isSpotLayout = layoutMode === 'spot';
  const isMixedLayout = layoutMode === 'mixed';
  const useFlexibleLayout = isSpotLayout || isMixedLayout;
  const columnLayout = isMixedLayout
    ? MIXED_TOKEN_SELECTOR_DESKTOP_COLUMN_LAYOUT
    : SPOT_TOKEN_SELECTOR_DESKTOP_COLUMN_LAYOUT;
  const mixedColumnLayout = MIXED_TOKEN_SELECTOR_DESKTOP_COLUMN_LAYOUT;
  if (isSidebar) {
    return (
      <XStack
        width="100%"
        {...TOKEN_SELECTOR_SIDEBAR_PADDING}
        pt="$1.5"
        pb="$2"
        gap="$1"
      >
        <SortableHeaderCell
          field="volume24h"
          flex={1}
          minWidth={0}
          compact
          label={`${intl.formatMessage({ id: ETranslations.perp_token_selector_asset })} / ${intl.formatMessage({ id: ETranslations.perp_token_selector_volume })}`}
        />
        <SortableHeaderCell
          field="change24hPercent"
          flex={1.25}
          minWidth={0}
          compact
          alignEnd
          label={`${intl.formatMessage({ id: ETranslations.perp_token_selector_last_price })} / ${intl.formatMessage({ id: ETranslations.perp_token_selector_24h_change })}`}
        />
      </XStack>
    );
  }
  return (
    <XStack width="100%" px="$4" py="$2">
      <SortableHeaderCell
        field="name"
        label={intl.formatMessage({
          id: ETranslations.perp_token_selector_asset,
        })}
        width={useFlexibleLayout ? undefined : 180}
        flex={useFlexibleLayout ? columnLayout.asset.flex : undefined}
        minWidth={0}
      />
      <SortableHeaderCell
        field="markPrice"
        label={intl.formatMessage({
          id: ETranslations.perp_token_selector_last_price,
        })}
        width={useFlexibleLayout ? undefined : 110}
        flex={useFlexibleLayout ? columnLayout.price.flex : undefined}
        minWidth={0}
      />
      <SortableHeaderCell
        field="change24hPercent"
        label={intl.formatMessage({
          id: ETranslations.perp_token_selector_24h_change,
        })}
        width={useFlexibleLayout ? undefined : 150}
        flex={useFlexibleLayout ? columnLayout.change24h.flex : undefined}
        minWidth={0}
      />
      {isMixedLayout ? (
        <>
          <SortableHeaderCell
            field="fundingRate"
            label={intl.formatMessage({
              id: ETranslations.perp_position_funding,
            })}
            flex={mixedColumnLayout.fundingRate.flex}
            minWidth={0}
          />
          <SortableHeaderCell
            field="volume24h"
            label={intl.formatMessage({
              id: ETranslations.perp_token_selector_volume,
            })}
            flex={columnLayout.volume.flex}
            minWidth={0}
          />
          <SortableHeaderCell
            field="openInterest"
            label={intl.formatMessage({
              id: ETranslations.perp_token_bar_open_Interest,
            })}
            flex={mixedColumnLayout.openInterest.flex}
            minWidth={0}
          />
          <SortableHeaderCell
            field="marketCap"
            label={intl.formatMessage({
              id: ETranslations.global_market_cap,
            })}
            flex={columnLayout.marketCap.flex}
            minWidth={0}
          />
        </>
      ) : null}
      {!isSpotLayout && !isMixedLayout ? (
        <>
          <SortableHeaderCell
            field="fundingRate"
            label={intl.formatMessage({
              id: ETranslations.perp_position_funding,
            })}
            width={110}
          />
          <SortableHeaderCell
            field="volume24h"
            label={intl.formatMessage({
              id: ETranslations.perp_token_selector_volume,
            })}
            width={110}
          />
          <SortableHeaderCell
            field="openInterest"
            label={intl.formatMessage({
              id: ETranslations.perp_token_bar_open_Interest,
            })}
            width={120}
          />
        </>
      ) : null}
      {isSpotLayout ? (
        <>
          <SortableHeaderCell
            field="volume24h"
            label={intl.formatMessage({
              id: ETranslations.perp_token_selector_volume,
            })}
            flex={columnLayout.volume.flex}
            minWidth={0}
          />
          <SortableHeaderCell
            field="marketCap"
            label={intl.formatMessage({
              id: ETranslations.global_market_cap,
            })}
            flex={columnLayout.marketCap.flex}
            minWidth={0}
          />
        </>
      ) : null}
    </XStack>
  );
}

export interface IPerpTokenSelection {
  mode: 'perp' | 'spot';
  coin: string;
}

function BasePerpTokenSelectorContent({
  sidebarMarket,
  isActive = true,
}: {
  sidebarMarket?: IPerpTokenSelection;
  isActive?: boolean;
}) {
  const isSidebar = !!sidebarMarket;
  const tradingUiMode = usePerpsTradingUiMode();
  const intl = useIntl();
  const [activePerpsAccount] = usePerpsActiveAccountAtom();
  const { assetsByDex, searchQuery, setSearchQuery } = usePerpTokenSelector();
  const { closePopover } = usePopoverContext();
  const actions = useHyperliquidActions();
  const inputQueryRef = useRef(searchQuery);
  const [inputQuery, setInputQuery] = useState(searchQuery);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [showSidebarKeyboardHighlight, setShowSidebarKeyboardHighlight] =
    useState(false);
  const clearSidebarKeyboardHighlight = useCallback(() => {
    setShowSidebarKeyboardHighlight(false);
  }, []);
  const refocusSearchOnClick = useRef(false);
  const handlePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      refocusSearchOnClick.current = event.nativeEvent.pointerType === 'mouse';
    },
    [],
  );
  const handleSearchFocus = useCallback<NonNullable<IInputProps['onFocus']>>(
    (event) => {
      if (event.target instanceof HTMLInputElement) {
        searchInputRef.current = event.target;
      }
    },
    [],
  );
  const focusSearchInput = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>) => {
      if (
        refocusSearchOnClick.current &&
        event.target !== searchInputRef.current
      ) {
        searchInputRef.current?.focus({ preventScroll: true });
      }
      refocusSearchOnClick.current = false;
    },
    [],
  );
  const keyboardSubmitPending = useRef(false);
  const keyboardRowRefs = useRef(new Map<string, HTMLElement>());
  const keyboardFavoritesPending = useRef(new Set<string>());
  const pendingKeyboardScroll = useRef<string | undefined>(undefined);
  const cancelPendingKeyboardScroll = useCallback(() => {
    pendingKeyboardScroll.current = undefined;
  }, []);
  const registerKeyboardRow = useCallback((coin: string, node: unknown) => {
    if (typeof HTMLElement !== 'undefined' && node instanceof HTMLElement) {
      keyboardRowRefs.current.set(coin, node);
      if (pendingKeyboardScroll.current === coin) {
        pendingKeyboardScroll.current = undefined;
        node.scrollIntoView({ block: 'nearest' });
      }
    } else {
      keyboardRowRefs.current.delete(coin);
    }
  }, []);
  const [keyboardSelection, setKeyboardSelection] = useState<{
    key: string;
    index: number;
    query: string;
    tab: string;
  }>();

  const [{ assetCtxsByDex }] = usePerpsAllAssetCtxsAtom();
  const [tokenSearchAliases] = usePerpsTokenSearchAliasesAtom();
  const [selectorConfig, setSelectorConfig] =
    usePerpTokenSelectorConfigPersistAtom();
  const [dynamicTabsRaw] = usePerpTokenSelectorTabsAtom();
  const [spotMarketCaps] = useSpotExternalMarketCapsAtom();
  const dynamicTabs: IPerpDynamicTab[] = useMemo(
    () => dynamicTabsRaw ?? [],
    [dynamicTabsRaw],
  );

  const fixedTabNames = useMemo(
    () => ({
      favorites: intl.formatMessage({ id: ETranslations.perp_tab_favs }),
      all: intl.formatMessage({ id: ETranslations.global_all }),
      perps: intl.formatMessage({
        id: ETranslations.perps_token_selector_perps,
      }),
      spot: intl.formatMessage({ id: ETranslations.dexmarket_spot }),
    }),
    [intl],
  );

  // Spot data — try cache first, fallback to refresh if empty
  const [spotUniverses, setSpotUniverses] = useState<ISpotUniverse[]>([]);
  const [spotLoading, setSpotLoading] = useState(true);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      let universes: ISpotUniverse[] = [];
      try {
        const cachedMeta =
          await backgroundApiProxy.serviceHyperliquid.getSpotMeta();
        universes = cachedMeta.universes ?? [];
        if (!universes.length) {
          await backgroundApiProxy.serviceHyperliquid.refreshSpotMeta();
          const res = await backgroundApiProxy.serviceHyperliquid.getSpotMeta();
          universes = res.universes ?? universes;
        }
      } catch (error) {
        defaultLogger.app.error.log(
          `Failed to load spot meta: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
      if (!cancelled) {
        setSpotUniverses(universes);
        setSpotLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  const activeTab = selectorConfig?.activeTab ?? DEFAULT_PERP_TOKEN_ACTIVE_TAB;
  const listRef = useRef<IListViewRef<ITokenSelectorListItem> | null>(null);
  const primaryTabs = useMemo(
    () => buildPrimaryTabs(fixedTabNames),
    [fixedTabNames],
  );
  const categoryTabs = useMemo(
    () =>
      buildPerpTokenSelectorCategoryTabs({
        serverTabs: dynamicTabs,
        fixedTabNames,
      }),
    [dynamicTabs, fixedTabNames],
  );
  const visibleTabs = useMemo(
    () =>
      buildPerpTokenSelectorTabs({
        serverTabs: dynamicTabs,
        fixedTabNames,
      }),
    [dynamicTabs, fixedTabNames],
  );
  const displayActiveTab = useMemo(() => {
    if (visibleTabs.some((tab) => tab.tabId === activeTab)) {
      return activeTab;
    }
    return getPerpTokenSelectorFallbackTabId(visibleTabs);
  }, [activeTab, visibleTabs]);
  const displayPrimaryTab = useMemo(
    () => getPerpTokenSelectorPrimaryTabId(displayActiveTab),
    [displayActiveTab],
  );
  const showCategoryTabs = displayPrimaryTab === 'perps';

  const updateActiveTab = useCallback(
    (tab: string) => {
      startTransition(() => {
        setSelectorConfig((prev) =>
          getNextPerpTokenSelectorActiveTabConfig({ prev, tab }),
        );
      });
      actions.current.setTradeRouteViewState({
        tokenSelectorTab: tab,
      });
    },
    [actions, setSelectorConfig],
  );
  const setActiveTab = useCallback(
    (tab: string) => {
      pendingKeyboardScroll.current = undefined;
      setKeyboardSelection(undefined);
      defaultLogger.perp.tokenSelector.perpTokenSelectorCategoryTabClick({
        tradingUiMode,
        tab,
        previousTab: displayActiveTab,
        walletType: activePerpsAccount.walletType ?? 'unknown',
      });
      updateActiveTab(tab);
    },
    [
      tradingUiMode,
      activePerpsAccount.walletType,
      displayActiveTab,
      updateActiveTab,
    ],
  );
  const setPrimaryTab = useCallback(
    (tab: string) => {
      if (tab === displayPrimaryTab) {
        return;
      }
      pendingKeyboardScroll.current = undefined;
      setKeyboardSelection(undefined);
      defaultLogger.perp.tokenSelector.perpTokenSelectorPrimaryTabClick({
        tradingUiMode,
        tab,
        previousTab: displayPrimaryTab,
        walletType: activePerpsAccount.walletType ?? 'unknown',
      });
      updateActiveTab(tab);
    },
    [
      tradingUiMode,
      activePerpsAccount.walletType,
      displayPrimaryTab,
      updateActiveTab,
    ],
  );

  const handleSelectToken = useCallback(
    async (symbol: string) => {
      const isSpotToken = isSpotInstrument(symbol);
      const { sortField, sortDirection } = getCurrentSortSnapshot(
        selectorConfig ?? undefined,
      );
      try {
        defaultLogger.perp.tokenSelector.perpTokenSelectorTokenClick({
          tradingUiMode,
          activeTab: displayActiveTab,
          token: symbol,
          tradeMode: isSpotToken ? 'spot' : 'perp',
          sortField,
          sortDirection,
          walletType: activePerpsAccount.walletType ?? 'unknown',
        });
        const spotUniverse = isSpotToken
          ? spotUniverses.find((u) => u.name === symbol)
          : undefined;
        if (isSpotToken && !spotUniverse) {
          return;
        }
        if (spotUniverse) {
          await actions.current.switchTradeInstrument({
            mode: 'spot',
            coin: symbol,
            spotUniverse,
          });
        } else {
          await actions.current.switchTradeInstrument({
            mode: 'perp',
            coin: symbol,
          });
        }
        if (!isSidebar) void closePopover?.();
      } catch (error) {
        console.error('Failed to switch token:', error);
      }
    },
    [
      tradingUiMode,
      activePerpsAccount.walletType,
      closePopover,
      isSidebar,
      actions,
      displayActiveTab,
      selectorConfig,
      spotUniverses,
    ],
  );

  const { favoriteItems: perpFavoriteItems, isReady: isPerpFavoritesReady } =
    usePerpsFavorites({
      mode: 'perp',
    });
  const { favoriteItems: spotFavoriteItems, isReady: isSpotFavoritesReady } =
    usePerpsFavorites({
      mode: 'spot',
    });
  const favoriteItems = useMemo(
    () => [...perpFavoriteItems, ...spotFavoriteItems],
    [perpFavoriteItems, spotFavoriteItems],
  );
  const isFavoritesReady = isPerpFavoritesReady && isSpotFavoritesReady;
  const [favoritesOrder, setFavoritesOrder] =
    usePerpsFavoritesOrderPersistAtom();
  const [perpFavorites, setPerpFavorites] = usePerpTokenFavoritesPersistAtom();
  const [spotFavorites, setSpotFavorites] = useSpotTokenFavoritesPersistAtom();

  // Freeze sort order while popover is open; refreshed on sort change or first data arrival.
  const ctxSnapshotRef = useRef(assetCtxsByDex);
  const [perpSortSnapshot, setPerpSortSnapshot] = useState(assetCtxsByDex);
  const lastSortRef = useRef<{
    field?: string;
    direction?: string;
    sortSource?: IPerpTokenSelectorConfig['sortSource'];
    sortSourceTab?: IPerpTokenSelectorConfig['sortSourceTab'];
  } | null>(null);
  useEffect(() => {
    const field = selectorConfig?.field;
    const direction = selectorConfig?.direction;
    const sortSource = selectorConfig?.sortSource;
    const sortSourceTab = selectorConfig?.sortSourceTab;
    const last = lastSortRef.current;
    const sortChanged =
      last?.field !== field ||
      last?.direction !== direction ||
      last?.sortSource !== sortSource ||
      last?.sortSourceTab !== sortSourceTab;
    // Also refresh when snapshot is empty (first WS data arrival after mount)
    const snapshotEmpty = !ctxSnapshotRef.current?.some(
      (arr) => arr?.length > 0,
    );
    if (!sortChanged && !snapshotEmpty) {
      return;
    }
    lastSortRef.current = { field, direction, sortSource, sortSourceTab };
    ctxSnapshotRef.current = assetCtxsByDex;
    setPerpSortSnapshot(assetCtxsByDex);
    if (sortChanged) {
      listRef.current?.scrollToOffset?.({ offset: 0, animated: false });
    }
  }, [
    selectorConfig?.direction,
    selectorConfig?.field,
    selectorConfig?.sortSource,
    selectorConfig?.sortSourceTab,
    assetCtxsByDex,
  ]);

  // Snapshot held in state (not ref) so the sort memo only re-runs when we
  // explicitly bump it — sort-config change or first non-empty data arrival.
  const [spotPriceSnapshot, setSpotPriceSnapshot] = useState<ISpotAssetCtxsMap>(
    {},
  );
  const spotPriceMapRef = useRef<ISpotAssetCtxsMap>({});
  useEffect(() => {
    if (!isActive) return;
    let cancelled = false;
    const updateSpotPriceMapRef = async () => {
      const nextSpotPriceMap = await spotAssetCtxsMapAtom.get();
      if (cancelled) {
        return;
      }
      spotPriceMapRef.current = nextSpotPriceMap;
      setSpotPriceSnapshot((prev) => {
        if (
          Object.keys(prev).length === 0 &&
          Object.keys(nextSpotPriceMap).length > 0
        ) {
          return nextSpotPriceMap;
        }
        return prev;
      });
    };
    void updateSpotPriceMapRef();
    const unsubscribe = spotAssetCtxsMapAtom.sub(() => {
      void updateSpotPriceMapRef();
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [isActive]);
  const spotLastSortRef = useRef<{
    field?: string;
    direction?: string;
  } | null>(null);
  useEffect(() => {
    const field = selectorConfig?.field;
    const direction = selectorConfig?.direction;
    const last = spotLastSortRef.current;
    const sortChanged = last?.field !== field || last?.direction !== direction;
    const snapshotEmpty = Object.keys(spotPriceSnapshot).length === 0;
    if (!sortChanged && !snapshotEmpty) {
      return;
    }
    spotLastSortRef.current = { field, direction };
    setSpotPriceSnapshot(spotPriceMapRef.current);
    if (sortChanged && isPerpTokenSelectorSpotTab(displayActiveTab)) {
      listRef.current?.scrollToOffset?.({ offset: 0, animated: false });
    }
  }, [
    selectorConfig?.direction,
    selectorConfig?.field,
    displayActiveTab,
    spotPriceSnapshot,
  ]);

  // Container-level mark instead of per-row
  useEffect(() => {
    if (!isActive) return;
    const currentActions = actions.current;
    currentActions.markAllAssetCtxsRequired();
    return () => {
      currentActions.markAllAssetCtxsNotRequired();
    };
  }, [actions, isActive]);

  useEffect(() => {
    actions.current.setTradeRouteViewState({
      tokenSelectorTab: displayActiveTab,
    });
  }, [actions, displayActiveTab]);

  const computeSortValues = useCallback(
    (assetCtx: IPerpsAssetCtx | undefined) => {
      const markPrice = Number(assetCtx?.markPx || 0);
      const fundingRate = Number(assetCtx?.funding || 0);
      const volume24h = Number(assetCtx?.dayNtlVlm || 0);
      const openInterest = Number(assetCtx?.openInterest || 0);
      const prevDayPx = Number(assetCtx?.prevDayPx || 0);
      const change24hPercent =
        prevDayPx > 0 ? ((markPrice - prevDayPx) / prevDayPx) * 100 : 0;
      const openInterestValue = openInterest * markPrice;
      return {
        markPrice,
        fundingRate,
        volume24h,
        openInterest,
        openInterestValue,
        change24hPercent,
      };
    },
    [],
  );

  const sortCompare = useCallback(
    (
      a: {
        asset: IPerpsUniverse;
        sortValues: ReturnType<typeof computeSortValues>;
      },
      b: {
        asset: IPerpsUniverse;
        sortValues: ReturnType<typeof computeSortValues>;
      },
    ) => {
      const sortField = selectorConfig?.field ?? '';
      const sortDirection = selectorConfig?.direction ?? 'desc';
      if (!sortField) {
        return 0;
      }
      let compareResult = 0;
      switch (sortField) {
        case 'name':
          compareResult = a.asset.name.localeCompare(b.asset.name, undefined, {
            sensitivity: 'base',
          });
          break;
        case 'markPrice':
          compareResult = a.sortValues.markPrice - b.sortValues.markPrice;
          break;
        case 'change24hPercent':
          compareResult =
            a.sortValues.change24hPercent - b.sortValues.change24hPercent;
          break;
        case 'fundingRate':
          compareResult = a.sortValues.fundingRate - b.sortValues.fundingRate;
          break;
        case 'volume24h':
          compareResult = a.sortValues.volume24h - b.sortValues.volume24h;
          break;
        case 'openInterest':
          compareResult =
            a.sortValues.openInterestValue - b.sortValues.openInterestValue;
          break;
        case 'marketCap':
          compareResult = 0;
          break;
        default:
          break;
      }
      return sortDirection === 'asc' ? compareResult : -compareResult;
    },
    [selectorConfig?.direction, selectorConfig?.field],
  );

  // Layer 1a: perp sort — always sorts against the frozen snapshot so live WS
  // ticks do not re-sort the full perp universe.
  const perpSortAssetCtxsByDex = getPerpTokenSelectorSortAssetCtxsByDex({
    snapshotAssetCtxsByDex: perpSortSnapshot,
  });
  const perpSortedList = useMemo((): ITokenSelectorListItem[] => {
    const perfStartTime = startTokenSelectorPerfMeasure();
    const assetsByDexTyped: IPerpsUniverse[][] = assetsByDex || [];
    const assetCtxsByDexTyped: IPerpsAssetCtx[][] =
      perpSortAssetCtxsByDex || [];

    const combinedEntries = assetsByDexTyped.flatMap(
      (assets: IPerpsUniverse[], dexIndex: number) => {
        const ctxs = assetCtxsByDexTyped[dexIndex] || [];
        return assets.map((asset, index) => {
          const sortValues = computeSortValues(
            ctxs?.[toCtxIndex(asset.assetId, dexIndex)],
          );
          return { dexIndex, index, asset, assetId: asset.assetId, sortValues };
        });
      },
    );

    const mapEntry = (
      entry: (typeof combinedEntries)[0],
    ): ITokenSelectorListItem => ({
      dexIndex: entry.dexIndex,
      index: entry.index,
      assetId: entry.assetId,
      tokenName: entry.asset.name,
      tokenMaxLeverage: entry.asset.maxLeverage,
      tokenSubtitle: getTokenSubtitle(entry.asset.name, tokenSearchAliases),
    });

    const sortField = selectorConfig?.field ?? '';
    const sortDirection = selectorConfig?.direction ?? 'desc';
    const sortSource = selectorConfig?.sortSource;
    const sortSourceTab = selectorConfig?.sortSourceTab;
    const result = sortField
      ? combinedEntries
          .toSorted((a, b) =>
            sortCompare(
              { asset: a.asset, sortValues: a.sortValues },
              { asset: b.asset, sortValues: b.sortValues },
            ),
          )
          .map(mapEntry)
      : combinedEntries.map(mapEntry);

    if (perfStartTime !== undefined) {
      markTokenSelectorPerfMeasure(perfStartTime, {
        layout: 'desktop',
        phase: 'perp-sort',
        sortField,
        sortDirection,
        sortSource,
        sortSourceTab,
        perpCount: combinedEntries.length,
        resultCount: result.length,
      });
    }

    return result;
  }, [
    assetsByDex,
    computeSortValues,
    perpSortAssetCtxsByDex,
    sortCompare,
    selectorConfig?.direction,
    selectorConfig?.field,
    selectorConfig?.sortSource,
    selectorConfig?.sortSourceTab,
    tokenSearchAliases,
  ]);

  // Sort against the frozen snapshot so live WS price updates don't trigger
  // an O(n log n) resort on every frame for a 100+ item spot list. Per-row
  // hooks still read live values from spotPriceMap at render time; only the
  // row order is frozen.
  const { spotSortedList, spotFavoriteSortedList } = useMemo((): {
    spotSortedList: ITokenSelectorListItem[];
    spotFavoriteSortedList: ITokenSelectorListItem[];
  } => {
    const perfStartTime = startTokenSelectorPerfMeasure();
    const sortField = selectorConfig?.field ?? '';
    const sortDirection = selectorConfig?.direction ?? 'desc';
    const snapshot = spotPriceSnapshot;

    const mappedEntries = spotUniverses.map((u, index) => {
      const ctx = snapshot[u.name];
      const markPrice = Number(ctx?.markPx || 0);
      const prevDayPx = Number(ctx?.prevDayPx || 0);
      const change24hPercent =
        prevDayPx > 0 ? ((markPrice - prevDayPx) / prevDayPx) * 100 : 0;
      const volume24h = getSpotTokenSelectorVolume24h(ctx);
      const marketCapValue = getSpotMarketCapValue(
        ctx,
        u.baseName,
        spotMarketCaps,
      );
      const marketCap = marketCapValue ? Number(marketCapValue) : undefined;
      return {
        item: {
          dexIndex: SPOT_DEX_INDEX,
          index,
          assetId: u.assetId,
          spotUniverse: u,
        } as ITokenSelectorListItem,
        name: u.baseName,
        markPrice,
        change24hPercent,
        volume24h,
        marketCap,
      };
    });

    const sortEntries = (items: typeof mappedEntries) => {
      if (!sortField) {
        return items;
      }
      return [...items].toSorted((a, b) => {
        let cmp = 0;
        switch (sortField) {
          case 'name':
            cmp = a.name.localeCompare(b.name, undefined, {
              sensitivity: 'base',
            });
            break;
          case 'markPrice':
            cmp = a.markPrice - b.markPrice;
            break;
          case 'change24hPercent':
            cmp = a.change24hPercent - b.change24hPercent;
            break;
          case 'volume24h':
            cmp = a.volume24h - b.volume24h;
            break;
          case 'marketCap':
          case 'openInterest':
            return compareSpotMarketCapValues(
              a.marketCap,
              b.marketCap,
              sortDirection,
            );
          default:
            break;
        }
        return sortDirection === 'asc' ? cmp : -cmp;
      });
    };

    const entries = filterPerpTokenSelectorSpotItemsByVolume({
      items: mappedEntries,
      getVolume24h: (e) => e.volume24h,
    });
    const sortedEntries = sortEntries(entries);
    const sortedFavoriteEntries = sortEntries(mappedEntries);

    const result = sortedEntries.map((e) => e.item);
    const favoriteResult = sortedFavoriteEntries.map((e) => e.item);
    if (perfStartTime !== undefined) {
      markTokenSelectorPerfMeasure(perfStartTime, {
        layout: 'desktop',
        phase: 'spot-sort',
        sortField,
        sortDirection,
        spotCount: spotUniverses.length,
        resultCount: result.length,
        volumeFilteredCount: spotUniverses.length - result.length,
      });
    }

    return {
      spotSortedList: result,
      spotFavoriteSortedList: favoriteResult,
    };
  }, [
    spotUniverses,
    selectorConfig?.field,
    selectorConfig?.direction,
    spotPriceSnapshot,
    spotMarketCaps,
  ]);

  const activeDynamicTabUserSort = isPerpTokenSelectorDynamicTabUserSort({
    activeTab: displayActiveTab,
    sortSource: selectorConfig?.sortSource,
    sortSourceTab: selectorConfig?.sortSourceTab,
  });
  const dynamicSortAssetCtxsByDex = activeDynamicTabUserSort
    ? assetCtxsByDex
    : undefined;
  const activeFavoritesTabUserSort = isPerpTokenSelectorFavoritesTabUserSort({
    activeTab: displayActiveTab,
    sortSource: selectorConfig?.sortSource,
    sortSourceTab: selectorConfig?.sortSourceTab,
  });

  // Layer 2: filter — cheap O(n); only dynamic user sort sorts the filtered
  // dynamic-token subset against live values.
  // Tab switches, search, and favorites changes only reach here.
  // perpSortedList reference is stable unless sort config changes, so ListView
  // bails out of re-rendering rows when spot WS updates trigger a component render.
  const activeTabData = useMemo(() => {
    const perfStartTime = startTokenSelectorPerfMeasure();
    const sortField = selectorConfig?.field ?? '';
    const sortDirection = selectorConfig?.direction ?? 'desc';

    let result: ITokenSelectorListItem[];

    if (isPerpTokenSelectorSpotTab(displayPrimaryTab)) {
      result = filterPerpTokenSelectorSpotItemsBySearch({
        items: spotSortedList,
        searchQuery,
        tokenSearchAliases,
      });
    } else if (isPerpTokenSelectorFavoritesTab(displayPrimaryTab)) {
      result = getTokenSelectorFavoriteItems({
        favoriteItems,
        favoritesOrder: favoritesOrder.sequence,
        perpItems: perpSortedList,
        // perp favorites follow the search-filtered assets atom, so spot
        // favorites must be search-filtered here too or unmatched rows
        // stay visible while searching
        spotItems: filterPerpTokenSelectorSpotItemsBySearch({
          items: spotFavoriteSortedList,
          searchQuery,
          tokenSearchAliases,
        }),
      });
      if (activeFavoritesTabUserSort && sortField) {
        result = sortTokenSelectorFavoriteItems({
          items: result,
          sortField,
          sortDirection,
          getSortEntry: (item, order) =>
            getTokenSelectorFavoriteSortEntry({
              item,
              order,
              spotPriceSnapshot,
              spotMarketCaps,
              perpAssetCtxsByDex: ctxSnapshotRef.current,
              computePerpSortValues: computeSortValues,
            }),
        });
      }
    } else if (isPerpTokenSelectorPerpsTab(displayActiveTab)) {
      result = perpSortedList;
    } else {
      const dynamicTab = categoryTabs.find((t) => t.tabId === displayActiveTab);
      if (dynamicTab) {
        const dynamicItems = getPerpTokenSelectorDynamicTabItems({
          items: perpSortedList,
          tokens: dynamicTab.tokens,
          filteredQuery: searchQuery,
        });
        if (activeDynamicTabUserSort && sortField) {
          result = dynamicItems
            .map((item, index) => {
              const asset = assetsByDex?.[item.dexIndex]?.[item.index];
              const normalizedAssetId =
                item.assetId === undefined
                  ? undefined
                  : toCtxIndex(item.assetId, item.dexIndex);
              const assetCtx =
                normalizedAssetId !== undefined
                  ? dynamicSortAssetCtxsByDex?.[item.dexIndex]?.[
                      normalizedAssetId
                    ]
                  : undefined;
              return {
                item,
                index,
                sortEntry: asset
                  ? {
                      asset,
                      sortValues: computeSortValues(assetCtx),
                    }
                  : undefined,
              };
            })
            .toSorted((a, b) => {
              if (!a.sortEntry || !b.sortEntry) {
                return a.index - b.index;
              }
              return sortCompare(a.sortEntry, b.sortEntry) || a.index - b.index;
            })
            .map(({ item }) => item);
        } else {
          result = dynamicItems;
        }
      } else {
        result = perpSortedList;
      }
    }

    if (perfStartTime !== undefined) {
      markTokenSelectorPerfMeasure(perfStartTime, {
        layout: 'desktop',
        phase: 'active-tab',
        activeTab: displayActiveTab,
        primaryTab: displayPrimaryTab,
        sortField,
        sortDirection,
        perpCount: perpSortedList.length,
        spotCount: spotSortedList.length,
        resultCount: result.length,
        searchQueryLength: searchQuery.length,
        dynamicTabCount: categoryTabs.length,
      });
    }

    return result;
  }, [
    displayActiveTab,
    displayPrimaryTab,
    activeDynamicTabUserSort,
    activeFavoritesTabUserSort,
    assetsByDex,
    categoryTabs,
    computeSortValues,
    dynamicSortAssetCtxsByDex,
    favoritesOrder.sequence,
    favoriteItems,
    perpSortedList,
    sortCompare,
    spotFavoriteSortedList,
    spotMarketCaps,
    spotPriceSnapshot,
    spotSortedList,
    searchQuery,
    tokenSearchAliases,
    selectorConfig?.direction,
    selectorConfig?.field,
  ]);

  useEffect(() => {
    void prewarmPerpsTokenSelectorImages(activeTabData, {
      tokenSizes: ['sm', 'md'],
    });
  }, [activeTabData]);

  usePerpActiveTabValidation({
    activeTab,
    setActiveTab: updateActiveTab,
    assetsByDex,
    dynamicTabs: dynamicTabsRaw,
    visibleTabs,
  });

  const keyExtractor = useCallback(
    (item: ITokenSelectorListItem) => getTokenSelectorListItemKey(item),
    [],
  );
  const keyboardResultsReady = inputQuery === searchQuery;
  const selectionMatchesResults =
    keyboardSelection?.query === searchQuery &&
    keyboardSelection?.tab === displayActiveTab;
  const selectedKeyIndex = selectionMatchesResults
    ? activeTabData.findIndex(
        (item) => keyExtractor(item) === keyboardSelection.key,
      )
    : -1;
  const keyboardSelectedIndex =
    !platformEnv.isNative && keyboardResultsReady && activeTabData.length
      ? Math.max(
          0,
          selectedKeyIndex >= 0
            ? selectedKeyIndex
            : Math.min(
                selectionMatchesResults ? keyboardSelection.index : 0,
                activeTabData.length - 1,
              ),
        )
      : -1;
  const keyboardSelectedKey =
    keyboardSelectedIndex >= 0
      ? keyExtractor(activeTabData[keyboardSelectedIndex])
      : undefined;
  const rowHeight = isSidebar
    ? TOKEN_SELECTOR_SIDEBAR_ROW_HEIGHT
    : TOKEN_SELECTOR_DESKTOP_ROW_HEIGHT;
  const scrollToKeyboardItem = useCallback(
    (index: number) => {
      const item = activeTabData[index];
      const coin = item?.spotUniverse?.name ?? item?.tokenName;
      const row = coin ? keyboardRowRefs.current.get(coin) : undefined;
      pendingKeyboardScroll.current = undefined;
      if (row) {
        row.scrollIntoView({ block: 'nearest' });
      } else if (coin) {
        pendingKeyboardScroll.current = coin;
        // Mount virtualized targets before their actual bounds are scrolled.
        listRef.current?.scrollToOffset?.({
          offset: Math.max(0, (index - 3) * rowHeight),
          animated: false,
        });
      }
    },
    [activeTabData, rowHeight],
  );
  useEffect(() => {
    if (!keyboardSelectedKey) return;
    if (
      selectionMatchesResults &&
      keyboardSelection.key === keyboardSelectedKey &&
      keyboardSelection.index === keyboardSelectedIndex
    ) {
      return;
    }
    // A removed favorite keeps its position, or falls back to the new last row.
    if (
      (!selectionMatchesResults || selectedKeyIndex < 0) &&
      (!isSidebar ||
        (searchInputRef.current &&
          document.activeElement === searchInputRef.current))
    ) {
      scrollToKeyboardItem(keyboardSelectedIndex);
    }
    setKeyboardSelection({
      key: keyboardSelectedKey,
      index: keyboardSelectedIndex,
      query: searchQuery,
      tab: displayActiveTab,
    });
  }, [
    displayActiveTab,
    keyboardSelectedIndex,
    keyboardSelectedKey,
    keyboardSelection,
    isSidebar,
    scrollToKeyboardItem,
    searchQuery,
    selectedKeyIndex,
    selectionMatchesResults,
  ]);
  const handleMouseMove = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>) => {
      if (isSidebar) clearSidebarKeyboardHighlight();
      if (
        !keyboardResultsReady ||
        inputQueryRef.current !== searchQuery ||
        !(event.target instanceof Node)
      ) {
        return;
      }
      for (const [coin, row] of keyboardRowRefs.current) {
        if (row.contains(event.target)) {
          const index = activeTabData.findIndex(
            (item) => (item.spotUniverse?.name ?? item.tokenName) === coin,
          );
          if (index >= 0 && index !== keyboardSelectedIndex) {
            pendingKeyboardScroll.current = undefined;
            setKeyboardSelection({
              key: keyExtractor(activeTabData[index]),
              index,
              query: searchQuery,
              tab: displayActiveTab,
            });
          }
          break;
        }
      }
    },
    [
      activeTabData,
      clearSidebarKeyboardHighlight,
      isSidebar,
      displayActiveTab,
      keyExtractor,
      keyboardResultsReady,
      keyboardSelectedIndex,
      searchQuery,
    ],
  );
  const handleSearchInputChange = useCallback<
    NonNullable<IInputProps['onChange']>
  >(
    (event) => {
      if (isSidebar) setShowSidebarKeyboardHighlight(true);
      inputQueryRef.current = event.nativeEvent.text.trim().slice(0, 64);
      setInputQuery(inputQueryRef.current);
      pendingKeyboardScroll.current = undefined;
      setKeyboardSelection(undefined);
    },
    [isSidebar],
  );
  const handleSearchQueryChange = useCallback(
    (query: string) => {
      inputQueryRef.current = query.trim().slice(0, 64);
      setInputQuery(inputQueryRef.current);
      pendingKeyboardScroll.current = undefined;
      setKeyboardSelection(undefined);
      setSearchQuery(query);
    },
    [setSearchQuery],
  );
  const handleFavoriteShortcut = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (
        isImeComposingKeyboardEvent(event) ||
        !event.currentTarget.contains(event.target as Node)
      ) {
        return;
      }
      const keyboardEvent = event.nativeEvent;
      if (
        event.key.toLowerCase() === 's' &&
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        !event.shiftKey
      ) {
        event.preventDefault();
        event.stopPropagation();
        const inputTarget = keyboardEvent.target;
        const currentQuery =
          typeof HTMLInputElement !== 'undefined' &&
          inputTarget instanceof HTMLInputElement
            ? inputTarget.value.trim().slice(0, 64)
            : inputQueryRef.current;
        if (
          keyboardEvent.repeat ||
          keyboardSelectedIndex < 0 ||
          !keyboardResultsReady ||
          currentQuery !== searchQuery ||
          inputQueryRef.current !== searchQuery
        ) {
          return;
        }
        const item = activeTabData[keyboardSelectedIndex];
        const coin = item?.spotUniverse?.name ?? item?.tokenName;
        if (coin && !keyboardFavoritesPending.current.has(coin)) {
          keyboardFavoritesPending.current.add(coin);
          const isSpot = !!item.spotUniverse;
          const currentFavorites = isSpot ? spotFavorites : perpFavorites;
          const action = currentFavorites.favorites.includes(coin)
            ? 'remove'
            : 'add';
          if (!platformEnv.isExtensionUi) {
            const updateFavorites = (favorites: string[]) =>
              updateTokenSelectorFavoriteCoins({ favorites, coin, action })
                .favorites;
            if (isSpot) {
              setSpotFavorites((prev) => ({
                ...prev,
                favorites: updateFavorites(prev.favorites),
              }));
            } else {
              setPerpFavorites((prev) => ({
                ...prev,
                favorites: updateFavorites(prev.favorites),
              }));
            }
            setFavoritesOrder((prev) => ({
              sequence: reconcileTokenSelectorFavoritesOrder({
                sequence: prev.sequence,
                perpFavorites: isSpot
                  ? perpFavorites.favorites
                  : updateFavorites(perpFavorites.favorites),
                spotFavorites: isSpot
                  ? updateFavorites(spotFavorites.favorites)
                  : spotFavorites.favorites,
              }),
            }));
          }
          void backgroundApiProxy.serviceHyperliquid
            .updateTokenSelectorFavorite({
              mode: isSpot ? 'spot' : 'perp',
              coin,
              action: platformEnv.isExtensionUi ? 'toggle' : action,
            })
            .catch((error) => {
              console.error('Failed to update token favorite:', error);
            })
            .finally(() => {
              keyboardFavoritesPending.current.delete(coin);
            });
        }
      }
    },
    [
      activeTabData,
      keyboardResultsReady,
      keyboardSelectedIndex,
      searchQuery,
      perpFavorites,
      spotFavorites,
      setPerpFavorites,
      setSpotFavorites,
      setFavoritesOrder,
    ],
  );
  const handleKeyboardNavigation = useCallback<
    NonNullable<IInputProps['onKeyPress']>
  >(
    (event) => {
      if (isImeComposingKeyboardEvent(event)) return;
      const key = getKeyboardEventKey(event);
      const keyboardEvent = event.nativeEvent as Partial<KeyboardEvent>;
      const inputTarget = keyboardEvent.target;
      if (
        typeof HTMLInputElement !== 'undefined' &&
        inputTarget instanceof HTMLInputElement &&
        inputTarget.value.trim().slice(0, 64) !== inputQueryRef.current
      ) {
        inputQueryRef.current = inputTarget.value.trim().slice(0, 64);
        setInputQuery(inputQueryRef.current);
        pendingKeyboardScroll.current = undefined;
        setKeyboardSelection(undefined);
      }
      if (key === 'ArrowLeft' || key === 'ArrowRight') {
        if (
          keyboardEvent.metaKey ||
          keyboardEvent.ctrlKey ||
          keyboardEvent.altKey ||
          keyboardEvent.shiftKey
        ) {
          return;
        }
        event.preventDefault();
        const index = primaryTabs.findIndex(
          (tab) => tab.tabId === displayPrimaryTab,
        );
        const nextTab =
          primaryTabs[
            (index + (key === 'ArrowRight' ? 1 : -1) + primaryTabs.length) %
              primaryTabs.length
          ];
        if (nextTab) setPrimaryTab(nextTab.tabId);
        return;
      }
      if (key !== 'ArrowDown' && key !== 'ArrowUp') return;
      if (
        keyboardEvent.metaKey ||
        keyboardEvent.ctrlKey ||
        keyboardEvent.altKey ||
        keyboardEvent.shiftKey
      ) {
        return;
      }
      event.preventDefault();
      if (
        inputQueryRef.current !== searchQuery ||
        !keyboardResultsReady ||
        !activeTabData.length
      ) {
        return;
      }
      if (isSidebar) setShowSidebarKeyboardHighlight(true);
      let nextIndex: number;
      if (keyboardSelectedIndex < 0) {
        nextIndex = key === 'ArrowDown' ? 0 : activeTabData.length - 1;
      } else {
        nextIndex = Math.max(
          0,
          Math.min(
            activeTabData.length - 1,
            keyboardSelectedIndex + (key === 'ArrowDown' ? 1 : -1),
          ),
        );
      }
      const nextItem = activeTabData[nextIndex];
      setKeyboardSelection({
        key: keyExtractor(nextItem),
        index: nextIndex,
        query: searchQuery,
        tab: displayActiveTab,
      });
      scrollToKeyboardItem(nextIndex);
    },
    [
      activeTabData,
      displayActiveTab,
      displayPrimaryTab,
      isSidebar,
      keyExtractor,
      keyboardResultsReady,
      keyboardSelectedIndex,
      primaryTabs,
      scrollToKeyboardItem,
      searchQuery,
      setPrimaryTab,
    ],
  );
  const handleKeyboardSubmit = useCallback<
    NonNullable<IInputProps['onSubmitEditing']>
  >(
    (event) => {
      if (
        keyboardSubmitPending.current ||
        keyboardSelectedIndex < 0 ||
        !keyboardResultsReady ||
        inputQueryRef.current !== searchQuery ||
        event.nativeEvent.text.trim().slice(0, 64) !== searchQuery
      ) {
        return;
      }
      const item = activeTabData[keyboardSelectedIndex];
      const coin = item?.spotUniverse?.name ?? item?.tokenName;
      if (coin) {
        event.preventDefault();
        keyboardSubmitPending.current = true;
        void handleSelectToken(coin).finally(() => {
          keyboardSubmitPending.current = false;
        });
      }
    },
    [
      activeTabData,
      handleSelectToken,
      keyboardResultsReady,
      keyboardSelectedIndex,
      searchQuery,
    ],
  );
  const desktopListLayout = useMemo((): 'perp' | 'spot' | 'mixed' => {
    if (isPerpTokenSelectorSpotTab(displayPrimaryTab)) {
      return 'spot';
    }
    if (isPerpTokenSelectorFavoritesTab(displayPrimaryTab)) {
      const hasSpot = activeTabData.some((item) => item.spotUniverse);
      const hasPerp = activeTabData.some((item) => !item.spotUniverse);
      if (hasSpot && hasPerp) {
        return 'mixed';
      }
      if (hasSpot) {
        return 'spot';
      }
    }
    return 'perp';
  }, [activeTabData, displayPrimaryTab]);
  const getRowDesktopLayout = useCallback(
    (item: ITokenSelectorListItem): 'perp' | 'spot' | 'mixed' => {
      if (desktopListLayout === 'mixed') {
        return 'mixed';
      }
      return item.spotUniverse ? 'spot' : 'perp';
    },
    [desktopListLayout],
  );

  // In the idle sidebar the browser owns hover; a default Enter target is not a highlight.
  const useKeyboardHighlight = !isSidebar || showSidebarKeyboardHighlight;
  const renderItem = useCallback(
    ({ item: mockedToken }: { item: ITokenSelectorListItem }) => (
      <PerpTokenSelectorRow
        mockedToken={mockedToken}
        onPress={handleSelectToken}
        skipMarkRequired
        desktopLayout={isSidebar ? 'sidebar' : getRowDesktopLayout(mockedToken)}
        isCurrentMarket={
          sidebarMarket?.mode ===
            (mockedToken.spotUniverse ? 'spot' : 'perp') &&
          sidebarMarket.coin ===
            (mockedToken.spotUniverse?.name ?? mockedToken.tokenName)
        }
        isKeyboardSelected={
          useKeyboardHighlight
            ? keyExtractor(mockedToken) === keyboardSelectedKey
            : undefined
        }
        registerKeyboardRow={registerKeyboardRow}
      />
    ),
    [
      getRowDesktopLayout,
      isSidebar,
      sidebarMarket,
      handleSelectToken,
      keyExtractor,
      keyboardSelectedKey,
      useKeyboardHighlight,
      registerKeyboardRow,
    ],
  );

  const hasPerpTokenDataLoaded = useMemo(
    () => Boolean(assetsByDex?.some((assets) => assets?.length > 0)),
    [assetsByDex],
  );
  const isFavoritesTab = isPerpTokenSelectorFavoritesTab(displayPrimaryTab);
  const showFavoritesEmpty =
    isFavoritesTab &&
    !searchQuery &&
    isFavoritesReady &&
    hasPerpTokenDataLoaded &&
    favoriteItems.length === 0;
  const isFavoritesLoading =
    isFavoritesTab && !searchQuery && !isFavoritesReady;

  const showSidebarLoading =
    isSidebar &&
    activeTabData.length === 0 &&
    (isPerpTokenSelectorSpotTab(displayPrimaryTab)
      ? spotLoading
      : !searchQuery && (!hasPerpTokenDataLoaded || isFavoritesLoading));

  const listEmptyComponent = useMemo(() => {
    if (isPerpTokenSelectorSpotTab(displayPrimaryTab) && spotLoading) {
      return (
        <YStack p="$4" alignItems="center">
          <Spinner size="small" />
        </YStack>
      );
    }
    if (showFavoritesEmpty) {
      return (
        <FavoritesEmptyState
          assetsByDex={assetsByDex}
          singleColumn={isSidebar}
        />
      );
    }
    let emptyMessageId: ETranslations = ETranslations.dexmarket_details_nodata;
    if (searchQuery) {
      emptyMessageId = ETranslations.perp_token_selector_empty;
    } else if (
      (!isPerpTokenSelectorSpotTab(displayPrimaryTab) &&
        !hasPerpTokenDataLoaded) ||
      isFavoritesLoading
    ) {
      emptyMessageId = ETranslations.perp_token_selector_loading;
    }
    return (
      <XStack p="$4" justifyContent="center">
        <SizableText size="$bodySm" color="$textSubdued">
          {intl.formatMessage({
            id: emptyMessageId,
          })}
        </SizableText>
      </XStack>
    );
  }, [
    displayPrimaryTab,
    spotLoading,
    showFavoritesEmpty,
    assetsByDex,
    isSidebar,
    searchQuery,
    hasPerpTokenDataLoaded,
    isFavoritesLoading,
    intl,
  ]);

  const CategoryTabBar = isSidebar ? PerpScrollableTabBar : ScrollView;
  const tokenTable = (
    <YStack flex={1} width="100%" minWidth={0} minHeight={0} overflow="hidden">
      <YStack flexShrink={0}>
        <TokenListHeader layoutMode={desktopListLayout} isSidebar={isSidebar} />
      </YStack>
      {showSidebarLoading ? (
        <SidebarLoadingRows />
      ) : (
        <YStack flex={1} minWidth={0} minHeight={0} position="relative">
          <ListView
            ref={listRef}
            showsVerticalScrollIndicator={false}
            keyExtractor={keyExtractor}
            estimatedItemSize={rowHeight}
            windowSize={5}
            initialNumToRender={TOKEN_SELECTOR_DESKTOP_RENDER_BATCH_SIZE}
            maxToRenderPerBatch={TOKEN_SELECTOR_DESKTOP_RENDER_BATCH_SIZE}
            data={activeTabData}
            renderItem={renderItem}
            ListEmptyComponent={listEmptyComponent}
            contentContainerStyle={{
              paddingBottom: 10,
            }}
          />
          {isSidebar ? <PerpOverlayScrollbar scrollRef={listRef} /> : null}
        </YStack>
      )}
    </YStack>
  );
  let listBody = tokenTable;
  if (isSidebar && activeTabData.length === 0 && !showSidebarLoading) {
    listBody = <ScrollView>{listEmptyComponent}</ScrollView>;
  } else if (showFavoritesEmpty) {
    listBody = <FavoritesEmptyState assetsByDex={assetsByDex} />;
  }
  const content = (
    <YStack flex={isSidebar ? 1 : undefined} minHeight={0}>
      <YStack flex={isSidebar ? 1 : undefined} minHeight={0} gap="$1">
        <XStack
          {...(isSidebar ? TOKEN_SELECTOR_SIDEBAR_PADDING : { px: '$2' })}
          pt="$2"
        >
          <SearchBar
            testID={PerpTestIDs.TokenSelectorSearch}
            size={isSidebar ? 'small' : 'medium'}
            addOnsItemProps={
              isSidebar
                ? { borderTopLeftRadius: 0, borderBottomLeftRadius: 0 }
                : undefined
            }
            containerProps={{
              borderRadius: isSidebar ? '$4' : '$2',
              mx: isSidebar ? undefined : '$2',
              mt: '$2',
              flex: 1,
            }}
            autoFocus={!isSidebar}
            onFocus={platformEnv.isNative ? undefined : handleSearchFocus}
            placeholder={intl.formatMessage({
              id: ETranslations.global_search_asset,
            })}
            onChangeText={
              platformEnv.isNative ? setSearchQuery : handleSearchQueryChange
            }
            onChange={
              platformEnv.isNative ? undefined : handleSearchInputChange
            }
            onKeyPress={
              platformEnv.isNative ? undefined : handleKeyboardNavigation
            }
            onSubmitEditing={
              platformEnv.isNative ? undefined : handleKeyboardSubmit
            }
            // value={searchQuery} // keep value undefined to make debounce works
          />
        </XStack>
        <XStack
          h={
            isSidebar ? PERP_LAYOUT_CONFIG.desktop.panelHeaderHeight : undefined
          }
          flexShrink={0}
          borderBottomWidth="$px"
          borderBottomColor="$borderSubdued"
          bg={isSidebar ? undefined : '$bg'}
        >
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            bounces={false}
            width="100%"
            contentContainerStyle={{ minWidth: '100%' }}
          >
            <XStack
              minWidth="100%"
              {...(isSidebar ? TOKEN_SELECTOR_SIDEBAR_PADDING : undefined)}
              gap={isSidebar ? '$6' : undefined}
              role={isSidebar ? 'tablist' : undefined}
            >
              {primaryTabs.map((tab: IPerpDynamicTab) => (
                <PrimaryTabItem
                  key={tab.tabId}
                  id={tab.tabId}
                  name={tab.name}
                  isFocused={displayPrimaryTab === tab.tabId}
                  isSidebar={isSidebar}
                  onPress={setPrimaryTab}
                />
              ))}
            </XStack>
          </ScrollView>
        </XStack>
        <YStack
          height={isSidebar ? undefined : DESKTOP_TOKEN_SELECTOR_BODY_HEIGHT}
          flex={isSidebar ? 1 : undefined}
          minHeight={0}
          gap="$1"
        >
          {showCategoryTabs ? (
            <XStack
              bg={isSidebar ? undefined : '$bg'}
              px={isSidebar ? '$2' : undefined}
              flexShrink={0}
            >
              <CategoryTabBar
                testID="perp-selector-category-tabs-scroll"
                horizontal
                showsHorizontalScrollIndicator={false}
                bounces={false}
                width="100%"
                contentContainerStyle={{ minWidth: '100%' }}
              >
                <XStack
                  minWidth="100%"
                  pl="$2"
                  pr={isSidebar ? '$2' : '$4'}
                  py="$1.5"
                  gap={isSidebar ? '$1' : '$2'}
                >
                  {categoryTabs.map((tab: IPerpDynamicTab) => (
                    <CategoryTabItem
                      key={tab.tabId}
                      id={tab.tabId}
                      name={tab.name}
                      isFocused={displayActiveTab === tab.tabId}
                      onPress={setActiveTab}
                    />
                  ))}
                </XStack>
              </CategoryTabBar>
            </XStack>
          ) : null}
          <YStack flex={1} minHeight={0}>
            {listBody}
          </YStack>
        </YStack>
      </YStack>
      {!platformEnv.isNative ? (
        <SizableText
          role="status"
          aria-live="polite"
          aria-atomic
          position="absolute"
          width={1}
          height={1}
          overflow="hidden"
          opacity={0}
        >
          {activeTabData[keyboardSelectedIndex]?.spotUniverse?.displayName ??
            activeTabData[keyboardSelectedIndex]?.tokenName ??
            ''}
        </SizableText>
      ) : null}
      {!platformEnv.isNative && !isSidebar ? (
        <XStack
          px="$4"
          py="$2"
          gap="$4"
          alignItems="center"
          flexWrap="wrap"
          flexShrink={0}
          borderTopWidth="$px"
          borderTopColor="$borderSubdued"
        >
          <XStack gap="$1" opacity={keyboardSelectedIndex < 0 ? 0.5 : 1}>
            <Badge badgeSize="sm">
              <Badge.Text color="$text">↑↓</Badge.Text>
            </Badge>
          </XStack>
          <XStack gap="$1.5" alignItems="center">
            <Badge badgeSize="sm">
              <Badge.Text color="$text">←→</Badge.Text>
            </Badge>
            <SizableText size="$bodySm" color="$text">
              {intl.formatMessage({ id: ETranslations.global_switch })}
            </SizableText>
          </XStack>
          <XStack
            gap="$1.5"
            alignItems="center"
            opacity={keyboardSelectedIndex < 0 ? 0.5 : 1}
          >
            <Badge badgeSize="sm">
              <Badge.Text color="$text">Enter</Badge.Text>
            </Badge>
            <SizableText size="$bodySm" color="$text">
              {intl.formatMessage({ id: ETranslations.dexmarket_select_token })}
            </SizableText>
          </XStack>
          <XStack
            gap="$1.5"
            alignItems="center"
            opacity={keyboardSelectedIndex < 0 ? 0.5 : 1}
          >
            <Badge badgeSize="sm">
              <Badge.Text color="$text">{`${shortcutsKeys.CmdOrCtrl}S`}</Badge.Text>
            </Badge>
            <SizableText size="$bodySm" color="$text">
              {intl.formatMessage({ id: ETranslations.global_favorites })}
            </SizableText>
          </XStack>
          <XStack gap="$1.5" alignItems="center">
            <Badge badgeSize="sm">
              <Badge.Text color="$text">Esc</Badge.Text>
            </Badge>
            <SizableText size="$bodySm" color="$text">
              {intl.formatMessage({ id: ETranslations.global_close })}
            </SizableText>
          </XStack>
        </XStack>
      ) : null}
    </YStack>
  );
  return (
    <DebugRenderTracker position="top-right" name="PerpTokenSelectorContent">
      {platformEnv.isNative ? (
        content
      ) : (
        <div
          style={{ display: 'contents' }}
          onPointerDownCapture={handlePointerDown}
          onMouseMoveCapture={handleMouseMove}
          onBlurCapture={isSidebar ? clearSidebarKeyboardHighlight : undefined}
          onClickCapture={focusSearchInput}
          onKeyDownCapture={handleFavoriteShortcut}
          onWheelCapture={cancelPendingKeyboardScroll}
        >
          {content}
        </div>
      )}
    </DebugRenderTracker>
  );
}

const PerpTokenSelectorContent = memo(BasePerpTokenSelectorContent);

function useTokenSelectorOpen(isOpen: boolean) {
  const actions = useHyperliquidActions();
  const selectorOwner = useId();
  useEffect(() => {
    if (!isOpen) return;
    const { setTokenSelectorOpen } = actions.current;
    setTokenSelectorOpen({ owner: selectorOwner, open: true });
    return () => {
      setTokenSelectorOpen({ owner: selectorOwner, open: false });
    };
  }, [actions, isOpen, selectorOwner]);
}

export function PerpTokenSelectorSidebar({
  collapsed = false,
  onCollapse,
}: {
  collapsed?: boolean;
  onCollapse?: () => void;
}) {
  const market = useActiveTradeDisplay();
  const intl = useIntl();
  const [{ routeFocused }] = useTradeRouteViewStateAtom();
  const collapseLabel = intl.formatMessage({
    id: ETranslations.shortcut_hide_sidebar,
  });
  const isActive = routeFocused && !collapsed;
  useTokenSelectorOpen(isActive);
  return (
    <>
      <XStack
        h={PERP_LAYOUT_CONFIG.desktop.panelHeaderHeight}
        justifyContent="space-between"
        flexShrink={0}
        {...TOKEN_SELECTOR_SIDEBAR_PADDING}
        borderBottomWidth="$px"
        borderBottomColor="$borderSubdued"
      >
        <SidebarTabItem
          name={intl.formatMessage({ id: ETranslations.global_market })}
        />
        {onCollapse ? (
          <IconButton
            alignSelf="center"
            testID={PerpTestIDs.CollapseMarketSidebar}
            icon="SidebarLeftArrowCustom"
            size="small"
            variant="tertiary"
            accessibilityLabel={collapseLabel}
            title={collapseLabel}
            tooltipProps={{ triggerAsChild: 'except-style' }}
            onPress={onCollapse}
          />
        ) : null}
      </XStack>
      <PerpTokenSelectorContent sidebarMarket={market} isActive={isActive} />
    </>
  );
}

function BasePerpTokenSelector() {
  const tradingUiMode = usePerpsTradingUiMode();
  const intl = useIntl();
  const [activePerpsAccount] = usePerpsActiveAccountAtom();
  const [isOpen, setIsOpen] = useState(false);
  const [contentGeneration, setContentGeneration] = useState(0);
  const isOpeningRef = useRef(false);
  const {
    displayName,
    baseName,
    coin: activeCoin,
    dexLabel,
    mode,
  } = useActiveTradeDisplay();
  const [builderFeeRate, setBuilderFeeRate] = useState<number | undefined>();
  const prewarmTokenSelectorImages = usePrewarmPerpsTokenSelectorImages();

  useEffect(() => {
    void backgroundApiProxy.simpleDb.perp
      .getExpectMaxBuilderFee()
      .then((fee) => {
        setBuilderFeeRate(fee);
      });
  }, []);
  useTokenSelectorOpen(isOpen);
  useEffect(() => {
    const handleTrayNavigate = () => setIsOpen(false);
    appEventBus.on(
      EAppEventBusNames.TrayActionWillNavigate,
      handleTrayNavigate,
    );
    return () => {
      appEventBus.off(
        EAppEventBusNames.TrayActionWillNavigate,
        handleTrayNavigate,
      );
    };
  }, []);
  const handleOpenChange = useCallback(
    (open: boolean) => {
      if (!open) {
        isOpeningRef.current = false;
        setIsOpen(false);
        return;
      }
      if (isOpen || isOpeningRef.current) {
        return;
      }
      isOpeningRef.current = true;
      void waitForTokenSelectorOpenPrewarm(
        Promise.resolve().then(() => prewarmTokenSelectorImages()),
      ).finally(() => {
        isOpeningRef.current = false;
      });
      defaultLogger.perp.tokenSelector.perpTokenSelectorOpen({
        tradingUiMode,
        currentToken: baseName,
        tradeMode: mode === 'spot' ? 'spot' : 'perp',
        walletType: activePerpsAccount.walletType ?? 'unknown',
      });
      setContentGeneration((generation) => generation + 1);
      setIsOpen(true);
    },
    [
      isOpen,
      prewarmTokenSelectorImages,
      baseName,
      mode,
      tradingUiMode,
      activePerpsAccount.walletType,
    ],
  );
  const closeOnBlur = useCallback(() => {
    isOpeningRef.current = false;
    setIsOpen(false);
  }, []);
  const pageFocused = useIsFocused();
  useEffect(() => {
    if (!pageFocused) closeOnBlur();
  }, [closeOnBlur, pageFocused]);
  useListenTabFocusState(ETabRoutes.Perp, (focused, hiddenByModal) => {
    if (!focused || hiddenByModal) closeOnBlur();
  });
  const triggerLabel = mode === 'spot' ? displayName : `${displayName}USDC`;
  const trigger = (
    <Badge
      testID={PerpTestIDs.TokenSelector}
      gap="$3"
      onHoverIn={
        platformEnv.isWeb && !isOpen
          ? () => {
              void prewarmTokenSelectorImages();
            }
          : undefined
      }
      bg="$bgApp"
      px="$2"
      py="$1.5"
      borderRadius="$full"
      cursor="default"
      minWidth={0}
      maxWidth={420}
      hoverStyle={{
        bg: '$bgHover',
      }}
      pressStyle={{
        bg: '$bgActive',
      }}
    >
      <Token
        size="md"
        borderRadius="$full"
        {...(mode === 'spot'
          ? { tokenImageUri: getHyperliquidTokenImageUrl(baseName) }
          : {
              tokenImageUris: getHyperliquidTokenImageUris(activeCoin),
            })}
        fallbackIcon="CryptoCoinOutline"
      />

      {/* Token Name */}
      <SizableText
        size="$heading2xl"
        numberOfLines={1}
        minWidth={0}
        flexShrink={1}
      >
        {triggerLabel}
      </SizableText>
      <TradingModeBadge isSpot={mode === 'spot'} />
      <PerpDexBadge dexLabel={dexLabel} testID={PerpTestIDs.ActiveDexBadge} />
      {builderFeeRate === 0 ? (
        <Tooltip
          placement="bottom"
          renderTrigger={
            <Badge badgeType="success" badgeSize="sm">
              {intl.formatMessage({
                id: ETranslations.perp_0_fee,
              })}
            </Badge>
          }
          renderContent={
            <SizableText size="$bodySm">
              {intl.formatMessage({
                id: ETranslations.perps_0_fee_desc,
              })}
            </SizableText>
          }
        />
      ) : null}
      <Icon name="ChevronBottomOutline" size="$4" />
    </Badge>
  );
  const content = (
    <Popover
      title={intl.formatMessage({
        id: ETranslations.dexmarket_select_token,
      })}
      floatingPanelProps={{
        width: DESKTOP_TOKEN_SELECTOR_PANEL_WIDTH,
      }}
      open={isOpen}
      onOpenChange={handleOpenChange}
      placement="bottom-start"
      renderTrigger={trigger}
      renderContent={<PerpTokenSelectorContent key={contentGeneration} />}
    />
  );
  return (
    <DebugRenderTracker name="PerpTokenSelector">{content}</DebugRenderTracker>
  );
}

export const PerpTokenSelector = memo(BasePerpTokenSelector);

// Leaf: the ONLY node that subscribes to the live asset ctx. A price tick
// re-renders just this percentage text — the symbol label, the chevron, and
// the token-selector trigger layout stay put (they don't subscribe).
const PerpTickerChangeLeaf = memo(
  ({ coin, mode }: { coin: string; mode: string }) => {
    const {
      assetCtx,
      source: assetCtxSource,
      cacheAgeMs,
    } = usePerpsActiveAssetCtxDisplay(coin);
    const [spotAssetCtx] = useSpotActiveAssetCtxAtom();
    const spotCtxForActiveCoin =
      spotAssetCtx?.coin === coin ? spotAssetCtx.ctx : undefined;
    const change24hPercent =
      mode === 'spot'
        ? spotCtxForActiveCoin?.change24hPercent
        : assetCtx?.ctx?.change24hPercent;
    const hasChange24hPercent =
      change24hPercent !== undefined && Number.isFinite(change24hPercent);

    useEffect(() => {
      tracePerpsMobileLayout('tokenSelector.mobile.state', {
        coin,
        mode,
        change24hPercent,
        assetCtxSource,
        cacheAgeMs,
      });
    }, [assetCtxSource, cacheAgeMs, change24hPercent, coin, mode]);

    if (!hasChange24hPercent) {
      return (
        <SizableText fontSize={10} color="$textSubdued" alignSelf="center">
          --
        </SizableText>
      );
    }
    return (
      <NumberSizeableText
        style={{ fontSize: 10 }}
        alignSelf="center"
        color={change24hPercent < 0 ? '$red11' : '$green11'}
        formatter="priceChange"
        formatterOptions={{
          showPlusMinusSigns: true,
        }}
      >
        {change24hPercent}
      </NumberSizeableText>
    );
  },
);
PerpTickerChangeLeaf.displayName = 'PerpTickerChangeLeaf';

const BasePerpTokenSelectorMobileView = memo(
  ({
    onPressTokenSelector,
    displayLabel,
    coin,
    mode,
  }: {
    onPressTokenSelector: () => void;
    displayLabel: string;
    coin: string;
    mode: string;
  }) => {
    return (
      <DebugRenderTracker name="BasePerpTokenSelectorMobileView">
        <XStack
          testID={PerpTestIDs.TokenSelectorMobile}
          gap="$1"
          bg="$bgApp"
          justifyContent="center"
          alignItems="center"
          onPress={onPressTokenSelector}
          hitSlop={NATIVE_HIT_SLOP}
        >
          <SizableText size="$headingLg">{displayLabel}</SizableText>
          <PerpTickerChangeLeaf coin={coin} mode={mode} />
          <Icon name="ChevronTriangleDownSmallSolid" size="$5" />
        </XStack>
      </DebugRenderTracker>
    );
  },
);
BasePerpTokenSelectorMobileView.displayName = 'BasePerpTokenSelectorMobileView';
function BasePerpTokenSelectorMobile() {
  const navigation = useAppNavigation();
  const isSplitMainActive = useIsSplitMainActive();
  const prewarmTokenSelectorImages = usePrewarmPerpsTokenSelectorImages();
  const isOpeningRef = useRef(false);
  // Only low-frequency fields here (coin/displayName/mode change on coin
  // switch). The live ctx subscription now lives in PerpTickerChangeLeaf, so
  // this component — and the memoized view shell — no longer re-render on
  // every price tick.
  const { coin, displayName, mode } = useActiveTradeDisplay();

  const displayLabel = mode === 'spot' ? displayName : `${displayName}USDC`;

  const onPressTokenSelector = useCallback(() => {
    if (isOpeningRef.current) {
      return;
    }
    isOpeningRef.current = true;
    void waitForTokenSelectorOpenPrewarm(
      Promise.resolve().then(() =>
        Promise.allSettled([
          preloadPerpsMobileTokenSelectorPage(),
          prewarmTokenSelectorImages(),
        ]),
      ),
    ).finally(() => {
      isOpeningRef.current = false;
    });
    const openTokenSelector = isSplitMainActive
      ? navigation.pushFullModal
      : navigation.pushModal;
    openTokenSelector(EModalRoutes.PerpModal, {
      screen: EModalPerpRoutes.MobileTokenSelector,
    });
  }, [isSplitMainActive, navigation, prewarmTokenSelectorImages]);

  return (
    <BasePerpTokenSelectorMobileView
      onPressTokenSelector={onPressTokenSelector}
      displayLabel={displayLabel}
      coin={coin}
      mode={mode}
    />
  );
}

export const PerpTokenSelectorMobile = memo(BasePerpTokenSelectorMobile);
