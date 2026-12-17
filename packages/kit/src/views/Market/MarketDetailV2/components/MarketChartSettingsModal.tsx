import { useCallback, useMemo, useSyncExternalStore } from 'react';

import { useIntl } from 'react-intl';

import { Page, useMedia } from '@onekeyhq/components';
import {
  TradingViewChartSettings,
  showTradingViewChartSettingsDialog,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/chartSettings';
import type {
  ITradingViewChartSettingsProps,
  ITradingViewChartSettingsValue,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/chartSettings';
import type { ITradingViewSettingsDialogRef } from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/chartSettings/TradingViewSettingsDialog';
import {
  getTradingViewChartSettingsValue,
  getTradingViewNativeChartSettings,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/chartSettingsAdapter';
import type { ITradingViewNativeStorageNamespace } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/types';
import { useTradingViewNativeChartSettings } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/useTradingViewNativeSettings';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useAppRoute } from '@onekeyhq/kit/src/hooks/useAppRoute';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { MarketChartSourceSettingsRow } from './MarketChartSourceSettingsRow';

import type {
  EModalMarketRoutes,
  IModalMarketParamList,
} from '../../router/types';

const NATIVE_HIDDEN_APPEARANCE_SECTION_IDS = [
  'events',
] as const satisfies NonNullable<
  ITradingViewChartSettingsProps['hiddenAppearanceSectionIds']
>;
const NATIVE_HIDDEN_OPTION_IDS = [
  'countdown',
  'depth',
  'futureEvents',
  'pastEvents',
] as const satisfies NonNullable<
  ITradingViewChartSettingsProps['hiddenOptionIds']
>;
// Prev close anchors on a stock's previous session close, so only stock detail
// charts offer it; every other chart keeps the option out of settings.
const PREVIOUS_CLOSE_HIDDEN_OPTION_IDS = [
  'previousClose',
] as const satisfies NonNullable<
  ITradingViewChartSettingsProps['hiddenOptionIds']
>;
// Only charts that render navigation controls offer their visibility toggle.
const NAVIGATION_BUTTONS_HIDDEN_OPTION_IDS = [
  'navigationButtons',
] as const satisfies NonNullable<
  ITradingViewChartSettingsProps['hiddenOptionIds']
>;
// Only the iOS and Android charts take taps and vibrate.
const NON_NATIVE_HIDDEN_OPTION_IDS = [
  ...NATIVE_HIDDEN_OPTION_IDS,
  'clickInteraction',
  'vibration',
] as const satisfies NonNullable<
  ITradingViewChartSettingsProps['hiddenOptionIds']
>;
// iPads have no vibration motor.
const IPAD_HIDDEN_OPTION_IDS = [
  ...NATIVE_HIDDEN_OPTION_IDS,
  'vibration',
] as const satisfies NonNullable<
  ITradingViewChartSettingsProps['hiddenOptionIds']
>;

function getPlatformHiddenOptionIds() {
  if (!platformEnv.isNative) {
    return NON_NATIVE_HIDDEN_OPTION_IDS;
  }
  return platformEnv.isNativeIOSPad
    ? IPAD_HIDDEN_OPTION_IDS
    : NATIVE_HIDDEN_OPTION_IDS;
}

type IMarketChartSettingsContentProps = {
  dialogRef?: ITradingViewSettingsDialogRef;
  storageNamespace?: ITradingViewNativeStorageNamespace;
  mobileLayout?: boolean;
  usePageFooter?: boolean;
  showPreviousClose?: boolean;
  showNavigationButtons?: boolean;
  showChartType?: boolean;
  renderChartDisplayLeadingRow?: ITradingViewChartSettingsProps['renderChartDisplayLeadingRow'];
  hostGroups?: ITradingViewChartSettingsProps['hostGroups'];
  extraSections?: ITradingViewChartSettingsProps['extraSections'];
  onClose?: () => void;
};

/**
 * The chart's own sidebar sections as they are now. The chart keeps them
 * current, so an open dialog drops a section the chart stops offering.
 */
export type IMarketChartSettingsExtraSectionsSource = {
  getSnapshot: () => ITradingViewChartSettingsProps['extraSections'];
  subscribe: (onChange: () => void) => () => void;
};

function MarketChartSettingsContent(props: IMarketChartSettingsContentProps) {
  const settingsState = useTradingViewNativeChartSettings(
    props.storageNamespace,
  );
  return <ChartSettingsContent {...props} settingsState={settingsState} />;
}

function MarketChartSettingsLiveSectionsContent({
  extraSectionsSource,
  ...props
}: Omit<IMarketChartSettingsContentProps, 'extraSections'> & {
  extraSectionsSource: IMarketChartSettingsExtraSectionsSource;
}) {
  const extraSections = useSyncExternalStore(
    extraSectionsSource.subscribe,
    extraSectionsSource.getSnapshot,
    extraSectionsSource.getSnapshot,
  );
  return (
    <MarketChartSettingsContent {...props} extraSections={extraSections} />
  );
}

function ChartSettingsContent({
  dialogRef,
  settingsState,
  mobileLayout = false,
  usePageFooter = false,
  showPreviousClose = false,
  showNavigationButtons = false,
  showChartType,
  renderChartDisplayLeadingRow,
  hostGroups,
  extraSections,
  onClose,
}: IMarketChartSettingsContentProps & {
  settingsState: ReturnType<typeof useTradingViewNativeChartSettings>;
}) {
  const [chartSettings, setChartSettings] = settingsState;
  const settingsValue = useMemo(
    () => getTradingViewChartSettingsValue(chartSettings),
    [chartSettings],
  );
  const updateChartSettings = useCallback(
    (value: ITradingViewChartSettingsValue) => {
      return setChartSettings((currentSettings) =>
        getTradingViewNativeChartSettings({ currentSettings, value }),
      );
    },
    [setChartSettings],
  );
  const hiddenOptionIds = useMemo<
    NonNullable<ITradingViewChartSettingsProps['hiddenOptionIds']>
  >(
    () => [
      ...getPlatformHiddenOptionIds(),
      ...(showPreviousClose ? [] : PREVIOUS_CLOSE_HIDDEN_OPTION_IDS),
      ...(showNavigationButtons ? [] : NAVIGATION_BUTTONS_HIDDEN_OPTION_IDS),
    ],
    [showNavigationButtons, showPreviousClose],
  );
  const handleMobileSettingsChange = useCallback(
    (value: ITradingViewChartSettingsValue) => {
      void updateChartSettings(value);
    },
    [updateChartSettings],
  );

  return (
    <TradingViewChartSettings
      dialogRef={dialogRef}
      value={settingsValue}
      usePageFooter={usePageFooter}
      mobileLayout={mobileLayout}
      showChartType={showChartType ?? mobileLayout}
      renderChartDisplayLeadingRow={renderChartDisplayLeadingRow}
      hostGroups={hostGroups}
      hiddenAppearanceSectionIds={NATIVE_HIDDEN_APPEARANCE_SECTION_IDS}
      hiddenOptionIds={hiddenOptionIds}
      extraSections={extraSections}
      onChange={mobileLayout ? handleMobileSettingsChange : undefined}
      onConfirm={updateChartSettings}
      onCancel={onClose}
      onConfirmSuccess={onClose}
    />
  );
}

export function showMarketChartSettingsDialog({
  hostDocument,
  storageNamespace,
  showPreviousClose = false,
  showNavigationButtons = false,
  extraSections,
}: {
  /** The chart's document when that is not the app's own. */
  hostDocument?: Document;
  showPreviousClose?: boolean;
  showNavigationButtons?: boolean;
  storageNamespace?: ITradingViewNativeStorageNamespace;
  /** The chart's own sidebar sections, after the dialog's. */
  extraSections?: IMarketChartSettingsExtraSectionsSource;
} = {}) {
  return showTradingViewChartSettingsDialog({
    hostDocument,
    renderContent: (closeDialog, dialogRef) => {
      const contentProps = {
        dialogRef,
        storageNamespace,
        showPreviousClose,
        showNavigationButtons,
        onClose: closeDialog,
      };
      return extraSections ? (
        <MarketChartSettingsLiveSectionsContent
          {...contentProps}
          extraSectionsSource={extraSections}
        />
      ) : (
        <MarketChartSettingsContent {...contentProps} />
      );
    },
  });
}

export default function MarketChartSettingsModal() {
  const intl = useIntl();
  const { md } = useMedia();
  const navigation = useAppNavigation();
  const route = useAppRoute<
    IModalMarketParamList,
    EModalMarketRoutes.MarketChartSettings
  >();
  const showPreviousClose = route.params?.showPreviousClose ?? false;
  const chartMode = route.params?.chartMode;
  const isChartSwitchDisabled = route.params?.isChartSwitchDisabled ?? false;
  const onChartSwitch = route.params?.onChartSwitch;
  const handleChartSwitch = useCallback(
    async (confirmDraft: () => Promise<boolean>) => {
      // Wide layouts keep edits in a draft; save them before leaving.
      if (!(await confirmDraft())) {
        return;
      }
      // Leave settings first: switching remounts the chart and may exit fullscreen.
      navigation.pop();
      onChartSwitch?.();
    },
    [navigation, onChartSwitch],
  );

  return (
    <Page>
      <Page.Header
        title={intl.formatMessage({ id: ETranslations.market_chart_settings })}
      />
      <Page.Body minHeight={0}>
        <MarketChartSettingsContent
          storageNamespace={route.params?.storageNamespace}
          usePageFooter={!md}
          mobileLayout={md}
          showPreviousClose={showPreviousClose}
          showNavigationButtons={route.params?.showNavigationButtons}
          showChartType={route.params?.showChartType}
          renderChartDisplayLeadingRow={
            chartMode && onChartSwitch
              ? ({ confirmDraft }) => (
                  <MarketChartSourceSettingsRow
                    chartMode={chartMode}
                    isDisabled={isChartSwitchDisabled}
                    onChartSwitch={() => {
                      void handleChartSwitch(confirmDraft);
                    }}
                  />
                )
              : undefined
          }
          hostGroups={route.params?.hostGroups}
        />
      </Page.Body>
    </Page>
  );
}
