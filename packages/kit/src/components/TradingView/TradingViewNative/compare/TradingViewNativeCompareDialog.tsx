import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactElement } from 'react';

import { useIntl } from 'react-intl';
import { useWindowDimensions } from 'react-native';

import {
  Dialog,
  IconButton,
  ListView,
  Notice,
  SearchBar,
  SizableText,
  Spinner,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type {
  IDialogInstance,
  IInputProps,
  IListViewRef,
} from '@onekeyhq/components';
import { PerpDexBadge } from '@onekeyhq/kit/src/components/PerpDexBadge';
import { Token } from '@onekeyhq/kit/src/components/Token';
import { TokenSelectorCategoryPill } from '@onekeyhq/kit/src/components/TokenSelectorCategoryPill';
import { TradingBadge } from '@onekeyhq/kit/src/components/TradingModeBadge';
import { useHostDocument } from '@onekeyhq/shared/src/hostDocument';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  getKeyboardEventKey,
  isImeComposingKeyboardEvent,
} from '@onekeyhq/shared/src/utils/imeUtils';

import {
  TRADING_VIEW_NATIVE_COMPARE_MODES,
  getTradingViewNativeCompareModeLabel,
} from './compareModeLabels';
import { addTradingViewNativeCompareSymbol } from './useTradingViewNativeCompareSymbols';

import type {
  ITradingViewNativeCompareMode,
  ITradingViewNativeCompareSymbol,
  ITradingViewNativeCompareSymbolCandidate,
  ITradingViewNativeCompareSymbolProvider,
} from './types';

const DIALOG_WIDTH = 600;
// Keep the list height stable as a query narrows the results.
const LIST_HEIGHT = 440;
// The dialog's title row above the content, and the share of its window the
// dialog may take.
const DIALOG_HEADER_HEIGHT = 70;
const DIALOG_WINDOW_HEIGHT_RATIO = 0.9;
const ROW_HEIGHT = 58;
const SECTION_HEIGHT = 40;
const POPULAR_COUNT = 6;
const ALL_CATEGORY_ID = '__all__';

interface ICompareDialogProps {
  mainSourceKey: string;
  maxSymbols: number;
  onAdd: (
    candidate: ITradingViewNativeCompareSymbolCandidate,
    mode: ITradingViewNativeCompareMode,
  ) => void;
  onRemove: (key: string) => void;
  provider: ITradingViewNativeCompareSymbolProvider;
  /** The symbols compared when the dialog opens. */
  symbols: readonly ITradingViewNativeCompareSymbol[];
}

type IListEntry =
  | { kind: 'title'; key: string; title: string; rowIndex: number }
  | {
      kind: 'row';
      key: string;
      item: ITradingViewNativeCompareSymbolCandidate;
      rowIndex: number;
    };

function getEntryLayout(
  entries: ArrayLike<IListEntry> | null | undefined,
  index: number,
) {
  const entry = entries?.[index];
  const rowCount = entry?.rowIndex ?? 0;
  return {
    index,
    length: entry?.kind === 'title' ? SECTION_HEIGHT : ROW_HEIGHT,
    offset: rowCount * ROW_HEIGHT + (index - rowCount) * SECTION_HEIGHT,
  };
}

function toCandidate(
  symbol: ITradingViewNativeCompareSymbol,
): ITradingViewNativeCompareSymbolCandidate {
  return {
    key: symbol.key,
    logoUris: symbol.logoUris,
    name: symbol.name,
    priceDecimalPlaces: symbol.priceDecimalPlaces,
    source: symbol.source,
    symbol: symbol.symbol,
  };
}

// The candidates for what the field holds now, or none while they load, so
// nothing acts on the results of an earlier query.
function useCompareCandidates(
  provider: ITradingViewNativeCompareSymbolProvider,
  query: string,
  categoryId: string | undefined,
) {
  const [state, setState] = useState<{
    categoryId: string | undefined;
    items: ITradingViewNativeCompareSymbolCandidate[] | undefined;
    query: string;
  }>({ categoryId, items: undefined, query });
  const requestIdRef = useRef(0);
  useEffect(() => {
    requestIdRef.current += 1;
    const requestId = requestIdRef.current;
    const request = query
      ? provider.searchSymbols(query, categoryId)
      : provider.getDefaultSymbols(categoryId);
    void request
      .then((items) => {
        if (requestIdRef.current === requestId) {
          setState({ categoryId, items, query });
        }
      })
      .catch(() => {
        if (requestIdRef.current === requestId) {
          setState({ categoryId, items: [], query });
        }
      });
  }, [categoryId, provider, query]);
  return state.query === query && state.categoryId === categoryId
    ? state.items
    : undefined;
}

