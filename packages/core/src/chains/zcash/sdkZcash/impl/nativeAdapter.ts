import {
  getPrivacyChainNativeBridge,
  invokePrivacyChainNative,
} from '@onekeyhq/core/src/utils/privacyChainNativeBridge';
import type { IPrivacyChainDecodeMode } from '@onekeyhq/core/src/utils/privacyChainNativeBridge';
import type { IPrivacyChainPriority } from '@onekeyhq/shared/types/desktopPrivacyChain';

type IMaybePromise<T> = T | Promise<T>;

type IAsyncCompatibleModule<T> = {
  [K in keyof T]: T[K] extends (...args: infer A) => infer R
    ? (...args: A) => IMaybePromise<Awaited<R>>
    : T[K];
};

type IRawZcashRuntimeModule = typeof import('@onekeyfe/zcash-runtime');
type IRawZcashKeysModule = typeof import('@onekeyfe/zcash-keys');

export type IZcashRuntimeBinding = Omit<
  IAsyncCompatibleModule<IRawZcashRuntimeModule>,
  'storageRequiresWorkerRestart'
> & {
  storageRequiresWorkerRestart: () => boolean;
  readonly isNativeBridge?: true;
};

export type IZcashKeysBinding = IAsyncCompatibleModule<IRawZcashKeysModule> & {
  readonly isNativeBridge?: true;
};

const ZCASH_RUNTIME_VOID_METHODS = new Set([
  'setRequestHandler',
  'setZip2009MainnetHeight',
  'init',
  'closeWallet',
  'setLightwalletdUrl',
  'removeAccount',
  'broadcastTransaction',
  'prewarmPczt',
]);

const ZCASH_RUNTIME_BINARY_METHODS = new Set([
  'pcztProve',
  'pcztCombine',
  'pcztProveAtHeight',
]);

const ZCASH_RUNTIME_JSON_PARSE_METHODS = new Set([
  'chainTip',
  'chainTipAt',
  'rewindTo',
  'deleteWallet',
  'diagDatabaseExists',
]);

const ZCASH_RUNTIME_FAST_SYNC_METHODS = new Set([
  'setRequestHandler',
  'setZip2009MainnetHeight',
  'capabilities',
  'dependencyVersions',
]);

const ZCASH_RUNTIME_USER_INITIATED_METHODS = new Set([
  'pcztQuote',
  'pcztCreate',
  'pcztProve',
  'pcztCombine',
  'pcztSubmit',
  'broadcastTransaction',
  'prewarmPczt',
  'pcztProveAtHeight',
  'pcztExtractStateless',
]);

const ZCASH_RUNTIME_METHOD_NAMES = [
  'setRequestHandler',
  'setZip2009MainnetHeight',
  'init',
  'capabilities',
  'dependencyVersions',
  'openWallet',
  'closeWallet',
  'setLightwalletdUrl',
  'chainTip',
  'chainTipAt',
  'importAccountUfvk',
  'removeAccount',
  'accountByUfvk',
  'accountByName',
  'accountSyncStatus',
  'listAccounts',
  'accountBalance',
  'syncPrepare',
  'syncTip',
  'syncPeek',
  'pcztQuote',
  'transactionDetails',
  'transactionOutputs',
  'syncStep',
  'transactionHistory',
  'rewindTo',
  'queueRescanFrom',
  'rescanAccount',
  'pcztCreate',
  'pcztProve',
  'pcztCombine',
  'pcztSubmit',
  'pendingBroadcastTxids',
  'broadcastTransaction',
  'deleteWallet',
  'storageStats',
  'diagDatabaseExists',
  'diagDatabaseHealth',
  'prewarmPczt',
  'pcztProveAtHeight',
  'pcztExtractStateless',
] as const;

const ZCASH_KEYS_VOID_METHODS = new Set([
  'setZip2009MainnetHeight',
  'pcztVerifyReview',
]);

const ZCASH_KEYS_BINARY_METHODS = new Set([
  'pcztSignWithAccountKeys',
  'pcztRedactForHardwareSigner',
  'transparentTxCreateWithAccountXpub',
  'transparentTxCombineHardwareSigned',
  'transparentShieldCreateWithAccountXprv',
  'transparentShieldSignWithAccountXprv',
]);

