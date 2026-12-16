import {
  createZcashNativeKeysBinding,
  createZcashNativeRuntimeBinding,
} from './nativeAdapter';

import type { IZcashKeysBinding, IZcashRuntimeBinding } from './nativeAdapter';

// Desktop (Electron): always uses the utilityProcess napi-rs bridge with zero WASM imports.
export async function loadZcashRuntimeModule(): Promise<IZcashRuntimeBinding> {
  return createZcashNativeRuntimeBinding();
}

export async function loadZcashKeysModule(): Promise<IZcashKeysBinding> {
  return createZcashNativeKeysBinding();
}