/** The part of `text` that matches the query, in the link color. */
function HighlightedText({
  query,
  text,
  ...props
}: {
  query: string;
  text: string;
} & Omit<Parameters<typeof SizableText>[0], 'children'>) {
  const index = query ? text.toLowerCase().indexOf(query.toLowerCase()) : -1;
  if (index < 0) {
    return <SizableText {...props}>{text}</SizableText>;
  }
  return (
    <SizableText {...props}>
      {text.slice(0, index)}
      <SizableText {...props} color="$textInfo">
        {text.slice(index, index + query.length)}
      </SizableText>
      {text.slice(index + query.length)}
    </SizableText>
  );
}

const ModePill = memo(
  ({
    disabled,
    label,
    mode,
    onPress,
  }: {
    disabled: boolean;
    label: string;
    mode: ITradingViewNativeCompareMode;
    onPress: (mode: ITradingViewNativeCompareMode) => void;
  }) => (
    <XStack
      testID={`trading-view-native-compare-mode-${mode}`}
      role="button"
      aria-disabled={disabled}
      h={24}
      px="$2"
      alignItems="center"
      borderRadius="$full"
      bg="$bgStrong"
      opacity={disabled ? 0.5 : 1}
      cursor={disabled ? 'not-allowed' : 'pointer'}
      hoverStyle={disabled ? undefined : { bg: '$bgStrongHover' }}
      pressStyle={disabled ? undefined : { bg: '$bgStrongActive' }}
      onPress={(event) => {
        // The row adds on the same % scale; a pill picks its own way.
        event.stopPropagation();
        if (!disabled) {
          onPress(mode);
        }
      }}
    >
      <SizableText size="$bodyMd" numberOfLines={1}>
        {label}
      </SizableText>
    </XStack>
  ),
);
ModePill.displayName = 'ModePill';

const CompareCandidateRow = memo(
  ({
    canAdd,
    isActive,
    isAdded,
    isMainSymbol,
    item,
    onHoverInRow,
    onHoverOutRow,
    onAdd,
    onRemove,
    query,
    rowKey,
  }: {
    canAdd: boolean;
    isActive: boolean;
    isAdded: boolean;
    isMainSymbol: boolean;
    item: ITradingViewNativeCompareSymbolCandidate;
    onHoverInRow: (key: string) => void;
    onHoverOutRow: (key: string) => void;
    onAdd: (
      item: ITradingViewNativeCompareSymbolCandidate,
      mode: ITradingViewNativeCompareMode,
    ) => void;
    onRemove: (key: string) => void;
    query: string;
    rowKey: string;
  }) => {
    const intl = useIntl();
    const handleMode = useCallback(
      (mode: ITradingViewNativeCompareMode) => onAdd(item, mode),
      [item, onAdd],
    );
    let trailing: ReactElement | null = null;
    if (isAdded) {
      trailing = (
        <IconButton
          testID={`trading-view-native-compare-remove-${item.key}`}
          size="small"
          variant="tertiary"
          icon="MinusCircleOutline"
          iconSize="$5"
          title={intl.formatMessage({ id: ETranslations.global_remove })}
          onPress={(event) => {
            event?.stopPropagation?.();
            onRemove(item.key);
          }}
        />
      );
    } else if (isActive && !isMainSymbol) {
      trailing = (
        <XStack gap="$2" alignItems="center" flexShrink={0}>
          {TRADING_VIEW_NATIVE_COMPARE_MODES.map((mode) => (
            <ModePill
              key={mode}
              disabled={!canAdd}
              label={getTradingViewNativeCompareModeLabel(intl, mode)}
              mode={mode}
              onPress={handleMode}
            />
          ))}
        </XStack>
      );
    }
    return (
      <XStack
        testID={`trading-view-native-compare-option-${item.key}`}
        role="option"
        aria-selected={isActive}
        aria-disabled={isMainSymbol}
        h={ROW_HEIGHT}
        mx="$3"
        px="$2"
        gap="$4"
        alignItems="center"
        opacity={isMainSymbol ? 0.5 : 1}
        cursor={!isMainSymbol && !isAdded && canAdd ? 'pointer' : 'default'}
        userSelect="none"
        onHoverIn={() => onHoverInRow(rowKey)}
        onHoverOut={() => onHoverOutRow(rowKey)}
        onPress={() => {
          if (!isMainSymbol && !isAdded && canAdd) {
            onAdd(item, 'percent');
          }
        }}
      >
        {isActive ? (
          <Stack
            position="absolute"
            top="$1"
            bottom="$1"
            left={0}
            right={0}
            borderRadius="$2"
            borderCurve="continuous"
            bg="$bgHover"
            pointerEvents="none"
          />
        ) : null}
        <Token
          size="md"
          borderRadius="$full"
          tokenImageUris={item.logoUris}
          fallbackIcon="CryptoCoinOutline"
        />
        <YStack flex={1} minWidth={0} gap="$1">
          <HighlightedText
            query={query}
            text={item.symbol}
            size="$bodyMdMedium"
            numberOfLines={1}
          />
          {item.name || item.marketLabel || item.dexLabel ? (
            <XStack gap="$1.5" alignItems="center" minWidth={0}>
              {item.name ? (
                <HighlightedText
                  query={query}
                  text={item.name}
                  size="$bodyMd"
                  color="$textSubdued"
                  numberOfLines={1}
                  flexShrink={1}
                />
              ) : null}
              {item.marketLabel ? (
                <TradingBadge label={item.marketLabel} bg="$bgStrong" />
              ) : null}
              {item.dexLabel ? (
                <PerpDexBadge dexLabel={item.dexLabel} showUnknownLabel />
              ) : null}
            </XStack>
          ) : null}
        </YStack>
        {trailing}
      </XStack>
    );
  },
);
CompareCandidateRow.displayName = 'CompareCandidateRow';

