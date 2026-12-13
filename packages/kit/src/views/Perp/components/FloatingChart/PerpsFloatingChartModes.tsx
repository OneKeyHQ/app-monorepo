import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ContextType } from 'react';

import { useIntl } from 'react-intl';

import { XStack, YStack } from '@onekeyhq/components';
import { useTradingViewUrl } from '@onekeyhq/kit/src/components/TradingView/hooks/useTradingViewUrl';
import {
  TRADING_VIEW_CHART_CONTROLS_HEIGHT,
  TradingViewChartModeSelect,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls';
import type { TradingViewChartModeSelectContext } from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls';
import {
  getChartVisibilityState,
  onChartVisibilityStateChange,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/data/chartVisibility';
import { TradingViewPerpsV2 } from '@onekeyhq/kit/src/components/TradingView/TradingViewPerpsV2/TradingViewPerpsV2';
import { useThemeVariant } from '@onekeyhq/kit/src/hooks/useThemeVariant';
import { useActiveTradeInstrumentAtom } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';
import {
  usePerpsActiveAccountAtom,
  usePerpsCandlesWebviewReloadHookAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { useHostDocument } from '@onekeyhq/shared/src/hostDocument';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { isSpotInstrument } from '@onekeyhq/shared/src/utils/perpsUtils';

import { useActiveTradeDisplay } from '../../hooks/useActiveTradeDisplay';
import { PerpTestIDs } from '../../testIDs';
import { PerpDepthChartContent } from '../PerpOrderBook';

import { getPerpsFloatingChartIntervalNamespace } from './perpsFloatingChartInstrument';
import { getPerpsFloatingChartStartEngine } from './perpsFloatingChartMode';

import type { IPerpsFloatingChartEngine } from './perpsFloatingChartMode';

type IChartModeSelect = NonNullable<
  ContextType<typeof TradingViewChartModeSelectContext>
>;

/**
 * The window's own chart view, apart from the page's: it starts on the
 * engine of the chart it is opened from and offers what the page's chart
 * offers, the depth chart of a perpetual included.
 */
export function usePerpsFloatingChartMode(coin: string) {
  const intl = useIntl();
  const [engine, setEngine] = useState(getPerpsFloatingChartStartEngine);
  const [depthSelected, setDepthSelected] = useState(false);
  const supportsDepthChart = !isSpotInstrument(coin);
  const showsDepthChart = supportsDepthChart && depthSelected;
  // As on the page, a spot pair leaves the depth chart for its engine.
  useEffect(() => {
    if (!supportsDepthChart) setDepthSelected(false);
  }, [supportsDepthChart]);

  const select = useMemo<IChartModeSelect>(
    () => ({
      value: showsDepthChart ? 'depth' : engine,
      items: [
        {
          value: 'native',
          label: intl.formatMessage({
            id: ETranslations.market_chart_original,
          }),
        },
        { value: 'tradingView', label: 'TradingView' },
        ...(supportsDepthChart
          ? [
              {
                value: 'depth',
                label: intl.formatMessage({
                  id: ETranslations.perp_depth_chart__title,
                }),
              },
            ]
          : []),
      ],
      onChange: (value) => {
        if (value === 'depth') {
          setDepthSelected(true);
        } else if (value === 'native' || value === 'tradingView') {
          setDepthSelected(false);
          setEngine(value);
        }
      },
    }),
    [engine, intl, showsDepthChart, supportsDepthChart],
  );
  const switchEngine = useCallback(() => {
    setDepthSelected(false);
    setEngine((current) => (current === 'native' ? 'tradingView' : 'native'));
  }, []);
  return {
    engine,
    showsDepthChart,
    select,
    onChartSwitch: switchEngine,
  };
}

/**
 * The TradingView chart of the token, read-only as the window's Original
 * chart: it shows the account's lines and offers no orders.
 */
export function PerpsFloatingTradingViewChart({
  coin,
  onChartSwitch,
}: {
  coin: string;
  onChartSwitch?: () => void;
}) {
  const [currentAccount] = usePerpsActiveAccountAtom();
  const [{ reloadHook }] = usePerpsCandlesWebviewReloadHookAtom();
  // The desktop app's window takes no web view of its own.
  const webFrame = platformEnv.isDesktop;
  // Only a new frame gets the token and the lines again, so a new address
  // takes a new frame.
  const theme = useThemeVariant();
  const { finalUrl } = useTradingViewUrl({ theme, webFrame });
  // The window shows the token the page trades, whose pair names the page
  // has loaded.
  const tradeDisplay = useActiveTradeDisplay();
  const spotDisplay =
    tradeDisplay.mode === 'spot' && tradeDisplay.coin === coin
      ? tradeDisplay
      : undefined;
  if (reloadHook <= 0) return null;
  return (
    <TradingViewPerpsV2
      webviewKey={`${reloadHook}-${finalUrl}`}
      symbol={coin}
      displayPair={spotDisplay?.displayName}
      displayCoin={spotDisplay?.baseName}
      userAddress={currentAccount?.accountAddress}
      enablePerpsTradingUi={false}
      enableNativeChartControls
      onChartSwitch={onChartSwitch}
      intervalStorageNamespace={getPerpsFloatingChartIntervalNamespace(coin)}
      webFrame={webFrame}
      w="100%"
    />
  );
}

/** Whether the window shows: it stays on screen with the page in the background. */
function useHostDocumentVisible() {
  const hostDocument = useHostDocument();
  const [visible, setVisible] = useState(() =>
    getChartVisibilityState(hostDocument),
  );
  useEffect(() => {
    setVisible(getChartVisibilityState(hostDocument));
    return onChartVisibilityStateChange(hostDocument, setVisible);
  }, [hostDocument]);
  return visible;
}

/** The depth chart of a perpetual, with the order book live while it shows. */
export function PerpsFloatingDepthChart({
  coin,
  engine,
  onChartSwitch,
}: {
  coin: string;
  engine: IPerpsFloatingChartEngine;
  onChartSwitch?: () => void;
}) {
  const visible = useHostDocumentVisible();
  const [tradeInstrument] = useActiveTradeInstrumentAtom();
  // The window shows the token the page trades, whose metadata the page has.
  const instrument =
    tradeInstrument.coin === coin ? tradeInstrument : undefined;
  return (
    <YStack
      flex={1}
      minHeight={0}
      testID={PerpTestIDs.FloatingChartWindowDepth}
    >
      <XStack
        h={TRADING_VIEW_CHART_CONTROLS_HEIGHT}
        px="$4"
        flexShrink={0}
        alignItems="center"
        justifyContent="flex-end"
        borderBottomWidth="$px"
        borderBottomColor="$borderSubdued"
      >
        {onChartSwitch ? (
          <TradingViewChartModeSelect
            chartMode={engine}
            onChartSwitch={onChartSwitch}
          />
        ) : null}
      </XStack>
      {instrument && visible ? (
        <PerpDepthChartContent
          key={coin}
          instrument={instrument}
          visible
          showHeader={false}
        />
      ) : null}
    </YStack>
  );
}
