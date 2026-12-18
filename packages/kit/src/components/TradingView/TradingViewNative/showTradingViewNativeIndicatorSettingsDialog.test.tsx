/** @jest-environment jsdom */

import type { ReactElement } from 'react';

import { showTradingViewNativeIndicatorSettingsDialog } from './showTradingViewNativeIndicatorSettingsDialog';

import type { IIndicatorSettingsIntl } from './indicatorSettingsLocalization';
import type {
  ITradingViewIndicatorSettingsProps,
  ITradingViewIndicatorSettingsValue,
} from '../TradingViewChartControls/chartSettings';
import type { ITradingViewSettingsDialogRef } from '../TradingViewChartControls/chartSettings/TradingViewSettingsDialog';

type IDialogConfig = {
  dialogContainer?: (props: {
    ref: ITradingViewSettingsDialogRef;
  }) => ReactElement<ITradingViewIndicatorSettingsProps>;
  onOpenAutoFocus?: (event: Event) => void;
  floatingPanelProps: {
    maxWidth: number | string;
    width: number | string;
  };
  renderContent: ReactElement<ITradingViewIndicatorSettingsProps>;
};

const mockCloseDialog = jest.fn(() => Promise.resolve());
const mockShowDialog = jest.fn((_config: IDialogConfig) => ({
  close: mockCloseDialog,
}));

jest.mock('@onekeyhq/components', () => ({
  Dialog: {
    show: (config: IDialogConfig) => mockShowDialog(config),
  },
}));

jest.mock('../TradingViewChartControls/chartSettings', () => ({
  TRADING_VIEW_SETTINGS_SCHEMA_VERSION: 1,
  TradingViewIndicatorSettings: () => null,
  createTradingViewIndicatorSettingsValue: () => ({ indicators: [] }),
}));

describe('showTradingViewNativeIndicatorSettingsDialog', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('moves opening focus to the container and leaves inputs available for manual focus', () => {
    showTradingViewNativeIndicatorSettingsDialog({
      displayMode: 'focused',
      intl: { formatMessage: ({ id }) => id },
      onConfirm: jest.fn(),
      value: { indicators: [], schemaVersion: 1 },
    });
    const { onOpenAutoFocus } = mockShowDialog.mock.calls[0][0];
    const trigger = document.createElement('button');
    const container = document.createElement('div');
    const input = document.createElement('input');
    container.append(input);
    document.body.append(trigger, container);
    trigger.focus();

    const event = new Event('dialog-open', { cancelable: true });
    container.addEventListener('dialog-open', (openEvent) =>
      onOpenAutoFocus?.(openEvent),
    );
    container.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(container);
    expect(container.tabIndex).toBe(-1);
    input.focus();
    expect(document.activeElement).toBe(input);

    container.remove();
    trigger.remove();
  });

  it('closes only after the child has committed a successful confirmation', async () => {
    const value: ITradingViewIndicatorSettingsValue = {
      indicators: [],
      schemaVersion: 1,
    };
    const onConfirm = jest.fn(() => Promise.resolve());
    const intl: IIndicatorSettingsIntl = {
      formatMessage: ({ id }) => id,
    };

    showTradingViewNativeIndicatorSettingsDialog({
      displayMode: 'focused',
      initialIndicatorId: 'RSI',
      intl,
      onConfirm,
      value,
    });
    const props = mockShowDialog.mock.calls[0][0].renderContent.props;
    expect(props.maxActiveSubIndicatorCount).toBeNull();
    expect(props.displayMode).toBe('focused');
    expect(props.initialIndicatorId).toBe('RSI');
    // The sheet edits one indicator; it has no list to add instances to.
    expect(props.enableIndicatorInstances).toBe(false);
    expect(mockShowDialog.mock.calls[0][0].floatingPanelProps).toEqual(
      expect.objectContaining({ maxWidth: '100%', width: '100%' }),
    );

    await props.onConfirm?.(value);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(mockCloseDialog).not.toHaveBeenCalled();

    await props.onConfirmSuccess?.();
    expect(mockCloseDialog).toHaveBeenCalledTimes(1);
  });

  it('mounts the full editor through the common dialog container', () => {
    showTradingViewNativeIndicatorSettingsDialog({
      intl: { formatMessage: ({ id }) => id },
      onConfirm: jest.fn(),
      value: { indicators: [], schemaVersion: 1 },
    });
    const dialogRef: ITradingViewSettingsDialogRef = { current: null };
    const props = mockShowDialog.mock.calls[0][0].dialogContainer?.({
      ref: dialogRef,
    }).props;
    expect(props?.displayMode).toBe('full');
    expect(props?.dialogRef).toBe(dialogRef);
  });

  it('lets the full editor add instances and opens on the pressed pane', () => {
    showTradingViewNativeIndicatorSettingsDialog({
      initialIndicatorId: 'MACD#2',
      intl: { formatMessage: ({ id }) => id },
      onConfirm: jest.fn(),
      value: { indicators: [], schemaVersion: 1 },
    });
    const props = mockShowDialog.mock.calls[0][0].dialogContainer?.({
      ref: { current: null },
    }).props;
    expect(props?.enableIndicatorInstances).toBe(true);
    expect(props?.initialIndicatorId).toBe('MACD#2');
  });

  it.each(['perps', 'market', 'swap'] as const)(
    'restores the default indicators for %s without enabling other studies',
    (storageNamespace) => {
      showTradingViewNativeIndicatorSettingsDialog({
        storageNamespace,
        intl: { formatMessage: ({ id }) => id },
        onConfirm: jest.fn(),
        value: { indicators: [], schemaVersion: 1 },
      });
      const props = mockShowDialog.mock.calls[0][0].dialogContainer?.({
        ref: { current: null },
      }).props;
      const defaults = props?.createDefaultValue?.();
      expect(
        defaults?.indicators
          .filter((indicator) => indicator.active)
          .map((indicator) => indicator.id),
      ).toEqual(storageNamespace === 'perps' ? ['VOL'] : []);
    },
  );
});
