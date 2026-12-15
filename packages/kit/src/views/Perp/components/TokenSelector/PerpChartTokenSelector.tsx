import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useIsFocused } from '@react-navigation/native';
import { useIntl } from 'react-intl';

import {
  Divider,
  Icon,
  Popover,
  ScrollView,
  SearchBar,
  SizableText,
  Spinner,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type {
  IElement,
  IInputProps,
  IScrollViewRef,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { Token } from '@onekeyhq/kit/src/components/Token';
import { TradingModeBadge } from '@onekeyhq/kit/src/components/TradingModeBadge';
import {
  getOwnerWindow,
  isHTMLElement,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/web/ownerWindow';
import useListenTabFocusState from '@onekeyhq/kit/src/hooks/useListenTabFocusState';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { usePerpsAllAssetCtxsAtom } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms';
import { PerpDexBadge } from '@onekeyhq/kit/src/views/Market/components/PerpsBadges';
import {
  spotAssetCtxsMapAtom,
  usePerpTokenFavoritesPersistAtom,
  usePerpsFavoritesOrderPersistAtom,
  useSpotTokenFavoritesPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type { ISpotAssetCtxsMap } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { toPlainErrorObject } from '@onekeyhq/shared/src/errors/utils/errorUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { ETabRoutes } from '@onekeyhq/shared/src/routes';
import {
  getKeyboardEventKey,
  isImeComposingKeyboardEvent,
} from '@onekeyhq/shared/src/utils/imeUtils';
import { toCtxIndex } from '@onekeyhq/shared/src/utils/perpsDexUtils';
import { sortTokenSelectorFavoritesBySequence } from '@onekeyhq/shared/src/utils/perpsTokenSelectorFavorites';
import type { ITokenSelectorFavoriteOrderEntry } from '@onekeyhq/shared/src/utils/perpsTokenSelectorFavorites';
import {
  findTokensByAlias,
  formatSpotPairDisplayName,
  getHyperliquidTokenImageUris,
  getHyperliquidTokenImageUrl,
  isSpotInstrument,
  parseDexCoin,
} from '@onekeyhq/shared/src/utils/perpsUtils';
import type { ITokenSearchAliases } from '@onekeyhq/shared/src/utils/perpsUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import type {
  IPerpsAssetCtx,
  IPerpsUniverse,
  ISpotUniverse,
} from '@onekeyhq/shared/types/hyperliquid';

import {
  filterPerpTokenSelectorSpotItemsBySearch,
  filterPerpTokenSelectorSpotItemsByVolume,
  getSpotTokenSelectorVolume24h,
} from '../../utils/tokenSelectorTabs';

import type { IPerpTokenSelection } from './PerpTokenSelector';
import type { IPerpsChartInstrumentDisplay } from '../../hooks/usePerpsChartInstrument';

// The trigger's height. The search field, 2px taller with its border, opens
// over it, with its top this far below the trigger's.
const TRIGGER_HEIGHT = 28;
const SEARCH_FIELD_HEIGHT = TRIGGER_HEIGHT + 2;
const SEARCH_FIELD_TOP = 4;
// Next to the list: the search field and the divider.
const SEARCH_ROW_HEIGHT = SEARCH_FIELD_HEIGHT + 1;
// Wide enough for a sub-DEX pair with its dex and mode badges.
const PANEL_WIDTH = 240;
const ROW_HEIGHT = 32;
const LIST_PADDING = 4;
const MAX_LIST_HEIGHT = ROW_HEIGHT * 9 + LIST_PADDING * 2;
const MIN_LIST_HEIGHT = ROW_HEIGHT * 3 + LIST_PADDING * 2;
// The popover's gap to the window's bottom edge.
const VIEWPORT_PADDING = 8;
// A query narrows the list quickly; past this it would only be scrolled.
const MAX_ITEMS = 50;
// How old the spot volumes that decide which pairs are offered may be. Nothing
// streams them while no spot market is in view, so older ones are fetched
// again as the compare dialog or the picker's search opens.
export const SPOT_VOLUME_MAX_AGE_MS = timerUtils.getTimeDurationMs({
  minute: 1,
});

export type IPerpChartTokenItem = IPerpTokenSelection & {
  label: string;
  dexLabel?: string;
  tokenImageUris: string[];
  /** The size decimals its price precision follows from. */
  szDecimals?: number;
};

export interface IPerpChartTokenUniverse {
  perpsByDex: IPerpsUniverse[][];
  spot: ISpotUniverse[];
  /** The volumes that decide which spot pairs a query can find. */
  spotAssetCtxs: ISpotAssetCtxsMap;
  aliases?: ITokenSearchAliases;
}

// Labels as the panel's own header shows them.
function toPerpItem(asset: IPerpsUniverse): IPerpChartTokenItem {
  const { displayName, dexLabel } = parseDexCoin(asset.name);
  return {
    mode: 'perp',
    coin: asset.name,
    label: `${displayName}USDC`,
    dexLabel,
    tokenImageUris: getHyperliquidTokenImageUris(asset.name),
    szDecimals: asset.szDecimals,
  };
}

function toSpotItem(universe: ISpotUniverse): IPerpChartTokenItem {
  return {
    mode: 'spot',
    coin: universe.name,
    label: formatSpotPairDisplayName(universe.baseName, universe.quoteName),
    tokenImageUris: [getHyperliquidTokenImageUrl(universe.baseName)],
    szDecimals: universe.baseSzDecimals,
  };
}

/**
 * Without a query: the favorites in the favorites bar's order, then the perps
 * by 24h volume, as the token selector lists them. With one: the perps and
 * spot pairs it matches, those whose label starts with it first. Only the spot
 * pairs the token selector offers are listed: those trading enough for its
 * spot list and the favorites, which it lists whatever they trade.
 */
export function getPerpChartTokenItems({
  universe,
  assetCtxsByDex,
  query,
  perpFavorites,
  spotFavorites,
  favoritesOrder,
  onlyMode,
  fullCatalog = false,
}: {
  universe: IPerpChartTokenUniverse;
  /** The volumes to rank the perps by. */
  assetCtxsByDex: IPerpsAssetCtx[][];
  query: string;
  perpFavorites: string[];
  spotFavorites: string[];
  favoritesOrder: ITokenSelectorFavoriteOrderEntry[];
  /** Only the perps or the spot pairs, picked before the list is cut. */
  onlyMode?: IPerpChartTokenItem['mode'];
  /** The compare dialog lists every row past the picker cap, and spot pairs with no mode picked. */
  fullCatalog?: boolean;
}): IPerpChartTokenItem[] {
  const isListed = (item: IPerpChartTokenItem) =>
    !onlyMode || item.mode === onlyMode;
  const perps = universe.perpsByDex
    .flatMap((assets, dexIndex) =>
      assets
        .filter((asset) => !asset.isDelisted)
        .map((asset) => ({
          item: toPerpItem(asset),
          volume:
            Number(
              assetCtxsByDex[dexIndex]?.[toCtxIndex(asset.assetId, dexIndex)]
                ?.dayNtlVlm,
            ) || 0,
        })),
    )
    .toSorted((a, b) => b.volume - a.volume)
    .map(({ item }) => item);
  const search = query.trim().toLowerCase();
  const spotVolume = (pair: ISpotUniverse) =>
    getSpotTokenSelectorVolume24h(universe.spotAssetCtxs[pair.name]);
  const getTradedSpot = () =>
    filterPerpTokenSelectorSpotItemsByVolume({
      items: universe.spot,
      getVolume24h: spotVolume,
    });
  if (search) {
    const aliasMatches = new Set(findTokensByAlias(search, universe.aliases));
    const tradedSpot = new Set(getTradedSpot());
    const favoriteSpot = new Set(spotFavorites);
    const spot = filterPerpTokenSelectorSpotItemsBySearch({
      items: universe.spot
        .filter((pair) => tradedSpot.has(pair) || favoriteSpot.has(pair.name))
        .map((spotUniverse) => ({ spotUniverse })),
      searchQuery: search,
      tokenSearchAliases: universe.aliases,
    }).map(({ spotUniverse }) => toSpotItem(spotUniverse));
    const rank = (item: IPerpChartTokenItem) =>
      item.label.toLowerCase().startsWith(search) ? 0 : 1;
    const matches = [
      ...perps.filter(
        (item) =>
          item.coin.toLowerCase().includes(search) ||
          item.label.toLowerCase().includes(search) ||
          aliasMatches.has(item.coin),
      ),
      ...spot,
    ]
      .filter(isListed)
      .toSorted((a, b) => rank(a) - rank(b));
    return fullCatalog ? matches : matches.slice(0, MAX_ITEMS);
  }
  const perpByCoin = new Map(perps.map((item) => [item.coin, item]));
  const spotByCoin = new Map(universe.spot.map((pair) => [pair.name, pair]));
  const toEntries = (mode: IPerpChartTokenItem['mode'], coins: string[]) =>
    coins.map((coinName) => ({ mode, coinName }));
  const favorites = sortTokenSelectorFavoritesBySequence(
    [...toEntries('perp', perpFavorites), ...toEntries('spot', spotFavorites)],
    favoritesOrder,
  ).flatMap(({ mode, coinName }) => {
    const pair = spotByCoin.get(coinName);
    const item =
      mode === 'perp' ? perpByCoin.get(coinName) : pair && toSpotItem(pair);
    return item ? [item] : [];
  });
  const favoritePerps = new Set(perpFavorites);
  const favoriteSpot = new Set(spotFavorites);
  const items = favorites.filter(isListed);
  if (onlyMode !== 'spot') {
    items.push(...perps.filter((item) => !favoritePerps.has(item.coin)));
  }
  if (onlyMode === 'spot' || (fullCatalog && !onlyMode)) {
    items.push(
      ...getTradedSpot()
        .filter((pair) => !favoriteSpot.has(pair.name))
        .toSorted((a, b) => spotVolume(b) - spotVolume(a))
        .map(toSpotItem),
    );
  }
  return fullCatalog ? items : items.slice(0, MAX_ITEMS);
}

/**
 * The rows of a list that newer spot volumes reach while it is on screen.
 * Every row keeps its place, so none moves under the pointer or changes what
 * Enter picks: the pairs the newer volumes add go under the last row, up to
 * the row limit, and the pairs they no longer list stay. The next edit of the
 * query ranks all of them again.
 */
export function addLatePerpChartSpotItems({
  shown,
  refreshed,
}: {
  /** The rows on screen. */
  shown: IPerpChartTokenItem[];
  /** The same list by the newer volumes. */
  refreshed: IPerpChartTokenItem[];
}): IPerpChartTokenItem[] {
  const isSpot = (item: IPerpChartTokenItem) => item.mode === 'spot';
  const shownPairs = new Set(shown.filter(isSpot).map((item) => item.coin));
  const late = refreshed
    .filter((item) => isSpot(item) && !shownPairs.has(item.coin))
    .slice(0, Math.max(0, MAX_ITEMS - shown.length));
  return late.length ? [...shown, ...late] : shown;
}

/**
 * Already cached by the Perps page, so both resolve at once, unless the spot
 * volumes must be at most `spotVolumeMaxAgeMs` old and are not: they and the
 * spot pairs are fetched again first. Only `universe` waits for that; `perps`
 * is the catalog without its spot pairs, for a list of perps alone.
 */
export function startPerpChartTokenUniverseLoad({
  spotVolumeMaxAgeMs,
}: {
  spotVolumeMaxAgeMs?: number;
} = {}): Record<'perps' | 'universe', Promise<IPerpChartTokenUniverse>> {
  const { serviceHyperliquid } = backgroundApiProxy;
  const loadPerps = async (): Promise<IPerpChartTokenUniverse> => {
    const [{ universesByDex }, aliases] = await Promise.all([
      serviceHyperliquid.getTradingUniverse(),
      serviceHyperliquid.getTokenSearchAliases(),
    ]);
    return { perpsByDex: universesByDex, spot: [], spotAssetCtxs: {}, aliases };
  };
  const loadSpot = async () => {
    // As of this opening, so the results hold still as the volumes tick.
    const spotAssetCtxs =
      spotVolumeMaxAgeMs === undefined
        ? await spotAssetCtxsMapAtom.get()
        : await serviceHyperliquid.getRecentSpotAssetCtxsMap({
            maxAgeMs: spotVolumeMaxAgeMs,
          });
    // Read after the volumes: fetching those again updates the pairs too.
    const { universes } = await serviceHyperliquid.getSpotMeta();
    return { spot: universes, spotAssetCtxs };
  };
  const perps = loadPerps();
  const universe = Promise.all([perps, loadSpot()]).then(
    ([perpsOnly, spot]) => ({ ...perpsOnly, ...spot }),
  );
  return { perps, universe };
}

export async function loadPerpChartTokenUniverse(options?: {
  spotVolumeMaxAgeMs?: number;
}): Promise<IPerpChartTokenUniverse> {
  return startPerpChartTokenUniverseLoad(options).universe;
}

/**
 * The catalog by spot volumes at most a minute old, for a list that already
 * shows the cached one. That list stays as it is when this fails, so the
 * failure is only logged, once per opening.
 */
async function loadRecentPerpChartTokenUniverse() {
  try {
    return await loadPerpChartTokenUniverse({
      spotVolumeMaxAgeMs: SPOT_VOLUME_MAX_AGE_MS,
    });
  } catch (error) {
    const { className, code, name } = toPlainErrorObject(error);
    defaultLogger.app.error.log(
      `Chart token search failed to refresh its catalog: ${JSON.stringify({
        className,
        code,
        name,
      })}`,
    );
    return undefined;
  }
}

const PerpChartTokenRow = memo(
  ({
    index,
    isActive,
    item,
    onActivate,
    onSelect,
    registerRow,
    testID,
  }: {
    index: number;
    isActive: boolean;
    item: IPerpChartTokenItem;
    onActivate: (index: number) => void;
    onSelect: (item: IPerpChartTokenItem) => void;
    registerRow: (index: number, node: unknown) => void;
    testID?: string;
  }) => {
    const setRef = useCallback(
      (node: unknown) => registerRow(index, node),
      [index, registerRow],
    );
    const handleHoverIn = useCallback(
      () => onActivate(index),
      [index, onActivate],
    );
    const handlePress = useCallback(() => onSelect(item), [item, onSelect]);
    return (
      <XStack
        ref={setRef}
        testID={testID}
        role="option"
        aria-selected={isActive}
        h={ROW_HEIGHT}
        px="$3"
        gap="$1.5"
        alignItems="center"
        cursor="default"
        userSelect="none"
        bg={isActive ? '$bgHover' : undefined}
        onHoverIn={handleHoverIn}
        onPress={handlePress}
      >
        <Token
          size="xs"
          borderRadius="$full"
          tokenImageUris={item.tokenImageUris}
          fallbackIcon="CryptoCoinOutline"
        />
        <SizableText size="$bodyMdMedium" numberOfLines={1} flexShrink={1}>
          {item.label}
        </SizableText>
        <PerpDexBadge dexLabel={item.dexLabel} interactive={false} />
        <TradingModeBadge
          isSpot={item.mode === 'spot'}
          px="$1.5"
          bg="$bgStrong"
        />
      </XStack>
    );
  },
);
PerpChartTokenRow.displayName = 'PerpChartTokenRow';

// The search field over the trigger and the list under it, or above it when
// the popover opens upwards.
function PerpChartTokenSearch({
  coin,
  display,
  listMaxHeight,
  openUp,
  onSelect,
  testID,
}: {
  coin: string;
  display: IPerpsChartInstrumentDisplay;
  listMaxHeight: number;
  openUp: boolean;
  onSelect: (item: IPerpChartTokenItem) => void;
  testID?: string;
}) {
  const intl = useIntl();
  const [query, setQuery] = useState('');
  // The list opens at once, by the spot volumes the page holds. Those can be
  // as old as the page, so each opening also asks for ones at most a minute
  // old, which arrive later when they must be fetched.
  const { result: cached } = usePromiseResult(loadPerpChartTokenUniverse, [], {
    checkIsFocused: false,
  });
  const { result: recent } = usePromiseResult(
    loadRecentPerpChartTokenUniverse,
    [],
    { checkIsFocused: false },
  );
  // The catalog the rows on screen are ranked by: the cached one as the list
  // opens, then the newest as of each edit of the query.
  const [edited, setEdited] = useState<IPerpChartTokenUniverse>();
  const universe = edited ?? cached;
  const [perpFavorites] = usePerpTokenFavoritesPersistAtom();
  const [spotFavorites] = useSpotTokenFavoritesPersistAtom();
  const [favoritesOrder] = usePerpsFavoritesOrderPersistAtom();
  const [{ assetCtxsByDex }] = usePerpsAllAssetCtxsAtom();
  // The volumes the list opened with, so its rows hold still as they tick.
  const [rankingCtxs] = useState(assetCtxsByDex);
  const listBy = useCallback(
    (catalog: IPerpChartTokenUniverse) =>
      getPerpChartTokenItems({
        universe: catalog,
        assetCtxsByDex: rankingCtxs,
        query,
        perpFavorites: perpFavorites.favorites,
        spotFavorites: spotFavorites.favorites,
        favoritesOrder: favoritesOrder.sequence,
      }),
    [
      favoritesOrder.sequence,
      perpFavorites.favorites,
      query,
      rankingCtxs,
      spotFavorites.favorites,
    ],
  );
  const shown = useMemo(
    () => (universe ? listBy(universe) : undefined),
    [listBy, universe],
  );
  // Newer volumes that arrive under a list on screen do not rank it again.
  const items = useMemo(
    () =>
      shown && recent && recent !== universe
        ? addLatePerpChartSpotItems({ shown, refreshed: listBy(recent) })
        : shown,
    [listBy, recent, shown, universe],
  );
  // The row the keyboard and the pointer act on. A move sets it; every edit
  // of the query clears it, back to the first result or, without a query,
  // the panel's own token.
  const [cursor, setCursor] = useState<number>();
  const handleQueryChange = useCallback(
    (text: string) => {
      setQuery(text);
      setCursor(undefined);
      setEdited(recent ?? cached);
    },
    [cached, recent],
  );
  const activeIndex =
    cursor ??
    (query ? 0 : (items?.findIndex((item) => item.coin === coin) ?? -1));
  // Each list a query shows starts from its active row, the top for a query
  // and the panel's own token mid-list without one. Set before it paints, so
  // Enter never picks a row out of view and nothing scrolls after.
  const scrollRef = useRef<IScrollViewRef>(null);
  const positionedQuery = useRef<string>(undefined);
  useLayoutEffect(() => {
    if (!items?.length || positionedQuery.current === query) return;
    positionedQuery.current = query;
    const viewport = listMaxHeight - LIST_PADDING * 2;
    scrollRef.current?.scrollTo({
      y: Math.max(0, (activeIndex + 0.5) * ROW_HEIGHT - viewport / 2),
      animated: false,
    });
  }, [activeIndex, items, listMaxHeight, query]);
  const rows = useRef(new Map<number, HTMLElement>());
  const registerRow = useCallback((index: number, node: unknown) => {
    // The row can be in a floating window, another window of the page.
    if (isHTMLElement(node)) {
      rows.current.set(index, node);
    } else {
      rows.current.delete(index);
    }
  }, []);
  const handleKeyPress = useCallback<NonNullable<IInputProps['onKeyPress']>>(
    (event) => {
      const key = getKeyboardEventKey(event);
      if (
        (key !== 'ArrowDown' && key !== 'ArrowUp') ||
        isImeComposingKeyboardEvent(event) ||
        !items?.length
      ) {
        return;
      }
      event.preventDefault();
      const step = key === 'ArrowDown' ? 1 : -1;
      let index = activeIndex + step;
      if (activeIndex < 0) index = step > 0 ? 0 : items.length - 1;
      index = Math.min(items.length - 1, Math.max(0, index));
      setCursor(index);
      rows.current.get(index)?.scrollIntoView({ block: 'nearest' });
    },
    [activeIndex, items],
  );
  const handleSubmit = useCallback(() => {
    const item = items?.[activeIndex];
    if (item) onSelect(item);
  }, [activeIndex, items, onSelect]);
  const modeBadge = useMemo(
    () => [
      {
        renderContent: (
          <XStack h="100%" pr="$2" alignItems="center">
            <TradingModeBadge
              isSpot={isSpotInstrument(coin)}
              px="$1.5"
              bg="$bgStrong"
            />
          </XStack>
        ),
      },
    ],
    [coin],
  );
  // A list that opens upwards grows at its top, which would move its rows:
  // it keeps the height of the rows it showed, and the pairs added under them
  // are scrolled to.
  const rowCount = openUp && shown?.length ? shown.length : items?.length;
  // The default list keeps its height while it loads; results fit the query.
  const listHeight =
    query && items
      ? Math.min(
          listMaxHeight,
          Math.max(1, rowCount ?? 0) * ROW_HEIGHT + LIST_PADDING * 2,
        )
      : listMaxHeight;
  let list = (
    <YStack flex={1} alignItems="center" justifyContent="center">
      <Spinner size="small" />
    </YStack>
  );
  if (items?.length === 0) {
    list = (
      <XStack h={ROW_HEIGHT} px="$3" alignItems="center">
        <SizableText size="$bodySm" color="$textSubdued">
          {intl.formatMessage({ id: ETranslations.perp_token_selector_empty })}
        </SizableText>
      </XStack>
    );
  } else if (items) {
    list = (
      <ScrollView ref={scrollRef} flex={1}>
        {items.map((item, index) => (
          <PerpChartTokenRow
            key={`${item.mode}:${item.coin}`}
            index={index}
            isActive={index === activeIndex}
            item={item}
            onActivate={setCursor}
            onSelect={onSelect}
            registerRow={registerRow}
            testID={testID ? `${testID}-option-${item.coin}` : undefined}
          />
        ))}
      </ScrollView>
    );
  }
  return (
    <YStack flexDirection={openUp ? 'column-reverse' : 'column'}>
      <SearchBar
        testID={testID ? `${testID}-search` : undefined}
        size="small"
        value={query}
        onSearchTextChange={handleQueryChange}
        placeholder={display.label}
        onKeyPress={handleKeyPress}
        onSubmitEditing={handleSubmit}
        addOns={modeBadge}
        containerProps={{ borderRadius: 0, bg: '$transparent' }}
      />
      <Divider />
      <YStack h={listHeight} py={LIST_PADDING}>
        {list}
      </YStack>
    </YStack>
  );
}

/**
 * Token picker in a split-view panel's header, a short searchable list as on
 * Binance. A press on it selects the panel, like any press in the panel, and
 * turns the token into a search field in place: the popover opens over the
 * trigger with its side and size set as it opens, so nothing on the page
 * moves. A pick goes to `onSelectToken`, which selects the panel with that
 * token.
 */
export const PerpChartTokenSelector = memo(
  ({
    coin,
    display,
    onSelectToken,
    testID,
  }: {
    coin: string;
    display: IPerpsChartInstrumentDisplay;
    onSelectToken: (selection: IPerpTokenSelection) => void;
    testID?: string;
  }) => {
    const intl = useIntl();
    const triggerRef = useRef<IElement>(null);
    const [isOpen, setIsOpen] = useState(false);
    const [generation, setGeneration] = useState(0);
    const [layout, setLayout] = useState({
      openUp: false,
      listMaxHeight: MAX_LIST_HEIGHT,
    });
    const handleOpenChange = useCallback((open: boolean) => {
      if (open) {
        // The split view is web only, where the trigger is an element. The
        // list opens downwards unless the room below is too short for a
        // few rows and above has more; it gets the room of that side.
        const trigger = triggerRef.current as unknown as Element | null;
        const rect = trigger?.getBoundingClientRect();
        const fieldTop = (rect?.top ?? 0) + SEARCH_FIELD_TOP;
        const chrome = SEARCH_ROW_HEIGHT + VIEWPORT_PADDING;
        // The window that shows the trigger, e.g. a floating one.
        const below = getOwnerWindow(trigger).innerHeight - fieldTop - chrome;
        const above = fieldTop + SEARCH_FIELD_HEIGHT - chrome;
        const openUp = below < MIN_LIST_HEIGHT && above > below;
        setLayout({
          openUp,
          listMaxHeight: Math.min(
            MAX_LIST_HEIGHT,
            Math.max(MIN_LIST_HEIGHT, openUp ? above : below),
          ),
        });
        // A fresh search each time, even when reopened mid-exit.
        setGeneration((value) => value + 1);
      }
      setIsOpen(open);
    }, []);
    const close = useCallback(() => setIsOpen(false), []);
    const handleSelect = useCallback(
      (item: IPerpChartTokenItem) => {
        setIsOpen(false);
        onSelectToken({ mode: item.mode, coin: item.coin });
      },
      [onSelectToken],
    );
    const pageFocused = useIsFocused();
    useEffect(() => {
      if (!pageFocused) close();
    }, [close, pageFocused]);
    useListenTabFocusState(ETabRoutes.Perp, (focused, hiddenByModal) => {
      if (!focused || hiddenByModal) close();
    });
    return (
      <Popover
        title={intl.formatMessage({
          id: ETranslations.dexmarket_select_token,
        })}
        floatingPanelProps={{ width: PANEL_WIDTH }}
        open={isOpen}
        onOpenChange={handleOpenChange}
        placement={layout.openUp ? 'top-start' : 'bottom-start'}
        // From the trigger's bottom when opening down, its top when opening
        // up; either way the field lands at the same place over the trigger.
        offset={
          layout.openUp
            ? -(SEARCH_FIELD_TOP + SEARCH_FIELD_HEIGHT)
            : SEARCH_FIELD_TOP - TRIGGER_HEIGHT
        }
        allowFlip={false}
        renderTrigger={
          <XStack
            ref={triggerRef}
            testID={testID}
            role="button"
            h={TRIGGER_HEIGHT}
            pl="$1"
            pr="$0.5"
            gap="$1.5"
            flexShrink={0}
            alignItems="center"
            borderRadius="$2"
            cursor="pointer"
            userSelect="none"
            hoverStyle={{ bg: '$bgHover' }}
          >
            <Token
              size="xs"
              borderRadius="$full"
              {...(display.tokenImageUris
                ? { tokenImageUris: display.tokenImageUris }
                : { tokenImageUri: display.tokenImageUri })}
              fallbackIcon="CryptoCoinOutline"
            />
            <SizableText size="$bodyMdMedium" numberOfLines={1}>
              {display.label}
            </SizableText>
            <Icon
              name="ChevronDownSmallOutline"
              size="$4"
              color="$iconSubdued"
            />
          </XStack>
        }
        renderContent={
          <PerpChartTokenSearch
            key={generation}
            coin={coin}
            display={display}
            listMaxHeight={layout.listMaxHeight}
            openUp={layout.openUp}
            onSelect={handleSelect}
            testID={testID}
          />
        }
      />
    );
  },
);

PerpChartTokenSelector.displayName = 'PerpChartTokenSelector';
