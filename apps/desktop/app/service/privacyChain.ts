import type {
  IPrivacyChainDomain,
  IPrivacyChainNativeResult,
  IPrivacyChainPriority,
  IPrivacyChainResetTarget,
} from '@onekeyhq/shared/types/desktopPrivacyChain';

import type * as ElectronPrivacyChainModule from '@onekeyfe/electron-privacy-chain';
import type { MessagePortMain } from 'electron';

type IPrivacyChainPortRequest =
  | {
      id: number;
      op: 'configure';
      dataDir: string;
      optionsJson: string;
    }
  | {
      id: number;
      op: 'invokeAsync';
      domain: IPrivacyChainDomain;
      method: string;
      argsJson: string;
      binaryInputs: Uint8Array[];
      priority: IPrivacyChainPriority;
    }
  | {
      id: number;
      op: 'cancelAll';
      target: IPrivacyChainResetTarget;
    }
  | {
      id: number;
      op: 'resetRuntime';
      target: IPrivacyChainResetTarget;
    }
  | {
      id: number;
      op: 'setPowerPolicy';
      policyJson: string;
    };

type IParentControlMessage =
  | { type: 'attach-port' }
  | { type: 'configure'; dataDir: string; optionsJson: string }
  | { type: 'power-policy'; policyJson: string }
  | { type: 'memory-warning' };

let cachedAddon: typeof ElectronPrivacyChainModule | null = null;
let isConfigured = false;
let configureError: Error | null = null;
let resolveConfigured: (() => void) | null = null;
const configuredPromise = new Promise<void>((resolve) => {
  resolveConfigured = resolve;
});

function settleConfigured(error: Error | null = null): void {
  configureError = error;
  if (!isConfigured) {
    isConfigured = true;
    resolveConfigured?.();
    resolveConfigured = null;
  }
}

function loadNativeAddon(): typeof ElectronPrivacyChainModule {
  if (cachedAddon) {
    return cachedAddon;
  }
  const overridePath = process.env.ONEKEY_PRIVACY_CHAIN_ADDON_PATH;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  cachedAddon = (
    overridePath
      ? require(overridePath)
      : require('@onekeyfe/electron-privacy-chain')
  ) as typeof ElectronPrivacyChainModule;
  return cachedAddon;
}

function normalizeResult(
  raw: ElectronPrivacyChainModule.PrivacyChainInvokeResult,
): IPrivacyChainNativeResult {
  return {
    ok: raw.ok,
    jsonResult: raw.jsonResult,
    binaryResult: raw.binaryResult
      ? new Uint8Array(
          raw.binaryResult.buffer,
          raw.binaryResult.byteOffset,
          raw.binaryResult.byteLength,
        )
      : undefined,
    errorJson: raw.errorJson,
  };
}

async function handlePortRequest(
  req: IPrivacyChainPortRequest,
): Promise<unknown> {
  const addon = loadNativeAddon();
  if (req.op === 'configure') {
    const res = normalizeResult(addon.configure(req.dataDir, req.optionsJson));
    settleConfigured(
      res.ok
        ? null
        : new Error(res.errorJson ?? 'privacy-chain configure failed'),
    );
    return res;
  }
  if (!isConfigured) {
    await configuredPromise;
  }
  if (configureError) {
    throw configureError;
  }
  switch (req.op) {
    case 'invokeAsync': {
      const inputs = Array.isArray(req.binaryInputs)
        ? req.binaryInputs.map((buf) =>
            buf instanceof Uint8Array ? buf : new Uint8Array(buf),
          )
        : [];
      const res = await addon.invokeAsync(
        req.domain,
        req.method,
        req.argsJson,
        inputs,
        req.priority,
      );
      return normalizeResult(res);
    }
    case 'cancelAll':
      await addon.cancelAll(req.target);
      return undefined;
    case 'resetRuntime':
      await addon.resetRuntime(req.target);
      return undefined;
    case 'setPowerPolicy':
      return normalizeResult(addon.setPowerPolicy(req.policyJson));
    default:
      return {
        ok: false,
        errorJson: JSON.stringify({
          code: 'UNKNOWN_OPERATION',
          detail: 'Unknown privacy-chain operation',
        }),
      };
  }
}

function attachRendererPort(port: MessagePortMain): void {
  port.on('message', (event) => {
    const req = event.data as IPrivacyChainPortRequest | undefined;
    if (!req || typeof req.id !== 'number') {
      return;
    }
    void handlePortRequest(req).then(
      (result) => {
        port.postMessage({ id: req.id, ok: true, result });
      },
      (error: unknown) => {
        port.postMessage({
          id: req.id,
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        });
      },
    );
  });
  port.start();
}

const parentPort = process.parentPort;
if (parentPort) {
  parentPort.on('message', (event) => {
    const msg = event.data as IParentControlMessage | undefined;
    if (!msg || typeof msg.type !== 'string') {
      return;
    }
    try {
      if (msg.type === 'attach-port') {
        const port = event.ports?.[0];
        if (port) {
          attachRendererPort(port);
        }
        return;
      }
      const addon = loadNativeAddon();
      if (msg.type === 'configure') {
        const res = addon.configure(msg.dataDir, msg.optionsJson);
        if (!res.ok) {
          const message = res.errorJson ?? 'privacy-chain configure failed';
          settleConfigured(new Error(message));
          parentPort.postMessage({
            type: 'error',
            message,
          });
        } else {
          settleConfigured(null);
        }
      } else if (msg.type === 'power-policy') {
        addon.setPowerPolicy(msg.policyJson);
      } else if (msg.type === 'memory-warning') {
        addon.handleMemoryWarning();
      }
    } catch (error) {
      const normalized =
        error instanceof Error ? error : new Error(String(error));
      if (msg.type === 'configure') {
        settleConfigured(normalized);
      }
      parentPort.postMessage({
        type: 'error',
        message: normalized.message,
      });
    }
  });
}
