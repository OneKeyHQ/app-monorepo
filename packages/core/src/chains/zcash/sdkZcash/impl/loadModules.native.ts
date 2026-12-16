import {
  createZcashNativeKeysBinding,
  createZcashNativeRuntimeBinding,
} from './nativeAdapter';

import type { IZcashKeysBinding, IZcashRuntimeBinding } from './nativeAdapter';

// Mobile (iOS / Android): always uses the Nitro C++ native Rust bridge with zero WASM imports.
export async function loadZcashRuntimeModule(): Promise<IZcashRuntimeBinding> {
  return createZcashNativeRuntimeBinding();
}

export async function loadZcashKeysModule(): Promise<IZcashKeysBinding> {
  return createZcashNativeKeysBinding();
}
