import { ReactNativeDeviceUtils } from '@onekeyfe/react-native-device-utils';
import axios from 'axios';

import {
  EServiceEndpointEnum,
  type IApiClientResponse,
} from '../../../types/endpoint';
import { appApiClient } from '../../appApiClient/appApiClient';
import { OneKeyLocalError } from '../../errors';
import { defaultLogger } from '../../logger/logger';
import appStorage from '../../storage/appStorage';
import { travelModeManager } from '../../travelMode';

import type { IAppleAdsAttributionLogParams } from '../../logger/scopes/app/scenes/install';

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

export type IAppleAdsAttributionDebugInfo = {
  token?: string;
  installedAt?: number;
  installer?: string;
  reported: boolean;
};

// Only an explicit token rejection allows one refresh on foreground.
let session: NonNullable<IAppleAdsAttributionLogParams['session']> = 'ready';

export function resetAppleAdsAttributionSessionForTest(): void {
  session = 'ready';
}

function logAppleAdsStep(params: IAppleAdsAttributionLogParams): void {
  defaultLogger.app.install.appleAdsAttribution(params);
}

function hasNativeAppleAdsSupport(): boolean {
  return (
    typeof ReactNativeDeviceUtils?.getInstallationTime === 'function' &&
    typeof ReactNativeDeviceUtils?.getAppleAdsAttributionToken === 'function'
  );
}

async function readInstallerBestEffort(): Promise<
  IAppleAdsAttributionLogParams['installer']
> {
  if (
    typeof ReactNativeDeviceUtils?.getInstallerPackageNameAsync !== 'function'
  ) {
    return undefined;
  }
  try {
    const installer =
      await ReactNativeDeviceUtils.getInstallerPackageNameAsync();
    switch (installer) {
      case 'appStore':
      case 'testFlight':
      case 'other':
      case 'playStore':
      case 'huaweiAppGallery':
      case 'unknown':
        return installer;
      default:
        return 'unknown';
    }
  } catch {
    return 'error';
  }
}

async function markAttributionHandled(): Promise<void> {
  await appStorage.setItem(REPORTED_STORAGE_KEY, '1');
}

function isRecentInstall(installedAt: number): boolean {
  return Date.now() - installedAt <= MAX_INSTALL_AGE_MS;
}

export async function getAppleAdsAttributionDebugInfo(): Promise<IAppleAdsAttributionDebugInfo> {
  if (!hasNativeAppleAdsSupport()) {
    throw new OneKeyLocalError(
      'Native DeviceUtils does not support Apple Ads attribution',
    );
  }

  const [installer, installedAtRaw, reportedValue, token] = await Promise.all([
    readInstallerBestEffort(),
    ReactNativeDeviceUtils.getInstallationTime().catch(() => undefined),
    appStorage.getItem(REPORTED_STORAGE_KEY).catch(() => null),
    ReactNativeDeviceUtils.getAppleAdsAttributionToken(),
  ]);

  const installedAt =
    typeof installedAtRaw === 'number' && Number.isFinite(installedAtRaw)
      ? Math.trunc(installedAtRaw)
      : undefined;

  return {
    token: token || undefined,
    installedAt,
    installer,
    reported: Boolean(reportedValue),
  };
}

export async function reportAppleAdsInstallAttribution(
  utilityEndpoint: string,
  installationId: string,
): Promise<'retry' | undefined> {
  if (session === 'settled') {
    return;
  }

  logAppleAdsStep({ step: 'start', session });

  if (travelModeManager.isMaskingDataSync()) {
    logAppleAdsStep({ step: 'skip', reason: 'travel_mode' });
    return;
  }

  if (!hasNativeAppleAdsSupport()) {
    logAppleAdsStep({ step: 'skip', reason: 'unsupported_native' });
    session = 'settled';
    return;
  }

  if (await appStorage.getItem(REPORTED_STORAGE_KEY)) {
    logAppleAdsStep({ step: 'skip', reason: 'already_handled' });
    session = 'settled';
    return;
  }

  const installer = await readInstallerBestEffort();

  const installedAt = Math.trunc(
    await ReactNativeDeviceUtils.getInstallationTime(),
  );
  if (!Number.isSafeInteger(installedAt) || installedAt <= 0) {
    logAppleAdsStep({
      step: 'error',
      reason: 'invalid_installed_at',
      installer,
    });
    throw new OneKeyLocalError('Apple Ads installation time is invalid');
  }
  if (installedAt > Date.now() + MAX_FUTURE_INSTALL_SKEW_MS) {
    logAppleAdsStep({
      step: 'skip',
      reason: 'future_installed_at',
      installer,
      installedAt,
    });
    session = 'settled';
    return;
  }
  if (!isRecentInstall(installedAt)) {
    logAppleAdsStep({
      step: 'skip',
      reason: 'install_too_old',
      installer,
      installedAt,
    });
    await markAttributionHandled();
    session = 'settled';
    return;
  }

  logAppleAdsStep({ step: 'request_token', installer, installedAt });
  let attributionToken: string | undefined;
  try {
    attributionToken =
      await ReactNativeDeviceUtils.getAppleAdsAttributionToken();
  } catch (error) {
    logAppleAdsStep({
      step: 'error',
      reason: 'token_request_failed',
      installer,
      installedAt,
    });
    throw error;
  }
  if (!attributionToken) {
    logAppleAdsStep({
      step: 'error',
      reason: 'empty_token',
      installer,
      installedAt,
    });
    throw new OneKeyLocalError('Apple Ads attribution token is empty');
  }

  logAppleAdsStep({
    step: 'exchange_start',
    installer,
    installedAt,
    tokenLength:
      typeof attributionToken === 'string'
        ? attributionToken.length
        : undefined,
  });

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
      logAppleAdsStep({
        step: 'error',
        reason: 'exchange_request_failed',
        installer,
        installedAt,
      });
      throw error;
    });
  const code = response.data?.code;
  if (code === 400 || code === INVALID_APPLE_ADS_TOKEN_CODE) {
    if (code === INVALID_APPLE_ADS_TOKEN_CODE && session === 'ready') {
      logAppleAdsStep({
        step: 'retry',
        reason: 'token_rejected',
        code,
        installer,
        installedAt,
      });
      session = 'tokenRejected';
      return 'retry';
    }
    logAppleAdsStep({
      step: 'skip',
      reason:
        code === INVALID_APPLE_ADS_TOKEN_CODE
          ? 'token_rejected_limit'
          : 'permanent_400',
      code,
      installer,
      installedAt,
    });
    session = 'settled';
    return;
  }
  const result = response.data?.data;
  const diagnosticCode = Number.isSafeInteger(code) ? code : undefined;
  // Legacy responses do not confirm that Utility has taken over event delivery.
  if (result?.handled !== true || result.delivery !== 'server') {
    logAppleAdsStep({
      step: 'error',
      reason: 'incomplete_exchange',
      code: diagnosticCode,
      installer,
      installedAt,
    });
    throw new OneKeyLocalError('Apple Ads attribution exchange is incomplete');
  }
  await markAttributionHandled();
  session = 'settled';
  logAppleAdsStep({
    step: 'handled',
    code: diagnosticCode,
    installer,
    installedAt,
  });
}
