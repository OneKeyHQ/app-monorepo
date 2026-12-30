import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type { IDirectInstallAttributionSource } from '@onekeyhq/shared/src/modules/InstallAttribution/directInstall';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EInviteCodeAttributionSource } from '@onekeyhq/shared/src/referralCode/installReferrerUtils';

import { captureInstallInviteCode } from './installInviteCodeCapture';

const FIRST_LAUNCH_RESET_MARKER = '.onekey_first_launch_reset';

type IGooglePlayAttributionModule =
  typeof import('@onekeyhq/shared/src/modules/InstallAttribution/googlePlay');
type IDirectInstallModule =
  typeof import('@onekeyhq/shared/src/modules/InstallAttribution/directInstall');

let startupContext:
  | Promise<{
      googlePlay: IGooglePlayAttributionModule;
      source: ReturnType<
        IGooglePlayAttributionModule['createInstallAttributionSource']
      >;
    }>
  | undefined;
let inviteCodeCaptureTask: Promise<void> | undefined;

function isGooglePlayMainRuntime(): boolean {
  return Boolean(
    platformEnv.isNativeAndroidGooglePlay && platformEnv.isNativeMainThread,
  );
}

function isDirectApkMainRuntime(): boolean {
  return Boolean(
    platformEnv.isNativeAndroid &&
    !platformEnv.isNativeAndroidGooglePlay &&
    !platformEnv.isNativeAndroidHuawei &&
    platformEnv.isNativeMainThread &&
    !platformEnv.isE2E,
  );
}

/**
 * One referrer source per cold start, shared by the invite-code prefetch and
 * the analytics report, so the Play Store service is bound at most once
 * however the two are scheduled.
 */
function getStartupContext() {
  startupContext ??=
    import('@onekeyhq/shared/src/modules/InstallAttribution/googlePlay').then(
      (googlePlay) => ({
        googlePlay,
        source: googlePlay.createInstallAttributionSource(),
      }),
    );
  return startupContext;
}

async function getDirectApkContext(): Promise<
  | {
      directInstall: IDirectInstallModule;
      source: IDirectInstallAttributionSource;
    }
  | undefined
> {
  if (!isDirectApkMainRuntime()) {
    return undefined;
  }
  const [
    directInstall,
    expoApplication,
    freshInstallDetector,
    deviceUtils,
    autoUpdate,
    rnfsModule,
  ] = await Promise.all([
    import('@onekeyhq/shared/src/modules/InstallAttribution/directInstall'),
    import('expo-application'),
    import('@onekeyhq/shared/src/utils/freshInstallDetector'),
    import('@onekeyfe/react-native-device-utils'),
    import('@onekeyhq/shared/src/modules3rdParty/auto-update'),
    import('@onekeyhq/shared/src/modules3rdParty/react-native-fs'),
  ]);
  const channel = directInstall.getDirectInstallChannel();
  if (channel !== 'apk') {
    return undefined;
  }
  return {
    directInstall,
    source: {
      channel,
      evaluateFreshInstall: () =>
        directInstall.evaluateAndroidApkDirectFreshInstall({
          getInstallationTime: expoApplication.getInstallationTimeAsync,
          getLastUpdateTime: expoApplication.getLastUpdateTimeAsync,
          isFirstLaunchFn: freshInstallDetector.isFirstLaunch,
          getInstallerPackageName: () =>
            deviceUtils.ReactNativeDeviceUtils.getInstallerPackageName(),
          getActiveOtaBundlePath: () =>
            autoUpdate.BundleUpdate.getJsBundlePath(),
          getBuiltinBundleVersion: () =>
            autoUpdate.BundleUpdate.getBuiltinBundleVersion(),
          currentBundleVersion: platformEnv.bundleVersion,
          hasFirstLaunchResetMarker: async () => {
            const rnfs = rnfsModule.default;
            if (!rnfs?.DocumentDirectoryPath) {
              throw new OneKeyLocalError('DocumentDirectoryPath unavailable');
            }
            return rnfs.exists(
              `${rnfs.DocumentDirectoryPath}/${FIRST_LAUNCH_RESET_MARKER}`,
            );
          },
        }),
      hasPostResetSuppression: () =>
        backgroundApiProxy.serviceApp.hasInstallAttributionResetSuppression(),
    },
  };
}

/**
 * Starts the invite-code capture as early as the app can, ahead of the
 * analytics bootstrap, so a fresh install's code is already stored by the
 * time onboarding asks for it. Once per cold start; after a launch has
 * resolved the capture, later ones stop at the persisted flag.
 */
export function prefetchInstallInviteCode(): Promise<void> {
  if (!isGooglePlayMainRuntime()) {
    return Promise.resolve();
  }
  inviteCodeCaptureTask ??= captureInstallInviteCode({
    source: EInviteCodeAttributionSource.androidInstallReferrer,
    read: async ({ isKnownFreshInstall, markFreshInstall }) => {
      const { googlePlay, source } = await getStartupContext();
      const { code, installedAt, hasReferrer, isExistingInstall } =
        await googlePlay.readGooglePlayInviteCodeAttribution(source, {
          isKnownFreshInstall,
          onFreshInstall: markFreshInstall,
        });
      return {
        code,
        attributedAt: installedAt,
        hasReferrer,
        isExistingInstall,
      };
    },
  });
  return inviteCodeCaptureTask;
}

export async function reportInstallAttribution(
  _utilityEndpoint?: string,
  installationId?: string,
): Promise<void> {
  if (isGooglePlayMainRuntime()) {
    const { googlePlay, source } = await getStartupContext();

    // Two independent one-shots over the same referrer: the analytics report is
    // gated on a 7-day install window and fires once, while the invite code has
    // to survive until it is bound or expires. Neither may block the other, so
    // they settle side by side; the capture is usually already in flight from
    // the startup prefetch and is joined rather than started again.
    const [attributionResult] = await Promise.allSettled([
      googlePlay.reportGooglePlayInstallAttribution(source, installationId),
      prefetchInstallInviteCode(),
    ]);

    if (attributionResult.status === 'rejected') {
      // Preserves the original contract: the caller logs this failure.
      throw attributionResult.reason;
    }
    return;
  }

  const directContext = await getDirectApkContext();
  if (!directContext) {
    return;
  }
  await directContext.directInstall.reportDirectInstallAttribution(
    directContext.source,
  );
}

export async function retryPendingInstallAttribution(): Promise<void> {
  const directContext = await getDirectApkContext();
  if (!directContext) {
    return;
  }
  await directContext.directInstall.retryPendingDirectInstallAttribution(
    directContext.source,
  );
}

export function retryAppleAdsInstallAttribution(
  _utilityEndpoint: string,
  _installationId: string,
): Promise<void> {
  return Promise.resolve();
}
