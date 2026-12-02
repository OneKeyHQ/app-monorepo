import { useCallback, useMemo, useState } from 'react';

import { useIntl } from 'react-intl';

import {
  Dialog,
  Empty,
  IconButton,
  ScrollView,
  SearchBar,
  Select,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { ISelectItem } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { formatDate } from '@onekeyhq/shared/src/utils/dateUtils';
import type {
  ITradingViewNativeLayoutNamespace,
  ITradingViewNativeLayoutSummary,
} from '@onekeyhq/shared/types/tradingViewNative';

import { useTradingViewNativeLayouts } from '../useTradingViewNativeSettings';

import {
  canDeleteTradingViewNativeLayout,
  filterTradingViewNativeLayouts,
  getActiveTradingViewNativeLayout,
  getTradingViewNativeLayoutList,
  getTradingViewNativeLayoutName,
  normalizeTradingViewNativeLayouts,
  sortTradingViewNativeLayouts,
} from './layoutModel';

import type { ITradingViewNativeLayoutSort } from './layoutModel';
import type { IntlShape } from 'react-intl';

const LIST_MAX_HEIGHT = 360;

/** Symbols, interval and modified time, as the list and the menu describe a layout. */
export function getTradingViewNativeLayoutDescription(
  layout: ITradingViewNativeLayoutSummary,
  { withTime }: { withTime: boolean },
) {
  const parts = [
    [layout.symbols?.join(', '), layout.interval].filter(Boolean).join(', '),
  ];
  if (withTime && layout.updatedAt) {
    parts.push(
      formatDate(new Date(layout.updatedAt), {
        hideSeconds: true,
        hideTheYear: true,
      }),
    );
  }
  return parts.filter(Boolean).join(' · ');
}

function LayoutRow({
  canDelete,
  isActive,
  layout,
  name,
  onDelete,
  onOpen,
}: {
  canDelete: boolean;
  isActive: boolean;
  layout: ITradingViewNativeLayoutSummary;
  name: string;
  onDelete: (layout: ITradingViewNativeLayoutSummary) => void;
  onOpen: (id: string) => void;
}) {
  const intl = useIntl();
  const description = getTradingViewNativeLayoutDescription(layout, {
    withTime: true,
  });
  return (
    <XStack
      testID={`trading-view-native-layout-row-${layout.id}`}
      role="button"
      aria-current={isActive}
      minHeight={52}
      px="$3"
      py="$2"
      gap="$3"
      alignItems="center"
      borderRadius="$3"
      borderCurve="continuous"
      bg={isActive ? '$bgActive' : '$transparent'}
      hoverStyle={{ bg: isActive ? '$bgActive' : '$bgHover' }}
      pressStyle={{ bg: '$bgActive' }}
      cursor="pointer"
      userSelect="none"
      onPress={() => onOpen(layout.id)}
    >
      <YStack flex={1} minWidth={0} gap="$0.5">
        <SizableText size="$bodyMdMedium" numberOfLines={1}>
          {name}
        </SizableText>
        {description ? (
          <SizableText size="$bodySm" color="$textSubdued" numberOfLines={1}>
            {description}
          </SizableText>
        ) : null}
      </YStack>
      {canDelete ? (
        <IconButton
          testID={`trading-view-native-layout-delete-${layout.id}`}
          size="small"
          variant="tertiary"
          icon="DeleteOutline"
          title={intl.formatMessage({ id: ETranslations.global_delete })}
          onPress={(event) => {
            // The row behind the button opens the layout.
            event?.stopPropagation?.();
            onDelete(layout);
          }}
        />
      ) : null}
    </XStack>
  );
}

function TradingViewNativeOpenLayoutDialogContent({
  namespace,
  onDelete,
  onOpen,
}: {
  namespace: ITradingViewNativeLayoutNamespace;
  onDelete: (layout: ITradingViewNativeLayoutSummary, name: string) => void;
  onOpen: (id: string) => void;
}) {
  const intl = useIntl();
  // Read here rather than handed over: the list follows deletions and
  // changes another page makes while the dialog is open.
  const [storedLayouts] = useTradingViewNativeLayouts(namespace);
  const layouts = useMemo(
    () => normalizeTradingViewNativeLayouts(storedLayouts),
    [storedLayouts],
  );
  const defaultName = intl.formatMessage({ id: ETranslations.global_default });
  const getName = useCallback(
    (layout: ITradingViewNativeLayoutSummary) =>
      getTradingViewNativeLayoutName(layout, defaultName),
    [defaultName],
  );
  const [query, setQuery] = useState('');
  const [sort, setSort] =
    useState<ITradingViewNativeLayoutSort>('modifiedDesc');
  const activeId = getActiveTradingViewNativeLayout(layouts).id;
  const items = useMemo(
    () =>
      sortTradingViewNativeLayouts(
        filterTradingViewNativeLayouts(
          getTradingViewNativeLayoutList(layouts),
          query,
          getName,
        ),
        sort,
        getName,
        intl.locale,
      ),
    [getName, intl.locale, layouts, query, sort],
  );
  const sortItems = useMemo<ISelectItem[]>(
    () => [
      {
        label: intl.formatMessage({
          id: ETranslations.chart_layout_sort_name_asc__action,
        }),
        value: 'nameAsc',
      },
      {
        label: intl.formatMessage({
          id: ETranslations.chart_layout_sort_name_desc__action,
        }),
        value: 'nameDesc',
      },
      {
        label: intl.formatMessage({
          id: ETranslations.wallet_sort_newest_first,
        }),
        value: 'modifiedDesc',
      },
      {
        label: intl.formatMessage({
          id: ETranslations.wallet_sort_oldest_first,
        }),
        value: 'modifiedAsc',
      },
    ],
    [intl],
  );
  const sortTitle = intl.formatMessage({ id: ETranslations.market_sort_by });
  return (
    <YStack gap="$3" testID="trading-view-native-open-layout-dialog-content">
      <SearchBar
        testID="trading-view-native-layout-search"
        placeholder={intl.formatMessage({ id: ETranslations.global_search })}
        value={query}
        onChangeText={setQuery}
      />
      <XStack alignItems="center" justifyContent="space-between" px="$3">
        <SizableText size="$bodySmMedium" color="$textSubdued">
          {intl.formatMessage({ id: ETranslations.chart_layout_name__title })}
        </SizableText>
        <Select
          testID="trading-view-native-layout-sort-select"
          title={sortTitle}
          items={sortItems}
          value={sort}
          onChange={(value) => setSort(value as ITradingViewNativeLayoutSort)}
          placement="bottom-end"
          floatingPanelProps={{ width: 200 }}
          renderTrigger={({ onPress }) => (
            <IconButton
              testID="trading-view-native-layout-sort"
              size="small"
              variant="tertiary"
              icon="FilterSortOutline"
              title={sortTitle}
              onPress={onPress}
            />
          )}
        />
      </XStack>
      <ScrollView maxHeight={LIST_MAX_HEIGHT}>
        {items.length ? (
          <YStack gap="$1">
            {items.map((layout) => {
              const name = getName(layout);
              return (
                <LayoutRow
                  key={layout.id}
                  layout={layout}
                  name={name}
                  isActive={layout.id === activeId}
                  canDelete={canDeleteTradingViewNativeLayout(
                    layouts,
                    layout.id,
                  )}
                  onOpen={onOpen}
                  onDelete={(item) => onDelete(item, name)}
                />
              );
            })}
          </YStack>
        ) : (
          <Empty
            testID="trading-view-native-layout-empty"
            icon="SearchOutline"
            title={intl.formatMessage({ id: ETranslations.global_no_results })}
          />
        )}
      </ScrollView>
    </YStack>
  );
}

/** Lists every layout of the namespace to open or delete one. */
export function showTradingViewNativeOpenLayoutDialog({
  intl,
  namespace,
  onDelete,
  onOpen,
}: {
  intl: IntlShape;
  namespace: ITradingViewNativeLayoutNamespace;
  onDelete: (layout: ITradingViewNativeLayoutSummary, name: string) => void;
  onOpen: (id: string) => void;
}) {
  const dialog = Dialog.show({
    testID: 'trading-view-native-open-layout-dialog',
    title: intl.formatMessage({ id: ETranslations.chart_layouts__title }),
    showFooter: false,
    floatingPanelProps: { width: 480 },
    renderContent: (
      <TradingViewNativeOpenLayoutDialogContent
        namespace={namespace}
        onOpen={(id) => {
          void dialog.close();
          onOpen(id);
        }}
        onDelete={onDelete}
      />
    ),
  });
  return dialog;
}
