import {
  TRADING_VIEW_NATIVE_ALL_INDICATORS,
  isTradingViewNativeIndicator,
  isTradingViewNativeSubIndicator,
  resolveTradingViewNativeIndicatorId,
} from '../../TradingViewNative/utils/chartIndicators/indicatorCatalog';

import type {
  ITradingViewIndicatorOption,
  ITradingViewNativeIndicatorSelection,
} from '../types';

export function getAppNativeIndicators(
  activeIndicatorValues: ReadonlySet<string>,
): ITradingViewIndicatorOption[] {
  return TRADING_VIEW_NATIVE_ALL_INDICATORS.map((indicator) => ({
    label: indicator,
    value: indicator,
    active: activeIndicatorValues.has(indicator),
  }));
}

function getCanonicalIndicatorId(indicator: ITradingViewIndicatorOption) {
  return resolveTradingViewNativeIndicatorId(indicator.value, indicator.label);
}

function hasActiveIndicatorValue(
  activeIndicatorValues: ReadonlySet<string>,
  indicator: ITradingViewIndicatorOption,
  canonicalIndicatorId: string,
) {
  return (
    activeIndicatorValues.has(canonicalIndicatorId) ||
    activeIndicatorValues.has(indicator.value)
  );
}

export function getIndicatorSections(
  indicators: ITradingViewIndicatorOption[],
) {
  const mainIndicators: ITradingViewIndicatorOption[] = [];
  const subIndicators: ITradingViewIndicatorOption[] = [];

  indicators.forEach((indicator) => {
    const indicatorId = getCanonicalIndicatorId(indicator);
    if (indicatorId && isTradingViewNativeIndicator(indicatorId)) {
      mainIndicators.push(indicator);
    } else if (indicatorId && isTradingViewNativeSubIndicator(indicatorId)) {
      subIndicators.push(indicator);
    }
  });

  return { mainIndicators, subIndicators };
}

/** Panes of each sub-indicator that the chart shows more than once. */
export type ITradingViewNativeSubIndicatorPaneCounts = Readonly<
  Record<string, number>
>;

export function getTradingViewNativeSubIndicatorPaneCounts(
  indicators: readonly ITradingViewIndicatorOption[],
): ITradingViewNativeSubIndicatorPaneCounts | undefined {
  let paneCounts: Record<string, number> | undefined;
  for (const indicator of indicators) {
    if (indicator.paneCount !== undefined && indicator.paneCount > 1) {
      paneCounts ??= {};
      paneCounts[indicator.value] = indicator.paneCount;
    }
  }
  return paneCounts;
}

/**
 * Sub-indicator panes the given indicators take. The limit on sub-indicators
 * is a limit on panes, so one shown in several counts with all of them.
 */
export function getTradingViewNativeSubIndicatorCount(
  activeIndicatorValues: ReadonlySet<string>,
  subIndicatorPaneCounts?: ITradingViewNativeSubIndicatorPaneCounts,
) {
  let count = 0;
  activeIndicatorValues.forEach((indicatorValue) => {
    if (isTradingViewNativeSubIndicator(indicatorValue)) {
      count += subIndicatorPaneCounts?.[indicatorValue] ?? 1;
    }
  });
  return count;
}

export function canToggleTradingViewNativeIndicatorOn({
  indicatorValue,
  activeIndicatorValues,
  maxSelectableSubIndicatorCount,
  subIndicatorPaneCounts,
}: {
  indicatorValue: string;
  activeIndicatorValues: ReadonlySet<string>;
  maxSelectableSubIndicatorCount?: number;
  subIndicatorPaneCounts?: ITradingViewNativeSubIndicatorPaneCounts;
}) {
  const normalizedMaxSelectableSubIndicatorCount =
    typeof maxSelectableSubIndicatorCount === 'number' &&
    Number.isFinite(maxSelectableSubIndicatorCount)
      ? Math.max(0, Math.floor(maxSelectableSubIndicatorCount))
      : undefined;

  if (
    normalizedMaxSelectableSubIndicatorCount === undefined ||
    !isTradingViewNativeSubIndicator(indicatorValue) ||
    activeIndicatorValues.has(indicatorValue)
  ) {
    return true;
  }

  // One that is selected again in a dialog gets back every pane it had, so it
  // has to fit with all of them.
  return (
    getTradingViewNativeSubIndicatorCount(
      activeIndicatorValues,
      subIndicatorPaneCounts,
    ) +
      (subIndicatorPaneCounts?.[indicatorValue] ?? 1) <=
    normalizedMaxSelectableSubIndicatorCount
  );
}

