import { Dialog } from '@onekeyhq/components';
import type { ITradingViewNativeIndicatorSettings } from '@onekeyhq/shared/types/tradingViewNative';

import {
  type ITradingViewIndicatorSettingsValue,
  TradingViewIndicatorSettings,
} from '../TradingViewChartControls/chartSettings';

import {
  createTradingViewNativeIndicatorSettingsValue,
  getTradingViewNativeIndicatorSettings,
} from './indicatorSettingsAdapter';
import { localizeTradingViewNativeIndicatorSettingsValue } from './indicatorSettingsLocalization';

import type { IIndicatorSettingsIntl } from './indicatorSettingsLocalization';
import type { ITradingViewNativeStorageNamespace } from './types';
import type { ITradingViewSettingsDialogRef } from '../TradingViewChartControls/chartSettings/TradingViewSettingsDialog';

export function showTradingViewNativeIndicatorSettingsDialog({
  displayMode = 'full',
  hostDocument,
  initialIndicatorId,
  intl,
  onConfirm,
  storageNamespace,
  value,
}: {
  displayMode?: 'focused' | 'full';
  /** The chart's document when that is not the app's own. */
  hostDocument?: Document;
  /**
   * The entry the dialog opens on: an indicator, or the instance id of a pane
   * added to a sub-indicator.
   */
  initialIndicatorId?: string;
  intl: IIndicatorSettingsIntl;
  onConfirm: (
    value: ITradingViewNativeIndicatorSettings,
  ) => void | Promise<void>;
  storageNamespace?: ITradingViewNativeStorageNamespace;
  value: ITradingViewIndicatorSettingsValue;
}) {
  const isFocused = displayMode === 'focused';
  const dialogInstanceRef: {
    current: ReturnType<typeof Dialog.show> | undefined;
  } = {
    current: undefined,
  };
  const closeDialog = () => dialogInstanceRef.current?.close();

  const renderContent = (dialogRef?: ITradingViewSettingsDialogRef) => (
    <TradingViewIndicatorSettings
      dialogRef={dialogRef}
      displayMode={displayMode}
      mobileLayout={isFocused}
      initialIndicatorId={initialIndicatorId}
      value={value}
      createDefaultValue={() => {
        const defaults = createTradingViewNativeIndicatorSettingsValue();
        if (storageNamespace === 'perps') {
          const volume = defaults.indicators.find(({ id }) => id === 'VOL');
          if (volume) {
            volume.active = true;
          }
        }
        return localizeTradingViewNativeIndicatorSettingsValue(defaults, intl);
      }}
      maxActiveSubIndicatorCount={null}
      // The mobile sheet edits one indicator and has no list to add to.
      enableIndicatorInstances={!isFocused}
      onClose={() => {
        void closeDialog();
      }}
      onConfirm={async (nextValue) => {
        await onConfirm(getTradingViewNativeIndicatorSettings(nextValue));
      }}
      onConfirmSuccess={async () => {
        await closeDialog();
      }}
    />
  );
  const dialogInstance = Dialog.show(
    isFocused
      ? {
          hostDocument,
          title: value.indicators.find(
            (indicator) => indicator.id === initialIndicatorId,
          )?.title,
          showFooter: false,
          testID: 'trading-view-native-indicator-settings-dialog',
          floatingPanelProps: { width: '100%', maxWidth: '100%' },
          onOpenAutoFocus: (event) => {
            const container = event.currentTarget;
            if (
              typeof HTMLElement !== 'undefined' &&
              container instanceof HTMLElement
            ) {
              event.preventDefault();
              container.tabIndex = -1;
              container.focus({ preventScroll: true });
            }
          },
          renderContent: renderContent(),
        }
      : { hostDocument, dialogContainer: ({ ref }) => renderContent(ref) },
  );
  dialogInstanceRef.current = dialogInstance;

  return dialogInstance;
}
