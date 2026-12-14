// cspell:ignore MACD
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useIntl } from 'react-intl';

import { Button, Dialog } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { TradingViewIndicatorSettingsDialog } from './TradingViewIndicatorContent';
import {
  addTradingViewIndicatorInstance,
  removeTradingViewIndicatorInstance,
} from './TradingViewIndicatorInstances';
import {
  TRADING_VIEW_MAX_ACTIVE_SUB_INDICATORS,
  createTradingViewIndicatorSettingsValue,
  getDefaultTradingViewIndicatorIdForScope,
  getTradingViewSettingsMockIndicatorsByScope,
  normalizeTradingViewActiveSubIndicators,
  normalizeTradingViewMaxActiveSubIndicatorCount,
  resetTradingViewSettingsMockIndicator,
  toggleTradingViewSettingsMockIndicator,
  toggleTradingViewSettingsMockLine,
  updateTradingViewSettingsMockIndicatorOpacity,
  updateTradingViewSettingsMockIndicatorOpacityColor,
  updateTradingViewSettingsMockIndicatorParameter,
  updateTradingViewSettingsMockLineColor,
  updateTradingViewSettingsMockLinePeriod,
  updateTradingViewSettingsMockLineSecondaryStyle,
  updateTradingViewSettingsMockLineStyle,
} from './TradingViewSettingsMockState';
import { useSettingsDraftValue } from './TradingViewSettingsShared';

import type { ITradingViewSettingsDialogRef } from './TradingViewSettingsDialog';
import type {
  ITradingViewIndicatorSettingsValue,
  ITradingViewSettingsMockIndicatorScope,
} from './TradingViewSettingsMockState';

export type ITradingViewIndicatorSettingsProps = {
  dialogRef?: ITradingViewSettingsDialogRef;
  /** Use value for controlled committed state, or defaultValue for local state. */
  value?: ITradingViewIndicatorSettingsValue;
  defaultValue?: ITradingViewIndicatorSettingsValue;
  /** Creates the value used by Reset. */
  createDefaultValue?: () => ITradingViewIndicatorSettingsValue;
  /** Set to null to allow any number of active sub-indicators. */
  maxActiveSubIndicatorCount?: number | null;
  /**
   * Lets a sub-indicator be added more than once, e.g. two MACD panes with
   * their own periods. Only the full dialog lists the added instances.
   */
  enableIndicatorInstances?: boolean;
  displayMode?: 'focused' | 'full';
  mobileLayout?: boolean;
  initialIndicatorId?: string;
  isSubmitting?: boolean;
  /** Called when the editable draft changes. */
  onChange?: (value: ITradingViewIndicatorSettingsValue) => void;
  /** Saves the confirmed draft or the defaults from a full reset. */
  onConfirm?: (
    value: ITradingViewIndicatorSettingsValue,
  ) => void | Promise<void>;
  /** Called after a confirmation or full reset has been committed locally. */
  onConfirmSuccess?: () => void | Promise<void>;
  /** Called when the external confirmation fails. */
  onConfirmError?: (error: unknown) => void;
  onCancel?: () => void;
  onClose?: () => void;
};

function reconcileActiveSubIndicatorOrder(
  value: ITradingViewIndicatorSettingsValue,
  currentOrder: readonly string[] = [],
) {
  const activeSubIndicatorIds = value.indicators
    .filter((indicator) => indicator.scope === 'sub' && indicator.active)
    .map((indicator) => indicator.id);
  const activeSubIndicatorIdSet = new Set(activeSubIndicatorIds);
  const nextOrder = currentOrder.filter((indicatorId) =>
    activeSubIndicatorIdSet.has(indicatorId),
  );
  const nextOrderSet = new Set(nextOrder);
  for (const indicatorId of activeSubIndicatorIds) {
    if (!nextOrderSet.has(indicatorId)) {
      nextOrder.push(indicatorId);
    }
  }
  return nextOrder;
}

