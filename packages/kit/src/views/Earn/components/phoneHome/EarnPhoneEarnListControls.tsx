import { useMemo } from 'react';

import { useIntl } from 'react-intl';

import {
  IconButton,
  ScrollView,
  SearchBar,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { getEarnAssetClassLabel } from '../../pages/EarnAssetSelect/earnAssetClassLabel';
import { EarnMobileSortControl } from '../EarnMobileSortControl';
import { NetworkFilterControl } from '../NetworkFilterControl';

import type {
  IEarnHomeListCategory,
  IEarnHomeListSort,
} from '../desktopHome/earnDesktopHome.utils';
import type {
  IEarnSortDirection,
  IEarnSortOption,
} from '../EarnMobileSortControl';

const toSortControl = (sort: IEarnHomeListSort) => ({
  key: sort === 'default' ? 'default' : 'apr',
  direction: (sort === 'aprAsc' ? 'asc' : 'desc') as IEarnSortDirection,
});

const fromSortControl = (
  key: string,
  direction: IEarnSortDirection,
): IEarnHomeListSort => {
  if (key !== 'apr') {
    return 'default';
  }
  return direction === 'asc' ? 'aprAsc' : 'aprDesc';
};

/**
 * The Earn tab's controls (P400): the categories, then the network filter
 * (P472), the sort sheet (P473) and the search (P474). The search opens a
 * field over the filters, with Cancel to close it and let its words go
 */
export function EarnPhoneEarnListControls({
  categories,
  category,
  onCategoryChange,
  availableNetworkIds,
  networkAssetCounts,
  selectedNetworkIds,
  onNetworksChange,
  sort,
  onSortChange,
  isSearching,
  searchText,
  onSearchTextChange,
  onOpenSearch,
  onCancelSearch,
}: {
  categories: IEarnHomeListCategory[];
  category: IEarnHomeListCategory;
  onCategoryChange: (category: IEarnHomeListCategory) => void;
  availableNetworkIds: string[];
  networkAssetCounts: Record<string, number>;
  selectedNetworkIds: string[];
  onNetworksChange: (networkIds: string[]) => void;
  sort: IEarnHomeListSort;
  onSortChange: (sort: IEarnHomeListSort) => void;
  isSearching: boolean;
  searchText: string;
  onSearchTextChange: (text: string) => void;
  onOpenSearch: () => void;
  onCancelSearch: () => void;
}) {
  const intl = useIntl();
  // Default keeps the rows with a deposit first (HOME-18); the trigger names
  // the rate either way, as the design's filter row does
  const sortOptions = useMemo<IEarnSortOption[]>(() => {
    const rateLabel = intl.formatMessage({ id: ETranslations.defi_apr_apy });
    return [
      {
        label: intl.formatMessage({ id: ETranslations.global_default }),
        triggerLabel: rateLabel,
        value: 'default',
      },
      {
        label: `${rateLabel} ${intl.formatMessage({
          id: ETranslations.high_to_low__action,
        })}`,
        triggerLabel: rateLabel,
        value: 'apr',
        direction: 'desc',
      },
      {
        label: `${rateLabel} ${intl.formatMessage({
          id: ETranslations.low_to_high__action,
        })}`,
        triggerLabel: rateLabel,
        value: 'apr',
        direction: 'asc',
      },
    ];
  }, [intl]);
  const sortControl = toSortControl(sort);
  const labelOf = (item: IEarnHomeListCategory) => {
    if (item === 'all') {
      return intl.formatMessage({ id: ETranslations.global_all });
    }
    if (item === 'fixedIncome') {
      return intl.formatMessage({ id: ETranslations.earn_fixed_income });
    }
    return getEarnAssetClassLabel(intl, item);
  };
  return (
    <YStack testID="earn-phone-list-controls" gap="$3" pb="$2">
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ px: '$pagePadding', gap: '$2' }}
      >
        {categories.map((item) => {
          const isActive = item === category;
          return (
            <XStack
              key={item}
              testID={`earn-phone-category-${item}`}
              role="button"
              aria-pressed={isActive}
              h="$8"
              ai="center"
              px="$3"
              borderRadius="$full"
              bg={isActive ? '$bgActive' : '$bgSubdued'}
              userSelect="none"
              pressStyle={{ bg: '$bgActive' }}
              onPress={() => onCategoryChange(item)}
            >
              <SizableText
                size="$bodyMdMedium"
                color={isActive ? '$text' : '$textSubdued'}
              >
                {labelOf(item)}
              </SizableText>
            </XStack>
          );
        })}
      </ScrollView>
      {isSearching ? (
        <XStack px="$pagePadding" ai="center" gap="$3">
          <YStack flex={1}>
            <SearchBar
              testID="earn-phone-search"
              autoFocus
              value={searchText}
              onChangeText={onSearchTextChange}
              placeholder={intl.formatMessage({
                id: ETranslations.global_search,
              })}
            />
          </YStack>
          <SizableText
            testID="earn-phone-search-cancel"
            role="button"
            size="$bodyLgMedium"
            userSelect="none"
            pressStyle={{ opacity: 0.5 }}
            onPress={onCancelSearch}
          >
            {intl.formatMessage({ id: ETranslations.global_cancel })}
          </SizableText>
        </XStack>
      ) : (
        <XStack px="$pagePadding" ai="center" gap="$4" minHeight="$8">
          <NetworkFilterControl
            testID="earn-phone-network-filter"
            variant="compact"
            availableNetworkIds={availableNetworkIds}
            selectedNetworkIds={selectedNetworkIds}
            networkAssetCounts={networkAssetCounts}
            countLabel={intl.formatMessage({ id: ETranslations.earn_tokens })}
            onSelectionChange={onNetworksChange}
          />
          <EarnMobileSortControl
            testID="earn-phone-sort"
            compact
            sortKey={sortControl.key}
            sortDirection={sortControl.direction}
            options={sortOptions}
            onSortChange={(key, direction) =>
              onSortChange(fromSortControl(key, direction))
            }
            getOptionTestID={(option) =>
              `earn-phone-sort-${option.value}-${option.direction ?? 'none'}`
            }
          />
          <XStack flex={1} />
          <IconButton
            testID="earn-phone-search-open"
            aria-label={intl.formatMessage({ id: ETranslations.global_search })}
            icon="SearchOutline"
            variant="tertiary"
            size="small"
            onPress={onOpenSearch}
          />
        </XStack>
      )}
    </YStack>
  );
}
