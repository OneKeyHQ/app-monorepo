import { screen } from 'electron';

import { FLOATING_CHART_DESKTOP_WINDOW } from '@onekeyhq/shared/src/modules/FloatingChart/desktopWindow';

import * as store from './store';
import { getBackgroundColor } from './utils';

import type {
  BrowserWindow,
  BrowserWindowConstructorOptions,
  Rectangle,
} from 'electron';

const EDGE_MARGIN = 24;

// Where the user left the window last, for the next one in this run.
let lastBounds: Rectangle | undefined;

/**
 * The Perps floating chart: an empty window of the app's page, which renders
 * its chart into it (see FloatingChart/index.desktop.ts).
 */
export function isFloatingChartWindowRequest({
  url,
  frameName,
}: {
  url: string;
  frameName: string;
}): boolean {
  return (
    url === 'about:blank' && frameName === FLOATING_CHART_DESKTOP_WINDOW.name
  );
}

// A size the page's window.open features ask for, e.g. `width=840,height=550`.
function getRequestedSize(features: string, name: 'width' | 'height') {
  const value = Number(
    features
      .split(',')
      .map((feature) => feature.split('='))
      .find(([key]) => key?.trim().toLowerCase() === name)?.[1],
  );
  return Number.isFinite(value) && value > 0 ? Math.round(value) : undefined;
}

/**
 * Opens the window at the size the page asks for, its chart's on the page,
 * which setupFloatingChartWindow keeps on screen.
 */
export function getFloatingChartWindowOptions(
  features = '',
): BrowserWindowConstructorOptions {
  const { minWidth, minHeight } = FLOATING_CHART_DESKTOP_WINDOW;
  return {
    width: Math.max(
      minWidth,
      getRequestedSize(features, 'width') ??
        FLOATING_CHART_DESKTOP_WINDOW.width,
    ),
    height: Math.max(
      minHeight,
      getRequestedSize(features, 'height') ??
        FLOATING_CHART_DESKTOP_WINDOW.height,
    ),
    minWidth: FLOATING_CHART_DESKTOP_WINDOW.minWidth,
    minHeight: FLOATING_CHART_DESKTOP_WINDOW.minHeight,
    useContentSize: true,
    // Shown once it is in place.
    show: false,
    alwaysOnTop: true,
    // A macOS panel stays above other apps, full screen ones included, and
    // takes presses without bringing the app forward.
    ...(process.platform === 'darwin' ? { type: 'panel' } : {}),
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    autoHideMenuBar: true,
    backgroundColor: getBackgroundColor(store.getTheme()),
    // Otherwise as the app's page: sandboxed and isolated.
    webPreferences: { webviewTag: false },
  };
}

function isOnScreen(bounds: Rectangle) {
  return screen
    .getAllDisplays()
    .some(
      ({ workArea }) =>
        bounds.x < workArea.x + workArea.width &&
        bounds.x + bounds.width > workArea.x &&
        bounds.y < workArea.y + workArea.height &&
        bounds.y + bounds.height > workArea.y,
    );
}

/**
 * Keeps the window above the others and closes it with the app's page, whose
 * chart it shows. Only the page itself may open it, not a frame it embeds.
 */
export function setupFloatingChartWindow(
  chartWindow: BrowserWindow,
  mainWindow: BrowserWindow,
): void {
  if (chartWindow.webContents.opener !== mainWindow.webContents.mainFrame) {
    chartWindow.destroy();
    return;
  }
  chartWindow.removeMenu();
  chartWindow.setAlwaysOnTop(true, 'floating');
  chartWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  const blockNavigation = (event: Electron.Event) => event.preventDefault();
  chartWindow.webContents.on('will-navigate', blockNavigation);
  chartWindow.webContents.on('will-redirect', blockNavigation);

  if (lastBounds && isOnScreen(lastBounds)) {
    chartWindow.setBounds(lastBounds);
  } else {
    // At the bottom right of the app's screen, as a picture in picture opens,
    // and no larger than the screen.
    const { workArea } = screen.getDisplayMatching(mainWindow.getBounds());
    const bounds = chartWindow.getBounds();
    const width = Math.min(bounds.width, workArea.width - 2 * EDGE_MARGIN);
    const height = Math.min(bounds.height, workArea.height - 2 * EDGE_MARGIN);
    chartWindow.setBounds({
      x: workArea.x + workArea.width - width - EDGE_MARGIN,
      y: workArea.y + workArea.height - height - EDGE_MARGIN,
      width,
      height,
    });
  }
  // Leaves the focus where the user pressed the button.
  chartWindow.showInactive();

  const close = () => {
    if (!chartWindow.isDestroyed()) chartWindow.close();
  };
  mainWindow.once('closed', close);
  mainWindow.webContents.once('render-process-gone', close);
  chartWindow.once('close', () => {
    lastBounds = chartWindow.getBounds();
  });
  chartWindow.once('closed', () => {
    if (mainWindow.isDestroyed()) return;
    mainWindow.removeListener('closed', close);
    mainWindow.webContents.removeListener('render-process-gone', close);
  });
}