export function TradingViewIndicatorSettings({
  dialogRef,
  value,
  defaultValue,
  createDefaultValue = createTradingViewIndicatorSettingsValue,
  maxActiveSubIndicatorCount = TRADING_VIEW_MAX_ACTIVE_SUB_INDICATORS,
  enableIndicatorInstances = false,
  displayMode = 'full',
  mobileLayout = false,
  initialIndicatorId,
  isSubmitting = false,
  onChange,
  onConfirm,
  onConfirmSuccess,
  onConfirmError,
  onCancel,
  onClose,
}: ITradingViewIndicatorSettingsProps) {
  const activeSubIndicatorOrderRef = useRef<string[]>([]);
  const normalizedMaxActiveSubIndicatorCount = useMemo(
    () =>
      normalizeTradingViewMaxActiveSubIndicatorCount(
        maxActiveSubIndicatorCount,
      ),
    [maxActiveSubIndicatorCount],
  );
  const handleSettingsChange = useCallback(
    (nextValue: ITradingViewIndicatorSettingsValue) => {
      const normalizedNextValue = normalizeTradingViewActiveSubIndicators(
        nextValue,
        activeSubIndicatorOrderRef.current,
        normalizedMaxActiveSubIndicatorCount,
      );
      activeSubIndicatorOrderRef.current = reconcileActiveSubIndicatorOrder(
        normalizedNextValue,
        activeSubIndicatorOrderRef.current,
      );
      onChange?.(normalizedNextValue);
    },
    [normalizedMaxActiveSubIndicatorCount, onChange],
  );
  const [
    settingsValue,
    updateSettingsValue,
    commitSettingsValue,
    cancelSettingsValue,
  ] = useSettingsDraftValue({
    value,
    defaultValue,
    createDefaultValue,
    onChange: handleSettingsChange,
  });
  const normalizedSettingsValue = useMemo(
    () =>
      normalizeTradingViewActiveSubIndicators(
        settingsValue,
        activeSubIndicatorOrderRef.current,
        normalizedMaxActiveSubIndicatorCount,
      ),
    [normalizedMaxActiveSubIndicatorCount, settingsValue],
  );
  const initialIndicator = normalizedSettingsValue.indicators.find(
    (indicator) => indicator.id === initialIndicatorId,
  );
  const initialIndicatorScope = initialIndicator?.scope ?? 'main';
  const [selectedIndicatorScope, setSelectedIndicatorScope] =
    useState<ITradingViewSettingsMockIndicatorScope>(initialIndicatorScope);
  const [selectedIndicatorId, setSelectedIndicatorId] = useState(
    () =>
      initialIndicator?.id ??
      getDefaultTradingViewIndicatorIdForScope(
        normalizedSettingsValue.indicators,
        initialIndicatorScope,
      ),
  );
  const [isConfirming, setIsConfirming] = useState(false);
  const isResettingRef = useRef(false);
  const submitInProgress = isSubmitting || isConfirming;

  useEffect(() => {
    activeSubIndicatorOrderRef.current = reconcileActiveSubIndicatorOrder(
      normalizedSettingsValue,
      activeSubIndicatorOrderRef.current,
    );
    if (normalizedSettingsValue !== settingsValue) {
      updateSettingsValue(() => normalizedSettingsValue);
    }
  }, [normalizedSettingsValue, settingsValue, updateSettingsValue]);

  const visibleIndicators = useMemo(
    () =>
      getTradingViewSettingsMockIndicatorsByScope(
        normalizedSettingsValue,
        selectedIndicatorScope,
      ),
    [normalizedSettingsValue, selectedIndicatorScope],
  );
  const selectedIndicator = useMemo(
    () =>
      visibleIndicators.find(
        (indicator) => indicator.id === selectedIndicatorId,
      ) ?? visibleIndicators[0],
    [selectedIndicatorId, visibleIndicators],
  );
  const effectiveSelectedIndicatorId = selectedIndicator?.id ?? '';

  const persistValue = async (
    nextValue: ITradingViewIndicatorSettingsValue,
  ) => {
    await onConfirm?.(nextValue);
    return commitSettingsValue(nextValue);
  };

  // Draft-only like any other edit: Confirm applies it, closing discards it.
  const resetSelectedIndicator = ({ keepActive }: { keepActive: boolean }) => {
    if (submitInProgress || isResettingRef.current) {
      return;
    }

    const indicatorId = effectiveSelectedIndicatorId;
    const defaultSettingsValue = createDefaultValue();
    updateSettingsValue((currentValue) =>
      // Under the sub-indicator cap, an indicator the reset checks again is
      // the newest one, as when its box is checked by hand.
      normalizeTradingViewActiveSubIndicators(
        resetTradingViewSettingsMockIndicator(
          currentValue,
          defaultSettingsValue,
          indicatorId,
          { keepActive },
        ),
        activeSubIndicatorOrderRef.current.filter((id) => id !== indicatorId),
        normalizedMaxActiveSubIndicatorCount,
      ),
    );
  };

  const handleReset = async () => {
    if (submitInProgress || isResettingRef.current) {
      return;
    }

    if (displayMode === 'focused') {
      // The focused editor has no checkbox: its indicator stays on the chart.
      resetSelectedIndicator({ keepActive: true });
      return;
    }

    const nextValue = normalizeTradingViewActiveSubIndicators(
      createDefaultValue(),
      undefined,
      normalizedMaxActiveSubIndicatorCount,
    );
    activeSubIndicatorOrderRef.current =
      reconcileActiveSubIndicatorOrder(nextValue);
    updateSettingsValue(() => nextValue);
    if (
      !nextValue.indicators.some(
        (indicator) => indicator.id === selectedIndicatorId,
      )
    ) {
      setSelectedIndicatorId(
        getDefaultTradingViewIndicatorIdForScope(
          nextValue.indicators,
          selectedIndicatorScope,
        ),
      );
    }

    isResettingRef.current = true;
    try {
      if (await persistValue(nextValue)) {
        await onConfirmSuccess?.();
      }
    } catch (error) {
      onConfirmError?.(error);
    } finally {
      isResettingRef.current = false;
    }
  };

  const handleToggleIndicator = useCallback(
    (indicatorId: string, active: boolean) => {
      const targetIndicator = normalizedSettingsValue.indicators.find(
        (indicator) => indicator.id === indicatorId,
      );
      if (targetIndicator?.scope === 'sub') {
        const currentOrder = reconcileActiveSubIndicatorOrder(
          normalizedSettingsValue,
          activeSubIndicatorOrderRef.current,
        );
        activeSubIndicatorOrderRef.current = active
          ? [
              ...currentOrder.filter(
                (activeIndicatorId) => activeIndicatorId !== indicatorId,
              ),
              indicatorId,
            ]
          : currentOrder.filter(
              (activeIndicatorId) => activeIndicatorId !== indicatorId,
            );
      }
      updateSettingsValue((currentValue) =>
        toggleTradingViewSettingsMockIndicator(
          currentValue,
          indicatorId,
          active,
          activeSubIndicatorOrderRef.current,
          normalizedMaxActiveSubIndicatorCount,
        ),
      );
    },
    [
      normalizedMaxActiveSubIndicatorCount,
      normalizedSettingsValue,
      updateSettingsValue,
    ],
  );

  const handleAddIndicatorInstance = useCallback(
    (indicatorId: string) => {
      // Every press adds one pane of the indicator: its own while that is
      // off, another instance once it is on.
      const ownIndicator = normalizedSettingsValue.indicators.find(
        (indicator) => indicator.id === indicatorId,
      );
      if (!ownIndicator) {
        return;
      }
      // The pane that was added is the one to edit next.
      setSelectedIndicatorScope(ownIndicator.scope);
      if (!ownIndicator.active) {
        handleToggleIndicator(indicatorId, true);
        setSelectedIndicatorId(indicatorId);
        return;
      }
      let addedInstanceId: string | undefined;
      updateSettingsValue((currentValue) => {
        const result = addTradingViewIndicatorInstance({
          defaultState: createDefaultValue(),
          indicatorId,
          state: currentValue,
        });
        if (!result) {
          return currentValue;
        }
        addedInstanceId = result.instanceId;
        // The new instance is the latest one turned on, so a limit on active
        // sub-indicators keeps it.
        activeSubIndicatorOrderRef.current = [
          ...reconcileActiveSubIndicatorOrder(
            currentValue,
            activeSubIndicatorOrderRef.current,
          ),
          result.instanceId,
        ];
        return result.state;
      });
      if (addedInstanceId) {
        setSelectedIndicatorId(addedInstanceId);
      }
    },
    [
      createDefaultValue,
      handleToggleIndicator,
      normalizedSettingsValue,
      updateSettingsValue,
    ],
  );

  const handleRemoveIndicatorInstance = useCallback(
    (indicatorId: string) => {
      if (indicatorId === effectiveSelectedIndicatorId) {
        // An added instance always follows another entry of its indicator.
        const previousIndicator =
          visibleIndicators[
            visibleIndicators.findIndex(
              (indicator) => indicator.id === indicatorId,
            ) - 1
          ];
        if (previousIndicator) {
          setSelectedIndicatorId(previousIndicator.id);
        }
      }
      updateSettingsValue((currentValue) =>
        removeTradingViewIndicatorInstance(currentValue, indicatorId),
      );
    },
    [effectiveSelectedIndicatorId, updateSettingsValue, visibleIndicators],
  );

  const handleClose = () => {
    cancelSettingsValue();
    onCancel?.();
    onClose?.();
  };

  const handleConfirm = async () => {
    if (submitInProgress || isResettingRef.current) {
      return false;
    }

    let didConfirm = false;
    setIsConfirming(true);
    try {
      if (normalizedSettingsValue !== settingsValue) {
        updateSettingsValue(() => normalizedSettingsValue);
      }
      await persistValue(normalizedSettingsValue);
      didConfirm = true;
    } catch (error) {
      onConfirmError?.(error);
    } finally {
      setIsConfirming(false);
    }

    if (didConfirm) {
      try {
        await onConfirmSuccess?.();
      } catch (error) {
        onConfirmError?.(error);
        return false;
      }
    }
    return didConfirm;
  };

  return (
    <TradingViewIndicatorSettingsDialog
      dialogRef={dialogRef}
      displayMode={displayMode}
      mobileLayout={mobileLayout}
      value={normalizedSettingsValue}
      maxActiveSubIndicatorCount={normalizedMaxActiveSubIndicatorCount}
      selectedIndicatorScope={selectedIndicatorScope}
      selectedIndicatorId={effectiveSelectedIndicatorId}
      visibleIndicators={visibleIndicators}
      selectedIndicator={selectedIndicator}
      onScopeChange={(scope) => {
        setSelectedIndicatorScope(scope);
        const currentIndicator = normalizedSettingsValue.indicators.find(
          (indicator) => indicator.id === effectiveSelectedIndicatorId,
        );
        if (currentIndicator?.scope !== scope) {
          setSelectedIndicatorId(
            getDefaultTradingViewIndicatorIdForScope(
              normalizedSettingsValue.indicators,
              scope,
            ),
          );
        }
      }}
      onSelectIndicator={(indicatorId) => {
        const indicator = normalizedSettingsValue.indicators.find(
          (item) => item.id === indicatorId,
        );
        if (indicator) {
          setSelectedIndicatorScope(indicator.scope);
          setSelectedIndicatorId(indicatorId);
        }
      }}
      onToggleIndicator={handleToggleIndicator}
      onToggleLine={(lineId, enabled) => {
        updateSettingsValue((currentValue) =>
          toggleTradingViewSettingsMockLine(
            currentValue,
            effectiveSelectedIndicatorId,
            lineId,
            enabled,
          ),
        );
      }}
      onLinePeriodChange={(lineId, period) => {
        updateSettingsValue((currentValue) =>
          updateTradingViewSettingsMockLinePeriod(
            currentValue,
            effectiveSelectedIndicatorId,
            lineId,
            period,
          ),
        );
      }}
      onLineStyleChange={(lineId, style) => {
        updateSettingsValue((currentValue) =>
          updateTradingViewSettingsMockLineStyle(
            currentValue,
            effectiveSelectedIndicatorId,
            lineId,
            style,
          ),
        );
      }}
      onLineSecondaryStyleChange={(lineId, style) => {
        updateSettingsValue((currentValue) =>
          updateTradingViewSettingsMockLineSecondaryStyle(
            currentValue,
            effectiveSelectedIndicatorId,
            lineId,
            style,
          ),
        );
      }}
      onLineColorChange={(lineId, color) => {
        updateSettingsValue((currentValue) =>
          updateTradingViewSettingsMockLineColor(
            currentValue,
            effectiveSelectedIndicatorId,
            lineId,
            color,
          ),
        );
      }}
      onOpacityChange={(indicatorId, opacity) => {
        updateSettingsValue((currentValue) =>
          updateTradingViewSettingsMockIndicatorOpacity(
            currentValue,
            indicatorId,
            opacity,
          ),
        );
      }}
      onOpacityColorChange={(indicatorId, role, color) => {
        updateSettingsValue((currentValue) =>
          updateTradingViewSettingsMockIndicatorOpacityColor(
            currentValue,
            indicatorId,
            role,
            color,
          ),
        );
      }}
      onParameterChange={(parameterId, nextValue) => {
        updateSettingsValue((currentValue) =>
          updateTradingViewSettingsMockIndicatorParameter(
            currentValue,
            effectiveSelectedIndicatorId,
            parameterId,
            nextValue,
          ),
        );
      }}
      onAddIndicatorInstance={
        enableIndicatorInstances ? handleAddIndicatorInstance : undefined
      }
      onRemoveIndicatorInstance={
        enableIndicatorInstances ? handleRemoveIndicatorInstance : undefined
      }
      onReset={() => void handleReset()}
      // Like the full reset, this puts the checkbox back to its default too.
      onResetIndicator={() => resetSelectedIndicator({ keepActive: false })}
      onConfirm={handleConfirm}
      onClose={handleClose}
      isSubmitting={submitInProgress}
    />
  );
}

export function TradingViewIndicatorSettingsMockGallery() {
  const intl = useIntl();
  return (
    <Button
      testID="trading-view-indicator-settings-gallery-trigger"
      onPress={() =>
        Dialog.show({
          dialogContainer: ({ ref }) => (
            <TradingViewIndicatorSettings dialogRef={ref} />
          ),
        })
      }
    >
      {intl.formatMessage({ id: ETranslations.market_indicators })}
    </Button>
  );
}
