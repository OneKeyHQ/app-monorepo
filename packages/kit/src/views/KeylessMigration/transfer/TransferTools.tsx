import { useState } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  Checkbox,
  IconButton,
  SearchBar,
  Select,
  SizableText,
  Stack,
  XStack,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  DEFAULT_MIGRATION_SORT,
  type IPreviewSort,
} from '@onekeyhq/shared/src/utils/keylessMigrationOrder';
import {
  type IMigrationFilter,
  type IMigrationStage,
  filterMigrationRows,
  migrationCanCheck,
  migrationFilterGroups,
} from '@onekeyhq/shared/src/utils/keylessMigrationSelection';
import type { IKeylessMigrationAssetItem as IAsset } from '@onekeyhq/shared/types/keylessMigration';

import type { ITransferCopy } from './transferCopy';
import type { ITransferAsset } from './transferFacts';

function sortValue({ field, descending }: IPreviewSort) {
  return `${field}-${String(descending)}`;
}

const defaultSortValue = sortValue(DEFAULT_MIGRATION_SORT);

const toolbarProps = {
  testID: 'migration-toolbar',
  height: '$12',
  flexShrink: 0,
  px: '$2',
  alignItems: 'center',
} as const;

export function filterTransferRows(
  items: ITransferAsset[],
  selected: ReadonlySet<string>,
  filter: IMigrationFilter,
  threshold: string,
  stage: IMigrationStage,
) {
  if (filter === 'failed')
    return items.filter(
      (item) => !!item.previousFailure || item.status === 'failed',
    );
  return filterMigrationRows(items, selected, filter, threshold, stage);
}