export function getNativeIndicatorSelectionUpdates({
  indicators,
  originalActiveIndicatorValues,
  nextActiveIndicatorValues,
}: {
  indicators: ITradingViewIndicatorOption[];
  originalActiveIndicatorValues: ReadonlySet<string>;
  nextActiveIndicatorValues: ReadonlySet<string>;
}): Array<[indicatorId: string, desiredActive: boolean]> {
  const removedIndicators = indicators.flatMap<[string, boolean]>(
    (indicator) => {
      const indicatorId = getCanonicalIndicatorId(indicator);
      return indicatorId !== null &&
        hasActiveIndicatorValue(
          originalActiveIndicatorValues,
          indicator,
          indicatorId,
        ) &&
        !hasActiveIndicatorValue(
          nextActiveIndicatorValues,
          indicator,
          indicatorId,
        )
        ? [[indicatorId, false]]
        : [];
    },
  );
  const addedIndicators = indicators.flatMap<[string, boolean]>((indicator) => {
    const indicatorId = getCanonicalIndicatorId(indicator);
    return indicatorId !== null &&
      !hasActiveIndicatorValue(
        originalActiveIndicatorValues,
        indicator,
        indicatorId,
      ) &&
      hasActiveIndicatorValue(nextActiveIndicatorValues, indicator, indicatorId)
      ? [[indicatorId, true]]
      : [];
  });

  return [...removedIndicators, ...addedIndicators];
}

export function commitNativeIndicatorSelection({
  indicators,
  nextActiveIndicatorValues,
  onSelect,
  onSelectionConfirm,
  originalActiveIndicatorValues,
  pendingSelection,
}: {
  indicators: ITradingViewIndicatorOption[];
  nextActiveIndicatorValues: ReadonlySet<string>;
  onSelect: (indicatorName: string, desiredActive: boolean) => void;
  onSelectionConfirm?: (
    selection: ITradingViewNativeIndicatorSelection,
  ) => void | Promise<void>;
  originalActiveIndicatorValues: ReadonlySet<string>;
  pendingSelection?: Pick<
    ITradingViewNativeIndicatorSelection,
    'replaceMainIndicators' | 'replaceSubIndicators'
  >;
}): void | Promise<void> {
  const selectionUpdates = getNativeIndicatorSelectionUpdates({
    indicators,
    originalActiveIndicatorValues,
    nextActiveIndicatorValues,
  });
  // Retry scopes from an unacknowledged write even when their edits were undone.
  const replaceMainIndicators =
    !!pendingSelection?.replaceMainIndicators ||
    selectionUpdates.some(([indicatorId]) =>
      isTradingViewNativeIndicator(indicatorId),
    );
  const replaceSubIndicators =
    !!pendingSelection?.replaceSubIndicators ||
    selectionUpdates.some(([indicatorId]) =>
      isTradingViewNativeSubIndicator(indicatorId),
    );
  if (!replaceMainIndicators && !replaceSubIndicators) {
    return;
  }
  if (onSelectionConfirm) {
    return onSelectionConfirm({
      activeIndicatorValues: new Set(nextActiveIndicatorValues),
      replaceMainIndicators,
      replaceSubIndicators,
    });
  }
  selectionUpdates.forEach(([indicatorName, desiredActive]) => {
    onSelect(indicatorName, desiredActive);
  });
}
