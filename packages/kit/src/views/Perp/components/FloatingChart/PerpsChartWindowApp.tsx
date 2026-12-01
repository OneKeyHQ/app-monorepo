import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';

import { NavigationContainer } from '@react-navigation/native';
import { useIntl } from 'react-intl';

import {
  ConfigProvider,
  IconButton,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { IHyperlinkTextProps } from '@onekeyhq/components/src/hocs/Provider/types';
import { ImperativeOverlayMountHost } from '@onekeyhq/components/src/shared/imperativeOverlayMount';
import { Token } from '@onekeyhq/kit/src/components/Token';
import { TradingViewNative } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative';
import type { ITradingViewNativeSource } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative';
import { TradingViewNativeSettingsScopeContext } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/TradingViewNativeSettingsScopeContext';
import type { ITradingViewNativeSettingsScope } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/TradingViewNativeSettingsScopeContext';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import requestHelper from '@onekeyhq/shared/src/request/requestHelper';
import { PERPS_CHART_WINDOW_IPC } from '@onekeyhq/shared/src/types/desktop/perpsChartWindow';
import type { IPerpsChartWindowPayload } from '@onekeyhq/shared/src/types/desktop/perpsChartWindow';

import { PerpTestIDs } from '../../testIDs';

import { installPerpsChartWindowStorage } from './perpsChartWindowStorage';

// The app's request interceptor reads stored settings before it sends
// anything, and waits for them to load. This window never loads them, so
// every request would wait forever. It only talks to the exchange, which
// takes none of OneKey's headers.
function rejectAppSettings(): Promise<never> {
  return Promise.reject(
    new OneKeyLocalError(
      'App settings are not available in the floating chart window',
    ),
  );
}
requestHelper.overrideMethods({
  checkIsOneKeyDomain: () => Promise.resolve(false),
  getDevSettingsPersistAtom: rejectAppSettings,
  getSettingsPersistAtom: rejectAppSettings,
  getSettingsValuePersistAtom: rejectAppSettings,
  getIpTableConfig: () => Promise.resolve(null),
});

installPerpsChartWindowStorage();

// The window keeps its own interval, apart from the trade page's chart.
const CHART_PANEL_ID = 'floating-window';
const HEADER_HEIGHT = 36;

// Nothing in the window renders rich text; the provider only needs a component.
function PlainHyperlinkText({ defaultMessage }: IHyperlinkTextProps) {
  return <SizableText>{defaultMessage}</SizableText>;
}

/**
 * Settings the chart can change while it is open, e.g. an indicator's pane
 * height. They start from the app's and follow it while it sends updates;
 * nothing here writes back, as the window has no access to the app's storage.
 */
function useWindowSettings<T>(appValue: T) {
  const [value, setValue] = useState(appValue);
  useEffect(() => setValue(appValue), [appValue]);
  const set = useCallback(
    async (update: SetStateAction<T>) => setValue(update),
    [],
  );
  return useMemo<[T, typeof set]>(() => [value, set], [set, value]);
}

function PerpsChartWindowContent({
  payload,
}: {
  payload: IPerpsChartWindowPayload;
}) {
  const intl = useIntl();
  const {
    chartSettings,
    coin,
    displayName,
    indicatorSettings,
    priceDecimalPlaces,
    tokenImageUris,
  } = payload;
  const source = useMemo<ITradingViewNativeSource>(
    () => ({ kind: 'hyperliquid', coin, environment: 'mainnet' }),
    [coin],
  );
  const chartSettingsState = useWindowSettings(chartSettings);
  const indicatorSettingsState = useWindowSettings(indicatorSettings);
  const settingsScope = useMemo<ITradingViewNativeSettingsScope>(
    () => ({
      chartSettingsState,
      indicatorSettingsState,
      panelId: CHART_PANEL_ID,
    }),
    [chartSettingsState, indicatorSettingsState],
  );
  const handleClose = useCallback(() => {
    globalThis.desktopApi?.closePerpsChartWindow?.();
  }, []);

  return (
    <YStack
      testID={PerpTestIDs.FloatingChartWindow}
      flex={1}
      h="100vh"
      bg="$bgApp"
      overflow="hidden"
    >
      {/* The window has no title bar: this strip moves it. */}
      <XStack
        className="app-region-drag"
        h={HEADER_HEIGHT}
        pl="$3"
        pr="$1.5"
        gap="$2"
        flexShrink={0}
        alignItems="center"
        justifyContent="space-between"
        borderBottomWidth="$px"
        borderBottomColor="$borderSubdued"
      >
        <XStack alignItems="center" gap="$2" minWidth={0} flexShrink={1}>
          <Token size="xs" tokenImageUris={tokenImageUris} flexShrink={0} />
          <SizableText
            testID={PerpTestIDs.FloatingChartWindowName}
            size="$headingXs"
            numberOfLines={1}
            flexShrink={1}
            userSelect="none"
          >
            {displayName}
          </SizableText>
        </XStack>
        <IconButton
          testID={PerpTestIDs.FloatingChartWindowClose}
          className="app-region-no-drag"
          size="small"
          variant="tertiary"
          icon="CrossedSmallOutline"
          title={intl.formatMessage({ id: ETranslations.global_close })}
          onPress={handleClose}
        />
      </XStack>
      <YStack flex={1} minHeight={0}>
        <TradingViewNativeSettingsScopeContext.Provider value={settingsScope}>
          <TradingViewNative
            key={coin}
            testID={PerpTestIDs.FloatingChartWindowChart}
            source={source}
            storageNamespace="perps"
            priceDecimalPlaces={priceDecimalPlaces}
            nativeChartDisplayMode="compact"
            showCompactMainIndicators
            nativeControlsLayoutMode="mobile"
            showNativeChartCloseControl={false}
          />
        </TradingViewNativeSettingsScopeContext.Provider>
      </YStack>
    </YStack>
  );
}

/**
 * The renderer of the desktop floating chart window: one token's live chart in
 * a small always-on-top window. It runs beside the main renderer with no
 * background service, wallet or stored state of its own. The main renderer
 * sends what it shows, and the candles come straight from the exchange.
 */
export default function PerpsChartWindowApp() {
  const [payload, setPayload] = useState<IPerpsChartWindowPayload | null>(null);

  useEffect(() => {
    const unsubscribe = globalThis.desktopApi?.addIpcEventListener(
      PERPS_CHART_WINDOW_IPC.UPDATE,
      setPayload as Dispatch<unknown> as (...args: unknown[]) => void,
    );
    // After the listener is attached: main answers with what to show.
    globalThis.desktopApi?.sendPerpsChartWindowReady?.();
    return () => {
      if (typeof unsubscribe === 'function') unsubscribe();
    };
  }, []);

  // The window's own background color shows until the first payload.
  if (!payload) return null;

  return (
    <ConfigProvider
      theme={payload.theme}
      locale={payload.locale}
      HyperlinkText={PlainHyperlinkText}
    >
      <NavigationContainer>
        <PerpsChartWindowContent payload={payload} />
        {/* Where the chart's own overlays mount, e.g. its interval list. */}
        <ImperativeOverlayMountHost target="global" />
        <ImperativeOverlayMountHost target="page" />
      </NavigationContainer>
    </ConfigProvider>
  );
}
