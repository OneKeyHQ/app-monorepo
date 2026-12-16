import sdkImpl from '../impl';

import type { IEnsureSDKReady, IGetZcashApi, IZcashSdk } from '../types/sdk';

// Desktop (Electron): runs the shared Zcash SDK backed by `window.desktopApi.privacyChain`
// (MessagePort -> isolated `privacyChain` utilityProcess -> `@onekeyfe/electron-privacy-chain`).
const ensureSDKReady: IEnsureSDKReady = async () => Promise.resolve(true);

const getZcashApi: IGetZcashApi = async () => sdkImpl.getZcashApi();

const sdk: IZcashSdk = { getZcashApi, ensureSDKReady };
export default sdk;
