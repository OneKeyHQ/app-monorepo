import { useEffect, useRef, useSyncExternalStore } from 'react';

import { useIntl } from 'react-intl';

import { useActiveTradeInstrumentAtom } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';
import { usePerpsCustomSettingsAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { toPlainErrorObject } from '@onekeyhq/shared/src/errors/utils/errorUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import floatingChart from '@onekeyhq/shared/src/modules/FloatingChart';
import type {
  IFloatingChartAppearance,
  IFloatingChartInstrument,
  IFloatingChartModule,
} from '@onekeyhq/shared/src/modules/FloatingChart/types';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import stringUtils from '@onekeyhq/shared/src/utils/stringUtils';

import { useActiveTradeDisplay } from '../../hooks/useActiveTradeDisplay';

import { buildPerpsFloatingChartInstrument } from './perpsFloatingChartInstrument';
import { usePerpsFloatingChartAppearance } from './usePerpsFloatingChartAppearance';

// The opens asked for so far, the floating button's and the moves'.
let openRequestCount = 0;

/**
 * Opens the window, or moves the open one. The floating button opens it
 * through here, so that a move on its way leaves a window the user opens
 * alone.
 */
export function openPerpsFloatingChart(
  ...args: Parameters<IFloatingChartModule['open']>
): ReturnType<IFloatingChartModule['open']> {
  openRequestCount += 1;
  return floatingChart.open(...args);
}

/** Moves the open window to the instrument. A closed window stays closed. */
async function moveFloatingChart(
  instrument: IFloatingChartInstrument,
  appearance: IFloatingChartAppearance,
) {
  // Opening is how a window moves, and it would open a closed one.
  if (!floatingChart.getState().isOpen) return;
  // A window the platform draws can close while the move is on its way to
  // it, and the platform then opens a new one for the instrument.
  let hasClosed = false;
  const unsubscribe = floatingChart.subscribe(() => {
    if (!floatingChart.getState().isOpen) hasClosed = true;
  });
  try {
    const openRequest = openRequestCount + 1;
    await openPerpsFloatingChart(instrument, appearance);
    // The new window may not have told its state yet: iOS answers the open
    // first. A window opened again since then is not the move's to close.
    if (hasClosed && openRequest === openRequestCount) {
      await floatingChart.close();
    }
  } catch (error) {
    // The kind of error only: its text can quote what it failed on.
    const { name, className, code } = toPlainErrorObject(error);
    defaultLogger.app.error.log(
      `Perps floating chart did not follow the trade token on ${
        platformEnv.appPlatform ?? 'unknown'
      }: ${stringUtils.stableStringify({ name, className, code })}`,
    );
  } finally {
    unsubscribe();
  }
}

/**
 * Keeps the open floating chart on the token the page trades, the one its
 * button opens the window on: in the split view, the selected panel's. The
 * window stays where it is, at its size and on its interval, and shows the
 * token as a window opened on it would.
 */
export function usePerpsFloatingChartTokenSync() {
  const intl = useIntl();
  const [tradeInstrument] = useActiveTradeInstrumentAtom();
  const { coin, displayName, mode } = useActiveTradeDisplay();
  const [{ chartMode = 'native' }] = usePerpsCustomSettingsAtom();
  const appearance = usePerpsFloatingChartAppearance();
  const appearanceRef = useRef(appearance);
  appearanceRef.current = appearance;
  const {
    isOpen,
    coin: shownCoin,
    interval,
  } = useSyncExternalStore(floatingChart.subscribe, floatingChart.getState);
  // The page's token once it can be named. A page still restoring its token
  // has none, and a spot pair goes by its id until its metadata has loaded.
  const tradeCoin =
    tradeInstrument.coin && tradeInstrument.mode === mode ? coin : undefined;
  const isSpot = mode === 'spot';
  const badge = intl.formatMessage({
    id: isSpot ? ETranslations.dexmarket_spot : ETranslations.perp_label_perp,
  });

  useEffect(() => {
    if (!isOpen || !tradeCoin || tradeCoin === shownCoin) return;
    void moveFloatingChart(
      buildPerpsFloatingChartInstrument({
        chartMode,
        coin: tradeCoin,
        displayName,
        isSpot,
        badge,
        interval,
      }),
      appearanceRef.current,
    );
  }, [
    badge,
    chartMode,
    displayName,
    interval,
    isOpen,
    isSpot,
    shownCoin,
    tradeCoin,
  ]);
}
