// The glass under the main window's sidebar (native-modules/sidebar-glass): from macOS 27 on, and only where the module is
// there. Anywhere else the window stays solid, and the sidebar has a color of its own. The page is told which by
// data-ws-glass on its root (packages/components/src/desktop/frameCss.ts).
import path from 'path';

import { app } from 'electron';
import logger from 'electron-log/main';

import type { ISidebarGlassModule } from '../../native-modules/sidebar-glass';
import type { BrowserWindow, BrowserWindowConstructorOptions } from 'electron';

const CLEAR = '#00000000';

let nativeModule: ISidebarGlassModule | null | undefined;

function getNativeModule() {
  if (nativeModule !== undefined) return nativeModule;
  nativeModule = null;
  if (process.platform !== 'darwin') return nativeModule;
  const file = app.isPackaged
    ? path.join(process.resourcesPath, 'sidebar-glass', 'sidebar_glass.node')
    : path.join(
        __dirname,
        '..',
        '..',
        'native-modules',
        'sidebar-glass',
        'build',
        'sidebar_glass.node',
      );
  try {
    // A runtime path keeps the macOS binary out of the JS bundle and of other targets.
    // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-var-requires, global-require
    const loaded = require(file) as ISidebarGlassModule;
    if (loaded.isSupported()) nativeModule = loaded;
  } catch (error) {
    logger.warn('sidebar glass not loaded', error);
  }
  return nativeModule;
}

// A window can only show glass if it is made with a material of Electron's; ours takes its place once attached.
export function getGlassWindowOptions(): BrowserWindowConstructorOptions {
  return getNativeModule()
    ? { vibrancy: 'sidebar', backgroundColor: CLEAR }
    : {};
}

const isDarkColor = (color: string) => color.toLowerCase() !== '#ffffff';

export function attachSidebarGlass(
  browserWindow: BrowserWindow,
  backgroundColor: string,
) {
  const glass = getNativeModule();
  let isAttached = false;
  if (glass) {
    const setWindowColor = browserWindow.setBackgroundColor.bind(browserWindow);
    try {
      isAttached = glass.attach(browserWindow.getNativeWindowHandle());
    } catch (error) {
      logger.warn('sidebar glass not attached', error);
    }
    browserWindow.setVibrancy(null);
    if (isAttached) {
      // A change of theme sends the window an opaque color. The window stays clear, and the glass follows the theme.
      browserWindow.setBackgroundColor = (color: string) => {
        glass.setDark(isDarkColor(color));
        setWindowColor(CLEAR);
      };
    }
    browserWindow.setBackgroundColor(backgroundColor);
  }

  if (process.platform !== 'darwin') return;
  // Whether the window is in front is known here only: focus moving into a <webview> takes it from the page while the window
  // stays in front. Behind, the sidebar's text goes gray, as in a native window.
  const tellPage = () => {
    if (browserWindow.isDestroyed()) return;
    browserWindow.webContents
      .executeJavaScript(
        `document.documentElement.toggleAttribute('data-ws-glass', ${String(isAttached)}); document.documentElement.toggleAttribute('data-ws-inactive', ${String(!browserWindow.isFocused())}); undefined`,
      )
      .catch(() => undefined);
  };
  browserWindow.on('focus', tellPage);
  browserWindow.on('blur', tellPage);
  browserWindow.webContents.on('dom-ready', tellPage);
}
