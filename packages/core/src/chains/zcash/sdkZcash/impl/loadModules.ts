import { hasPrivacyChainNativeBridge } from '@onekeyhq/core/src/utils/privacyChainNativeBridge';

import { wrapKeysModuleWithStackCleanup } from './keysMemory';
import {
  createZcashNativeKeysBinding,
  createZcashNativeRuntimeBinding,
} from './nativeAdapter';

import type { IZcashKeysBinding, IZcashRuntimeBinding } from './nativeAdapter';

/**
 * Web, Extension MV3, and Node/Jest module loader.
 * Uses WASM by default, or the registered native bridge when explicitly injected (e.g. tests).
 */
export async function loadZcashRuntimeModule(): Promise<IZcashRuntimeBinding> {
  if (hasPrivacyChainNativeBridge()) {
    return createZcashNativeRuntimeBinding();
  }
  const mod = await import(
    /* webpackMode: "eager" */ '@onekeyfe/zcash-runtime'
  );
  await mod.default();
  return mod as unknown as IZcashRuntimeBinding;
}

export async function loadZcashKeysModule(): Promise<IZcashKeysBinding> {
  if (hasPrivacyChainNativeBridge()) {
    return createZcashNativeKeysBinding();
  }
  const mod = await import(/* webpackMode: "eager" */ '@onekeyfe/zcash-keys');
  const instance = await mod.default();
  return wrapKeysModuleWithStackCleanup(
    mod,
    instance,
  ) as unknown as IZcashKeysBinding;
}
