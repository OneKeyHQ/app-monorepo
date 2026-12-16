import { ipcRenderer } from 'electron';

import { desktopPrivacyChainChannel } from '@onekeyhq/shared/types/desktopPrivacyChain';
import type {
  IDesktopPrivacyChainApi,
  IPrivacyChainNativeResult,
} from '@onekeyhq/shared/types/desktopPrivacyChain';

type IPortResponse = {
  id: number;
  ok: boolean;
  result?: unknown;
  error?: string;
};

export function createNativePrivacyChainBridge({
  isMainFrame,
}: {
  isMainFrame: boolean;
}): IDesktopPrivacyChainApi | undefined {
  if (!isMainFrame) {
    return undefined;
  }

  let port: MessagePort | null = null;
  let portPromise: Promise<MessagePort> | null = null;
  let cancelPendingConnect: ((err: Error) => void) | null = null;
  let nextRequestId = 1;
  const pending = new Map<
    number,
    {
      resolve: (value: unknown) => void;
      reject: (reason: Error) => void;
    }
  >();

  const resetPort = (reason: string) => {
    const currentPort = port;
    port = null;
    portPromise = null;
    const cancelConnect = cancelPendingConnect;
    cancelPendingConnect = null;

    if (currentPort) {
      currentPort.onmessage = null;
      currentPort.onmessageerror = null;
      try {
        currentPort.close();
      } catch {
        // Ignore errors when closing an already-closed MessagePort.
      }
    }

    const err = new Error(reason);
    cancelConnect?.(err);
    for (const entry of pending.values()) {
      entry.reject(err);
    }
    pending.clear();
  };

  ipcRenderer.on(desktopPrivacyChainChannel.serviceExited, () => {
    resetPort('privacy-chain utilityProcess exited');
  });

  const attachPort = (incoming: MessagePort) => {
    port = incoming;
    incoming.onmessage = (event: MessageEvent<IPortResponse>) => {
      const msg = event.data;
      if (!msg || typeof msg.id !== 'number') {
        return;
      }
      const entry = pending.get(msg.id);
      if (!entry) {
        return;
      }
      pending.delete(msg.id);
      if (msg.ok) {
        entry.resolve(msg.result);
      } else {
        entry.reject(
          new Error(msg.error ?? 'privacy-chain utilityProcess error'),
        );
      }
    };
    incoming.onmessageerror = () => {
      resetPort('privacy-chain MessagePort error');
    };
    incoming.start();
  };

  const ensurePort = (): Promise<MessagePort> => {
    if (port) {
      return Promise.resolve(port);
    }
    if (!portPromise) {
      portPromise = new Promise<MessagePort>((resolve, reject) => {
        const state: {
          timer?: ReturnType<typeof setTimeout>;
          onPortReady?: (event: Electron.IpcRendererEvent) => void;
          abortConnect?: (err: Error) => void;
        } = {};

        const cleanup = () => {
          if (state.timer !== undefined) {
            clearTimeout(state.timer);
          }
          if (state.onPortReady) {
            ipcRenderer.removeListener(
              desktopPrivacyChainChannel.portReady,
              state.onPortReady,
            );
          }
          if (
            state.abortConnect &&
            cancelPendingConnect === state.abortConnect
          ) {
            cancelPendingConnect = null;
          }
        };

        state.abortConnect = (err: Error) => {
          cleanup();
          portPromise = null;
          reject(err);
        };

        state.timer = setTimeout(() => {
          state.abortConnect?.(
            new Error('Timed out connecting to privacy-chain service'),
          );
        }, 10_000);

        state.onPortReady = (event: Electron.IpcRendererEvent) => {
          cleanup();
          const received = event.ports?.[0];
          if (!received) {
            portPromise = null;
            reject(new Error('privacy-chain portReady missing MessagePort'));
            return;
          }
          attachPort(received);
          resolve(received);
        };

        cancelPendingConnect = state.abortConnect;
        ipcRenderer.once(
          desktopPrivacyChainChannel.portReady,
          state.onPortReady,
        );
        ipcRenderer.send(desktopPrivacyChainChannel.connectPort);
      });
    }
    return portPromise;
  };

  const callPort = async <T>(payload: Record<string, unknown>): Promise<T> => {
    const activePort = await ensurePort();
    const id = nextRequestId;
    nextRequestId += 1;

    return new Promise<T>((resolve, reject) => {
      pending.set(id, {
        resolve: resolve as (value: unknown) => void,
        reject,
      });
      try {
        activePort.postMessage({ id, ...payload });
      } catch (error) {
        pending.delete(id);
        const normalized =
          error instanceof Error ? error : new Error(String(error));
        resetPort(normalized.message);
        reject(normalized);
      }
    });
  };

  return {
    configure: (dataDir, optionsJson) =>
      callPort<IPrivacyChainNativeResult>({
        op: 'configure',
        dataDir,
        optionsJson,
      }),
    invokeAsync: (domain, method, argsJson, binaryInputs, priority) =>
      callPort<IPrivacyChainNativeResult>({
        op: 'invokeAsync',
        domain,
        method,
        argsJson,
        binaryInputs,
        priority,
      }),
    cancelAll: (target) =>
      callPort<void>({
        op: 'cancelAll',
        target,
      }),
    resetRuntime: (target) =>
      callPort<void>({
        op: 'resetRuntime',
        target,
      }),
    setPowerPolicy: (policyJson) =>
      callPort<IPrivacyChainNativeResult>({
        op: 'setPowerPolicy',
        policyJson,
      }),
  };
}
