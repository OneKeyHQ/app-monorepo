import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import type { IDirectInstallAttributionSource } from '@onekeyhq/shared/src/modules/InstallAttribution/directInstall';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { isFirstLaunch } from '@onekeyhq/shared/src/utils/freshInstallDetector';

type IDirectInstallModule =
  typeof import('@onekeyhq/shared/src/modules/InstallAttribution/directInstall');

function isDirectDesktopRuntime(): boolean {
  return Boolean(
    (platformEnv.isDesktopWin || platformEnv.isDesktopMac) &&
    !platformEnv.isDesktopStore &&
    !platformEnv.isE2E,
  );
}

async function getDirectDesktopContext(): Promise<
  | {
      directInstall: IDirectInstallModule;
      source: IDirectInstallAttributionSource;
    }
  | undefined
> {
  if (!isDirectDesktopRuntime()) {
    return undefined;
  }
  const directInstall =
    await import('@onekeyhq/shared/src/modules/InstallAttribution/directInstall');
  const channel = directInstall.resolveDirectInstallChannel();
  if (!channel || channel === 'apk') {
    return undefined;
  }
  return {
    directInstall,
    source: {
      channel,
      evaluateFreshInstall: () =>
        directInstall.evaluateDesktopDirectFreshInstall({
          isFirstLaunchFn: isFirstLaunch,
          getLaunchTimes: () => backgroundApiProxy.serviceApp.getLaunchTimes(),
        }),
      consumePostResetSuppression: () =>
        backgroundApiProxy.serviceApp.consumeInstallAttributionSuppressedAfterReset(),
    },
  };
}

export function prefetchInstallInviteCode(): Promise<void> {
  return Promise.resolve();
}

export async function reportInstallAttribution(): Promise<void> {
  const context = await getDirectDesktopContext();
  if (!context) {
    return;
  }
  await context.directInstall.reportDirectInstallAttribution(context.source);
}

export async function retryPendingInstallAttribution(): Promise<void> {
  const context = await getDirectDesktopContext();
  if (!context) {
    return;
  }
  await context.directInstall.retryPendingDirectInstallAttribution(
    context.source,
  );
}