const ZCASH_KEYS_JSON_PARSE_METHODS = new Set([
  'validateAddress',
  'unifiedAddress',
  'ufvkFromAccountKeys',
  'transparentAddressFromUfvk',
  'transparentAccountPubKeyFromUfvk',
]);

const ZCASH_KEYS_FAST_SYNC_METHODS = new Set([
  'setZip2009MainnetHeight',
  'transactionPolicy',
  'validateAddress',
  'keysCapabilities',
  'keysDependencyVersions',
]);

const ZCASH_KEYS_METHOD_NAMES = [
  'setZip2009MainnetHeight',
  'transactionPolicy',
  'inspectTransaction',
  'validateAddress',
  'unifiedAddress',
  'ufvkFromAccountKeys',
  'pcztSignWithAccountKeys',
  'pcztRedactForHardwareSigner',
  'pcztVerifyReview',
  'transparentAddressFromUfvk',
  'transparentAccountPubKeyFromUfvk',
  'parseTransparentTransactions',
  'transparentTxQuote',
  'transparentTxBuildWithAccountXprv',
  'keysCapabilities',
  'transparentTxCreateWithAccountXpub',
  'transparentTxCombineHardwareSigned',
  'keysDependencyVersions',
  'transparentShieldCreateWithAccountXprv',
  'transparentShieldSignWithAccountXprv',
] as const;

function decodeModeForZcashRuntime(method: string): IPrivacyChainDecodeMode {
  if (ZCASH_RUNTIME_VOID_METHODS.has(method)) return 'void';
  if (ZCASH_RUNTIME_BINARY_METHODS.has(method)) return 'binary';
  if (ZCASH_RUNTIME_JSON_PARSE_METHODS.has(method)) return 'jsonParse';
  return 'rawString';
}

function priorityForZcashRuntime(method: string): IPrivacyChainPriority {
  if (method === 'syncStep') return 'background';
  if (ZCASH_RUNTIME_USER_INITIATED_METHODS.has(method)) return 'userInitiated';
  return 'utility';
}

function decodeModeForZcashKeys(method: string): IPrivacyChainDecodeMode {
  if (ZCASH_KEYS_VOID_METHODS.has(method)) return 'void';
  if (ZCASH_KEYS_BINARY_METHODS.has(method)) return 'binary';
  if (ZCASH_KEYS_JSON_PARSE_METHODS.has(method)) return 'jsonParse';
  return 'rawString';
}

export function createZcashNativeRuntimeBinding(): IZcashRuntimeBinding {
  getPrivacyChainNativeBridge();
  const binding: Record<string, unknown> = {
    isNativeBridge: true as const,
    default: async () => undefined,
    // Native uses POSIX WAL SQLite rather than OPFS; never needs worker restart.
    storageRequiresWorkerRestart: () => false,
  };

  for (const method of ZCASH_RUNTIME_METHOD_NAMES) {
    const mode = decodeModeForZcashRuntime(method);
    const priority = priorityForZcashRuntime(method);
    const preferSync = ZCASH_RUNTIME_FAST_SYNC_METHODS.has(method);
    binding[method] = (...args: unknown[]) =>
      invokePrivacyChainNative('zcash-runtime', method, args, {
        mode,
        priority,
        preferSync,
      });
  }

  return binding as unknown as IZcashRuntimeBinding;
}

export function createZcashNativeKeysBinding(): IZcashKeysBinding {
  getPrivacyChainNativeBridge();
  const binding: Record<string, unknown> = {
    isNativeBridge: true as const,
    default: async () => undefined,
  };

  for (const method of ZCASH_KEYS_METHOD_NAMES) {
    const mode = decodeModeForZcashKeys(method);
    const preferSync = ZCASH_KEYS_FAST_SYNC_METHODS.has(method);
    binding[method] = (...args: unknown[]) =>
      invokePrivacyChainNative('zcash-keys', method, args, {
        mode,
        priority: 'userInitiated',
        preferSync,
      });
  }

  return binding as unknown as IZcashKeysBinding;
}
