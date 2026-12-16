import { getXmrNativeRuntimeApi } from '../carrier/nativeRuntime';

import type { IXmrRuntimeApi } from '..';

// Desktop (Electron): routes directly over preload MessagePort to the isolated
// privacyChain utilityProcess running @onekeyfe/electron-privacy-chain (napi-rs).
export async function getXmrRuntimeApiForCarrier(): Promise<IXmrRuntimeApi> {
  return getXmrNativeRuntimeApi();
}
