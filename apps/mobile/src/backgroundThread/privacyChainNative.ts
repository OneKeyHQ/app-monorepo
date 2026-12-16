import { registerPrivacyChainNativeBridge } from '@onekeyhq/core/src/utils/privacyChainNativeBridge';
import type { IPrivacyChainNativeBridge } from '@onekeyhq/core/src/utils/privacyChainNativeBridge';

import type { ReactNativePrivacyChain } from '@onekeyfe/react-native-privacy-chain';

function toOwnedArrayBuffers(inputs: Uint8Array[]): ArrayBuffer[] {
  return inputs.map((buf) => {
    if (buf.byteOffset === 0 && buf.byteLength === buf.buffer.byteLength) {
      return buf.buffer as ArrayBuffer;
    }
    return buf.buffer.slice(
      buf.byteOffset,
      buf.byteOffset + buf.byteLength,
    ) as ArrayBuffer;
  });
}

function createNitroBridgeAdapter(
  nativeModule: ReactNativePrivacyChain,
): IPrivacyChainNativeBridge {
  return {
    kind: 'mobile-nitro',
    configure: (dataDir, optionsJson) =>
      nativeModule.configure(dataDir, optionsJson),
    invokeSync: (domain, method, argsJson, binaryInputs) =>
      nativeModule.invokeSync(
        domain,
        method,
        argsJson,
        toOwnedArrayBuffers(binaryInputs),
      ),
    invokeAsync: (domain, method, argsJson, binaryInputs, priority) =>
      nativeModule.invokeAsync(
        domain,
        method,
        argsJson,
        toOwnedArrayBuffers(binaryInputs),
        priority,
      ),
    cancelAll: (target) => nativeModule.cancelAll(target),
    resetRuntime: (target) => nativeModule.resetRuntime(target),
    setPowerPolicy: (policyJson) => nativeModule.setPowerPolicy(policyJson),
    // Relayed from main runtime via NativeBgStartupStateReconciler -> ServiceApp
    // because the split native `bg` Hermes runtime receives no AppState events.
    onVisibilityChange: (visible: boolean) => {
      if (visible) {
        const refreshedProxy = nativeModule.getSystemProxyUrl();
        nativeModule.setPowerPolicy(
          JSON.stringify({
            paused: false,
            scanThrottleMs: 0,
            proxyUrl: refreshedProxy ?? '',
          }),
        );
      } else {
        nativeModule.setPowerPolicy(
          JSON.stringify({
            paused: true,
            scanThrottleMs: 100,
          }),
        );
      }
    },
  };
}

function resolveNativeModule(): ReactNativePrivacyChain | null {
  try {
    // Dynamic require keeps background startup resilient when running against
    // an older native dev shell that predates @onekeyfe/react-native-privacy-chain.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('@onekeyfe/react-native-privacy-chain') as {
      getReactNativePrivacyChain?: () => ReactNativePrivacyChain;
    };
    return typeof mod.getReactNativePrivacyChain === 'function'
      ? mod.getReactNativePrivacyChain()
      : null;
  } catch {
    return null;
  }
}

export async function initMobilePrivacyChainNative(
  log?: (msg: string) => void,
): Promise<boolean> {
  const nativeModule = resolveNativeModule();
  if (!nativeModule) {
    log?.('privacy-chain native module unavailable in this native shell');
    return false;
  }

  // Safely reset any stale actor handles/tasks left over from an iOS
  // `restart('all')` in-process soft reload before opening new wallets.
  await nativeModule.resetRuntime('all').catch(() => undefined);

  const proxyUrl = nativeModule.getSystemProxyUrl();
  const cfg = nativeModule.configure(
    '',
    JSON.stringify({
      proxyUrl: proxyUrl ?? null,
    }),
  );
  if (!cfg.ok) {
    log?.(
      `privacy-chain native configure failed: ${cfg.errorJson ?? 'unknown'}`,
    );
    return false;
  }

  registerPrivacyChainNativeBridge(createNitroBridgeAdapter(nativeModule));
  log?.('privacy-chain native runtime configured');
  return true;
}
