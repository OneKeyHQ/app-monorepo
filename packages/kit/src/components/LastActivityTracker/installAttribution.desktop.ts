import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { analytics } from '@onekeyhq/shared/src/analytics';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import {
  DIRECT_INSTALL_ATTRIBUTION_SOURCE,
  DIRECT_INSTALL_UTM_MEDIUM,
  DIRECT_INSTALL_UTM_SOURCE,
  resolveDirectInstallChannel,
} from '@onekeyhq/shared/src/modules/InstallAttribution/directInstall';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';

let inFlightTask: Promise<void> | undefined;

function isDirectDesktopRuntime(): boolean {
  return Boolean(
    (platformEnv.isDesktopWin || platformEnv.isDesktopMac) &&
    !platformEnv.isDesktopStore &&
    !platformEnv.isE2E,
  );
}

async function reportFromMainProcessState(): Promise<void> {
  if (!isDirectDesktopRuntime() || travelModeManager.isMaskingDataSync()) {
    return;
  }

  const expectedChannel = resolveDirectInstallChannel();
  if (!expectedChannel || expectedChannel === 'apk') {
    return;
  }

  // Dedicated asynchronous Main-process API: older Main binaries receiving a
  // newer renderer OTA bundle lack this module/method and must fail closed.
  const installAttributionApi = globalThis.desktopApiProxy?.installAttribution;
  if (
    typeof installAttributionApi?.getPendingAttribution !== 'function' ||
    typeof installAttributionApi?.markAttributionDelivered !== 'function'
  ) {
    return;
  }

  let pending;
  try {
    pending = await installAttributionApi.getPendingAttribution();
  } catch {
    return;
  }

  if (!pending) {
    return;
  }

  if (pending.channel !== expectedChannel) {
    return;
  }

  // Defense-in-depth: if a prior Reset App failed to durably clear Main's
  // pending record on disk before restart, never transmit that stale insertId
  // and attempt to heal Main's file to skipped instead. Fail closed on error.
  let hasResetSuppression = false;
  try {
    hasResetSuppression =
      await backgroundApiProxy.serviceApp.hasInstallAttributionResetSuppression();
  } catch {
    return;
  }
  if (hasResetSuppression) {
    try {
      await installAttributionApi.markReset?.();
    } catch {
      // best-effort heal
    }
    return;
  }

  await analytics.whenInitialized();
  await defaultLogger.app.install.reportDirectInstallAttribution({
    utmSource: DIRECT_INSTALL_UTM_SOURCE,
    utmMedium: DIRECT_INSTALL_UTM_MEDIUM,
    attributionSource: DIRECT_INSTALL_ATTRIBUTION_SOURCE,
    installChannel: pending.channel,
    $insertId: pending.insertId,
    $timestamp: pending.installedAt,
  });

  await installAttributionApi.markAttributionDelivered(pending.insertId);
}

function runSingleFlight(): Promise<void> {
  inFlightTask ??= reportFromMainProcessState().finally(() => {
    inFlightTask = undefined;
  });
  return inFlightTask;
}

export function prefetchInstallInviteCode(): Promise<void> {
  return Promise.resolve();
}

export function reportInstallAttribution(): Promise<void> {
  return runSingleFlight();
}

export function retryPendingInstallAttribution(): Promise<void> {
  return runSingleFlight();
}
