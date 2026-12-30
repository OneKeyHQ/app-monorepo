import { useIntl } from 'react-intl';

import {
  Haptics,
  Icon,
  SizableText,
  Stack,
  XStack,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  useHistoryFilterConditions,
  useHistoryFilterDerived,
} from './HistoryFilterContext';
import {
  HISTORY_FILTER_FOCUS_RING,
  historyFilterCategoryLabel,
  pressableButtonProps,
} from './HistoryFilterControls';
import {
  getHistorySearchKey,
  isHistoryFilterActive,
} from './historyFilterUtils';
import { useHistoryFilterBarVisible } from './useHistoryFilterBarVisible';
import { useHistoryPeriodLabel } from './useHistoryPeriods';
import { useOpenHistoryFilterPage } from './useOpenHistoryFilterPage';

const CLEAR_OVERHANG = 4;
// The History tab's filter button (TabHeaderSettings).
const FILTER_BUTTON_TEST_ID = 'home-filter-scam-history-supported-icon-btn';
const clearTestID = (key: string) => `history-filter-applied-${key}-clear`;

// Web keyboard: a clear removes the control that has focus, so focus goes on
// to the given control once the row has re-rendered.
function focusAfterClear(testID: string) {
  if (!platformEnv.isRuntimeBrowser) return;
  requestAnimationFrame(() => {
    document
      .querySelector<HTMLElement>(`[data-testid="${testID}"]`)
      ?.focus({ preventScroll: true });
  });
}

type IAppliedChip = {
  key: string;
  name: string;
  value: string;
  clear: () => void;
};

// A 32-tall pill in 44×44 slots: the value and the × each get a full
// fingertip, side by side, so a thumb meant for × does not open the page.
// The × slot runs 4pt past the drawn pill, into the gap after it.
function AppliedChip({
  chip,
  clearLabel,
  focusAfter,
  onOpen,
}: {
  chip: IAppliedChip;
  clearLabel: string;
  // Where focus goes once this chip is cleared.
  focusAfter: string;
  onOpen: () => void;
}) {
  const clear = () => {
    Haptics.selection();
    chip.clear();
    focusAfterClear(focusAfter);
  };
  return (
    <XStack h={44} alignItems="center" flexShrink={1} minWidth={0}>
      <Stack
        position="absolute"
        top={6}
        bottom={6}
        left={0}
        right={CLEAR_OVERHANG}
        borderRadius="$full"
        bg="$bgInverse"
        pointerEvents="none"
      />
      <XStack
        h={44}
        minWidth={44}
        flexShrink={1}
        pl="$3"
        alignItems="center"
        cursor="default"
        userSelect="none"
        borderRadius="$full"
        hoverStyle={{ opacity: 0.8 }}
        pressStyle={{ opacity: 0.6 }}
        focusVisibleStyle={HISTORY_FILTER_FOCUS_RING}
        onPress={onOpen}
        {...pressableButtonProps(onOpen)}
        role="button"
        aria-label={`${chip.name}: ${chip.value}`}
        testID={`history-filter-applied-${chip.key}`}
      >
        <SizableText
          size="$bodyMdMedium"
          color="$textInverse"
          numberOfLines={1}
          flexShrink={1}
          // A date range is read whole (one across New Year names both years) and fits a phone's line; a token's
          // symbol or a search can run long. Only a line too narrow for it cuts it short.
          maxWidth={chip.key === 'date' ? undefined : 160}
        >
          {chip.value}
        </SizableText>
      </XStack>
      <XStack
        w={44}
        h={44}
        alignItems="center"
        justifyContent="center"
        cursor="default"
        borderRadius="$full"
        hoverStyle={{ opacity: 0.8 }}
        pressStyle={{ opacity: 0.6 }}
        focusVisibleStyle={HISTORY_FILTER_FOCUS_RING}
        onPress={clear}
        {...pressableButtonProps(clear)}
        role="button"
        aria-label={`${clearLabel} ${chip.name}`}
        testID={clearTestID(chip.key)}
      >
        <Icon name="CrossedSmallOutline" size="$4" color="$iconInverse" />
      </XStack>
    </XStack>
  );
}

