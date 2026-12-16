import sdkImpl from '../impl';

import type { IEnsureSDKReady, IGetZcashApi, IZcashSdk } from '../types/sdk';

// iOS / Android: runs the shared Zcash SDK directly on the background Hermes thread
// backed by `@onekeyfe/react-native-privacy-chain` (Nitro C++ -> Rust Tokio/Rayon).
const ensureSDKReady: IEnsureSDKReady = async () => Promise.resolve(true);

const getZcashApi: IGetZcashApi = async () => sdkImpl.getZcashApi();

const sdk: IZcashSdk = { getZcashApi, ensureSDKReady };
export default sdk;
