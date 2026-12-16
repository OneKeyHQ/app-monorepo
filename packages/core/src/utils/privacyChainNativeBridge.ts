import { OneKeyLocalError } from '@onekeyhq/shared/src/errors/errors/localError';
import type {
  IDesktopPrivacyChainApi,
  IPrivacyChainDomain,
  IPrivacyChainNativeResult,
  IPrivacyChainPowerPolicy,
  IPrivacyChainPriority,
  IPrivacyChainResetTarget,
} from '@onekeyhq/shared/types/desktopPrivacyChain';

/**
 * Unified native privacy-chain bridge contract implemented by:
 * - Mobile (`@onekeyfe/react-native-privacy-chain` Nitro C++ HybridObject)
 * - Desktop (`window.desktopApi.privacyChain` over `MessagePort` -> Electron `utilityProcess`)
 */
export type IPrivacyChainNativeBridge = {
  readonly kind: 'mobile-nitro' | 'desktop-utility';
  configure(
    dataDir: string,
    optionsJson: string,
  ): IPrivacyChainNativeResult | Promise<IPrivacyChainNativeResult>;
  invokeSync?: (
    domain: IPrivacyChainDomain,
    method: string,
    argsJson: string,
    binaryInputs: Uint8Array[],
  ) => IPrivacyChainNativeResult;
  invokeAsync(
    domain: IPrivacyChainDomain,
    method: string,
    argsJson: string,
    binaryInputs: Uint8Array[],
    priority: IPrivacyChainPriority,
  ): Promise<IPrivacyChainNativeResult>;
  cancelAll(target: IPrivacyChainResetTarget): Promise<void>;
  resetRuntime(target: IPrivacyChainResetTarget): Promise<void>;
  setPowerPolicy(
    policyJson: string,
  ): IPrivacyChainNativeResult | Promise<IPrivacyChainNativeResult>;
  onVisibilityChange?: (visible: boolean) => void | Promise<void>;
};

let registeredBridge: IPrivacyChainNativeBridge | null = null;

export function registerPrivacyChainNativeBridge(
  bridge: IPrivacyChainNativeBridge,
): void {
  registeredBridge = bridge;
}

export function resetPrivacyChainNativeBridge(): void {
  registeredBridge = null;
}

function getDesktopGlobalPrivacyChain(): IDesktopPrivacyChainApi | undefined {
  const host = globalThis as {
    desktopApi?: { privacyChain?: IDesktopPrivacyChainApi };
  };
  return host.desktopApi?.privacyChain;
}

export function getPrivacyChainNativeBridgeOrNull(): IPrivacyChainNativeBridge | null {
  if (registeredBridge) {
    return registeredBridge;
  }
  const desktopApi = getDesktopGlobalPrivacyChain();
  if (desktopApi) {
    registeredBridge = {
      kind: 'desktop-utility',
      configure: (dataDir, optionsJson) =>
        desktopApi.configure(dataDir, optionsJson),
      invokeAsync: (domain, method, argsJson, binaryInputs, priority) =>
        desktopApi.invokeAsync(
          domain,
          method,
          argsJson,
          binaryInputs,
          priority,
        ),
      cancelAll: (target) => desktopApi.cancelAll(target),
      resetRuntime: (target) => desktopApi.resetRuntime(target),
      setPowerPolicy: (policyJson) => desktopApi.setPowerPolicy(policyJson),
    };
    return registeredBridge;
  }
  return null;
}

export function hasPrivacyChainNativeBridge(): boolean {
  return getPrivacyChainNativeBridgeOrNull() !== null;
}

export function getPrivacyChainNativeBridge(): IPrivacyChainNativeBridge {
  const bridge = getPrivacyChainNativeBridgeOrNull();
  if (!bridge) {
    throw new OneKeyLocalError(
      'privacy-chain native bridge is not registered in this runtime',
    );
  }
  return bridge;
}

export async function resetPrivacyChainNativeRuntime(
  target: IPrivacyChainResetTarget,
): Promise<boolean> {
  const bridge = getPrivacyChainNativeBridgeOrNull();
  if (!bridge) {
    return false;
  }
  await bridge.resetRuntime(target);
  return true;
}

export async function cancelPrivacyChainNativeOperations(
  target: IPrivacyChainResetTarget,
): Promise<boolean> {
  const bridge = getPrivacyChainNativeBridgeOrNull();
  if (!bridge) {
    return false;
  }
  await bridge.cancelAll(target);
  return true;
}

export async function setPrivacyChainNativePowerPolicy(
  policy: IPrivacyChainPowerPolicy,
): Promise<boolean> {
  const bridge = getPrivacyChainNativeBridgeOrNull();
  if (!bridge) {
    return false;
  }
  const res = await bridge.setPowerPolicy(JSON.stringify(policy));
  if (!res.ok) {
    throw buildNativeRuntimeError('zcash-runtime', 'setPowerPolicy', res);
  }
  return true;
}

