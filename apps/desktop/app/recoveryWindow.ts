import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';

import { BrowserWindow, app, ipcMain, session } from 'electron';
import electronIsDev from 'electron-is-dev';
import logger from 'electron-log/main';

import { ipcMessageKeys } from './config';
import { prepareRecoveryRetry } from './libs/bootFailRecovery';
import { PROTOCOL, clearProtocolHandlerIfNeeded } from './libs/protocol';
import { createRecoveryRetryHandler } from './libs/recoveryRestart';
import { registerInfoHandlers } from './libs/registerInfoHandlers';
import * as store from './libs/store';
import { getAppStaticResourcesPath } from './resoucePath';

import type { IRecoveryBootSource } from './libs/bootFailRecovery';
import type { IpcMainInvokeEvent } from 'electron';

const isDev = !app?.isPackaged && electronIsDev;

const isMac = process.platform === 'darwin';
const isWin = process.platform === 'win32';
const isLinux = process.platform === 'linux';

/**
 * Create a standalone recovery window with its own file handler and IPC.
 */
export function createRecoveryWindow(
  source: IRecoveryBootSource,
): BrowserWindow {
  const { screen } = require('electron');
  // eslint-disable-next-line @typescript-eslint/no-unsafe-call
  const display = screen.getPrimaryDisplay();
  const dimensions = display.workAreaSize;
  const appStaticResourcesPath = getAppStaticResourcesPath();
  const recoverySession = session.fromPartition('onekey-recovery');
  const recoveryPath = path.join(__dirname, 'recovery.html');
  const logoPath = path.join(
    __dirname,
    '../build/static/images/icons/512x512.png',
  );
  const src = pathToFileURL(recoveryPath).href;
  const recoveryFiles = new Map([
    [src, recoveryPath],
    [
      pathToFileURL(logoPath).href,
      isDev
        ? path.join(appStaticResourcesPath, 'images/icons/512x512.png')
        : logoPath,
    ],
  ]);

  registerInfoHandlers(isDev, () => false);

  const browserWindow = new BrowserWindow({
    show: true,
    title: 'OneKey',
    titleBarStyle: 'hidden',
    titleBarOverlay:
      isWin || isLinux
        ? {
            height: 52,
            color: '#00000000',
            symbolColor: '#ffffff',
          }
        : false,
    trafficLightPosition: { x: 20, y: 20 },
    autoHideMenuBar: true,
    frame: true,
    resizable: true,
    width: Math.min(800, dimensions.width),
    height: Math.min(600, dimensions.height),
    backgroundColor: '#0F0F0F',
    webPreferences: {
      spellcheck: false,
      session: recoverySession,
      webviewTag: false,
      webSecurity: true,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js'),
      sandbox: true,
      nodeIntegration: false,
    },
    icon: path.join(appStaticResourcesPath, 'images/icons/512x512.png'),
  });

  // Serve the asar assets without replacing the running app's file handler.
  clearProtocolHandlerIfNeeded(recoverySession.protocol, PROTOCOL);
  recoverySession.protocol.interceptFileProtocol(
    PROTOCOL,
    (request, callback) => {
      callback(recoveryFiles.get(request.url) ?? { error: -10 }); // ERR_ACCESS_DENIED
    },
  );
  browserWindow.webContents.on('will-navigate', (event) =>
    event.preventDefault(),
  );
  browserWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  if (isDev) {
    browserWindow.webContents.openDevTools();
  }

  // === IPC Handlers ===
  const isRecoverySender = (event: IpcMainInvokeEvent) =>
    !browserWindow.isDestroyed() &&
    event.sender === browserWindow.webContents &&
    event.senderFrame === event.sender.mainFrame &&
    event.senderFrame?.url === src;

  ipcMain.removeHandler(ipcMessageKeys.RECOVERY_EXPORT_LOGS);
  ipcMain.handle(ipcMessageKeys.RECOVERY_EXPORT_LOGS, async (event) => {
    if (!isRecoverySender(event)) return { error: 'Invalid recovery sender' };
    try {
      const { dialog } = await import('electron');
      const logDir = path.dirname(logger.transports.file.getFile().path);
      const logFiles = fs.readdirSync(logDir).filter((f) => f.endsWith('.log'));
      if (logFiles.length === 0) {
        return { error: 'No log files found' };
      }
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      const result = await dialog.showSaveDialog({
        defaultPath: `onekey-logs-${timestamp}.zip`,
        filters: [{ name: 'ZIP', extensions: ['zip'] }],
      });
      if (result.canceled || !result.filePath) {
        return {};
      }
      const AdmZip = (await import('adm-zip')).default;
      const zip = new AdmZip();
      for (const file of logFiles) {
        zip.addLocalFile(path.join(logDir, file));
      }
      zip.writeZip(result.filePath);
      return {};
    } catch (e: any) {
      logger.error('Recovery export logs failed:', e);
      return { error: e?.message || String(e) };
    }
  });

  ipcMain.removeHandler(ipcMessageKeys.RECOVERY_TRY_AGAIN);
  ipcMain.handle(
    ipcMessageKeys.RECOVERY_TRY_AGAIN,
    createRecoveryRetryHandler({
      app,
      platform: process.platform,
      isMas: !!process.mas,
      isRecoverySender,
      prepareRetry: () => prepareRecoveryRetry(store, source),
    }),
  );

  ipcMain.removeHandler(ipcMessageKeys.RECOVERY_AUTO_REPAIR);
  ipcMain.handle(ipcMessageKeys.RECOVERY_AUTO_REPAIR, async (event) => {
    if (!isRecoverySender(event)) return { error: 'Invalid recovery sender' };
    const errors: string[] = [];
    try {
      store.clearUpdateBundleData();
    } catch (e: any) {
      errors.push(`clearUpdateBundleData: ${e?.message}`);
    }
    try {
      store.clearFallbackUpdateBundleData();
    } catch (e: any) {
      errors.push(`clearFallbackUpdateBundleData: ${e?.message}`);
    }
    try {
      store.clearASCFile();
    } catch (e: any) {
      errors.push(`clearASCFile: ${e?.message}`);
    }
    try {
      store.clearUpdateBuildNumber();
    } catch (e: any) {
      errors.push(`clearUpdateBuildNumber: ${e?.message}`);
    }
    try {
      const bundleDir = path.join(app.getPath('userData'), 'onekey-bundle');
      if (fs.existsSync(bundleDir)) {
        fs.rmSync(bundleDir, { recursive: true, force: true });
      }
    } catch (e: any) {
      errors.push(`deleteBundleDir: ${e?.message}`);
    }
    try {
      const bundleDownloadDir = path.join(
        app.getPath('userData'),
        'onekey-bundle-download',
      );
      if (fs.existsSync(bundleDownloadDir)) {
        fs.rmSync(bundleDownloadDir, { recursive: true, force: true });
      }
    } catch (e: any) {
      errors.push(`deleteBundleDownloadDir: ${e?.message}`);
    }
    try {
      store.clearMmkvRecoveryKeys();
    } catch (e: any) {
      errors.push(`clearMmkvKeys: ${e?.message}`);
    }
    store.resetConsecutiveBootFailCount();
    if (errors.length > 0) {
      logger.error('Recovery auto repair partial errors:', errors);
    }
    return errors.length > 0 ? { error: errors.join('; ') } : {};
  });

  // Mac: hide instead of close
  // @ts-expect-error
  browserWindow.on('close', (event: Event) => {
    if (isMac) {
      event.preventDefault();
      browserWindow.blur();
      browserWindow.hide();
    }
  });

  void browserWindow.loadURL(src).catch((error) => {
    logger.error('[recoveryWindow] Failed to load recovery page', error);
  });
  return browserWindow;
}
