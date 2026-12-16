import { getXmrNativeRuntimeApi } from '../carrier/nativeRuntime';

import type { IXmrRuntimeApi } from '..';

// iOS and Android: direct Nitro C++ bridge to the native Rust Monero actor
// (WAL SQLite + native TLS HTTP), eliminating the hidden web-embed WebView and WASM.
export async function getXmrRuntimeApiForCarrier(): Promise<IXmrRuntimeApi> {
  return getXmrNativeRuntimeApi();
}