// Small screens: what is filtering the list, shown only while something is.
// A value reopens the filter page, its × drops it.
export function HistoryFilterAppliedRow() {
  const intl = useIntl();
  const filter = useHistoryFilterConditions();
  const { tokens } = useHistoryFilterDerived();
  const periodLabel = useHistoryPeriodLabel();
  const barVisible = useHistoryFilterBarVisible();
  const openFilterPage = useOpenHistoryFilterPage();
  if (barVisible || !filter || !isHistoryFilterActive(filter.conditions)) {
    return null;
  }
  const c = filter.conditions;
  const t = (id: ETranslations) => intl.formatMessage({ id });
  const chips: IAppliedChip[] = [];
  if (c.category !== 'all') {
    chips.push({
      key: 'type',
      name: t(ETranslations.dexmarket_details_history_type),
      value: historyFilterCategoryLabel(intl, c.category),
      clear: () => filter.setConditions({ category: 'all' }),
    });
  }
  if (c.tokenKey) {
    chips.push({
      key: 'token',
      name: t(ETranslations.tokens__title),
      value:
        tokens.find((token) => token.key === c.tokenKey)?.symbol ??
        c.tokenSymbol ??
        '',
      clear: () =>
        filter.setConditions({ tokenKey: undefined, tokenSymbol: undefined }),
    });
  }
  if (c.range?.start) {
    chips.push({
      key: 'date',
      name: t(ETranslations.global_date),
      value: periodLabel,
      clear: () => filter.setConditions({ range: undefined }),
    });
  }
  // Set on a wide layout before the window narrowed; small screens have no
  // search box, so it can only be dropped here.
  if (getHistorySearchKey(c)) {
    chips.push({
      key: 'search',
      name: t(ETranslations.global_search),
      value: `“${c.search.trim()}”`,
      clear: () => filter.setConditions({ search: '' }),
    });
  }
  const clearLabel = t(ETranslations.global_clear);
  const clearAll = () => {
    Haptics.selection();
    filter.clearConditions();
    focusAfterClear(FILTER_BUTTON_TEST_ID);
  };
  // After a clear, focus moves to the next ×, else the one before, else the
  // filter button once the row is gone.
  const chipNodes = chips.map((chip, i) => (
    <AppliedChip
      key={chip.key}
      chip={chip}
      clearLabel={clearLabel}
      focusAfter={
        chips[i + 1] || chips[i - 1]
          ? clearTestID((chips[i + 1] ?? chips[i - 1]).key)
          : FILTER_BUTTON_TEST_ID
      }
      onOpen={openFilterPage}
    />
  ));
  const lastChip = chipNodes.pop();
  return (
    // Wraps rather than scrolls: a condition scrolled out of view would still
    // filter the list unseen. Clear holds on to the last chip, so it never
    // sits alone on a line of its own.
    <XStack
      flexWrap="wrap"
      px="$pagePadding"
      // With the × slots' overhang, pills sit 8pt apart.
      columnGap="$1"
      testID="history-filter-applied"
    >
      {chipNodes}
      <XStack columnGap="$1" alignItems="center" maxWidth="100%">
        {lastChip}
        <XStack
          h={44}
          minWidth={44}
          px="$2"
          alignItems="center"
          justifyContent="center"
          cursor="default"
          userSelect="none"
          borderRadius="$2"
          hoverStyle={{ opacity: 0.8 }}
          pressStyle={{ opacity: 0.6 }}
          focusVisibleStyle={HISTORY_FILTER_FOCUS_RING}
          onPress={clearAll}
          {...pressableButtonProps(clearAll)}
          role="button"
          testID="history-filter-applied-clear-all"
        >
          <SizableText size="$bodyMdMedium" color="$textSubdued">
            {clearLabel}
          </SizableText>
        </XStack>
      </XStack>
    </XStack>
  );
}
