import {
  getPrivacyChainNativeBridge,
  invokePrivacyChainNative,
} from '@onekeyhq/core/src/utils/privacyChainNativeBridge';
import type { IPrivacyChainDecodeMode } from '@onekeyhq/core/src/utils/privacyChainNativeBridge';
import type { IPrivacyChainPriority } from '@onekeyhq/shared/types/desktopPrivacyChain';

import { XMR_RUNTIME_METHODS } from '../methods';

import type { IXmrRuntimeApi } from '..';
import type { IXmrRuntimeMethod } from '../methods';

const XMR_VOID_METHODS = new Set<IXmrRuntimeMethod>([
  'init',
  'closeWallet',
  'setNodeUrl',
  'verifyTransaction',
]);

const XMR_JSON_PARSE_METHODS = new Set<IXmrRuntimeMethod>([
  'validateAddress',
  'verifySignedTransaction',
]);

const XMR_FAST_SYNC_METHODS = new Set<IXmrRuntimeMethod>([
  'dependencyVersions',
  'validateAddress',
]);

const XMR_USER_INITIATED_METHODS = new Set<IXmrRuntimeMethod>([
  'deriveAccount',
  'deriveSubaddress',
  'prepareTransaction',
  'prepareDeviceTransaction',
  'assembleDeviceTransaction',
  'signTransactionWithBip32Key',
  'verifyTransaction',
  'verifySignedTransaction',
  'broadcastTransaction',
]);

function decodeModeFor(method: IXmrRuntimeMethod): IPrivacyChainDecodeMode {
  if (XMR_VOID_METHODS.has(method)) return 'void';
  if (XMR_JSON_PARSE_METHODS.has(method)) return 'jsonParse';
  return 'rawString';
}

function priorityFor(method: IXmrRuntimeMethod): IPrivacyChainPriority {
  if (method === 'syncStep') return 'background';
  if (XMR_USER_INITIATED_METHODS.has(method)) return 'userInitiated';
  return 'utility';
}

let cachedNativeApi: IXmrRuntimeApi | undefined;

export function createXmrNativeRuntimeApi(): IXmrRuntimeApi {
  const api: Record<string, (...args: unknown[]) => Promise<unknown>> = {};

  for (const method of XMR_RUNTIME_METHODS) {
    const mode = decodeModeFor(method);
    const priority = priorityFor(method);
    const preferSync = XMR_FAST_SYNC_METHODS.has(method);

    api[method] = (...args: unknown[]) =>
      invokePrivacyChainNative('monero-runtime', method, args, {
        mode,
        priority,
        preferSync,
      });
  }

  return api as unknown as IXmrRuntimeApi;
}

export async function getXmrNativeRuntimeApi(): Promise<IXmrRuntimeApi> {
  // Ensure the native bridge is available before returning the proxy.
  getPrivacyChainNativeBridge();
  if (!cachedNativeApi) {
    cachedNativeApi = createXmrNativeRuntimeApi();
  }
  return cachedNativeApi;
}

export function resetXmrNativeRuntimeApiCache(): void {
  cachedNativeApi = undefined;
}
