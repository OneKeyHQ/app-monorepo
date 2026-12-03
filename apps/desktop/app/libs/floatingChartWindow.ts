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
 * The Perps floating chart: an empty window of the app's page, which draws
 * the chart into it (see FloatingChart/index.desktop.ts).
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

export function getFloatingChartWindowOptions(): BrowserWindowConstructorOptions {
  return {
    width: FLOATING_CHART_DESKTOP_WINDOW.width,
    height: FLOATING_CHART_DESKTOP_WINDOW.height,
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
 * drawing it shows. Only the page itself may open it, not a frame it embeds.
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
  chartWindow.setAspectRatio(
    FLOATING_CHART_DESKTOP_WINDOW.width / FLOATING_CHART_DESKTOP_WINDOW.height,
  );
  chartWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  const blockNavigation = (event: Electron.Event) => event.preventDefault();
  chartWindow.webContents.on('will-navigate', blockNavigation);
  chartWindow.webContents.on('will-redirect', blockNavigation);

  if (lastBounds && isOnScreen(lastBounds)) {
    chartWindow.setBounds(lastBounds);
  } else {
    // At the bottom right of the app's screen, as a picture in picture opens.
    const { workArea } = screen.getDisplayMatching(mainWindow.getBounds());
    const { width, height } = chartWindow.getBounds();
    chartWindow.setPosition(
      workArea.x + workArea.width - width - EDGE_MARGIN,
      workArea.y + workArea.height - height - EDGE_MARGIN,
    );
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
