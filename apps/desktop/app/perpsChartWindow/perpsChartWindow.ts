import path from 'path';

import { BrowserWindow, ipcMain, screen } from 'electron';
import logger from 'electron-log/main';

import type {
  IPerpsChartWindowPayload,
  IPerpsChartWindowState,
  IPerpsChartWindowSyncPatch,
} from '@onekeyhq/shared/src/types/desktop/perpsChartWindow';

import { ipcMessageKeys } from '../config';
import * as store from '../libs/store';
import { getBackgroundColor } from '../libs/utils';

import {
  PERPS_CHART_WINDOW_MIN_SIZE,
  resolvePerpsChartWindowBounds,
} from './perpsChartWindowBounds';

import type { IpcMainEvent, IpcMainInvokeEvent } from 'electron';

export interface IPerpsChartWindowDeps {
  getMainWindow: () => BrowserWindow | undefined;
  /** True for a message the app's own page sent from the main window. */
  isTrustedMainSender: (event: IpcMainEvent | IpcMainInvokeEvent) => boolean;
  /** Loads the renderer in its floating chart mode. */
  loadUrl: (win: BrowserWindow) => void;
}

const BOUNDS_SAVE_DELAY_MS = 400;
const MAX_COIN_LENGTH = 64;

let deps: IPerpsChartWindowDeps | null = null;
let chartWindow: BrowserWindow | null = null;
let payload: IPerpsChartWindowPayload | null = null;
// The chart renderer has attached its listener, so it can take updates.
let isRendererReady = false;
let boundsSaveTimer: ReturnType<typeof setTimeout> | null = null;

function getChartWindow(): BrowserWindow | null {
  return chartWindow && !chartWindow.isDestroyed() ? chartWindow : null;
}

function getState(): IPerpsChartWindowState {
  return getChartWindow() && payload
    ? { isOpen: true, coin: payload.coin }
    : { isOpen: false };
}

function notifyMainWindow(): void {
  const mainWindow = deps?.getMainWindow();
  if (
    !mainWindow ||
    mainWindow.isDestroyed() ||
    mainWindow.webContents.isDestroyed()
  ) {
    return;
  }
  mainWindow.webContents.send(
    ipcMessageKeys.PERPS_CHART_WINDOW_STATE,
    getState(),
  );
}

function isTheme(value: unknown): value is IPerpsChartWindowPayload['theme'] {
  return value === 'light' || value === 'dark';
}

function isPayload(value: unknown): value is IPerpsChartWindowPayload {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<IPerpsChartWindowPayload>;
  return (
    typeof candidate.coin === 'string' &&
    candidate.coin.length > 0 &&
    candidate.coin.length <= MAX_COIN_LENGTH &&
    typeof candidate.displayName === 'string' &&
    typeof candidate.priceDecimalPlaces === 'number' &&
    isTheme(candidate.theme) &&
    typeof candidate.locale === 'string' &&
    typeof candidate.chartSettings === 'object' &&
    typeof candidate.indicatorSettings === 'object'
  );
}

function isFromChartWindow(event: IpcMainEvent, channel: string): boolean {
  const win = getChartWindow();
  if (
    !win ||
    event.sender.id !== win.webContents.id ||
    event.senderFrame !== event.sender.mainFrame
  ) {
    logger.warn(`[PerpsChartWindow] rejected ${channel} from another window`);
    return false;
  }
  return true;
}

function sendPayload(): void {
  const win = getChartWindow();
  if (!win || !payload || !isRendererReady) return;
  win.webContents.send(ipcMessageKeys.PERPS_CHART_WINDOW_UPDATE, payload);
}

function saveBounds(win: BrowserWindow): void {
  if (boundsSaveTimer) {
    clearTimeout(boundsSaveTimer);
    boundsSaveTimer = null;
  }
  if (win.isDestroyed()) return;
  store.setPerpsChartWindowBounds(win.getBounds());
}

function scheduleBoundsSave(win: BrowserWindow): void {
  if (boundsSaveTimer) clearTimeout(boundsSaveTimer);
  boundsSaveTimer = setTimeout(() => {
    boundsSaveTimer = null;
    saveBounds(win);
  }, BOUNDS_SAVE_DELAY_MS);
}

