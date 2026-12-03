import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useIntl } from 'react-intl';

import {
  Dialog,
  IconButton,
  ScrollView,
  SearchBar,
  SizableText,
  Spinner,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { IDialogInstance, IInputProps } from '@onekeyhq/components';
import { Token } from '@onekeyhq/kit/src/components/Token';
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

// TradingView's Compare dialog is 840 wide; its list keeps one height, so the
// dialog does not jump as a query narrows it.
const DIALOG_WIDTH = 840;
const LIST_HEIGHT = 440;
const ROW_HEIGHT = 58;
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
  | { kind: 'title'; key: string; title: string }
  | {
      kind: 'row';
      key: string;
      item: ITradingViewNativeCompareSymbolCandidate;
      rowIndex: number;
    };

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
      : provider.getDefaultSymbols();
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
    onActivate,
    onAdd,
    onRemove,
    query,
    rowIndex,
  }: {
    canAdd: boolean;
    isActive: boolean;
    isAdded: boolean;
    isMainSymbol: boolean;
    item: ITradingViewNativeCompareSymbolCandidate;
    onActivate: (rowIndex: number) => void;
    onAdd: (
      item: ITradingViewNativeCompareSymbolCandidate,
      mode: ITradingViewNativeCompareMode,
    ) => void;
    onRemove: (key: string) => void;
    query: string;
    rowIndex: number;
  }) => {
    const intl = useIntl();
    const handleMode = useCallback(
      (mode: ITradingViewNativeCompareMode) => onAdd(item, mode),
      [item, onAdd],
    );
    let trailing = (
      <XStack gap="$2" alignItems="center" flexShrink={0}>
        {item.venue ? (
          <SizableText size="$bodyMd" color="$textSubdued" numberOfLines={1}>
            {item.venue}
          </SizableText>
        ) : null}
      </XStack>
    );
    if (isAdded) {
      trailing = (
        <IconButton
          testID={`trading-view-native-compare-remove-${item.key}`}
          size="small"
          variant="tertiary"
          icon="CheckLargeOutline"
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
        borderRadius="$2"
        borderCurve="continuous"
        bg={isActive ? '$bgHover' : undefined}
        opacity={isMainSymbol ? 0.5 : 1}
        cursor={!isMainSymbol && !isAdded && canAdd ? 'pointer' : 'default'}
        userSelect="none"
        onHoverIn={() => onActivate(rowIndex)}
        onPress={() => {
          if (!isMainSymbol && !isAdded && canAdd) {
            onAdd(item, 'percent');
          }
        }}
      >
        <Token
          size="md"
          borderRadius="$full"
          tokenImageUris={item.logoUris}
          fallbackIcon="CryptoCoinOutline"
        />
        <YStack flex={1} minWidth={0}>
          <HighlightedText
            query={query}
            text={item.symbol}
            size="$bodyLg"
            numberOfLines={1}
          />
          {item.name || item.tags?.length ? (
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
              {item.tags?.map((tag) => (
                <Stack
                  key={tag}
                  px="$1"
                  borderRadius="$1"
                  bg="$bgStrong"
                  flexShrink={0}
                >
                  <SizableText
                    size="$bodyXsMedium"
                    color="$textSubdued"
                    textTransform="uppercase"
                  >
                    {tag}
                  </SizableText>
                </Stack>
              ))}
            </XStack>
          ) : null}
        </YStack>
        {trailing}
      </XStack>
    );
  },
);
CompareCandidateRow.displayName = 'CompareCandidateRow';

function CategoryChip({
  id,
  isSelected,
  label,
  onPress,
}: {
  id: string;
  isSelected: boolean;
  label: string;
  onPress: (id: string) => void;
}) {
  return (
    <XStack
      testID={`trading-view-native-compare-category-${id}`}
      role="button"
      aria-pressed={isSelected}
      h={28}
      px="$3"
      alignItems="center"
      borderRadius="$full"
      bg={isSelected ? '$bgPrimary' : '$bgStrong'}
      cursor="pointer"
      hoverStyle={isSelected ? undefined : { bg: '$bgStrongHover' }}
      onPress={() => onPress(id)}
    >
      <SizableText size="$bodyMd" color={isSelected ? '$textInverse' : '$text'}>
        {label}
      </SizableText>
    </XStack>
  );
}