function SectionTitle({ title }: { title: string }) {
  return (
    <XStack px="$5" pt="$4" pb="$2" h={SECTION_HEIGHT} alignItems="flex-end">
      <SizableText size="$bodySmMedium" color="$textSubdued">
        {title}
      </SizableText>
    </XStack>
  );
}

/**
 * TradingView's Compare dialog: a search field over the host's symbols, the
 * ones compared already on top, then the popular ones, and the three ways to
 * show the row under the pointer. A press on a row adds it on the same %
 * scale. It stays open for more, like TradingView's.
 */
function TradingViewNativeCompareDialogContent({
  mainSourceKey,
  maxSymbols,
  onAdd,
  onRemove,
  provider,
  symbols: initialSymbols,
}: ICompareDialogProps) {
  const intl = useIntl();
  const { height: appWindowHeight } = useWindowDimensions();
  // The dialog can open in another window of the page, e.g. a floating
  // chart's, which can be short: the list then gives up what does not fit.
  const windowHeight =
    useHostDocument()?.defaultView?.innerHeight ?? appWindowHeight;
  const contentMaxHeight =
    windowHeight * DIALOG_WINDOW_HEIGHT_RATIO - DIALOG_HEADER_HEIGHT;
  const [symbols, setSymbols] =
    useState<readonly ITradingViewNativeCompareSymbol[]>(initialSymbols);
  // Held here, not after the field's pause, so Enter adds from the results
  // of what the field shows.
  const [searchText, setSearchText] = useState('');
  const query = searchText.trim();
  const [searchKey, setSearchKey] = useState(0);
  const [categoryId, setCategoryId] = useState(ALL_CATEGORY_ID);
  const candidates = useCompareCandidates(
    provider,
    query,
    categoryId !== ALL_CATEGORY_ID ? categoryId : undefined,
  );
  const addedKeys = useMemo(
    () => new Set(symbols.map((symbol) => symbol.key)),
    [symbols],
  );
  const isLimitReached = symbols.length >= maxSymbols;
  const entries = useMemo<IListEntry[] | undefined>(() => {
    if (!candidates) {
      return undefined;
    }
    const result: IListEntry[] = [];
    let rowIndex = 0;
    let section = 'results';
    const addSection = (key: string, title: string) => {
      section = key;
      result.push({ kind: 'title', key, title, rowIndex });
    };
    const pushRow = (item: ITradingViewNativeCompareSymbolCandidate) => {
      result.push({
        item,
        key: `${section}:${item.key}`,
        kind: 'row',
        rowIndex,
      });
      rowIndex += 1;
    };
    const isAll = categoryId === ALL_CATEGORY_ID;
    const categoryCandidates = isAll
      ? candidates
      : candidates.filter((item) => item.categoryId === categoryId);
    if (query) {
      categoryCandidates.forEach(pushRow);
      return result;
    }
    if (symbols.length) {
      const byKey = new Map(categoryCandidates.map((item) => [item.key, item]));
      for (const symbol of symbols.toReversed()) {
        const item =
          byKey.get(symbol.key) ?? (isAll ? toCandidate(symbol) : undefined);
        if (item) {
          if (!result.length) {
            addSection(
              'added',
              intl.formatMessage({ id: ETranslations.added }),
            );
          }
          pushRow(item);
        }
      }
    }
    if (!isAll) {
      const category = provider.categories?.find(({ id }) => id === categoryId);
      if (result.length && category) {
        addSection('category', category.label);
      }
      categoryCandidates.forEach(pushRow);
      return result;
    }
    const popular = candidates
      .filter((item) => !addedKeys.has(item.key))
      .slice(0, POPULAR_COUNT);
    if (popular.length && provider.defaultListTitle) {
      addSection('popular', provider.defaultListTitle);
      popular.forEach(pushRow);
    }
    if (candidates.length) {
      addSection('all', intl.formatMessage({ id: ETranslations.global_all }));
      candidates
        .toSorted((a, b) => a.symbol.localeCompare(b.symbol))
        .forEach(pushRow);
    }
    return result;
  }, [
    addedKeys,
    candidates,
    categoryId,
    intl,
    provider.categories,
    provider.defaultListTitle,
    query,
    symbols,
  ]);
  const rows = useMemo(
    () =>
      entries?.flatMap((entry, index) =>
        entry.kind === 'row'
          ? [{ key: entry.key, item: entry.item, index }]
          : [],
      ) ?? [],
    [entries],
  );
  const [activeRowKey, setActiveRowKey] = useState<string | null>(null);
  const handleRowLeave = useCallback((key: string) => {
    setActiveRowKey((current) => (current === key ? null : current));
  }, []);
  const listRef = useRef<IListViewRef<IListEntry> | null>(null);
  const scrollOffset = useRef(0);
  // The list's height on screen, less than its own in a short window.
  const getListHeight = useCallback(() => {
    const node: unknown = listRef.current?.getScrollableNode?.();
    const height = (node as { clientHeight?: unknown } | null)?.clientHeight;
    return typeof height === 'number' && height > 0 ? height : LIST_HEIGHT;
  }, []);
  const handleSearchTextChange = useCallback((text: string) => {
    setSearchText(text);
    scrollOffset.current = 0;
    setActiveRowKey(null);
  }, []);
  const handleCategoryChange = useCallback((id: string) => {
    setCategoryId(id);
    scrollOffset.current = 0;
    setActiveRowKey(null);
  }, []);
  const handleAdd = useCallback(
    (
      item: ITradingViewNativeCompareSymbolCandidate,
      mode: ITradingViewNativeCompareMode,
    ) => {
      if (item.key === mainSourceKey) {
        return;
      }
      setSymbols((current) =>
        addTradingViewNativeCompareSymbol(current, item, mode),
      );
      onAdd(item, mode);
      // TradingView clears the search for the next one.
      setSearchText('');
      setSearchKey((current) => current + 1);
      listRef.current?.scrollToOffset({ offset: 0, animated: false });
      scrollOffset.current = 0;
      setActiveRowKey(null);
    },
    [mainSourceKey, onAdd],
  );
  const handleRemove = useCallback(
    (key: string) => {
      setActiveRowKey(null);
      setSymbols((current) => current.filter((symbol) => symbol.key !== key));
      onRemove(key);
    },
    [onRemove],
  );
  const handleKeyPress = useCallback<NonNullable<IInputProps['onKeyPress']>>(
    (event) => {
      const key = getKeyboardEventKey(event);
      if (
        (key !== 'ArrowDown' && key !== 'ArrowUp') ||
        isImeComposingKeyboardEvent(event) ||
        !rows.length
      ) {
        return;
      }
      event.preventDefault();
      const cursor = rows.findIndex((row) => row.key === activeRowKey);
      const next = Math.min(
        rows.length - 1,
        Math.max(0, cursor + (key === 'ArrowDown' ? 1 : -1)),
      );
      setActiveRowKey(rows[next].key);
      const { offset } = getEntryLayout(entries, rows[next].index);
      const listHeight = getListHeight();
      if (offset < scrollOffset.current) {
        listRef.current?.scrollToOffset({ offset, animated: false });
      } else if (offset + ROW_HEIGHT > scrollOffset.current + listHeight) {
        listRef.current?.scrollToOffset({
          offset: offset + ROW_HEIGHT - listHeight,
          animated: false,
        });
      }
    },
    [activeRowKey, entries, getListHeight, rows],
  );
  const handleSubmit = useCallback(() => {
    const active = rows.find((row) => row.key === activeRowKey);
    const row = active ?? rows[0];
    if (!row || addedKeys.has(row.item.key) || isLimitReached) return;
    if (!active) {
      const { offset, length } = getEntryLayout(entries, row.index);
      if (offset + length <= scrollOffset.current) return;
    }
    handleAdd(row.item, 'percent');
  }, [activeRowKey, addedKeys, entries, handleAdd, isLimitReached, rows]);

  let list = (
    <YStack flex={1} alignItems="center" justifyContent="center">
      <Spinner size="small" />
    </YStack>
  );
  if (entries && !rows.length) {
    list = (
      <YStack flex={1} alignItems="center" justifyContent="center">
        <SizableText size="$bodyMd" color="$textSubdued">
          {intl.formatMessage({ id: ETranslations.perp_token_selector_empty })}
        </SizableText>
      </YStack>
    );
  } else if (entries) {
    list = (
      <ListView
        ref={listRef}
        flex={1}
        data={entries}
        getItemLayout={getEntryLayout}
        onScroll={(event) => {
          scrollOffset.current = event.nativeEvent.contentOffset.y;
        }}
        scrollEventThrottle={16}
        keyExtractor={(entry) => entry.key}
        contentContainerStyle={{ pb: '$3' }}
        renderItem={({ item: entry }) =>
          entry.kind === 'title' ? (
            <SectionTitle title={entry.title} />
          ) : (
            <CompareCandidateRow
              canAdd={!isLimitReached}
              isActive={entry.key === activeRowKey}
              isAdded={addedKeys.has(entry.item.key)}
              isMainSymbol={entry.item.key === mainSourceKey}
              item={entry.item}
              onHoverInRow={setActiveRowKey}
              onHoverOutRow={handleRowLeave}
              onAdd={handleAdd}
              onRemove={handleRemove}
              query={query}
              rowKey={entry.key}
            />
          )
        }
      />
    );
  }

  const categoryTabs = [
    {
      id: ALL_CATEGORY_ID,
      label: intl.formatMessage({ id: ETranslations.global_all }),
    },
    ...(provider.categories ?? []),
  ];
  return (
    <YStack
      testID="trading-view-native-compare-dialog-content"
      maxHeight={contentMaxHeight}
    >
      <YStack px="$5" pb="$1" gap="$3" flexShrink={0}>
        <SearchBar
          key={searchKey}
          testID="trading-view-native-compare-search"
          autoFocus
          size="medium"
          placeholder={intl.formatMessage({
            id: ETranslations.global_search_tokens,
          })}
          value={searchText}
          onSearchTextChange={handleSearchTextChange}
          onKeyPress={handleKeyPress}
          onSubmitEditing={handleSubmit}
        />
        {provider.categories && provider.categories.length > 1 ? (
          <XStack gap="$2" flexWrap="wrap">
            {categoryTabs.map(({ id, label }) => (
              <TokenSelectorCategoryPill
                key={id}
                testID={`trading-view-native-compare-category-${id}`}
                id={id}
                name={label}
                isFocused={categoryId === id}
                onPress={handleCategoryChange}
              />
            ))}
          </XStack>
        ) : null}
        {isLimitReached ? (
          <Notice
            type="warning"
            title={intl.formatMessage(
              { id: ETranslations.market_chart_compare_limit__msg },
              { max: maxSymbols },
            )}
          />
        ) : null}
      </YStack>
      <YStack h={LIST_HEIGHT} flexShrink={1} minHeight={ROW_HEIGHT}>
        {list}
      </YStack>
    </YStack>
  );
}

export function showTradingViewNativeCompareDialog({
  title,
  hostDocument,
  ...props
}: ICompareDialogProps & {
  title: string;
  /** The document of the chart's window, when it is not the page's. */
  hostDocument?: Document;
}): IDialogInstance {
  return Dialog.show({
    title,
    hostDocument,
    showFooter: false,
    testID: 'trading-view-native-compare-dialog',
    floatingPanelProps: { width: DIALOG_WIDTH, maxWidth: '100%' },
    contentContainerProps: { px: '$0', pb: '$0' },
    renderContent: <TradingViewNativeCompareDialogContent {...props} />,
  });
}