export type ITransferCheck = (items: IAsset[], next: boolean) => void;
export function TransferTools({
  stage,
  copy,
  all,
  queueSize,
  searched,
  visible,
  selected,
  change,
  selectionLocked,
  flat,
  onFlat,
  filter,
  onFilter,
  sort,
  onSort,
  search,
  onSearch,
  threshold,
  onThreshold,
  narrow,
  iconOnly,
  reviews,
}: {
  stage: IMigrationStage;
  copy: ITransferCopy;
  all: IAsset[];
  queueSize?: number;
  searched: IAsset[];
  visible: IAsset[];
  selected: ReadonlySet<string>;
  change?: ITransferCheck;
  selectionLocked?: boolean;
  flat: boolean;
  onFlat: () => void;
  filter: IMigrationFilter;
  onFilter: (filter: IMigrationFilter) => void;
  sort: IPreviewSort;
  onSort: (sort: IPreviewSort) => void;
  search: string;
  onSearch: (query: string) => void;
  threshold: string;
  onThreshold: (amount: string) => void;
  narrow: boolean;
  iconOnly: boolean;
  reviews?: { label: string; value: string; open: () => void }[];
}) {
  const intl = useIntl();
  const [searching, setSearching] = useState(false);
  if (stage === 'executing' || stage === 'paused' || stage === 'estimating') {
    return (
      <XStack {...toolbarProps}>
        <SizableText
          testID="migration-active-count"
          size="$bodyXs"
          color="$textSubdued"
        >
          {copy.count(queueSize ?? all.length)}
        </SizableText>
      </XStack>
    );
  }
  const selectable = visible.filter((item) => migrationCanCheck(item, stage));
  const count = selectable.filter((item) => selected.has(item.id)).length;
  const checked = count > 0 && count === selectable.length;
  const toggle =
    selectionLocked || !selectable.length
      ? undefined
      : () => change?.(selectable, !checked);
  const editable = !!change && all.length > 0;
  const options: { title: string; data: { label: string; value: string }[] }[] =
    (editable ? migrationFilterGroups(stage) : [])
      .map((group) => ({
        title: copy[group.label],
        data: group.keys.flatMap((value) => {
          const n = filterTransferRows(
            searched,
            selected,
            value,
            threshold,
            stage,
          ).length;
          if (
            !n &&
            value !== filter &&
            !['all', 'selected', 'unselected', 'small', 'unpriced'].includes(
              value,
            )
          )
            return [];
          const label =
            value === 'small' ? `${copy.small} < $${threshold}` : copy[value];
          return [{ value, label: `${label} (${n})` }];
        }),
      }))
      .filter((group) => group.data.length);
  const activeSort = sortValue(sort);
  const defaultLabel = intl.formatMessage({ id: ETranslations.global_default });
  const fields: IPreviewSort['field'][] = ['fiatValue', 'balanceParsed', 'fee'];
  const sorts = fields.flatMap((field) =>
    [true, false].map((descending) => {
      const value = sortValue({ field, descending });
      const label = `${copy[field]} · ${descending ? copy.descending : copy.ascending}`;
      return {
        field,
        descending,
        value,
        label:
          value === defaultSortValue ? `${label} (${defaultLabel})` : label,
      };
    }),
  );
  if (reviews?.length) {
    const outcomes = options.find((section) => section.title === copy.outcome);
    if (outcomes) outcomes.data = [...outcomes.data, ...reviews];
    else options.push({ title: copy.outcome, data: reviews });
  }
  if (searching && editable)
    return (
      <XStack {...toolbarProps} gap="$1.5">
        <Stack flex={1}>
          <SearchBar
            autoFocus
            testID="preview-search"
            value={search}
            placeholder={copy.search}
            onChangeText={onSearch}
          />
        </Stack>
        <Button
          testID="migration-search-cancel"
          size="small"
          variant="tertiary"
          onPress={() => {
            onSearch('');
            setSearching(false);
          }}
        >
          {copy.cancel}
        </Button>
      </XStack>
    );
  return (
    <XStack {...toolbarProps} gap="$1">
      {editable ? (
        <XStack
          flex={1}
          minWidth={0}
          alignItems="center"
          gap="$1"
          minHeight="$9"
          collapsable={false}
          cursor={toggle ? 'pointer' : undefined}
          onPress={toggle}
        >
          <Checkbox
            testID="preview-selection-checkbox"
            disabled={!toggle}
            value={checked || (!count ? false : 'indeterminate')}
            accessibilityLabel={copy.selectAll}
            shouldStopPropagation
            onChange={toggle}
          />
          {!narrow || all.length < 100 ? (
            <SizableText
              size={narrow ? '$bodyXs' : '$bodySmMedium'}
              numberOfLines={1}
              flexShrink={1}
            >
              {copy.selectAll}
            </SizableText>
          ) : null}
          <SizableText
            testID="migration-count"
            flexShrink={0}
            size="$bodyXs"
            color="$textSubdued"
            numberOfLines={1}
          >
            {selected.size}/{all.length}
          </SizableText>
        </XStack>
      ) : (
        <Stack flex={1}>
          {all.length ? (
            <SizableText
              testID="migration-active-count"
              size="$bodyXs"
              color="$textSubdued"
            >
              {copy.count(all.length)}
            </SizableText>
          ) : null}
        </Stack>
      )}
      {editable && filter === 'small' ? (
        <Select
          testID="migration-threshold"
          title={copy.small}
          value={threshold}
          items={['1', '5', '10', '100'].map((value) => ({
            value,
            label: `< $${value}`,
          }))}
          onChange={onThreshold}
          renderTrigger={({ onPress, label }) => (
            <Button
              testID="migration-threshold-trigger"
              size="small"
              variant="tertiary"
              onPress={onPress}
            >
              {label}
            </Button>
          )}
        />
      ) : null}
      {editable && filter !== 'small' ? (
        <IconButton
          testID="preview-search-toggle"
          size="small"
          variant="tertiary"
          icon="SearchOutline"
          accessibilityLabel={copy.search}
          onPress={() => setSearching(true)}
        />
      ) : null}
      {iconOnly && editable ? (
        <IconButton
          testID="preview-view-mode"
          size="small"
          variant="secondary"
          icon={flat ? 'BulletListOutline' : 'Layers2Outline'}
          title={flat ? copy.flat : copy.grouped}
          accessibilityLabel={flat ? copy.flat : copy.grouped}
          onPress={onFlat}
        />
      ) : (
        <Button
          testID="preview-view-mode"
          size="small"
          variant="secondary"
          icon={narrow ? undefined : 'SwitchHorOutline'}
          onPress={onFlat}
        >
          {flat ? copy.flat : copy.grouped}
        </Button>
      )}
      {editable ? (
        <Select
          title=""
          testID="migration-sort"
          items={sorts}
          value={activeSort}
          floatingPanelProps={{ width: 280 }}
          placement="bottom-end"
          onChange={(value) => {
            const next = sorts.find((item) => item.value === value);
            if (next)
              onSort({ field: next.field, descending: next.descending });
          }}
          renderTrigger={({ onPress, label }) => {
            const trigger = {
              size: 'small',
              variant:
                activeSort === defaultSortValue ? 'secondary' : 'primary',
              icon: 'FilterSortOutline',
              accessibilityLabel: `${copy.sort} · ${label}`,
              onPress,
            } as const;
            return narrow ? (
              <IconButton testID="migration-sort-compact" {...trigger} />
            ) : (
              <Button testID="migration-sort-trigger" {...trigger}>
                {copy.sort}
              </Button>
            );
          }}
        />
      ) : null}
      {editable || reviews?.length ? (
        <Select<string>
          title={copy.filter}
          testID="migration-filter"
          value={filter}
          sections={options.map(({ title, data }) => ({
            title,
            data: data.map((option) => ({
              ...option,
              paddingHorizontal: '$5' as const,
            })),
          }))}
          placement="bottom-end"
          usingPercentSnapPoints
          floatingPanelProps={{ width: 280 }}
          onChange={(value) => {
            const detail = reviews?.find((item) => item.value === value);
            if (detail) detail.open();
            else onFilter(value as IMigrationFilter);
          }}
          renderTrigger={({ onPress, label }) => {
            const trigger = {
              size: 'small',
              variant: filter === 'all' ? 'secondary' : 'primary',
              icon: 'Filter1Outline',
              accessibilityLabel: `${copy.filter} · ${label}`,
              onPress,
            } as const;
            return narrow ? (
              <IconButton testID="migration-filter-trigger" {...trigger} />
            ) : (
              <Button testID="migration-filter-trigger" {...trigger}>
                {copy.filter}
              </Button>
            );
          }}
        />
      ) : null}
    </XStack>
  );
}
