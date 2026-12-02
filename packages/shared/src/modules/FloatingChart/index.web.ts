import { OneKeyLocalError } from '../../errors';
import { travelModeManager } from '../../travelMode';

import type {
  IFloatingChartAppearance,
  IFloatingChartInstrument,
  IFloatingChartModule,
  IFloatingChartState,
} from './types';
import type { IFloatingChartWindowController } from './web/floatingChartWindow';

// Document Picture-in-Picture, not in this TypeScript's DOM library yet.
interface IDocumentPictureInPicture {
  requestWindow: (options?: {
    width?: number;
    height?: number;
  }) => Promise<Window>;
}

/**
 * The window's size at first, in the chart's proportions: Chrome makes the
 * window at least 240 wide.
 */
const INITIAL_WINDOW_SIZE = { width: 240, height: 367 };

const CLOSED_STATE: IFloatingChartState = { isOpen: false };

interface ISession {
  pipWindow: Window;
  instrument: IFloatingChartInstrument;
  appearance: IFloatingChartAppearance;
  controller?: IFloatingChartWindowController;
  isEnded: boolean;
}

let state = CLOSED_STATE;
let session: ISession | undefined;
let opening: Promise<void> | undefined;
const stateListeners = new Set<() => void>();

function getPictureInPicture(): IDocumentPictureInPicture | undefined {
  return (
    globalThis as { documentPictureInPicture?: IDocumentPictureInPicture }
  ).documentPictureInPicture;
}

function setState(next: IFloatingChartState) {
  state = next;
  stateListeners.forEach((listener) => listener());
}

function end(ended: ISession) {
  if (ended.isEnded) return;
  ended.isEnded = true;
  ended.controller?.dispose();
  if (session === ended) {
    session = undefined;
    setState(CLOSED_STATE);
  }
}

async function openWindow(
  instrument: IFloatingChartInstrument,
  appearance: IFloatingChartAppearance,
) {
  const pictureInPicture = getPictureInPicture();
  if (!pictureInPicture) {
    throw new OneKeyLocalError('The floating chart is unavailable');
  }
  // First, while the press still counts as the user's: the browser opens the
  // window only then.
  const pipWindow = await pictureInPicture.requestWindow(INITIAL_WINDOW_SIZE);
  const current: ISession = {
    pipWindow,
    instrument,
    appearance,
    isEnded: false,
  };
  session = current;
  // Fires for the window's own close and back-to-tab buttons too.
  pipWindow.addEventListener('pagehide', () => end(current), { once: true });
  setState({ isOpen: true, coin: instrument.coin });
  // Loaded once a window is open, so the app does not carry it at startup.
  const { mountFloatingChartWindow } =
    await import('./web/floatingChartWindow');
  if (current.isEnded) return;
  current.controller = mountFloatingChartWindow(pipWindow, {
    instrument: current.instrument,
    appearance: current.appearance,
  });
}

/**
 * The web's floating chart: a Document Picture-in-Picture window, which the
 * browser keeps above other windows and apps. It draws itself and gets its
 * candles from the exchange, as the iOS and Android windows do.
 */
const floatingChart: IFloatingChartModule = {
  // The window carries the wallet's name outside the app, which Travel Mode
  // hides.
  isSupported: () =>
    typeof getPictureInPicture()?.requestWindow === 'function' &&
    globalThis.isSecureContext !== false &&
    !travelModeManager.isMaskingDataSync(),
  // The browser asks nothing before it opens the window.
  hasPermission: async () => true,
  requestPermission: async () => true,
  async open(instrument, appearance) {
    if (!floatingChart.isSupported()) {
      throw new OneKeyLocalError('The floating chart is unavailable');
    }
    if (opening) {
      await opening;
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
    current.pipWindow.close();
    end(current);
  },
  getState: () => state,
  subscribe(listener) {
    stateListeners.add(listener);
    return () => stateListeners.delete(listener);
  },
  // The browser's own back-to-tab button returns to the app as it was: it
  // tells the page nothing apart from the window closing.
  onRestore: () => () => undefined,
};

export default floatingChart;
