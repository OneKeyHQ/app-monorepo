import { OneKeyLocalError } from '../../../errors';
import { travelModeManager } from '../../../travelMode';

import type { IFloatingChartWindowController } from './floatingChartWindow';
import type {
  IFloatingChartAppearance,
  IFloatingChartInstrument,
  IFloatingChartModule,
  IFloatingChartState,
} from '../types';

const CLOSED_STATE: IFloatingChartState = { isOpen: false };

interface ISession {
  chartWindow: Window;
  instrument: IFloatingChartInstrument;
  appearance: IFloatingChartAppearance;
  controller?: IFloatingChartWindowController;
  isEnded: boolean;
  /** The window shows what the app's page draws, which ends with the page. */
  closeWithPage: () => void;
}

/**
 * A floating chart the app draws into a window of its own page, which the
 * platform keeps above other windows and apps. It gets its candles from the
 * exchange, as the iOS and Android windows do.
 */
export function createFloatingChartWindowModule({
  isAvailable,
  requestWindow,
}: {
  isAvailable: () => boolean;
  /** Opens an empty window. Called first, while the press is the user's. */
  requestWindow: () => Promise<Window>;
}): IFloatingChartModule {
  let state = CLOSED_STATE;
  let session: ISession | undefined;
  let opening: Promise<void> | undefined;
  const stateListeners = new Set<() => void>();

  const setState = (next: IFloatingChartState) => {
    state = next;
    stateListeners.forEach((listener) => listener());
  };

  const end = (ended: ISession) => {
    if (ended.isEnded) return;
    ended.isEnded = true;
    ended.controller?.dispose();
    globalThis.removeEventListener('pagehide', ended.closeWithPage);
    if (session === ended) {
      session = undefined;
      setState(CLOSED_STATE);
    }
  };

  const openWindow = async (
    instrument: IFloatingChartInstrument,
    appearance: IFloatingChartAppearance,
  ) => {
    const chartWindow = await requestWindow();
    const current: ISession = {
      chartWindow,
      instrument,
      appearance,
      isEnded: false,
      closeWithPage: () => chartWindow.close(),
    };
    session = current;
    // Fires for the window's own buttons too.
    chartWindow.addEventListener('pagehide', () => end(current), {
      once: true,
    });
    globalThis.addEventListener('pagehide', current.closeWithPage);
    // In the app's look at once, while the drawing loads.
    chartWindow.document.body.style.background = appearance.colors.background;
    try {
      // Loaded once a window is open, so the app does not carry it at startup.
      const { mountFloatingChartWindow } =
        await import('./floatingChartWindow');
      if (current.isEnded) return;
      current.controller = mountFloatingChartWindow(chartWindow, {
        instrument: current.instrument,
        appearance: current.appearance,
      });
    } catch (error) {
      // An empty window shows nothing; the next press tries again.
      chartWindow.close();
      end(current);
      throw error;
    }
    setState({ isOpen: true, coin: current.instrument.coin });
  };

  const floatingChart: IFloatingChartModule = {
    // The window carries the wallet's name outside the app, which Travel Mode
    // hides.
    isSupported: () => isAvailable() && !travelModeManager.isMaskingDataSync(),
    // Nothing is asked before the window opens.
    hasPermission: async () => true,
    requestPermission: async () => true,
    async open(instrument, appearance) {
      if (!floatingChart.isSupported()) {
        throw new OneKeyLocalError('The floating chart is unavailable');
      }
      if (opening) {
        // Its failure is the first press's to report.
        await opening.catch(() => undefined);
      }
      if (session && !session.isEnded) {
        session.instrument = instrument;
        session.appearance = appearance;
        session.controller?.show({ instrument, appearance });
        setState({ isOpen: true, coin: instrument.coin });
        return;
      }
      opening = openWindow(instrument, appearance);
      try {
        await opening;
      } finally {
        opening = undefined;
      }
    },
    async update(appearance) {
      if (!session || session.isEnded) return;
      session.appearance = appearance;
      session.controller?.show({
        instrument: session.instrument,
        appearance,
      });
    },
    async close() {
      const current = session;
      if (!current) return;
      current.chartWindow.close();
      end(current);
    },
    getState: () => state,
    subscribe(listener) {
      stateListeners.add(listener);
      return () => stateListeners.delete(listener);
    },
    // The window tells the page only that it closed, not which button did it,
    // so the user returns to the app as it was.
    onRestore: () => () => undefined,
  };
  return floatingChart;
}
