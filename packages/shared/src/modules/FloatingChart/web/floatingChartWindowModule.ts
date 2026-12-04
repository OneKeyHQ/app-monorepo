import { OneKeyLocalError } from '../../../errors';
import { travelModeManager } from '../../../travelMode';

import type {
  IFloatingChartAppearance,
  IFloatingChartInstrument,
  IFloatingChartModule,
  IFloatingChartState,
} from '../types';

const CLOSED_STATE: IFloatingChartState = { isOpen: false };

interface ISession {
  chartWindow: Window;
  isEnded: boolean;
  /** The window shows what the app's page renders, which ends with the page. */
  closeWithPage: () => void;
}

/**
 * A floating chart in a window of the app's own page, which the platform keeps
 * above other windows and apps. The module opens the window; the app renders
 * its chart into it, toolbar and all, as it does on its pages.
 */
export function createFloatingChartWindowModule({
  isAvailable,
  requestWindow,
  titleBarShowsTitle,
}: {
  isAvailable: () => boolean;
  /** Opens an empty window. Called first, while the press is the user's. */
  requestWindow: () => Promise<Window>;
  /** Whether the window's title bar shows its page title. */
  titleBarShowsTitle: boolean;
}): IFloatingChartModule {
  let state = CLOSED_STATE;
  let session: ISession | undefined;
  let opening: Promise<void> | undefined;
  const stateListeners = new Set<() => void>();

  const setState = (next: IFloatingChartState) => {
    state = next;
    stateListeners.forEach((listener) => listener());
  };

  const show = (current: ISession, instrument: IFloatingChartInstrument) => {
    current.chartWindow.document.title = instrument.title;
    setState({
      isOpen: true,
      coin: instrument.coin,
      host: {
        window: current.chartWindow,
        title: instrument.title,
        titleBarShowsTitle,
      },
    });
  };

  const end = (ended: ISession) => {
    if (ended.isEnded) return;
    ended.isEnded = true;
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
      isEnded: false,
      closeWithPage: () => chartWindow.close(),
    };
    session = current;
    // Fires for the window's own buttons too.
    chartWindow.addEventListener('pagehide', () => end(current), {
      once: true,
    });
    globalThis.addEventListener('pagehide', current.closeWithPage);
    const { documentElement, body } = chartWindow.document;
    documentElement.lang = appearance.locale;
    documentElement.style.height = '100%';
    body.style.margin = '0';
    body.style.height = '100%';
    body.style.overflow = 'hidden';
    // In the app's look at once, while the chart loads.
    body.style.background = appearance.colors.background;
    show(current, instrument);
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
        show(session, instrument);
        return;
      }
      opening = openWindow(instrument, appearance);
      try {
        await opening;
      } finally {
        opening = undefined;
      }
    },
    // The app renders the window's chart in its own current look.
    update: async () => undefined,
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
