import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import {
  resolveDirectInstallChannel,
  sendDirectInstallAttributionEvent,
} from '@onekeyhq/shared/src/modules/InstallAttribution/directInstall';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';

let inFlightTask: Promise<void> | undefined;

async function reportFromMainProcessState(): Promise<void> {
  if (travelModeManager.isMaskingDataSync()) {
    return;
  }

  const expectedChannel = resolveDirectInstallChannel();
  if (!expectedChannel || expectedChannel === 'apk') {
    return;
  }

  // Older Main binaries receiving a newer OTA bundle lack this IPC module and
  // fail closed rather than falling back to renderer-local heuristics.
  const api = globalThis.desktopApiProxy?.installAttribution;
  if (
    typeof api?.getPendingAttribution !== 'function' ||
    typeof api?.markAttributionDelivered !== 'function'
  ) {
    return;
  }

  let pending;
  try {
    pending = await api.getPendingAttribution();
  } catch {
    return;
  }
  if (!pending || pending.channel !== expectedChannel) {
    return;
  }

  // Defense-in-depth: if a prior Reset App failed to clear Main's marker on
  // disk, verified reset suppression blocks transmission and heals Main state.
  let hasResetSuppression: boolean;
  try {
    hasResetSuppression =
      await backgroundApiProxy.serviceApp.hasInstallAttributionResetSuppression();
  } catch {
    return;
  }
  if (hasResetSuppression) {
    await api.markReset?.().catch(() => undefined);
    return;
  }

  await sendDirectInstallAttributionEvent(pending);
  await api.markAttributionDelivered(pending.insertId);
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