export async function setPrivacyChainNativeVisibility(
  visible: boolean,
): Promise<boolean> {
  const bridge = getPrivacyChainNativeBridgeOrNull();
  if (!bridge) {
    return false;
  }
  if (typeof bridge.onVisibilityChange === 'function') {
    await bridge.onVisibilityChange(visible);
    return true;
  }
  return setPrivacyChainNativePowerPolicy({
    paused: !visible,
    scanThrottleMs: visible ? 0 : 100,
  });
}

/**
 * Splits JS positional arguments into JSON-serializable positional args and
 * zero-base64 binary inputs, matching `privacy-chain-native-core`'s dispatch contract.
 */
export function splitPrivacyChainArgs(args: readonly unknown[]): {
  argsJson: string;
  binaryInputs: Uint8Array[];
} {
  const jsonArgs: unknown[] = [];
  const binaryInputs: Uint8Array[] = [];

  for (const arg of args) {
    if (arg instanceof Uint8Array) {
      binaryInputs.push(arg);
    } else if (arg instanceof ArrayBuffer) {
      binaryInputs.push(new Uint8Array(arg));
    } else if (typeof arg === 'bigint') {
      jsonArgs.push(arg.toString());
    } else if (arg === undefined) {
      jsonArgs.push(null);
    } else {
      jsonArgs.push(arg);
    }
  }

  return {
    argsJson: JSON.stringify(jsonArgs),
    binaryInputs,
  };
}

function toUint8Array(data: ArrayBuffer | Uint8Array): Uint8Array {
  if (data instanceof Uint8Array) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  return new Uint8Array(data);
}

/**
 * Converts a structured native error envelope into the exact Error shape each
 * chain's existing `runtimeError.ts` classifier expects.
 */
export function buildNativeRuntimeError(
  domain: IPrivacyChainDomain,
  method: string,
  result: IPrivacyChainNativeResult,
): OneKeyLocalError {
  const rawErrorJson =
    result.errorJson ??
    JSON.stringify({
      code: 'INTERNAL_ERROR',
      params: { domain, method },
      detail: `native ${domain}.${method} failed without error details`,
    });

  let parsed: {
    code?: unknown;
    params?: unknown;
    detail?: unknown;
  } | null = null;
  try {
    parsed = JSON.parse(rawErrorJson) as {
      code?: unknown;
      params?: unknown;
      detail?: unknown;
    };
  } catch {
    parsed = null;
  }

  const code =
    typeof parsed?.code === 'string' ? parsed.code : 'INTERNAL_ERROR';
  const params =
    parsed?.params && typeof parsed.params === 'object'
      ? (parsed.params as Record<string, unknown>)
      : {};
  const detail = typeof parsed?.detail === 'string' ? parsed.detail : undefined;

  if (domain === 'monero-runtime') {
    // `readXmrRuntimeError` parses `error.message` directly as JSON.
    const err = new OneKeyLocalError(rawErrorJson);
    Object.assign(err, { code, params, detail });
    return err;
  }

  // `readZcashRuntimeError` reads `code`/`params`/`detail` (and `payload`).
  const err = new OneKeyLocalError(detail ?? `zcash: ${code}`);
  Object.assign(err, {
    code,
    params,
    detail,
    payload: { code, params, detail },
  });
  return err;
}

export type IPrivacyChainDecodeMode =
  | 'rawString'
  | 'jsonParse'
  | 'binary'
  | 'void';

export function decodePrivacyChainResult(
  domain: IPrivacyChainDomain,
  method: string,
  result: IPrivacyChainNativeResult,
  mode: IPrivacyChainDecodeMode,
): unknown {
  if (!result.ok) {
    throw buildNativeRuntimeError(domain, method, result);
  }

  if (mode === 'void') {
    return undefined;
  }

  if (mode === 'binary') {
    if (result.binaryResult === undefined) {
      throw new OneKeyLocalError(
        `native ${domain}.${method} did not return binary payload`,
      );
    }
    return toUint8Array(result.binaryResult);
  }

  if (mode === 'jsonParse') {
    if (result.jsonResult === undefined) {
      return undefined;
    }
    return JSON.parse(result.jsonResult) as unknown;
  }

  return result.jsonResult;
}

export async function invokePrivacyChainNative(
  domain: IPrivacyChainDomain,
  method: string,
  args: readonly unknown[],
  options: {
    mode: IPrivacyChainDecodeMode;
    priority?: IPrivacyChainPriority;
    preferSync?: boolean;
  },
): Promise<unknown> {
  const bridge = getPrivacyChainNativeBridge();
  const { argsJson, binaryInputs } = splitPrivacyChainArgs(args);

  if (options.preferSync && typeof bridge.invokeSync === 'function') {
    const syncRes = bridge.invokeSync(domain, method, argsJson, binaryInputs);
    return decodePrivacyChainResult(domain, method, syncRes, options.mode);
  }

  const asyncRes = await bridge.invokeAsync(
    domain,
    method,
    argsJson,
    binaryInputs,
    options.priority ?? 'utility',
  );
  return decodePrivacyChainResult(domain, method, asyncRes, options.mode);
}
