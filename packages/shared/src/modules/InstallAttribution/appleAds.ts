import { ReactNativeDeviceUtils } from '@onekeyfe/react-native-device-utils';
import axios from 'axios';

import {
  EServiceEndpointEnum,
  type IApiClientResponse,
} from '../../../types/endpoint';
import { appApiClient } from '../../appApiClient/appApiClient';
import { OneKeyLocalError } from '../../errors';
import appStorage from '../../storage/appStorage';
import { travelModeManager } from '../../travelMode';

const REPORTED_STORAGE_KEY = 'install_attr_apple_ads_v1';
const MAX_INSTALL_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_FUTURE_INSTALL_SKEW_MS = 5 * 60 * 1000;
const APPLE_ADS_ATTRIBUTION_PATH = '/utility/v1/install-attribution/apple-ads';
const INVALID_APPLE_ADS_TOKEN_CODE = 30_012;
const INSTANCE_ID_HEADER = 'x-onekey-instance-id';
type IAppleAdsAttributionResponse = {
  handled: true;
  delivery: 'server';
};

// Only an explicit token rejection allows one refresh on foreground.
let session: 'ready' | 'tokenRejected' | 'settled' = 'ready';

export function resetAppleAdsAttributionSessionForTest(): void {
  session = 'ready';
}

function hasNativeAppleAdsSupport(): boolean {
  return (
    typeof ReactNativeDeviceUtils?.getInstallerPackageNameAsync ===
      'function' &&
    typeof ReactNativeDeviceUtils?.getInstallationTime === 'function' &&
    typeof ReactNativeDeviceUtils?.getAppleAdsAttributionToken === 'function'
  );
}

async function markAttributionHandled(): Promise<void> {
  await appStorage.setItem(REPORTED_STORAGE_KEY, '1');
}

function isRecentInstall(installedAt: number): boolean {
  return Date.now() - installedAt <= MAX_INSTALL_AGE_MS;
}

export async function reportAppleAdsInstallAttribution(
  utilityEndpoint: string,
  installationId: string,
): Promise<'retry' | undefined> {
  if (session === 'settled' || travelModeManager.isMaskingDataSync()) {
    return;
  }

  if (!hasNativeAppleAdsSupport()) {
    session = 'settled';
    return;
  }

  if (await appStorage.getItem(REPORTED_STORAGE_KEY)) {
    session = 'settled';
    return;
  }

  const installer = await ReactNativeDeviceUtils.getInstallerPackageNameAsync();
  if (installer !== 'appStore') {
    if (installer === 'testFlight' || installer === 'other') {
      session = 'settled';
      return;
    }
    return 'retry';
  }

  const installedAt = Math.trunc(
    await ReactNativeDeviceUtils.getInstallationTime(),
  );
  if (!Number.isSafeInteger(installedAt) || installedAt <= 0) {
    throw new OneKeyLocalError('Apple Ads installation time is invalid');
  }
  if (installedAt > Date.now() + MAX_FUTURE_INSTALL_SKEW_MS) {
    session = 'settled';
    return;
  }
  if (!isRecentInstall(installedAt)) {
    await markAttributionHandled();
    session = 'settled';
    return;
  }

  const attributionToken =
    await ReactNativeDeviceUtils.getAppleAdsAttributionToken();
  if (!attributionToken) {
    throw new OneKeyLocalError('Apple Ads attribution token is empty');
  }

  const client = await appApiClient.getRawDataClient({
    endpoint: utilityEndpoint,
    name: EServiceEndpointEnum.Utility,
  });
  const response = await client
    .post<IApiClientResponse<IAppleAdsAttributionResponse>>(
      APPLE_ADS_ATTRIBUTION_PATH,
      { attributionToken, installedAt },
      { headers: { [INSTANCE_ID_HEADER]: installationId } },
    )
    .catch((error: unknown) => {
      if (
        axios.isAxiosError<IApiClientResponse<IAppleAdsAttributionResponse>>(
          error,
        ) &&
        error.response?.status === 400 &&
        error.response.data?.code === 400
      ) {
        return error.response;
      }
      throw error;
    });
  const code = response.data?.code;
  if (code === 400 || code === INVALID_APPLE_ADS_TOKEN_CODE) {
    if (code === INVALID_APPLE_ADS_TOKEN_CODE && session === 'ready') {
      session = 'tokenRejected';
      return 'retry';
    }
    session = 'settled';
    return;
  }
  const result = response.data?.data;
  // Legacy responses do not confirm that Utility has taken over event delivery.
  if (result?.handled !== true || result.delivery !== 'server') {
    throw new OneKeyLocalError('Apple Ads attribution exchange is incomplete');
  }
  await markAttributionHandled();
  session = 'settled';
}