function createChartWindow(
  theme: IPerpsChartWindowPayload['theme'],
): BrowserWindow | null {
  if (!deps) return null;
  const mainWindow = deps.getMainWindow();
  const display = mainWindow
    ? screen.getDisplayMatching(mainWindow.getBounds())
    : screen.getPrimaryDisplay();
  const bounds = resolvePerpsChartWindowBounds({
    savedBounds: store.getPerpsChartWindowBounds(),
    workAreas: screen.getAllDisplays().map((item) => item.workArea),
    defaultWorkArea: display.workArea,
  });

  const win = new BrowserWindow({
    ...bounds,
    minWidth: PERPS_CHART_WINDOW_MIN_SIZE.width,
    minHeight: PERPS_CHART_WINDOW_MIN_SIZE.height,
    show: false,
    frame: false,
    resizable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    // A macOS panel stays above other apps, full screen ones included, on
    // every desktop, and takes presses without bringing the app forward.
    ...(process.platform === 'darwin' ? { type: 'panel' } : {}),
    backgroundColor: getBackgroundColor(theme),
    webPreferences: {
      spellcheck: false,
      webviewTag: false,
      webSecurity: true,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js'),
      sandbox: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
    },
  });
  win.setAlwaysOnTop(true, 'floating');

  const { webContents } = win;
  // The renderer's index.html paints the app's splash image first.
  const hideSplashCSS =
    '.onekey-index-html-preload-image { display: none !important; }';
  const hideSplash = () => {
    if (!webContents.isDestroyed()) void webContents.insertCSS(hideSplashCSS);
  };
  webContents.on('did-start-loading', hideSplash);
  webContents.on('dom-ready', hideSplash);

  // The window only ever shows the renderer it was created with.
  webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  webContents.on('will-navigate', (event, url) => {
    if (url !== webContents.getURL()) event.preventDefault();
  });
  webContents.on('did-start-navigation', (_event, _url, isInPlace, isMain) => {
    // A reload attaches a new listener and announces itself again.
    if (isMain && !isInPlace) isRendererReady = false;
  });
  webContents.on('did-fail-load', (_event, code, description, validatedURL) => {
    logger.warn('[PerpsChartWindow] did-fail-load', {
      code,
      description,
      validatedURL,
    });
  });
  webContents.on('render-process-gone', (_event, details) => {
    logger.warn('[PerpsChartWindow] render-process-gone', details);
    // A dead window cannot be closed from its own controls.
    if (!win.isDestroyed()) win.destroy();
  });

  win.once('ready-to-show', () => {
    // Keeps the focus on the window the user opened the chart from.
    if (!win.isDestroyed()) win.showInactive();
  });
  win.on('move', () => scheduleBoundsSave(win));
  win.on('resize', () => scheduleBoundsSave(win));
  win.on('close', () => saveBounds(win));
  win.on('closed', () => {
    if (chartWindow !== win) return;
    chartWindow = null;
    payload = null;
    isRendererReady = false;
    notifyMainWindow();
  });

  deps.loadUrl(win);
  return win;
}

function openPerpsChartWindow(nextPayload: IPerpsChartWindowPayload): void {
  payload = nextPayload;
  const win = getChartWindow();
  if (win) {
    sendPayload();
    win.setBackgroundColor(getBackgroundColor(nextPayload.theme));
    if (!win.isVisible()) win.showInactive();
    win.moveTop();
  } else {
    isRendererReady = false;
    chartWindow = createChartWindow(nextPayload.theme);
    if (!chartWindow) payload = null;
  }
  notifyMainWindow();
}

export function destroyPerpsChartWindow(): void {
  const win = getChartWindow();
  if (!win) return;
  saveBounds(win);
  // `closed` clears the state and tells the main window.
  win.destroy();
}

export function initPerpsChartWindow(nextDeps: IPerpsChartWindowDeps): void {
  const isRegistered = deps !== null;
  deps = nextDeps;
  if (isRegistered) return;

  ipcMain.on(
    ipcMessageKeys.PERPS_CHART_WINDOW_OPEN,
    (event, nextPayload: unknown) => {
      if (!deps?.isTrustedMainSender(event)) {
        logger.warn('[PerpsChartWindow] rejected OPEN from another window');
        return;
      }
      if (!isPayload(nextPayload)) {
        logger.warn(
          '[PerpsChartWindow] rejected OPEN with a malformed payload',
        );
        return;
      }
      openPerpsChartWindow(nextPayload);
    },
  );

  ipcMain.on(
    ipcMessageKeys.PERPS_CHART_WINDOW_SYNC,
    (event, patch: IPerpsChartWindowSyncPatch | undefined) => {
      if (!deps?.isTrustedMainSender(event)) return;
      // A sync only refreshes an open window; it never opens one.
      if (!getChartWindow() || !payload || !patch) return;
      const nextPayload = { ...payload, ...patch, coin: payload.coin };
      if (!isPayload(nextPayload)) return;
      payload = nextPayload;
      getChartWindow()?.setBackgroundColor(getBackgroundColor(payload.theme));
      sendPayload();
    },
  );

  ipcMain.on(ipcMessageKeys.PERPS_CHART_WINDOW_CLOSE, (event) => {
    if (
      !deps?.isTrustedMainSender(event) &&
      !isFromChartWindow(event, 'CLOSE')
    ) {
      return;
    }
    destroyPerpsChartWindow();
  });

  ipcMain.on(ipcMessageKeys.PERPS_CHART_WINDOW_READY, (event) => {
    if (!isFromChartWindow(event, 'READY')) return;
    isRendererReady = true;
    sendPayload();
  });

  ipcMain.handle(
    ipcMessageKeys.PERPS_CHART_WINDOW_GET_STATE,
    (event): IPerpsChartWindowState =>
      deps?.isTrustedMainSender(event) ? getState() : { isOpen: false },
  );
}