function SectionTitle({ title }: { title: string }) {
  return (
    <XStack px="$5" pt="$4" pb="$2" h={40} alignItems="flex-end">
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
    query && categoryId !== ALL_CATEGORY_ID ? categoryId : undefined,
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
    const pushRow = (item: ITradingViewNativeCompareSymbolCandidate) => {
      result.push({ item, key: item.key, kind: 'row', rowIndex });
      rowIndex += 1;
    };
    if (query) {
      candidates
        .filter(
          (item) =>
            categoryId === ALL_CATEGORY_ID || item.categoryId === categoryId,
        )
        .forEach(pushRow);
      return result;
    }
    if (symbols.length) {
      result.push({
        key: 'title:added',
        kind: 'title',
        title: intl.formatMessage({ id: ETranslations.added }),
      });
      // The latest one first, as TradingView lists them.
      symbols.toReversed().map(toCandidate).forEach(pushRow);
    }
    const others = candidates.filter((item) => !addedKeys.has(item.key));
    if (others.length && provider.defaultListTitle) {
      result.push({
        key: 'title:default',
        kind: 'title',
        title: provider.defaultListTitle,
      });
    }
    others.forEach(pushRow);
    return result;
  }, [
    addedKeys,
    candidates,
    categoryId,
    intl,
    provider.defaultListTitle,
    query,
    symbols,
  ]);
  const rows = useMemo(
    () =>
      entries?.flatMap((entry) => (entry.kind === 'row' ? [entry.item] : [])) ??
      [],
    [entries],
  );
  const [cursor, setCursor] = useState(0);
  const handleSearchTextChange = useCallback((text: string) => {
    setSearchText(text);
    setCursor(0);
  }, []);
  const handleCategoryChange = useCallback((id: string) => {
    setCategoryId(id);
    setCursor(0);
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
      setCursor(0);
    },
    [mainSourceKey, onAdd],
  );
  const handleRemove = useCallback(
    (key: string) => {
      setSymbols((current) => current.filter((symbol) => symbol.key !== key));
      onRemove(key);
    },
    [onRemove],
  );
  const rowNodesRef = useRef(new Map<number, unknown>());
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
      const next = Math.min(
        rows.length - 1,
        Math.max(0, cursor + (key === 'ArrowDown' ? 1 : -1)),
      );
      setCursor(next);
      const node = rowNodesRef.current.get(next);
      if (typeof HTMLElement !== 'undefined' && node instanceof HTMLElement) {
        node.scrollIntoView({ block: 'nearest' });
      }
    },
    [cursor, rows.length],
  );
  const handleSubmit = useCallback(() => {
    const item = rows[cursor];
    if (item && !addedKeys.has(item.key) && !isLimitReached) {
      handleAdd(item, 'percent');
    }
  }, [addedKeys, cursor, handleAdd, isLimitReached, rows]);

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
      <ScrollView flex={1} contentContainerStyle={{ pb: '$3' }}>
        {entries.map((entry) =>
          entry.kind === 'title' ? (
            <SectionTitle key={entry.key} title={entry.title} />
          ) : (
            <Stack
              key={`${entry.key}:${entry.rowIndex}`}
              ref={(node: unknown) => {
                if (node) {
                  rowNodesRef.current.set(entry.rowIndex, node);
                } else {
                  rowNodesRef.current.delete(entry.rowIndex);
                }
              }}
            >
              <CompareCandidateRow
                canAdd={!isLimitReached}
                isActive={entry.rowIndex === cursor}
                isAdded={addedKeys.has(entry.item.key)}
                isMainSymbol={entry.item.key === mainSourceKey}
                item={entry.item}
                onActivate={setCursor}
                onAdd={handleAdd}
                onRemove={handleRemove}
                query={query}
                rowIndex={entry.rowIndex}
              />
            </Stack>
          ),
        )}
      </ScrollView>
    );
  }

  const categories = provider.categories ?? [];
  return (
    <YStack testID="trading-view-native-compare-dialog-content">
      <YStack px="$5" pb="$1" gap="$3">
        <SearchBar
          key={searchKey}
          testID="trading-view-native-compare-search"
          autoFocus
          size="large"
          placeholder={intl.formatMessage({
            id: ETranslations.global_search_tokens,
          })}
          value={searchText}
          onSearchTextChange={handleSearchTextChange}
          onKeyPress={handleKeyPress}
          onSubmitEditing={handleSubmit}
          containerProps={{ bg: '$transparent', borderWidth: 0 }}
        />
        {query && categories.length > 1 ? (
          <XStack gap="$1" flexWrap="wrap">
            <CategoryChip
              id={ALL_CATEGORY_ID}
              isSelected={categoryId === ALL_CATEGORY_ID}
              label={intl.formatMessage({ id: ETranslations.global_all })}
              onPress={handleCategoryChange}
            />
            {categories.map((category) => (
              <CategoryChip
                key={category.id}
                id={category.id}
                isSelected={categoryId === category.id}
                label={category.label}
                onPress={handleCategoryChange}
              />
            ))}
          </XStack>
        ) : null}
        {isLimitReached ? (
          <SizableText size="$bodySm" color="$textCaution">
            {intl.formatMessage(
              { id: ETranslations.market_chart_compare_limit__msg },
              { max: maxSymbols },
            )}
          </SizableText>
        ) : null}
      </YStack>
      <YStack h={LIST_HEIGHT}>{list}</YStack>
    </YStack>
  );
}

export function showTradingViewNativeCompareDialog({
  title,
  ...props
}: ICompareDialogProps & { title: string }): IDialogInstance {
  return Dialog.show({
    title,
    showFooter: false,
    testID: 'trading-view-native-compare-dialog',
    floatingPanelProps: { width: DIALOG_WIDTH, maxWidth: '100%' },
    contentContainerProps: { px: '$0', pb: '$0' },
    renderContent: <TradingViewNativeCompareDialogContent {...props} />,
  });
}
