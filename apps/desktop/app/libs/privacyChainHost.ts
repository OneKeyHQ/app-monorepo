import path from 'path';

import {
  MessageChannelMain,
  app,
  ipcMain,
  powerMonitor,
  session,
  utilityProcess,
} from 'electron';
import Logger from 'electron-log/main';

import { desktopPrivacyChainChannel } from '@onekeyhq/shared/types/desktopPrivacyChain';

import type { IIsTrustedMainWindowSender } from './mainWindowShellTrust';
import type { BrowserWindow, IpcMainEvent, UtilityProcess } from 'electron';

function parseElectronProxyString(raw: string): string | null {
  const first = raw.split(';')[0]?.trim();
  if (!first || first.toUpperCase() === 'DIRECT') {
    return null;
  }
  const [schemeRaw, hostPort] = first.split(/\s+/);
  if (!schemeRaw || !hostPort) {
    return null;
  }
  const scheme = schemeRaw.toUpperCase();
  if (scheme === 'SOCKS5' || scheme === 'SOCKS4' || scheme === 'SOCKS') {
    return `socks5://${hostPort}`;
  }
  if (scheme === 'PROXY' || scheme === 'HTTP' || scheme === 'HTTPS') {
    return `http://${hostPort}`;
  }
  return null;
}

async function resolveDefaultProxyUrl(): Promise<string | null> {
  try {
    const raw = await session.defaultSession.resolveProxy(
      'https://zcash-mainnet.chainsafe.dev',
    );
    return parseElectronProxyString(raw);
  } catch {
    return null;
  }
}

export function installNativePrivacyChain(
  browserWindow: BrowserWindow,
  isTrustedMainWindowSender: IIsTrustedMainWindowSender,
): () => void {
  let child: UtilityProcess | null = null;
  let configurePromise: Promise<void> | null = null;

  const ensureChildProcess = (): UtilityProcess => {
    if (child) {
      return child;
    }
    const entry = path.join(__dirname, './service/privacyChain.js');
    const spawned = utilityProcess.fork(entry, [], {
      serviceName: 'OneKeyPrivacyChain',
    });
    child = spawned;
    configurePromise = null;

    spawned.on('message', (msg: { type?: string; message?: string }) => {
      if (msg?.type === 'error') {
        Logger.warn('[privacyChain utilityProcess] error:', msg.message);
      }
    });

    spawned.on('exit', (code) => {
      Logger.info('[privacyChain utilityProcess] exited with code:', code);
      if (child === spawned) {
        child = null;
        configurePromise = null;
      }
      if (
        !browserWindow.isDestroyed() &&
        !browserWindow.webContents.isDestroyed()
      ) {
        browserWindow.webContents.send(
          desktopPrivacyChainChannel.serviceExited,
          code,
        );
      }
    });

    return spawned;
  };

  const configureChildIfNeeded = (proc: UtilityProcess): Promise<void> => {
    if (child !== proc) {
      return Promise.resolve();
    }
    if (configurePromise) {
      return configurePromise;
    }
    const pending = (async () => {
      const dataDir = path.join(
        app.getPath('userData'),
        'onekey-privacy-chains',
      );
      const proxyUrl = await resolveDefaultProxyUrl();
      if (child !== proc) {
        return;
      }
      proc.postMessage({
        type: 'configure',
        dataDir,
        optionsJson: JSON.stringify({ proxyUrl }),
      });
    })().catch((error: unknown) => {
      if (child === proc && configurePromise === pending) {
        configurePromise = null;
      }
      throw error;
    });
    configurePromise = pending;
    return pending;
  };

  const handleConnectPort = (event: IpcMainEvent) => {
    // Validate sender trust synchronously before awaiting async proxy resolution.
    if (
      !isTrustedMainWindowSender(
        event.sender.id,
        event.senderFrame,
        event.sender.mainFrame,
      )
    ) {
      Logger.warn('[privacyChain] blocked connect-port from untrusted sender');
      return;
    }

    const sender = event.sender;
    const proc = ensureChildProcess();
    void configureChildIfNeeded(proc)
      .then(() => {
        if (child !== proc || sender.isDestroyed()) {
          return;
        }
        const { port1, port2 } = new MessageChannelMain();
        proc.postMessage({ type: 'attach-port' }, [port1]);
        sender.postMessage(desktopPrivacyChainChannel.portReady, null, [port2]);
      })
      .catch((error: unknown) => {
        Logger.warn(
          '[privacyChain] failed to configure utilityProcess:',
          error,
        );
      });
  };

  const handleSuspend = () => {
    child?.postMessage({
      type: 'power-policy',
      policyJson: JSON.stringify({ paused: true }),
    });
  };

  const handleResume = () => {
    void resolveDefaultProxyUrl().then((proxyUrl) => {
      child?.postMessage({
        type: 'power-policy',
        policyJson: JSON.stringify({ paused: false, proxyUrl: proxyUrl ?? '' }),
      });
    });
  };

  ipcMain.on(desktopPrivacyChainChannel.connectPort, handleConnectPort);
  powerMonitor.on('suspend', handleSuspend);
  powerMonitor.on('resume', handleResume);

  const dispose = () => {
    ipcMain.removeListener(
      desktopPrivacyChainChannel.connectPort,
      handleConnectPort,
    );
    powerMonitor.removeListener('suspend', handleSuspend);
    powerMonitor.removeListener('resume', handleResume);
    if (child) {
      child.kill();
      child = null;
      configurePromise = null;
    }
  };

  browserWindow.once('closed', dispose);
  return dispose;
}
