import {
  getIsInPageTwoColumn,
  rootNavigationRef,
  switchTabAsync,
  willTabFocusTransition,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { isPerpsSimpleModeEnabled } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/utils/perpsTradingUiMode';
import { whenAppUnlocked } from '@onekeyhq/kit/src/utils/passwordUtils';
import {
  spotActiveAssetAtom,
  tradingModeAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import {
  EPerpPageEnterSource,
  setPerpPageEnterSource,
} from '@onekeyhq/shared/src/logger/scopes/perp/perpPageSource';
import { ERootRoutes, ETabRoutes } from '@onekeyhq/shared/src/routes';
import { EModalPerpRoutes } from '@onekeyhq/shared/src/routes/perp';
import { isSpotInstrument } from '@onekeyhq/shared/src/utils/perpsUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

import { openPerpPairBesideList } from '../PerpTabLayout/perpTabLayoutState';

// The tab's own stack takes a page only once the tab has come up.
const TAB_SWITCH_SETTLE_MS = 500;

type ITradeInstrument = { mode: 'perp' | 'spot'; coin: string };

// A switch to the instrument that is already active would reset the order form.
async function isActiveInstrument({ mode, coin }: ITradeInstrument) {
  const target =
    await backgroundApiProxy.serviceHyperliquid.getActiveTradeInstrumentTarget();
  const active = mode === 'spot' ? target.spotAsset : target.perpAsset;
  return target.mode === mode && active?.coin === coin;
}

// What a trade page that has yet to mount starts on. Failing this only costs
// that, so it does not keep the user from the page.
async function setActiveInstrument({ mode, coin }: ITradeInstrument) {
  try {
    if (mode === 'spot') {
      await spotActiveAssetAtom.set({
        coin,
        assetId: undefined,
        universe: undefined,
      });
    } else {
      await backgroundApiProxy.serviceHyperliquid.changeActiveAsset({ coin });
    }
    await tradingModeAtom.set(mode);
  } catch (error) {
    defaultLogger.app.error.log(
      `Perps chart instrument could not be set: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
}

/** Brings up the chart page of an instrument, wherever the user is in the app. */
export async function openPerpsChartPage({
  coin,
  getIsSplitDetailActive,
}: {
  /** Hyperliquid coin id, e.g. `BTC`, `xyz:NVDA` or `@107`. */
  coin: string;
  /** Whether the split view shows the chart beside the trade page. */
  getIsSplitDetailActive: () => boolean;
}) {
  await whenAppUnlocked();
  const instrument: ITradeInstrument = {
    mode: isSpotInstrument(coin) ? 'spot' : 'perp',
    coin,
  };
  const isSwitch = !(await isActiveInstrument(instrument));
  if (isSwitch) await setActiveInstrument(instrument);
  if (willTabFocusTransition(ETabRoutes.Perp)) {
    setPerpPageEnterSource(EPerpPageEnterSource.FloatingChart);
  }
  await switchTabAsync(ETabRoutes.Perp);
  if (isSwitch) {
    appEventBus.emit(EAppEventBusNames.PerpSwitchActiveInstrument, instrument);
  }
  await timerUtils.wait(TAB_SWITCH_SETTLE_MS);
  if (getIsSplitDetailActive()) return;
  if (getIsInPageTwoColumn()) {
    // A tablet in landscape. The professional mode already shows the chart
    // beside the form. The simple mode shows a pair, which is never a spot one:
    // that one's chart opens over the list.
    if (!(await isPerpsSimpleModeEnabled())) return;
    if (instrument.mode === 'perp') {
      openPerpPairBesideList({ coin });
      return;
    }
  }
  rootNavigationRef.current?.navigate(ERootRoutes.Main, {
    screen: ETabRoutes.Perp,
    // Back to a chart page that is open under another page, instead of
    // stacking a second one on top.
    params: { screen: EModalPerpRoutes.MobilePerpMarket, pop: true },
  });
}
