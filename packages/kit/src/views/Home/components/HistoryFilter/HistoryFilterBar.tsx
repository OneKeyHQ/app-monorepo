import { useContext } from 'react';

import { useIntl } from 'react-intl';
import { StyleSheet } from 'react-native';

import { SearchBar, Stack, XStack, YStack } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EHomeWalletTab } from '@onekeyhq/shared/types/wallet';

import { HomeStickyHeaderContext } from '../HomeStickyHeaderContext';

import { useHistoryFilterConditions } from './HistoryFilterContext';
import {
  HistoryClearFilters,
  HistoryMoreMenu,
  HistoryPeriodFilter,
  HistoryTokenFilter,
  HistoryTypeFilter,
} from './HistoryFilterControls';
import {
  HistoryFilterStickyPortal,
  usePinnedHistoryFilter,
} from './HistoryFilterSticky';
import { isHistoryFilterActive } from './historyFilterUtils';
import { useHistoryFilterBarVisible } from './useHistoryFilterBarVisible';
import { useHistoryFilterLine } from './useHistoryFilterLine';

// Type, token and period as dropdowns whose label is the current value, the
// More menu, Clear right after them, and the search at the end.
function HistoryFilterRow() {
  const intl = useIntl();
  const filter = useHistoryFilterConditions();
  const { lineRef, focusFirstChip } = useHistoryFilterLine();
  if (!filter) return null;
  const { conditions, setConditions } = filter;
  const searchLabel = intl.formatMessage({
    id: ETranslations.history_search_address_or_hash__title,
  });
  return (
    <XStack
      ref={lineRef}
      px="$pagePadding"
      gap="$2"
      alignItems="center"
      flexWrap="wrap"
      rowGap="$2"
    >
      <HistoryTypeFilter />
      <HistoryTokenFilter />
      <HistoryPeriodFilter />
      <HistoryMoreMenu />
      <HistoryClearFilters
        active={isHistoryFilterActive(conditions)}
        onCleared={focusFirstChip}
      />
      <Stack flex={1} />
      <SearchBar
        size="small"
        value={conditions.search}
        onChangeText={(text) => setConditions({ search: text })}
        onKeyPress={(e) => {
          if (e.nativeEvent.key === 'Escape' && conditions.search) {
            setConditions({ search: '' });
          }
        }}
        placeholder={searchLabel}
        aria-label={searchLabel}
        // Addresses and hashes: no spelling marks, corrections, capitals or
        // password-manager suggestions.
        spellCheck={false}
        autoCorrect={false}
        autoCapitalize="none"
        data-form-type="other"
        data-1p-ignore=""
        data-lpignore="true"
        data-bwignore="true"
        // 240 wide when there is room; it gives up width before it would wrap
        // onto its own line and push the list down.
        containerProps={{
          flexBasis: 160,
          flexGrow: 1,
          minWidth: 160,
          maxWidth: 240,
        }}
        testID="history-filter-search"
      />
    </XStack>
  );
}

// Rendered in the History tab's sub-header on wide web layouts. Once it
// scrolls under the tab bar, a copy stays pinned below it.
export function HistoryFilterBar() {
  const visible = useHistoryFilterBarVisible();
  const sticky = useContext(HomeStickyHeaderContext);
  const portalTarget = sticky?.portalTarget;
  const { inflowRef, pinnedRef, pinned } = usePinnedHistoryFilter(
    sticky?.stickyHost ?? null,
    visible && !!portalTarget && sticky?.activeTabId === EHomeWalletTab.History,
  );
  if (!visible) return null;
  return (
    <>
      <YStack ref={inflowRef} pt="$4" pb="$1">
        <HistoryFilterRow />
      </YStack>
      {pinned && portalTarget ? (
        <HistoryFilterStickyPortal target={portalTarget}>
          <YStack ref={pinnedRef} bg="$bgApp">
            <YStack py="$2">
              <HistoryFilterRow />
            </YStack>
            {/* The line under the pinned row spans the content, from the
                first chip to the search's end like the rows' own lines, not
                the page's padding around it. */}
            <Stack
              aria-hidden
              mx="$pagePadding"
              h={StyleSheet.hairlineWidth}
              bg="$borderSubdued"
            />
          </YStack>
        </HistoryFilterStickyPortal>
      ) : null}
    </>
  );
}
